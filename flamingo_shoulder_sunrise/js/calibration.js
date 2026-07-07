// calibration.js — Two-phase calibration for FA6 Flamingo Shoulder Sunrise
//
// Phase 1 (pre_calib): Full body in frame, arms relaxed at sides.
//   Gates: shoulders + hips + BOTH ankles visible, body height span ≥ threshold.
//   Capture: armLengthNorm (avg of L+R), both ankle positions, shoulder positions.
//   Instant confirm: ~300 ms hold (slightly longer than NN6 — full body needed).
//
// Phase 2 (lift_leg): "Lift one leg to start."
//   Detect ankle Y asymmetry > 0.05 per spec §FA6.
//   Hold: ~600 ms (enough to confirm intentional lift, not a stumble).
//   Capture: liftedSide, liftedAnkleXNorm (original X), standingAnkleYNorm.
//   Calls onCalibrationComplete(calibrationData) when done.
//
// Policy D: liftedRight = leftAnkleY - rightAnkleY > 0.05 (Y grows downward).
// Policy E: instant confirm (~200-600 ms), hysteresis for exit thresholds.
// Policy F: distanceHint emitted via calibration-text element.
// Policy G: EMA smoothing on ankle Y during leg-lift phase.

import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import {
  // BACKUP 2026-07-07: drawCalibrationInstruction removed — canvas text is cropped by object-fit:cover
  // in the portrait stage (issue #2). Instructions come from the DOM #calibration-text element.
  drawSkeleton, drawStandingGhost, drawCalibrationGhost,
  updateCalibrationChecklist, updateCalibrationProgress
} from './ui.js';
import { playCalibrationBeep, playRisingTone, speak } from './audio.js';
import { onCalibrationComplete } from './app.js';
import { debugLog, debugError, debugWarn } from './debug.js';

// ============================================================
// Thresholds
// ============================================================
const PRECALIB_CONFIRM_MS  = 300;    // ms hold for initial body presence
const LIFT_CONFIRM_MS      = 600;    // ms hold for leg lift (longer = intentional)
const TIMEOUT_MS           = 30000;  // max calibration time per phase
const MIN_CORE_CONF        = 0.3;    // min visibility for shoulders/hips
const MIN_ANKLE_CONF       = 0.2;    // min visibility for ankles
// ADDED 2026-07-07: ankles must sit above this normalized Y to count as "in frame" (issue #1).
const ANKLE_IN_FRAME_MAX   = 0.98;
const MIN_WRIST_CONF       = 0.2;    // min visibility for wrists
const MIN_BODY_SPAN        = 0.38;   // shoulder-to-ankle span as fraction of frame
const EXIT_BODY_SPAN       = 0.28;   // hysteresis: stay in-frame if above this
const ANKLE_ASYM_ENTER     = 0.05;   // enter lifted-leg state if asymmetry > this
const ANKLE_ASYM_EXIT      = 0.03;   // exit if asymmetry drops below this
const EMA_ALPHA            = 0.30;   // smoothing for ankle Y during lift phase
const ARM_LENGTH_FALLBACK  = 0.30;   // used only if no fingertip/wrist sample at all
const MIN_ARM_LENGTH       = 0.18;   // unchanged (sane floor)
const MAX_ARM_LENGTH       = 0.45;   // cap so a bad reading can't place the ball out of reach
const MIN_FINGERTIP_CONF   = 0.20;   // visibility floor for the index/fingertip landmark
const HAND_FACTOR          = 1.10;   // wrist→fingertip extension, used only when fingertip not visible

// ============================================================
// Module state
// ============================================================
let phase          = 'pre_calib';  // 'pre_calib' | 'lift_leg'
let calibStartTime = 0;
let holdStartTime  = 0;
let isHolding      = false;
let calibrating    = false;
let lastLogTime    = 0;
let risingTonePlayed = false;

// Smoothed ankle values for leg-lift phase
let smoothedAnkleYL = null;
let smoothedAnkleYR = null;

let armSamples = [];   // shoulder→fingertip vertical lengths gathered during the pre_calib hold

