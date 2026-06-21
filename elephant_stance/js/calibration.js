// calibration.js — KS4 Elephant Stance calibration
//
// Gate criteria (all must hold ~20 frames ≈ 300 ms):
//   chkBody:   NOSE + both shoulders + both hips + both knees + both ankles visibility > 0.5
//   chkStand:  hipMid.y < kneeMid.y - 0.10  (hips clearly above knees)
//   chkStance: |lAnkle.x - rAnkle.x| > shoulderW * 1.3  (feet wide)
//
// On confirm: locks baseline via slow EMA (α=0.1) → exports calibrationData → calls onCalibrationComplete().

import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import {
  drawSkeleton, drawStandingGhost,
  updateCalibrationChecklist, updateCalibrationProgress,
  drawCalibrationInstruction
} from './ui.js';
import { playCalibrationBeep, playRisingTone, speak } from './audio.js';
import { onCalibrationComplete } from './app.js';
import { debugLog, debugError } from './debug.js';

const CONFIRM_MS   = 300;    // hold duration before calibration confirms (~20 frames at 60fps)
const TIMEOUT_MS   = 30000;
const MIN_VIS      = 0.5;    // spec requires > 0.5

let calibrating      = false;
let calibStartTime   = 0;
let holdStartTime    = 0;
let isHolding        = false;
let risingTonePlayed = false;
let lastLogTime      = 0;

// Slow EMA accumulators — α = 0.1
let _emaShoulderW  = 0;
let _emaStandHipY  = 0;
let _emaStandKneeY = 0;
let _emaThighLen   = 0;
let _emaLAnkleX    = 0;
let _emaRAnkleX    = 0;
let _emaHeelGapL   = 0;
let _emaHeelGapR   = 0;
let _emaTorso      = 0;

const EMA_ALPHA = 0.1;

function ema(v, prev) {
  return prev === 0 ? v : EMA_ALPHA * v + (1 - EMA_ALPHA) * prev;
}

export let calibrationData = {
  shoulderW:   0.10,
  standHipY:   0.55,
  standKneeY:  0.75,
  thighLen:    0.20,
  lAnkleX:     0.35,
  rAnkleX:     0.65,
  heelGapL:    0,
  heelGapR:    0,
  torso:       0.25,
  timestamp:   0
};

