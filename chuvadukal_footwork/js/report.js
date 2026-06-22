// report.js — Report screen for NN7 Chuvadukal Footwork
// Full pipeline: computeCDE → musculage hero + Gantt + pipeline detail
// NN reflex readouts: reaction time, first/second half split, foot balance, misses, traps
// Age slider (live recompute)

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

  // Reflex readouts
  const rxDisplay    = results.avgReactionMs != null ? results.avgReactionMs + ' ms' : '—';
  const firstHalf    = results.hitsFirstHalf  ?? 0;
  const secondHalf   = results.hitsSecondHalf ?? 0;
  const leftFoot     = results.leftFootHits   ?? 0;
  const rightFoot    = results.rightFootHits  ?? 0;
  const missCount    = results.misses         ?? 0;
  const trapCount    = results.redBusts       ?? 0;

  const fatigue = firstHalf > 0 && secondHalf < firstHalf * 0.7 ? ' (fatigue drop detected)' : '';
  const footBal = leftFoot === 0 && rightFoot === 0 ? '—'
    : Math.abs(leftFoot - rightFoot) <= 2 ? 'Balanced'
    : leftFoot > rightFoot ? 'Left dominant' : 'Right dominant';

  const interpretation = _interpretation(ageDiff);
  const recTitle       = _recTitle(scores.displayScore);
  const recText        = _recText(scores.displayScore);

  container.innerHTML = `
    <div class="report-header">
      <h1>Chuvadukal Footwork — Assessment Report</h1>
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
      <div class="gantt-hero-label">Your Reflex Age (lower-limb reaction speed)</div>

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
          <div class="metric-value" style="color:#22C55E">${results.greenBusts}<span style="font-size:14px;opacity:0.6">/24</span></div>
          <div class="metric-label">Steps Hit (X)</div>
          <div class="metric-subtitle">Green targets stepped on</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" style="color:#FF4D6A">${trapCount}</div>
          <div class="metric-label">Trap Steps (Y)</div>
          <div class="metric-subtitle">Red tiles stepped on</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" id="musc-metric" style="color:${heroColor}">${scores.musculage} yrs</div>
          <div class="metric-label">Reflex Age</div>
          <div class="metric-subtitle">Lower than real age = better</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" style="color:#FFB547">${rxDisplay}</div>
          <div class="metric-label">Avg Reaction</div>
          <div class="metric-subtitle">Step onset time per hit</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" style="color:#A0AEC0">${missCount}</div>
          <div class="metric-label">Misses</div>
          <div class="metric-subtitle">Targets expired un-stepped</div>
        </div>
      </div>
    </div>

    <!-- NN Reflex readouts -->
    <div class="report-section">
      <h3>Reflex Readouts</h3>
      <div class="pipeline-detail">
        <strong>Avg reaction time:</strong> ${rxDisplay}<br>
        <strong>First-half hits (1–12):</strong> ${firstHalf}
        &nbsp;|&nbsp;
        <strong>Second-half hits (13–24):</strong> ${secondHalf}${fatigue}<br>
        <strong>Left-foot hits:</strong> ${leftFoot}
        &nbsp;|&nbsp;
        <strong>Right-foot hits:</strong> ${rightFoot}
        &nbsp;|&nbsp;
        <strong>Foot balance:</strong> ${footBal}<br>
        <strong>Misses:</strong> ${missCount}
        &nbsp;|&nbsp;
        <strong>Traps stepped:</strong> ${trapCount}
        <span style="color:var(--text-muted);font-size:12px"> (priced into red band — not deducted twice)</span>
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
      Chuvadukal Footwork is a <strong>wellness assessment</strong>, not a diagnostic tool.
      Reflex Age is a tracking metric, not a medical result.
      <strong>Ensure a clear, non-slip floor with space to step in all directions.
      Skip if you have balance impairment, dizziness, or lower-limb injury.
      Consult a physician before starting.</strong>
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
    if (label) { label.style.color = heroColor; label.textContent = 'Reflex Age: ' + scores.musculage; }
  }
}

function _pipelineHTML(results, scores, age) {
  const capped = scores.conditionedPct > 100 ? ` (capped to 100 for display)` : '';
  return `
    Steps hit: <strong>${results.greenBusts}/24</strong> → Green band: <strong>${scores.xb}</strong>
    &nbsp;|&nbsp; Trap steps: <strong>${results.redBusts}</strong> → Red band: <strong>${scores.yb}</strong><br>
    Pre-conditioned: <strong>${scores.preCondPct.toFixed(1)}%</strong>
    (70% × green band + 30% × red band)<br>
    Age cohort: <strong>${AGE_COHORTS[scores.cohort]}</strong>
    &nbsp;|&nbsp; Age-norm factor: <strong>×${scores.factor}</strong><br>
    Conditioned: <strong>${scores.conditionedPct.toFixed(1)}%</strong>${capped}<br>
    Trap steps: priced into red band — not deducted twice (penal = 0)<br>
    Display score: <strong>${Math.round(scores.displayScore)}/100</strong>
    &nbsp;|&nbsp; Reflex Age: <strong>${scores.musculage} yrs</strong>
  `;
}

function _interpretation(ageDiff) {
  if (ageDiff < -5)  return 'Your lower-limb reflex is tracking younger than your age — excellent foot reaction speed!';
  if (ageDiff <= 8)  return 'Your footwork reflex is right on track for your age. Keep up the agility and footwork drills!';
  if (ageDiff <= 15) return 'Foot reaction time is slightly below average. Targeted ladder drills, agility training, and reaction exercises can help.';
  return 'Lower-limb reflex needs attention. Consider balance and footwork training with a qualified instructor, or consult a physiotherapist.';
}

function _recTitle(pct) {
  if (pct >= 87.5) return 'Excellent';
  if (pct >= 75)   return 'Good';
  if (pct >= 50)   return 'Adequate';
  if (pct >= 25)   return 'Needs Work';
  return 'See Your Physio';
}

function _recText(pct) {
  if (pct >= 87.5) return 'Outstanding lower-limb reflex! You consistently stepped on targets under rising tempo with few errors. Maintain this with regular Chuvadukal footwork drills and agility training.';
  if (pct >= 75)   return 'Good foot reaction time. You performed well under the increasing tempo. To push further, add ladder drills, quick-step exercises, and tempo variations to your routine.';
  if (pct >= 50)   return 'Moderate footwork reflex. Consistent agility training — quick-step drills, rhythmic step patterns, and balance work — can noticeably improve your reaction time under pressure.';
  if (pct >= 25)   return 'Below-average lower-limb reaction speed detected. Focus on footwork fundamentals: simple step patterns, agility ladders, and slow-to-fast tempo progressions. Check with a physiotherapist if you experience balance issues.';
  return 'Lower-limb reflex is significantly below average. A clinical assessment of balance, proprioception, and lower-limb coordination is recommended before intensive reflex training.';
}

function _renderNoData(container) {
  container.innerHTML = `
    <div class="report-header"><h1>Chuvadukal Footwork — Incomplete</h1></div>
    <div class="report-section">
      <div style="background:rgba(255,77,106,0.1);border:2px solid #FF4D6A;border-radius:16px;
                  padding:28px 24px;text-align:center;">
        <div style="font-size:48px;margin-bottom:10px;">⚠</div>
        <div style="font-family:var(--font-heading);font-size:22px;font-weight:700;color:#FF4D6A;margin-bottom:12px;">No score recorded</div>
        <div style="color:var(--text-muted);font-size:15px;line-height:1.7;">
          Make sure your full body is visible and complete the calibration before the timer runs out.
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
