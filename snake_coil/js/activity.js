// activity.js — KS6 Snake Coil game engine
//
// Phase machine: countdown(3s) → playing(12 alternating reps) → complete
//
// Clinical channels:
//   greenBusts (X-axis, ceiling 12): clean thoracic rotations
//   redBusts   (Y-axis):             compensation events (hip turn / stance rise)
//
// Policy: CSS scaleX(-1) on canvas; draw raw lm.x * w (no JS flip).
// z is NEVER mirrored — rotation math uses raw poseLandmarks z.
// SIGN=1 constant at source; flip to -1 if device z-convention is inverted.

import { debugLog, debugWarn } from './debug.js';
import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import { calibrationData } from './calibration.js';
import {
  drawSkeleton, drawRotationTarget, drawTwistDial,
  drawHipLight, drawStanceLight, drawBallPop, drawScoreLabel,
  drawCalibrationInstruction
} from './ui.js';
import {
  sfxGo, sfxGreen, sfxRed, sfxTick, sfxMiss, playCompleteChime,
  speak, cancelAllSpeech
} from './audio.js';
import { onActivityComplete } from './app.js';

const LM = {
  NOSE:0, L_SH:11, R_SH:12, L_EL:13, R_EL:14, L_WR:15, R_WR:16,
  L_HIP:23, R_HIP:24, L_KN:25, R_KN:26, L_ANK:27, R_ANK:28
};

const GAME = {
  REPS:                12,
  DURATION_S:          90,
  BALL_RADIUS_K:       0.55,
  ROT_TARGET_K:        1.9,
  HIT_K:               1.15,
  ROT_THRESHOLD:       0.10,
  ROT_FULL:            0.22,
  FORESHORTEN_THRESHOLD: 0.80,
  HIP_ROT_TOL:         0.07,
  STANCE_RISE_TOL:     0.05,
  REP_WINDOW_MS:       3500,
  FAULT_CLEAR_FRAMES:  8,
  PTS_GREEN:           5,
  PTS_DEPTH_MAX:       3,
  PTS_RED:             -5,
  EMA_ROT:             0.4,
  EMA_CALIB:           0.1,
};
const MAX_GREEN  = 12;
const SIDE_ORDER = ['R','L','R','L','R','L','R','L','R','L','R','L'];
const POSE_LOST_MS = 3000;

// Flip to -1 if z convention is inverted on device (single source change)
const SIGN = 1;

const ema   = (v, p, a) => p === null ? v : a * v + (1 - a) * p;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

const S = {
  running:  false,
  phase:    'idle',

  // Clinical counts
  greenBusts:       0,
  redBusts:         0,
  hudScore:         0,
  misses:           0,
  leftRotations:    0,
  rightRotations:   0,
  peakRotL:         0,
  peakRotR:         0,
  hipTurnFaults:    0,
  stanceRiseFaults: 0,

  // Rotation signal state
  thoracicRotEMA: 0,

  // Active rep
  repIndex:              0,
  resolved:              false,
  spawnT:                0,
  compArmed:             true,
  cleanFrames:           0,
  handsOutsideAtSpawnL:  false,
  handsOutsideAtSpawnR:  false,
  waitingReturn:         false,

  // Active target (normalized coords)
  target:  null,   // { x, y, side, radius }

  // Countdown
  countdownStart: 0,
  countdownLast:  4,

  // Timer
  tStart:   0,
  finished: false,

  // Pose lost
  isPoseLost:   false,
  lastPoseTime: 0,

  // Pop effects
  popEffects: [],

  // Canvas size (updated per frame, used by compensation pop placement)
  canvasW: 640,
  canvasH: 480,

  // Body baseline from calibration
  base: null,
};