// Snapshot from pre_calib phase (passed to lift_leg phase)
let preCalibSnapshot = null;

// ============================================================
// Exported calibration result — read by activity.js
// ============================================================
export let calibrationData = {
  armLengthNorm:       ARM_LENGTH_FALLBACK,
  liftedSide:          null,    // 'left' | 'right'
  liftedAnkleXNorm:    0.5,    // X of lifted ankle at calibration time
  standingAnkleYNorm:  0.88,   // Y of ankles when standing (ground level)
  lShoulderXNorm:      0.55,
  rShoulderXNorm:      0.45,
  lShoulderYNorm:      0.28,
  rShoulderYNorm:      0.28,
  timestamp:           0
};

// ============================================================
// Public API
// ============================================================
export function startCalibration() {
  debugLog('CALIB', 'Starting FA6 calibration — phase: pre_calib');

  phase          = 'pre_calib';
  calibStartTime = performance.now();
  holdStartTime  = 0;
  isHolding      = false;
  calibrating    = true;
  lastLogTime    = 0;
  risingTonePlayed = false;
  smoothedAnkleYL  = null;
  smoothedAnkleYR  = null;
  preCalibSnapshot = null;
  armSamples       = [];

  _showCalibrationOverlay();
  _updateCalibText('Stand so your full body is visible — arms relaxed at sides');

  speak('Stand so the camera can see your full body from head to feet, with both arms relaxed at your sides.');
  startDetectionLoop(onCalibrationFrame);
}

export function stopCalibration() {
  calibrating = false;
  stopDetectionLoop();
}

// ============================================================
// Per-frame callback
// ============================================================
function onCalibrationFrame(landmarks, ctx, w, h) {
  if (!calibrating) return;

  const now     = performance.now();
  const elapsed = now - calibStartTime;

  // Timer display
  const timerEl = document.getElementById('calibration-timer');
  if (timerEl) timerEl.textContent = (elapsed / 1000).toFixed(0) + 's / 30s';

  // Timeout
  if (elapsed > TIMEOUT_MS) {
    debugError('CALIB', 'Calibration TIMEOUT in phase: ' + phase);
    stopCalibration();
    document.getElementById('calibration-timeout').classList.remove('hidden');
    speak('Calibration timed out. Please try again.', 'high');
    return;
  }

  // Draw appropriate ghost
  if (phase === 'pre_calib') drawStandingGhost(ctx, w, h);
  else drawCalibrationGhost(ctx, w, h);

  // No landmarks
  if (!landmarks) {
    // BACKUP 2026-07-07: removed canvas drawCalibrationInstruction (issue #2 — cropped text).
    _updateCalibText('Step closer to the camera');
    updateCalibrationChecklist([
      { label: 'Full body visible', pass: false },
      { label: 'Ankles in frame', pass: false },
      { label: 'Distance OK', pass: false }
    ]);
    updateCalibrationProgress(0);
    holdStartTime = 0;
    isHolding     = false;
    return;
  }

  drawSkeleton(landmarks, ctx, w, h);

  if (phase === 'pre_calib') {
    _runPreCalib(landmarks, ctx, w, h, now);
  } else {
    _runLiftLeg(landmarks, ctx, w, h, now);
  }
}

