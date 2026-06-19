// calibration.js — Calibration gate for BB6 Peacock Stance (initial + leg-switch)
// Three criteria must be met simultaneously for ~20 frames (~333ms at 60fps):
//   1. Full body in frame (nose, both shoulders, both ankles, a hip visible)
//   2. One foot lifted: abs(L_ANK.y - R_ANK.y) > 0.05
//   3. Arms spread & level: wrist spread > shoulderW * 2.4, wrists within shoulderW*0.7 of shoulder line

import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import {
  drawSkeleton, updateCalibrationChecklist,
  updateCalibrationProgress, drawCalibrationInstruction
} from './ui.js';
import { playCalibrationBeep, playRisingTone, speak } from './audio.js';
import { debugLog } from './debug.js';

const HOLD_MS      = 400;   // ~20 frames at 50fps
const TIMEOUT_MS   = 40000;
const MIN_CONF     = 0.35;
const EMA_ALPHA    = 0.25;

let calibrating   = false;
let holdStart     = 0;
let isHolding     = false;
let calibStart    = 0;
let lastSpeakTime = 0;
let lastGapMsg    = '';
let risingPlayed  = false;
let onComplete    = null;   // callback (calibrationData)

// EMA-smoothed ankle Y
let smAnkleYL = null, smAnkleYR = null;

export let calibrationData = {
  baseShoulderW:     0.18,
  liftedSide:        'right',
  standingAnkleY:    0.88,
  lShoulderX:        0.57,
  rShoulderX:        0.43,
  shoulderMidY:      0.26,
  timestamp:         0,
};

// ── Public API ────────────────────────────────────────────────
export function startCalibration(completionCallback, isLegSwitch = false) {
  onComplete    = completionCallback;
  calibrating   = true;
  holdStart     = 0;
  isHolding     = false;
  calibStart    = performance.now();
  lastSpeakTime = 0;
  lastGapMsg    = '';
  risingPlayed  = false;
  smAnkleYL     = null;
  smAnkleYR     = null;

  _showOverlay();
  const msg = isLegSwitch
    ? 'Now lift the other leg and spread both arms out to the sides'
    : 'Lift one leg and spread both arms out to the sides at shoulder height';
  _setText(msg);
  speak(msg, 'high');
  startDetectionLoop(_onFrame);
}

export function stopCalibration() {
  calibrating = false;
  stopDetectionLoop();
}

