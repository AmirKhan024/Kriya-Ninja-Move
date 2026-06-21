// app.js — Main controller for KS4 Elephant Stance (Gaja Vadivu)
// Screen navigation, user state, lifecycle hooks calibration → activity → report
// No leg switch; cycle-based 3-hold game.

import { initMediaPipe, stopCamera } from './mediapipe.js';
import { startCalibration } from './calibration.js';
import { startActivity, stopActivity, forceComplete } from './activity.js';
import { renderReport } from './report.js';
import { speak, cancelAllSpeech } from './audio.js';
import { debugLog, runSelfTest } from './debug.js';

debugLog('INIT', 'KS4 Elephant Stance app loaded');
runSelfTest();

// ============================================================
// App state
// ============================================================
export const state = {
  user:          { age: 0, gender: '' },
  currentScreen: 'landing',
  results:       null
};

// ============================================================
// Screen navigation
// ============================================================
const screens = ['landing', 'form', 'instructions', 'setup-guide', 'activity', 'report'];

export function showScreen(name) {
  screens.forEach(s => {
    const el = document.getElementById('screen-' + s);
    if (el) el.classList.remove('active');
  });
  const target = document.getElementById('screen-' + name);
  if (target) {
    requestAnimationFrame(() => target.classList.add('active'));
  }
  state.currentScreen = name;
  debugLog('INIT', 'Screen: ' + name);
}

// ============================================================
// Form validation
// ============================================================
function setupForm() {
  const form        = document.getElementById('user-form');
  const ageInput    = document.getElementById('input-age');
  const genderInput = document.getElementById('input-gender');
  const btnContinue = document.getElementById('btn-continue');

  function validate() {
    const age   = parseInt(ageInput.value);
    const valid = age >= 18 && age <= 85 && genderInput.value !== '';
    btnContinue.disabled = !valid;
  }

  ageInput.addEventListener('input', validate);
  genderInput.addEventListener('change', validate);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    state.user.age    = parseInt(ageInput.value);
    state.user.gender = genderInput.value;
    debugLog('INIT', 'User info', state.user);
    showScreen('instructions');
  });
}

// ============================================================
// Setup → Camera → Calibration
// ============================================================
async function onSetupReady() {
  const btn         = document.getElementById('btn-setup-ready');
  const countdownEl = document.getElementById('setup-countdown');
  const numberEl    = document.getElementById('setup-countdown-number');

  btn.classList.add('hidden');
  countdownEl.classList.remove('hidden');
  if (numberEl) numberEl.textContent = '...';
  const countdownText = document.querySelector('.setup-countdown-text');
  if (countdownText) countdownText.textContent = 'Starting camera...';

  try {
    await initMediaPipe();
    debugLog('CAMERA', 'Camera ready');
  } catch (err) {
    debugLog('ERROR', 'Camera init failed', err.message);
    alert('Could not access camera or load pose model. Please grant camera permissions and try again.');
    btn.classList.remove('hidden');
    countdownEl.classList.add('hidden');
    return;
  }

  showScreen('activity');
  startCalibration();
}

// ============================================================
// Lifecycle hooks — called by calibration.js / activity.js
// ============================================================
export function onCalibrationComplete() {
  debugLog('INIT', 'Calibration complete — starting activity');
  startActivity(state.user);
}

export function onActivityComplete(results) {
  debugLog('INIT', 'Activity complete — rendering report');
  state.results = results;
  stopCamera();
  cancelAllSpeech();
  showScreen('report');
  renderReport(state);
}

// ============================================================
// Retake / home
// ============================================================
export function retakeAssessment() {
  state.results = null;

  const hudScore  = document.getElementById('hud-score');
  const hudCycle  = document.getElementById('hud-cycle');
  const hudFaults = document.getElementById('hud-faults');
  const hudGreens = document.getElementById('hud-greens');
  if (hudScore)  hudScore.textContent  = '0';
  if (hudCycle)  hudCycle.textContent  = '1/3';
  if (hudFaults) hudFaults.textContent = '0';
  if (hudGreens) hudGreens.textContent = '0';

  ['activity-hud', 'pose-lost', 'cycle-banner'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  });

  const btnReady     = document.getElementById('btn-setup-ready');
  const countdownEl  = document.getElementById('setup-countdown');
  if (btnReady)    btnReady.classList.remove('hidden');
  if (countdownEl) countdownEl.classList.add('hidden');

  showScreen('instructions');
}

export function goHome() {
  window.location.href = '../index.html';
}

// ============================================================
// Init
// ============================================================
function init() {
  setupForm();

  document.getElementById('btn-start').addEventListener('click', () => showScreen('form'));
  document.getElementById('btn-start-activity').addEventListener('click', () => showScreen('setup-guide'));
  document.getElementById('btn-setup-ready').addEventListener('click', () => onSetupReady());

  document.getElementById('btn-retry-calibration').addEventListener('click', () => {
    document.getElementById('calibration-timeout').classList.add('hidden');
    startCalibration();
  });

  const btnComplete = document.getElementById('btn-complete');
  if (btnComplete) btnComplete.addEventListener('click', () => forceComplete());
}

document.addEventListener('DOMContentLoaded', init);
