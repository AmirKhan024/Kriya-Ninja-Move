// activity.js — KS4 Elephant Stance game engine
//
// Phase machine: countdown → playing (3 cycles) → complete
// No leg split — both legs squat together for 3 hold cycles.
//
// Green balls (per cycle, 3 balls, 20 pts max):
//   KNEE_L (+5): left knee tracks out over left foot at depth
//   KNEE_R (+5): right knee tracks out over right foot at depth
//   HIP_DEPTH (+10): hips reach parallel depth AND hold ≥ 2 s
//
// Red faults (at most once per cycle per type):
//   CAVE_L, CAVE_R: knee valgus  (−5 each)
//   HEEL_L, HEEL_R: heel rise    (−5 each)
//   LEAN:           torso collapse (−5)
//
// Policy: CSS scaleX(-1) on canvas; draw landmark raw coords (lm.x * w, lm.y * h). No JS flip.

import { debugLog, debugWarn } from './debug.js';
import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import { calibrationData } from './calibration.js';
import {
  drawSkeleton, drawBall, drawCaveZone,
  drawBallPop, drawScoreLabel,
  drawCalibrationInstruction, drawSquatGhost,
  drawDepthGauge, drawHoldArc,
  updateCalibrationChecklist, updateCalibrationProgress
} from './ui.js';
import {
  playGreen, playRed, playCycleComplete,
  playCompleteChime, playCalibrationBeep,
  playRisingTone, playCountdownTick, speak, cancelAllSpeech
} from './audio.js';
import { onActivityComplete } from './app.js';

// ============================================================
// Constants (from spec §4.1 — use verbatim)
// ============================================================
const LM = {
  NOSE:0, L_SH:11, R_SH:12,
  L_HIP:23, R_HIP:24, L_KN:25, R_KN:26,
  L_ANK:27, R_ANK:28,
  L_HEEL:29, R_HEEL:30, L_FOOT:31, R_FOOT:32
};

const GAME = {
  CYCLES:              3,
  DURATION_S:          75,
  BALL_RADIUS_K:       0.55,
  CAVE_INSET_FRAC:     0.22,
  DEPTH_TOL:           0.04,
  RISE_RESET:          0.25,
  KNEE_ARM_DEPTH:      0.35,
  FAULT_ARM_DEPTH:     0.30,
  HOLD_DWELL_MS:       2000,
  KNEE_OUT_TOL:        0.02,
  HEEL_RISE_TOL:       0.035,
  LEAN_COLLAPSE_RATIO: 0.78,
  ENABLE_LEAN_FAULT:   true,
  FAULT_CLEAR_FRAMES:  8,
  PTS_KNEE:            5,
  PTS_HIP_DEPTH:       10,
  PTS_RED:             -5,
  EMA_DEPTH:           0.4,
  EMA_CALIB:           0.1,
};

const MAX_GREEN    = 9;   // 3 balls × 3 cycles
const POSE_LOST_MS = 3000;
const COUNTDOWN_S  = 3;
const BANNER_MS    = 2200; // cycle-complete banner display time

// ============================================================
// Helper math
// ============================================================
const dist  = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const ema   = (val, prev, alpha) => prev === null ? val : alpha * val + (1 - alpha) * prev;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mid   = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

// ============================================================
// Module-level state
// ============================================================
let base = {};   // locked at calibration

const S = {
  running:      false,
  phase:        'idle',   // countdown | playing | banner | complete

  // Scoring
  greenBusts:   0,
  redBusts:     0,
  hudScore:     0,

  // Per-cycle
  cycle:        0,
  cyclePhase:   'descending',  // descending | holding
  greenBustedThisCycle: { KNEE_L: false, KNEE_R: false, HIP_DEPTH: false },
  redFiredThisCycle:    { CAVE_L: false, CAVE_R: false, HEEL_L: false, HEEL_R: false, LEAN: false },
  faultArmed:           { CAVE_L: true,  CAVE_R: true,  HEEL_L: true,  HEEL_R: true,  LEAN: true  },
  faultClearCount:      { CAVE_L: 0,     CAVE_R: 0,     HEEL_L: 0,     HEEL_R: 0,     LEAN: 0     },
  anyEventThisCycle: false,

  // Depth
  depthEMA:       0,
  holdTimerStart: null,
  maxHoldMs:      0,
  depthAchieved:  0,

  // Fault totals for report
  caveFaultL: 0, caveFaultR: 0,
  heelFaultL: 0, heelFaultR: 0,
  leanFaults: 0,

  // Countdown
  countdownN:     COUNTDOWN_S,
  countdownTick:  -1,

  // Banner
  bannerStartTime: 0,
  bannerCycle:     0,

  // Timer
  startTime:     0,
  elapsed:       0,

  // Pose lost
  isPoseLost:    false,
  lastPoseTime:  0,

  // Pop effects
  popEffects:    [],

  // Last targets (for render even without landmarks)
  lastTargets:   null,

  // Active fault state for rendering
  activeFaults:  { CAVE_L: false, CAVE_R: false },
};

