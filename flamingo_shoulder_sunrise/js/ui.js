// ui.js — Canvas drawing helpers for FA6 Flamingo Shoulder Sunrise
//
// Coordinate system: canvas has CSS transform scaleX(-1).
// Landmark x → canvas x via lm.x * w (no manual mirror needed).
// CSS mirror handles visual display for both skeleton and game elements.
//
// Policy O render order (enforced by callers):
//   clearRect → skeleton connections → joint dots → game overlays → (HUD via DOM)

const TEAL   = '#00E5CC';
const AMBER  = '#FFB547';
const GREEN  = '#22C55E';
const RED    = '#FF4D6A';
const PINK   = '#F472B6';

// Full-body skeleton connections for Flamingo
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

  // Connections — cyan glow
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

  // Joint dots
  const highlight = new Set([15, 16, 19, 20]); // wrists + index tips
  const legJoints = new Set([25, 26, 27, 28]);  // knees + ankles

  const allJoints = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
  for (const idx of allJoints) {
    const lm  = landmarks[idx];
    if (!lm || (lm.visibility ?? 0) < 0.2) continue;
    const isHand = highlight.has(idx);
    const isLeg  = legJoints.has(idx);
    ctx.beginPath();
    ctx.arc(lm.x * w, lm.y * h, isHand ? 10 : isLeg ? 6 : 5, 0, Math.PI * 2);
    ctx.fillStyle = isHand ? TEAL : isLeg ? AMBER : 'rgba(0,229,204,0.5)';
    ctx.fill();
  }

  // Index fingertip dots (tap points)
  for (const idx of [19, 20]) {
    const lm = landmarks[idx];
    if (!lm || (lm.visibility ?? 0) < 0.15) continue;
    ctx.beginPath();
    ctx.arc(lm.x * w, lm.y * h, 8, 0, Math.PI * 2);
    ctx.fillStyle = PINK;
    ctx.fill();
  }
}

