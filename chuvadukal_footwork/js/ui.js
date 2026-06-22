// ui.js — Canvas drawing helpers for NN7 Chuvadukal Footwork
//
// Coordinate system: canvas has CSS transform scaleX(-1).
// Landmark x → canvas x via lm.x * w (no manual mirror — CSS flip handles display).
// Policy: CSS-flip canvas, draw raw landmark coords.
//
// Render order (enforced by callers):
//   clearRect → skeleton → floor targets → pop effects → tier banner → HUD

const TEAL  = '#00E5CC';
const AMBER = '#FFB547';
const GREEN = '#22C55E';
const RED   = '#ef4444';

// Leg-chain connections including foot-index landmarks
const CONNECTIONS = [
  [11, 12],           // Shoulders
  [11, 23], [12, 24], // Torso sides
  [23, 24],           // Hips
  [11, 13], [13, 15], // Left arm
  [12, 14], [14, 16], // Right arm
  [23, 25], [25, 27], [27, 31], // Left leg + foot
  [24, 26], [26, 28], [28, 32], // Right leg + foot
];

export function drawSkeleton(landmarks, ctx, w, h) {
  if (!landmarks) return;

  for (const [i, j] of CONNECTIONS) {
    const a = landmarks[i];
    const b = landmarks[j];
    if (!a || !b || (a.visibility ?? 0) < 0.2 || (b.visibility ?? 0) < 0.2) continue;
    ctx.beginPath();
    ctx.moveTo(a.x * w, a.y * h);
    ctx.lineTo(b.x * w, b.y * h);
    ctx.strokeStyle = 'rgba(0,229,204,0.55)';
    ctx.lineWidth   = 2;
    ctx.stroke();
  }

  // Foot-index and ankle landmarks highlighted as effectors
  const footSet  = new Set([27, 28, 31, 32]);
  const headSet  = new Set([0]);
  const allJoints = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 31, 32];
  for (const idx of allJoints) {
    const lm = landmarks[idx];
    if (!lm || (lm.visibility ?? 0) < 0.2) continue;
    const isFoot = footSet.has(idx);
    const isHead = headSet.has(idx);
    ctx.beginPath();
    ctx.arc(lm.x * w, lm.y * h, isFoot ? 9 : isHead ? 7 : 5, 0, Math.PI * 2);
    ctx.fillStyle = isFoot ? AMBER : isHead ? TEAL : 'rgba(0,229,204,0.5)';
    ctx.fill();
  }
}

