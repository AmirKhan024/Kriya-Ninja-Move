// report.js — Report screen for BB6 Peacock Stance
// Full pipeline breakdown, reduction reasons, live age slider, retake

import { computeCDE, AGE_COHORTS, ageCohortIdx } from './scoring.js';
import { retakeAssessment } from './app.js';

export function renderReport(appState) {
  const raw   = appState.results;
  const age   = appState.user.age;
  const penal = (raw.penalL3Points || 0);

  const cde = computeCDE(raw.greenBusts, raw.redBusts, age, penal);

  const container = document.getElementById('report-content');
  if (!container) return;

  container.innerHTML = _buildHTML(raw, age, cde);
  _wireSlider(container, raw, penal);
  container.querySelector('#btn-retake')?.addEventListener('click', retakeAssessment);
}

// ── HTML builder ──────────────────────────────────────────────
function _buildHTML(raw, age, cde) {
  const { musculage, displayScore, effectivePct, conditionedPct, preCondPct,
          xb, yb, factor, cohort, penalPoints } = cde;

  const ageDiff  = musculage - age;
  const verdict  = ageDiff < -3 ? 'younger' : ageDiff <= 3 ? 'same' : ageDiff <= 12 ? 'older' : 'much-older';
  const verdictLabel = ageDiff < -3 ? `${Math.abs(ageDiff)} yrs younger` :
                       ageDiff <= 3 ? 'Same as your age' :
                       ageDiff <= 12 ? `${ageDiff} yrs older` :
                       `${ageDiff} yrs older — needs attention`;

  // Reduction reasons
  const reductions = [];
  const maxGreen   = 18;
  const missed     = maxGreen - raw.greenBusts;
  if (missed > 0) reductions.push(`${missed} missed green target${missed > 1 ? 's' : ''} (lower green-bust band)`);
  if (raw.redBusts > 0) reductions.push(`${raw.redBusts} foot-drop${raw.redBusts > 1 ? 's' : ''} (Penal Violation Level 2 — reported; priced into red-bust band, not deducted twice)`);
  if (penalPoints > 0) reductions.push(`${raw.penalLevel3Count || 0} standing-posture break${(raw.penalLevel3Count || 0) > 1 ? 's' : ''} — Penal Level 3 (−${penalPoints} pts deducted)`);
  if (conditionedPct > 100) reductions.push(`Conditioned score (${conditionedPct.toFixed(1)}) exceeded 100 — displayed as 100; uncapped value used for musculage`);
  if (reductions.length === 0) reductions.push('No reductions — excellent performance!');

  const reductionHTML = reductions.map(r => `<div class="reduction-item">${_esc(r)}</div>`).join('');

  // BAND_PCT values: [0.61, 0.71, 0.81, 0.91, 1.00] → [61%, 71%, 81%, 91%, 100%]
  const bandLabels = ['61%', '71%', '81%', '91%', '100%'];

  return `
<div class="report-container">
  <div class="report-header">
    <div class="report-title">Peacock Stance</div>
    <div class="report-subtitle">Mayura Vadivu · Kriya Move · BB6</div>
  </div>

  <!-- Musculage hero -->
  <div class="musculage-hero">
    <div class="musculage-label">Muscle Age</div>
    <div class="musculage-value ${verdict}" id="r-musculage">${musculage}</div>
    <div class="musculage-bio">Your age: ${age}</div>
    <span class="musculage-verdict ${verdict}" id="r-verdict">${_esc(verdictLabel)}</span>
  </div>

  <!-- Display score bar -->
  <div class="score-bar-wrap">
    <div class="score-bar-label">
      <span>Display Score</span>
      <span id="r-display-score" style="font-weight:700;color:var(--cyan)">${Math.round(displayScore)}</span>
    </div>
    <div class="score-bar-track">
      <div class="score-bar-fill" id="r-score-bar" style="width:${Math.round(displayScore)}%"></div>
    </div>
  </div>

  <!-- Pipeline breakdown -->
  <div class="pipeline-card">
    <h3>Scoring Pipeline</h3>
    <div class="pipeline-row"><span class="pipeline-key">Green busts (X-axis, 70%)</span>
      <span class="pipeline-val green">${raw.greenBusts} / 18 → Band ${xb} (${bandLabels[xb]}%)</span></div>
    <div class="pipeline-row"><span class="pipeline-key">Red busts (Y-axis, 30%)</span>
      <span class="pipeline-val red">${raw.redBusts} → Band ${yb} (${bandLabels[yb]}%)</span></div>
    <div class="pipeline-row"><span class="pipeline-key">Pre-conditioned score</span>
      <span class="pipeline-val">${preCondPct.toFixed(1)}%</span></div>
    <div class="pipeline-row"><span class="pipeline-key">Age cohort</span>
      <span class="pipeline-val">${AGE_COHORTS[cohort]}</span></div>
    <div class="pipeline-row"><span class="pipeline-key">Age-norm factor</span>
      <span class="pipeline-val accent">× ${factor.toFixed(2)}</span></div>
    <div class="pipeline-row"><span class="pipeline-key">Conditioned score</span>
      <span class="pipeline-val ${conditionedPct > 100 ? 'cyan' : ''}">${conditionedPct.toFixed(1)}%${conditionedPct > 100 ? ' (capped to 100 for display)' : ''}</span></div>
    <div class="pipeline-row"><span class="pipeline-key">Penal deductions</span>
      <span class="pipeline-val red">${penalPoints > 0 ? '−' + penalPoints + ' pts' : 'None'}</span></div>
    <div class="pipeline-row"><span class="pipeline-key">Effective conditioned score</span>
      <span class="pipeline-val">${effectivePct.toFixed(1)}%</span></div>
    <div class="pipeline-row"><span class="pipeline-key">Display score (capped ≤ 100)</span>
      <span class="pipeline-val cyan">${Math.round(displayScore)}</span></div>
  </div>

  <!-- Reduction reasons -->
  <div class="reduction-list">
    <h3>Reasons for score reduction</h3>
    ${reductionHTML}
  </div>

  <!-- Per-leg -->
  <div class="legs-grid">
    <div class="leg-card">
      <div class="leg-card-title">Leg 1</div>
      <div class="leg-stat"><span class="leg-stat-key">Green busts</span><span class="leg-stat-val" style="color:var(--green)">${raw.leg1Green}</span></div>
      <div class="leg-stat"><span class="leg-stat-key">Foot drops</span><span class="leg-stat-val" style="color:var(--red)">${raw.leg1Red}</span></div>
      <div class="leg-stat"><span class="leg-stat-key">Max sway</span><span class="leg-stat-val">${raw.leg1MaxSway}°</span></div>
    </div>
    <div class="leg-card">
      <div class="leg-card-title">Leg 2</div>
      <div class="leg-stat"><span class="leg-stat-key">Green busts</span><span class="leg-stat-val" style="color:var(--green)">${raw.leg2Green}</span></div>
      <div class="leg-stat"><span class="leg-stat-key">Foot drops</span><span class="leg-stat-val" style="color:var(--red)">${raw.leg2Red}</span></div>
      <div class="leg-stat"><span class="leg-stat-key">Max sway</span><span class="leg-stat-val">${raw.leg2MaxSway}°</span></div>
    </div>
  </div>

  <!-- Age slider -->
  <div class="age-slider-card">
    <h3>What-if: adjust age to see effect on muscle age</h3>
    <div class="age-slider-row">
      <input type="range" id="report-age-slider" min="18" max="85" value="${age}" step="1">
      <span class="age-slider-display" id="slider-age-display">${age}</span>
    </div>
    <div class="slider-result" id="slider-result">
      Muscle age: <span id="slider-musculage">${musculage}</span> · Display score: <span id="slider-display">${Math.round(displayScore)}</span>
    </div>
  </div>

  <!-- Disclaimer -->
  <div class="disclaimer">
    This is a wellness assessment only — not a medical diagnosis.<br>
    Avoid this assessment if you have active pain or ankle/knee injury.<br>
    Consult a physician before starting any exercise programme.
  </div>

  <!-- Actions -->
  <div class="report-actions">
    <button id="btn-retake" class="btn btn-primary">Play Again</button>
    <button id="btn-home" class="btn btn-secondary" onclick="window.location.href='../index.html'">Back to Launcher</button>
  </div>
</div>`;
}

