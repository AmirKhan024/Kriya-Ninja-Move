// report.js — Report screen for KS4 Elephant Stance
// Full pipeline: computeCDE → musculage hero + Gantt + pipeline detail
// Fault breakdown (cave-in, heel-rise, lean) + best hold time + age slider (live recompute)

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
  const scores  = computeCDE(results.greenBusts, results.redBusts, age, 0);
  const now     = new Date();
  const dateStr = now.toLocaleDateString('en-US', { year:'numeric', month:'long', day:'numeric' });
  const timeStr = now.toLocaleTimeString('en-US', { hour:'2-digit', minute:'2-digit' });

  const ageDiff   = scores.musculage - age;
  const heroColor = ageDiff <= 0 ? '#22C55E' : ageDiff <= 8 ? '#00E5CC' : ageDiff <= 20 ? '#FFB547' : '#FF4D6A';

  const minAge     = Math.floor(age * 0.5);
  const maxAge     = Math.ceil(age * 2.5);
  const range      = maxAge - minAge;
  const userAgePos = ((age - minAge) / range) * 100;
  const musAgePos  = ((Math.max(minAge, Math.min(maxAge, scores.musculage)) - minAge) / range) * 100;

  const holdSec = results.maxHoldMs > 0 ? (results.maxHoldMs / 1000).toFixed(1) : '0.0';
  const depthPct = results.depthAchieved > 0
    ? Math.round(Math.min(100, results.depthAchieved / 1.1 * 100)) + '%'
    : '—';

  const interpretation = _interpretation(ageDiff);
  const recTitle       = _recTitle(scores.displayScore);
  const recText        = _recText(scores.displayScore, results);

  container.innerHTML = `
    <div class="report-header">
      <h1>Elephant Stance — Assessment Report</h1>
      <div class="report-meta">
        <span>Age ${age}</span> &middot;
        <span>${user.gender}</span> &middot;
        <span>${dateStr} at ${timeStr}</span>
        ${results.elapsed ? ` &middot; <span>${results.elapsed.toFixed(0)}s active</span>` : ''}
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
      <div class="gantt-hero-label">Your Mobility Age (hip + ankle + knee compound mobility)</div>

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
      <div class="gantt-interpretation" id="interpretation">${interpretation}</div>
    </div>

    <!-- Scoring pipeline detail -->
    <div class="report-section">
      <h3>Scoring Pipeline</h3>
      <div class="pipeline-detail" id="pipeline-detail">
        ${_pipelineHTML(results, scores, age)}
      </div>
    </div>

    <!-- Fault breakdown -->
    <div class="report-section">
      <h3>Form Fault Breakdown</h3>
      <div class="fault-breakdown">
        Cave-in L &times;${results.caveFaultL || 0} &nbsp;|&nbsp;
        Cave-in R &times;${results.caveFaultR || 0}<br>
        Heel-rise L &times;${results.heelFaultL || 0} &nbsp;|&nbsp;
        Heel-rise R &times;${results.heelFaultR || 0}<br>
        Lean collapse &times;${results.leanFaults || 0}
        <div class="fault-note">Faults priced into red band — not deducted twice from display score.</div>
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
          <div class="metric-value" style="color:#22C55E">${results.greenBusts}<span style="font-size:14px;opacity:0.6">/9</span></div>
          <div class="metric-label">Green Busts (X)</div>
          <div class="metric-subtitle">3 balls × 3 cycles</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" style="color:#FF4D6A">${results.redBusts}</div>
          <div class="metric-label">Form Faults (Y)</div>
          <div class="metric-subtitle">Cave-in, heel-rise, lean</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" id="musc-metric" style="color:${heroColor}">${scores.musculage} yrs</div>
          <div class="metric-label">Mobility Age</div>
          <div class="metric-subtitle">Lower than real age = better</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${holdSec}s</div>
          <div class="metric-label">Best Hold</div>
          <div class="metric-subtitle">Longest continuous depth hold</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${depthPct}</div>
          <div class="metric-label">Peak Depth</div>
          <div class="metric-subtitle">% of parallel squat depth</div>
        </div>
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
      Elephant Stance is a <strong>wellness assessment</strong>, not a diagnostic tool.
      Mobility Age is a tracking metric, not a medical result.
      <strong>Skip if you have active knee, hip, or ankle pain. Warm up first. Consult a physician before starting.</strong>
    </div>

    <div class="report-actions">
      <button id="btn-retake" class="btn btn-secondary">Retake Assessment</button>
      <button id="btn-home" class="btn btn-secondary">Back to Home</button>
      <button id="btn-download" class="btn btn-primary">Save Report</button>
    </div>
  `;
}

