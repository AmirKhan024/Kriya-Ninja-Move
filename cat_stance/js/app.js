// app.js — BB7 Cat Stance phase machine
// Phases: idle → form → instructions → calib0 → play0 → switch → calib1 → play1 → report
// Circular-import note: calibration.js and activity.js each import named hooks from this module.
// ES module live bindings make this safe — both hooks are initialised by the time any callback fires.

import { initMediaPipe, stopCamera } from './mediapipe.js';
import { startCalibration, stopCalibration } from './calibration.js';
import { startSet, stopSet, getRawData }    from './activity.js';
import { renderReport }                      from './report.js';
import { runSelfTest, debugLog, debugError } from './debug.js';
import { sfxSetSwitch, speak, cancelAllSpeech } from './audio.js';

// ============================================================
// Phase state
// ============================================================
const PHASE = {
  IDLE:    'idle',
  FORM:    'form',
  INSTR:   'instructions',
  GUIDE:   'setup_guide',
  CALIB0:  'calib0',
  PLAY0:   'play0',
  SWITCH:  'switch',
  CALIB1:  'calib1',
  PLAY1:   'play1',
  REPORT:  'report',
};

let _phase   = PHASE.IDLE;
let _profile = { name: '', age: 35, gender: '' };
let _switchCountdownId = null;

// ============================================================
// Boot
// ============================================================
window.addEventListener('DOMContentLoaded', async () => {
  debugLog('APP', 'DOMContentLoaded');

  // Self-test on load
  const test = runSelfTest();
  debugLog('APP', 'Self-test:', test.pass ? 'PASS' : 'FAIL');

  _wireButtons();
  _showScreen('screen-landing');
  _phase = PHASE.IDLE;
});

// ============================================================
// Button wiring
// ============================================================
function _wireButtons() {
  // Landing → Form
  document.getElementById('btn-start')?.addEventListener('click', () => {
    _showScreen('screen-form');
    _phase = PHASE.FORM;
  });

  // Form submit → Instructions
  document.getElementById('form-profile')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    _profile = _readProfile();
    debugLog('APP', 'Profile', _profile);

    // Init MediaPipe during instructions screen so model loads in background
    _showScreen('screen-instructions');
    _phase = PHASE.INSTR;
    try {
      await initMediaPipe();
      debugLog('APP', 'MediaPipe ready');
    } catch (err) {
      debugError('APP', 'Camera init failed', err);
      _showCameraError();
      return;
    }
  });

  // Instructions → (setup-guide or straight to activity)
  document.getElementById('btn-begin')?.addEventListener('click', () => {
    const hasGuide = !!document.getElementById('screen-setup-guide');
    if (hasGuide) {
      _showScreen('screen-setup-guide');
      _phase = PHASE.GUIDE;
    } else {
      _startCalib0();
    }
  });

  // Setup-guide → Calibration
  document.getElementById('btn-guide-done')?.addEventListener('click', () => {
    _startCalib0();
  });
}

// ============================================================
// Calibration set 0
// ============================================================
function _startCalib0() {
  debugLog('APP', 'phase → calib0');
  _phase = PHASE.CALIB0;
  _showScreen('screen-activity');
  document.getElementById('calibration-overlay')?.classList.remove('hidden');
  startCalibration(0);
}

// ============================================================
// Hooks called by calibration.js and activity.js
// ============================================================
export function onCalibrationComplete(setIndex, baseline) {
  debugLog('APP', 'onCalibrationComplete set=' + setIndex);
  if (setIndex === 0) {
    _phase = PHASE.PLAY0;
    startSet(0, baseline);
  } else {
    _phase = PHASE.PLAY1;
    startSet(1, baseline);
  }
}

export function onSetComplete(setIndex, rawData) {
  debugLog('APP', 'onSetComplete set=' + setIndex);
  if (setIndex === 0) {
    _phase = PHASE.SWITCH;
    _showSwitchOverlay();
  } else {
    _phase = PHASE.REPORT;
    _finishActivity();
  }
}

// ============================================================
// Switch overlay — 4-second countdown between sets
// ============================================================
function _showSwitchOverlay() {
  sfxSetSwitch();
  cancelAllSpeech();
  speak('Set one complete. Now step your left foot back, right foot forward and light.', 'high');

  const overlay = document.getElementById('switch-overlay');
  const hud     = document.getElementById('activity-hud');
  if (overlay) overlay.classList.remove('hidden');
  if (hud)     hud.classList.add('hidden');

  _setText('switch-instruction', 'Step your LEFT foot back\nRight foot forward and light');

  let secs = 4;
  _setText('switch-countdown', secs);

  _switchCountdownId = setInterval(() => {
    secs--;
    _setText('switch-countdown', Math.max(0, secs));
    if (secs <= 0) {
      clearInterval(_switchCountdownId);
      _switchCountdownId = null;
      if (overlay) overlay.classList.add('hidden');
      _startCalib1();
    }
  }, 1000);
}

// ============================================================
// Calibration set 1
// ============================================================
function _startCalib1() {
  debugLog('APP', 'phase → calib1');
  _phase = PHASE.CALIB1;
  document.getElementById('calibration-overlay')?.classList.remove('hidden');
  startCalibration(1);
}

// ============================================================
// Activity complete → report
// ============================================================
function _finishActivity() {
  stopSet();
  stopCamera();
  const rawData = getRawData();
  debugLog('APP', 'Activity complete', rawData);
  _showScreen('screen-report');
  renderReport(rawData, _profile);
}

// ============================================================
// Helpers
// ============================================================
function _showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
  const el = document.getElementById(id);
  if (el) el.classList.remove('hidden');
}

function _setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = String(text);
}

function _readProfile() {
  const name   = document.getElementById('input-name')?.value?.trim() || 'Athlete';
  const age    = parseInt(document.getElementById('input-age')?.value, 10) || 35;
  const gender = document.getElementById('input-gender')?.value || '';
  return { name, age, gender };
}

function _showCameraError() {
  const el = document.getElementById('camera-error');
  if (el) {
    el.classList.remove('hidden');
    el.textContent = 'Camera access denied or unavailable. Please allow camera access and try again.';
  } else {
    alert('Camera access denied. Please allow camera access and reload.');
  }
}
