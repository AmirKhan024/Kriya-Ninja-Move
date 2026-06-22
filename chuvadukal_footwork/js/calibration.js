// calibration.js — NN7 Chuvadukal Footwork calibration gate
//
// Gate criteria (all must hold ~20 consecutive frames ≈ 300 ms):
//   1. chkBody:  both hips, both ankles, both foot-index visibility > 0.5
//   2. chkStand: abs(lAnkle.x - rAnkle.x) < shoulderW * 1.6  (home base, not mid-step)
//   3. chkFloor: floorY < 0.9  (feet not jammed at bottom edge — room to render front targets)
//
// On confirm: EMA-locks baseline → exports calibrationData → calls onCalibrationComplete().

import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import {
  drawSkeleton, drawStandingGhost,
  updateCalibrationChecklist, updateCalibrationProgress,
  drawCalibrationInstruction
} from './ui.js';
import { playCalibrationBeep, playRisingTone, speak } from './audio.js';
import { onCalibrationComplete } from './app.js';
import { debugLog, debugError } from './debug.js';

const CONFIRM_MS  = 300;    // hold duration before calibration confirms
const TIMEOUT_MS  = 30000;  // max calibration time
const EMA_ALPHA   = 0.1;    // baseline smoothing

// Spec constants used for baseline derivation
const STEP_REACH_X_K = 1.8;
const STEP_REACH_Y_K = 0.5;
const PERSP_K        = 0.5;

let calibrating      = false;
let calibStartTime   = 0;
let holdStartTime    = 0;
let isHolding        = false;
let risingTonePlayed = false;
let lastLogTime      = 0;

// EMA accumulators
let _sw  = 0;  // shoulder width
let _hx  = 0;  // home X (foot mid)
let _fy  = 0;  // floor Y
let _ll  = 0;  // leg length

export let calibrationData = {
  baseShoulderW:  0.10,
  baseHomeX:      0.50,
  baseFloorY:     0.85,
  baseLegLength:  0.30,
  baseStepReachX: 0.18,
  baseStepReachY: 0.075,
  timestamp: 0
};

export function startCalibration() {
  debugLog('CALIB', 'Starting NN7 calibration');

  calibrating      = false;
  calibStartTime   = performance.now();
  holdStartTime    = 0;
  isHolding        = false;
  risingTonePlayed = false;
  lastLogTime      = 0;
  _sw = _hx = _fy = _ll = 0;

  _showOverlay();
  _setText('Stand so your full body is visible — feet shoulder-width apart, flat on the floor');

  updateCalibrationChecklist([
    { label: 'Full body visible', pass: false },
    { label: 'Feet in home stance', pass: false },
    { label: 'Floor room OK', pass: false }
  ]);
  updateCalibrationProgress(0);

  calibrating = true;
  speak('Stand so your full body is visible from head to feet with both feet flat on the floor.');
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
      { label: 'Full body visible',   pass: false },
      { label: 'Feet in home stance', pass: false },
      { label: 'Floor room OK',       pass: false }
    ]);
    updateCalibrationProgress(0);
    holdStartTime = 0;
    isHolding     = false;
    return;
  }

  drawSkeleton(landmarks, ctx, w, h);

  const ls = landmarks[11], rs = landmarks[12];
  const lh = landmarks[23], rh = landmarks[24];
  const la = landmarks[27], ra = landmarks[28];
  const lf = landmarks[31], rf = landmarks[32];

  const vis = lm => lm == null ? true : (lm.visibility ?? 1) >= 0.5;

  // Gate 1: body visible
  const chkBody = ls && rs && lh && rh && la && ra && lf && rf
    && vis(lh) && vis(rh) && vis(la) && vis(ra) && vis(lf) && vis(rf);

  // Gate 2: home stance (feet not too wide apart)
  let shoulderW = 0.10;
  if (ls && rs) shoulderW = Math.abs(rs.x - ls.x);
  const chkStand = la && ra && Math.abs(la.x - ra.x) < shoulderW * 1.6;

  // Gate 3: floor room
  const floorY = la && ra ? Math.max(la.y, ra.y) : 1.0;
  const chkFloor = floorY < 0.9;

  const allPassed = !!(chkBody && chkStand && chkFloor);

  if (now - lastLogTime > 1200) {
    debugLog('CALIB', 'gates', { chkBody: !!chkBody, chkStand: !!chkStand, floorY: floorY.toFixed(3), chkFloor, allPassed });
    lastLogTime = now;
  }

  let msg;
  if (!chkBody)   msg = 'Step back so your full body fits in frame';
  else if (!chkStand) msg = 'Stand with both feet shoulder-width apart, flat on floor';
  else if (!chkFloor) msg = 'Step back slightly — need floor space below your feet';
  else                msg = 'Hold still…';

  drawCalibrationInstruction(ctx, w, h, msg);
  _setText(msg);

  updateCalibrationChecklist([
    { label: 'Full body visible',   pass: !!chkBody  },
    { label: 'Feet in home stance', pass: !!chkStand },
    { label: 'Floor room OK',       pass: !!chkFloor },
  ]);

  if (allPassed) {
    // EMA smooth the baseline values
    if (ls && rs) {
      const sw = Math.abs(rs.x - ls.x);
      _sw = _sw === 0 ? sw : EMA_ALPHA * sw + (1 - EMA_ALPHA) * _sw;
    }
    if (la && ra) {
      const hx = (la.x + ra.x) / 2;
      const fy = Math.max(la.y, ra.y);
      _hx = _hx === 0 ? hx : EMA_ALPHA * hx + (1 - EMA_ALPHA) * _hx;
      _fy = _fy === 0 ? fy : EMA_ALPHA * fy + (1 - EMA_ALPHA) * _fy;
    }
    if (lh && rh && la && ra) {
      const hipMidY  = (lh.y + rh.y) / 2;
      const hipMidX  = (lh.x + rh.x) / 2;
      const ankMidY  = (la.y + ra.y) / 2;
      const ankMidX  = (la.x + ra.x) / 2;
      const ll = Math.hypot(hipMidX - ankMidX, hipMidY - ankMidY);
      _ll = _ll === 0 ? ll : EMA_ALPHA * ll + (1 - EMA_ALPHA) * _ll;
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
    updateCalibrationProgress(0);
  }
}

function _confirm() {
  const sw  = Math.max(0.05, _sw  || 0.10);
  const hx  = _hx  || 0.50;
  const fy  = _fy  || 0.85;
  const ll  = Math.max(0.05, _ll  || 0.30);

  calibrationData = {
    baseShoulderW:  sw,
    baseHomeX:      hx,
    baseFloorY:     fy,
    baseLegLength:  ll,
    baseStepReachX: sw * STEP_REACH_X_K,
    baseStepReachY: ll * STEP_REACH_Y_K * PERSP_K,
    timestamp: Date.now()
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