// ============================================================
// Phase 1: Pre-calibration (full body in frame, arms relaxed)
// ============================================================
function _runPreCalib(landmarks, ctx, w, h, now) {
  const lShoulder = landmarks[11];
  const rShoulder = landmarks[12];
  const lHip      = landmarks[23];
  const rHip      = landmarks[24];
  const lAnkle    = landmarks[27];
  const rAnkle    = landmarks[28];
  const lWrist    = landmarks[15];
  const rWrist    = landmarks[16];

  // Gate A: core joints visible
  const coreVis =
    lShoulder && rShoulder && lHip && rHip &&
    (lShoulder.visibility ?? 0) >= MIN_CORE_CONF &&
    (rShoulder.visibility ?? 0) >= MIN_CORE_CONF &&
    (lHip.visibility ?? 0) >= MIN_CORE_CONF &&
    (rHip.visibility ?? 0) >= MIN_CORE_CONF;

  // Gate B: both ankles visible (needed for standing check + arm length)
  const anklesVis =
    lAnkle && rAnkle &&
    (lAnkle.visibility ?? 0) >= MIN_ANKLE_CONF &&
    (rAnkle.visibility ?? 0) >= MIN_ANKLE_CONF;

  // ADDED 2026-07-07: Gate B2 — ankles must be INSIDE the frame (issue #1 root cause: feet off-frame
  // made standingAnkleYNorm > 1 and broke drop detection). Require ankle Y < ANKLE_IN_FRAME_MAX.
  const anklesInFrame = anklesVis && lAnkle.y < ANKLE_IN_FRAME_MAX && rAnkle.y < ANKLE_IN_FRAME_MAX;

  // Gate C: body height span (distance check) — shoulder-to-ankle
  let bodySpan = 0;
  if (coreVis && anklesInFrame) {
    const shoulderMidY = (lShoulder.y + rShoulder.y) / 2;
    const ankleMidY    = (lAnkle.y   + rAnkle.y)   / 2;
    bodySpan = Math.abs(ankleMidY - shoulderMidY);
  }
  const threshold = isHolding ? EXIT_BODY_SPAN : MIN_BODY_SPAN;
  const gateC     = coreVis && anklesInFrame && bodySpan >= threshold;

  const allPassed = coreVis && anklesInFrame && gateC;

  // Throttled log
  if (now - lastLogTime > 1200) {
    debugLog('CALIB', 'pre_calib gates', {
      coreVis, anklesVis,
      bodySpan: bodySpan.toFixed(3), gateC, allPassed
    });
    lastLogTime = now;
  }

  // Instruction
  let msg;
  if (!coreVis)          msg = 'Step closer — upper body must be fully visible';
  else if (!anklesVis)   msg = 'Step back so your full body fits in frame';
  else if (!anklesInFrame) msg = 'Step back — show your feet in the frame';
  else if (!gateC)       msg = 'Step back — you are too close to the camera';
  else                   msg = 'Hold still…';

  // BACKUP 2026-07-07: removed canvas drawCalibrationInstruction (issue #2). DOM text only.
  _updateCalibText(msg);

  updateCalibrationChecklist([
    { label: 'Full body visible', pass: coreVis && anklesInFrame },
    { label: 'Feet in frame',     pass: !!anklesInFrame },
    { label: 'Distance OK',       pass: gateC }
  ]);

  if (allPassed) {
    if (!isHolding) {
      holdStartTime    = now;
      isHolding        = true;
      risingTonePlayed = false;
    }
    if (!risingTonePlayed) {
      playRisingTone(PRECALIB_CONFIRM_MS);
      risingTonePlayed = true;
    }
    const armSample = _measureArmLengthNorm(landmarks);
    if (armSample !== null) armSamples.push(armSample);
    const held     = now - holdStartTime;
    const fraction = Math.min(1, held / PRECALIB_CONFIRM_MS);
    updateCalibrationProgress(fraction);

    if (held >= PRECALIB_CONFIRM_MS) {
      _capturePreCalib(landmarks, w, h);
    }
  } else {
    if (isHolding) debugLog('CALIB', 'pre_calib hold broken');
    holdStartTime    = 0;
    isHolding        = false;
    risingTonePlayed = false;
    armSamples       = [];
    updateCalibrationProgress(0);
  }
}

