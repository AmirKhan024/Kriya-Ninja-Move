// ui.js — Canvas drawing helpers + DOM HUD updates for BB6 Peacock Stance

const POSE_CONNECTIONS = [
  [11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],
  [23,25],[25,27],[24,26],[26,28],[27,31],[28,32],[11,12]
];

// Mirror landmark X: (1 - nx) * W
function mx(nx, W) { return (1 - nx) * W; }
function my(ny, H) { return ny * H; }

export function drawSkeleton(lm, ctx, W, H) {
  ctx.save();
  ctx.strokeStyle = '#00ffff';
  ctx.lineWidth   = 2;
  ctx.shadowColor = '#00ffff';
  ctx.shadowBlur  = 6;

  for (const [a, b] of POSE_CONNECTIONS) {
    const la = lm[a], lb = lm[b];
    if (!la || !lb) continue;
    if ((la.visibility ?? 1) < 0.2 || (lb.visibility ?? 1) < 0.2) continue;
    ctx.beginPath();
    ctx.moveTo(mx(la.x, W), my(la.y, H));
    ctx.lineTo(mx(lb.x, W), my(lb.y, H));
    ctx.stroke();
  }

  ctx.shadowBlur = 0;
  ctx.fillStyle  = 'rgba(0,255,255,0.9)';
  for (const lmk of lm) {
    if (!lmk || (lmk.visibility ?? 1) < 0.2) continue;
    ctx.beginPath();
    ctx.arc(mx(lmk.x, W), my(lmk.y, H), 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawGreenBall(ctx, nx, ny, r, W, H, isHit) {
  const x = mx(nx, W), y = my(ny, H);
  ctx.save();
  if (isHit) {
    ctx.shadowColor = '#22c55e';
    ctx.shadowBlur  = 24;
  }
  const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
  grad.addColorStop(0, isHit ? '#86efac' : '#4ade80');
  grad.addColorStop(1, isHit ? '#16a34a' : '#15803d');
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = isHit ? '#86efac' : '#22c55e';
  ctx.lineWidth   = 2;
  ctx.stroke();
  ctx.restore();
}

export function drawRedBall(ctx, nx, ny, r, W, H, isTriggered) {
  const x = mx(nx, W), y = my(ny, H);
  ctx.save();
  if (isTriggered) {
    ctx.shadowColor = '#ef4444';
    ctx.shadowBlur  = 28;
  }
  const grad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
  grad.addColorStop(0, isTriggered ? '#fca5a5' : '#f87171');
  grad.addColorStop(1, isTriggered ? '#b91c1c' : '#991b1b');
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = isTriggered ? '#fca5a5' : '#ef4444';
  ctx.lineWidth   = 2;
  ctx.stroke();
  ctx.restore();
}

export function drawBallPop(ctx, nx, ny, progress, color, W, H) {
  const x = mx(nx, W), y = my(ny, H);
  ctx.save();
  ctx.globalAlpha = 1 - progress;
  ctx.strokeStyle = color;
  ctx.lineWidth   = 2;
  const r = 20 + progress * 30;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export function drawScoreLabel(ctx, nx, ny, progress, label, color, W, H) {
  const x = mx(nx, W);
  const y = my(ny, H) - progress * 40;
  ctx.save();
  ctx.globalAlpha = Math.max(0, 1 - progress);
  ctx.font        = 'bold 18px Space Grotesk, sans-serif';
  ctx.fillStyle   = color;
  ctx.shadowColor = color;
  ctx.shadowBlur  = 8;
  ctx.textAlign   = 'center';
  // counter-mirror for text readability
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(-1, 1);
  ctx.fillText(label, 0, 0);
  ctx.restore();
  ctx.restore();
}

export function drawCalibrationInstruction(ctx, W, H, text) {
  ctx.save();
  ctx.fillStyle = 'rgba(2,6,23,0.65)';
  const boxW = Math.min(W - 40, 360);
  const boxH = 44;
  const bx   = (W - boxW) / 2;
  const by   = H * 0.08;
  ctx.beginPath();
  ctx.roundRect(bx, by, boxW, boxH, 10);
  ctx.fill();
  ctx.font      = 'bold 16px Space Grotesk, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.save();
  ctx.translate(W / 2, by + 27);
  ctx.scale(-1, 1);
  ctx.fillText(text, 0, 0);
  ctx.restore();
  ctx.restore();
}

export function updateCalibrationChecklist(checks) {
  const el = document.getElementById('calibration-checklist');
  if (!el) return;
  el.innerHTML = checks.map(c => `
    <div class="calib-check ${c.pass ? 'pass' : ''}">
      <div class="calib-check-dot"></div>
      <span>${c.label}</span>
    </div>`).join('');
}

export function updateCalibrationProgress(fraction) {
  const circle = document.getElementById('progress-circle');
  if (!circle) return;
  const total  = 2 * Math.PI * 35;
  const offset = total * (1 - Math.min(1, fraction));
  circle.style.strokeDashoffset = offset.toFixed(1);
}

export function updateHUD(state) {
  _set('hud-score',     state.hudScore);
  _set('hud-reps',      `${state.rep}/${state.repsPerLeg}`);
  _set('hud-leg',       state.legLabel);
  _set('hud-greens',    state.greenBusts);
  _set('hud-reds',      state.redBusts);
  _set('hud-total',     state.hudScore);

  const timerEl = document.getElementById('hud-timer');
  if (timerEl) {
    const rem = Math.ceil(state.timerRemaining);
    timerEl.textContent = rem + 's';
    timerEl.classList.toggle('low', rem <= 15);
  }

  const gaugeEl = document.getElementById('reach-gauge-fill');
  if (gaugeEl) {
    gaugeEl.style.height = (Math.round(state.reachEMA * 100)) + '%';
  }
}

function _set(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}

export function showPoseLost() {
  const el = document.getElementById('pose-lost');
  if (el) el.classList.remove('hidden');
}
export function hidePoseLost() {
  const el = document.getElementById('pose-lost');
  if (el) el.classList.add('hidden');
}