export function startActivity() {
  debugLog('GAME', 'KS6 Snake Coil starting');

  S.base = {
    shoulderW: calibrationData.baseShoulderW || 0.10,
    hipW:      calibrationData.baseHipW      || 0.08,
    lowHipY:   calibrationData.lowHipY       || 0.65,
    shoulderY: calibrationData.shoulderY     || 0.35,
    zNoise:    calibrationData.zNoise        || 0.02,
  };

  S.running         = true;
  S.phase           = 'countdown';
  S.greenBusts      = S.redBusts = S.hudScore = 0;
  S.misses          = S.leftRotations = S.rightRotations = 0;
  S.peakRotL        = S.peakRotR = 0;
  S.hipTurnFaults   = S.stanceRiseFaults = 0;
  S.thoracicRotEMA  = 0;
  S.repIndex        = 0;
  S.resolved        = false;
  S.spawnT          = 0;
  S.compArmed       = true;
  S.cleanFrames     = 0;
  S.waitingReturn   = false;
  S.target          = null;
  S.countdownStart  = performance.now();
  S.countdownLast   = 4;
  S.tStart          = 0;
  S.finished        = false;
  S.isPoseLost      = false;
  S.lastPoseTime    = performance.now();
  S.popEffects      = [];

  document.getElementById('calibration-overlay').classList.add('hidden');
  document.getElementById('activity-hud').classList.remove('hidden');
  document.getElementById('pose-lost').classList.add('hidden');

  _updateHUD();
  speak('Get ready — hold your wide low stance.', 'high');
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

function _onFrame(landmarks, ctx, w, h) {
  if (!S.running) return;

  const now = performance.now();
  S.canvasW = w;
  S.canvasH = h;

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

  switch (S.phase) {
    case 'countdown': _handleCountdown(landmarks, ctx, w, h, now); break;
    case 'playing':   _handlePlay(landmarks, ctx, w, h, now);      break;
    case 'complete':  _endGame(); break;
  }
}

// ============================================================
// Countdown phase
// ============================================================
function _handleCountdown(landmarks, ctx, w, h, now) {
  ctx.clearRect(0, 0, w, h);
  if (landmarks) drawSkeleton(landmarks, ctx, w, h);

  const elapsed   = now - S.countdownStart;
  const remaining = 3000 - elapsed;
  const val       = Math.ceil(remaining / 1000);

  if (val >= 1 && val < S.countdownLast) {
    S.countdownLast = val;
    sfxTick();
  }

  drawCalibrationInstruction(ctx, w, h, val > 0 ? String(val) : 'GO!');

  if (elapsed >= 3000) {
    S.phase  = 'playing';
    S.tStart = now;
    if (landmarks) _spawnTarget(now, landmarks);
    sfxGo();
  }
}

// ============================================================
// Rotation signal computation (build guide §4.3)
// z source: poseLandmarks (image-relative depth, NOT poseWorldLandmarks)
// z is never mirrored; SIGN corrects for device convention if needed
// ============================================================
function _computeRotation(landmarks) {
  const ls = landmarks[LM.L_SH], rs = landmarks[LM.R_SH];
  const lh = landmarks[LM.L_HIP], rh = landmarks[LM.R_HIP];
  if (!ls || !rs || !lh || !rh) return null;

  const shoulderRot = rs.z - ls.z;
  const hipRot      = rh.z - lh.z;
  let thoracicRot   = shoulderRot - hipRot;

  // Subtract calibration zNoise baseline (sign-preserving)
  const noise  = S.base.zNoise;
  thoracicRot  = thoracicRot - Math.sign(thoracicRot) * Math.min(Math.abs(thoracicRot), noise);

  // Apply device sign convention and smooth
  S.thoracicRotEMA = ema(SIGN * thoracicRot, S.thoracicRotEMA, GAME.EMA_ROT);
  const rotMag     = Math.abs(S.thoracicRotEMA);

  const shoulderW      = Math.abs(rs.x - ls.x);
  const hipW           = Math.abs(rh.x - lh.x);
  const foreshortenRatio = shoulderW / Math.max(hipW, 1e-3);

  const rotating   = (rotMag > GAME.ROT_THRESHOLD) || (foreshortenRatio < GAME.FORESHORTEN_THRESHOLD);
  const hipSquare  = Math.abs(hipRot) < GAME.HIP_ROT_TOL;
  const hipMidY    = (lh.y + rh.y) / 2;
  const inLowStance = hipMidY > S.base.lowHipY - GAME.STANCE_RISE_TOL;

  return { rotMag, rotating, hipSquare, inLowStance, foreshortenRatio, hipRot };
}

// ============================================================
// Playing phase
// ============================================================
function _handlePlay(landmarks, ctx, w, h, now) {
  const elapsed = (now - S.tStart) / 1000;
  const remain  = Math.max(0, GAME.DURATION_S - elapsed);

  // Timer guard
  if (remain <= 0 && !S.finished) {
    _endGame();
    return;
  }

  // Update timer DOM
  const mins    = Math.floor(remain / 60);
  const secs    = Math.floor(remain % 60);
  const timerEl = document.getElementById('hud-timer');
  if (timerEl) timerEl.textContent = mins + ':' + String(secs).padStart(2, '0');

  // Compute rotation signal
  let rot = null;
  if (landmarks && !S.isPoseLost) {
    rot = _computeRotation(landmarks);
  } else {
    // Decay EMA toward zero when no landmarks
    S.thoracicRotEMA = ema(0, S.thoracicRotEMA, GAME.EMA_ROT);
  }

  const rotMag        = rot ? rot.rotMag        : 0;
  const rotating      = rot ? rot.rotating      : false;
  const hipSquare     = rot ? rot.hipSquare     : true;
  const inLowStance   = rot ? rot.inLowStance   : true;
  const foreshortenRatio = rot ? rot.foreshortenRatio : 1;

  // --- Active target logic ---
  if (!S.waitingReturn && S.target !== null && !S.resolved) {
    _processActiveTarget(landmarks, now, rotating, hipSquare, inLowStance, rotMag, w, h);
  } else if (!S.waitingReturn && S.target === null && S.repIndex < GAME.REPS && landmarks && !S.isPoseLost) {
    // First spawn after countdown (landmarks were null at exact GO moment)
    _spawnTarget(now, landmarks);
  } else if (S.waitingReturn) {
    // Return-to-centre gate: wait until user un-twists to front
    if (foreshortenRatio > 0.9 && rotMag < GAME.ROT_THRESHOLD * 0.5) {
      S.waitingReturn = false;
      if (S.repIndex < GAME.REPS && landmarks && !S.isPoseLost) {
        _spawnTarget(now, landmarks);
      }
    }
  }

  // --- Render ---
  ctx.clearRect(0, 0, w, h);
  if (landmarks) drawSkeleton(landmarks, ctx, w, h);
  if (S.target && !S.waitingReturn) {
    drawRotationTarget(ctx, S.target.x * w, S.target.y * h, S.target.radius * w, S.target.side, S.resolved);
  }
  drawTwistDial(ctx, w, h, S.thoracicRotEMA, GAME.ROT_THRESHOLD, GAME.ROT_FULL);
  drawHipLight(ctx, w, h, !hipSquare);
  drawStanceLight(ctx, w, h, !inLowStance);
  _renderPops(ctx, now);

  _updateHUD();
}

function _processActiveTarget(landmarks, now, rotating, hipSquare, inLowStance, rotMag, w, h) {
  // 1. Compensation check (hysteresis — fire once per disarm cycle)
  if (!hipSquare && S.compArmed) {
    S.redBusts++;
    S.hipTurnFaults++;
    _registerRed('hip', now);
    S.compArmed   = false;
    S.cleanFrames = 0;
  } else if (!inLowStance && S.compArmed) {
    S.redBusts++;
    S.stanceRiseFaults++;
    _registerRed('rise', now);
    S.compArmed   = false;
    S.cleanFrames = 0;
  }

  // Re-arm after FAULT_CLEAR_FRAMES consecutive clean frames
  if (hipSquare && inLowStance) {
    S.cleanFrames++;
    if (!S.compArmed && S.cleanFrames >= GAME.FAULT_CLEAR_FRAMES) {
      S.compArmed = true;
    }
  } else {
    S.cleanFrames = 0;
  }

  // 2. Green reach check
  if (landmarks) {
    const lwr  = landmarks[LM.L_WR];
    const rwr  = landmarks[LM.R_WR];
    const hitR = S.target.radius * GAME.HIT_K;

    const lwrReached = lwr && dist2(lwr, S.target) <= hitR;
    const rwrReached = rwr && dist2(rwr, S.target) <= hitR;

    const handReached = (lwrReached && S.handsOutsideAtSpawnL) ||
                        (rwrReached && S.handsOutsideAtSpawnR);

    const side      = SIDE_ORDER[S.repIndex];
    const signMatch = side === 'R' ? (S.thoracicRotEMA > 0) : (S.thoracicRotEMA < 0);
    const rotatedCorrectly = rotating && signMatch && hipSquare && inLowStance;

    if (handReached && rotatedCorrectly) {
      S.resolved = true;

      if (side === 'L') {
        S.leftRotations++;
        S.peakRotL = Math.max(S.peakRotL, rotMag);
      } else {
        S.rightRotations++;
        S.peakRotR = Math.max(S.peakRotR, rotMag);
      }

      S.greenBusts++;
      const depthBonus = Math.round(GAME.PTS_DEPTH_MAX * clamp(rotMag / GAME.ROT_FULL, 0, 1));
      S.hudScore += GAME.PTS_GREEN + depthBonus;

      S.popEffects.push({
        x: S.target.x * S.canvasW, y: S.target.y * S.canvasH,
        startTime: performance.now(), color: '#22C55E',
        label: '+' + (GAME.PTS_GREEN + depthBonus)
      });

      sfxGreen(depthBonus);
      debugLog('GAME', 'Green rep=' + S.repIndex + ' side=' + side + ' rotMag=' + rotMag.toFixed(3) + ' bonus=' + depthBonus);
      _advanceRep(now, landmarks);
      return;
    }
  }

  // 3. Window expiry
  if ((now - S.spawnT) > GAME.REP_WINDOW_MS) {
    S.resolved = true;
    S.misses++;
    sfxMiss();
    debugLog('GAME', 'Miss rep=' + S.repIndex);
    _advanceRep(now, landmarks);
  }
}

function _spawnTarget(now, landmarks) {
  if (S.repIndex >= GAME.REPS) return;

  const side = SIDE_ORDER[S.repIndex];
  let target;

  if (landmarks) {
    const ls = landmarks[LM.L_SH], rs = landmarks[LM.R_SH];
    if (ls && rs) {
      const midX     = (ls.x + rs.x) / 2;
      const midY     = (ls.y + rs.y) / 2;
      const radius   = S.base.shoulderW * GAME.BALL_RADIUS_K;
      const reachOut = S.base.shoulderW * GAME.ROT_TARGET_K;
      target = {
        x:      side === 'R' ? midX + reachOut : midX - reachOut,
        y:      midY,
        side,
        radius,
      };
    }
  }

  if (!target) {
    const radius   = S.base.shoulderW * GAME.BALL_RADIUS_K;
    const reachOut = S.base.shoulderW * GAME.ROT_TARGET_K;
    target = {
      x:      side === 'R' ? 0.5 + reachOut : 0.5 - reachOut,
      y:      S.base.shoulderY,
      side,
      radius,
    };
  }

  S.target      = target;
  S.spawnT      = now;
  S.resolved    = false;
  S.compArmed   = true;
  S.cleanFrames = 0;

  // Record which hands were outside the target at spawn
  if (landmarks) {
    const lwr  = landmarks[LM.L_WR];
    const rwr  = landmarks[LM.R_WR];
    const hitR = target.radius * GAME.HIT_K;
    S.handsOutsideAtSpawnL = !lwr || dist2(lwr, target) > hitR;
    S.handsOutsideAtSpawnR = !rwr || dist2(rwr, target) > hitR;
  } else {
    S.handsOutsideAtSpawnL = true;
    S.handsOutsideAtSpawnR = true;
  }

  sfxGo();
  debugLog('GAME', 'Target spawned side=' + side + ' rep=' + S.repIndex, { x: target.x.toFixed(3), y: target.y.toFixed(3) });
}

function _advanceRep(now, landmarks) {
  S.repIndex++;
  debugLog('GAME', 'advanceRep → repIndex=' + S.repIndex);

  if (S.repIndex >= GAME.REPS) {
    S.phase = 'complete';
    return;
  }

  S.target        = null;
  S.waitingReturn = true;
}

function _registerRed(type, now) {
  S.hudScore = Math.max(0, S.hudScore + GAME.PTS_RED);
  if (S.target) {
    S.popEffects.push({
      x: S.target.x * S.canvasW, y: S.target.y * S.canvasH,
      startTime: now, color: '#FF4D6A',
      label: type === 'hip' ? 'HIP!' : 'RISE!'
    });
  }
  sfxRed();
  speak(type === 'hip' ? 'Keep hips square!' : 'Stay low in the stance!');
  debugLog('GAME', 'Compensation type=' + type + ' total=' + S.redBusts);
}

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

function _updateHUD() {
  const scoreEl = document.getElementById('hud-score');
  const sideEl  = document.getElementById('hud-side');
  const compsEl = document.getElementById('hud-comps');
  const rotsEl  = document.getElementById('hud-rots');

  if (scoreEl) scoreEl.textContent = S.hudScore;
  if (compsEl) compsEl.textContent = S.redBusts;
  if (rotsEl)  rotsEl.textContent  = S.greenBusts;

  const curSide = S.repIndex < GAME.REPS ? SIDE_ORDER[S.repIndex] : '—';
  if (sideEl) {
    sideEl.textContent = curSide;
    sideEl.className   = curSide === 'R' ? 'hud-side-r' : curSide === 'L' ? 'hud-side-l' : '';
  }

  // Rep pips
  const pipsEl = document.getElementById('rep-pips');
  if (pipsEl) {
    pipsEl.innerHTML = SIDE_ORDER.map((side, i) => {
      let cls = 'rep-pip ' + (side === 'L' ? 'pip-l' : 'pip-r');
      if (i < S.repIndex) cls += ' pip-done';
      else if (i === S.repIndex && S.phase === 'playing' && !S.waitingReturn) cls += ' pip-active';
      return `<span class="${cls}">${side}</span>`;
    }).join('');
  }
}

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

  const elapsed = S.tStart > 0 ? (performance.now() - S.tStart) / 1000 : 0;
  const raw = getRawData(elapsed);
  debugLog('GAME', '=== COMPLETE ===', raw);
  speak('Well done! Your Snake Coil results are ready.');
  onActivityComplete(raw);
}

// ============================================================
// Raw data (§7 KS-family shape)
// ============================================================
export function getRawData(elapsed) {
  const peakMax = Math.max(S.peakRotL, S.peakRotR);
  const rotationAsymmetry = peakMax > 0
    ? Math.abs(S.peakRotL - S.peakRotR) / peakMax
    : null;

  return {
    testId:             'KS6',
    greenBusts:         S.greenBusts,
    redBusts:           S.redBusts,
    misses:             S.misses,
    leftRotations:      S.leftRotations,
    rightRotations:     S.rightRotations,
    peakRotL:           S.peakRotL,
    peakRotR:           S.peakRotR,
    rotationAsymmetry,
    hipTurnFaults:      S.hipTurnFaults,
    stanceRiseFaults:   S.stanceRiseFaults,
    elapsed:            elapsed !== undefined ? elapsed : (S.tStart > 0 ? (performance.now() - S.tStart) / 1000 : 0),
  };
}

window.getRawData = () => getRawData();
