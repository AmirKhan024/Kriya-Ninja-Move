// report.js — BB7 Cat Stance results screen
// Renders musculage hero, CDE pipeline, per-set stats, comp breakdown, age slider.

import { computeCDE, AGE_COHORTS, ageCohortIdx } from './scoring.js';
import { debugLog } from './debug.js';

let _rawData  = null;
let _profile  = null;

// ============================================================
// Public API — called by app.js once activity ends
// ============================================================
export function renderReport(rawData, profile) {
  _rawData = rawData;
  _profile = profile;

  debugLog('REPORT', 'rendering', {
    totalClean: rawData.totalCleanTaps,
    totalComp:  rawData.totalCompHits,
    age:        profile.age,
  });

  _showScreen('screen-report');
  _populateHeader(profile);
  _populateSetCards(rawData);
  _populateCompBreakdown(rawData);
  _populateLegAsymmetry(rawData);
  _renderPipeline(rawData, profile.age);
  _setupAgeSlider(rawData, profile.age);
  _setupRetakeButton();
}

// ============================================================
// Header / hero
// ============================================================
function _populateHeader(profile) {
  _setText('report-name', profile.name || 'Athlete');
  _setText('report-test', 'Cat Stance  ·  BB7');
  _setText('report-date', new Date().toLocaleDateString());
  _setText('report-gender', profile.gender || '—');
}

// ============================================================
// Per-set cards
// ============================================================
function _populateSetCards(rawData) {
  const sets = rawData.sets;
  const labels = ['Set 1 — Right foot back', 'Set 2 — Left foot back'];

  for (let i = 0; i < 2; i++) {
    const s    = sets[i] || { cleanTaps: 0, compHits: 0, misses: 0 };
    const card = document.getElementById(`report-set-${i + 1}`);
    if (!card) continue;

    _setText(`report-set${i + 1}-label`, labels[i]);
    _setText(`report-set${i + 1}-clean`, s.cleanTaps + ' clean taps');
    _setText(`report-set${i + 1}-comp`,  s.compHits  + ' comp hits');
    _setText(`report-set${i + 1}-miss`,  s.misses    + ' misses');
    _setText(`report-set${i + 1}-score`, s.score     + ' pts');
  }
}

// ============================================================
// Compensation breakdown
// ============================================================
function _populateCompBreakdown(rawData) {
  const sets = rawData.sets;
  const wt = (sets[0]?.compEvents?.wt || 0) + (sets[1]?.compEvents?.wt || 0);
  const bh = (sets[0]?.compEvents?.bh || 0) + (sets[1]?.compEvents?.bh || 0);
  const fp = (sets[0]?.compEvents?.fp || 0) + (sets[1]?.compEvents?.fp || 0);

  _setText('report-comp-wt', wt);
  _setText('report-comp-bh', bh);
  _setText('report-comp-fp', fp);

  const total = wt + bh + fp;
  _setText('report-comp-total', total + ' total compensation event' + (total !== 1 ? 's' : ''));

  // Mini bar widths
  const max = Math.max(wt, bh, fp, 1);
  _setWidth('report-comp-wt-bar', wt / max);
  _setWidth('report-comp-bh-bar', bh / max);
  _setWidth('report-comp-fp-bar', fp / max);
}

// ============================================================
// Leg asymmetry
// ============================================================
function _populateLegAsymmetry(rawData) {
  const pct = Math.round(rawData.legAsymmetry * 100);
  _setText('report-asymmetry', pct + '%');

  const label = pct <= 10 ? 'Excellent'
    : pct <= 20 ? 'Moderate asymmetry'
    : 'Significant asymmetry — left/right balance training recommended';
  _setText('report-asymmetry-label', label);
}

// ============================================================
// CDE pipeline + musculage hero
// ============================================================
function _renderPipeline(rawData, age) {
  const result = computeCDE(rawData.totalCleanTaps, rawData.totalCompHits, age, 0);

  debugLog('REPORT', 'CDE', result);

  // Hero
  _setText('report-musculage', result.musculage);
  _setText('report-display-score', Math.round(result.displayScore));
  _setText('report-age', age);

  // Musculage interpretation
  const diff = age - result.musculage;
  let musMsg;
  if (diff > 0)       musMsg = 'Your balance moves ' + diff + ' year' + (diff !== 1 ? 's' : '') + ' younger.';
  else if (diff === 0) musMsg = 'Your balance matches your age exactly.';
  else                 musMsg = 'Balance age is ' + Math.abs(diff) + ' year' + (Math.abs(diff) !== 1 ? 's' : '') + ' older than biological.';
  _setText('report-musculage-msg', musMsg);

  // Pipeline detail
  _setText('report-pipeline-green', rawData.totalCleanTaps + ' / 12 clean taps → band ' + result.xb);
  _setText('report-pipeline-red',   rawData.totalCompHits  + ' comp hits → band ' + result.yb);
  _setText('report-pipeline-pre',   Math.round(result.preCondPct) + '%');
  _setText('report-pipeline-cohort', AGE_COHORTS[result.cohort] + ' ×' + result.factor.toFixed(2));
  _setText('report-pipeline-cond',  Math.round(result.conditionedPct) + '%');
  _setText('report-pipeline-disp',  Math.round(result.displayScore));

  // Gantt bar — green = clean taps / 12, red = comp proportion
  const cleanFrac = rawData.totalCleanTaps / 12;
  const compFrac  = rawData.totalCompHits  / Math.max(rawData.totalCleanTaps + rawData.totalCompHits, 1);
  _setWidth('gantt-bar-green', cleanFrac);
  _setWidth('gantt-bar-red', compFrac);

  // Age slider display
  const slider = document.getElementById('report-age-slider');
  if (slider) slider.value = age;
}

// ============================================================
// Age slider — live recalculation
// ============================================================
function _setupAgeSlider(rawData, defaultAge) {
  const slider = document.getElementById('report-age-slider');
  const label  = document.getElementById('report-age-slider-label');
  if (!slider) return;

  slider.min   = 18;
  slider.max   = 85;
  slider.value = defaultAge;
  if (label) label.textContent = defaultAge;

  slider.addEventListener('input', () => {
    const age = parseInt(slider.value, 10);
    if (label) label.textContent = age;
    _renderPipeline(rawData, age);
  });
}

// ============================================================
// Retake button
// ============================================================
function _setupRetakeButton() {
  const btn = document.getElementById('btn-retake');
  if (!btn) return;
  // Clone node to detach old event listeners
  const fresh = btn.cloneNode(true);
  btn.parentNode.replaceChild(fresh, btn);
  fresh.addEventListener('click', () => {
    window.location.reload();
  });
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

function _setWidth(id, frac) {
  const el = document.getElementById(id);
  if (el) el.style.width = Math.round(Math.max(0, Math.min(1, frac)) * 100) + '%';
}
