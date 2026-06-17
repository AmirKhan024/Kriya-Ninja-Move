// ui.js — Canvas drawing helpers for NN6 Fish Tap
// NOTE: canvas has CSS transform: scaleX(-1). Landmark x coords map directly
//       to canvas coords (no manual mirror needed for skeleton drawing).
//       For game elements (fish), positions are stored in canvas coords.

const TEAL  = '#00E5CC';
const AMBER = '#FFB547';
const WHITE_80 = 'rgba(255,255,255,0.8)';

// Upper-body skeleton connections used for Fish Tap
const CONNECTIONS = [
  [11, 12],           // Shoulders
  [11, 23], [12, 24], // Torso sides
  [23, 24],           // Hips
  [11, 13], [13, 15], // Left arm
  [12, 14], [14, 16], // Right arm
];

export function drawSkeleton(landmarks, ctx, w, h) {
  if (!landmarks) return;

  for (const [i, j] of CONNECTIONS) {
    const a = landmarks[i];
    const b = landmarks[j];
    if (!a || !b || (a.visibility ?? 0) < 0.2 || (b.visibility ?? 0) < 0.2) continue;

    ctx.beginPath();
    // Raw landmark.x maps to canvas coords (CSS mirror handles display)
    ctx.moveTo(a.x * w, a.y * h);
    ctx.lineTo(b.x * w, b.y * h);
    ctx.strokeStyle = 'rgba(0,229,204,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Joint dots — wrists highlighted for Fish Tap
  const joints = [11, 12, 13, 14, 15, 16, 23, 24];
  const handJoints = new Set([15, 16, 19, 20]);

  for (const idx of joints) {
    const lm = landmarks[idx];
    if (!lm || (lm.visibility ?? 0) < 0.2) continue;
    const isHand = handJoints.has(idx);
    ctx.beginPath();
    ctx.arc(lm.x * w, lm.y * h, isHand ? 10 : 5, 0, Math.PI * 2);
    ctx.fillStyle = isHand ? TEAL : 'rgba(0,229,204,0.5)';
    ctx.fill();
  }

  // Also draw index finger tips if visible
  for (const idx of [19, 20]) {
    const lm = landmarks[idx];
    if (!lm || (lm.visibility ?? 0) < 0.15) continue;
    ctx.beginPath();
    ctx.arc(lm.x * w, lm.y * h, 8, 0, Math.PI * 2);
    ctx.fillStyle = AMBER;
    ctx.fill();
  }
}

// Ghost figure for calibration — upper body, arms raised
export function drawCalibrationGhost(ctx, w, h) {
  const cx = w / 2;
  const shoulderY = h * 0.28;
  const hipY = h * 0.55;
  const shoulderW = w * 0.10;

  ctx.save();
  ctx.globalAlpha = 0.15;
  ctx.strokeStyle = TEAL;
  ctx.lineWidth = 2;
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

  // Arms out to sides
  ctx.beginPath();
  ctx.moveTo(cx - shoulderW, shoulderY);
  ctx.lineTo(cx - shoulderW * 2.5, shoulderY - 10);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx + shoulderW, shoulderY);
  ctx.lineTo(cx + shoulderW * 2.5, shoulderY - 10);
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
  const ring = document.getElementById('calibration-progress');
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

// Draw calibration instruction directly on canvas (guaranteed visible)
export function drawCalibrationInstruction(ctx, w, h, text) {
  if (!text) return;
  ctx.save();

  // Counter CSS scaleX(-1) so text renders readable
  ctx.scale(-1, 1);
  ctx.translate(-w, 0);

  const fontSize = Math.max(18, Math.round(w * 0.028));
  ctx.font = `700 ${fontSize}px "Space Grotesk", sans-serif`;

  const padding = Math.round(fontSize * 0.55);
  const measured = ctx.measureText(text);
  const boxW = Math.min(measured.width + padding * 2, w * 0.90);
  const boxH = fontSize + padding * 2;
  const boxX = (w - boxW) / 2;
  const boxY = Math.max(16, h * 0.025);

  ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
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

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur = 8;
  ctx.fillText(text, w / 2, boxY + boxH / 2, boxW - padding * 2);

  ctx.restore();
}

// Draw a fish at given canvas coordinates
// cx, cy — center in canvas coords (pre-CSS-mirror)
// radius — hitbox radius
// alpha — opacity 0..1
// isMiss — red tint for fish that escaped
export function drawFish(ctx, cx, cy, radius, alpha = 1, isMiss = false) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

  const bodyColor = isMiss ? '#FF4D6A' : '#00E5CC';
  const tailColor = isMiss ? '#cc3355' : '#00B3A0';

  // Body ellipse (wider than tall)
  const bw = radius * 1.5;
  const bh = radius * 0.9;

  ctx.fillStyle = bodyColor;
  ctx.beginPath();
  ctx.ellipse(cx, cy, bw, bh, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eye — canvas-left side (appears screen-right = leading front after CSS mirror)
  ctx.fillStyle = '#0A0E17';
  const eyeX = cx - bw * 0.5;
  const eyeY = cy - bh * 0.2;
  ctx.beginPath();
  ctx.arc(eyeX, eyeY, radius * 0.12, 0, Math.PI * 2);
  ctx.fill();

  // Tail — triangle on the left (fish swim right in canvas == left on screen)
  // Fish move leftward in canvas, so tail is on the right side
  const tailTipX = cx + bw * 1.0;
  ctx.fillStyle = tailColor;
  ctx.beginPath();
  ctx.moveTo(cx + bw * 0.7, cy - bh * 0.7);
  ctx.lineTo(tailTipX, cy);
  ctx.lineTo(cx + bw * 0.7, cy + bh * 0.7);
  ctx.closePath();
  ctx.fill();

  // Fin highlight
  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  ctx.beginPath();
  ctx.ellipse(cx - bw * 0.1, cy - bh * 0.4, bw * 0.35, bh * 0.25, -0.3, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// Draw a scored fish pop (expanding ring animation)
export function drawFishPop(ctx, cx, cy, radius, progress) {
  ctx.save();
  const r = radius + progress * radius * 1.5;
  const alpha = 1 - progress;
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = '#00E5CC';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  // Score label
  if (progress < 0.5) {
    ctx.globalAlpha = (0.5 - progress) * 2;
    ctx.font = `bold ${Math.round(radius * 0.8)}px "Space Grotesk", sans-serif`;
    ctx.fillStyle = '#00E5CC';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.scale(-1, 1);
    ctx.fillText('+', -(cx), cy - radius);
  }
  ctx.restore();
}

// Draw hand glow at palm position
export function drawHandGlow(ctx, x, y, active = false) {
  ctx.save();
  const radius = active ? 28 : 20;
  const grd = ctx.createRadialGradient(x, y, 2, x, y, radius);
  grd.addColorStop(0, active ? 'rgba(0,229,204,0.5)' : 'rgba(255,255,255,0.25)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