function _updatePipeline(results, age) {
  const scores   = computeCDE(results.greenBusts, results.redBusts, age, 0);
  const ageDiff  = scores.musculage - age;
  const heroColor = ageDiff <= 0 ? '#22C55E' : ageDiff <= 8 ? '#00E5CC' : ageDiff <= 20 ? '#FFB547' : '#FF4D6A';

  const muscVal    = document.getElementById('musc-value');
  const muscMetric = document.getElementById('musc-metric');
  const dispScore  = document.getElementById('disp-score');
  const pDetail    = document.getElementById('pipeline-detail');
  const interp     = document.getElementById('interpretation');
  const recTitleEl = document.getElementById('rec-title');
  const recTextEl  = document.getElementById('rec-text');
  const marker     = document.getElementById('musc-marker');

  if (muscVal)    { muscVal.textContent = scores.musculage; muscVal.style.color = heroColor; }
  if (muscMetric) { muscMetric.textContent = scores.musculage + ' yrs'; muscMetric.style.color = heroColor; }
  if (dispScore)  dispScore.textContent = Math.round(scores.displayScore);
  if (pDetail)    pDetail.innerHTML     = _pipelineHTML(results, scores, age);
  if (interp)     interp.textContent    = _interpretation(ageDiff);
  if (recTitleEl) { recTitleEl.textContent = _recTitle(scores.displayScore); recTitleEl.style.color = heroColor; }
  if (recTextEl)  recTextEl.textContent   = _recText(scores.displayScore, results);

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
    Green busts: <strong>${results.greenBusts}/9</strong> → Green band: <strong>${scores.xb}</strong>
    &nbsp;|&nbsp; Form faults: <strong>${results.redBusts}</strong> → Red band: <strong>${scores.yb}</strong><br>
    Pre-conditioned: <strong>${scores.preCondPct.toFixed(1)}%</strong>
    (70% × green band + 30% × red band)<br>
    Age cohort: <strong>${AGE_COHORTS[scores.cohort]}</strong>
    &nbsp;|&nbsp; Age-norm factor: <strong>&times;${scores.factor}</strong><br>
    Conditioned: <strong>${scores.conditionedPct.toFixed(1)}%</strong>${capped}<br>
    Form faults priced into red band — not deducted twice (penal&nbsp;=&nbsp;0)<br>
    Display score: <strong>${Math.round(scores.displayScore)}/100</strong>
    &nbsp;|&nbsp; Mobility Age: <strong>${scores.musculage} yrs</strong>
  `;
}

function _interpretation(ageDiff) {
  if (ageDiff < -5)  return 'Your compound mobility is tracking younger than your age — excellent squat depth and knee tracking!';
  if (ageDiff <= 8)  return 'Your mobility is right on track for your age. Keep up the hip and ankle flexibility work!';
  if (ageDiff <= 20) return 'Compound mobility is a little below average for your age. Hip flexor, ankle, and calf stretching can help.';
  return 'Deep squat mobility needs attention. Consider targeted hip, ankle, and knee mobility work with a physiotherapist.';
}

function _recTitle(pct) {
  if (pct >= 87.5) return 'Excellent';
  if (pct >= 75)   return 'Good';
  if (pct >= 50)   return 'Adequate';
  if (pct >= 25)   return 'Needs Work';
  return 'See Your Physio';
}

function _recText(pct, results) {
  const faultHint = (results.caveFaultL + results.caveFaultR) > 0
    ? ' Focus on hip external rotation to reduce knee cave-in.'
    : '';
  const heelHint = (results.heelFaultL + results.heelFaultR) > 0
    ? ' Ankle dorsiflexion stretches will help keep your heels down.'
    : '';
  if (pct >= 87.5) return 'Outstanding deep squat mobility! Knees tracked well over the feet with sustained hold depth. Maintain with regular hip-flexor and ankle stretching.' + faultHint + heelHint;
  if (pct >= 75)   return 'Good compound mobility. You reached reasonable depth with decent knee tracking. To go deeper, work on hip external rotation and calf flexibility.' + faultHint + heelHint;
  if (pct >= 50)   return 'Moderate squat depth. Daily hip flexor stretches, ankle circles, and progressive squat holds can noticeably improve your range.' + faultHint + heelHint;
  if (pct >= 25)   return 'Below-average squat mobility. Consistent mobility work on hips, ankles, and thoracic spine is recommended. Consider guidance from a physiotherapist.' + faultHint + heelHint;
  return 'Squat mobility is significantly limited. A clinical assessment of hip, knee, and ankle range is recommended before intensive training.';
}

function _renderNoData(container) {
  container.innerHTML = `
    <div class="report-header"><h1>Elephant Stance — Incomplete</h1></div>
    <div class="report-section">
      <div style="background:rgba(255,77,106,0.1);border:2px solid #FF4D6A;border-radius:16px;
                  padding:28px 24px;text-align:center;">
        <div style="font-size:48px;margin-bottom:10px;">&#9888;</div>
        <div style="font-family:var(--font-heading);font-size:22px;font-weight:700;color:#FF4D6A;margin-bottom:12px;">No score recorded</div>
        <div style="color:var(--text-muted);font-size:15px;line-height:1.7;">
          Make sure your full body is visible and complete at least one squat cycle.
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
