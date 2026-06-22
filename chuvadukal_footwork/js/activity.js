// activity.js — NN7 Chuvadukal Footwork game engine
//
// Policy: CSS scaleX(-1) on canvas; draw landmark raw coords (lm.x * w, lm.y * h). No JS flip.
// Both feet live throughout — no leg switch overlay.
// One green active at a time. ISI enforced. Reds may overlap green, independent objects.
// Hit-from-outside: feetOutsideAtSpawn guard prevents resting foot from auto-hitting.

import { debugLog, debugWarn } from './debug.js';
import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import { calibrationData } from './calibration.js';
import {
  drawSkeleton, drawGreenTarget, drawRedTrap,
  drawBallPop, drawScoreLabel, drawCalibrationInstruction,
  drawTierBanner
} from './ui.js';
import {
  sfxSpawn, sfxGreen, sfxRed, sfxMiss, sfxGo,
  sfxTick, playCompleteChime, speak, cancelAllSpeech
} from './audio.js';
import { onActivityComplete } from './app.js';

// ============================================================
// Constants
// ============================================================
const LM = {
  NOSE:0, L_SH:11, R_SH:12, L_HIP:23, R_HIP:24,
  L_ANK:27, R_ANK:28, L_FOOT:31, R_FOOT:32
};

const GAME = {
  TIERS: [
    { name:'Warm-up', count:8, lifespan:2000, isi:500 },
    { name:'Build',   count:8, lifespan:1400, isi:400 },
    { name:'Surge',   count:8, lifespan:900,  isi:300 },
  ],
  TOTAL_GREEN:      24,
  DURATION_S:       75,
  BALL_RADIUS_K:    0.60,
  STEP_REACH_X_K:   1.8,
  STEP_REACH_Y_K:   0.5,
  PERSP_K:          0.5,
  STEP_HIT_K:       1.35,
  PRIMARY_SLOT_PROB: 0.75,
  RED_TRAP_PROB:    0.25,
  RED_TRAP_MS:      1200,
  PTS_GREEN:        5,
  PTS_SPEED_MAX:    3,
  PTS_RED:          -5,
};

const MAX_GREEN    = 24;
const POSE_LOST_MS = 3000;
const COUNTDOWN_MS = 3000;

// Slot multipliers relative to (homeX + rx * mX, homeY + ry * mY)
const SLOT_DEFS = [
  { mX: +1.0,  mY:  0,     primary: true  },  // RIGHT
  { mX: -1.0,  mY:  0,     primary: true  },  // LEFT
  { mX: +0.7,  mY: +1.0,   primary: true  },  // FRONT_RIGHT
  { mX: -0.7,  mY: +1.0,   primary: true  },  // FRONT_LEFT
  { mX: +0.6,  mY: -0.7,   primary: false },  // BACK_RIGHT
  { mX: -0.6,  mY: -0.7,   primary: false },  // BACK_LEFT
  { mX:  0,    mY: +1.1,   primary: false },  // FRONT
  { mX:  0,    mY: -0.7,   primary: false },  // BACK
];

// ============================================================
// Helpers
// ============================================================
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ============================================================
// State
// ============================================================
const S = {
  running:   false,
  phase:     'idle', // 'countdown' | 'playing'
  finished:  false,

  // Tier tracking
  tierIndex:      0,
  tierPresented:  0,
  totalPresented: 0,

  // Active targets
  greenTarget: null, // { slotMX, slotMY, spawnT, lifespan, feetOutsideAtSpawn, resolved }
  redTarget:   null,

  // ISI
  isiActive:    false,
  isiEnd:       0,
  isiRedRolled: false,

  // Scoring
  greenBusts:    0,
  redBusts:      0,
  misses:        0,
  hudScore:      0,
  reactionMs:    [],
  hitsFirstHalf: 0,
  hitsSecondHalf:0,
  leftFootHits:  0,
  rightFootHits: 0,

  // Locked baseline (from calibration)
  base: {
    shoulderW:  0.10,
    homeX:      0.50,
    floorY:     0.85,
    legLength:  0.30,
    stepReachX: 0.18,
    stepReachY: 0.075,
  },

  // Derived
  radiusNorm: 0.06,

  // Live home base (updated every frame when landmarks visible)
  liveHomeX: 0.50,
  liveHomeY: 0.85,

  // Timer
  tStart:  0,
  elapsed: 0,

  // Countdown
  countdownStart: 0,
  countdownTick:  -1,

  // Pop effects
  popEffects: [],

  // Tier banner
  tierBanner: null, // { text, showUntil, color }

  // Pose lost
  isPoseLost:   false,
  lastPoseTime: 0,
};

