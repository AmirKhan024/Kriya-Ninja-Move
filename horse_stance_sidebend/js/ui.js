// ui.js — Canvas drawing helpers for FA8 Horse Stance Side Bend
//
// Coordinate system: canvas has CSS transform scaleX(-1).
// Draw all landmarks with raw lm.x * w (CSS flip handles display).
// No JS x-flip. Labels and text that must be readable: counter-mirror via ctx.scale(-1,1).
//
// Exported: drawSkeleton, drawTargetDisc, drawTiltIndicator, drawFoldLight, drawStanceLight,
//   drawRepPips, drawBallPop, drawScoreLabel, drawCalibrationInstruction,
//   drawHorseStanceGhost, updateCalibrationChecklist, updateCalibrationProgress

const TEAL  = '#00E5CC';
const AMBER = '#FFB547';
const GREEN = '#22C55E';
const RED   = '#FF4D6A';

const CONNECTIONS = [
  [11, 12],
  [11, 23], [12, 24],
  [23, 24],
  [11, 13], [13, 15],
  [12, 14], [14, 16],
  [23, 25], [25, 27],
  [24, 26], [26, 28],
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

  const allJoints = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
  const wristSet  = new Set([15, 16]);
  const headSet   = new Set([0]);
  for (const idx of allJoints) {
    const lm = landmarks[idx];
    if (!lm || (lm.visibility ?? 0) < 0.2) continue;
    ctx.beginPath();
    ctx.arc(lm.x * w, lm.y * h, wristSet.has(idx) ? 8 : headSet.has(idx) ? 7 : 5, 0, Math.PI * 2);
    ctx.fillStyle = wristSet.has(idx) ? AMBER : headSet.has(idx) ? TEAL : 'rgba(0,229,204,0.5)';
    ctx.fill();
  }
}

