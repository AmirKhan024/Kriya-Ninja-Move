// ui.ts — Canvas drawing helpers for KS6 Snake Coil
//
// Coordinate system: canvas has CSS transform scaleX(-1).
// Landmark x → canvas x via lm.x * w (no manual mirror — CSS flip handles display).
// z is NEVER mirrored — all rotation math uses raw z.
//
// Render order (enforced by callers):
//   clearRect → skeleton → rotation target → twist dial → hip/stance lights → pop effects
//
// DOM functions (updateCalibrationChecklist, updateCalibrationProgress) are NOT ported here —
// the game-layer handles UI state via React callbacks.

import type { NormalizedLandmark } from './types';

const TEAL  = '#00E5CC';
const AMBER = '#FFB547';
const GREEN = '#22C55E';
const RED   = '#FF4D6A';

const CONNECTIONS: [number, number][] = [
  [11, 12],
  [11, 23], [12, 24],
  [23, 24],
  [11, 13], [13, 15],
  [12, 14], [14, 16],
  [23, 25], [25, 27],
  [24, 26], [26, 28],
];

export function drawSkeleton(
  landmarks: NormalizedLandmark[] | null,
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
    ctx.stroke();
  }

  const wristSet = new Set([15, 16]);
  const headSet  = new Set([0]);
  const joints   = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
  for (const idx of joints) {
    const lm = landmarks[idx];
    if (!lm || (lm.visibility ?? 0) < 0.2) continue;
    const isWrist = wristSet.has(idx);
    const isHead  = headSet.has(idx);
    ctx.beginPath();
    ctx.arc(lm.x * w, lm.y * h, isWrist ? 9 : isHead ? 7 : 5, 0, Math.PI * 2);
    ctx.fillStyle = isWrist ? AMBER : isHead ? TEAL : 'rgba(0,229,204,0.5)';
    ctx.fill();
  }
}

