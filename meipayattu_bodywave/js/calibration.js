// calibration.js — KS5 Meipayattu calibration
//
// Gate criteria (all must hold ~20 frames ≈ 600 ms):
//   1. chkBody:    NOSE, both shoulders, both wrists, both hips, both knees visible > 0.5
//   2. chkArmsLow: mean(L_WR.y, R_WR.y) > hipMid.y  (wrists at/below hips)
//   3. chkUpright: noseY > OVERHEAD_RISE_K * shoulderW  (headroom for zone 5)
//
// On confirm: locks baseline (EMA α=0.1) → exports calibrationData → calls onCalibrationComplete().

import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import {
  drawSkeleton, drawStandingGhost,
  updateCalibrationChecklist, updateCalibrationProgress,
  drawCalibrationInstruction
} from './ui.js';
import { playCalibrationBeep, playRisingTone, speak } from './audio.js';
import { onCalibrationComplete } from './app.js';
import { debugLog, debugError } from './debug.js';

const CONFIRM_MS        = 600;    // hold ~20 frames before confirming
const TIMEOUT_MS        = 30000;
const MIN_VIS           = 0.5;
const OVERHEAD_RISE_K   = 0.9;    // zone-5 clearance constant (must match activity.js GAME.OVERHEAD_RISE_K)

let calibrating       = false;
let calibStartTime    = 0;
let holdStartTime     = 0;
let isHolding         = false;
let risingTonePlayed  = false;
let lastLogTime       = 0;

// EMA accumulators (α = 0.1)
let _ewmaShoulderW   = 0;
let _ewmaKneeY       = 0;
let _ewmaHipY        = 0;
let _ewmaShoulderY   = 0;
let _ewmaNoseY       = 0;
let _ewmaWristLowY   = 0;

export let calibrationData = {
  shoulderW:   0.15,
  standKneeY:  0.75,
  standHipY:   0.60,
  standShoulderY: 0.35,
  noseY:       0.18,
  wristLowY:   0.65,
  timestamp:   0
};

export function startCalibration() {
  debugLog('CALIB', 'Starting KS5 calibration');

  calibrating      = false;
  calibStartTime   = performance.now();
  holdStartTime    = 0;
  isHolding        = false;
  risingTonePlayed = false;
  lastLogTime      = 0;
  _ewmaShoulderW   = 0;
  _ewmaKneeY       = 0;
  _ewmaHipY        = 0;
  _ewmaShoulderY   = 0;
  _ewmaNoseY       = 0;
  _ewmaWristLowY   = 0;

  _showOverlay();
  _setText('Stand upright — arms at sides, feet flat on the floor');

  updateCalibrationChecklist([
    { label: 'Full body visible', pass: false },
    { label: 'Arms resting low', pass: false },
    { label: 'Headroom OK',       pass: false }
  ]);
  updateCalibrationProgress(0);

  calibrating = true;
  speak('Stand so your full body is visible from head to feet, arms relaxed at your sides.');
  startDetectionLoop(_onFrame);
}

export function stopCalibration() {
  calibrating = false;
  stopDetectionLoop();
}

function _ema(val, prev, alpha) {
  return prev === 0 ? val : alpha * val + (1 - alpha) * prev;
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
      { label: 'Arms resting low', pass: false },
      { label: 'Headroom OK',       pass: false }
    ]);
    updateCalibrationProgress(0);
    holdStartTime = 0;
    isHolding     = false;
    return;
  }

  drawSkeleton(landmarks, ctx, w, h);

  const lm = landmarks;
  const nose = lm[0];
  const ls = lm[11], rs = lm[12];
  const lw = lm[15], rw = lm[16];
  const lh = lm[23], rh = lm[24];
  const lk = lm[25], rk = lm[26];

  const vis = v => (v == null) ? false : (v.visibility ?? 1) >= MIN_VIS;

  // Gate 1: all key landmarks visible
  const chkBody = vis(nose) && vis(ls) && vis(rs) &&
                  vis(lw) && vis(rw) && vis(lh) && vis(rh) &&
                  vis(lk) && vis(rk);

  // Gate 2: wrists at/below hips (arms resting low)
  let chkArmsLow = false;
  if (chkBody && lw && rw && lh && rh) {
    const wristMeanY = (lw.y + rw.y) / 2;
    const hipMidY    = (lh.y + rh.y) / 2;
    chkArmsLow = wristMeanY > hipMidY;   // larger y = lower on screen
  }

  // Gate 3: nose has headroom above the overhead zone (room to render zone 5)
  let chkUpright = false;
  if (chkBody && nose && ls && rs) {
    const shoulderW = Math.abs(rs.x - ls.x);
    chkUpright = nose.y > OVERHEAD_RISE_K * shoulderW;   // nose high enough vs its own headroom
  }

  const allPassed = chkBody && chkArmsLow && chkUpright;

  if (now - lastLogTime > 1200) {
    debugLog('CALIB', 'gates', { chkBody, chkArmsLow, chkUpright, allPassed });
    lastLogTime = now;
  }

  let msg;
  if (!chkBody)    msg = 'Step back so head, hands, and knees are all visible';
  else if (!chkArmsLow) msg = 'Let your arms hang at your sides';
  else if (!chkUpright) msg = 'Step back a bit further from the camera';
  else                   msg = 'Hold still…';

  drawCalibrationInstruction(ctx, w, h, msg);
  _setText(msg);

  updateCalibrationChecklist([
    { label: 'Full body visible', pass: !!chkBody },
    { label: 'Arms resting low', pass: !!chkArmsLow },
    { label: 'Headroom OK',       pass: !!chkUpright }
  ]);

  if (allPassed) {
    // Accumulate EMA baseline
    if (ls && rs && lh && rh && lk && rk && lw && rw && nose) {
      const sw = Math.abs(rs.x - ls.x);
      _ewmaShoulderW   = _ema(sw, _ewmaShoulderW, 0.1);
      _ewmaShoulderY   = _ema((ls.y + rs.y) / 2, _ewmaShoulderY, 0.1);
      _ewmaHipY        = _ema((lh.y + rh.y) / 2, _ewmaHipY, 0.1);
      _ewmaKneeY       = _ema((lk.y + rk.y) / 2, _ewmaKneeY, 0.1);
      _ewmaNoseY       = _ema(nose.y, _ewmaNoseY, 0.1);
      _ewmaWristLowY   = _ema((lw.y + rw.y) / 2, _ewmaWristLowY, 0.1);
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
  calibrationData = {
    shoulderW:      Math.max(0.05, _ewmaShoulderW  || 0.15),
    standKneeY:     _ewmaKneeY     || 0.75,
    standHipY:      _ewmaHipY      || 0.60,
    standShoulderY: _ewmaShoulderY || 0.35,
    noseY:          _ewmaNoseY     || 0.18,
    wristLowY:      _ewmaWristLowY || 0.65,
    timestamp:      Date.now()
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
