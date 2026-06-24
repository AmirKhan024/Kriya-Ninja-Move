// calibration.js — Horse-stance calibration gate for FA8
//
// Gate criteria (all must hold ~20 consecutive frames ≈ 300 ms):
//   1. chkBody:    both shoulders, hips, wrists, knees, ankles visibility > 0.5
//   2. chkStance:  |lAnk.x - rAnk.x| > shoulderW*1.4 AND hipMid.y > kneeMid.y - 0.18 (wide+low)
//   3. chkUpright: |leanDeg| < 8 AND liveTorso near full length
//
// On confirm: locks baseline (EMA α=0.1): shoulderW, torso, lowHipY → exports calibrationData

import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import {
  drawSkeleton, drawHorseStanceGhost,
  updateCalibrationChecklist, updateCalibrationProgress,
  drawCalibrationInstruction
} from './ui.js';
import { playCalibrationBeep, playRisingTone, speak } from './audio.js';
import { onCalibrationComplete } from './app.js';
import { debugLog, debugError } from './debug.js';

const CONFIRM_MS   = 300;
const TIMEOUT_MS   = 30000;
const MIN_VIS      = 0.5;

const SIGN = 1;  // flip to -1 if lean sign inverted on device

let calibrating    = false;
let calibStartTime = 0;
let holdStartTime  = 0;
let isHolding      = false;
let risingTonePlayed = false;
let lastLogTime    = 0;

let _ewmaShoulderW = 0;
let _ewmaTorso     = 0;
let _ewmaLowHipY   = 0;

export let calibrationData = {
  baseShoulderW: 0.10,
  baseTorso:     0.20,
  baseLowHipY:   0.70,
  timestamp:     0
};

export function startCalibration() {
  debugLog('CALIB', 'Starting FA8 horse-stance calibration');

  calibrating      = false;
  calibStartTime   = performance.now();
  holdStartTime    = 0;
  isHolding        = false;
  risingTonePlayed = false;
  lastLogTime      = 0;
  _ewmaShoulderW   = 0;
  _ewmaTorso       = 0;
  _ewmaLowHipY     = 0;

  _showOverlay();
  _setText('Take a wide horse stance — feet apart, knees bent, stand tall');

  updateCalibrationChecklist([
    { label: 'Full body visible', pass: false },
    { label: 'Wide horse stance', pass: false },
    { label: 'Standing upright',  pass: false }
  ]);
  updateCalibrationProgress(0);

  calibrating = true;
  speak('Stand in a wide horse stance — feet wide apart, knees slightly bent, trunk upright.');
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

  drawHorseStanceGhost(ctx, w, h);

  if (!landmarks) {
    drawCalibrationInstruction(ctx, w, h, 'Step back — camera cannot see you');
    _setText('Step back so your full body is visible');
    updateCalibrationChecklist([
      { label: 'Full body visible', pass: false },
      { label: 'Wide horse stance', pass: false },
      { label: 'Standing upright',  pass: false }
    ]);
    updateCalibrationProgress(0);
    holdStartTime = 0;
    isHolding     = false;
    return;
  }

  drawSkeleton(landmarks, ctx, w, h);

  const lm = landmarks;
  const ls = lm[11], rs = lm[12];
  const lh = lm[23], rh = lm[24];
  const lw = lm[15], rw = lm[16];
  const lk = lm[25], rk = lm[26];
  const la = lm[27], ra = lm[28];

  const vis = v => v == null ? true : (v.visibility ?? 1) >= MIN_VIS;
  const chkBody = vis(ls) && vis(rs) && vis(lh) && vis(rh) &&
                  vis(lw) && vis(rw) && vis(lk) && vis(rk) && vis(la) && vis(ra) &&
                  ls && rs && lh && rh && lw && rw && lk && rk && la && ra;

  let chkStance = false;
  let chkUpright = false;
  let leanDeg = 0;
  let liveTorso = 0;
  let shoulderW = 0;

  if (chkBody) {
    const shoulderMid = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
    const hipMid      = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 };
    const kneeMid     = { x: (lk.x + rk.x) / 2, y: (lk.y + rk.y) / 2 };

    shoulderW = Math.abs(rs.x - ls.x);
    liveTorso = Math.hypot(shoulderMid.x - hipMid.x, shoulderMid.y - hipMid.y);

    // chkStance: feet wide + hips low
    const feetWide = Math.abs(la.x - ra.x) > shoulderW * 1.4;
    const hipsLow  = hipMid.y > kneeMid.y - 0.18;
    chkStance = feetWide && hipsLow;

    // chkUpright: small lean angle + torso not foreshortened
    const leanAngle = Math.atan2(shoulderMid.x - hipMid.x, hipMid.y - shoulderMid.y) * SIGN;
    leanDeg = leanAngle * 180 / Math.PI;
    const torsoOk = liveTorso > 0.06; // not folded forward
    chkUpright = Math.abs(leanDeg) < 8 && torsoOk;

    // EMA baselines
    const alpha = 0.1;
    _ewmaShoulderW = _ewmaShoulderW === 0 ? shoulderW : alpha * shoulderW + (1 - alpha) * _ewmaShoulderW;
    _ewmaTorso     = _ewmaTorso     === 0 ? liveTorso : alpha * liveTorso + (1 - alpha) * _ewmaTorso;
    _ewmaLowHipY   = _ewmaLowHipY   === 0 ? hipMid.y  : alpha * hipMid.y  + (1 - alpha) * _ewmaLowHipY;
  }

  const allPassed = chkBody && chkStance && chkUpright;

  if (now - lastLogTime > 1200) {
    debugLog('CALIB', 'gates', { chkBody, chkStance, chkUpright, leanDeg: leanDeg.toFixed(1), allPassed });
    lastLogTime = now;
  }

  let msg;
  if (!chkBody)    msg = 'Step back so your full body is in frame';
  else if (!chkStance)  msg = 'Widen your stance — feet apart, knees bent';
  else if (!chkUpright) msg = 'Stand tall — trunk upright, less than 8° lean';
  else                   msg = 'Hold still…';

  drawCalibrationInstruction(ctx, w, h, msg);
  _setText(msg);

  updateCalibrationChecklist([
    { label: 'Full body visible', pass: !!chkBody },
    { label: 'Wide horse stance', pass: !!chkStance },
    { label: 'Standing upright',  pass: !!chkUpright }
  ]);

  if (allPassed) {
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
  calibrationData = {
    baseShoulderW: Math.max(0.05, _ewmaShoulderW || 0.10),
    baseTorso:     Math.max(0.06, _ewmaTorso     || 0.20),
    baseLowHipY:   _ewmaLowHipY || 0.70,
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
