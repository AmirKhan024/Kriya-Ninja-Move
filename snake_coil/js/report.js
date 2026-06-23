// report.js — Report screen for KS6 Snake Coil
// Full pipeline: computeCDE → Rotation/Mobility Age hero + Gantt + pipeline detail
// L/R rotation counts + peak magnitudes + asymmetry + compensation breakdown + age slider

import { computeCDE, AGE_COHORTS } from './scoring.js';
import { retakeAssessment, goHome } from './app.js';

const ROT_FULL = 0.22;  // matches GAME.ROT_FULL in activity.js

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

  const ageDiff  = scores.musculage - age;
  const heroColor = ageDiff <= 0 ? '#22C55E' : ageDiff <= 5 ? '#00E5CC' : ageDiff <= 15 ? '#FFB547' : '#FF4D6A';

  const minAge     = Math.floor(age * 0.5);
  const maxAge     = Math.ceil(age * 2.5);
  const range      = maxAge - minAge;
  const userAgePos = ((age - minAge) / range) * 100;
  const musAgePos  = ((Math.max(minAge, Math.min(maxAge, scores.musculage)) - minAge) / range) * 100;

  const leftPct  = results.leftRotations  + '/6';
  const rightPct = results.rightRotations + '/6';

  const peakLPct  = _rotPct(results.peakRotL);
  const peakRPct  = _rotPct(results.peakRotR);
  const asymLabel = _asymLabel(results.rotationAsymmetry);
  const asymIsOk  = results.rotationAsymmetry !== null && results.rotationAsymmetry < 0.2;

  const interpretation = _interpretation(ageDiff);
  const recTitle       = _recTitle(scores.displayScore);
  const recText        = _recText(scores.displayScore);

  container.innerHTML = `
    <div class="report-header">
      <h1>Snake Coil — Spinal Rotation Report</h1>
      <div class="report-meta">
        <span>Age ${age}</span> &middot;
        <span>${user.gender}</span> &middot;
        <span>${dateStr} at ${timeStr}</span>
        ${results.elapsed ? ` &middot; <span>${results.elapsed.toFixed(0)}s active</span>` : ''}
      </div>
    </div>

    <div class="age-slider-wrap">
      <label for="age-slider">Recalculate for age:</label>
      <input type="range" id="age-slider" min="15" max="99" value="${age}">
      <span class="age-slider-val" id="age-slider-val">${age}</span>
    </div>

    <!-- Musculage hero & Gantt -->
    <div class="gantt-section">
      <div class="gantt-hero-value" id="musc-value" style="color:${heroColor}">${scores.musculage}</div>
      <div class="gantt-hero-label">Rotation / Mobility Age</div>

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
          <div class="gantt-marker-label" style="color:${heroColor}; font-size:13px; font-weight:700">Rotation Age: ${scores.musculage}</div>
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
          <div class="metric-value" style="color:#22C55E">${results.greenBusts}<span style="font-size:14px;opacity:0.6">/12</span></div>
          <div class="metric-label">Clean Rotations (X)</div>
          <div class="metric-subtitle">Verified thoracic coils</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" style="color:#FF4D6A">${results.redBusts}</div>
          <div class="metric-label">Compensations (Y)</div>
          <div class="metric-subtitle">Hip turns + stance rises</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" id="musc-metric" style="color:${heroColor}">${scores.musculage} yrs</div>
          <div class="metric-label">Rotation Age</div>
          <div class="metric-subtitle">Lower = better thoracic mobility</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${results.misses}</div>
          <div class="metric-label">Misses</div>
          <div class="metric-subtitle">Window expired without reach</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${asymLabel}</div>
          <div class="metric-label">L/R Asymmetry</div>
          <div class="metric-subtitle">Peak rotation difference</div>
        </div>
      </div>
    </div>

    <!-- L/R rotation breakdown -->
    <div class="report-section">
      <h3>Left vs Right Rotation</h3>
      <div class="leg-cards">
        ${_sideCard('Left', results.leftRotations, results.peakRotL, peakLPct)}
        ${_sideCard('Right', results.rightRotations, results.peakRotR, peakRPct)}
      </div>
      ${_asymBanner(results.rotationAsymmetry, asymLabel, asymIsOk)}
    </div>

    <!-- Compensation breakdown -->
    <div class="report-section">
      <h3>Compensation Breakdown</h3>
      <div class="pipeline-detail">
        Hip-turn faults: <strong>${results.hipTurnFaults}</strong>
        &nbsp;|&nbsp; Stance-rise faults: <strong>${results.stanceRiseFaults}</strong><br>
        Compensations are priced into the red band — not deducted twice (penal = 0).<br>
        Each compensation fires once per cycle; re-arms after ${8} clean frames.
      </div>
    </div>

    <!-- Chart -->
    <div class="report-section">
      <h3>L/R Rotation Comparison</h3>
      <canvas id="chart-canvas" class="chart-canvas" width="640" height="220"></canvas>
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
      Snake Coil is a <strong>wellness assessment</strong>, not a diagnostic tool.
      Rotation Age is a tracking metric, not a medical result.
      <strong>Rotate only within a comfortable range; never force the twist.
      Skip if you have back, hip, or knee pain. Consult a physician before starting.</strong>
    </div>

    <div class="report-actions">
      <button id="btn-retake" class="btn btn-secondary">Retake Assessment</button>
      <button id="btn-home" class="btn btn-secondary">Back to Home</button>
      <button id="btn-download" class="btn btn-primary">Save Report</button>
    </div>
  `;

  _drawChart(results);
}