// Vertical shoulder→fingertip length as a fraction of frame height, averaged across L+R.
// Prefers the index fingertip (19/20); falls back to wrist (15/16) × HAND_FACTOR.
function _measureArmLengthNorm(landmarks) {
  const ls = landmarks[11], rs = landmarks[12];
  const lw = landmarks[15], rw = landmarks[16];
  const li = landmarks[19], ri = landmarks[20];
  if (!ls || !rs) return null;
  const sideLen = (shoulder, wrist, index) => {
    if (index && (index.visibility ?? 0) >= MIN_FINGERTIP_CONF) {
      return Math.abs(index.y - shoulder.y);                 // shoulder→fingertip (vertical)
    }
    if (wrist && (wrist.visibility ?? 0) >= MIN_WRIST_CONF) {
      return Math.abs(wrist.y - shoulder.y) * HAND_FACTOR;   // estimate fingertip from the wrist
    }
    return null;
  };
  const vals = [sideLen(ls, lw, li), sideLen(rs, rw, ri)].filter(v => v !== null);
  if (vals.length === 0) return null;
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  if (avg < MIN_ARM_LENGTH || avg > MAX_ARM_LENGTH) return null;  // reject implausible frames
  return avg;
}

function _capturePreCalib(landmarks, w, h) {
  const ls = landmarks[11], rs = landmarks[12];
  const lh = landmarks[23], rh = landmarks[24];
  const la = landmarks[27], ra = landmarks[28];

  // Robust shoulder→fingertip length = median of samples gathered during the hold.
  let armLengthNorm = ARM_LENGTH_FALLBACK;
  if (armSamples.length > 0) {
    const sorted = [...armSamples].sort((a, b) => a - b);
    armLengthNorm = sorted[Math.floor(sorted.length / 2)];
  }
  armLengthNorm = Math.max(MIN_ARM_LENGTH, Math.min(MAX_ARM_LENGTH, armLengthNorm));

  const standingAnkleYNorm = ((la.y + ra.y) / 2);

  preCalibSnapshot = {
    armLengthNorm,
    standingAnkleYNorm,
    lAnkleXNorm: la.x,
    rAnkleXNorm: ra.x,
    lShoulderXNorm: ls.x,
    rShoulderXNorm: rs.x,
    lShoulderYNorm: ls.y,
    rShoulderYNorm: rs.y
  };

  debugLog('CALIB', 'pre_calib captured', preCalibSnapshot);
  playCalibrationBeep();

  // Transition to lift_leg phase
  phase          = 'lift_leg';
  calibStartTime = performance.now();
  holdStartTime  = 0;
  isHolding      = false;
  risingTonePlayed = false;
  smoothedAnkleYL = null;
  smoothedAnkleYR = null;

  _updateCalibText('Lift one leg to start — balance on the other');
  speak('Now lift one leg off the floor. Keep your balance and hold still.', 'high');
}

