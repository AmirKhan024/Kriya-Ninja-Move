// calibration.js — Single-phase calibration for FA7 High Front Kick
//
// Gate criteria (all must hold ~20 frames ≈ 300 ms):
//   1. Full body visible: nose + shoulders + hips + both ankles (visibility > 0.5 or null)
//   2. Feet level: |L_ANK.y − R_ANK.y| < 0.06
//   3. Far enough: torso > 0.12 (shoulder-mid to hip-mid, normalized)
//
// On confirm: locks baseShoulderW (slow EMA) → exports calibrationData → calls onCalibrationComplete().

import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import {
  drawSkeleton, drawStandingGhost,
  updateCalibrationChecklist, updateCalibrationProgress,
  drawCalibrationInstruction
} from './ui.js';
import { playCalibrationBeep, playRisingTone, speak } from './audio.js';
import { onCalibrationComplete } from './app.js';
import { debugLog, debugError } from './debug.js';

const CONFIRM_MS   = 300;    // hold duration before calibration confirms
const TIMEOUT_MS   = 30000;  // max calibration time
const MIN_VIS      = 0.35;   // minimum landmark visibility (null treated as visible)
const MIN_TORSO    = 0.12;   // shoulder→hip distance in normalized coords
const MAX_FEET_GAP = 0.06;   // max allowed ankle-Y asymmetry while standing

let calibrating       = false;
let calibStartTime    = 0;
let holdStartTime     = 0;
let isHolding         = false;
let risingTonePlayed  = false;
let lastLogTime       = 0;

// Slow EMA for shoulder width — locked at calibration confirm
let _ewmaShoulderW = 0;

export let calibrationData = {
  baseShoulderW: 0.10,  // normalized shoulder width; fallback to typical value
  timestamp: 0
};

export function startCalibration() {
  debugLog('CALIB', 'Starting FA7 calibration');

  calibrating      = false; // reset before restarting
  calibStartTime   = performance.now();
  holdStartTime    = 0;
  isHolding        = false;
  risingTonePlayed = false;
  lastLogTime      = 0;
  _ewmaShoulderW   = 0;

  _showOverlay();
  _setText('Stand so your full body is visible — arms relaxed, feet level');

  updateCalibrationChecklist([
    { label: 'Full body visible', pass: false },
    { label: 'Feet level', pass: false },
    { label: 'Distance OK', pass: false }
  ]);
  updateCalibrationProgress(0);

  calibrating = true;
  speak('Stand so your full body is visible from head to feet, with both feet flat on the floor.');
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
      { label: 'Feet level', pass: false },
      { label: 'Distance OK', pass: false }
    ]);
    updateCalibrationProgress(0);
    holdStartTime = 0;
    isHolding     = false;
    return;
  }

  drawSkeleton(landmarks, ctx, w, h);

  // Gate 1: full body visible (nose, shoulders, hips, ankles)
  const nose = landmarks[0];
  const ls   = landmarks[11], rs = landmarks[12];
  const lh   = landmarks[23], rh = landmarks[24];
  const la   = landmarks[27], ra = landmarks[28];

  const vis = v => v == null ? true : (v.visibility ?? 1) >= MIN_VIS;
  const bodyVis = vis(nose) && vis(ls) && vis(rs) && vis(lh) && vis(rh) && vis(la) && vis(ra)
    && ls && rs && lh && rh && la && ra;

  // Gate 2: feet level
  const feetLevel = la && ra && Math.abs(la.y - ra.y) < MAX_FEET_GAP;

  // Gate 3: far enough (torso span)
  let torso = 0;
  if (ls && rs && lh && rh) {
    const shMidY = (ls.y + rs.y) / 2;
    const hiMidY = (lh.y + rh.y) / 2;
    torso = Math.abs(hiMidY - shMidY);
  }
  const distOk = torso >= (isHolding ? MIN_TORSO * 0.85 : MIN_TORSO);

  const allPassed = bodyVis && feetLevel && distOk;

  if (now - lastLogTime > 1200) {
    debugLog('CALIB', 'gates', { bodyVis, feetLevel, torso: torso.toFixed(3), distOk, allPassed });
    lastLogTime = now;
  }

  let msg;
  if (!bodyVis)    msg = 'Step back so your full body fits in frame';
  else if (!feetLevel) msg = 'Keep both feet flat on the floor';
  else if (!distOk)    msg = 'Step back — you are too close to the camera';
  else                  msg = 'Hold still…';

  drawCalibrationInstruction(ctx, w, h, msg);
  _setText(msg);

  updateCalibrationChecklist([
    { label: 'Full body visible', pass: !!bodyVis },
    { label: 'Feet level',        pass: !!feetLevel },
    { label: 'Distance OK',       pass: !!distOk }
  ]);

  if (allPassed) {
    // Slow EMA for shoulder width
    if (ls && rs) {
      const sw = Math.abs(rs.x - ls.x);
      _ewmaShoulderW = _ewmaShoulderW === 0 ? sw : 0.1 * sw + 0.9 * _ewmaShoulderW;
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
      _confirm(landmarks);
    }
  } else {
    if (isHolding) debugLog('CALIB', 'hold broken');
    holdStartTime    = 0;
    isHolding        = false;
    risingTonePlayed = false;
    updateCalibrationProgress(0);
  }
}

function _confirm(landmarks) {
  const sw = Math.max(0.05, _ewmaShoulderW || 0.10);

  calibrationData = {
    baseShoulderW: sw,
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