// ============================================================
// Public API
// ============================================================
export function startActivity() {
  debugLog('GAME', 'KS4 Elephant Stance starting');

  base = { ...calibrationData };

  S.running      = true;
  S.phase        = 'countdown';
  S.greenBusts   = 0;
  S.redBusts     = 0;
  S.hudScore     = 0;
  S.cycle        = 0;
  S.cyclePhase   = 'descending';
  S.depthEMA     = 0;
  S.holdTimerStart = null;
  S.maxHoldMs    = 0;
  S.depthAchieved = 0;
  S.caveFaultL   = 0; S.caveFaultR = 0;
  S.heelFaultL   = 0; S.heelFaultR = 0;
  S.leanFaults   = 0;
  S.countdownN   = COUNTDOWN_S;
  S.countdownTick = -1;
  S.isPoseLost   = false;
  S.lastPoseTime = performance.now();
  S.popEffects   = [];
  S.lastTargets  = null;
  S.activeFaults = { CAVE_L: false, CAVE_R: false };
  _resetCycleState();

  S.startTime    = performance.now();
  S.elapsed      = 0;

  document.getElementById('calibration-overlay').classList.add('hidden');
  document.getElementById('activity-hud').classList.remove('hidden');
  document.getElementById('pose-lost').classList.add('hidden');
  document.getElementById('cycle-banner').classList.add('hidden');

  _updateHUD();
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
      debugWarn('POSE', 'Lost');
    }
  }

  switch (S.phase) {
    case 'countdown': _handleCountdown(landmarks, ctx, w, h, now); break;
    case 'playing':   _handlePlaying(landmarks, ctx, w, h, now);   break;
    case 'banner':    _handleBanner(landmarks, ctx, w, h, now);    break;
    case 'complete':  _endGame(); break;
  }
}

// ============================================================
// Countdown phase
// ============================================================
function _handleCountdown(landmarks, ctx, w, h, now) {
  ctx.clearRect(0, 0, w, h);
  drawSquatGhost(ctx, w, h);
  if (landmarks) drawSkeleton(landmarks, ctx, w, h);

  const elapsed = (now - S.startTime) / 1000;
  const tick    = COUNTDOWN_S - Math.floor(elapsed);

  if (tick !== S.countdownTick && tick > 0) {
    S.countdownTick = tick;
    playCountdownTick();
  }

  drawCalibrationInstruction(ctx, w, h, tick > 0 ? String(tick) : 'Go!');

  if (elapsed >= COUNTDOWN_S) {
    S.phase     = 'playing';
    S.startTime = now;
    speak('Go! Squat wide and deep — push your knees out!', 'high');
    _updateHUD();
  }
}

