// calibration.js — Calibration for NN6 Fish Tap
// Gates: upper body visible, wrists in frame, not too far.
// Instant confirm: 200ms hold once all gates pass (spec: ~200ms for reflex games).

import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import { drawSkeleton, drawCalibrationGhost, updateCalibrationChecklist, updateCalibrationProgress, drawCalibrationInstruction } from './ui.js';
import { playCalibrationBeep, playRisingTone, speak } from './audio.js';
import { onCalibrationComplete } from './app.js';
import { debugLog, debugError, debugWarn } from './debug.js';

// ============================================================
// Thresholds
// ============================================================
const CONFIRM_DURATION    = 200;    // ms — instant confirm for reflex game
const TIMEOUT_DURATION    = 25000;  // ms — max calibration time
const MIN_LANDMARK_CONF   = 0.3;
const MIN_WRIST_CONF      = 0.2;
const MIN_BODY_HEIGHT     = 0.30;   // shoulder-to-hip span as fraction of frame height
// Hysteresis: enter if all above threshold, exit only if clearly broken
const EXIT_BODY_HEIGHT    = 0.22;

// ============================================================
// State
// ============================================================
let calibrating      = false;
let calibStartTime   = 0;
let holdStartTime    = 0;
let isHolding        = false;
let lastLogTime      = 0;
let risingTonePlayed = false;

// ============================================================
// Exported calibration data for activity.js
// ============================================================
export let calibrationData = {
  shoulderWidth:  0,
  shoulderMidY:   0,
  hipY:           0,
  timestamp:      0
};

export function startCalibration() {
  debugLog('CALIB', 'Starting calibration for NN6 Fish Tap');
  calibrating      = true;
  calibStartTime   = performance.now();
  holdStartTime    = 0;
  isHolding        = false;
  lastLogTime      = 0;
  risingTonePlayed = false;

  document.getElementById('calibration-overlay').classList.remove('hidden');
  document.getElementById('activity-hud').classList.add('hidden');
  document.getElementById('calibration-timeout').classList.add('hidden');

  const calibTextEl = document.getElementById('calibration-text');
  if (calibTextEl) {
    calibTextEl.style.visibility = 'visible';
    calibTextEl.textContent = 'Stand so your upper body and both arms are visible';
  }

  speak('Stand so the camera can see your shoulders and both hands. Then tap the fish as they swim by!');
  startDetectionLoop(onCalibrationFrame);
}

export function stopCalibration() {
  calibrating = false;
  stopDetectionLoop();
}