// ============================================================
// Phase 2: Lift-leg detection (Policy D)
// ============================================================
function _runLiftLeg(landmarks, ctx, w, h, now) {
  const lAnkle = landmarks[27];
  const rAnkle = landmarks[28];
  const lShoulder = landmarks[11];
  const rShoulder = landmarks[12];

  const coreVis = lShoulder && rShoulder &&
    (lShoulder.visibility ?? 0) >= MIN_CORE_CONF &&
    (rShoulder.visibility ?? 0) >= MIN_CORE_CONF;

  const anklesAvail =
    lAnkle && (lAnkle.visibility ?? 0) >= MIN_ANKLE_CONF &&
    rAnkle && (rAnkle.visibility ?? 0) >= MIN_ANKLE_CONF;

  // EMA-smooth ankle Y values (Policy G)
  if (anklesAvail) {
    const alpha = EMA_ALPHA;
    smoothedAnkleYL = smoothedAnkleYL === null
      ? lAnkle.y : alpha * lAnkle.y + (1 - alpha) * smoothedAnkleYL;
    smoothedAnkleYR = smoothedAnkleYR === null
      ? rAnkle.y : alpha * rAnkle.y + (1 - alpha) * smoothedAnkleYR;
  }

  // Policy D: liftedRight = leftAnkleY − rightAnkleY > 0.05
  let detectedSide = null;
  if (smoothedAnkleYL !== null && smoothedAnkleYR !== null) {
    const diff = smoothedAnkleYL - smoothedAnkleYR;
    const threshold = isHolding ? ANKLE_ASYM_EXIT : ANKLE_ASYM_ENTER;
    if (diff > threshold)  detectedSide = 'right';  // left lower → right raised
    if (diff < -threshold) detectedSide = 'left';   // right lower → left raised
  }

  const allPassed = coreVis && anklesAvail && detectedSide !== null;

  if (now - lastLogTime > 1200) {
    debugLog('CALIB', 'lift_leg', {
      smoothedAnkleYL: smoothedAnkleYL?.toFixed(3),
      smoothedAnkleYR: smoothedAnkleYR?.toFixed(3),
      diff: (smoothedAnkleYL !== null ? (smoothedAnkleYL - smoothedAnkleYR).toFixed(3) : 'n/a'),
      detectedSide,
      allPassed
    });
    lastLogTime = now;
  }

  let msg;
  if (!coreVis)      msg = 'Upper body must be visible — step back';
  else if (!anklesAvail) msg = 'Make sure both feet are visible';
  else if (!detectedSide) msg = 'Lift one leg — try raising it a bit higher';
  else msg = 'Hold still — ' + (detectedSide === 'left' ? 'left' : 'right') + ' leg lifted!';

  // BACKUP 2026-07-07: removed canvas drawCalibrationInstruction (issue #2). DOM text only.
  _updateCalibText(msg);

  updateCalibrationChecklist([
    { label: 'Standing upright',    pass: !!coreVis },
    { label: 'Both feet visible',   pass: !!anklesAvail },
    { label: 'One leg lifted',      pass: !!detectedSide }
  ]);

  if (allPassed) {
    if (!isHolding) {
      holdStartTime    = now;
      isHolding        = true;
      risingTonePlayed = false;
    }
    if (!risingTonePlayed) {
      playRisingTone(LIFT_CONFIRM_MS);
      risingTonePlayed = true;
    }
    const held     = now - holdStartTime;
    const fraction = Math.min(1, held / LIFT_CONFIRM_MS);
    updateCalibrationProgress(fraction);

    if (held >= LIFT_CONFIRM_MS) {
      _captureLiftLeg(landmarks, detectedSide);
    }
  } else {
    if (isHolding) debugLog('CALIB', 'lift_leg hold broken (side: ' + detectedSide + ')');
    holdStartTime    = 0;
    isHolding        = false;
    risingTonePlayed = false;
    updateCalibrationProgress(0);
  }
}

function _captureLiftLeg(landmarks, liftedSide) {
  const snap  = preCalibSnapshot;
  const lAnkle = landmarks[27];
  const rAnkle = landmarks[28];

  // Lifted ankle X: current position of the lifted side's ankle
  const liftedAnkleXNorm = liftedSide === 'left'
    ? (lAnkle?.x ?? snap.lAnkleXNorm)
    : (rAnkle?.x ?? snap.rAnkleXNorm);

  calibrationData = {
    armLengthNorm:      snap.armLengthNorm,
    liftedSide,
    liftedAnkleXNorm,
    standingAnkleYNorm: snap.standingAnkleYNorm,
    liftedAnkleXNorm_L: snap.lAnkleXNorm,
    liftedAnkleXNorm_R: snap.rAnkleXNorm,
    lShoulderXNorm:     snap.lShoulderXNorm,
    rShoulderXNorm:     snap.rShoulderXNorm,
    lShoulderYNorm:     snap.lShoulderYNorm,
    rShoulderYNorm:     snap.rShoulderYNorm,
    timestamp:          Date.now()
  };

  debugLog('CALIB', 'lift_leg CONFIRMED', calibrationData);
  playCalibrationBeep();

  stopCalibration();
  document.getElementById('calibration-overlay').classList.add('hidden');
  onCalibrationComplete();
}

// ============================================================
// Helpers
// ============================================================
function _showCalibrationOverlay() {
  document.getElementById('calibration-overlay').classList.remove('hidden');
  document.getElementById('activity-hud').classList.add('hidden');
  document.getElementById('calibration-timeout').classList.add('hidden');
}

function _updateCalibText(msg) {
  const el = document.getElementById('calibration-text');
  if (el) {
    el.style.visibility = 'visible';
    el.textContent = msg;
  }
}