// Draw a green target ball
export function drawGreenBall(ctx, x, y, radius, isHit = false) {
  ctx.save();

  // Outer glow when hit
  if (isHit) {
    const grd = ctx.createRadialGradient(x, y, radius * 0.3, x, y, radius * 2.5);
    grd.addColorStop(0, 'rgba(34,197,94,0.5)');
    grd.addColorStop(1, 'rgba(34,197,94,0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(x, y, radius * 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ball fill
  const grd = ctx.createRadialGradient(x - radius * 0.3, y - radius * 0.3, radius * 0.1, x, y, radius);
  grd.addColorStop(0, isHit ? '#86EFAC' : '#4ADE80');
  grd.addColorStop(1, isHit ? '#16A34A' : '#15803D');
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = grd;
  ctx.fill();

  // Border
  ctx.strokeStyle = isHit ? '#BBF7D0' : '#22C55E';
  ctx.lineWidth   = isHit ? 3 : 2;
  ctx.stroke();

  // Highlight
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.arc(x - radius * 0.3, y - radius * 0.3, radius * 0.28, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// Draw the red penalty ball
export function drawRedBall(ctx, x, y, radius, isDropped = false) {
  ctx.save();

  // Pulse glow when dropped
  if (isDropped) {
    const grd = ctx.createRadialGradient(x, y, radius * 0.3, x, y, radius * 3);
    grd.addColorStop(0, 'rgba(255,77,106,0.6)');
    grd.addColorStop(1, 'rgba(255,77,106,0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(x, y, radius * 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ball fill
  const grd = ctx.createRadialGradient(x - radius * 0.3, y - radius * 0.3, radius * 0.1, x, y, radius);
  grd.addColorStop(0, isDropped ? '#FF8099' : '#FC5C7D');
  grd.addColorStop(1, isDropped ? '#CC0033' : '#C01040');
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = grd;
  ctx.fill();

  // Border
  ctx.strokeStyle = isDropped ? '#FFAABB' : '#FF4D6A';
  ctx.lineWidth   = isDropped ? 3 : 2;
  ctx.stroke();

  // Highlight
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.beginPath();
  ctx.arc(x - radius * 0.3, y - radius * 0.3, radius * 0.28, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// Pop effect for green ball hit or red ball drop
// progress: 0..1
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

// Score label pop ("+5" or "-5") — counter-mirrors so text reads correctly
export function drawScoreLabel(ctx, x, y, progress, label, color = GREEN) {
  if (progress >= 1 || progress > 0.6) return;
  ctx.save();
  ctx.globalAlpha = (0.6 - progress) / 0.6;

  // Un-mirror for readable text
  ctx.scale(-1, 1);
  ctx.translate(-ctx.canvas.width, 0);
  const mx = ctx.canvas.width - x;

  const sz = 22;
  ctx.font         = `bold ${sz}px "Space Grotesk", sans-serif`;
  ctx.fillStyle    = color;
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor  = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur   = 6;
  ctx.fillText(label, mx, y - progress * 60);
  ctx.restore();
}

// Ghost calibration figure — flamingo one-leg pose
export function drawCalibrationGhost(ctx, w, h) {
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
  ctx.beginPath();
  ctx.arc(cx, h * 0.18, 18, 0, Math.PI * 2);
  ctx.stroke();

  // Spine
  ctx.beginPath();
  ctx.moveTo(cx, h * 0.18 + 18);
  ctx.lineTo(cx, hipY);
  ctx.stroke();

  // Shoulders
  ctx.beginPath();
  ctx.moveTo(cx - shoulderW, shoulderY);
  ctx.lineTo(cx + shoulderW, shoulderY);
  ctx.stroke();

  // Hips
  ctx.beginPath();
  ctx.moveTo(cx - shoulderW * 0.8, hipY);
  ctx.lineTo(cx + shoulderW * 0.8, hipY);
  ctx.stroke();

  // Arms raised overhead
  ctx.beginPath();
  ctx.moveTo(cx - shoulderW, shoulderY);
  ctx.lineTo(cx - shoulderW * 1.1, h * 0.08);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx + shoulderW, shoulderY);
  ctx.lineTo(cx + shoulderW * 1.1, h * 0.08);
  ctx.stroke();

  // Standing leg
  ctx.beginPath();
  ctx.moveTo(cx, hipY);
  ctx.lineTo(cx, h * 0.80);   // knee
  ctx.lineTo(cx, h * 0.93);   // ankle
  ctx.stroke();

  // Lifted leg (horizontal)
  ctx.beginPath();
  ctx.moveTo(cx, hipY);
  ctx.lineTo(cx + shoulderW * 1.6, hipY + 8);  // lifted thigh
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.restore();
}

// Ghost for initial calibration — standing upright, arms at sides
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
  ctx.beginPath();
  ctx.arc(cx, h * 0.18, 18, 0, Math.PI * 2);
  ctx.stroke();

  // Spine
  ctx.beginPath();
  ctx.moveTo(cx, h * 0.18 + 18);
  ctx.lineTo(cx, hipY);
  ctx.stroke();

  // Shoulders
  ctx.beginPath();
  ctx.moveTo(cx - shoulderW, shoulderY);
  ctx.lineTo(cx + shoulderW, shoulderY);
  ctx.stroke();

  // Hips
  ctx.beginPath();
  ctx.moveTo(cx - shoulderW * 0.8, hipY);
  ctx.lineTo(cx + shoulderW * 0.8, hipY);
  ctx.stroke();

  // Arms relaxed at sides
  ctx.beginPath();
  ctx.moveTo(cx - shoulderW, shoulderY);
  ctx.lineTo(cx - shoulderW * 1.2, hipY - 10);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx + shoulderW, shoulderY);
  ctx.lineTo(cx + shoulderW * 1.2, hipY - 10);
  ctx.stroke();

  // Both legs
  ctx.beginPath();
  ctx.moveTo(cx - shoulderW * 0.4, hipY);
  ctx.lineTo(cx - shoulderW * 0.4, h * 0.93);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx + shoulderW * 0.4, hipY);
  ctx.lineTo(cx + shoulderW * 0.4, h * 0.93);
  ctx.stroke();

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

// Draw calibration instruction text on canvas (always visible over video)
// Counters CSS scaleX(-1) so text renders readable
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
