// ui.ts — Canvas drawing helpers for KS4 Elephant Stance
//
// Coordinate system: canvas has CSS transform scaleX(-1).
// Landmark x → canvas x via lm.x * w (no manual mirror — CSS flip handles display).
// Policy: CSS-flip canvas, draw raw landmark coords.
//
// Render order (enforced by callers):
//   clearRect → skeleton → green balls → cave zone circles → depth gauge → pop effects → HUD
//
// DOM functions (updateCalibrationChecklist, updateCalibrationProgress) removed —
// the game-layer handles UI state via React.

import type { NormalizedLandmark } from './types';

const TEAL  = '#00E5CC';
const AMBER = '#FFB547';
const GREEN = '#22C55E';

// Full-body skeleton connections (legs emphasised for squat)
const CONNECTIONS: [number, number][] = [
  [11, 12],           // Shoulders
  [11, 23], [12, 24], // Torso sides
  [23, 24],           // Hips
  [11, 13], [13, 15], // Left arm
  [12, 14], [14, 16], // Right arm
  [23, 25], [25, 27], // Left leg
  [27, 29], [29, 31], // Left heel-foot
  [24, 26], [26, 28], // Right leg
  [28, 30], [30, 32], // Right heel-foot
];

export function drawSkeleton(
  landmarks: NormalizedLandmark[],
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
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
    ctx.shadowColor = 'rgba(0,229,204,0.4)';
    ctx.shadowBlur  = 6;
    ctx.stroke();
    ctx.shadowBlur  = 0;
  }

  // Emphasise knee and ankle joints for squat tracking
  const kneeAnkle = new Set([25, 26, 27, 28, 29, 30, 31, 32]);
  const allJoints = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
  for (const idx of allJoints) {
    const lm = landmarks[idx];
    if (!lm || (lm.visibility ?? 0) < 0.2) continue;
    const isFoot = kneeAnkle.has(idx);
    const isHead = idx === 0;
    ctx.beginPath();
    ctx.arc(lm.x * w, lm.y * h, isFoot ? 8 : isHead ? 7 : 5, 0, Math.PI * 2);
    ctx.fillStyle = isFoot ? AMBER : isHead ? TEAL : 'rgba(0,229,204,0.5)';
    ctx.fill();
  }
}