// ============================================================
// Playing phase
// ============================================================
function _handlePlaying(landmarks, ctx, w, h, now) {
  // Timer
  S.elapsed = (now - S.startTime) / 1000;
  const remain = Math.max(0, GAME.DURATION_S - S.elapsed);
  _updateTimer(remain);
  if (remain <= 0 && !S.isPoseLost) {
    _endGame();
    return;
  }

  let T = null;

  if (landmarks && !S.isPoseLost) {
    const ls = landmarks[LM.L_SH], rs = landmarks[LM.R_SH];
    const lh = landmarks[LM.L_HIP], rh = landmarks[LM.R_HIP];
    const lk = landmarks[LM.L_KN],  rk = landmarks[LM.R_KN];
    const la = landmarks[LM.L_ANK], ra = landmarks[LM.R_ANK];

    if (ls && rs && lh && rh && lk && rk && la && ra &&
        (ls.visibility ?? 0) >= 0.2 && (rs.visibility ?? 0) >= 0.2 &&
        (lk.visibility ?? 0) >= 0.2 && (rk.visibility ?? 0) >= 0.2 &&
        (la.visibility ?? 0) >= 0.2 && (ra.visibility ?? 0) >= 0.2) {

      T = _computeTargets(landmarks);
      S.lastTargets = T;

      // Normalized squat depth
      const hipMidY  = (lh.y + rh.y) / 2;
      const kneeMidY = (lk.y + rk.y) / 2;
      const rawDepth = clamp((hipMidY - base.standHipY) / Math.max(0.05, base.thighLen), 0, 1.4);
      S.depthEMA     = ema(rawDepth, S.depthEMA, GAME.EMA_DEPTH);
      S.depthAchieved = Math.max(S.depthAchieved, S.depthEMA);

      const DEPTH_AT_BOTTOM = hipMidY >= (kneeMidY - GAME.DEPTH_TOL);
      const DEPTH_RISEN     = S.depthEMA < GAME.RISE_RESET;

      // --- Step 1: Knee-out greens ---
      if (S.depthEMA > GAME.KNEE_ARM_DEPTH) {
        if (!S.greenBustedThisCycle.KNEE_L && _kneeTracksOut(landmarks, 'L')) {
          S.greenBustedThisCycle.KNEE_L = true;
          _registerGreen('KNEE_L', T.KNEE_L.x * w, T.KNEE_L.y * h, now, GAME.PTS_KNEE);
        }
        if (!S.greenBustedThisCycle.KNEE_R && _kneeTracksOut(landmarks, 'R')) {
          S.greenBustedThisCycle.KNEE_R = true;
          _registerGreen('KNEE_R', T.KNEE_R.x * w, T.KNEE_R.y * h, now, GAME.PTS_KNEE);
        }
      }

      // --- Step 2: Hip-depth green (held ball) ---
      if (DEPTH_AT_BOTTOM) {
        if (S.holdTimerStart === null) S.holdTimerStart = now;
        const heldMs = now - S.holdTimerStart;
        if (heldMs >= GAME.HOLD_DWELL_MS && !S.greenBustedThisCycle.HIP_DEPTH) {
          S.greenBustedThisCycle.HIP_DEPTH = true;
          _registerGreen('HIP_DEPTH', T.HIP_DEPTH.x * w, T.HIP_DEPTH.y * h, now, GAME.PTS_HIP_DEPTH);
        }
        S.maxHoldMs = Math.max(S.maxHoldMs, heldMs);
      } else {
        S.holdTimerStart = null;
      }

      // --- Step 3: Red faults ---
      if (S.depthEMA > GAME.FAULT_ARM_DEPTH) {
        _evalFault('CAVE_L', _isCaveL(landmarks), now, T.CAVE_L.x * w, T.CAVE_L.y * h);
        _evalFault('CAVE_R', _isCaveR(landmarks), now, T.CAVE_R.x * w, T.CAVE_R.y * h);
        _evalFault('HEEL_L', _isHeelRiseL(landmarks), now, la.x * w, la.y * h);
        _evalFault('HEEL_R', _isHeelRiseR(landmarks), now, ra.x * w, ra.y * h);
        if (GAME.ENABLE_LEAN_FAULT) {
          const shMid = mid(ls, rs);
          const hiMid = mid(lh, rh);
          const liveTorso = Math.hypot(shMid.x - hiMid.x, shMid.y - hiMid.y);
          _evalFault('LEAN', liveTorso < base.torso * GAME.LEAN_COLLAPSE_RATIO, now, hiMid.x * w, hiMid.y * h);
        }

        // Update active fault state for cave zone rendering
        S.activeFaults.CAVE_L = _isCaveL(landmarks);
        S.activeFaults.CAVE_R = _isCaveR(landmarks);
      } else {
        S.activeFaults.CAVE_L = false;
        S.activeFaults.CAVE_R = false;
      }

      // --- Step 4: Cycle completion ---
      if (DEPTH_RISEN && S.anyEventThisCycle) {
        _closeCycle(now);
      }

      // Update cycle phase
      S.cyclePhase = DEPTH_AT_BOTTOM ? 'holding' : 'descending';
    }
  }

  // --- Render ---
  ctx.clearRect(0, 0, w, h);

  if (landmarks) drawSkeleton(landmarks, ctx, w, h);

  const td = T || S.lastTargets;
  if (td) {
    const r = td.radius * w;

    // Cave zone circles
    drawCaveZone(ctx, td.CAVE_L.x * w, td.CAVE_L.y * h, r, S.activeFaults.CAVE_L);
    drawCaveZone(ctx, td.CAVE_R.x * w, td.CAVE_R.y * h, r, S.activeFaults.CAVE_R);

    // Green balls (tier 0 = knee, tier 1 = hip)
    drawBall(ctx, td.KNEE_L.x * w, td.KNEE_L.y * h, r, S.greenBustedThisCycle.KNEE_L,    0);
    drawBall(ctx, td.KNEE_R.x * w, td.KNEE_R.y * h, r, S.greenBustedThisCycle.KNEE_R,    0);
    drawBall(ctx, td.HIP_DEPTH.x * w, td.HIP_DEPTH.y * h, r, S.greenBustedThisCycle.HIP_DEPTH, 1);

    // Hold progress arc around HIP_DEPTH ball
    if (S.holdTimerStart !== null) {
      const heldFrac = Math.min(1, (performance.now() - S.holdTimerStart) / GAME.HOLD_DWELL_MS);
      drawHoldArc(ctx, td.HIP_DEPTH.x * w, td.HIP_DEPTH.y * h, r, heldFrac);
    }

    drawDepthGauge(ctx, w, h, S.depthEMA);
  }

  _renderPops(ctx, performance.now());
  _updateHUD();
}