function _updatePipeline(results, age) {
  const scores    = computeCDE(results.greenBusts, results.redBusts, age, 0);
  const ageDiff   = scores.musculage - age;
  const heroColor = ageDiff <= 0 ? '#22C55E' : ageDiff <= 5 ? '#00E5CC' : ageDiff <= 15 ? '#FFB547' : '#FF4D6A';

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
    if (label) { label.style.color = heroColor; label.textContent = 'Rotation Age: ' + scores.musculage; }
  }
}

function _pipelineHTML(results, scores, age) {
  const capped = scores.conditionedPct > 100 ? ' (capped to 100 for display)' : '';
  return `
    Clean rotations: <strong>${results.greenBusts}/12</strong> → Green band: <strong>${scores.xb}</strong>
    &nbsp;|&nbsp; Compensations: <strong>${results.redBusts}</strong> → Red band: <strong>${scores.yb}</strong><br>
    Pre-conditioned: <strong>${scores.preCondPct.toFixed(1)}%</strong>
    (70% × green band + 30% × red band)<br>
    Age cohort: <strong>${AGE_COHORTS[scores.cohort]}</strong>
    &nbsp;|&nbsp; Age-norm factor: <strong>×${scores.factor}</strong><br>
    Conditioned: <strong>${scores.conditionedPct.toFixed(1)}%</strong>${capped}<br>
    Compensations: priced into red band — not deducted twice (penal = 0)<br>
    Display score: <strong>${Math.round(scores.displayScore)}/100</strong>
    &nbsp;|&nbsp; Rotation / Mobility Age: <strong>${scores.musculage} yrs</strong>
  `;
}

function _sideCard(sideLabel, count, peakRot, peakPct) {
  return `
    <div class="leg-card">
      <div class="leg-card-header">
        <span class="leg-num">${sideLabel}</span>
        <span class="leg-label">rotation</span>
      </div>
      <div class="leg-score" style="color:#22C55E;font-size:28px;">${count}/6</div>
      <div class="leg-pct" style="color:#A0AEC0;font-size:13px;">clean reps</div>
      <div class="leg-stats">
        <div class="leg-stat">
          <span class="leg-stat-val green">${count}</span>
          <span class="leg-stat-lbl">Reps</span>
        </div>
        <div class="leg-stat">
          <span class="leg-stat-val" style="color:#00E5CC;">${peakPct}</span>
          <span class="leg-stat-lbl">Peak</span>
        </div>
      </div>
    </div>
  `;
}

function _asymBanner(asymmetry, label, isOk) {
  if (asymmetry === null) {
    return `
      <div class="asymmetry-banner" style="background:rgba(160,174,192,0.08);border-color:rgba(160,174,192,0.2);">
        <span class="asym-icon">—</span>
        <span>Asymmetry could not be calculated — complete reps on both sides to see this metric.</span>
      </div>`;
  }
  if (isOk) {
    return `
      <div class="asymmetry-banner" style="background:rgba(34,197,94,0.08);border-color:rgba(34,197,94,0.3);">
        <span class="asym-icon" style="color:#22C55E">✓</span>
        <span><strong>Symmetric thoracic rotation (${label}).</strong> Left and right rotation ROM are closely matched — excellent bilateral symmetry.</span>
      </div>`;
  }
  return `
    <div class="asymmetry-banner">
      <span class="asym-icon">⚖</span>
      <span><strong>Rotation asymmetry: ${label}.</strong>
      One side shows notably less thoracic range — common in people with a dominant or restricted mid-back side.
      Consider targeted thoracic rotation stretches for the stiffer direction.</span>
    </div>`;
}