// ============================================================
// Public API
// ============================================================
export function startActivity() {
  debugLog('GAME', 'NN7 Chuvadukal Footwork starting');

  // Lock baseline from calibration
  const cd = calibrationData;
  S.base.shoulderW  = cd.baseShoulderW  || 0.10;
  S.base.homeX      = cd.baseHomeX      || 0.50;
  S.base.floorY     = cd.baseFloorY     || 0.85;
  S.base.legLength  = cd.baseLegLength  || 0.30;
  S.base.stepReachX = cd.baseStepReachX || S.base.shoulderW * GAME.STEP_REACH_X_K;
  S.base.stepReachY = cd.baseStepReachY || S.base.legLength * GAME.STEP_REACH_Y_K * GAME.PERSP_K;
  S.radiusNorm = S.base.shoulderW * GAME.BALL_RADIUS_K;

  S.liveHomeX = S.base.homeX;
  S.liveHomeY = S.base.floorY;

  S.running        = true;
  S.finished       = false;
  S.phase          = 'countdown';
  S.tierIndex      = 0;
  S.tierPresented  = 0;
  S.totalPresented = 0;
  S.greenTarget    = null;
  S.redTarget      = null;
  S.isiActive      = false;
  S.isiEnd         = 0;
  S.isiRedRolled   = false;

  S.greenBusts     = 0;
  S.redBusts       = 0;
  S.misses         = 0;
  S.hudScore       = 0;
  S.reactionMs     = [];
  S.hitsFirstHalf  = 0;
  S.hitsSecondHalf = 0;
  S.leftFootHits   = 0;
  S.rightFootHits  = 0;

  S.tStart         = 0;
  S.elapsed        = 0;
  S.popEffects     = [];
  S.tierBanner     = null;
  S.isPoseLost     = false;
  S.lastPoseTime   = performance.now();
  S.countdownStart = performance.now();
  S.countdownTick  = -1;

  document.getElementById('calibration-overlay').classList.add('hidden');
  document.getElementById('activity-hud').classList.add('hidden');
  document.getElementById('pose-lost').classList.add('hidden');

  speak('Get ready!', 'high');
  startDetectionLoop(_onFrame);
}

export function stopActivity() {
  S.running = false;
  stopDetectionLoop();
}

export function forceComplete() {
  if (!S.running) return;
  _endGame();
}

// ============================================================
// Per-frame callback
// ============================================================
function _onFrame(lm, ctx, w, h) {
  if (!S.running) return;

  const now = performance.now();

  // Pose-lost tracking
  if (lm) {
    S.lastPoseTime = now;
    if (S.isPoseLost) {
      S.isPoseLost = false;
      document.getElementById('pose-lost').classList.add('hidden');
    }
  } else {
    if (!S.isPoseLost && (now - S.lastPoseTime) >= POSE_LOST_MS) {
      S.isPoseLost = true;
      document.getElementById('pose-lost').classList.remove('hidden');
      debugWarn('POSE', 'Lost');
    }
  }

  if (S.phase === 'countdown') {
    _handleCountdown(lm, ctx, w, h, now);
  } else if (S.phase === 'playing') {
    _handlePlaying(lm, ctx, w, h, now);
  }
}

// ============================================================
// Countdown (3-2-1 on canvas)
// ============================================================
function _handleCountdown(lm, ctx, w, h, now) {
  ctx.clearRect(0, 0, w, h);
  if (lm) drawSkeleton(lm, ctx, w, h);

  const elapsed   = now - S.countdownStart;
  const remaining = Math.max(0, COUNTDOWN_MS - elapsed);
  const val       = Math.ceil(remaining / 1000);

  if (val > 0 && val !== S.countdownTick) {
    S.countdownTick = val;
    sfxTick();
  }

  // Draw countdown text (counter-mirror so it reads correctly)
  ctx.save();
  ctx.scale(-1, 1);
  ctx.translate(-w, 0);
  const fontSize = Math.round(h * 0.22);
  ctx.font         = `bold ${fontSize}px "Space Grotesk", sans-serif`;
  ctx.textAlign    = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle    = val > 0 ? 'rgba(0,229,204,0.9)' : 'rgba(34,197,94,0.95)';
  ctx.shadowColor  = 'rgba(0,229,204,0.6)';
  ctx.shadowBlur   = 32;
  ctx.fillText(val > 0 ? String(val) : 'GO!', w / 2, h / 2);
  ctx.restore();

  if (elapsed >= COUNTDOWN_MS) {
    S.phase  = 'playing';
    S.tStart = now;
    document.getElementById('activity-hud').classList.remove('hidden');
    sfxGo();
    speak('Go! Step on the green targets before they close!', 'high');
  }
}

