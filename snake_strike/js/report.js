// report.js — Report screen for NN8 Snake Strike
// Full pipeline: computeCDE → musculage hero + Gantt + pipeline detail
// Reflex readouts: reaction time, first/second-half split, hand balance, red breakdown
// Age slider (live recompute). Cloned layout from high_kick (FA7) / Flamingo (FA6).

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

  // Age slider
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

  // Reflex readouts
  const avgRt     = results.avgReactionMs !== null ? results.avgReactionMs + ' ms' : '—';
  const lh        = results.leftHandHits  ?? 0;
  const rh        = results.rightHandHits ?? 0;
  const h1        = results.hitsFirstHalf  ?? 0;
  const h2        = results.hitsSecondHalf ?? 0;

  const interpretation = _interpretation(ageDiff);
  const recTitle       = _recTitle(scores.displayScore);
  const recText        = _recText(scores.displayScore);

  container.innerHTML = `
    <div class="report-header">
      <h1>Snake Strike — Assessment Report</h1>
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
      <input type="range" id="age-slider" min="15" max="99" value="${age}">
      <span class="age-slider-val" id="age-slider-val">${age}</span>
    </div>

    <!-- Musculage hero & Gantt -->
    <div class="gantt-section">
      <div class="gantt-hero-value" id="musc-value" style="color:${heroColor}">${scores.musculage}</div>
      <div class="gantt-hero-label">Your Reflex / Strike Age</div>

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
          <div class="gantt-marker-label" style="color:${heroColor}; font-size:13px; font-weight:700">Reflex Age: ${scores.musculage}</div>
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
          <div class="metric-value" style="color:#22C55E">${results.greenBusts}<span style="font-size:14px;opacity:0.6">/18</span></div>
          <div class="metric-label">Clean Strikes (X)</div>
          <div class="metric-subtitle">Recoiled, low-stance, from-outside</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" style="color:#FF4D6A">${results.redBusts}</div>
          <div class="metric-label">Red Events (Y)</div>
          <div class="metric-subtitle">Trap strikes + stance-rise</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" id="musc-metric" style="color:${heroColor}">${scores.musculage} yrs</div>
          <div class="metric-label">Reflex / Strike Age</div>
          <div class="metric-subtitle">Lower than real age = better</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" style="color:#00E5CC">${avgRt}</div>
          <div class="metric-label">Avg Reaction Time</div>
          <div class="metric-subtitle">Strike latency (ms)</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" style="color:#A0AEC0">${results.misses}</div>
          <div class="metric-label">Misses</div>
          <div class="metric-subtitle">Targets expired un-struck</div>
        </div>
      </div>
    </div>

    <!-- Reflex readouts: hand balance + first/second half -->
    <div class="report-section">
      <h3>Reflex Readouts</h3>
      <div class="reflex-cards">
        ${_reflexCard('First Half', h1, 'Hits 1–9', h2, 'Hits 10–18', 'Endurance')}
        ${_reflexCard('Hand Balance', lh, 'Left hand', rh, 'Right hand', 'Laterality')}
      </div>

      <!-- Red breakdown -->
      <div class="red-breakdown">
        <span class="red-breakdown-icon">⚠</span>
        <span>
          <strong>Red events breakdown:</strong>
          ${results.trapStrikes ?? 0} trap strike${(results.trapStrikes ?? 0) !== 1 ? 's' : ''}
          + ${results.stanceRiseFaults ?? 0} stance-rise fault${(results.stanceRiseFaults ?? 0) !== 1 ? 's' : ''}.
          Red events are priced into the red band — not deducted twice from display score.
        </span>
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

    <!-- Safety disclaimer (non-dismissable) -->
    <div class="safety-report-note">
      Snake Strike is a <strong>wellness assessment</strong>, not a medical diagnosis.
      Reflex Age is a tracking metric only.
      <strong>Clear the space around you before striking. Move within a comfortable range; do not over-extend.
      Skip if you have shoulder, back, hip, or knee pain. Consult a physician before starting.</strong>
    </div>

    <div class="report-actions">
      <button id="btn-retake" class="btn btn-secondary">Retake Assessment</button>
      <button id="btn-home" class="btn btn-secondary">Back to Home</button>
      <button id="btn-download" class="btn btn-primary">Save Report</button>
    </div>
  `;
}