function _wireSlider(container, raw, penal) {
  const slider   = container.querySelector('#report-age-slider');
  const ageDisp  = container.querySelector('#slider-age-display');
  const muscDisp = container.querySelector('#slider-musculage');
  const dispDisp = container.querySelector('#slider-display');
  if (!slider) return;

  slider.addEventListener('input', () => {
    const a   = parseInt(slider.value, 10);
    if (ageDisp) ageDisp.textContent = a;
    const c = computeCDE(raw.greenBusts, raw.redBusts, a, penal);
    if (muscDisp) muscDisp.textContent = c.musculage;
    if (dispDisp) dispDisp.textContent = Math.round(c.displayScore);

    // Update hero
    const hero = document.getElementById('r-musculage');
    if (hero) hero.textContent = c.musculage;
    const ageDiff = c.musculage - a;
    const verdict = ageDiff < -3 ? 'younger' : ageDiff <= 3 ? 'same' : ageDiff <= 12 ? 'older' : 'much-older';
    if (hero) { hero.className = 'musculage-value ' + verdict; }
    const verdEl = document.getElementById('r-verdict');
    if (verdEl) {
      verdEl.className = 'musculage-verdict ' + verdict;
      verdEl.textContent = ageDiff < -3 ? `${Math.abs(ageDiff)} yrs younger` :
                           ageDiff <= 3 ? 'Same as your age' :
                           ageDiff <= 12 ? `${ageDiff} yrs older` :
                           `${ageDiff} yrs older — needs attention`;
    }
    const scoreBar  = document.getElementById('r-score-bar');
    const scoreDisp = document.getElementById('r-display-score');
    if (scoreBar)  scoreBar.style.width = Math.round(c.displayScore) + '%';
    if (scoreDisp) scoreDisp.textContent = Math.round(c.displayScore);
  });
}

function _esc(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
