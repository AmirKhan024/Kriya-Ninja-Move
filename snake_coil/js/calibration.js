// calibration.js — KS6 Snake Coil calibration gate + baseline lock
//
// Gate criteria (all must hold ~20 frames ≈ 300 ms):
//   1. chkBody:   both shoulders, hips, wrists, knees visibility > 0.5
//   2. chkStance: abs(lAnk.x - rAnk.x) > shoulderW*1.4 AND hipMid.y > kneeMid.y - 0.18
//   3. chkSquare: foreshortenRatio > 0.85 AND abs(hipRot) < HIP_ROT_TOL
//
// On confirm: locks baselines including zNoise → exports calibrationData → onCalibrationComplete()

import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import {
  drawSkeleton, drawStandingGhost,
  updateCalibrationChecklist, updateCalibrationProgress,
  drawCalibrationInstruction
} from './ui.js';
import { playCalibrationBeep, playRisingTone, speak } from './audio.js';
import { onCalibrationComplete } from './app.js';
import { debugLog, debugError } from './debug.js';

const CONFIRM_MS  = 300;
const TIMEOUT_MS  = 30000;
const MIN_VIS     = 0.5;
const HIP_ROT_TOL = 0.07;
const EMA_ALPHA   = 0.1;

let calibrating      = false;
let calibStartTime   = 0;
let holdStartTime    = 0;
let isHolding        = false;
let risingTonePlayed = false;
let zNoiseAccum      = [];
let lastLogTime      = 0;

let _ewmaShoulderW = 0;
let _ewmaHipW      = 0;
let _ewmaLowHipY   = 0;
let _ewmaShoulderY = 0;

export let calibrationData = {
  baseShoulderW: 0.10,
  baseHipW:      0.08,
  lowHipY:       0.65,
  shoulderY:     0.35,
  zNoise:        0.02,
  timestamp:     0
};

export function startCalibration() {
  debugLog('CALIB', 'Starting KS6 calibration');

  calibrating      = false;
  calibStartTime   = performance.now();
  holdStartTime    = 0;
  isHolding        = false;
  risingTonePlayed = false;
  zNoiseAccum      = [];
  lastLogTime      = 0;
  _ewmaShoulderW   = 0;
  _ewmaHipW        = 0;
  _ewmaLowHipY     = 0;
  _ewmaShoulderY   = 0;

  _showOverlay();
  _setText('Take a wide low stance — face the camera squarely');

  updateCalibrationChecklist([
    { label: 'Full body visible', pass: false },
    { label: 'Wide low stance',   pass: false },
    { label: 'Square to camera',  pass: false }
  ]);
  updateCalibrationProgress(0);

  calibrating = true;
  speak('Take a wide low stance with hips lowered, and face the camera straight on.');
  startDetectionLoop(_onFrame);
}

export function stopCalibration() {
  calibrating = false;
  stopDetectionLoop();
}