// Live-update pipeline + musculage when age slider changes
function _updatePipeline(results, age) {
  const scores  = computeCDE(results.greenBusts, results.redBusts, age, 0);
  const ageDiff = scores.musculage - age;
  const heroColor = ageDiff <= 0 ? '#22C55E' : ageDiff <= 8 ? '#00E5CC' : ageDiff <= 20 ? '#FFB547' : '#FF4D6A';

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
    if (label) { label.style.color = heroColor; label.textContent = 'Reflex Age: ' + scores.musculage; }
  }
}

function _pipelineHTML(results, scores, age) {
  const capped = scores.conditionedPct > 100 ? ` (capped to 100 for display)` : '';
  return `
    Clean strikes: <strong>${results.greenBusts}/18</strong> → Green band: <strong>${scores.xb}</strong>
    &nbsp;|&nbsp; Red events: <strong>${results.redBusts}</strong> → Red band: <strong>${scores.yb}</strong><br>
    Pre-conditioned: <strong>${scores.preCondPct.toFixed(1)}%</strong>
    (70% × green band + 30% × red band)<br>
    Age cohort: <strong>${AGE_COHORTS[scores.cohort]}</strong>
    &nbsp;|&nbsp; Age-norm factor: <strong>×${scores.factor}</strong><br>
    Conditioned: <strong>${scores.conditionedPct.toFixed(1)}%</strong>${capped}<br>
    Red events: priced into red band — not deducted twice (penal = 0)<br>
    Display score: <strong>${Math.round(scores.displayScore)}/100</strong>
    &nbsp;|&nbsp; Reflex Age: <strong>${scores.musculage} yrs</strong>
  `;
}

function _reflexCard(title, val1, label1, val2, label2, tag) {
  return `
    <div class="reflex-card">
      <div class="reflex-card-header">
        <span class="reflex-card-tag">${tag}</span>
      </div>
      <div class="reflex-label" style="margin-bottom:10px;">${title}</div>
      <div class="reflex-stats">
        <div class="reflex-stat">
          <span class="reflex-stat-val green">${val1}</span>
          <span class="reflex-stat-lbl">${label1}</span>
        </div>
        <div class="reflex-stat">
          <span class="reflex-stat-val">${val2}</span>
          <span class="reflex-stat-lbl">${label2}</span>
        </div>
      </div>
    </div>
  `;
}

function _interpretation(ageDiff) {
  if (ageDiff < -5)  return 'Exceptional strike reflex — your reaction speed and accuracy are tracking younger than your age!';
  if (ageDiff <= 5)  return 'Your strike reflex is right on track for your age. Keep training the coil-and-strike pattern!';
  if (ageDiff <= 15) return 'Strike reaction is a little below average for your age. Focus on quick extension drills and low-stance conditioning.';
  return 'Strike reflex needs attention. Low-stance speed drills and reaction training can help. Consider working with a trainer.';
}

function _recTitle(pct) {
  if (pct >= 87.5) return 'Excellent';
  if (pct >= 75)   return 'Good';
  if (pct >= 50)   return 'Adequate';
  if (pct >= 25)   return 'Needs Work';
  return 'See Your Trainer';
}

function _recText(pct) {
  if (pct >= 87.5) return 'Outstanding strike reflex from the low coil base! You hit most targets cleanly, stayed low, and recoiled well between strikes. Maintain with sprint-reaction and Sarpa Vadivu drills.';
  if (pct >= 75)   return 'Good reaction performance. You hit the majority of targets cleanly from the coiled stance. To improve further, practise snap-extension and retraction drills from a low base.';
  if (pct >= 50)   return 'Moderate strike reflex. Increasing the speed and range of upper-limb extensions from a low squat position — like partner pad work or resistance band drills — will improve your hit rate.';
  if (pct >= 25)   return 'Below-average strike reflex from the coil base. Work on maintaining a deep coil stance while training rapid arm extension. Start slowly and build up with progressive tempo drills.';
  return 'Strike reaction from the low base requires focused training. Consider working with a practitioner on Sarpa Vadivu stance drills and graded reaction exercises before retaking this assessment.';
}

function _renderNoData(container) {
  container.innerHTML = `
    <div class="report-header"><h1>Snake Strike — Incomplete</h1></div>
    <div class="report-section">
      <div style="background:rgba(255,77,106,0.1);border:2px solid #FF4D6A;border-radius:16px;
                  padding:28px 24px;text-align:center;">
        <div style="font-size:48px;margin-bottom:10px;">⚠</div>
        <div style="font-family:var(--font-heading);font-size:22px;font-weight:700;color:#FF4D6A;margin-bottom:12px;">No score recorded</div>
        <div style="color:var(--text-muted);font-size:15px;line-height:1.7;">
          Complete at least one green strike to generate a report.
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