// Draw active green floor target: disc + shrinking lifespan ring
export function drawGreenTarget(ctx, x, y, radius, spawnT, now, lifespan) {
  const elapsed  = now - spawnT;
  const fraction = Math.min(1, elapsed / lifespan); // 0→1 as window closes

  ctx.save();

  // Outer glow
  const glow = ctx.createRadialGradient(x, y, radius * 0.3, x, y, radius * 2.2);
  glow.addColorStop(0, 'rgba(34,197,94,0.35)');
  glow.addColorStop(1, 'rgba(34,197,94,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, radius * 2.2, 0, Math.PI * 2);
  ctx.fill();

  // Green disc fill
  const grad = ctx.createRadialGradient(x - radius * 0.3, y - radius * 0.3, radius * 0.1, x, y, radius);
  grad.addColorStop(0, '#86EFAC');
  grad.addColorStop(1, '#064E3B');
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();

  // Disc border
  ctx.strokeStyle = GREEN;
  ctx.lineWidth   = 2;
  ctx.stroke();

  // Highlight dot
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.arc(x - radius * 0.3, y - radius * 0.3, radius * 0.25, 0, Math.PI * 2);
  ctx.fill();

  // Shrinking lifespan ring — radius shrinks as window closes
  const ringRadius = radius * (1.5 - fraction * 0.5); // shrinks from 1.5× to 1×
  const ringAlpha  = 1 - fraction * 0.4;
  ctx.strokeStyle = `rgba(34,197,94,${ringAlpha})`;
  ctx.lineWidth   = 3;
  ctx.beginPath();
  ctx.arc(x, y, ringRadius, 0, Math.PI * 2);
  ctx.stroke();

  // Urgency ring — flashes red when < 30% time left
  if (fraction > 0.70) {
    const urgAlpha = (fraction - 0.70) / 0.30;
    ctx.strokeStyle = `rgba(239,68,68,${urgAlpha * 0.8})`;
    ctx.lineWidth   = 2;
    ctx.beginPath();
    ctx.arc(x, y, radius * 1.1, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

// Draw active red trap: pulsing red disc
export function drawRedTrap(ctx, x, y, radius, spawnT, now) {
  const pulse = 0.5 + 0.5 * Math.sin((now - spawnT) / 120);

  ctx.save();

  // Pulsing glow
  const glow = ctx.createRadialGradient(x, y, radius * 0.5, x, y, radius * 2.5);
  glow.addColorStop(0, `rgba(239,68,68,${0.35 + pulse * 0.2})`);
  glow.addColorStop(1, 'rgba(239,68,68,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, radius * 2.5, 0, Math.PI * 2);
  ctx.fill();

  // Red disc
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(239,68,68,${0.55 + pulse * 0.2})`;
  ctx.fill();

  ctx.strokeStyle = RED;
  ctx.lineWidth   = 2.5;
  ctx.stroke();

  // Dashed outer ring
  ctx.strokeStyle = `rgba(239,68,68,${0.6 + pulse * 0.3})`;
  ctx.lineWidth   = 2;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.arc(x, y, radius * 1.4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.restore();
}

// Pop ring effect
export function drawBallPop(ctx, x, y, progress, color = GREEN) {
  if (progress >= 1) return;
  ctx.save();
  const r     = 22 + progress * 42;
  const alpha = (1 - progress) * 0.85;
  ctx.globalAlpha  = alpha;
  ctx.strokeStyle  = color;
  ctx.lineWidth    = 3.5;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// Score label — counter-mirrors canvas so text reads correctly
export function drawScoreLabel(ctx, x, y, progress, label, color = GREEN) {
  if (progress >= 1 || progress > 0.6) return;
  ctx.save();
  ctx.globalAlpha = (0.6 - progress) / 0.6;

  ctx.scale(-1, 1);
  ctx.translate(-ctx.canvas.width, 0);
  const mx = ctx.canvas.width - x;

  ctx.font         = `bold 22px "Space Grotesk", sans-serif`;
  ctx.fillStyle    = color;
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor  = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur   = 6;
  ctx.fillText(label, mx, y - progress * 60);
  ctx.restore();
}

// Tier advance banner — drawn on canvas, counter-mirrored for readability
export function drawTierBanner(ctx, w, h, text, color, fadeProgress) {
  ctx.save();
  ctx.scale(-1, 1);
  ctx.translate(-w, 0);

  const alpha = Math.min(1, fadeProgress * 3);
  ctx.globalAlpha = alpha;

  const fontSize = Math.max(28, Math.round(w * 0.045));
  ctx.font = `bold ${fontSize}px "Space Grotesk", sans-serif`;

  const measured = ctx.measureText(text);
  const padding  = fontSize * 0.6;
  const boxW     = measured.width + padding * 2;
  const boxH     = fontSize + padding * 2;
  const boxX     = (w - boxW) / 2;
  const boxY     = h * 0.3 - boxH / 2;

  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.beginPath();
  const r = 16;
  ctx.moveTo(boxX + r, boxY);
  ctx.lineTo(boxX + boxW - r, boxY);
  ctx.arcTo(boxX + boxW, boxY, boxX + boxW, boxY + r, r);
  ctx.lineTo(boxX + boxW, boxY + boxH - r);
  ctx.arcTo(boxX + boxW, boxY + boxH, boxX + boxW - r, boxY + boxH, r);
  ctx.lineTo(boxX + r, boxY + boxH);
  ctx.arcTo(boxX, boxY + boxH, boxX, boxY + boxH - r, r);
  ctx.lineTo(boxX, boxY + r);
  ctx.arcTo(boxX, boxY, boxX + r, boxY, r);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = color || TEAL;
  ctx.lineWidth   = 2;
  ctx.stroke();

  ctx.fillStyle    = color || TEAL;
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor  = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur   = 8;
  ctx.fillText(text, w / 2, boxY + boxH / 2);

  ctx.restore();
}

// Standing ghost — two feet visible, step targets around feet
export function drawStandingGhost(ctx, w, h) {
  const cx        = w / 2;
  const shoulderY = h * 0.28;
  const hipY      = h * 0.55;
  const shoulderW = w * 0.10;

  ctx.save();
  ctx.globalAlpha = 0.15;
  ctx.strokeStyle = TEAL;
  ctx.lineWidth   = 2;
  ctx.setLineDash([8, 6]);

  // Head
  ctx.beginPath(); ctx.arc(cx, h * 0.18, 18, 0, Math.PI * 2); ctx.stroke();
  // Spine
  ctx.beginPath(); ctx.moveTo(cx, h * 0.18 + 18); ctx.lineTo(cx, hipY); ctx.stroke();
  // Shoulders
  ctx.beginPath(); ctx.moveTo(cx - shoulderW, shoulderY); ctx.lineTo(cx + shoulderW, shoulderY); ctx.stroke();
  // Hips
  ctx.beginPath(); ctx.moveTo(cx - shoulderW * 0.8, hipY); ctx.lineTo(cx + shoulderW * 0.8, hipY); ctx.stroke();
  // Arms
  ctx.beginPath(); ctx.moveTo(cx - shoulderW, shoulderY); ctx.lineTo(cx - shoulderW * 1.2, hipY - 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + shoulderW, shoulderY); ctx.lineTo(cx + shoulderW * 1.2, hipY - 10); ctx.stroke();
  // Left leg
  ctx.beginPath(); ctx.moveTo(cx - shoulderW * 0.4, hipY); ctx.lineTo(cx - shoulderW * 0.4, h * 0.93); ctx.stroke();
  // Right leg
  ctx.beginPath(); ctx.moveTo(cx + shoulderW * 0.4, hipY); ctx.lineTo(cx + shoulderW * 0.4, h * 0.93); ctx.stroke();

  // Step target circles around feet area
  const feetY   = h * 0.93;
  const feetMid = cx;
  const stepR   = w * 0.06;
  const slotsX  = [-shoulderW * 1.7, shoulderW * 1.7];
  for (const offX of slotsX) {
    ctx.beginPath();
    ctx.arc(feetMid + offX, feetY, stepR, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.setLineDash([]);
  ctx.restore();
}

export function updateCalibrationChecklist(checks) {
  const el = document.getElementById('calibration-checklist');
  if (!el) return;
  el.innerHTML = checks.map(c =>
    `<div class="check-item ${c.pass ? 'pass' : ''}">${c.pass ? '✓' : '○'} ${c.label}</div>`
  ).join('');
}

export function updateCalibrationProgress(fraction) {
  const ring   = document.getElementById('calibration-progress');
  const circle = document.getElementById('progress-circle');
  if (!ring || !circle) return;
  if (fraction > 0) {
    ring.classList.add('visible');
    const circumference = 2 * Math.PI * 35;
    circle.style.strokeDashoffset = circumference * (1 - fraction);
  } else {
    ring.classList.remove('visible');
    circle.style.strokeDashoffset = String(2 * Math.PI * 35);
  }
}

// Draw calibration instruction text on canvas — counter-mirrors for readability
export function drawCalibrationInstruction(ctx, w, h, text) {
  if (!text) return;
  ctx.save();

  ctx.scale(-1, 1);
  ctx.translate(-w, 0);

  const fontSize = Math.max(18, Math.round(w * 0.028));
  ctx.font = `700 ${fontSize}px "Space Grotesk", sans-serif`;

  const padding  = Math.round(fontSize * 0.55);
  const measured = ctx.measureText(text);
  const boxW     = Math.min(measured.width + padding * 2, w * 0.90);
  const boxH     = fontSize + padding * 2;
  const boxX     = (w - boxW) / 2;
  const boxY     = Math.max(16, h * 0.025);

  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.beginPath();
  const r = Math.round(boxH * 0.35);
  ctx.moveTo(boxX + r, boxY);
  ctx.lineTo(boxX + boxW - r, boxY);
  ctx.arcTo(boxX + boxW, boxY, boxX + boxW, boxY + r, r);
  ctx.lineTo(boxX + boxW, boxY + boxH - r);
  ctx.arcTo(boxX + boxW, boxY + boxH, boxX + boxW - r, boxY + boxH, r);
  ctx.lineTo(boxX + r, boxY + boxH);
  ctx.arcTo(boxX, boxY + boxH, boxX, boxY + boxH - r, r);
  ctx.lineTo(boxX, boxY + r);
  ctx.arcTo(boxX, boxY, boxX + r, boxY, r);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle    = '#FFFFFF';
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor  = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur   = 8;
  ctx.fillText(text, w / 2, boxY + boxH / 2, boxW - padding * 2);

  ctx.restore();
}
