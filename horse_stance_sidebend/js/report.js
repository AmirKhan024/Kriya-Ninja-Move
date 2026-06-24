// report.js — Report screen for FA8 Horse Stance Side Bend
// Full pipeline: computeCDE → musculage hero + Gantt + pipeline detail
// L/R bend symmetry + lean asymmetry + compensation breakdown + age slider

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
  const heroColor = ageDiff <= 0 ? '#22C55E' : ageDiff <= 5 ? '#00E5CC' : ageDiff <= 15 ? '#FFB547' : '#FF4D6A';

  const minAge     = Math.floor(age * 0.5);
  const maxAge     = Math.ceil(age * 2.5);
  const range      = maxAge - minAge;
  const userAgePos = ((age - minAge) / range) * 100;
  const musAgePos  = ((Math.max(minAge, Math.min(maxAge, scores.musculage)) - minAge) / range) * 100;

  // Asymmetry
  const asym       = results.leanAsymmetry;
  const asymPct    = asym != null ? (asym * 100).toFixed(0) + '%' : '—';
  const asymSym    = asym != null && asym < 0.10 ? 'Symmetric' : asym != null && asym < 0.25 ? 'Mild asymmetry' : 'Significant asymmetry';

  const interpretation = _interpretation(ageDiff);
  const recTitle       = _recTitle(scores.displayScore);
  const recText        = _recText(scores.displayScore);

  container.innerHTML = `
    <div class="report-header">
      <h1>Horse Stance Side Bend — Assessment Report</h1>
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
      <div class="gantt-hero-label">Side-Bend / Mobility Age</div>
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
          <div class="metric-label">Bend Tiers (X)</div>
          <div class="metric-subtitle">Clean lateral-flexion tiers</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" style="color:#FF4D6A">${results.redBusts}</div>
          <div class="metric-label">Compensations (Y)</div>
          <div class="metric-subtitle">Fold/stance-rise events</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" id="musc-metric" style="color:${heroColor}">${scores.musculage} yrs</div>
          <div class="metric-label">Mobility Age</div>
          <div class="metric-subtitle">Lower = better lateral flexibility</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${results.peakLeanL.toFixed(1)}°</div>
          <div class="metric-label">Peak Lean Left</div>
          <div class="metric-subtitle">Max trunk tilt angle</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${results.peakLeanR.toFixed(1)}°</div>
          <div class="metric-label">Peak Lean Right</div>
          <div class="metric-subtitle">Max trunk tilt angle</div>
        </div>
      </div>
    </div>

    <!-- L/R bend breakdown -->
    <div class="report-section">
      <h3>Left vs Right Breakdown</h3>
      <div class="leg-cards">
        ${_sideCard('Right', results.rightBends, results.peakLeanR)}
        ${_sideCard('Left',  results.leftBends,  results.peakLeanL)}
      </div>
      ${_asymmetryBanner(asym, asymPct, asymSym, results)}
    </div>

    <!-- Compensation breakdown -->
    <div class="report-section">
      <h3>Compensation Breakdown</h3>
      <div class="pipeline-detail">
        <strong>Forward-fold faults:</strong> ${results.foldFaults} (bending toward camera instead of sideways)<br>
        <strong>Stance-rise faults:</strong> ${results.stanceRiseFaults} (rising out of horse stance)<br>
        <strong>Total compensations:</strong> ${results.redBusts} → priced into red band, not deducted twice<br>
        <strong>Misses:</strong> ${results.misses} (targets not reached within window)
      </div>
    </div>

    <!-- Lean comparison chart -->
    <div class="report-section">
      <h3>Lean Comparison</h3>
      <canvas id="chart-canvas" class="chart-canvas" width="640" height="200"></canvas>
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
      Bend only within a comfortable range; never force the lean.
      <strong>Skip if you have back, hip, or knee pain. Consult a physician before starting.</strong>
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
  if (dispScore)  dispScore.textContent  = Math.round(scores.displayScore);
  if (pDetail)    pDetail.innerHTML      = _pipelineHTML(results, scores, age);
  if (interp)     interp.textContent     = _interpretation(ageDiff);
  if (recTitle)   { recTitle.textContent = _recTitle(scores.displayScore); recTitle.style.color = heroColor; }
  if (recText)    recText.textContent    = _recText(scores.displayScore);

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
    Bend tiers: <strong>${results.greenBusts}/12</strong> → Green band: <strong>${scores.xb}</strong>
    &nbsp;|&nbsp; Compensations: <strong>${results.redBusts}</strong> → Red band: <strong>${scores.yb}</strong><br>
    Pre-conditioned: <strong>${scores.preCondPct.toFixed(1)}%</strong>
    (70% × green band + 30% × red band)<br>
    Age cohort: <strong>${AGE_COHORTS[scores.cohort]}</strong>
    &nbsp;|&nbsp; Age-norm factor: <strong>×${scores.factor}</strong><br>
    Conditioned: <strong>${scores.conditionedPct.toFixed(1)}%</strong>${capped}<br>
    Compensations: priced into red band — not deducted twice (penal = 0)<br>
    Display score: <strong>${Math.round(scores.displayScore)}/100</strong>
    &nbsp;|&nbsp; Mobility Age: <strong>${scores.musculage} yrs</strong>
  `;
}

