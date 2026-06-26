// ui.ts — Canvas drawing helpers for KS5 Meipayattu
//
// Coordinate system: canvas has CSS transform scaleX(-1).
// Draw all landmarks/zones with raw lm.x * w (no JS flip — CSS flip handles mirror).
//
// Render order enforced by callers:
//   clearRect → skeleton → zone ladder → wrist marker → pop effects
//
// Note: updateCalibrationChecklist and updateCalibrationProgress are DOM functions
// removed from this port — the game-layer handles UI state via React.

import type { NormalizedLandmark, ZonePos } from './types';

const TEAL  = '#00E5CC';
const AMBER = '#FFB547';
const GREEN = '#22C55E';
const RED   = '#FF4D6A';

// Zone colours from bottom (KNEE=warm) to top (OVERHEAD=bright)
const ZONE_COLORS = ['#4ADE80', '#22C55E', '#16A34A', '#0EA5E9', '#A78BFA'];
const ZONE_LABELS = ['KNEE', 'HIP', 'CHEST', 'SHOULDER', 'OVERHEAD'];
void ZONE_LABELS; // exported via drawZoneLabel callers

// Skeleton connections (MediaPipe Pose)
const CONNECTIONS: [number, number][] = [
  [11, 12],             // Shoulders
  [11, 23], [12, 24],  // Torso sides
  [23, 24],             // Hips
  [11, 13], [13, 15],  // Left arm
  [12, 14], [14, 16],  // Right arm
  [23, 25], [25, 27],  // Left leg
  [24, 26], [26, 28],  // Right leg
];

export function drawSkeleton(landmarks: NormalizedLandmark[], ctx: CanvasRenderingContext2D, w: number, h: number): void {
  if (!landmarks) return;

  ctx.save();
  for (const [i, j] of CONNECTIONS) {
    const a = landmarks[i];
    const b = landmarks[j];
    if (!a || !b || (a.visibility ?? 0) < 0.2 || (b.visibility ?? 0) < 0.2) continue;
    ctx.beginPath();
    ctx.moveTo(a.x * w, a.y * h);
    ctx.lineTo(b.x * w, b.y * h);
    ctx.strokeStyle = 'rgba(0,229,204,0.55)';
    ctx.lineWidth   = 2;
    ctx.shadowColor = 'rgba(0,229,204,0.3)';
    ctx.shadowBlur  = 8;
    ctx.stroke();
  }
  ctx.shadowBlur = 0;

  const allJoints = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
  const wristSet  = new Set([15, 16]);
  for (const idx of allJoints) {
    const lm = landmarks[idx];
    if (!lm || (lm.visibility ?? 0) < 0.2) continue;
    const isWrist = wristSet.has(idx);
    ctx.beginPath();
    ctx.arc(lm.x * w, lm.y * h, isWrist ? 8 : 4, 0, Math.PI * 2);
    ctx.fillStyle = isWrist ? AMBER : 'rgba(0,229,204,0.6)';
    ctx.fill();
  }
  ctx.restore();
}

