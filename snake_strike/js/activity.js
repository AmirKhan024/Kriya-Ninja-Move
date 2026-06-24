// activity.js — NN8 Snake Strike game engine
//
// Phase machine: idle → playing (3 tiers: Coil → Strike → Venom) → complete
//
// Clinical channels:
//   greenBusts (X-axis, ceiling 18): clean strikes; higher = better
//   redBusts   (Y-axis):             trap strikes + stance-rise events; fewer = better
//
// Policy: CSS scaleX(-1) on canvas; draw landmark raw coords (lm.x * w, lm.y * h). No JS flip.

import { debugLog, debugError } from './debug.js';
import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import { calibrationData } from './calibration.js';
import {
  drawSkeleton, drawGreenTarget, drawRedTrap,
  drawBallPop, drawScoreLabel, drawCalibrationInstruction
} from './ui.js';
import {
  sfxGreen, sfxRed, sfxSpawn, sfxMiss, sfxGo, sfxComplete,
  speak, cancelAllSpeech
} from './audio.js';
import { onActivityComplete } from './app.js';

// ============================================================
// Constants (build guide §4.1 — verbatim)
// ============================================================
const LM = {
  NOSE:0, L_SH:11, R_SH:12, L_EL:13, R_EL:14, L_WR:15, R_WR:16,
  L_HIP:23, R_HIP:24, L_KN:25, R_KN:26, L_ANK:27, R_ANK:28
};

const GAME = {
  TIERS: [
    { name:'Coil',   count:6, lifespan:1800, isi:450 },
    { name:'Strike', count:6, lifespan:1300, isi:350 },
    { name:'Venom',  count:6, lifespan:800,  isi:250 },
  ],
  TOTAL_GREEN: 18,
  DURATION_S: 75,
  BALL_RADIUS_K: 0.60,
  ARM_REACH_K: 1.8,
  OVERHEAD_RISE_K: 0.9,
  HIT_K: 1.15,
  RECOIL_K: 0.9,
  EXTEND_K: 0.7,
  STANCE_RISE_TOL: 0.05,
  FAULT_CLEAR_FRAMES: 8,
  RED_TRAP_PROB: 0.22,
  RED_TRAP_MS: 1100,
  PTS_GREEN: 5,
  PTS_SPEED_MAX: 3,
  PTS_RED: -5,
  EMA_CALIB: 0.1,
};
const MAX_GREEN = 18;
const MARGIN    = 0.05;
const POSE_LOST_MS = 3000;

// ============================================================
// Baseline (locked at calibration)
// ============================================================
const base = {
  shoulderW:    0.10,
  coilHipY:     0.60,
  shoulderMidY: 0.35,
  floorY:       0.90,
  overheadY:    0.10,
  centreX:      0.50,
};

// ============================================================
// Helper math (normalized space)
// ============================================================
const dist  = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const midpt = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function speedBonus(rt, life) {
  return Math.round(GAME.PTS_SPEED_MAX * clamp(1 - rt / life, 0, 1));
}

// ============================================================
// State
// ============================================================
const S = {
  running: false,
  finished: false,

  // Tier progression
  tierIndex:     0,
  tierPresented: 0,
  totalPresented: 0,

  // Active targets
  active: null,  // green target | null
  trap:   null,  // red trap    | null
  isiTimer: null,

  // Clinical counts
  greenBusts:        0,
  redBusts:          0,
  misses:            0,
  trapStrikes:       0,
  stanceRiseFaults:  0,
  reactionMs:        [],
  hitsFirstHalf:     0,
  hitsSecondHalf:    0,
  leftHandHits:      0,
  rightHandHits:     0,

  // Gates
  compArmed:               true,
  recoiledSinceLastStrike: true,
  lowFrames:               0,

  // Display
  hudScore: 0,
  tStart:   0,

  // Pose lost
  isPoseLost:   false,
  lastPoseTime: 0,

  // Pop effects
  popEffects: [],

  // Last fresh landmarks (for spawn positioning)
  lastLm: null,

  // Banner timer
  bannerTimer: null,
};