// ============================================================
// Playing phase
// ============================================================
function _handlePlaying(lm, ctx, w, h, now) {
  if (S.finished) return;

  // Timer
  const remain = Math.max(0, GAME.DURATION_S - (now - S.tStart) / 1000);
  S.elapsed    = (now - S.tStart) / 1000;

  if (remain <= 0) {
    _endGame();
    return;
  }

  // Update live home base from current landmarks
  if (lm && !S.isPoseLost) {
    const la = lm[LM.L_ANK], ra = lm[LM.R_ANK];
    if (la && ra && (la.visibility ?? 0) >= 0.2 && (ra.visibility ?? 0) >= 0.2) {
      S.liveHomeX = (la.x + ra.x) / 2;
      S.liveHomeY = Math.max(la.y, ra.y);
    }
  }

  const homeX = S.liveHomeX;
  const homeY = S.liveHomeY;

  // ---- Spawn logic ----
  if (!S.greenTarget && !S.isiActive) {
    // Ready to spawn next green
    if (S.totalPresented < MAX_GREEN) {
      _spawnGreen(lm, now, homeX, homeY);
    }
  } else if (S.isiActive) {
    // Roll for red trap once per ISI (early in the ISI window)
    if (!S.isiRedRolled && !S.redTarget) {
      S.isiRedRolled = true;
      if (Math.random() < GAME.RED_TRAP_PROB) {
        _spawnRed(lm, now, homeX, homeY);
      }
    }
    // ISI expired → spawn next green
    if (now >= S.isiEnd) {
      S.isiActive    = false;
      S.isiRedRolled = false;
      if (S.totalPresented >= MAX_GREEN) {
        _endGame();
        return;
      }
      _spawnGreen(lm, now, homeX, homeY);
    }
  }

  // ---- Resolve active GREEN ----
  if (S.greenTarget && !S.greenTarget.resolved) {
    const t  = S.greenTarget;
    const tx = t.spawnTX;    // use frozen spawn position — target stays where it appeared
    const ty = t.spawnTY;

    if (now - t.spawnT >= t.lifespan) {
      // Miss
      t.resolved = true;
      S.misses++;
      sfxMiss();
      _scheduleISI(now);
      debugLog('GAME', 'Miss n=' + S.totalPresented);
    } else if (lm && !S.isPoseLost) {
      for (const side of ['L', 'R']) {
        if (t.feetOutsideAtSpawn[side] && _footInside(side, tx, ty, lm)) {
          t.resolved = true;
          const rtMs  = now - t.spawnT;
          S.reactionMs.push(rtMs);
          S.greenBusts++;
          if (S.totalPresented <= 12) S.hitsFirstHalf++; else S.hitsSecondHalf++;
          if (side === 'L') S.leftFootHits++; else S.rightFootHits++;
          const speedBonus = Math.max(0, Math.round(GAME.PTS_SPEED_MAX * (1 - rtMs / t.lifespan)));
          S.hudScore += GAME.PTS_GREEN + speedBonus;
          S.popEffects.push({ x: tx * w, y: ty * h, startTime: now, color: '#22C55E', label: '+' + (GAME.PTS_GREEN + speedBonus) });
          sfxGreen(speedBonus);
          _scheduleISI(now);
          debugLog('GAME', 'Hit foot=' + side + ' react=' + rtMs + 'ms total=' + S.greenBusts);
          break;
        }
      }
    }
  }
  if (S.greenTarget?.resolved) S.greenTarget = null;

  // ---- Resolve active RED trap ----
  if (S.redTarget && !S.redTarget.resolved) {
    const rt  = S.redTarget;
    const rtx = rt.spawnTX;    // frozen
    const rty = rt.spawnTY;

    if (now - rt.spawnT >= rt.lifespan) {
      rt.resolved = true; // expired harmlessly
    } else if (lm && !S.isPoseLost) {
      for (const side of ['L', 'R']) {
        if (rt.feetOutsideAtSpawn[side] && _footInside(side, rtx, rty, lm)) {
          rt.resolved = true;
          S.redBusts++;
          S.hudScore = Math.max(0, S.hudScore + GAME.PTS_RED);
          S.popEffects.push({ x: rtx * w, y: rty * h, startTime: now, color: '#ef4444', label: 'TRAP!' });
          sfxRed();
          debugLog('GAME', 'Red trap hit total=' + S.redBusts);
          break;
        }
      }
    }
  }
  if (S.redTarget?.resolved) S.redTarget = null;

  // ---- Render ----
  ctx.clearRect(0, 0, w, h);
  if (lm) drawSkeleton(lm, ctx, w, h);

  // Active green target
  if (S.greenTarget) {
    const t  = S.greenTarget;
    const tx = t.spawnTX;    // frozen — visual position matches hit-test position
    const ty = t.spawnTY;
    drawGreenTarget(ctx, tx * w, ty * h, S.radiusNorm * w, t.spawnT, now, t.lifespan);
  }

  // Active red trap
  if (S.redTarget) {
    const rt  = S.redTarget;
    const rtx = rt.spawnTX;    // frozen
    const rty = rt.spawnTY;
    drawRedTrap(ctx, rtx * w, rty * h, S.radiusNorm * w, rt.spawnT, now);
  }

  // Pop effects
  _renderPops(ctx, now);

  // Tier banner
  if (S.tierBanner && now < S.tierBanner.showUntil) {
    const fraction = (S.tierBanner.showUntil - now) / 1500;
    drawTierBanner(ctx, w, h, S.tierBanner.text, S.tierBanner.color, fraction);
  }

  // Pose-lost instruction
  if (S.isPoseLost) {
    drawCalibrationInstruction(ctx, w, h, 'Get back in frame!');
  }

  _updateHUD(remain);
}