export function startCalibration() {
  debugLog('CALIB', 'Starting KS4 calibration');

  calibrating      = false;
  calibStartTime   = performance.now();
  holdStartTime    = 0;
  isHolding        = false;
  risingTonePlayed = false;
  lastLogTime      = 0;
  _emaShoulderW    = 0;
  _emaStandHipY    = 0;
  _emaStandKneeY   = 0;
  _emaThighLen     = 0;
  _emaLAnkleX      = 0;
  _emaRAnkleX      = 0;
  _emaHeelGapL     = 0;
  _emaHeelGapR     = 0;
  _emaTorso        = 0;

  _showOverlay();
  _setText('Stand wide — feet 1.5× shoulder width, arms relaxed');

  updateCalibrationChecklist([
    { label: 'Full body visible', pass: false },
    { label: 'Standing upright',  pass: false },
    { label: 'Feet wide',         pass: false }
  ]);
  updateCalibrationProgress(0);

  calibrating = true;
  speak('Stand with your feet wide apart — about one and a half times your shoulder width. Keep your body straight and arms relaxed.');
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
      { label: 'Standing upright',  pass: false },
      { label: 'Feet wide',         pass: false }
    ]);
    updateCalibrationProgress(0);
    holdStartTime = 0;
    isHolding     = false;
    return;
  }

  drawSkeleton(landmarks, ctx, w, h);

  const nose = landmarks[0];
  const ls   = landmarks[11], rs = landmarks[12];
  const lh   = landmarks[23], rh = landmarks[24];
  const lk   = landmarks[25], rk = landmarks[26];
  const la   = landmarks[27], ra = landmarks[28];
  const lf   = landmarks[31], rf = landmarks[32];  // foot index
  const lheel = landmarks[29], rheel = landmarks[30];

  const vis = lm => !lm ? false : (lm.visibility ?? 1) >= MIN_VIS;

  // chkBody: all key landmarks visible
  const chkBody = vis(nose) && vis(ls) && vis(rs) && vis(lh) && vis(rh) &&
                  vis(lk) && vis(rk) && vis(la) && vis(ra);

  // chkStand: hips clearly above knees
  let chkStand = false;
  if (ls && rs && lh && rh && lk && rk) {
    const hipMidY  = (lh.y + rh.y) / 2;
    const kneeMidY = (lk.y + rk.y) / 2;
    chkStand = hipMidY < kneeMidY - 0.10;
  }

  // chkStance: feet wide (> 1.3× shoulder width)
  let chkStance = false;
  if (ls && rs && la && ra) {
    const swX  = Math.abs(rs.x - ls.x);
    const ankW = Math.abs(ra.x - la.x);
    chkStance = ankW > swX * 1.3;
  }

  const allPassed = chkBody && chkStand && chkStance;

  if (now - lastLogTime > 1200) {
    debugLog('CALIB', 'gates', { chkBody, chkStand, chkStance, allPassed });
    lastLogTime = now;
  }

  let msg;
  if (!chkBody)   msg = 'Make sure your full body is visible';
  else if (!chkStand)  msg = 'Stand upright — hips above knees';
  else if (!chkStance) msg = 'Widen your stance — feet farther apart';
  else                  msg = 'Hold still…';

  drawCalibrationInstruction(ctx, w, h, msg);
  _setText(msg);

  updateCalibrationChecklist([
    { label: 'Full body visible', pass: chkBody },
    { label: 'Standing upright',  pass: chkStand },
    { label: 'Feet wide',         pass: chkStance }
  ]);

  if (allPassed) {
    // Accumulate slow EMA baseline
    if (ls && rs && lh && rh && lk && rk && la && ra) {
      const sw      = Math.abs(rs.x - ls.x);
      const shMidX  = (ls.x + rs.x) / 2;
      const hiMidX  = (lh.x + rh.x) / 2;
      const hiMidY  = (lh.y + rh.y) / 2;
      const knMidY  = (lk.y + rk.y) / 2;
      const shMidY  = (ls.y + rs.y) / 2;
      const torso   = Math.hypot(shMidX - hiMidX, shMidY - hiMidY);
      const thigh   = Math.hypot(hiMidX - (lk.x + rk.x) / 2, hiMidY - knMidY);
      const heelGapL = lf && lheel ? lf.y - lheel.y : _emaHeelGapL;
      const heelGapR = rf && rheel ? rf.y - rheel.y : _emaHeelGapR;

      _emaShoulderW  = ema(sw, _emaShoulderW);
      _emaStandHipY  = ema(hiMidY, _emaStandHipY);
      _emaStandKneeY = ema(knMidY, _emaStandKneeY);
      _emaThighLen   = ema(Math.max(0.05, thigh), _emaThighLen);
      _emaLAnkleX    = ema(la.x, _emaLAnkleX);
      _emaRAnkleX    = ema(ra.x, _emaRAnkleX);
      _emaHeelGapL   = ema(heelGapL, _emaHeelGapL);
      _emaHeelGapR   = ema(heelGapR, _emaHeelGapR);
      _emaTorso      = ema(Math.max(0.05, torso), _emaTorso);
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
    shoulderW:   Math.max(0.05, _emaShoulderW  || 0.10),
    standHipY:   Math.max(0.1,  _emaStandHipY  || 0.55),
    standKneeY:  Math.max(0.1,  _emaStandKneeY || 0.75),
    thighLen:    Math.max(0.05, _emaThighLen   || 0.20),
    lAnkleX:     _emaLAnkleX   || 0.35,
    rAnkleX:     _emaRAnkleX   || 0.65,
    heelGapL:    _emaHeelGapL  || 0,
    heelGapR:    _emaHeelGapR  || 0,
    torso:       Math.max(0.05, _emaTorso      || 0.25),
    timestamp:   performance.now()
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
