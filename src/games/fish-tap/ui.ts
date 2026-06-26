// ui.ts — Canvas drawing helpers for NN6 Fish Tap
// Direct port of ui.js (canvas-only functions).
// Mirror convention: CSS transform scaleX(-1) on canvas; raw lm.x * w for skeleton coords.
// Fish positions stored in canvas coords; CSS mirror handles visual display.

import type { NormalizedLandmark } from './types';

const TEAL   = '#00E5CC';
const AMBER  = '#FFB547';

const CONNECTIONS: [number, number][] = [
  [11, 12],
  [11, 23], [12, 24],
  [23, 24],
  [11, 13], [13, 15],
  [12, 14], [14, 16],
];

export function drawSkeleton(
  landmarks: NormalizedLandmark[],
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  if (!landmarks) return;

  for (const [i, j] of CONNECTIONS) {
    const a = landmarks[i], b = landmarks[j];
    if (!a || !b || (a.visibility ?? 0) < 0.2 || (b.visibility ?? 0) < 0.2) continue;
    ctx.beginPath();
    ctx.moveTo(a.x * w, a.y * h);
    ctx.lineTo(b.x * w, b.y * h);
    ctx.strokeStyle = 'rgba(0,229,204,0.6)';
    ctx.lineWidth   = 2;
    ctx.stroke();
  }

  const joints    = [11, 12, 13, 14, 15, 16, 23, 24];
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

  for (const idx of [19, 20]) {
    const lm = landmarks[idx];
    if (!lm || (lm.visibility ?? 0) < 0.15) continue;
    ctx.beginPath();
    ctx.arc(lm.x * w, lm.y * h, 8, 0, Math.PI * 2);
    ctx.fillStyle = AMBER;
    ctx.fill();
  }
}

export function drawCalibrationGhost(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const cx       = w / 2;
  const shoulderY = h * 0.28;
  const hipY      = h * 0.55;
  const shoulderW = w * 0.10;

  ctx.save();
  ctx.globalAlpha  = 0.15;
  ctx.strokeStyle  = TEAL;
  ctx.lineWidth    = 2;
  ctx.setLineDash([8, 6]);

  ctx.beginPath();
  ctx.arc(cx, h * 0.18, 18, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath(); ctx.moveTo(cx, h * 0.18 + 18); ctx.lineTo(cx, hipY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - shoulderW, shoulderY); ctx.lineTo(cx + shoulderW, shoulderY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - shoulderW * 0.8, hipY); ctx.lineTo(cx + shoulderW * 0.8, hipY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - shoulderW, shoulderY); ctx.lineTo(cx - shoulderW * 2.5, shoulderY - 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + shoulderW, shoulderY); ctx.lineTo(cx + shoulderW * 2.5, shoulderY - 10); ctx.stroke();

  ctx.setLineDash([]);
  ctx.restore();
}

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

  ctx.fillStyle    = '#FFFFFF';
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor  = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur   = 8;
  ctx.fillText(text, w / 2, boxY + boxH / 2, boxW - padding * 2);
  ctx.restore();
}

export function drawFish(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  alpha = 1,
  isMiss = false,
): void {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

  const bodyColor = isMiss ? '#FF4D6A' : '#00E5CC';
  const tailColor = isMiss ? '#cc3355' : '#00B3A0';

  const bw = radius * 1.5;
  const bh = radius * 0.9;

  ctx.fillStyle = bodyColor;
  ctx.beginPath();
  ctx.ellipse(cx, cy, bw, bh, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#0A0E17';
  const eyeX = cx - bw * 0.5;
  const eyeY = cy - bh * 0.2;
  ctx.beginPath();
  ctx.arc(eyeX, eyeY, radius * 0.12, 0, Math.PI * 2);
  ctx.fill();

  const tailTipX = cx + bw * 1.0;
  ctx.fillStyle  = tailColor;
  ctx.beginPath();
  ctx.moveTo(cx + bw * 0.7, cy - bh * 0.7);
  ctx.lineTo(tailTipX, cy);
  ctx.lineTo(cx + bw * 0.7, cy + bh * 0.7);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  ctx.beginPath();
  ctx.ellipse(cx - bw * 0.1, cy - bh * 0.4, bw * 0.35, bh * 0.25, -0.3, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export function drawHandGlow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  active = false,
): void {
  ctx.save();
  const radius = active ? 28 : 20;
  const grd    = ctx.createRadialGradient(x, y, 2, x, y, radius);
  grd.addColorStop(0, active ? 'rgba(0,229,204,0.5)' : 'rgba(255,255,255,0.25)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