// ============================================================
// Cycle-complete banner phase
// ============================================================
function _handleBanner(landmarks, ctx, w, h, now) {
  ctx.clearRect(0, 0, w, h);
  if (landmarks) drawSkeleton(landmarks, ctx, w, h);
  if (S.lastTargets) {
    const td = S.lastTargets;
    const r  = td.radius * w;
    drawBall(ctx, td.KNEE_L.x * w, td.KNEE_L.y * h, r, S.greenBustedThisCycle.KNEE_L, 0);
    drawBall(ctx, td.KNEE_R.x * w, td.KNEE_R.y * h, r, S.greenBustedThisCycle.KNEE_R, 0);
    drawBall(ctx, td.HIP_DEPTH.x * w, td.HIP_DEPTH.y * h, r, S.greenBustedThisCycle.HIP_DEPTH, 1);
    drawDepthGauge(ctx, w, h, S.depthEMA);
  }

  if (now - S.bannerStartTime >= BANNER_MS) {
    document.getElementById('cycle-banner').classList.add('hidden');
    _resetCycleState();
    S.phase     = 'playing';
    S.startTime = performance.now();
    speak('Cycle ' + (S.cycle + 1) + ' — squat again!', 'high');
    _updateHUD();
  }
}

// ============================================================
// Anthropometric target computation (§4.4)
// ============================================================
function _computeTargets(lm) {
  const ls = lm[LM.L_SH], rs = lm[LM.R_SH];
  const lh = lm[LM.L_HIP], rh = lm[LM.R_HIP];
  const lk = lm[LM.L_KN],  rk = lm[LM.R_KN];

  const shoulderW   = dist(ls, rs);
  const hipMid      = mid(lh, rh);
  const kneeMid     = mid(lk, rk);
  const radius      = shoulderW * GAME.BALL_RADIUS_K;

  const depthTargetY  = kneeMid.y;
  const caveInsetX    = (base.rAnkleX - base.lAnkleX) * GAME.CAVE_INSET_FRAC;

  return {
    KNEE_L:    { x: base.lAnkleX,                   y: depthTargetY },
    KNEE_R:    { x: base.rAnkleX,                   y: depthTargetY },
    HIP_DEPTH: { x: hipMid.x,                       y: depthTargetY },
    CAVE_L:    { x: base.lAnkleX + caveInsetX,      y: depthTargetY },
    CAVE_R:    { x: base.rAnkleX - caveInsetX,      y: depthTargetY },
    radius, hipMid, kneeMid,
  };
}