function _sideCard(sideLabel, bends, peakDeg) {
  return `
    <div class="leg-card">
      <div class="leg-card-header">
        <span class="leg-num">${sideLabel}</span>
        <span class="leg-label">bends</span>
      </div>
      <div class="leg-score" style="color:#22C55E;font-size:32px;">${bends}<span style="font-size:16px;opacity:0.6">/6</span></div>
      <div class="leg-pct" style="color:#A0AEC0;font-size:13px;">tiers reached</div>
      <div class="leg-stats">
        <div class="leg-stat">
          <span class="leg-stat-val green">${bends}</span>
          <span class="leg-stat-lbl">Tiers</span>
        </div>
        <div class="leg-stat">
          <span class="leg-stat-val" style="color:#00E5CC;">${peakDeg.toFixed(1)}°</span>
          <span class="leg-stat-lbl">Peak</span>
        </div>
      </div>
    </div>
  `;
}

function _asymmetryBanner(asym, asymPct, asymSym, results) {
  if (asym != null && asym < 0.10) {
    return `
      <div class="asymmetry-banner" style="background:rgba(34,197,94,0.08);border-color:rgba(34,197,94,0.3);">
        <span class="asym-icon" style="color:#22C55E">✓</span>
        <span><strong>Symmetric lateral flexion.</strong>
        Both sides show similar lean depth — excellent bilateral balance for spinal mobility.</span>
      </div>`;
  }
  const dominant = results.peakLeanL >= results.peakLeanR ? 'left' : 'right';
  const tip = asym != null && asym >= 0.25
    ? ' Consider targeted quadratus-lumborum stretching on the restricted side.'
    : ' Mild asymmetry is common; monitor over time.';
  return `
    <div class="asymmetry-banner">
      <span class="asym-icon">⚖</span>
      <span><strong>Lean asymmetry: ${asymSym} (${asymPct}).</strong>
      Your ${dominant} side shows greater lateral flexion.
      Asymmetry may reflect unilateral spinal tightness, quadratus-lumborum restriction, or scoliotic posture.${tip}</span>
    </div>`;
}

