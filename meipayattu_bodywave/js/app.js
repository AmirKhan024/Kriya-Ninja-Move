// app.js — Main controller for KS5 Meipayattu Body Wave
// Screen navigation, user state, lifecycle: calibration → activity → report

import { initMediaPipe, stopCamera } from './mediapipe.js';
import { startCalibration } from './calibration.js';
import { startActivity, stopActivity, forceComplete } from './activity.js';
import { renderReport } from './report.js';
import { speak, cancelAllSpeech } from './audio.js';
import { debugLog, runSelfTest } from './debug.js';

debugLog('INIT', 'KS5 Meipayattu app loaded');
runSelfTest();

// ============================================================
// App state
// ============================================================
export const state = {
  user:          { age: 35, gender: '' },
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
    const valid = ageInput.value >= 15 && ageInput.value <= 99 && genderInput.value !== '';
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
  numberEl.textContent = '...';
  document.querySelector('.setup-countdown-text').textContent = 'Starting camera...';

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
  startActivity();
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

  // Reset HUD elements
  const hudScore  = document.getElementById('hud-score');
  const hudWave   = document.getElementById('hud-wave');
  const hudTimer  = document.getElementById('hud-timer');
  const hudBreaks = document.getElementById('hud-breaks');
  const hudZones  = document.getElementById('hud-zones');
  if (hudScore)  hudScore.textContent  = '0';
  if (hudWave)   hudWave.textContent   = 'Wave 1/3';
  if (hudTimer)  hudTimer.textContent  = '1:30';
  if (hudBreaks) hudBreaks.textContent = '0';
  if (hudZones)  hudZones.textContent  = '0';

  // Reset pips
  for (let i = 0; i < 5; i++) {
    const el = document.getElementById('pip-' + i);
    if (el) el.className = 'pip';
  }

  // Hide overlays
  ['activity-hud', 'pose-lost', 'wave-banner'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  });

  document.getElementById('btn-setup-ready').classList.remove('hidden');
  document.getElementById('setup-countdown').classList.add('hidden');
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