// ============================================================
// Spawn helpers
// ============================================================
function _spawnGreen(lm, now, homeX, homeY) {
  if (S.totalPresented >= MAX_GREEN) return;

  const tier  = GAME.TIERS[S.tierIndex];
  const slot  = _pickSlot(lm, homeX, homeY);
  if (!slot) return;

  const spawnTX = homeX + slot.mX * S.base.stepReachX;   // absolute spawn position — frozen
  const spawnTY = homeY + slot.mY * S.base.stepReachY;
  const feetOutsideAtSpawn = {
    L: !_footInside('L', spawnTX, spawnTY, lm),
    R: !_footInside('R', spawnTX, spawnTY, lm),
  };

  S.greenTarget = {
    slotMX: slot.mX,
    slotMY: slot.mY,
    spawnTX,
    spawnTY,
    spawnT: now,
    lifespan: tier.lifespan,
    feetOutsideAtSpawn,
    resolved: false,
  };

  S.totalPresented++;
  S.tierPresented++;
  sfxSpawn();
  debugLog('GAME', 'Green spawn n=' + S.totalPresented + ' tier=' + S.tierIndex);
}

function _spawnRed(lm, now, homeX, homeY) {
  if (S.redTarget) return;

  const slot = _pickSlot(lm, homeX, homeY);
  if (!slot) return;

  const spawnTX = homeX + slot.mX * S.base.stepReachX;   // absolute spawn position — frozen
  const spawnTY = homeY + slot.mY * S.base.stepReachY;
  const feetOutsideAtSpawn = {
    L: !_footInside('L', spawnTX, spawnTY, lm),
    R: !_footInside('R', spawnTX, spawnTY, lm),
  };

  S.redTarget = {
    slotMX: slot.mX,
    slotMY: slot.mY,
    spawnTX,
    spawnTY,
    spawnT: now,
    lifespan: GAME.RED_TRAP_MS,
    feetOutsideAtSpawn,
    resolved: false,
  };
}

function _scheduleISI(now) {
  // Check tier advance (before scheduling, using pre-advance tier count)
  const preTier = GAME.TIERS[S.tierIndex];
  if (S.tierPresented >= preTier.count && S.tierIndex < GAME.TIERS.length - 1) {
    S.tierIndex++;
    S.tierPresented = 0;
    const tierName  = GAME.TIERS[S.tierIndex].name;
    const colors    = ['#3b82f6', '#f59e0b', '#ef4444'];
    S.tierBanner    = { text: tierName + '!', showUntil: now + 1500, color: colors[S.tierIndex] };
    sfxGo();
    speak(tierName + '!', 'high');
    debugLog('GAME', 'Tier advance to ' + tierName);
  }

  S.isiActive    = true;
  S.isiEnd       = now + GAME.TIERS[S.tierIndex].isi;
  S.isiRedRolled = false;
}