// ============================================================
// Knee-out check (§4.6 Step 1 + §7)
// ============================================================
function _kneeTracksOut(lm, side) {
  const knee  = lm[side === 'L' ? LM.L_KN  : LM.R_KN];
  const ankle = lm[side === 'L' ? LM.L_ANK : LM.R_ANK];
  if (!knee || !ankle || (knee.visibility ?? 0) < 0.5) return false;
  return side === 'L'
    ? knee.x <= ankle.x + GAME.KNEE_OUT_TOL
    : knee.x >= ankle.x - GAME.KNEE_OUT_TOL;
}

// ============================================================
// Fault conditions
// ============================================================
function _isCaveL(lm) {
  const kn = lm[LM.L_KN];
  if (!kn || (kn.visibility ?? 0) < 0.5) return false;
  const caveInsetX = (base.rAnkleX - base.lAnkleX) * GAME.CAVE_INSET_FRAC;
  return kn.x > (base.lAnkleX + caveInsetX);
}

function _isCaveR(lm) {
  const kn = lm[LM.R_KN];
  if (!kn || (kn.visibility ?? 0) < 0.5) return false;
  const caveInsetX = (base.rAnkleX - base.lAnkleX) * GAME.CAVE_INSET_FRAC;
  return kn.x < (base.rAnkleX - caveInsetX);
}

function _isHeelRiseL(lm) {
  const foot = lm[LM.L_FOOT], heel = lm[LM.L_HEEL];
  if (!foot || !heel) return false;
  const liveGap = foot.y - heel.y;
  return (liveGap - base.heelGapL) > GAME.HEEL_RISE_TOL;
}

function _isHeelRiseR(lm) {
  const foot = lm[LM.R_FOOT], heel = lm[LM.R_HEEL];
  if (!foot || !heel) return false;
  const liveGap = foot.y - heel.y;
  return (liveGap - base.heelGapR) > GAME.HEEL_RISE_TOL;
}

// ============================================================
// Fault evaluation: fire once per cycle, re-arm after clear frames
// ============================================================
function _evalFault(type, active, now, px, py) {
  if (active) {
    S.faultClearCount[type] = 0;
    if (S.faultArmed[type] && !S.redFiredThisCycle[type]) {
      S.redFiredThisCycle[type] = true;
      S.faultArmed[type] = false;
      _registerRed(type, px, py, now);
    }
  } else {
    S.faultClearCount[type]++;
    if (S.faultClearCount[type] >= GAME.FAULT_CLEAR_FRAMES) {
      S.faultArmed[type] = true;
    }
  }
}

// ============================================================
// Register green / red events
// ============================================================
function _registerGreen(key, px, py, now, pts) {
  S.greenBusts++;
  S.hudScore += pts;
  S.anyEventThisCycle = true;
  S.popEffects.push({ x: px, y: py, startTime: now, color: '#22C55E', label: '+' + pts });
  playGreen(key === 'HIP_DEPTH' ? 1 : 0);
  debugLog('GAME', 'Green bust ' + key + ' cycle=' + S.cycle + ' total=' + S.greenBusts);
}

function _registerRed(type, px, py, now) {
  S.redBusts++;
  S.hudScore = Math.max(0, S.hudScore + GAME.PTS_RED);
  S.anyEventThisCycle = true;
  S.popEffects.push({ x: px, y: py, startTime: now, color: '#FF4D6A', label: type.replace('_', '!') });
  playRed();

  if (type === 'CAVE_L') { S.caveFaultL++; speak('Left knee in!'); }
  else if (type === 'CAVE_R') { S.caveFaultR++; speak('Right knee in!'); }
  else if (type === 'HEEL_L') { S.heelFaultL++; speak('Left heel down!'); }
  else if (type === 'HEEL_R') { S.heelFaultR++; speak('Right heel down!'); }
  else if (type === 'LEAN')   { S.leanFaults++;  speak('Chest up!'); }
  debugLog('GAME', 'Red fault ' + type + ' cycle=' + S.cycle + ' total=' + S.redBusts);
}