// ── Per-frame ─────────────────────────────────────────────────
function _onFrame(lm, ctx, W, H) {
  if (!calibrating) return;

  const now     = performance.now();
  const elapsed = now - calibStart;

  const timerEl = document.getElementById('calibration-timer');
  if (timerEl) timerEl.textContent = Math.ceil(elapsed / 1000) + 's / 40s';

  if (elapsed > TIMEOUT_MS) {
    stopCalibration();
    document.getElementById('calibration-timeout')?.classList.remove('hidden');
    speak('Calibration timed out. Please try again.', 'high');
    return;
  }

  if (!lm) {
    _emitGuidance('Step closer — camera cannot see you', now);
    updateCalibrationChecklist([
      { label: 'Full body visible', pass: false },
      { label: 'One leg lifted',   pass: false },
      { label: 'Arms spread level',pass: false },
    ]);
    updateCalibrationProgress(0);
    holdStart = 0; isHolding = false;
    return;
  }

  drawSkeleton(lm, ctx, W, H);

  // ── Gate 1: full body ─────────────────────────────────────
  const nose  = lm[0];
  const lSh   = lm[11], rSh = lm[12];
  const lHip  = lm[23], rHip = lm[24];
  const lAnk  = lm[27], rAnk = lm[28];
  const lWr   = lm[15], rWr  = lm[16];

  const vis = (lmk) => (lmk?.visibility ?? 1) >= MIN_CONF;
  const gateBody = vis(nose) && vis(lSh) && vis(rSh) &&
                   (vis(lHip) || vis(rHip)) &&
                   vis(lAnk) && vis(rAnk);

  // ── Gate 2: foot lifted ───────────────────────────────────
  if (vis(lAnk) && vis(rAnk)) {
    smAnkleYL = smAnkleYL === null ? lAnk.y : EMA_ALPHA * lAnk.y + (1 - EMA_ALPHA) * smAnkleYL;
    smAnkleYR = smAnkleYR === null ? rAnk.y : EMA_ALPHA * rAnk.y + (1 - EMA_ALPHA) * smAnkleYR;
  }
  const ankleDiff   = smAnkleYL !== null ? Math.abs(smAnkleYL - smAnkleYR) : 0;
  const gateFoot    = gateBody && ankleDiff > 0.05;

  // ── Gate 3: arms spread & level ───────────────────────────
  let gateArms = false;
  let shoulderW = 0;
  if (gateBody && vis(lWr) && vis(rWr)) {
    shoulderW    = Math.sqrt((lSh.x - rSh.x) ** 2 + (lSh.y - rSh.y) ** 2);
    const spread = Math.abs(lWr.x - rWr.x);
    const shY    = (lSh.y + rSh.y) / 2;
    const lOff   = Math.abs(lWr.y - shY);
    const rOff   = Math.abs(rWr.y - shY);
    gateArms = spread > shoulderW * 2.4 &&
               lOff < shoulderW * 0.7 &&
               rOff < shoulderW * 0.7;
  }

  const allPassed = gateBody && gateFoot && gateArms;

  // Guidance
  let gap = '';
  if (!gateBody)     gap = 'Step back — make sure head, shoulders, and feet are all visible';
  else if (!gateFoot) gap = 'Lift one foot higher — keep balance on the other leg';
  else if (!gateArms) gap = 'Spread both arms out wide to the sides at shoulder height';
  else                gap = 'Hold still…';

  drawCalibrationInstruction(ctx, W, H, gap);
  _setText(gap);
  _emitGuidance(gap, now);

  updateCalibrationChecklist([
    { label: 'Full body visible', pass: gateBody },
    { label: 'One leg lifted',    pass: gateFoot },
    { label: 'Arms spread level', pass: gateArms },
  ]);

  if (allPassed) {
    if (!isHolding) {
      holdStart    = now;
      isHolding    = true;
      risingPlayed = false;
    }
    if (!risingPlayed) { playRisingTone(HOLD_MS); risingPlayed = true; }
    const frac = Math.min(1, (now - holdStart) / HOLD_MS);
    updateCalibrationProgress(frac);

    if (now - holdStart >= HOLD_MS) {
      _capture(lm, shoulderW);
    }
  } else {
    holdStart = 0; isHolding = false; risingPlayed = false;
    updateCalibrationProgress(0);
  }
}

function _capture(lm, shoulderW) {
  const lSh  = lm[11], rSh = lm[12];
  const lAnk = lm[27], rAnk = lm[28];

  const smL = smAnkleYL ?? lAnk.y;
  const smR = smAnkleYR ?? rAnk.y;
  const liftedSide = smL < smR ? 'left' : 'right'; // smaller Y = higher = lifted

  calibrationData = {
    baseShoulderW:  shoulderW,
    liftedSide,
    standingAnkleY: Math.max(smL, smR),
    lShoulderX:     lSh.x,
    rShoulderX:     rSh.x,
    shoulderMidY:   (lSh.y + rSh.y) / 2,
    timestamp:      Date.now(),
  };

  debugLog('CALIB', 'Captured', calibrationData);
  playCalibrationBeep();
  stopCalibration();
  document.getElementById('calibration-overlay')?.classList.add('hidden');
  if (onComplete) onComplete(calibrationData);
}

// ── Helpers ───────────────────────────────────────────────────
function _emitGuidance(msg, now) {
  if (msg === lastGapMsg) return;
  if (now - lastSpeakTime < 2500) return;
  lastGapMsg    = msg;
  lastSpeakTime = now;
  if (msg !== 'Hold still…') speak(msg);
}

function _setText(msg) {
  const el = document.getElementById('calibration-text');
  if (el) el.textContent = msg;
}

function _showOverlay() {
  document.getElementById('calibration-overlay')?.classList.remove('hidden');
  document.getElementById('calibration-timeout')?.classList.add('hidden');
  document.getElementById('activity-hud')?.classList.add('hidden');
}