// ============================================================
// Public API
// ============================================================
export function startActivity() {
  debugLog('GAME', 'NN8 Snake Strike starting');

  // Load baseline from calibration
  base.shoulderW    = calibrationData.shoulderW    || 0.10;
  base.coilHipY     = calibrationData.coilHipY     || 0.60;
  base.shoulderMidY = calibrationData.shoulderMidY || 0.35;
  base.floorY       = calibrationData.floorY       || 0.90;
  base.overheadY    = calibrationData.overheadY    || 0.10;
  base.centreX      = calibrationData.centreX      || 0.50;

  // Reset all state
  S.running  = true;
  S.finished = false;

  S.tierIndex      = 0;
  S.tierPresented  = 0;
  S.totalPresented = 0;
  S.active         = null;
  S.trap           = null;
  clearTimeout(S.isiTimer);

  S.greenBusts       = 0;
  S.redBusts         = 0;
  S.misses           = 0;
  S.trapStrikes      = 0;
  S.stanceRiseFaults = 0;
  S.reactionMs       = [];
  S.hitsFirstHalf    = 0;
  S.hitsSecondHalf   = 0;
  S.leftHandHits     = 0;
  S.rightHandHits    = 0;

  S.compArmed               = true;
  S.recoiledSinceLastStrike = true;
  S.lowFrames               = 0;

  S.hudScore    = 0;
  S.tStart      = performance.now();
  S.isPoseLost  = false;
  S.lastPoseTime = performance.now();
  S.popEffects  = [];
  S.lastLm      = null;

  document.getElementById('calibration-overlay').classList.add('hidden');
  document.getElementById('activity-hud').classList.remove('hidden');
  document.getElementById('pose-lost').classList.add('hidden');

  _updateHUD(GAME.DURATION_S);
  _updateRecoilLight();

  speak('Go! Strike the green targets, recoil your hand back, stay low!', 'high');
  startDetectionLoop(_onFrame);
  scheduleNext();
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
// wristInside — normalized space (build guide §4.7)
// ============================================================
function wristInside(side, target, lm) {
  let w = lm[side === 'L' ? LM.L_WR : LM.R_WR];
  if ((w?.visibility ?? 1) < 0.5) w = lm[side === 'L' ? LM.L_EL : LM.R_EL];
  if (!w) return false;
  return dist(w, { x: target.x, y: target.y }) < target.radiusNorm * GAME.HIT_K;
}

// ============================================================
// Recoil gate check (build guide §4.4)
// ============================================================
function recoiledCheck(lm) {
  const armReach = base.shoulderW * GAME.ARM_REACH_K;
  for (const side of ['L', 'R']) {
    const wr = lm[side === 'L' ? LM.L_WR : LM.R_WR];
    const sh = lm[side === 'L' ? LM.L_SH : LM.R_SH];
    if (!wr || !sh) continue;
    const d = dist(wr, sh);
    if (d < armReach * GAME.RECOIL_K && d < armReach * GAME.EXTEND_K) return true;
  }
  return false;
}

// ============================================================
// Spawn logic (build guide §4.3)
// ============================================================
function _computeSpawnPos() {
  const lm = S.lastLm;
  let liveShoulderW = base.shoulderW;
  if (lm) {
    const ls = lm[LM.L_SH], rs = lm[LM.R_SH];
    if (ls && rs) liveShoulderW = dist(ls, rs);
  }

  const armReach   = base.shoulderW * GAME.ARM_REACH_K;
  const radiusNorm = liveShoulderW * GAME.BALL_RADIUS_K;

  const v = Math.random();
  let targetY = base.floorY + (base.overheadY - base.floorY) * v;
  const h = Math.random() * 2 - 1;
  let targetX = base.centreX + h * armReach;
  targetX = clamp(targetX, MARGIN, 1 - MARGIN);
  targetY = clamp(targetY, MARGIN, 1 - MARGIN);

  // Record which hands were OUTSIDE the disc at spawn (strike-from-outside rule)
  const handsOutsideAtSpawn = { L: true, R: true };
  if (lm) {
    for (const side of ['L', 'R']) {
      let w = lm[side === 'L' ? LM.L_WR : LM.R_WR];
      if ((w?.visibility ?? 1) < 0.5) w = lm[side === 'L' ? LM.L_EL : LM.R_EL];
      if (w) {
        handsOutsideAtSpawn[side] = dist(w, { x: targetX, y: targetY }) >= radiusNorm * GAME.HIT_K;
      }
    }
  }

  return { targetX, targetY, radiusNorm, handsOutsideAtSpawn };
}

function spawnGreen() {
  if (S.finished || S.totalPresented >= MAX_GREEN) return;

  const tier = GAME.TIERS[S.tierIndex];
  const { targetX, targetY, radiusNorm, handsOutsideAtSpawn } = _computeSpawnPos();

  S.active = {
    kind: 'green',
    x: targetX, y: targetY, radiusNorm,
    spawnT:    performance.now(),
    lifespan:  tier.lifespan,
    handsOutsideAtSpawn,
    resolved:  false,
  };

  S.totalPresented++;
  S.tierPresented++;

  debugLog('GAME', 'Green spawned tier=' + S.tierIndex + ' total=' + S.totalPresented);
  sfxSpawn();
}

function spawnTrap() {
  if (S.finished || S.trap) return;

  const { targetX, targetY, radiusNorm, handsOutsideAtSpawn } = _computeSpawnPos();

  S.trap = {
    kind: 'red',
    x: targetX, y: targetY, radiusNorm,
    spawnT:   performance.now(),
    lifespan: GAME.RED_TRAP_MS,
    handsOutsideAtSpawn,
    resolved: false,
  };
}

function despawn() {
  S.active = null;
}

function despawnTrap() {
  S.trap = null;
}

// ============================================================
// Schedule next green after ISI (build guide §4.8)
// ============================================================
function scheduleNext() {
  if (S.finished || S.totalPresented >= MAX_GREEN) return;

  // Tier advance check (before scheduling the next spawn)
  if (S.tierPresented >= GAME.TIERS[S.tierIndex].count) {
    S.tierIndex++;
    S.tierPresented = 0;
    if (S.tierIndex < GAME.TIERS.length) {
      const tierName = GAME.TIERS[S.tierIndex].name;
      _showTierBanner(tierName);
      sfxGo();
      speak(tierName + ' mode — faster!', 'high');
    }
  }

  if (S.tierIndex >= GAME.TIERS.length || S.totalPresented >= MAX_GREEN) return;

  const tier = GAME.TIERS[S.tierIndex];
  S.isiTimer = setTimeout(() => {
    if (S.finished) return;
    // Maybe spawn red trap
    if (Math.random() < GAME.RED_TRAP_PROB && !S.trap) spawnTrap();
    spawnGreen();
  }, tier.isi);
}

// ============================================================
// Register events
// ============================================================
function registerGreen(bonus) {
  S.hudScore += GAME.PTS_GREEN + bonus;
  const px = S.active ? S.active.x * _canvasW() : 0;
  const py = S.active ? S.active.y * _canvasH() : 0;
  S.popEffects.push({
    x: px, y: py,
    startTime: performance.now(),
    color: '#22C55E',
    label: '+' + (GAME.PTS_GREEN + bonus),
  });
  sfxGreen(bonus);
  debugLog('GAME', 'Green bust total=' + S.greenBusts + ' bonus=' + bonus);
}

function registerRed(reason) {
  S.hudScore = Math.max(0, S.hudScore + GAME.PTS_RED);
  const src = reason === 'trap' ? S.trap : null;
  const px = src ? src.x * _canvasW() : _canvasW() / 2;
  const py = src ? src.y * _canvasH() : _canvasH() / 2;
  S.popEffects.push({
    x: px, y: py,
    startTime: performance.now(),
    color: '#FF4D6A',
    label: reason === 'trap' ? 'TRAP!' : 'RISE!',
  });
  sfxRed();
  if (reason === 'rise') speak('Stay low!');
  debugLog('GAME', 'Red event reason=' + reason + ' total=' + S.redBusts);
}

// ============================================================
// Canvas size helpers
// ============================================================
function _canvasW() {
  const c = document.getElementById('canvas');
  return c ? c.width : 1280;
}
function _canvasH() {
  const c = document.getElementById('canvas');
  return c ? c.height : 720;
}

// ============================================================
// Per-frame callback (build guide §4.6)
// ============================================================
function _onFrame(landmarks, ctx, w, h) {
  if (!S.running) return;

  const now = performance.now();

  // Pose-lost tracking
  if (landmarks) {
    S.lastLm       = landmarks;
    S.lastPoseTime = now;
    if (S.isPoseLost) {
      S.isPoseLost = false;
      document.getElementById('pose-lost').classList.add('hidden');
    }
  } else {
    if (!S.isPoseLost && (now - S.lastPoseTime) >= POSE_LOST_MS) {
      S.isPoseLost = true;
      document.getElementById('pose-lost').classList.remove('hidden');
    }
  }

  // ---- GAME LOGIC (fresh landmarks only) ----
  if (landmarks) {
    const lm = landmarks;
    const ls = lm[LM.L_SH], rs = lm[LM.R_SH];
    const lh = lm[LM.L_HIP], rh = lm[LM.R_HIP];
    const lk = lm[LM.L_KN], rk = lm[LM.R_KN];

    if (ls && rs && lh && rh && lk && rk) {
      const hipMid  = midpt(lh, rh);

      // Low stance gate (build guide §4.5)
      const inLowStance = hipMid.y > base.coilHipY - GAME.STANCE_RISE_TOL;

      // STANCE-RISE compensation (build guide §4.6 — independent, hysteresis)
      if (!inLowStance && S.compArmed) {
        S.redBusts++;
        S.stanceRiseFaults++;
        registerRed('rise');
        S.compArmed = false;
      }
      if (inLowStance) {
        S.lowFrames++;
        if (S.lowFrames >= GAME.FAULT_CLEAR_FRAMES) S.compArmed = true;
      } else {
        S.lowFrames = 0;
      }

      // Recoil gate update
      if (recoiledCheck(lm)) S.recoiledSinceLastStrike = true;

      // ACTIVE GREEN target resolution (build guide §4.6)
      if (S.active && !S.active.resolved) {
        if (now - S.active.spawnT >= S.active.lifespan) {
          // MISS — window expired
          S.active.resolved = true;
          S.misses++;
          sfxMiss();
          despawn();
          _afterResolve();
        } else if (S.recoiledSinceLastStrike) {
          for (const hand of ['L', 'R']) {
            if (S.active.handsOutsideAtSpawn[hand] && wristInside(hand, S.active, lm)) {
              if (inLowStance) {
                // CLEAN STRIKE
                S.active.resolved = true;
                const rt = now - S.active.spawnT;
                S.reactionMs.push(rt);
                S.greenBusts++;
                if (hand === 'L') S.leftHandHits++; else S.rightHandHits++;
                if (S.totalPresented <= 9) S.hitsFirstHalf++; else S.hitsSecondHalf++;
                S.recoiledSinceLastStrike = false;
                const bonus = speedBonus(rt, S.active.lifespan);
                registerGreen(bonus);
                despawn();
                _afterResolve();
              }
              break;
            }
          }
        }
      }

      // ACTIVE RED TRAP resolution (build guide §4.6)
      if (S.trap && !S.trap.resolved) {
        if (now - S.trap.spawnT >= S.trap.lifespan) {
          despawnTrap();  // expired safely
        } else {
          for (const hand of ['L', 'R']) {
            if (S.trap.handsOutsideAtSpawn[hand] && wristInside(hand, S.trap, lm)) {
              S.redBusts++;
              S.trapStrikes++;
              registerRed('trap');
              despawnTrap();
              break;
            }
          }
        }
      }
    }
  }

  // Timer check (build guide §4.11 — <= guard, never ===)
  const remain = Math.max(0, GAME.DURATION_S - (now - S.tStart) / 1000);
  if (remain <= 0 && !S.finished) {
    _endGame();
    return;
  }

  // Finish when all 18 presented and active is resolved (build guide §4.6)
  if (S.totalPresented >= MAX_GREEN && !S.active && !S.finished) {
    // Wait one more frame to let final pop render, then end
    setTimeout(() => { if (!S.finished) _endGame(); }, 400);
    return;
  }

  // ---- RENDER ----
  ctx.clearRect(0, 0, w, h);

  if (landmarks) drawSkeleton(landmarks, ctx, w, h);

  // Active green target
  if (S.active && !S.active.resolved) {
    const elapsed = now - S.active.spawnT;
    drawGreenTarget(ctx, S.active.x * w, S.active.y * h, S.active.radiusNorm * w, elapsed, S.active.lifespan);
  }

  // Active red trap
  if (S.trap && !S.trap.resolved) {
    const elapsed = now - S.trap.spawnT;
    drawRedTrap(ctx, S.trap.x * w, S.trap.y * h, S.trap.radiusNorm * w, elapsed, S.trap.lifespan);
  }

  // Pop effects
  _renderPops(ctx, now);

  // HUD update
  _updateHUD(remain);
  _updateRecoilLight();
}

// ============================================================
// After a green resolves (hit or miss)
// ============================================================
function _afterResolve() {
  if (S.finished) return;
  if (S.totalPresented >= MAX_GREEN) return; // finish handled in frame loop
  scheduleNext();
}

// ============================================================
// Pop effects
// ============================================================
function _renderPops(ctx, now) {
  const POP_DURATION = 600;
  const alive = [];
  for (const pop of S.popEffects) {
    const age      = now - pop.startTime;
    if (age >= POP_DURATION) continue;
    const progress = age / POP_DURATION;
    drawBallPop(ctx, pop.x, pop.y, progress, pop.color);
    drawScoreLabel(ctx, pop.x, pop.y, progress, pop.label, pop.color);
    alive.push(pop);
  }
  S.popEffects = alive;
}

// ============================================================
// Tier banner
// ============================================================
function _showTierBanner(name) {
  clearTimeout(S.bannerTimer);
  const overlay = document.getElementById('tier-banner-overlay');
  const nameEl  = document.getElementById('tier-banner-name');
  if (!overlay || !nameEl) return;
  nameEl.textContent = name;
  overlay.classList.remove('hidden');
  S.bannerTimer = setTimeout(() => overlay.classList.add('hidden'), 1500);
}

// ============================================================
// HUD update
// ============================================================
function _updateHUD(remain) {
  const scoreEl    = document.getElementById('hud-score');
  const tierEl     = document.getElementById('hud-tier');
  const progressEl = document.getElementById('hud-progress');
  const timerEl    = document.getElementById('hud-timer');
  const redEl      = document.getElementById('hud-red');

  if (scoreEl)    scoreEl.textContent    = S.hudScore;
  if (progressEl) progressEl.textContent = S.greenBusts + '/18';
  if (redEl)      redEl.textContent      = S.redBusts;

  if (tierEl && S.tierIndex < GAME.TIERS.length) {
    const tierName = GAME.TIERS[S.tierIndex].name.toLowerCase();
    tierEl.textContent = GAME.TIERS[S.tierIndex].name;
    tierEl.className   = 'tier-pill ' + (tierName === 'venom' ? 'venom' : tierName === 'strike' ? 'strike' : '');
  }

  if (timerEl && remain !== undefined) {
    const m = Math.floor(remain / 60);
    const s = Math.floor(remain % 60);
    timerEl.textContent = m + ':' + String(s).padStart(2, '0');
  }
}

function _updateRecoilLight() {
  const light = document.getElementById('hud-recoil');
  if (!light) return;
  if (S.recoiledSinceLastStrike) {
    light.classList.add('ready');
  } else {
    light.classList.remove('ready');
  }
}

// ============================================================
// Game end
// ============================================================
function _endGame() {
  if (S.finished) return;
  S.finished = true;
  S.running  = false;
  clearTimeout(S.isiTimer);
  clearTimeout(S.bannerTimer);
  stopDetectionLoop();
  cancelAllSpeech();
  sfxComplete();

  document.getElementById('activity-hud').classList.add('hidden');
  document.getElementById('tier-banner-overlay').classList.add('hidden');
  document.getElementById('pose-lost').classList.add('hidden');

  const elapsed = (performance.now() - S.tStart) / 1000;
  const rawData = getRawData(elapsed);
  debugLog('GAME', '=== GAME COMPLETE ===', rawData);
  speak('Well done! Your Snake Strike results are ready.');
  onActivityComplete(rawData);
}

// ============================================================
// Raw data — NN-family shape (build guide §7, NN8 id)
// ============================================================
export function getRawData(elapsed) {
  const mean = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
  return {
    testId:          'NN8',
    greenBusts:      S.greenBusts,
    redBusts:        S.redBusts,
    misses:          S.misses,
    targetsPresented: 18,
    trapStrikes:     S.trapStrikes,
    stanceRiseFaults: S.stanceRiseFaults,
    hitsFirstHalf:   S.hitsFirstHalf,
    hitsSecondHalf:  S.hitsSecondHalf,
    avgReactionMs:   S.reactionMs.length ? Math.round(mean(S.reactionMs)) : null,
    leftHandHits:    S.leftHandHits,
    rightHandHits:   S.rightHandHits,
    elapsed:         elapsed !== undefined ? elapsed : (performance.now() - S.tStart) / 1000,
  };
}
window.getRawData = () => getRawData();