function _drawChart(results) {
  const canvas = document.getElementById('chart-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  const pad = { top: 32, right: 24, bottom: 48, left: 60 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  ctx.fillStyle = '#131A2B';
  ctx.fillRect(0, 0, w, h);

  const maxDeg = Math.max(results.peakLeanL, results.peakLeanR, 30);

  // Y axis grid (degrees)
  for (let deg = 0; deg <= maxDeg; deg += 10) {
    const y = pad.top + plotH - (deg / maxDeg) * plotH;
    ctx.strokeStyle = '#1E2A45';
    ctx.lineWidth   = 1;
    ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(w - pad.right, y); ctx.stroke();
    ctx.fillStyle = '#A0AEC0'; ctx.font = '11px Inter, sans-serif';
    ctx.textAlign = 'right'; ctx.fillText(deg + '°', pad.left - 6, y + 4);
  }

  const bars = [
    { label: 'Right', val: results.peakLeanR, tiers: results.rightBends, color: '#00E5CC' },
    { label: 'Left',  val: results.peakLeanL, tiers: results.leftBends,  color: '#F472B6' },
  ];

  const slotW = plotW / 2;
  const barW  = Math.min(90, slotW * 0.55);

  bars.forEach((bar, i) => {
    const cx   = pad.left + slotW * i + slotW / 2;
    const barH = (bar.val / maxDeg) * plotH;
    const topY = pad.top + plotH - barH;
    const x    = cx - barW / 2;

    if (barH > 0) {
      ctx.fillStyle = bar.color + 'CC';
      ctx.fillRect(x, topY, barW, barH);
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.fillRect(x, topY, barW, 3);
      ctx.fillStyle = '#FFFFFF'; ctx.font = 'bold 13px "Space Grotesk", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(bar.val.toFixed(1) + '°', cx, topY - 8);
    }

    ctx.fillStyle = bar.color; ctx.font = '12px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(bar.tiers + ' tiers', cx, h - pad.bottom + 14);
    ctx.fillStyle = '#A0AEC0'; ctx.font = '11px Inter, sans-serif';
    ctx.fillText(bar.label, cx, h - pad.bottom + 30);
  });

  ctx.save();
  ctx.translate(14, pad.top + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(160,174,192,0.7)'; ctx.font = '11px "Space Grotesk", sans-serif';
  ctx.fillText('Peak lean angle', 0, 0);
  ctx.restore();
}

function _interpretation(ageDiff) {
  if (ageDiff < -5)  return 'Your lateral spinal flexion is tracking younger than your age — excellent trunk mobility!';
  if (ageDiff <= 5)  return 'Your side-bend range is right on track for your age. Keep up the lateral mobility work!';
  if (ageDiff <= 15) return 'Lateral flexion ROM is a little below average. Targeted side-stretches and lateral hip-opener work can help.';
  return 'Side-bend ROM needs attention. Consider working with a physiotherapist on lateral spinal mobility.';
}

function _recTitle(pct) {
  if (pct >= 87.5) return 'Excellent';
  if (pct >= 75)   return 'Good';
  if (pct >= 50)   return 'Adequate';
  if (pct >= 25)   return 'Needs Work';
  return 'See Your Physio';
}

function _recText(pct) {
  if (pct >= 87.5) return 'Outstanding lateral spinal flexibility! Both sides show deep, clean side-bends with minimal compensation. Maintain this with regular quadratus-lumborum and lateral hip-flexor stretching.';
  if (pct >= 75)   return 'Good lateral trunk mobility. To go deeper, focus on side-stretch exercises — standing lateral lunges, triangle pose, and seated side-bends with a resistance band.';
  if (pct >= 50)   return 'Moderate side-bend depth. Daily lateral stretching (doorframe side-stretches, standing lateral lunges, yoga triangle pose) can noticeably improve your ROM over weeks.';
  if (pct >= 25)   return 'Below-average lateral flexion detected. Add spinal mobility and quadratus-lumborum stretches to your routine. If you have back or hip tightness, discuss with your physiotherapist first.';
  return 'Lateral spinal ROM is significantly below average. A clinical assessment of spinal mobility and paraspinal muscle flexibility is recommended before intensive training.';
}

function _renderNoData(container) {
  container.innerHTML = `
    <div class="report-header"><h1>Horse Stance Side Bend — Incomplete</h1></div>
    <div class="report-section">
      <div style="background:rgba(255,77,106,0.1);border:2px solid #FF4D6A;border-radius:16px;
                  padding:28px 24px;text-align:center;">
        <div style="font-size:48px;margin-bottom:10px;">⚠</div>
        <div style="font-family:var(--font-heading);font-size:22px;font-weight:700;color:#FF4D6A;margin-bottom:12px;">No score recorded</div>
        <div style="color:var(--text-muted);font-size:15px;line-height:1.7;">
          Complete the horse-stance calibration and perform at least one side-bend to generate a report.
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