// Rotation target disc (L or R side, reached state)
export function drawRotationTarget(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  side: 'R' | 'L',
  reached: boolean,
): void {
  ctx.save();

  const color = side === 'R' ? GREEN : TEAL;

  // Outer glow
  const glowAlpha = reached ? 0.7 : 0.2;
  const glowR     = radius * (reached ? 2.8 : 2.0);
  const glow      = ctx.createRadialGradient(cx, cy, radius * 0.3, cx, cy, glowR);
  glow.addColorStop(0, `rgba(34,197,94,${glowAlpha})`);
  glow.addColorStop(1, 'rgba(34,197,94,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
  ctx.fill();

  // Ball fill
  const c0   = reached ? '#86EFAC' : (side === 'R' ? '#4ADE80' : '#00E5CC');
  const c1   = reached ? '#16A34A' : '#064E3B';
  const grad = ctx.createRadialGradient(cx - radius * 0.3, cy - radius * 0.3, radius * 0.1, cx, cy, radius);
  grad.addColorStop(0, c0);
  grad.addColorStop(1, c1);
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.globalAlpha = reached ? 1.0 : 0.72;
  ctx.fill();
  ctx.globalAlpha = 1.0;

  // Border
  ctx.strokeStyle = reached ? '#BBF7D0' : color;
  ctx.lineWidth   = reached ? 3 : 2;
  ctx.stroke();

  // Highlight dot
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.arc(cx - radius * 0.3, cy - radius * 0.3, radius * 0.25, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// Twist dial — horizontal center-zero indicator at bottom of canvas
// Shows thoracicRotEMA; needle goes green when rotation exceeds threshold
export function drawTwistDial(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  rotEMA: number,
  rotThreshold: number,
  rotFull: number,
): void {
  ctx.save();

  const cy      = h * 0.88;
  const cxMid   = w / 2;
  const trackW  = w * 0.42;
  const trackH  = 14;
  const trackX  = cxMid - trackW / 2;
  const scale   = (trackW / 2) / rotFull;

  // Background track
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.roundRect(trackX, cy - trackH / 2, trackW, trackH, 7);
  ctx.fill();

  // Threshold zone fill (valid rotation zone, amber)
  const tPos = rotThreshold * scale;
  ctx.fillStyle = 'rgba(245,158,11,0.12)';
  ctx.fillRect(cxMid - trackW / 2, cy - trackH / 2, cxMid - trackW / 2 + tPos - (cxMid - trackW / 2), trackH);

  // Threshold markers at ±ROT_THRESHOLD
  ctx.strokeStyle = 'rgba(245,158,11,0.6)';
  ctx.lineWidth   = 1.5;
  ctx.setLineDash([3, 3]);
  ctx.beginPath(); ctx.moveTo(cxMid + tPos, cy - trackH); ctx.lineTo(cxMid + tPos, cy + trackH); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cxMid - tPos, cy - trackH); ctx.lineTo(cxMid - tPos, cy + trackH); ctx.stroke();
  ctx.setLineDash([]);

  // Centre mark
  ctx.strokeStyle = 'rgba(255,255,255,0.3)';
  ctx.lineWidth   = 1;
  ctx.beginPath(); ctx.moveTo(cxMid, cy - trackH * 0.9); ctx.lineTo(cxMid, cy + trackH * 0.9); ctx.stroke();

  // Needle
  const clampedRot = Math.max(-rotFull, Math.min(rotFull, rotEMA));
  const needleX    = cxMid + clampedRot * scale;
  const needleH    = trackH + 10;
  const inZone     = Math.abs(rotEMA) > rotThreshold;
  const color      = inZone ? GREEN : TEAL;

  ctx.strokeStyle = color;
  ctx.lineWidth   = 3.5;
  ctx.shadowColor = color;
  ctx.shadowBlur  = 10;
  ctx.beginPath();
  ctx.moveTo(needleX, cy - needleH / 2);
  ctx.lineTo(needleX, cy + needleH / 2);
  ctx.stroke();
  ctx.shadowBlur = 0;

  // "TWIST" label — counter-mirrored so text reads correctly after CSS flip
  ctx.save();
  ctx.scale(-1, 1);
  ctx.translate(-w, 0);
  ctx.font         = 'bold 10px "Space Grotesk", sans-serif';
  ctx.fillStyle    = 'rgba(255,255,255,0.45)';
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('TWIST', w - cxMid, cy + trackH / 2 + 4);
  ctx.restore();

  ctx.restore();
}

// Hip-square light — amber circle top-right area of canvas when hips are turning
export function drawHipLight(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isFault: boolean,
): void {
  ctx.save();
  const cx = w * 0.86;
  const cy = h * 0.12;
  const r  = 10;

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle   = isFault ? 'rgba(245,158,11,0.9)' : 'rgba(255,255,255,0.08)';
  ctx.shadowColor = isFault ? AMBER : 'transparent';
  ctx.shadowBlur  = isFault ? 14 : 0;
  ctx.fill();
  ctx.shadowBlur  = 0;

  ctx.strokeStyle = isFault ? AMBER : 'rgba(255,255,255,0.15)';
  ctx.lineWidth   = 2;
  ctx.stroke();

  // Label — counter-mirrored
  ctx.save();
  ctx.scale(-1, 1);
  ctx.translate(-w, 0);
  ctx.font         = 'bold 9px "Space Grotesk", sans-serif';
  ctx.fillStyle    = isFault ? AMBER : 'rgba(255,255,255,0.3)';
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('HIP', w - cx, cy + r + 3);
  ctx.restore();

  ctx.restore();
}

// Stance light — amber circle beside hip light when user rises out of stance
export function drawStanceLight(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  isFault: boolean,
): void {
  ctx.save();
  const cx = w * 0.86;
  const cy = h * 0.20;
  const r  = 10;

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle   = isFault ? 'rgba(245,158,11,0.9)' : 'rgba(255,255,255,0.08)';
  ctx.shadowColor = isFault ? AMBER : 'transparent';
  ctx.shadowBlur  = isFault ? 14 : 0;
  ctx.fill();
  ctx.shadowBlur  = 0;

  ctx.strokeStyle = isFault ? AMBER : 'rgba(255,255,255,0.15)';
  ctx.lineWidth   = 2;
  ctx.stroke();

  ctx.save();
  ctx.scale(-1, 1);
  ctx.translate(-w, 0);
  ctx.font         = 'bold 9px "Space Grotesk", sans-serif';
  ctx.fillStyle    = isFault ? AMBER : 'rgba(255,255,255,0.3)';
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('LOW', w - cx, cy + r + 3);
  ctx.restore();

  ctx.restore();
}

// Pop ring effect (orb bust and compensation feedback)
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

// Standing ghost — calibration reference figure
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

  ctx.beginPath(); ctx.arc(cx, h * 0.18, 18, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx, h * 0.18 + 18); ctx.lineTo(cx, hipY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - shoulderW, shoulderY); ctx.lineTo(cx + shoulderW, shoulderY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - shoulderW * 0.8, hipY); ctx.lineTo(cx + shoulderW * 0.8, hipY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - shoulderW, shoulderY); ctx.lineTo(cx - shoulderW * 1.4, hipY + 8); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + shoulderW, shoulderY); ctx.lineTo(cx + shoulderW * 1.4, hipY + 8); ctx.stroke();
  // Wide low stance legs
  ctx.beginPath(); ctx.moveTo(cx - shoulderW * 0.8, hipY); ctx.lineTo(cx - shoulderW * 1.6, h * 0.93); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + shoulderW * 0.8, hipY); ctx.lineTo(cx + shoulderW * 1.6, h * 0.93); ctx.stroke();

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

// Unused color export to satisfy lint if needed
void RED;
