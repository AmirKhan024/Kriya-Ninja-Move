// ui.ts — Canvas drawing helpers for BB7 Cat Stance
// Direct port of ui.js — logic is identical, only TypeScript types added.
// DO NOT MODIFY DRAWING LOGIC.
//
// Coordinate system: canvas has CSS transform scaleX(-1).
// Landmark x → canvas x via lm.x * w (no manual mirror — CSS flip handles display).
// Draw raw landmark coords; counter-mirror ONLY for text that must be readable.
// z is NEVER mirrored.

import type { NormalizedLandmark, CheckItem } from './types';

const TEAL   = '#00E5CC';
const AMBER  = '#FFB547';
const GREEN  = '#22C55E';
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const RED    = '#FF4D6A';
const PURPLE = '#a855f7';

// Full-body skeleton connections for Cat Stance (includes heel/foot landmarks)
const CONNECTIONS: [number, number][] = [
  [11, 12],
  [11, 23], [12, 24],
  [23, 24],
  [11, 13], [13, 15],
  [12, 14], [14, 16],
  [23, 25], [25, 27], [27, 29], [29, 31],
  [24, 26], [26, 28], [28, 30], [30, 32],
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
    ctx.stroke();
  }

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
export function drawTapTarget(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  elapsed: number,
  windowMs: number,
  isHit: boolean,
  flashAlpha: number,
): void {
  ctx.save();

  const glow = ctx.createRadialGradient(x, y, radius * 0.3, x, y, radius * 2.2);
  glow.addColorStop(0, isHit ? 'rgba(255,255,255,0.4)' : 'rgba(0,229,204,0.35)');
  glow.addColorStop(1, 'rgba(0,229,204,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, radius * 2.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = isHit
    ? `rgba(255,255,255,${flashAlpha ?? 0.9})`
    : 'rgba(0,229,204,0.25)';
  ctx.fill();
  ctx.strokeStyle = isHit ? '#FFFFFF' : TEAL;
  ctx.lineWidth   = 2.5;
  ctx.stroke();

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
export function drawWeightMeter(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  driftFraction: number,
): void {
  ctx.save();

  const barW  = Math.min(220, w * 0.35);
  const barH  = 14;
  const barX  = (w - barW) / 2;
  const barY  = h - 52;

  ctx.scale(-1, 1);
  ctx.translate(-w, 0);
  const mx = w - barX - barW;

  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.beginPath();
  ctx.roundRect(mx - 6, barY - 20, barW + 12, barH + 28, 8);
  ctx.fill();

  ctx.font = '700 11px "Space Grotesk", sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.textAlign = 'center';
  ctx.fillText('WEIGHT BACK', mx + barW / 2, barY - 6);

  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.beginPath();
  ctx.roundRect(mx, barY, barW, barH, 4);
  ctx.fill();

  const fillW = Math.min(barW, Math.max(2, driftFraction * barW));
  const color = driftFraction < 0.6 ? '#22C55E' : driftFraction < 0.85 ? '#FFB547' : '#FF4D6A';
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(mx, barY, fillW, barH, 4);
  ctx.fill();

  ctx.restore();
}

// Fault indicator light (WT / BH / FP)
export function drawFaultLight(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  label: string,
  active: boolean,
): void {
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
export function drawSwayRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  swayPx: number,
): void {
  ctx.save();
  const r = Math.max(8, swayPx);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = swayPx > 30 ? 'rgba(255,181,71,0.5)' : 'rgba(0,229,204,0.3)';
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

// Pop ring effect — progress is elapsed/maxDuration (0–1) OR raw elapsed ms
// Signature preserved exactly as in ui.js (progress may be raw ms value)
// _ignored matches the 6th arg passed from activity.ts (JavaScript silently discards extra args)
export function drawBallPop(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  progress: number,
  color: string | number = GREEN,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _ignored?: unknown,
): void {
  if (progress >= 1) return;
  ctx.save();
  const r     = 22 + progress * 42;
  const alpha = (1 - progress) * 0.85;
  ctx.globalAlpha  = alpha;
  ctx.strokeStyle  = typeof color === 'string' ? color : GREEN;
  ctx.lineWidth    = 3.5;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// Score/label floating up — counter-mirrors canvas for readability
// Signature preserved exactly as in ui.js
export function drawScoreLabel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  progress: number,
  label: number | boolean,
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
  ctx.fillText(String(label), mx, y - progress * 60);
  ctx.restore();
}

// Set progress label drawn on canvas — counter-mirrored
export function drawSetProgressLabel(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  text: string,
): void {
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

// Large countdown numbers — counter-mirrored
export function drawCountdown(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  n: number,
): void {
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

// Calibration instruction text box — counter-mirrored for readability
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

// Ghost figure — standing upright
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
  ctx.beginPath(); ctx.moveTo(cx - shoulderW, shoulderY); ctx.lineTo(cx - shoulderW * 1.2, hipY - 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + shoulderW, shoulderY); ctx.lineTo(cx + shoulderW * 1.2, hipY - 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - shoulderW * 0.4, hipY); ctx.lineTo(cx - shoulderW * 0.4, h * 0.93); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + shoulderW * 0.4, hipY); ctx.lineTo(cx + shoulderW * 0.4, h * 0.93); ctx.stroke();

  ctx.setLineDash([]);
  ctx.restore();
}

// Ghost figure — Cat Stance (back-weighted stagger, front toes barely touching)
export function drawCatStanceGhost(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  backIsRight: boolean,
): void {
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
  const backFootY = h * 0.90;
  ctx.beginPath(); ctx.moveTo(cx + (backX - cx) * 0.8, hipY); ctx.lineTo(backX, backFootY); ctx.stroke();
  const frontKneeY = h * 0.72;
  const frontFootY = h * 0.86;
  ctx.beginPath(); ctx.moveTo(cx + (frontX - cx) * 0.8, hipY); ctx.lineTo(frontX, frontKneeY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(frontX, frontKneeY); ctx.lineTo(frontX, frontFootY); ctx.stroke();
  ctx.beginPath(); ctx.arc(frontX, frontFootY, 4, 0, Math.PI * 2); ctx.stroke();

  ctx.setLineDash([]);
  ctx.restore();
}

// Update calibration checklist DOM items (for use from React via React state)
export function buildChecklistHTML(checks: CheckItem[]): string {
  return checks
    .map(c => `<div class="check-item ${c.pass ? 'pass' : ''}">${c.pass ? '✓' : '○'} ${c.label}</div>`)
    .join('');
}

// Compute calibration progress ring strokeDashoffset
export function getProgressDashOffset(fraction: number): number {
  const circumference = 2 * Math.PI * 35;
  return circumference * (1 - fraction);
}
