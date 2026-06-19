// app.js — Entry point + phase machine for BB6 Peacock Stance
// idle → landing → form → instructions → setup-guide → activity → report

import { initMediaPipe, initPointerMode, stopCamera } from './mediapipe.js';
import { startCalibration, stopCalibration } from './calibration.js';
import { startActivity, stopActivity, forceComplete } from './activity.js';
import { renderReport } from './report.js';
import { speak, cancelAllSpeech } from './audio.js';
import { debugLog } from './debug.js';

debugLog('INIT', 'Peacock Stance BB6 loaded');

export const state = {
  user:          { age: 0, gender: '' },
  currentScreen: 'landing',
  results:       null
};

const SCREENS = ['landing', 'form', 'instructions', 'setup-guide', 'activity', 'report'];

export function showScreen(name) {
  SCREENS.forEach(s => {
    document.getElementById('screen-' + s)?.classList.remove('active');
  });
  requestAnimationFrame(() => {
    document.getElementById('screen-' + name)?.classList.add('active');
  });
  state.currentScreen = name;
  debugLog('INIT', 'Screen: ' + name);
}

// ── Form ──────────────────────────────────────────────────────
function setupForm() {
  const form      = document.getElementById('user-form');
  const ageInput  = document.getElementById('input-age');
  const genInput  = document.getElementById('input-gender');
  const btnCont   = document.getElementById('btn-continue');

  function validate() {
    const ok = ageInput.value >= 15 && ageInput.value <= 99 && genInput.value !== '';
    btnCont.disabled = !ok;
  }
  ageInput.addEventListener('input', validate);
  genInput.addEventListener('change', validate);

  form.addEventListener('submit', e => {
    e.preventDefault();
    state.user.age    = parseInt(ageInput.value);
    state.user.gender = genInput.value;
    showScreen('instructions');
  });
}

// ── Setup → Camera → Calibration ─────────────────────────────
async function onSetupReady() {
  const btn  = document.getElementById('btn-setup-ready');
  const cdEl = document.getElementById('setup-countdown');
  const numEl = document.getElementById('setup-countdown-number');
  btn.classList.add('hidden');
  cdEl.classList.remove('hidden');
  numEl.textContent = '...';
  document.querySelector('.setup-countdown-text').textContent = 'Starting camera…';

  let cameraOk = false;
  try {
    await initMediaPipe();
    cameraOk = true;
    debugLog('CAMERA', 'Camera ready');
  } catch (err) {
    debugLog('ERROR', 'Camera unavailable:', err.message);
  }

  if (!cameraOk) {
    // Show pointer-mode option
    document.querySelector('.setup-countdown-text').textContent = 'Camera unavailable';
    const wrap = document.getElementById('pointer-mode-btn-wrap');
    if (wrap) wrap.classList.remove('hidden');
    cdEl.classList.add('hidden');
    btn.classList.remove('hidden');
    return;
  }

  showScreen('activity');
  startCalibration(onCalibrationComplete);
}

async function onUsePointerMode() {
  document.getElementById('pointer-mode-btn-wrap')?.classList.add('hidden');
  document.getElementById('btn-setup-ready')?.classList.add('hidden');
  await initPointerMode();
  showScreen('activity');
  startCalibration(onCalibrationComplete);
}

// ── Lifecycle hooks ───────────────────────────────────────────
export function onCalibrationComplete(calData) {
  debugLog('INIT', 'Calibration complete — starting activity');
  startActivity(calData);
}

export function onActivityComplete(results) {
  debugLog('INIT', 'Activity complete — rendering report');
  state.results = results;
  stopCamera();
  cancelAllSpeech();
  showScreen('report');
  renderReport(state);
}

export function retakeAssessment() {
  // Reliable restart: full reload
  window.location.reload();
}

export function goHome() {
  window.location.href = '../index.html';
}

// ── Init ──────────────────────────────────────────────────────
function init() {
  setupForm();

  document.getElementById('btn-start')?.addEventListener('click', () => showScreen('form'));
  document.getElementById('btn-start-activity')?.addEventListener('click', () => showScreen('setup-guide'));
  document.getElementById('btn-setup-ready')?.addEventListener('click', onSetupReady);
  document.getElementById('btn-use-pointer')?.addEventListener('click', onUsePointerMode);

  document.getElementById('btn-retry-calibration')?.addEventListener('click', () => {
    document.getElementById('calibration-timeout')?.classList.add('hidden');
    startCalibration(onCalibrationComplete);
  });

  document.getElementById('btn-complete')?.addEventListener('click', () => forceComplete());
}

document.addEventListener('DOMContentLoaded', init);
