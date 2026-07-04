// ui.js — Canvas drawing helpers for BB7 Cat Stance
//
// Coordinate system: canvas has CSS transform scaleX(-1).
// Landmark x → canvas x via lm.x * w (no manual mirror — CSS flip handles display).
// Draw raw landmark coords; counter-mirror ONLY for text that must be readable.
// z is NEVER mirrored.

const TEAL   = '#00E5CC';
const AMBER  = '#FFB547';
const GREEN  = '#22C55E';
const RED    = '#FF4D6A';
const PURPLE = '#a855f7';

// Full-body skeleton connections for Cat Stance (includes heel/foot landmarks)
const CONNECTIONS = [
  [11, 12],           // Shoulders
  [11, 23], [12, 24], // Torso sides
  [23, 24],           // Hips
  [11, 13], [13, 15], // Left arm
  [12, 14], [14, 16], // Right arm
  [23, 25], [25, 27], [27, 29], [29, 31], // Left leg + foot
  [24, 26], [26, 28], [28, 30], [30, 32], // Right leg + foot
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

  // Highlight foot landmarks (29-32 = heels + toes)
  const footHighlight = new Set([29, 30, 31, 32]);
  const allJoints = [0, 11, 12, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
  for (const idx of allJoints) {
    const lm = landmarks[idx];
    if (!lm || (lm.visibility ?? 0) < 0.2) continue;
    const isFoot = footHighlight.has(idx);
    ctx.beginPath();
    ctx.arc(lm.x * w, lm.y * h, isFoot ? 8 : 5, 0, Math.PI * 2);
    ctx.fillStyle = isFoot ? AMBER : 'rgba(0,229,204,0.5)';
    ctx.fill();
  }
}

// Draw floor tap target disc with shrinking window ring
export function drawTapTarget(ctx, x, y, radius, elapsed, windowMs, isHit, flashAlpha) {
  ctx.save();

  // Glow
  const glow = ctx.createRadialGradient(x, y, radius * 0.3, x, y, radius * 2.2);
  glow.addColorStop(0, isHit ? 'rgba(255,255,255,0.4)' : 'rgba(0,229,204,0.35)');
  glow.addColorStop(1, 'rgba(0,229,204,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, radius * 2.2, 0, Math.PI * 2);
  ctx.fill();

  // Disc
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = isHit
    ? `rgba(255,255,255,${flashAlpha ?? 0.9})`
    : 'rgba(0,229,204,0.25)';
  ctx.fill();
  ctx.strokeStyle = isHit ? '#FFFFFF' : TEAL;
  ctx.lineWidth   = 2.5;
  ctx.stroke();

  // Shrinking window ring (not shown on hit)
  if (!isHit && windowMs > 0) {
    const fraction = Math.max(0, 1 - elapsed / windowMs);
    const ringR    = radius * 1.8 * fraction;
    if (ringR > radius) {
      ctx.beginPath();
      ctx.arc(x, y, ringR, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(0,229,204,${0.35 * fraction})`;
      ctx.lineWidth   = 2;
      ctx.stroke();
    }
  }

  ctx.restore();
}

// Weight-back meter — horizontal bar centered at bottom showing COM drift
// driftFraction: 0 = perfectly back, 1 = at transfer threshold, >1 = over threshold
export function drawWeightMeter(ctx, w, h, driftFraction) {
  ctx.save();

  const barW  = Math.min(220, w * 0.35);
  const barH  = 14;
  const barX  = (w - barW) / 2;
  const barY  = h - 52;

  // Counter-mirror so meter reads left-right correctly
  ctx.scale(-1, 1);
  ctx.translate(-w, 0);
  const mx = w - barX - barW;

  // Background
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.beginPath();
  ctx.roundRect(mx - 6, barY - 20, barW + 12, barH + 28, 8);
  ctx.fill();

  // Label
  ctx.font = '700 11px "Space Grotesk", sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.textAlign = 'center';
  ctx.fillText('WEIGHT BACK', mx + barW / 2, barY - 6);

  // Track
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.beginPath();
  ctx.roundRect(mx, barY, barW, barH, 4);
  ctx.fill();

  // Fill — green left (back zone), transitions to amber/red
  const fillW = Math.min(barW, Math.max(2, driftFraction * barW));
  const color = driftFraction < 0.6 ? '#22C55E' : driftFraction < 0.85 ? '#FFB547' : '#FF4D6A';
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(mx, barY, fillW, barH, 4);
  ctx.fill();

  ctx.restore();
}

// Support light (back foot) and light-foot light (front heel)
// active = true shows amber warning
export function drawFaultLight(ctx, x, y, label, active, side = 'left') {
  ctx.save();
  ctx.scale(-1, 1);
  ctx.translate(-ctx.canvas.width, 0);
  const mx = ctx.canvas.width - x;

  const radius = 10;
  ctx.beginPath();
  ctx.arc(mx, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = active ? '#FFB547' : 'rgba(34,197,94,0.6)';
  if (active) {
    ctx.shadowColor = '#FFB547';
    ctx.shadowBlur  = 12;
  }
  ctx.fill();
  ctx.shadowBlur = 0;

  ctx.font = '700 10px "Space Grotesk", sans-serif';
  ctx.fillStyle = active ? '#FFB547' : 'rgba(255,255,255,0.7)';
  ctx.textAlign = 'center';
  ctx.fillText(label, mx, y + radius + 14);

  ctx.restore();
}

// Sway ring around COM
export function drawSwayRing(ctx, cx, cy, swayPx) {
  ctx.save();
  const r = Math.max(8, swayPx);
  ctx.beginPath();
  ctx.arc(cx * ctx.canvas.width, cy * ctx.canvas.height, r, 0, Math.PI * 2);
  ctx.strokeStyle = swayPx > 30 ? 'rgba(255,181,71,0.5)' : 'rgba(0,229,204,0.3)';
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1.5;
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

// Score/label floating up — counter-mirrors canvas for readability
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

// Set progress + tap count label drawn on canvas — counter-mirrored
export function drawSetProgressLabel(ctx, w, h, text) {
  if (!text) return;
  ctx.save();

  ctx.scale(-1, 1);
  ctx.translate(-w, 0);

  const fontSize = Math.max(16, Math.round(w * 0.026));
  ctx.font = `700 ${fontSize}px "Space Grotesk", sans-serif`;

  const padding  = Math.round(fontSize * 0.5);
  const measured = ctx.measureText(text);
  const boxW     = Math.min(measured.width + padding * 2, w * 0.85);
  const boxH     = fontSize + padding * 2;
  const boxX     = (w - boxW) / 2;
  const boxY     = h * 0.062;

  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, Math.round(boxH * 0.35));
  ctx.fill();

  ctx.fillStyle    = PURPLE;
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor  = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur   = 6;
  ctx.fillText(text, w / 2, boxY + boxH / 2, boxW - padding * 2);
  ctx.restore();
}

// Countdown numbers drawn large on canvas — counter-mirrored
export function drawCountdown(ctx, w, h, n) {
  ctx.save();
  ctx.scale(-1, 1);
  ctx.translate(-w, 0);

  const fontSize = Math.round(w * 0.18);
  ctx.font = `800 ${fontSize}px "Space Grotesk", sans-serif`;
  ctx.fillStyle    = n > 0 ? '#FFFFFF' : '#22C55E';
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor  = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur   = 20;
  ctx.fillText(n > 0 ? String(n) : 'GO!', w / 2, h / 2);
  ctx.restore();
}

// Calibration instruction text box drawn on canvas — counter-mirrored for readability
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

// Ghost figure — standing upright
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

  ctx.beginPath(); ctx.arc(cx, h * 0.18, 18, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx, h * 0.18 + 18); ctx.lineTo(cx, hipY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - shoulderW, shoulderY); ctx.lineTo(cx + shoulderW, shoulderY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - shoulderW * 0.8, hipY); ctx.lineTo(cx + shoulderW * 0.8, hipY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - shoulderW, shoulderY); ctx.lineTo(cx - shoulderW * 1.2, hipY - 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + shoulderW, shoulderY); ctx.lineTo(cx + shoulderW * 1.2, hipY - 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - shoulderW * 0.4, hipY); ctx.lineTo(cx - shoulderW * 0.4, h * 0.93); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + shoulderW * 0.4, hipY); ctx.lineTo(cx + shoulderW * 0.4, h * 0.93); ctx.stroke();

  ctx.setLineDash([]);
  ctx.restore();
}

// Ghost figure — Cat Stance (back-weighted stagger, front toes barely touching)
export function drawCatStanceGhost(ctx, w, h, backIsRight) {
  const cx        = w / 2;
  const shoulderY = h * 0.28;
  const hipY      = h * 0.55;
  const sw        = w * 0.10;
  const backX     = backIsRight ? cx + sw * 0.5 : cx - sw * 0.5;
  const frontX    = backIsRight ? cx - sw * 0.5 : cx + sw * 0.5;

  ctx.save();
  ctx.globalAlpha = 0.18;
  ctx.strokeStyle = TEAL;
  ctx.lineWidth   = 2;
  ctx.setLineDash([8, 6]);

  ctx.beginPath(); ctx.arc(cx, h * 0.18, 18, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx, h * 0.18 + 18); ctx.lineTo(cx, hipY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - sw, shoulderY); ctx.lineTo(cx + sw, shoulderY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - sw * 0.8, hipY); ctx.lineTo(cx + sw * 0.8, hipY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - sw, shoulderY); ctx.lineTo(cx - sw * 1.2, hipY - 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + sw, shoulderY); ctx.lineTo(cx + sw * 1.2, hipY - 10); ctx.stroke();
  // Back leg (loaded, knee bent)
  const backFootY = h * 0.90;
  ctx.beginPath(); ctx.moveTo(cx + (backX - cx) * 0.8, hipY); ctx.lineTo(backX, backFootY); ctx.stroke();
  // Front leg (light, more forward, toes only)
  const frontKneeY = h * 0.72;
  const frontFootY = h * 0.86;
  ctx.beginPath(); ctx.moveTo(cx + (frontX - cx) * 0.8, hipY); ctx.lineTo(frontX, frontKneeY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(frontX, frontKneeY); ctx.lineTo(frontX, frontFootY); ctx.stroke();
  ctx.beginPath(); ctx.arc(frontX, frontFootY, 4, 0, Math.PI * 2); ctx.stroke();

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