function _onFrame(landmarks, ctx, w, h) {
  if (!calibrating) return;

  const now     = performance.now();
  const elapsed = now - calibStartTime;

  const timerEl = document.getElementById('calibration-timer');
  if (timerEl) timerEl.textContent = (elapsed / 1000).toFixed(0) + 's / 30s';

  if (elapsed > TIMEOUT_MS) {
    debugError('CALIB', 'Calibration TIMEOUT');
    stopCalibration();
    document.getElementById('calibration-timeout').classList.remove('hidden');
    speak('Calibration timed out. Please try again.', 'high');
    return;
  }

  drawStandingGhost(ctx, w, h);

  if (!landmarks) {
    drawCalibrationInstruction(ctx, w, h, 'Step closer — camera cannot see you');
    _setText('Step closer to the camera');
    updateCalibrationChecklist([
      { label: 'Full body visible', pass: false },
      { label: 'Wide low stance',   pass: false },
      { label: 'Square to camera',  pass: false }
    ]);
    updateCalibrationProgress(0);
    holdStartTime    = 0;
    isHolding        = false;
    risingTonePlayed = false;
    zNoiseAccum      = [];
    return;
  }

  drawSkeleton(landmarks, ctx, w, h);

  const ls = landmarks[11], rs = landmarks[12];
  const lh = landmarks[23], rh = landmarks[24];
  const lw = landmarks[15], rw = landmarks[16];
  const lk = landmarks[25], rk = landmarks[26];
  const la = landmarks[27], ra = landmarks[28];

  // chkBody: all required landmarks with visibility > 0.5
  const vis = lm => lm && (lm.visibility == null || lm.visibility >= MIN_VIS);
  const chkBody = vis(ls) && vis(rs) && vis(lh) && vis(rh) &&
                  vis(lw) && vis(rw) && vis(lk) && vis(rk);

  // Derived measurements
  const shoulderW = (ls && rs) ? Math.abs(rs.x - ls.x) : 0;
  const hipW      = (lh && rh) ? Math.abs(rh.x - lh.x) : 0.01;
  const hipMid    = (lh && rh) ? { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 } : null;
  const kneeMid   = (lk && rk) ? { x: (lk.x + rk.x) / 2, y: (lk.y + rk.y) / 2 } : null;

  // chkStance: wide feet + lowered hips
  const ankleW    = (la && ra) ? Math.abs(la.x - ra.x) : 0;
  const stanceWide = shoulderW > 0 && ankleW > shoulderW * 1.4;
  const hipLow     = hipMid && kneeMid && hipMid.y > kneeMid.y - 0.18;
  const chkStance  = stanceWide && hipLow;

  // chkSquare: facing front (foreshortening) + hips not rotated
  const foreshortenRatio = shoulderW / Math.max(hipW, 1e-3);
  const hipRot           = (lh && rh) ? (rh.z - lh.z) : 0;
  const chkSquare        = foreshortenRatio > 0.85 && Math.abs(hipRot) < HIP_ROT_TOL;

  const allPassed = chkBody && chkStance && chkSquare;

  if (now - lastLogTime > 1200) {
    debugLog('CALIB', 'gates', { chkBody, chkStance, chkSquare, foreshortenRatio: foreshortenRatio.toFixed(3), hipRot: hipRot.toFixed(3) });
    lastLogTime = now;
  }

  let msg;
  if (!chkBody)    msg = 'Make sure shoulders, hips, wrists, and knees are all visible';
  else if (!chkStance) msg = 'Widen your stance and lower your hips into a squat';
  else if (!chkSquare) msg = 'Face the camera directly — do not twist yet';
  else              msg = 'Hold still…';

  drawCalibrationInstruction(ctx, w, h, msg);
  _setText(msg);

  updateCalibrationChecklist([
    { label: 'Full body visible', pass: !!chkBody },
    { label: 'Wide low stance',   pass: !!chkStance },
    { label: 'Square to camera',  pass: !!chkSquare }
  ]);

  // EMA baseline accumulation (always runs when landmarks present)
  if (ls && rs) {
    const sw = Math.abs(rs.x - ls.x);
    _ewmaShoulderW = _ewmaShoulderW === 0 ? sw : EMA_ALPHA * sw + (1 - EMA_ALPHA) * _ewmaShoulderW;
    const sy = (ls.y + rs.y) / 2;
    _ewmaShoulderY = _ewmaShoulderY === 0 ? sy : EMA_ALPHA * sy + (1 - EMA_ALPHA) * _ewmaShoulderY;
  }
  if (lh && rh) {
    _ewmaHipW    = _ewmaHipW === 0 ? hipW : EMA_ALPHA * hipW + (1 - EMA_ALPHA) * _ewmaHipW;
    if (hipMid) {
      _ewmaLowHipY = _ewmaLowHipY === 0 ? hipMid.y : EMA_ALPHA * hipMid.y + (1 - EMA_ALPHA) * _ewmaLowHipY;
    }
  }

  if (allPassed) {
    // Accumulate zNoise: mean |thoracicRot| while square
    if (ls && rs && lh && rh) {
      const shoulderRot = rs.z - ls.z;
      const hipRotRaw   = rh.z - lh.z;
      const thoracicRot = shoulderRot - hipRotRaw;
      zNoiseAccum.push(Math.abs(thoracicRot));
    }

    if (!isHolding) {
      holdStartTime    = now;
      isHolding        = true;
      risingTonePlayed = false;
    }
    if (!risingTonePlayed) {
      playRisingTone(CONFIRM_MS);
      risingTonePlayed = true;
    }

    const held     = now - holdStartTime;
    const fraction = Math.min(1, held / CONFIRM_MS);
    updateCalibrationProgress(fraction);

    if (held >= CONFIRM_MS) {
      _confirm();
    }
  } else {
    if (isHolding) debugLog('CALIB', 'hold broken');
    holdStartTime    = 0;
    isHolding        = false;
    risingTonePlayed = false;
    zNoiseAccum      = [];
    updateCalibrationProgress(0);
  }
}

function _confirm() {
  const zNoise = zNoiseAccum.length > 0
    ? zNoiseAccum.reduce((a, b) => a + b, 0) / zNoiseAccum.length
    : 0.02;

  calibrationData = {
    baseShoulderW: Math.max(0.05, _ewmaShoulderW || 0.10),
    baseHipW:      Math.max(0.04, _ewmaHipW      || 0.08),
    lowHipY:       _ewmaLowHipY  || 0.65,
    shoulderY:     _ewmaShoulderY || 0.35,
    zNoise:        Math.max(0, zNoise),
    timestamp:     Date.now()
  };

  debugLog('CALIB', 'Confirmed', calibrationData);
  playCalibrationBeep();
  stopCalibration();
  document.getElementById('calibration-overlay').classList.add('hidden');
  onCalibrationComplete();
}

function _showOverlay() {
  document.getElementById('calibration-overlay').classList.remove('hidden');
  document.getElementById('activity-hud').classList.add('hidden');
  document.getElementById('calibration-timeout').classList.add('hidden');
}

function _setText(msg) {
  const el = document.getElementById('calibration-text');
  if (el) { el.style.visibility = 'visible'; el.textContent = msg; }
}
