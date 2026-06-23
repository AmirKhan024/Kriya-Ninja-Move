// report.js — Report screen for KS5 Meipayattu
// Full pipeline: computeCDE → musculage hero + Gantt + pipeline detail
// Smoothness per-wave + overhead reached + age slider (live recompute)

import { computeCDE, AGE_COHORTS } from './scoring.js';
import { retakeAssessment, goHome } from './app.js';

export function renderReport(appState) {
  const { user, results } = appState;
  const container = document.getElementById('report-content');

  if (!results || results.greenBusts === undefined) {
    _renderNoData(container);
    return;
  }

  _render(container, user, results, user.age);

  const slider    = document.getElementById('age-slider');
  const sliderVal = document.getElementById('age-slider-val');
  if (slider && sliderVal) {
    slider.addEventListener('input', () => {
      const age = parseInt(slider.value);
      sliderVal.textContent = age;
      _updatePipeline(results, age);
    });
  }

  document.getElementById('btn-retake').addEventListener('click', retakeAssessment);
  document.getElementById('btn-home').addEventListener('click', goHome);
  document.getElementById('btn-download').addEventListener('click', () => window.print());
}

function _render(container, user, results, age) {
  const scores = computeCDE(results.greenBusts, results.redBusts, age, 0);
  const now    = new Date();
  const dateStr = now.toLocaleDateString('en-US', { year:'numeric', month:'long', day:'numeric' });
  const timeStr = now.toLocaleTimeString('en-US', { hour:'2-digit', minute:'2-digit' });

  const ageDiff   = scores.musculage - age;
  const heroColor = ageDiff <= 0 ? '#22C55E' : ageDiff <= 8 ? '#00E5CC' : ageDiff <= 15 ? '#FFB547' : '#FF4D6A';

  const minAge     = Math.floor(age * 0.5);
  const maxAge     = Math.ceil(age * 2.5);
  const range      = maxAge - minAge;
  const userAgePos = ((age - minAge) / range) * 100;
  const musAgePos  = ((Math.max(minAge, Math.min(maxAge, scores.musculage)) - minAge) / range) * 100;

  const avgSmPct    = Math.round((results.avgSmoothness || 0) * 100);
  const byw         = results.smoothnessByWave || [];
  const smWave      = i => byw[i] !== undefined ? Math.round(byw[i] * 100) + '%' : '—';
  const overhead    = results.overheadReached ?? 0;

  const interp  = _interpretation(ageDiff);
  const recTitle = _recTitle(scores.displayScore);
  const recText  = _recText(scores.displayScore);

  container.innerHTML = `
    <div class="report-header">
      <h1>Meipayattu — Body Wave Report</h1>
      <div class="report-meta">
        <span>Age ${age}</span> &middot;
        <span>${user.gender}</span> &middot;
        <span>${dateStr} at ${timeStr}</span>
        ${results.elapsed ? ` &middot; <span>${results.elapsed.toFixed(0)}s</span>` : ''}
      </div>
    </div>

    <!-- Age slider (live recompute) -->
    <div class="age-slider-wrap">
      <label for="age-slider">Recalculate for age:</label>
      <input type="range" id="age-slider" min="18" max="85" value="${age}">
      <span class="age-slider-val" id="age-slider-val">${age}</span>
    </div>

    <!-- Musculage hero & Gantt -->
    <div class="gantt-section">
      <div class="gantt-hero-value" id="musc-value" style="color:${heroColor}">${scores.musculage}</div>
      <div class="gantt-hero-label">Body Wave / Mobility Age</div>

      <div class="gantt-bar-wrapper">
        <div class="gantt-bar">
          <div class="gantt-zones">
            <div class="gantt-zone">Excellent</div>
            <div class="gantt-zone">On Track</div>
            <div class="gantt-zone">Needs Work</div>
            <div class="gantt-zone">Attention</div>
          </div>
        </div>
        <div class="gantt-marker" style="left:${userAgePos}%">
          <div class="gantt-marker-line" style="background:#FFFFFF"></div>
          <div class="gantt-marker-label" style="color:#A0AEC0">Your Age: ${age}</div>
        </div>
        <div class="gantt-marker" id="musc-marker" style="left:${musAgePos}%">
          <div class="gantt-marker-line" style="background:${heroColor}; width:5px"></div>
          <div class="gantt-marker-label" style="color:${heroColor}; font-size:13px; font-weight:700">Mobility Age: ${scores.musculage}</div>
        </div>
      </div>
      <div class="gantt-scale">
        <span>${minAge}</span>
        <span>${Math.round(minAge + range * 0.25)}</span>
        <span>${Math.round(minAge + range * 0.5)}</span>
        <span>${Math.round(minAge + range * 0.75)}</span>
        <span>${maxAge}</span>
      </div>
      <div class="gantt-interpretation" id="interpretation">${interp}</div>
    </div>

    <!-- Scoring pipeline -->
    <div class="report-section">
      <h3>Scoring Pipeline</h3>
      <div class="pipeline-detail" id="pipeline-detail">
        ${_pipelineHTML(results, scores, age)}
      </div>
    </div>

    <!-- Key numbers -->
    <div class="report-section">
      <h3>Your Numbers</h3>
      <div class="metrics-grid">
        <div class="metric-card">
          <div class="metric-value" id="disp-score">${Math.round(scores.displayScore)}</div>
          <div class="metric-label">Display Score</div>
          <div class="metric-subtitle">Age-adjusted, capped at 100</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" style="color:#22C55E">${results.greenBusts}<span style="font-size:14px;opacity:0.6">/${15}</span></div>
          <div class="metric-label">Zones In Order (X)</div>
          <div class="metric-subtitle">Sequencing score</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" style="color:#FF4D6A">${results.redBusts}</div>
          <div class="metric-label">Sequence Breaks (Y)</div>
          <div class="metric-subtitle">Out-of-order events</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" id="musc-metric" style="color:${heroColor}">${scores.musculage} yrs</div>
          <div class="metric-label">Mobility Age</div>
          <div class="metric-subtitle">Lower than real age = better</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" style="color:#00E5CC">${avgSmPct}%</div>
          <div class="metric-label">Avg Smoothness</div>
          <div class="metric-subtitle">Flow evenness across waves</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${overhead}<span style="font-size:14px;opacity:0.6">/3</span></div>
          <div class="metric-label">Overhead Reached</div>
          <div class="metric-subtitle">Waves completed to zone 5</div>
        </div>
      </div>
    </div>

    <!-- Per-wave smoothness -->
    <div class="report-section">
      <h3>Wave Smoothness Breakdown</h3>
      <div class="wave-cards">
        <div class="wave-card">
          <div class="wave-card-title">Wave 1</div>
          <div class="wave-card-value">${smWave(0)}</div>
          <div class="wave-card-sub">flow evenness</div>
        </div>
        <div class="wave-card">
          <div class="wave-card-title">Wave 2</div>
          <div class="wave-card-value">${smWave(1)}</div>
          <div class="wave-card-sub">flow evenness</div>
        </div>
        <div class="wave-card">
          <div class="wave-card-title">Wave 3</div>
          <div class="wave-card-value">${smWave(2)}</div>
          <div class="wave-card-sub">flow evenness</div>
        </div>
      </div>
      <div style="background:rgba(255,255,255,0.04);border:1px solid #1E2A45;border-radius:10px;padding:12px 14px;font-size:13px;color:#A0AEC0;margin-top:8px;">
        <strong style="color:#fff">Misses:</strong> ${results.misses} zone(s) not reached before wave window expired. &nbsp;|&nbsp;
        <strong style="color:#fff">Sequence breaks:</strong> ${results.redBusts} — priced into the red band, not deducted twice.
      </div>
    </div>

    <!-- Recommendation -->
    <div class="report-section">
      <h3>What This Means For You</h3>
      <div class="recommendation-box">
        <div class="rec-title" id="rec-title" style="color:${heroColor}">${recTitle}</div>
        <div class="rec-text" id="rec-text">${recText}</div>
      </div>
    </div>

    <!-- Safety disclaimer -->
    <div class="safety-report-note">
      <strong>Wellness assessment only — not a medical diagnosis.</strong>
      Move within a comfortable range; do not force the overhead reach or the spinal motion.
      Skip if you have shoulder, neck, or back pain. Consult a physician before starting.
    </div>

    <div class="report-actions">
      <button id="btn-retake" class="btn btn-secondary">Retake Assessment</button>
      <button id="btn-home" class="btn btn-secondary">Back to Home</button>
      <button id="btn-download" class="btn btn-primary">Save Report</button>
    </div>
  `;
}