function _pickSlot(lm, homeX, homeY) {
  const usePrimary = Math.random() < GAME.PRIMARY_SLOT_PROB;
  let candidates = usePrimary
    ? SLOT_DEFS.filter(s => s.primary)
    : SLOT_DEFS.filter(s => !s.primary);

  // Prefer slots where neither foot is already inside
  if (lm) {
    const free = candidates.filter(s => {
      const sx = homeX + s.mX * S.base.stepReachX;
      const sy = homeY + s.mY * S.base.stepReachY;
      return !_footInside('L', sx, sy, lm) && !_footInside('R', sx, sy, lm);
    });
    if (free.length > 0) candidates = free;
  }

  return candidates[Math.floor(Math.random() * candidates.length)] || SLOT_DEFS[0];
}

// ============================================================
// Hit detection — all math in raw normalized space
// ============================================================
function _footInside(side, tx, ty, lm) {
  if (!lm) return false;
  let foot = lm[side === 'L' ? LM.L_FOOT : LM.R_FOOT];
  if (!foot || (foot.visibility ?? 1) < 0.5) {
    foot = lm[side === 'L' ? LM.L_ANK : LM.R_ANK];
  }
  if (!foot) return false;
  return dist(foot, { x: tx, y: ty }) < (S.radiusNorm * GAME.STEP_HIT_K);
}

// ============================================================
// Pop effects
// ============================================================
function _renderPops(ctx, now) {
  const POP_DURATION = 600;
  const alive = [];
  for (const pop of S.popEffects) {
    const age = now - pop.startTime;
    if (age >= POP_DURATION) continue;
    const progress = age / POP_DURATION;
    drawBallPop(ctx, pop.x, pop.y, progress, pop.color);
    drawScoreLabel(ctx, pop.x, pop.y, progress, pop.label, pop.color);
    alive.push(pop);
  }
  S.popEffects = alive;
}

// ============================================================
// HUD update
// ============================================================
function _updateHUD(remain) {
  const mins    = Math.floor(remain / 60);
  const secs    = Math.floor(remain % 60);
  const timeStr = mins + ':' + String(secs).padStart(2, '0');

  const tierColors = ['#3b82f6', '#f59e0b', '#ef4444'];
  const tier       = GAME.TIERS[S.tierIndex];

  const hudScore    = document.getElementById('hud-score');
  const hudTier     = document.getElementById('hud-tier');
  const hudTimer    = document.getElementById('hud-timer');
  const hudTraps    = document.getElementById('hud-traps');
  const hudProgress = document.getElementById('hud-progress');

  if (hudScore)    hudScore.textContent    = S.hudScore;
  if (hudTier) {
    hudTier.textContent  = tier.name;
    hudTier.style.color  = tierColors[S.tierIndex];
  }
  if (hudTimer) {
    hudTimer.textContent = timeStr;
    hudTimer.style.color = remain <= 10 ? '#ef4444' : '#FFFFFF';
  }
  if (hudTraps)    hudTraps.textContent    = S.redBusts;
  if (hudProgress) hudProgress.textContent = S.greenBusts + '/24';
}

// ============================================================
// Game end
// ============================================================
function _endGame() {
  if (S.finished) return;
  S.finished = true;
  S.running  = false;
  stopDetectionLoop();
  cancelAllSpeech();
  playCompleteChime();

  document.getElementById('activity-hud').classList.add('hidden');
  document.getElementById('pose-lost').classList.add('hidden');
  document.getElementById('calibration-overlay').classList.add('hidden');

  const rawData = getRawData();
  debugLog('GAME', '=== GAME COMPLETE ===', rawData);
  speak('Well done! Your footwork results are ready.');
  onActivityComplete(rawData);
}

// ============================================================
// getRawData — NN7 shape
// ============================================================
export function getRawData() {
  const avg = S.reactionMs.length
    ? Math.round(S.reactionMs.reduce((a, b) => a + b, 0) / S.reactionMs.length)
    : null;
  return {
    testId:           'NN7',
    greenBusts:       S.greenBusts,
    redBusts:         S.redBusts,
    misses:           S.misses,
    targetsPresented: 24,
    hitsFirstHalf:    S.hitsFirstHalf,
    hitsSecondHalf:   S.hitsSecondHalf,
    avgReactionMs:    avg,
    leftFootHits:     S.leftFootHits,
    rightFootHits:    S.rightFootHits,
    elapsed:          S.elapsed,
  };
}

window.getRawData = getRawData;
