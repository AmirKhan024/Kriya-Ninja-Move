// activity.js — FA8 Horse Stance Side Bend game engine
//
// Phase machine (internal): playing(6 reps) → complete
// Clinical channels:
//   greenBusts (X-axis, ceiling 12): clean lateral-flexion tiers
//   redBusts   (Y-axis):             compensation events (fold/stance-rise)
//
// Policy: CSS scaleX(-1) on canvas; draw landmarks with raw lm.x * w. No JS flip.
// leanDeg sign: positive = user leans right (raw space). Validate with SIGN constant.

import { debugLog, debugError } from './debug.js';
import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import { calibrationData } from './calibration.js';
import {
  drawSkeleton, drawTargetDisc, drawTiltIndicator,
  drawFoldLight, drawStanceLight, drawRepPips,
  drawBallPop, drawScoreLabel, drawCalibrationInstruction
} from './ui.js';
import {
  sfxGreen, sfxRed, sfxGo, sfxMiss,
  playCompleteChime, speak, cancelAllSpeech
} from './audio.js';
import { onActivityComplete } from './app.js';

// ============================================================
// Constants (from build guide §14 — use verbatim)
// ============================================================
const LM = {
  NOSE:0, L_SH:11, R_SH:12, L_EL:13, R_EL:14, L_WR:15, R_WR:16,
  L_HIP:23, R_HIP:24, L_KN:25, R_KN:26, L_ANK:27, R_ANK:28
};

const GAME = {
  REPS:              6,
  TIERS_PER_BEND:    2,
  DURATION_S:        90,
  BALL_RADIUS_K:     0.55,
  SIDE_OUT_K:        1.3,
  HIT_K:             1.15,
  LEAN_THRESHOLD_DEG: 14,
  FOLD_RATIO:        0.80,
  STANCE_RISE_TOL:   0.05,
  REP_WINDOW_MS:     4000,
  FAULT_CLEAR_FRAMES: 8,
  PTS_T1:            4,
  PTS_T2:            6,
  PTS_RED:          -5,
  EMA_LEAN:          0.4,
  EMA_CALIB:         0.1,
};

const MAX_GREEN  = 12;
const SIDE_ORDER = ['R', 'L', 'R', 'L', 'R', 'L'];
const SIGN       = 1;  // flip to -1 if lean sign inverted on device

const POSE_LOST_MS = 3000;
const POP_DURATION = 600;

// ============================================================
// Helpers
// ============================================================
const dist  = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const ema   = (val, prev, alpha) => prev === null ? val : alpha * val + (1 - alpha) * prev;
const midpt = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

// ============================================================
// State
// ============================================================
const S = {
  running: false,

  // Clinical
  greenBusts:       0,
  redBusts:         0,
  misses:           0,
  leftBends:        0,
  rightBends:       0,
  peakLeanL:        0,
  peakLeanR:        0,
  foldFaults:       0,
  stanceRiseFaults: 0,
  hudScore:         0,

  // Rep state
  repIndex:         0,
  repResolved:      false,
  spawnT:           0,
  tierDone:         { T1: false, T2: false },
  compArmed:        true,
  faultClearCount:  0,
  // Per-wrist outside-at-spawn flags (for reach-from-outside check)
  spawnOut: {
    lT1: true, rT1: true,
    lT2: true, rT2: true,
  },
  // Cached target positions at spawn (for handsOutsideAtSpawn check)
  // Live positions are recomputed each frame from landmarks

  // Return-to-centre gate
  waitingForReturn: false,

  // Signals
  leanEMA:          0,

  // Baseline (locked at calibration)
  base: {
    shoulderW: 0.10,
    torso:     0.20,
    lowHipY:   0.70,
  },

  // Timer
  tStart:      0,

  // Pose lost
  isPoseLost:  false,
  lastPoseTime: 0,

  // Pop effects
  popEffects:  [],

  // Cache for render when landmarks are null
  lastT:       null,   // last computed targets
};

