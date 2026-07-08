// ui.ts — Canvas drawing helpers for FA9 Cross-Body Reach
//
// Coordinate system: canvas has CSS transform scaleX(-1).
// Draw all landmarks with raw lm.x * w (CSS flip handles display).
// No JS x-flip. Labels and text that must be readable: counter-mirror via ctx.scale(-1,1).
//
// Cloned from standing-hip-opener/ui.ts — hold-countdown ring + rep-pip helper reused as-is.
// Adds a chest-midline guide line as a visual cue for the cross-reach target.

import type { NormalizedLandmark } from './types';

const TEAL  = '#00E5CC';
const AMBER = '#FFB547';
const GREEN = '#22C55E';
const RED   = '#FF4D6A';

const CONNECTIONS: [number, number][] = [
  [11, 12],
  [11, 13], [13, 15],
  [12, 14], [14, 16],
  [11, 23], [12, 24],
  [23, 24],
];

export function drawSkeleton(landmarks: NormalizedLandmark[], ctx: CanvasRenderingContext2D, w: number, h: number): void {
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

  const allJoints = [0, 11, 12, 13, 14, 15, 16, 23, 24];
  const wristSet  = new Set([15, 16]);
  const headSet   = new Set([0]);
  for (const idx of allJoints) {
    const lm = landmarks[idx];
    if (!lm || (lm.visibility ?? 0) < 0.2) continue;
    ctx.beginPath();
    ctx.arc(lm.x * w, lm.y * h, wristSet.has(idx) ? 6 : headSet.has(idx) ? 7 : 5, 0, Math.PI * 2);
    ctx.fillStyle = wristSet.has(idx) ? AMBER : headSet.has(idx) ? TEAL : 'rgba(0,229,204,0.5)';
    ctx.fill();
  }
}

// Chest-midline guide — subtle vertical dashed line at the locked shoulder midpoint
export function drawMidlineGuide(ctx: CanvasRenderingContext2D, w: number, h: number, midlineXNorm: number): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(255,181,71,0.25)';
  ctx.lineWidth   = 2;
  ctx.setLineDash([6, 8]);
  ctx.beginPath();
  ctx.moveTo(midlineXNorm * w, h * 0.15);
  ctx.lineTo(midlineXNorm * w, h * 0.85);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

// Hold-countdown ring — center-top, fills as the reach is held for HOLD_MS
export function drawHoldRing(ctx: CanvasRenderingContext2D, w: number, _h: number, fraction: number, countdownLabel: string): void {
  if (fraction <= 0) return;
  ctx.save();
  ctx.scale(-1, 1);
  ctx.translate(-w, 0);
  const mx = w / 2;
  const cy = 90;
  const r  = 34;

  ctx.beginPath();
  ctx.arc(mx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.15)';
  ctx.lineWidth   = 5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(mx, cy, r, -Math.PI / 2, -Math.PI / 2 + fraction * Math.PI * 2, false);
  ctx.strokeStyle = GREEN;
  ctx.lineWidth   = 5;
  ctx.lineCap     = 'round';
  ctx.stroke();

  if (countdownLabel) {
    ctx.font         = 'bold 22px "Space Grotesk", sans-serif';
    ctx.fillStyle    = '#fff';
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor  = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur   = 6;
    ctx.fillText(countdownLabel, mx, cy);
  }
  ctx.restore();
}

// Rep pips — row of dots showing completed reaches out of total, bottom-center
export function drawRepPips(ctx: CanvasRenderingContext2D, w: number, h: number, count: number, total: number, color: string): void {
  ctx.save();
  ctx.scale(-1, 1);
  ctx.translate(-w, 0);

  const pipR    = 6;
  const spacing = 18;
  const startX  = w / 2 - ((total - 1) * spacing) / 2;
  const pipY    = h - 30;

  for (let i = 0; i < total; i++) {
    const cx   = startX + i * spacing;
    const done = i < count;
    ctx.beginPath();
    ctx.arc(cx, pipY, pipR, 0, Math.PI * 2);
    ctx.fillStyle   = done ? color : 'rgba(255,255,255,0.12)';
    ctx.fill();
    ctx.strokeStyle = done ? color : 'rgba(255,255,255,0.2)';
    ctx.lineWidth   = 1;
    ctx.stroke();
  }
  ctx.restore();
}

// Penalty flash — brief red ring flash around the frame edge
export function drawPenaltyFlash(ctx: CanvasRenderingContext2D, w: number, h: number, active: boolean): void {
  if (!active) return;
  ctx.save();
  ctx.strokeStyle = RED;
  ctx.lineWidth   = 10;
  ctx.globalAlpha = 0.5;
  ctx.strokeRect(5, 5, w - 10, h - 10);
  ctx.restore();
}

// Ghost figure — standing tall, arms down, facing front (upper-body framing cue)
export function drawStandingGhost(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const cx        = w / 2;
  const shoulderY = h * 0.30;
  const hipY      = h * 0.55;
  const shoulderW = w * 0.11;

  ctx.save();
  ctx.globalAlpha = 0.15;
  ctx.strokeStyle = TEAL;
  ctx.lineWidth   = 2;
  ctx.setLineDash([8, 6]);

  ctx.beginPath(); ctx.arc(cx, h * 0.20, 18, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx, h * 0.20 + 18); ctx.lineTo(cx, hipY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - shoulderW, shoulderY); ctx.lineTo(cx + shoulderW, shoulderY); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - shoulderW, shoulderY); ctx.lineTo(cx - shoulderW * 0.8, hipY - 5); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + shoulderW, shoulderY); ctx.lineTo(cx + shoulderW * 0.8, hipY - 5); ctx.stroke();

  ctx.setLineDash([]);
  ctx.restore();
}

export function drawCalibrationInstruction(ctx: CanvasRenderingContext2D, w: number, h: number, text: string): void {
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