// Draw a target disc (T1 or T2)
// tier: 'T1' or 'T2'; hit: true if reached
export function drawTargetDisc(ctx, x, y, radius, hit, tier) {
  ctx.save();
  const isTier2 = tier === 'T2';

  // Glow
  const glowAlpha = hit ? 0.65 : isTier2 ? 0.22 : 0.14;
  const glowR     = radius * (hit ? 2.5 : 1.8);
  const glow      = ctx.createRadialGradient(x, y, radius * 0.3, x, y, glowR);
  glow.addColorStop(0, `rgba(34,197,94,${glowAlpha})`);
  glow.addColorStop(1, 'rgba(34,197,94,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, glowR, 0, Math.PI * 2);
  ctx.fill();

  // Ball fill
  const c0 = hit ? '#86EFAC' : isTier2 ? '#22C55E' : '#4ADE80';
  const c1 = hit ? '#16A34A' : '#064E3B';
  const grad = ctx.createRadialGradient(x - radius * 0.3, y - radius * 0.3, radius * 0.1, x, y, radius);
  grad.addColorStop(0, c0);
  grad.addColorStop(1, c1);
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.globalAlpha = hit ? 1.0 : isTier2 ? 0.70 : 0.55;
  ctx.fill();
  ctx.globalAlpha = 1.0;

  ctx.strokeStyle = hit ? '#BBF7D0' : GREEN;
  ctx.lineWidth   = hit ? 3 : 1.5;
  ctx.stroke();

  // Highlight dot
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.arc(x - radius * 0.3, y - radius * 0.3, radius * 0.22, 0, Math.PI * 2);
  ctx.fill();

  // Label counter-mirror
  ctx.save();
  ctx.scale(-1, 1);
  ctx.translate(-ctx.canvas.width, 0);
  const mx = ctx.canvas.width - x;
  ctx.font         = `bold 11px "Space Grotesk", sans-serif`;
  ctx.fillStyle    = hit ? '#BBF7D0' : 'rgba(255,255,255,0.8)';
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(tier, mx, y);
  ctx.restore();

  ctx.restore();
}

// Tilt indicator: center-zero arc with needle showing leanDeg
// placed at bottom-center of canvas
export function drawTiltIndicator(ctx, w, h, leanDeg, thresholdDeg) {
  ctx.save();
  const cx = w / 2;
  const cy = h - 60;
  const r  = 50;

  // Counter-mirror (so arc reads correctly on CSS-flipped canvas)
  ctx.scale(-1, 1);
  ctx.translate(-w, 0);
  const mx = w - cx;

  // Background arc (half circle)
  ctx.beginPath();
  ctx.arc(mx, cy, r, Math.PI, 0, false);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth   = 4;
  ctx.stroke();

  // Valid-zone arc (threshold range)
  const tRad = (thresholdDeg * Math.PI) / 180;
  ctx.beginPath();
  ctx.arc(mx, cy, r, Math.PI + tRad, Math.PI * 2 - tRad, false);
  ctx.strokeStyle = 'rgba(34,197,94,0.4)';
  ctx.lineWidth   = 4;
  ctx.stroke();

  // Threshold markers
  for (const sign of [-1, 1]) {
    const angle = Math.PI + sign * tRad + (sign > 0 ? Math.PI : 0);
    const adjAngle = sign > 0 ? (Math.PI * 2 - tRad) : (Math.PI + tRad);
    const mx2 = mx + r * Math.cos(adjAngle);
    const my2 = cy + r * Math.sin(adjAngle);
    ctx.beginPath();
    ctx.arc(mx2, my2, 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(34,197,94,0.8)';
    ctx.fill();
  }

  // Needle: leanDeg maps to angle on the half-circle
  // 0 deg lean = straight up (angle = -π/2 in standard coords, but π in arc which goes from π to 0 left to right)
  // positive lean = right on screen (after CSS flip = user leans right)
  const clampedDeg = Math.max(-80, Math.min(80, leanDeg));
  const needleAngle = Math.PI - (clampedDeg / 90) * Math.PI / 2 - Math.PI / 2;
  // Simpler: map leanDeg ∈ [-80,80] to arc angle ∈ [π, 0] → angle = π - (leanDeg+80)/160 * π
  const arcAngle = Math.PI - ((clampedDeg + 80) / 160) * Math.PI;

  const nx = mx + r * Math.cos(arcAngle);
  const ny = cy + r * Math.sin(arcAngle);
  const needleColor = Math.abs(leanDeg) >= thresholdDeg ? GREEN : 'rgba(255,255,255,0.6)';

  ctx.beginPath();
  ctx.moveTo(mx, cy);
  ctx.lineTo(nx, ny);
  ctx.strokeStyle = needleColor;
  ctx.lineWidth   = 3;
  ctx.stroke();

  // Centre dot
  ctx.beginPath();
  ctx.arc(mx, cy, 5, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.fill();

  // Degree label
  ctx.font         = 'bold 11px "Space Grotesk", sans-serif';
  ctx.fillStyle    = needleColor;
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(Math.round(Math.abs(leanDeg)) + '°', mx, cy + r + 4);

  ctx.restore();
}

// Fold light: amber circle top-left when forwardFold is true
export function drawFoldLight(ctx, w, h, active) {
  ctx.save();
  ctx.scale(-1, 1);
  ctx.translate(-w, 0);
  const x = 30, y = 100;
  ctx.beginPath();
  ctx.arc(x, y, 10, 0, Math.PI * 2);
  ctx.fillStyle = active ? '#FFB547' : 'rgba(255,181,71,0.15)';
  ctx.fill();
  ctx.strokeStyle = active ? '#F59E0B' : 'rgba(255,255,255,0.1)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.font         = 'bold 9px "Space Grotesk", sans-serif';
  ctx.fillStyle    = active ? '#FFB547' : 'rgba(160,174,192,0.5)';
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('FOLD', x, y + 13);
  ctx.restore();
}

// Stance light: amber circle below fold light when !inHorseStance
export function drawStanceLight(ctx, w, h, active) {
  ctx.save();
  ctx.scale(-1, 1);
  ctx.translate(-w, 0);
  const x = 30, y = 140;
  ctx.beginPath();
  ctx.arc(x, y, 10, 0, Math.PI * 2);
  ctx.fillStyle = active ? '#FFB547' : 'rgba(255,181,71,0.15)';
  ctx.fill();
  ctx.strokeStyle = active ? '#F59E0B' : 'rgba(255,255,255,0.1)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.font         = 'bold 9px "Space Grotesk", sans-serif';
  ctx.fillStyle    = active ? '#FFB547' : 'rgba(160,174,192,0.5)';
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('RISE', x, y + 13);
  ctx.restore();
}

// 6 rep pips across the bottom with optional T1/T2 tier-fill indicators for active rep
export function drawRepPips(ctx, w, h, repIndex, tierDone, sideOrder) {
  ctx.save();
  ctx.scale(-1, 1);
  ctx.translate(-w, 0);

  const total    = 6;
  const pipR     = 12;
  const spacing  = 36;
  const startX   = w / 2 - ((total - 1) * spacing) / 2;
  const pipY     = h - 30;

  for (let i = 0; i < total; i++) {
    const cx    = startX + i * spacing;
    const side  = sideOrder[i];
    const done  = i < repIndex;
    const active = i === repIndex;
    const future = i > repIndex;

    const baseColor = side === 'R' ? '#00E5CC' : '#F472B6';

    // Pip circle
    ctx.beginPath();
    ctx.arc(cx, pipY, pipR, 0, Math.PI * 2);
    if (done) {
      ctx.fillStyle = baseColor;
    } else if (active) {
      ctx.fillStyle = baseColor + '55';
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
    }
    ctx.fill();
    ctx.strokeStyle = active ? baseColor : done ? baseColor + 'AA' : 'rgba(255,255,255,0.15)';
    ctx.lineWidth   = active ? 2.5 : 1;
    ctx.stroke();

    // Side label
    ctx.font         = `bold ${active ? 11 : 9}px "Space Grotesk", sans-serif`;
    ctx.fillStyle    = done || active ? (future ? 'rgba(255,255,255,0.3)' : '#fff') : 'rgba(255,255,255,0.3)';
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(side, cx, pipY);

    // T1/T2 tier dots above active pip
    if (active) {
      const dotR = 5;
      const dotY = pipY - pipR - 14;
      // T1
      ctx.beginPath();
      ctx.arc(cx - 8, dotY, dotR, 0, Math.PI * 2);
      ctx.fillStyle = tierDone && tierDone.T1 ? GREEN : 'rgba(255,255,255,0.15)';
      ctx.fill();
      ctx.strokeStyle = tierDone && tierDone.T1 ? GREEN : 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // T2
      ctx.beginPath();
      ctx.arc(cx + 8, dotY, dotR, 0, Math.PI * 2);
      ctx.fillStyle = tierDone && tierDone.T2 ? GREEN : 'rgba(255,255,255,0.15)';
      ctx.fill();
      ctx.strokeStyle = tierDone && tierDone.T2 ? GREEN : 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  ctx.restore();
}

export function drawBallPop(ctx, x, y, progress, color) {
  if (progress >= 1) return;
  ctx.save();
  const r     = 22 + progress * 42;
  const alpha = (1 - progress) * 0.85;
  ctx.globalAlpha  = alpha;
  ctx.strokeStyle  = color || GREEN;
  ctx.lineWidth    = 3.5;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export function drawScoreLabel(ctx, x, y, progress, label, color) {
  if (progress >= 1 || progress > 0.6) return;
  ctx.save();
  ctx.globalAlpha = (0.6 - progress) / 0.6;
  ctx.scale(-1, 1);
  ctx.translate(-ctx.canvas.width, 0);
  const mx = ctx.canvas.width - x;
  ctx.font         = `bold 22px "Space Grotesk", sans-serif`;
  ctx.fillStyle    = color || GREEN;
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor  = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur   = 6;
  ctx.fillText(label, mx, y - progress * 60);
  ctx.restore();
}

// Ghost figure — wide horse stance with arms at sides
export function drawHorseStanceGhost(ctx, w, h) {
  const cx        = w / 2;
  const shoulderY = h * 0.28;
  const hipY      = h * 0.55;
  const shoulderW = w * 0.12;
  const stanceW   = w * 0.22;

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
  // Hips wide
  ctx.beginPath(); ctx.moveTo(cx - stanceW * 0.7, hipY); ctx.lineTo(cx + stanceW * 0.7, hipY); ctx.stroke();
  // Arms relaxed
  ctx.beginPath(); ctx.moveTo(cx - shoulderW, shoulderY); ctx.lineTo(cx - shoulderW * 1.2, hipY - 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + shoulderW, shoulderY); ctx.lineTo(cx + shoulderW * 1.2, hipY - 10); ctx.stroke();
  // Left leg wide (outward)
  ctx.beginPath(); ctx.moveTo(cx - stanceW * 0.5, hipY); ctx.lineTo(cx - stanceW, h * 0.93); ctx.stroke();
  // Right leg wide (outward)
  ctx.beginPath(); ctx.moveTo(cx + stanceW * 0.5, hipY); ctx.lineTo(cx + stanceW, h * 0.93); ctx.stroke();

  ctx.setLineDash([]);
  ctx.restore();
}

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