// ============================================================
// Public API
// ============================================================
export function startActivity() {
  debugLog('GAME', 'FA8 Horse Stance Side Bend starting');

  S.base.shoulderW = calibrationData.baseShoulderW || 0.10;
  S.base.torso     = calibrationData.baseTorso     || 0.20;
  S.base.lowHipY   = calibrationData.baseLowHipY   || 0.70;

  S.running    = true;
  S.tStart     = performance.now();

  S.greenBusts       = 0;
  S.redBusts         = 0;
  S.misses           = 0;
  S.leftBends        = 0;
  S.rightBends       = 0;
  S.peakLeanL        = 0;
  S.peakLeanR        = 0;
  S.foldFaults       = 0;
  S.stanceRiseFaults = 0;
  S.hudScore         = 0;

  S.repIndex        = 0;
  S.repResolved     = false;
  S.tierDone        = { T1: false, T2: false };
  S.compArmed       = true;
  S.faultClearCount = 0;
  S.waitingForReturn = false;
  S.spawnT          = performance.now();
  S.spawnOut        = { lT1: true, rT1: true, lT2: true, rT2: true };

  S.leanEMA         = 0;
  S.isPoseLost      = false;
  S.lastPoseTime    = performance.now();
  S.popEffects      = [];
  S.lastT           = null;

  document.getElementById('calibration-overlay').classList.add('hidden');
  document.getElementById('activity-hud').classList.remove('hidden');
  document.getElementById('pose-lost').classList.add('hidden');

  _updateHUD();
  speak('Go! Lean to the ' + SIDE_ORDER[0] + ' side to reach the targets. Stay low!', 'high');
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
function _onFrame(landmarks, ctx, w, h) {
  if (!S.running) return;

  const now = performance.now();

  // Pose-lost tracking
  if (landmarks) {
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

  // Timer check
  const remain = Math.max(0, GAME.DURATION_S - (now - S.tStart) / 1000);
  if (remain <= 0 && S.running) {
    _endGame();
    return;
  }

  // Game logic (only when pose visible)
  let T = null;
  if (landmarks && !S.isPoseLost) {
    T = _computeTargets(landmarks);
    if (T) {
      S.lastT = T;
      _processFrame(landmarks, T, now, ctx, w, h);
    }
  }

  // Render
  ctx.clearRect(0, 0, w, h);
  if (landmarks) drawSkeleton(landmarks, ctx, w, h);

  const renderT = T || S.lastT;
  if (renderT) {
    drawTargetDisc(ctx, renderT.T1.x * w, renderT.T1.y * h, renderT.radius * w, S.tierDone.T1, 'T1');
    drawTargetDisc(ctx, renderT.T2.x * w, renderT.T2.y * h, renderT.radius * w, S.tierDone.T2, 'T2');
  }

  // Live lean for indicator
  const leanDeg = S.leanEMA * 180 / Math.PI;
  drawTiltIndicator(ctx, w, h, leanDeg, GAME.LEAN_THRESHOLD_DEG);

  if (renderT) {
    drawFoldLight(ctx, w, h, renderT.forwardFold);
    drawStanceLight(ctx, w, h, !renderT.inHorseStance);
  }

  drawRepPips(ctx, w, h, S.repIndex, S.tierDone, SIDE_ORDER);
  _renderPops(ctx, now);
  _updateHUD(remain);
}

// ============================================================
// Compute live targets and signals from landmarks
// ============================================================
function _computeTargets(lm) {
  const ls = lm[LM.L_SH], rs = lm[LM.R_SH];
  const lh = lm[LM.L_HIP], rh = lm[LM.R_HIP];
  const lk = lm[LM.L_KN],  rk = lm[LM.R_KN];
  const la = lm[LM.L_ANK], ra = lm[LM.R_ANK];

  if (!ls || !rs || !lh || !rh || !lk || !rk || !la || !ra) return null;
  if ((ls.visibility ?? 0) < 0.2 || (rs.visibility ?? 0) < 0.2) return null;

  const shoulderMid = midpt(ls, rs);
  const hipMid      = midpt(lh, rh);
  const kneeMid     = midpt(lk, rk);

  // Lean angle (signed: positive = user's right in raw space)
  const leanAngle = Math.atan2(shoulderMid.x - hipMid.x, hipMid.y - shoulderMid.y) * SIGN;
  S.leanEMA = ema(leanAngle, S.leanEMA, GAME.EMA_LEAN);

  // Forward-fold gate: torso foreshortens when pitching toward camera
  const liveTorso  = dist(shoulderMid, hipMid);
  const forwardFold = liveTorso < S.base.torso * GAME.FOLD_RATIO;

  // Stance-low gate: hips still below baseline
  const inHorseStance = hipMid.y > S.base.lowHipY - GAME.STANCE_RISE_TOL;

  const side     = SIDE_ORDER[S.repIndex];
  const sideSign = side === 'R' ? +1 : -1;

  const radius   = S.base.shoulderW * GAME.BALL_RADIUS_K;
  const outX     = S.base.shoulderW * GAME.SIDE_OUT_K;
  const hipY     = hipMid.y;
  const kneeY    = kneeMid.y;
  const ankleY   = Math.max(la.y, ra.y);

  const T1 = { x: hipMid.x + sideSign * outX,       y: (hipY + kneeY) / 2 };
  const T2 = { x: hipMid.x + sideSign * outX * 1.1, y: (kneeY + ankleY) / 2 };

  return { T1, T2, radius, forwardFold, inHorseStance, shoulderMid, hipMid, side, sideSign };
}

// ============================================================
// Per-frame game logic
// ============================================================
function _processFrame(lm, T, now, ctx, w, h) {
  const leanDeg = S.leanEMA * 180 / Math.PI;

  // ── Return-to-centre gate ──
  if (S.waitingForReturn) {
    if (Math.abs(leanDeg) < GAME.LEAN_THRESHOLD_DEG * 0.4) {
      S.waitingForReturn = false;
      _spawnRep(lm, T, now);
    }
    return; // don't process targets while waiting
  }

  const lWrist = lm[LM.L_WR];
  const rWrist = lm[LM.R_WR];
  if (!lWrist || !rWrist) return;

  // ── Compensation check (while target active) ──
  if (S.compArmed) {
    if (T.forwardFold) {
      S.redBusts++;
      S.foldFaults++;
      S.hudScore = Math.max(0, S.hudScore + GAME.PTS_RED);
      S.compArmed = false;
      S.faultClearCount = 0;
      S.popEffects.push({ x: T.T1.x * w, y: T.T1.y * h, startTime: now, color: '#FF4D6A', label: 'FOLD' });
      sfxRed();
      speak('Bend sideways, not forward!');
      debugLog('GAME', 'fold fault');
    } else if (!T.inHorseStance) {
      S.redBusts++;
      S.stanceRiseFaults++;
      S.hudScore = Math.max(0, S.hudScore + GAME.PTS_RED);
      S.compArmed = false;
      S.faultClearCount = 0;
      S.popEffects.push({ x: T.hipMid.x * w, y: T.hipMid.y * h, startTime: now, color: '#FF4D6A', label: 'RISE' });
      sfxRed();
      speak('Stay low — keep your stance!');
      debugLog('GAME', 'stance-rise fault');
    }
  } else {
    // Re-arm after clean frames
    if (!T.forwardFold && T.inHorseStance) {
      S.faultClearCount++;
      if (S.faultClearCount >= GAME.FAULT_CLEAR_FRAMES) {
        S.compArmed = true;
        S.faultClearCount = 0;
      }
    } else {
      S.faultClearCount = 0;
    }
  }

  // ── Green tier reach ──
  const validBend = Math.abs(leanDeg) > GAME.LEAN_THRESHOLD_DEG
                    && Math.sign(S.leanEMA) === (T.side === 'R' ? 1 : -1)
                    && !T.forwardFold
                    && T.inHorseStance;

  const tiers = [
    { key: 'T1', pos: T.T1, pts: GAME.PTS_T1, outL: S.spawnOut.lT1, outR: S.spawnOut.rT1 },
    { key: 'T2', pos: T.T2, pts: GAME.PTS_T2, outL: S.spawnOut.lT2, outR: S.spawnOut.rT2 },
  ];

  for (const tier of tiers) {
    if (tier.key === 'T2' && !S.tierDone.T1) continue; // tier order enforced
    if (S.tierDone[tier.key]) continue;

    const r = T.radius * GAME.HIT_K;
    const lReach = dist(lWrist, tier.pos) < r && tier.outL;
    const rReach = dist(rWrist, tier.pos) < r && tier.outR;
    const handReached = lReach || rReach;

    if (handReached && validBend) {
      S.tierDone[tier.key] = true;
      S.greenBusts++;
      S.hudScore += tier.pts;

      if (T.side === 'L') {
        S.leftBends++;
        S.peakLeanL = Math.max(S.peakLeanL, Math.abs(leanDeg));
      } else {
        S.rightBends++;
        S.peakLeanR = Math.max(S.peakLeanR, Math.abs(leanDeg));
      }

      const px = tier.pos.x * w;
      const py = tier.pos.y * h;
      S.popEffects.push({ x: px, y: py, startTime: now, color: '#22C55E', label: '+' + tier.pts });
      sfxGreen(tier.key);
      debugLog('GAME', 'tier=' + tier.key + ' side=' + T.side + ' g=' + S.greenBusts);

      if (tier.key === 'T2') {
        _advanceRep(now);
        return;
      }
    }
  }

  // ── Window expiry ──
  if (now - S.spawnT > GAME.REP_WINDOW_MS && !S.repResolved) {
    const bustedCount  = (S.tierDone.T1 ? 1 : 0) + (S.tierDone.T2 ? 1 : 0);
    const missesAdded  = GAME.TIERS_PER_BEND - bustedCount;
    S.misses += missesAdded;
    if (missesAdded > 0) sfxMiss();
    debugLog('GAME', 'window expired, misses+=' + missesAdded);
    _advanceRep(now);
  }
}

// ============================================================
// advanceRep
// ============================================================
function _advanceRep(now) {
  S.repResolved = true;
  S.repIndex++;
  debugLog('GAME', 'advanceRep repIndex=' + S.repIndex);

  if (S.repIndex >= GAME.REPS) {
    _endGame();
    return;
  }

  // Require return-to-centre before next rep
  S.waitingForReturn = true;
}

// Spawn the current rep's targets
function _spawnRep(lm, T, now) {
  S.repResolved     = false;
  S.tierDone        = { T1: false, T2: false };
  S.compArmed       = true;
  S.faultClearCount = 0;
  S.spawnT          = now;

  // Record whether each wrist was outside the targets at spawn
  const lWrist = lm[LM.L_WR];
  const rWrist = lm[LM.R_WR];
  const r = T.radius * GAME.HIT_K;
  S.spawnOut.lT1 = !lWrist || dist(lWrist, T.T1) > r;
  S.spawnOut.rT1 = !rWrist || dist(rWrist, T.T1) > r;
  S.spawnOut.lT2 = !lWrist || dist(lWrist, T.T2) > r;
  S.spawnOut.rT2 = !rWrist || dist(rWrist, T.T2) > r;

  const side = SIDE_ORDER[S.repIndex];
  sfxGo();
  speak('Bend to the ' + (side === 'R' ? 'right' : 'left') + '!');
  debugLog('GAME', 'spawnRep idx=' + S.repIndex + ' side=' + side);
  _updateHUD(null);
}

// ============================================================
// Pop effects
// ============================================================
function _renderPops(ctx, now) {
  const alive = [];
  for (const pop of S.popEffects) {
    const age  = now - pop.startTime;
    if (age >= POP_DURATION) continue;
    const prog = age / POP_DURATION;
    drawBallPop(ctx, pop.x, pop.y, prog, pop.color);
    drawScoreLabel(ctx, pop.x, pop.y, prog, pop.label, pop.color);
    alive.push(pop);
  }
  S.popEffects = alive;
}

// ============================================================
// HUD
// ============================================================
function _updateHUD(remain) {
  const scoreEl  = document.getElementById('hud-score');
  const sideEl   = document.getElementById('hud-side');
  const repEl    = document.getElementById('hud-reps');
  const compEl   = document.getElementById('hud-compensations');
  const tiersEl  = document.getElementById('hud-tiers');
  const timerEl2 = document.getElementById('hud-timer');

  if (scoreEl) scoreEl.textContent = S.hudScore;
  if (sideEl)  sideEl.textContent  = S.repIndex < GAME.REPS
    ? (SIDE_ORDER[S.repIndex] === 'R' ? 'Lean R →' : '← Lean L')
    : 'Done!';
  if (repEl)   repEl.textContent   = (Math.min(S.repIndex + 1, GAME.REPS)) + '/' + GAME.REPS;
  if (compEl)  compEl.textContent  = S.redBusts;
  if (tiersEl) tiersEl.textContent = S.greenBusts;
  if (timerEl2 && remain != null) {
    const s = Math.ceil(remain);
    const m = Math.floor(s / 60);
    timerEl2.textContent = m + ':' + String(s % 60).padStart(2, '0');
  }
}

// ============================================================
// leanAsymmetry helper
// ============================================================
function _computeAsymmetry() {
  const l = S.peakLeanL;
  const r = S.peakLeanR;
  const maxLean = Math.max(l, r);
  if (maxLean === 0) return 0;
  return Math.abs(l - r) / maxLean;
}

// ============================================================
// End game
// ============================================================
function _endGame() {
  if (!S.running) return;
  S.running = false;
  stopDetectionLoop();
  cancelAllSpeech();
  playCompleteChime();

  document.getElementById('activity-hud').classList.add('hidden');
  document.getElementById('pose-lost').classList.add('hidden');

  const elapsed = (performance.now() - S.tStart) / 1000;
  const rawData = getRawData(elapsed);
  debugLog('GAME', '=== GAME COMPLETE ===', rawData);
  speak('Well done! Your side-bend results are ready.');
  onActivityComplete(rawData);
}

// ============================================================
// getRawData — FA8 shape (§7)
// ============================================================
export function getRawData(elapsed) {
  const e = elapsed !== undefined ? elapsed : (performance.now() - S.tStart) / 1000;
  return {
    testId:           'FA8',
    greenBusts:       S.greenBusts,
    redBusts:         S.redBusts,
    misses:           S.misses,
    leftBends:        S.leftBends,
    rightBends:       S.rightBends,
    peakLeanL:        Math.round(S.peakLeanL * 10) / 10,
    peakLeanR:        Math.round(S.peakLeanR * 10) / 10,
    leanAsymmetry:    _computeAsymmetry(),
    foldFaults:       S.foldFaults,
    stanceRiseFaults: S.stanceRiseFaults,
    elapsed:          e,
  };
}

window.getRawData = () => getRawData();
