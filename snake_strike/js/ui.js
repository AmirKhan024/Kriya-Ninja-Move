// ui.js — Canvas drawing helpers for NN8 Snake Strike
//
// Coordinate system: canvas has CSS transform scaleX(-1).
// Landmark x → canvas x via lm.x * w (no manual mirror — CSS flip handles display).
// Policy: CSS-flip canvas, draw raw landmark coords.
//
// Render order (enforced by callers):
//   clearRect → skeleton → active GREEN target (disc + shrinking ring) → active RED trap → pop effects

const TEAL  = '#00E5CC';
const AMBER = '#FFB547';
const GREEN = '#22C55E';
const RED   = '#FF4D6A';

// Full-body skeleton connections
const CONNECTIONS = [
  [11, 12],           // Shoulders
  [11, 23], [12, 24], // Torso sides
  [23, 24],           // Hips
  [11, 13], [13, 15], // Left arm
  [12, 14], [14, 16], // Right arm
  [23, 25], [25, 27], // Left leg
  [24, 26], [26, 28], // Right leg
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

  // Highlight wrists for the strike game
  const highlight = new Set([15, 16]);  // wrists
  const headJoint = new Set([0]);
  const allJoints = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
  for (const idx of allJoints) {
    const lm = landmarks[idx];
    if (!lm || (lm.visibility ?? 0) < 0.2) continue;
    const isWrist = highlight.has(idx);
    const isHead  = headJoint.has(idx);
    ctx.beginPath();
    ctx.arc(lm.x * w, lm.y * h, isWrist ? 9 : isHead ? 7 : 5, 0, Math.PI * 2);
    ctx.fillStyle = isWrist ? AMBER : isHead ? TEAL : 'rgba(0,229,204,0.5)';
    ctx.fill();
  }
}