function onCalibrationFrame(landmarks, ctx, w, h) {
  if (!calibrating) return;

  const now     = performance.now();
  const elapsed = now - calibStartTime;

  // Timer display
  const timerEl = document.getElementById('calibration-timer');
  if (timerEl) timerEl.textContent = (elapsed / 1000).toFixed(0) + 's / 25s';

  // Ghost guide
  drawCalibrationGhost(ctx, w, h);

  // Timeout
  if (elapsed > TIMEOUT_DURATION) {
    debugError('CALIB', 'Calibration TIMEOUT');
    stopCalibration();
    document.getElementById('calibration-timeout').classList.remove('hidden');
    speak('Calibration timed out. Please try again.', 'high');
    return;
  }

  // No landmarks
  if (!landmarks) {
    drawCalibrationInstruction(ctx, w, h, 'Step closer — camera cannot see you');
    const el = document.getElementById('calibration-text');
    if (el) el.textContent = 'Step closer to the camera';
    updateCalibrationChecklist([
      { label: 'Upper body visible', pass: false },
      { label: 'Both wrists in frame', pass: false },
      { label: 'Distance OK', pass: false }
    ]);
    updateCalibrationProgress(0);
    holdStartTime = 0;
    isHolding = false;
    return;
  }

  drawSkeleton(landmarks, ctx, w, h);

  // Required: shoulders 11,12 and hips 23,24
  const lShoulder = landmarks[11];
  const rShoulder = landmarks[12];
  const lHip      = landmarks[23];
  const rHip      = landmarks[24];
  const lWrist    = landmarks[15];
  const rWrist    = landmarks[16];

  const coreVisible =
    lShoulder && rShoulder && lHip && rHip &&
    (lShoulder.visibility ?? 0) >= MIN_LANDMARK_CONF &&
    (rShoulder.visibility ?? 0) >= MIN_LANDMARK_CONF &&
    (lHip.visibility ?? 0) >= MIN_LANDMARK_CONF &&
    (rHip.visibility ?? 0) >= MIN_LANDMARK_CONF;

  // Gate A: body height span (distance check)
  let bodyHeightSpan = 0;
  if (coreVisible) {
    const shoulderMidY = (lShoulder.y + rShoulder.y) / 2;
    const hipMidY      = (lHip.y + rHip.y) / 2;
    bodyHeightSpan     = Math.abs(hipMidY - shoulderMidY);
  }
  const gateA = coreVisible && bodyHeightSpan >= (isHolding ? EXIT_BODY_HEIGHT : MIN_BODY_HEIGHT);

  // Gate B: both wrists visible
  const gateB =
    lWrist && rWrist &&
    (lWrist.visibility ?? 0) >= MIN_WRIST_CONF &&
    (rWrist.visibility ?? 0) >= MIN_WRIST_CONF;

  const allPassed = gateA && gateB;

  // Throttled logging
  if (now - lastLogTime > 1000) {
    debugLog('CALIB', 'Gate check', {
      coreVisible,
      bodyHeightSpan: bodyHeightSpan.toFixed(3),
      gateA,
      gateB: !!gateB,
      allPassed
    });
    lastLogTime = now;
  }

  // Determine instruction
  let msg;
  if (!coreVisible) {
    msg = 'Step closer — full upper body must be visible';
  } else if (!gateA) {
    msg = 'Step back slightly — you are too close';
  } else if (!gateB) {
    msg = 'Hold both arms out so your hands are visible';
  } else {
    msg = 'Hold still…';
  }

  drawCalibrationInstruction(ctx, w, h, msg);
  const el = document.getElementById('calibration-text');
  if (el) el.textContent = msg;

  updateCalibrationChecklist([
    { label: 'Upper body visible', pass: !!coreVisible },
    { label: 'Both wrists in frame', pass: !!gateB },
    { label: 'Distance OK', pass: gateA }
  ]);

  if (allPassed) {
    if (!isHolding) {
      holdStartTime    = now;
      isHolding        = true;
      risingTonePlayed = false;
    }
    if (!risingTonePlayed) {
      playRisingTone(CONFIRM_DURATION);
      risingTonePlayed = true;
    }

    const holdElapsed = now - holdStartTime;
    const fraction    = Math.min(1, holdElapsed / CONFIRM_DURATION);
    updateCalibrationProgress(fraction);

    if (holdElapsed >= CONFIRM_DURATION) {
      calibrationSuccess(landmarks);
    }
  } else {
    if (isHolding) debugLog('CALIB', 'Hold broken');
    holdStartTime    = 0;
    isHolding        = false;
    risingTonePlayed = false;
    updateCalibrationProgress(0);
  }
}

function calibrationSuccess(landmarks) {
  stopCalibration();

  const ls = landmarks[11], rs = landmarks[12];
  const lh = landmarks[23], rh = landmarks[24];

  calibrationData = {
    shoulderWidth: Math.abs(ls.x - rs.x),
    shoulderMidY:  (ls.y + rs.y) / 2,
    hipY:          (lh.y + rh.y) / 2,
    timestamp:     Date.now()
  };

  debugLog('CALIB', 'Calibration PASSED', calibrationData);
  playCalibrationBeep();

  document.getElementById('calibration-overlay').classList.add('hidden');
  onCalibrationComplete();
}