// Draw one zone disc on the vertical ladder
// zoneIdx: 0..4; done: activated this wave; isNext: zone to activate now; pulse: 0..1 animation value
export function drawZoneDisc(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, zoneIdx: number, done: boolean, isNext: boolean, pulse: number): void {
  ctx.save();

  const baseColor = ZONE_COLORS[zoneIdx];

  // Glow layer
  const glowAlpha = done ? 0.75 : isNext ? 0.35 + pulse * 0.35 : 0.08;
  const glowR     = radius * (done ? 2.8 : isNext ? 2.2 + pulse * 0.6 : 1.5);
  const glow      = ctx.createRadialGradient(x, y, radius * 0.2, x, y, glowR);
  glow.addColorStop(0, `rgba(34,197,94,${glowAlpha})`);
  glow.addColorStop(1, 'rgba(34,197,94,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, glowR, 0, Math.PI * 2);
  ctx.fill();

  // Ball fill
  const fillAlpha = done ? 1.0 : isNext ? 0.55 + pulse * 0.35 : 0.25;
  ctx.globalAlpha = fillAlpha;
  const grad = ctx.createRadialGradient(
    x - radius * 0.3, y - radius * 0.3, radius * 0.1,
    x, y, radius,
  );
  grad.addColorStop(0, done ? '#BBF7D0' : baseColor);
  grad.addColorStop(1, done ? '#16A34A' : '#052e16');
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.globalAlpha = 1.0;

  // Border
  ctx.strokeStyle = done ? '#BBF7D0' : (isNext ? baseColor : 'rgba(34,197,94,0.35)');
  ctx.lineWidth   = done ? 3 : isNext ? 2 : 1.5;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Highlight dot on lit zones
  if (done || isNext) {
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.arc(x - radius * 0.3, y - radius * 0.3, radius * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

// Draw the zone name label counter-mirroring canvas flip so text reads correctly
export function drawZoneLabel(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, label: string, done: boolean, isNext: boolean, w: number): void {
  ctx.save();
  ctx.scale(-1, 1);
  ctx.translate(-w, 0);
  const mx    = w - x;
  const alpha = done ? 0.9 : isNext ? 0.8 : 0.35;
  ctx.globalAlpha  = alpha;
  ctx.font         = `bold 11px "Space Grotesk", sans-serif`;
  ctx.fillStyle    = done ? '#BBF7D0' : '#22C55E';
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor  = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur   = 4;
  ctx.fillText(label, mx, y - radius - 10);
  ctx.restore();
}

// Draw wrist height marker — amber crosshair at wristEMAy on the midline
export function drawWristMarker(ctx: CanvasRenderingContext2D, cx: number, wristEMAy: number, w: number, h: number, radius: number): void {
  const x  = cx * w;
  const y  = wristEMAy * h;
  const r  = radius * w * 0.55;
  ctx.save();
  ctx.strokeStyle = AMBER;
  ctx.lineWidth   = 2.5;
  ctx.shadowColor = 'rgba(255,181,71,0.5)';
  ctx.shadowBlur  = 8;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  // Cross
  ctx.beginPath();
  ctx.moveTo(x - r * 1.4, y);
  ctx.lineTo(x + r * 1.4, y);
  ctx.moveTo(x, y - r * 1.4);
  ctx.lineTo(x, y + r * 1.4);
  ctx.stroke();
  ctx.restore();
}

// Pop ring effect
export function drawBallPop(ctx: CanvasRenderingContext2D, x: number, y: number, progress: number, color: string = GREEN): void {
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
export function drawScoreLabel(ctx: CanvasRenderingContext2D, x: number, y: number, progress: number, label: string, color: string = GREEN): void {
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

// Smoothness flourish — draws a glowing line up the ladder when smoothness is high
export function drawSmoothnessFlourish(ctx: CanvasRenderingContext2D, zones: ZonePos[], w: number, h: number, smoothness: number, radius: number): void {
  if (smoothness < 0.5) return;
  const alpha = (smoothness - 0.5) * 2 * 0.55;  // 0 at 0.5, 0.55 at 1.0
  if (zones.length < 2) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = '#22C55E';
  ctx.lineWidth   = radius * w * 0.4;
  ctx.lineCap     = 'round';
  ctx.shadowColor = 'rgba(34,197,94,0.8)';
  ctx.shadowBlur  = 20;
  ctx.beginPath();
  ctx.moveTo(zones[0].x * w, zones[0].y * h);
  for (let i = 1; i < zones.length; i++) {
    ctx.lineTo(zones[i].x * w, zones[i].y * h);
  }
  ctx.stroke();
  ctx.restore();
}

// Ghost figure — arms down for calibration
export function drawStandingGhost(ctx: CanvasRenderingContext2D, w: number, h: number): void {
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
  // Arms down
  ctx.beginPath(); ctx.moveTo(cx - shoulderW, shoulderY); ctx.lineTo(cx - shoulderW * 1.1, hipY - 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + shoulderW, shoulderY); ctx.lineTo(cx + shoulderW * 1.1, hipY - 10); ctx.stroke();
  // Legs
  ctx.beginPath(); ctx.moveTo(cx - shoulderW * 0.4, hipY); ctx.lineTo(cx - shoulderW * 0.4, h * 0.93); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + shoulderW * 0.4, hipY); ctx.lineTo(cx + shoulderW * 0.4, h * 0.93); ctx.stroke();

  ctx.setLineDash([]);
  ctx.restore();
}

// Ghost figure — wave/overhead pose for instructions setup
export function drawWaveGhost(ctx: CanvasRenderingContext2D, w: number, h: number): void {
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
  // Arms overhead
  ctx.beginPath(); ctx.moveTo(cx - shoulderW, shoulderY); ctx.lineTo(cx - shoulderW * 0.8, h * 0.08); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + shoulderW, shoulderY); ctx.lineTo(cx + shoulderW * 0.8, h * 0.08); ctx.stroke();
  // Legs
  ctx.beginPath(); ctx.moveTo(cx - shoulderW * 0.4, hipY); ctx.lineTo(cx - shoulderW * 0.4, h * 0.93); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + shoulderW * 0.4, hipY); ctx.lineTo(cx + shoulderW * 0.4, h * 0.93); ctx.stroke();

  ctx.setLineDash([]);
  ctx.restore();
}

// Draw calibration instruction on canvas — counter-mirrors for readability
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

// Draw large countdown number (3, 2, 1) at canvas center — counter-mirrored
export function drawCountdown(ctx: CanvasRenderingContext2D, w: number, h: number, num: number): void {
  ctx.save();
  ctx.scale(-1, 1);
  ctx.translate(-w, 0);
  const size = Math.round(h * 0.22);
  ctx.font         = `800 ${size}px "Space Grotesk", sans-serif`;
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor  = 'rgba(0,229,204,0.8)';
  ctx.shadowBlur   = 30;
  ctx.fillStyle    = '#00E5CC';
  ctx.fillText(String(num), w / 2, h / 2);
  ctx.restore();
}

// Export RED and GREEN for use in activity.ts pop effects
export { RED, GREEN };