// Draw a GREEN strike target disc + shrinking lifespan ring
export function drawGreenTarget(ctx, x, y, radius, elapsed, lifespan) {
  ctx.save();

  // Outer glow
  const glow = ctx.createRadialGradient(x, y, radius * 0.3, x, y, radius * 2.2);
  glow.addColorStop(0, 'rgba(34,197,94,0.35)');
  glow.addColorStop(1, 'rgba(34,197,94,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, radius * 2.2, 0, Math.PI * 2);
  ctx.fill();

  // Ball fill
  const grad = ctx.createRadialGradient(x - radius * 0.3, y - radius * 0.3, radius * 0.1, x, y, radius);
  grad.addColorStop(0, '#86EFAC');
  grad.addColorStop(1, '#064E3B');
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.globalAlpha = 0.85;
  ctx.fill();
  ctx.globalAlpha = 1.0;

  // Border
  ctx.strokeStyle = GREEN;
  ctx.lineWidth   = 2.5;
  ctx.stroke();

  // Highlight dot
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.arc(x - radius * 0.3, y - radius * 0.3, radius * 0.25, 0, Math.PI * 2);
  ctx.fill();

  // Shrinking lifespan ring — the reflex pressure cue
  const fraction  = Math.max(0, 1 - elapsed / lifespan);
  const ringR     = radius * 1.8;
  const circumf   = 2 * Math.PI * ringR;
  const dashLen   = circumf * fraction;

  ctx.strokeStyle = fraction > 0.4 ? GREEN : fraction > 0.2 ? AMBER : RED;
  ctx.lineWidth   = 4;
  ctx.globalAlpha = 0.8;
  ctx.setLineDash([dashLen, circumf - dashLen]);
  ctx.lineDashOffset = -Math.PI / 2 * ringR; // start at top
  ctx.beginPath();
  ctx.arc(x, y, ringR, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1.0;

  ctx.restore();
}

// Draw a RED trap disc — pulsing to warn player not to strike
export function drawRedTrap(ctx, x, y, radius, elapsed, lifespan) {
  ctx.save();

  const pulse = 0.5 + 0.5 * Math.sin((elapsed / lifespan) * Math.PI * 6);

  // Pulsing glow
  const glow = ctx.createRadialGradient(x, y, radius * 0.4, x, y, radius * 2.5);
  glow.addColorStop(0, `rgba(239,68,68,${0.3 + pulse * 0.25})`);
  glow.addColorStop(1, 'rgba(239,68,68,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, radius * 2.5, 0, Math.PI * 2);
  ctx.fill();

  // Ball fill
  const grad = ctx.createRadialGradient(x - radius * 0.3, y - radius * 0.3, radius * 0.1, x, y, radius);
  grad.addColorStop(0, '#FCA5A5');
  grad.addColorStop(1, '#7F1D1D');
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.globalAlpha = 0.8;
  ctx.fill();
  ctx.globalAlpha = 1.0;

  // Dashed border
  ctx.strokeStyle = RED;
  ctx.lineWidth   = 2.5;
  ctx.setLineDash([6, 4]);
  ctx.stroke();
  ctx.setLineDash([]);

  // "✕" label — counter-mirror for readability
  ctx.save();
  ctx.scale(-1, 1);
  ctx.translate(-ctx.canvas.width, 0);
  const mx = ctx.canvas.width - x;
  ctx.font         = `bold ${Math.round(radius * 1.4)}px "Space Grotesk", sans-serif`;
  ctx.fillStyle    = 'rgba(255,255,255,0.9)';
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor  = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur   = 4;
  ctx.fillText('✕', mx, y);
  ctx.restore();

  ctx.restore();
}

// Pop ring effect — used for green bust and red event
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

// Ghost figure — low coiled snake stance (wide, squatted, arms at ready)
export function drawCoilGhost(ctx, w, h) {
  const cx        = w / 2;
  const headY     = h * 0.22;
  const shoulderY = h * 0.36;
  const hipY      = h * 0.60;
  const kneeY     = h * 0.78;
  const ankleY    = h * 0.92;
  const shoulderW = w * 0.13;

  ctx.save();
  ctx.globalAlpha = 0.18;
  ctx.strokeStyle = TEAL;
  ctx.lineWidth   = 2;
  ctx.setLineDash([8, 6]);

  // Head
  ctx.beginPath(); ctx.arc(cx, headY, 18, 0, Math.PI * 2); ctx.stroke();
  // Spine
  ctx.beginPath(); ctx.moveTo(cx, headY + 18); ctx.lineTo(cx, hipY); ctx.stroke();
  // Shoulders
  ctx.beginPath(); ctx.moveTo(cx - shoulderW, shoulderY); ctx.lineTo(cx + shoulderW, shoulderY); ctx.stroke();
  // Hips wide
  ctx.beginPath(); ctx.moveTo(cx - shoulderW * 1.1, hipY); ctx.lineTo(cx + shoulderW * 1.1, hipY); ctx.stroke();
  // Left arm bent down-ready
  ctx.beginPath(); ctx.moveTo(cx - shoulderW, shoulderY); ctx.lineTo(cx - shoulderW * 0.8, hipY - 10); ctx.stroke();
  // Right arm bent down-ready
  ctx.beginPath(); ctx.moveTo(cx + shoulderW, shoulderY); ctx.lineTo(cx + shoulderW * 0.8, hipY - 10); ctx.stroke();
  // Left leg wide squat
  ctx.beginPath(); ctx.moveTo(cx - shoulderW * 1.1, hipY); ctx.lineTo(cx - shoulderW * 1.4, kneeY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - shoulderW * 1.4, kneeY); ctx.lineTo(cx - shoulderW * 1.2, ankleY); ctx.stroke();
  // Right leg wide squat
  ctx.beginPath(); ctx.moveTo(cx + shoulderW * 1.1, hipY); ctx.lineTo(cx + shoulderW * 1.4, kneeY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + shoulderW * 1.4, kneeY); ctx.lineTo(cx + shoulderW * 1.2, ankleY); ctx.stroke();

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