function _updatePipeline(results, age) {
  const scores    = computeCDE(results.greenBusts, results.redBusts, age, 0);
  const ageDiff   = scores.musculage - age;
  const heroColor = ageDiff <= 0 ? '#22C55E' : ageDiff <= 8 ? '#00E5CC' : ageDiff <= 15 ? '#FFB547' : '#FF4D6A';

  const muscVal    = document.getElementById('musc-value');
  const muscMetric = document.getElementById('musc-metric');
  const dispScore  = document.getElementById('disp-score');
  const pDetail    = document.getElementById('pipeline-detail');
  const interp     = document.getElementById('interpretation');
  const recTitle   = document.getElementById('rec-title');
  const recText    = document.getElementById('rec-text');
  const marker     = document.getElementById('musc-marker');

  if (muscVal)    { muscVal.textContent = scores.musculage; muscVal.style.color = heroColor; }
  if (muscMetric) { muscMetric.textContent = scores.musculage + ' yrs'; muscMetric.style.color = heroColor; }
  if (dispScore)  dispScore.textContent = Math.round(scores.displayScore);
  if (pDetail)    pDetail.innerHTML     = _pipelineHTML(results, scores, age);
  if (interp)     interp.textContent    = _interpretation(ageDiff);
  if (recTitle)   { recTitle.textContent = _recTitle(scores.displayScore); recTitle.style.color = heroColor; }
  if (recText)    recText.textContent   = _recText(scores.displayScore);

  if (marker) {
    const minAge = Math.floor(age * 0.5);
    const maxAge = Math.ceil(age * 2.5);
    const range  = maxAge - minAge;
    const pos    = ((Math.max(minAge, Math.min(maxAge, scores.musculage)) - minAge) / range) * 100;
    marker.style.left = pos + '%';
    const line  = marker.querySelector('.gantt-marker-line');
    const label = marker.querySelector('.gantt-marker-label');
    if (line)  line.style.background = heroColor;
    if (label) { label.style.color = heroColor; label.textContent = 'Mobility Age: ' + scores.musculage; }
  }
}