// ============================================================
// Cycle management
// ============================================================
function _closeCycle(now) {
  const completedCycle = S.cycle;
  S.cycle++;
  debugLog('GAME', 'Cycle ' + completedCycle + ' complete. Total greens=' + S.greenBusts + ' reds=' + S.redBusts);

  playCycleComplete();

  if (S.cycle >= GAME.CYCLES) {
    S.phase = 'complete';
    return;
  }

  // Brief cycle-complete banner
  S.phase          = 'banner';
  S.bannerStartTime = now;
  S.bannerCycle    = S.cycle;

  const el = document.getElementById('cycle-banner');
  const titleEl   = document.getElementById('cycle-banner-title');
  const msgEl     = document.getElementById('cycle-banner-message');
  if (el)      el.classList.remove('hidden');
  if (titleEl) titleEl.textContent = 'Cycle ' + completedCycle + ' complete!';
  if (msgEl)   msgEl.textContent   = 'Cycle ' + (S.cycle + 1) + ' of 3 — stand up and squat again';

  speak('Cycle ' + completedCycle + ' done! Stand up and go again.', 'high');
}

function _resetCycleState() {
  S.greenBustedThisCycle = { KNEE_L: false, KNEE_R: false, HIP_DEPTH: false };
  S.redFiredThisCycle    = { CAVE_L: false, CAVE_R: false, HEEL_L: false, HEEL_R: false, LEAN: false };
  S.faultArmed           = { CAVE_L: true,  CAVE_R: true,  HEEL_L: true,  HEEL_R: true,  LEAN: true  };
  S.faultClearCount      = { CAVE_L: 0,     CAVE_R: 0,     HEEL_L: 0,     HEEL_R: 0,     LEAN: 0     };
  S.anyEventThisCycle    = false;
  S.holdTimerStart       = null;
  S.cyclePhase           = 'descending';
  S.activeFaults         = { CAVE_L: false, CAVE_R: false };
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
// HUD
// ============================================================
function _updateHUD() {
  const scoreEl  = document.getElementById('hud-score');
  const cycleEl  = document.getElementById('hud-cycle');
  const faultEl  = document.getElementById('hud-faults');
  const greenEl  = document.getElementById('hud-greens');

  if (scoreEl)  scoreEl.textContent  = S.hudScore;
  if (cycleEl)  cycleEl.textContent  = 'Cycle ' + (S.cycle + 1) + '/' + GAME.CYCLES;
  if (faultEl)  faultEl.textContent  = S.redBusts;
  if (greenEl)  greenEl.textContent  = S.greenBusts;
}

function _updateTimer(remain) {
  const timerEl = document.getElementById('hud-timer');
  if (!timerEl) return;
  const m = Math.floor(remain / 60);
  const s = Math.floor(remain % 60);
  timerEl.textContent = m + ':' + String(s).padStart(2, '0');
}

// ============================================================
// Game end
// ============================================================
function _endGame() {
  S.running = false;
  stopDetectionLoop();
  cancelAllSpeech();
  playCompleteChime();

  document.getElementById('activity-hud').classList.add('hidden');
  document.getElementById('cycle-banner').classList.add('hidden');
  document.getElementById('calibration-overlay').classList.add('hidden');
  document.getElementById('pose-lost').classList.add('hidden');

  S.elapsed = (performance.now() - S.startTime) / 1000;

  const rawData = getRawData();
  debugLog('GAME', '=== GAME COMPLETE ===', rawData);
  speak('Well done! Your elephant stance results are ready.');
  onActivityComplete(rawData);
}

// ============================================================
// Raw data export (§7)
// ============================================================
export function getRawData() {
  return {
    testId:         'KS4',
    greenBusts:     S.greenBusts,
    redBusts:       S.redBusts,
    cycles:         GAME.CYCLES,
    depthAchieved:  S.depthAchieved,
    maxHoldMs:      S.maxHoldMs,
    caveFaultL:     S.caveFaultL,
    caveFaultR:     S.caveFaultR,
    heelFaultL:     S.heelFaultL,
    heelFaultR:     S.heelFaultR,
    leanFaults:     S.leanFaults,
    formScore:      clamp(1 - S.redBusts / 9, 0, 1),
    elapsed:        S.elapsed,
  };
}
window.getRawData = getRawData;
