// calibration.js — Snake coil-stance calibration for NN8 Snake Strike
//
// Gate criteria (all must hold ~20 frames ≈ 300 ms):
//   1. chkBody:     shoulders, wrists, hips, knees, ankles visibility > 0.5
//   2. chkCoil:     hipMid.y > kneeMid.y - 0.16  (hips lowered toward knees)
//   3. chkRecoiled: both wrists within armReach*RECOIL_K of their shoulders
//
// On confirm: locks baseline via EMA (α=0.1) → exports calibrationData → calls onCalibrationComplete().

import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import {
  drawSkeleton, drawCoilGhost,
  updateCalibrationChecklist, updateCalibrationProgress,
  drawCalibrationInstruction
} from './ui.js';
import { sfxCalib, sfxRising, speak } from './audio.js';
import { onCalibrationComplete } from './app.js';
import { debugLog, debugError } from './debug.js';

const CONFIRM_MS   = 300;    // hold duration before calibration confirms
const TIMEOUT_MS   = 30000;  // max calibration time
const MIN_VIS      = 0.5;    // minimum landmark visibility
const RECOIL_K     = 0.9;    // wrist within armReach*RECOIL_K of shoulder = recoiled
const ARM_REACH_K  = 1.8;    // shoulderW multiplier for arm reach

let calibrating       = false;
let calibStartTime    = 0;
let holdStartTime     = 0;
let isHolding         = false;
let risingTonePlayed  = false;
let lastLogTime       = 0;

// EMA accumulators
let _ewmaShoulderW   = 0;
let _ewmaCoilHipY    = 0;
let _ewmaShoulderMidY = 0;
let _ewmaFloorY      = 0;
let _ewmaOverheadY   = 0;
let _ewmaCentreX     = 0;
let _ewmaCount       = 0;

export let calibrationData = {
  shoulderW:    0.10,
  coilHipY:     0.60,
  shoulderMidY: 0.35,
  floorY:       0.90,
  overheadY:    0.10,
  centreX:      0.50,
  timestamp:    0,
};