function _pipelineHTML(results, scores, age) {
  const capped = scores.conditionedPct > 100 ? ' (capped to 100 for display)' : '';
  return `
    Zone activations: <strong>${results.greenBusts}/15</strong> → Green band: <strong>${scores.xb}</strong>
    &nbsp;|&nbsp; Sequence breaks: <strong>${results.redBusts}</strong> → Red band: <strong>${scores.yb}</strong><br>
    Pre-conditioned: <strong>${scores.preCondPct.toFixed(1)}%</strong>
    (70% × green band + 30% × red band)<br>
    Age cohort: <strong>${AGE_COHORTS[scores.cohort]}</strong>
    &nbsp;|&nbsp; Age-norm factor: <strong>×${scores.factor}</strong><br>
    Conditioned: <strong>${scores.conditionedPct.toFixed(1)}%</strong>${capped}<br>
    Sequence breaks: priced into red band — not deducted twice (penal = 0)<br>
    Display score: <strong>${Math.round(scores.displayScore)}/100</strong>
    &nbsp;|&nbsp; Mobility Age: <strong>${scores.musculage} yrs</strong>
  `;
}

function _interpretation(ageDiff) {
  if (ageDiff < -5)  return 'Your movement sequencing is tracking younger than your age — excellent body-wave integration!';
  if (ageDiff <= 5)  return 'Body wave flow is right on track for your age. Keep practising the sequential sweep!';
  if (ageDiff <= 15) return 'Sequencing is a little below average for your age. Regular body-wave drills can improve the integration.';
  return 'Multi-segment sequencing needs attention. Consider working with a movement coach on progressive body-wave exercises.';
}

function _recTitle(pct) {
  if (pct >= 87.5) return 'Excellent';
  if (pct >= 75)   return 'Good';
  if (pct >= 50)   return 'Adequate';
  if (pct >= 25)   return 'Needs Work';
  return 'See Your Movement Coach';
}

function _recText(pct) {
  if (pct >= 87.5) return 'Outstanding body-wave sequencing! All five zones were activated smoothly in order across waves. Your motor-control integration is excellent — maintain it with regular Kalaripayattu conditioning flows.';
  if (pct >= 75)   return 'Good movement sequencing. You swept through most zones in order with reasonable smoothness. To improve, practise slower, more deliberate waves — focusing on each zone as a distinct beat.';
  if (pct >= 50)   return 'Moderate sequencing ability. Some zones were skipped or missed before the window closed. Slow down the wave and practise one zone at a time, then link them progressively into a continuous sweep.';
  if (pct >= 25)   return 'Below-average sequencing detected. The wave may be starting too fast or skipping segments. Try a guided body-wave drill with a partner or mirror — slow motion first, then build speed.';
  return 'Multi-segment body-wave sequencing is significantly below average. A movement assessment with a Kalaripayattu instructor or physiotherapist is recommended to identify restriction or motor-control gaps.';
}

function _renderNoData(container) {
  container.innerHTML = `
    <div class="report-header"><h1>Meipayattu — Incomplete</h1></div>
    <div class="report-section">
      <div style="background:rgba(255,77,106,0.1);border:2px solid #FF4D6A;border-radius:16px;
                  padding:28px 24px;text-align:center;">
        <div style="font-size:48px;margin-bottom:10px;">⚠</div>
        <div style="font-family:var(--font-heading);font-size:22px;font-weight:700;color:#FF4D6A;margin-bottom:12px;">No score recorded</div>
        <div style="color:var(--text-muted);font-size:15px;line-height:1.7;">
          Complete at least one full wave (sweep both hands through all 5 zones) to generate a report.
        </div>
      </div>
    </div>
    <div class="report-actions">
      <button id="btn-retake" class="btn btn-primary">Try Again</button>
      <button id="btn-home" class="btn btn-secondary">Back to Home</button>
    </div>
  `;
  document.getElementById('btn-retake').addEventListener('click', retakeAssessment);
  document.getElementById('btn-home').addEventListener('click', goHome);
}