// Draw a single ball (KNEE_L, KNEE_R, or HIP_DEPTH)
// tier: 0 = knee-L/R, 1 = hip-depth
export function drawBall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  busted: boolean,
  tier: number,
): void {
  ctx.save();

  const glowAlpha = busted ? 0.65 : 0.15 + tier * 0.12;
  const glowR     = radius * (busted ? 2.5 : 1.8);
  const glow      = ctx.createRadialGradient(x, y, radius * 0.3, x, y, glowR);
  glow.addColorStop(0, `rgba(34,197,94,${glowAlpha})`);
  glow.addColorStop(1, 'rgba(34,197,94,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, glowR, 0, Math.PI * 2);
  ctx.fill();

  const c0 = busted ? '#86EFAC' : (tier === 1 ? '#22C55E' : '#4ADE80');
  const c1 = busted ? '#16A34A' : '#064E3B';
  const grad = ctx.createRadialGradient(x - radius * 0.3, y - radius * 0.3, radius * 0.1, x, y, radius);
  grad.addColorStop(0, c0);
  grad.addColorStop(1, c1);
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.globalAlpha = busted ? 1.0 : 0.55 + tier * 0.15;
  ctx.fill();
  ctx.globalAlpha = 1.0;

  ctx.strokeStyle = busted ? '#BBF7D0' : GREEN;
  ctx.lineWidth   = busted ? 3 : 1.5;
  ctx.stroke();

  // Highlight dot
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.arc(x - radius * 0.3, y - radius * 0.3, radius * 0.25, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// Draw a cave zone marker (pulsing red circle)
export function drawCaveZone(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  active: boolean,
): void {
  ctx.save();

  const alpha = active ? 0.45 : 0.15;
  const glow  = ctx.createRadialGradient(x, y, radius * 0.5, x, y, radius * 2.2);
  glow.addColorStop(0, `rgba(239,68,68,${alpha})`);
  glow.addColorStop(1, 'rgba(239,68,68,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, radius * 2.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = active ? 'rgba(239,68,68,0.85)' : 'rgba(239,68,68,0.35)';
  ctx.lineWidth   = active ? 2.5 : 1.5;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.arc(x, y, radius * 1.2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.restore();
}

// Pop ring effect
export function drawBallPop(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  progress: number,
  color: string = GREEN,
): void {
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
export function drawScoreLabel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  progress: number,
  label: string,
  color: string = GREEN,
): void {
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

// Depth gauge — vertical bar on left edge
// depthNorm: 0 = standing, 1 = parallel squat, >1 = deeper
export function drawDepthGauge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  depthNorm: number,
): void {
  ctx.save();
  const gx      = 20;
  const gBottom = h * 0.90;
  const gTop    = h * 0.10;
  const gH      = gBottom - gTop;
  const gWidth  = 10;

  // Background track
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.beginPath();
  ctx.roundRect(gx, gTop, gWidth, gH, 5);
  ctx.fill();

  // Colour fill: red → amber → green with depth
  const fillFrac = Math.min(1, depthNorm / 1.1);
  const fillH    = gH * fillFrac;
  const hue      = fillFrac < 0.5
    ? `rgba(239,68,68,${0.5 + fillFrac})`
    : fillFrac < 0.85
      ? `rgba(255,181,71,${0.6 + fillFrac * 0.3})`
      : `rgba(34,197,94,${0.7 + fillFrac * 0.3})`;
  ctx.fillStyle = hue;
  ctx.beginPath();
  ctx.roundRect(gx, gBottom - fillH, gWidth, fillH, 5);
  ctx.fill();

  // Dashed marker at ~91% = parallel depth threshold (depthNorm=1.0 → fillFrac=0.909)
  const parallelY = gBottom - gH * (1.0 / 1.1);
  ctx.strokeStyle = 'rgba(34,197,94,0.8)';
  ctx.lineWidth   = 1.5;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(gx - 4, parallelY);
  ctx.lineTo(gx + gWidth + 4, parallelY);
  ctx.stroke();
  ctx.setLineDash([]);

  // "Parallel" label (counter-mirror)
  ctx.save();
  ctx.scale(-1, 1);
  ctx.translate(-w, 0);
  ctx.font         = 'bold 9px "Space Grotesk", sans-serif';
  ctx.fillStyle    = 'rgba(34,197,94,0.8)';
  ctx.textAlign    = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('parallel', w - (gx + gWidth + 8), parallelY);
  ctx.restore();

  ctx.restore();
}

// Calibration: ghost figure standing upright with wide stance
export function drawStandingGhost(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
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
  // Arms relaxed
  ctx.beginPath(); ctx.moveTo(cx - shoulderW, shoulderY); ctx.lineTo(cx - shoulderW * 1.2, hipY - 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + shoulderW, shoulderY); ctx.lineTo(cx + shoulderW * 1.2, hipY - 10); ctx.stroke();
  // Wide-stance legs (feet farther apart)
  ctx.beginPath(); ctx.moveTo(cx - shoulderW * 0.4, hipY); ctx.lineTo(cx - shoulderW * 1.1, h * 0.93); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + shoulderW * 0.4, hipY); ctx.lineTo(cx + shoulderW * 1.1, h * 0.93); ctx.stroke();

  ctx.setLineDash([]);
  ctx.restore();
}

// Ghost figure — wide squat pose
export function drawSquatGhost(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  const cx        = w / 2;
  const shoulderY = h * 0.28;
  const hipY      = h * 0.62;   // hips lower than standing
  const shoulderW = w * 0.10;

  ctx.save();
  ctx.globalAlpha = 0.15;
  ctx.strokeStyle = TEAL;
  ctx.lineWidth   = 2;
  ctx.setLineDash([8, 6]);

  // Head
  ctx.beginPath(); ctx.arc(cx, h * 0.18, 18, 0, Math.PI * 2); ctx.stroke();
  // Spine (slightly forward lean)
  ctx.beginPath(); ctx.moveTo(cx, h * 0.18 + 18); ctx.lineTo(cx, hipY); ctx.stroke();
  // Shoulders
  ctx.beginPath(); ctx.moveTo(cx - shoulderW, shoulderY); ctx.lineTo(cx + shoulderW, shoulderY); ctx.stroke();
  // Hips wide
  ctx.beginPath(); ctx.moveTo(cx - shoulderW * 1.2, hipY); ctx.lineTo(cx + shoulderW * 1.2, hipY); ctx.stroke();
  // Arms out for balance
  ctx.beginPath(); ctx.moveTo(cx - shoulderW, shoulderY); ctx.lineTo(cx - shoulderW * 2.2, shoulderY + 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + shoulderW, shoulderY); ctx.lineTo(cx + shoulderW * 2.2, shoulderY + 10); ctx.stroke();
  // Wide legs angled out
  ctx.beginPath(); ctx.moveTo(cx - shoulderW * 1.2, hipY); ctx.lineTo(cx - shoulderW * 1.4, h * 0.93); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + shoulderW * 1.2, hipY); ctx.lineTo(cx + shoulderW * 1.4, h * 0.93); ctx.stroke();

  ctx.setLineDash([]);
  ctx.restore();
}

// Draw calibration instruction text on canvas — counter-mirrors for readability
export function drawCalibrationInstruction(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  text: string,
): void {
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

// Draw hold-progress arc around HIP_DEPTH ball
export function drawHoldArc(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  fraction: number,
): void {
  if (fraction <= 0) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(34,197,94,0.85)';
  ctx.lineWidth   = 4;
  ctx.lineCap     = 'round';
  ctx.beginPath();
  ctx.arc(x, y, radius + 8, -Math.PI / 2, -Math.PI / 2 + fraction * Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}