export function startCalibration() {
  debugLog('CALIB', 'Starting NN8 calibration');

  calibrating       = false;
  calibStartTime    = performance.now();
  holdStartTime     = 0;
  isHolding         = false;
  risingTonePlayed  = false;
  lastLogTime       = 0;
  _ewmaShoulderW    = 0;
  _ewmaCoilHipY     = 0;
  _ewmaShoulderMidY = 0;
  _ewmaFloorY       = 0;
  _ewmaOverheadY    = 0;
  _ewmaCentreX      = 0;
  _ewmaCount        = 0;

  _showOverlay();
  _setText('Adopt a low coiled stance — knees bent, hands at sides, ready to strike');

  updateCalibrationChecklist([
    { label: 'Full body visible', pass: false },
    { label: 'Low coil stance',   pass: false },
    { label: 'Hands at base',     pass: false }
  ]);
  updateCalibrationProgress(0);

  calibrating = true;
  speak('Get into your snake coil stance — bend your knees low, keep both hands at your sides ready to strike.', 'high');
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

  drawCoilGhost(ctx, w, h);

  if (!landmarks) {
    drawCalibrationInstruction(ctx, w, h, 'Step closer — camera cannot see you');
    _setText('Step closer to the camera');
    updateCalibrationChecklist([
      { label: 'Full body visible', pass: false },
      { label: 'Low coil stance',   pass: false },
      { label: 'Hands at base',     pass: false }
    ]);
    updateCalibrationProgress(0);
    holdStartTime = 0;
    isHolding     = false;
    return;
  }

  drawSkeleton(landmarks, ctx, w, h);

  const lm = landmarks;
  const ls  = lm[11], rs  = lm[12];   // shoulders
  const lwr = lm[15], rwr = lm[16];   // wrists
  const lh  = lm[23], rh  = lm[24];   // hips
  const lk  = lm[25], rk  = lm[26];   // knees
  const la  = lm[27], ra  = lm[28];   // ankles
  const nose = lm[0];

  // Gate 1: full body visible
  const vis = lmk => !lmk ? false : (lmk.visibility ?? 1) >= MIN_VIS;
  const bodyVis = ls && rs && lwr && rwr && lh && rh && lk && rk && la && ra &&
    vis(ls) && vis(rs) && vis(lwr) && vis(rwr) &&
    vis(lh) && vis(rh) && vis(lk) && vis(rk) && vis(la) && vis(ra);

  // Gate 2: low coil stance — hipMid.y > kneeMid.y - 0.16
  let chkCoil = false;
  if (lh && rh && lk && rk) {
    const hipMidY  = (lh.y + rh.y) / 2;
    const kneeMidY = (lk.y + rk.y) / 2;
    chkCoil = hipMidY > kneeMidY - 0.16;
  }

  // Gate 3: hands recoiled — both wrists within armReach*RECOIL_K of their shoulder
  let chkRecoiled = false;
  if (ls && rs && lwr && rwr) {
    const shoulderW = Math.hypot(rs.x - ls.x, rs.y - ls.y);
    const armReach  = shoulderW * ARM_REACH_K;
    const distL = Math.hypot(lwr.x - ls.x, lwr.y - ls.y);
    const distR = Math.hypot(rwr.x - rs.x, rwr.y - rs.y);
    chkRecoiled = distL < armReach * RECOIL_K && distR < armReach * RECOIL_K;
  }

  const allPassed = !!bodyVis && chkCoil && chkRecoiled;

  if (now - lastLogTime > 1200) {
    debugLog('CALIB', 'gates', { bodyVis: !!bodyVis, chkCoil, chkRecoiled, allPassed });
    lastLogTime = now;
  }

  let msg;
  if (!bodyVis)       msg = 'Step back so your full body fits in frame';
  else if (!chkCoil)  msg = 'Bend your knees lower — coil into the snake stance';
  else if (!chkRecoiled) msg = 'Bring both hands in to your sides — ready to strike';
  else                msg = 'Hold still…';

  drawCalibrationInstruction(ctx, w, h, msg);
  _setText(msg);

  updateCalibrationChecklist([
    { label: 'Full body visible', pass: !!bodyVis },
    { label: 'Low coil stance',   pass: chkCoil },
    { label: 'Hands at base',     pass: chkRecoiled }
  ]);

  // Update EMA baselines while holding
  if (allPassed && ls && rs && lh && rh && la && ra && nose) {
    const alpha = 0.1;
    const sw    = Math.hypot(rs.x - ls.x, rs.y - ls.y);
    const smidX = (ls.x + rs.x) / 2;
    const smidY = (ls.y + rs.y) / 2;
    const hmidY = (lh.y + rh.y) / 2;
    const floorY = Math.max(la.y, ra.y);
    const overheadY = nose.y - sw * 0.9; // OVERHEAD_RISE_K = 0.9

    if (_ewmaCount === 0) {
      _ewmaShoulderW    = sw;
      _ewmaCentreX      = smidX;
      _ewmaShoulderMidY = smidY;
      _ewmaCoilHipY     = hmidY;
      _ewmaFloorY       = floorY;
      _ewmaOverheadY    = overheadY;
    } else {
      _ewmaShoulderW    = alpha * sw       + (1 - alpha) * _ewmaShoulderW;
      _ewmaCentreX      = alpha * smidX    + (1 - alpha) * _ewmaCentreX;
      _ewmaShoulderMidY = alpha * smidY    + (1 - alpha) * _ewmaShoulderMidY;
      _ewmaCoilHipY     = alpha * hmidY    + (1 - alpha) * _ewmaCoilHipY;
      _ewmaFloorY       = alpha * floorY   + (1 - alpha) * _ewmaFloorY;
      _ewmaOverheadY    = alpha * overheadY + (1 - alpha) * _ewmaOverheadY;
    }
    _ewmaCount++;

    if (!isHolding) {
      holdStartTime    = now;
      isHolding        = true;
      risingTonePlayed = false;
    }
    if (!risingTonePlayed) {
      sfxRising(CONFIRM_MS);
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
  calibrationData = {
    shoulderW:    Math.max(0.05, _ewmaShoulderW),
    coilHipY:     _ewmaCoilHipY,
    shoulderMidY: _ewmaShoulderMidY,
    floorY:       _ewmaFloorY,
    overheadY:    _ewmaOverheadY,
    centreX:      _ewmaCentreX,
    timestamp:    Date.now(),
  };

  debugLog('CALIB', 'Confirmed', calibrationData);
  sfxCalib();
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