function _drawChart(results) {
  const canvas = document.getElementById('chart-canvas');
  if (!canvas) return;
  const ctx  = canvas.getContext('2d');
  const w    = canvas.width, h = canvas.height;
  const pad  = { top: 32, right: 24, bottom: 48, left: 60 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top  - pad.bottom;

  ctx.fillStyle = '#131A2B';
  ctx.fillRect(0, 0, w, h);

  const maxVal = Math.max(6, results.leftRotations, results.rightRotations);

  // Y grid
  for (let i = 0; i <= maxVal; i++) {
    const y = pad.top + plotH - (i / maxVal) * plotH;
    ctx.strokeStyle = '#1E2A45';
    ctx.lineWidth   = 1;
    ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(w - pad.right, y); ctx.stroke();
    ctx.fillStyle = '#A0AEC0'; ctx.font = '11px Inter, sans-serif';
    ctx.textAlign = 'right'; ctx.fillText(String(i), pad.left - 6, y + 4);
  }

  const bars = [
    { label: 'Left',  count: results.leftRotations,  peak: results.peakRotL, color: '#00E5CC' },
    { label: 'Right', count: results.rightRotations, peak: results.peakRotR, color: '#22C55E' },
  ];

  const slotW = plotW / 2;
  const barW  = Math.min(90, slotW * 0.55);

  bars.forEach((bar, i) => {
    const cx   = pad.left + slotW * i + slotW / 2;
    const barH = (bar.count / maxVal) * plotH;
    const topY = pad.top + plotH - barH;
    const x    = cx - barW / 2;

    if (barH > 0) {
      ctx.fillStyle = bar.color + 'CC';
      ctx.fillRect(x, topY, barW, barH);
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.fillRect(x, topY, barW, 3);
      ctx.fillStyle = '#FFFFFF'; ctx.font = 'bold 14px "Space Grotesk", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(bar.count) + '/6', cx, topY - 8);
    }

    ctx.fillStyle = bar.color; ctx.font = '11px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('peak ' + _rotPct(bar.peak), cx, h - pad.bottom + 16);
    ctx.fillStyle = '#A0AEC0'; ctx.font = '11px Inter, sans-serif';
    ctx.fillText(bar.label, cx, h - pad.bottom + 32);
  });

  ctx.save();
  ctx.translate(14, pad.top + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(160,174,192,0.7)'; ctx.font = '11px "Space Grotesk", sans-serif';
  ctx.fillText('Clean rotations', 0, 0);
  ctx.restore();
}

function _rotPct(peak) {
  if (!peak || peak <= 0) return '—';
  return Math.round(Math.min(peak / ROT_FULL, 1) * 100) + '%';
}

function _asymLabel(asym) {
  if (asym === null) return '—';
  return Math.round(asym * 100) + '%';
}

function _interpretation(ageDiff) {
  if (ageDiff < -5)  return 'Thoracic rotation is tracking younger than your age — excellent spinal mobility!';
  if (ageDiff <= 5)  return 'Rotation range is right on track for your age. Keep up the mobility work!';
  if (ageDiff <= 15) return 'Thoracic rotation ROM is a little below average. Targeted mid-back rotation stretches can help.';
  return 'Thoracic rotation range needs attention. Consider working with a physiotherapist on spinal mobility.';
}

function _recTitle(pct) {
  if (pct >= 87.5) return 'Excellent';
  if (pct >= 75)   return 'Good';
  if (pct >= 50)   return 'Adequate';
  if (pct >= 25)   return 'Needs Work';
  return 'See Your Physio';
}

function _recText(pct) {
  if (pct >= 87.5) return 'Outstanding thoracic rotation ROM with minimal compensation! Both directions showed clean isolated trunk twist. Maintain this with regular thoracic rotation drills and mobility exercises.';
  if (pct >= 75)   return 'Good spinal rotation. You achieved clean thoracic coils in most reps. To increase range, add daily thoracic rotation stretches such as seated twists, foam-roller extensions, and open-book exercises.';
  if (pct >= 50)   return 'Moderate thoracic rotation. Regular mid-back mobility work — seated twists, thoracic extension over a roller, and rotation stretches — can meaningfully improve your ROM and reduce compensation patterns.';
  if (pct >= 25)   return 'Below-average thoracic rotation detected. Focused spinal mobility work is recommended. If you have persistent stiffness or pain with rotation, discuss it with a physiotherapist before intensive training.';
  return 'Thoracic rotation ROM is significantly below average. A clinical assessment of spinal mobility is recommended before continuing. Do not force rotation — work within a comfortable, pain-free range only.';
}

function _renderNoData(container) {
  container.innerHTML = `
    <div class="report-header"><h1>Snake Coil — Incomplete</h1></div>
    <div class="report-section">
      <div style="background:rgba(255,77,106,0.1);border:2px solid #FF4D6A;border-radius:16px;
                  padding:28px 24px;text-align:center;">
        <div style="font-size:48px;margin-bottom:10px;">⚠</div>
        <div style="font-family:var(--font-heading);font-size:22px;font-weight:700;color:#FF4D6A;margin-bottom:12px;">No score recorded</div>
        <div style="color:var(--text-muted);font-size:15px;line-height:1.7;">
          Complete at least a few rotation reps to generate a report.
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
