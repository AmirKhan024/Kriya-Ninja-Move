// report.js — Report screen for FA7 High Front Kick
// Full pipeline: computeCDE → musculage hero + Gantt + pipeline detail
// ROM peak-reach per leg + L/R asymmetry + age slider (live recompute)

import { computeCDE, AGE_COHORTS } from './scoring.js';
import { retakeAssessment, goHome } from './app.js';

const TIER_LABELS = ['Waist', 'Chest', 'Shoulder', 'Head'];

export function renderReport(appState) {
  const { user, results } = appState;
  const container = document.getElementById('report-content');

  if (!results || results.greenBusts === undefined) {
    _renderNoData(container);
    return;
  }

  _render(container, user, results, user.age);

  // Age slider
  const slider = document.getElementById('age-slider');
  const sliderVal = document.getElementById('age-slider-val');
  if (slider && sliderVal) {
    slider.addEventListener('input', () => {
      const age = parseInt(slider.value);
      sliderVal.textContent = age;
      _updatePipeline(results, age);
    });
  }

  // Buttons
  document.getElementById('btn-retake').addEventListener('click', retakeAssessment);
  document.getElementById('btn-home').addEventListener('click', goHome);
  document.getElementById('btn-download').addEventListener('click', () => window.print());
}

function _render(container, user, results, age) {
  const scores = computeCDE(results.greenBusts, results.redBusts, age, 0);
  const now    = new Date();
  const dateStr = now.toLocaleDateString('en-US', { year:'numeric', month:'long', day:'numeric' });
  const timeStr = now.toLocaleTimeString('en-US', { hour:'2-digit', minute:'2-digit' });

  // Musculage hero color
  const ageDiff = scores.musculage - age;
  const heroColor = ageDiff <= 0 ? '#22C55E' : ageDiff <= 5 ? '#00E5CC' : ageDiff <= 15 ? '#FFB547' : '#FF4D6A';

  // Gantt positions
  const minAge       = Math.floor(age * 0.5);
  const maxAge       = Math.ceil(age * 2.5);
  const range        = maxAge - minAge;
  const userAgePos   = ((age - minAge) / range) * 100;
  const musAgePos    = ((Math.max(minAge, Math.min(maxAge, scores.musculage)) - minAge) / range) * 100;

  // ROM peak-reach labels
  const p0 = results.leg1PeakTier >= 0 ? TIER_LABELS[results.leg1PeakTier] : 'None';
  const p1 = results.leg2PeakTier >= 0 ? TIER_LABELS[results.leg2PeakTier] : 'None';
  const asymTiers = results.asymmetryTiers ?? Math.abs((results.leg1PeakTier ?? -1) - (results.leg2PeakTier ?? -1));
  const asymLabel = asymTiers === 0 ? 'Symmetric' : asymTiers + ' tier' + (asymTiers > 1 ? 's' : '');

  // Interpretation
  const interpretation = _interpretation(ageDiff);
  const recTitle       = _recTitle(scores.displayScore);
  const recText        = _recText(scores.displayScore);

  container.innerHTML = `
    <div class="report-header">
      <h1>High Front Kick — Assessment Report</h1>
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
      <div class="gantt-hero-label">Your Mobility Age (hip flexion ROM)</div>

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
          <div class="metric-value" style="color:#22C55E">${results.greenBusts}<span style="font-size:14px;opacity:0.6">/24</span></div>
          <div class="metric-label">Orb Busts (X)</div>
          <div class="metric-subtitle">Clinical ROM count</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" style="color:#FF4D6A">${results.redBusts}</div>
          <div class="metric-label">Lean Penalties (Y)</div>
          <div class="metric-subtitle">Trunk-lean events detected</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" id="musc-metric" style="color:${heroColor}">${scores.musculage} yrs</div>
          <div class="metric-label">Mobility Age</div>
          <div class="metric-subtitle">Lower than real age = better</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${p0}</div>
          <div class="metric-label">Leg 1 Peak Reach</div>
          <div class="metric-subtitle">Highest orb burst</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${p1}</div>
          <div class="metric-label">Leg 2 Peak Reach</div>
          <div class="metric-subtitle">Highest orb burst</div>
        </div>
      </div>
    </div>

    <!-- Per-leg breakdown -->
    <div class="report-section">
      <h3>Per-Leg Breakdown</h3>
      <div class="leg-cards">
        ${_legCard(1, p0, results.leg1Green, results.leg1Red)}
        ${_legCard(2, p1, results.leg2Green, results.leg2Red)}
      </div>
      ${asymTiers > 0 ? `
        <div class="asymmetry-banner">
          <span class="asym-icon">⚖</span>
          <span><strong>L/R asymmetry: ${asymLabel}.</strong>
          One side reaches higher — this may reflect unilateral hip flexor restriction or dominant-side adaptation.
          Consider targeted single-leg stretch work on the weaker side.</span>
        </div>
      ` : `
        <div class="asymmetry-banner" style="background:rgba(34,197,94,0.08);border-color:rgba(34,197,94,0.3);">
          <span class="asym-icon" style="color:#22C55E">✓</span>
          <span><strong>Symmetric peak reach on both legs.</strong> Even hip flexion ROM across sides — excellent bilateral balance.</span>
        </div>
      `}
    </div>

    <!-- Chart -->
    <div class="report-section">
      <h3>Leg Comparison</h3>
      <canvas id="chart-canvas" class="chart-canvas" width="640" height="240"></canvas>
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
      High Front Kick is a <strong>wellness assessment</strong>, not a diagnostic tool.
      Mobility Age is a tracking metric, not a medical result.
      <strong>Skip if you have hip, knee, or back pain or injury. Consult a physician before starting.</strong>
      Clear space around you to avoid injury during kicking.
    </div>

    <div class="report-actions">
      <button id="btn-retake" class="btn btn-secondary">Retake Assessment</button>
      <button id="btn-home" class="btn btn-secondary">Back to Home</button>
      <button id="btn-download" class="btn btn-primary">Save Report</button>
    </div>
  `;

  _drawChart(results);
}

// Live-update pipeline section when age slider changes
function _updatePipeline(results, age) {
  const scores = computeCDE(results.greenBusts, results.redBusts, age, 0);
  const ageDiff = scores.musculage - age;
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

  // Update Gantt marker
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
  const capped = scores.conditionedPct > 100 ? ` (capped to 100 for display)` : '';
  return `
    Orb busts: <strong>${results.greenBusts}/24</strong> → Green band: <strong>${scores.xb}</strong>
    &nbsp;|&nbsp; Lean penalties: <strong>${results.redBusts}</strong> → Red band: <strong>${scores.yb}</strong><br>
    Pre-conditioned: <strong>${scores.preCondPct.toFixed(1)}%</strong>
    (70% × green band + 30% × red band)<br>
    Age cohort: <strong>${AGE_COHORTS[scores.cohort]}</strong>
    &nbsp;|&nbsp; Age-norm factor: <strong>×${scores.factor}</strong><br>
    Conditioned: <strong>${scores.conditionedPct.toFixed(1)}%</strong>${capped}<br>
    Lean penalties: priced into red band — not deducted twice (penal = 0)<br>
    Display score: <strong>${Math.round(scores.displayScore)}/100</strong>
    &nbsp;|&nbsp; Mobility Age: <strong>${scores.musculage} yrs</strong>
  `;
}

function _legCard(legNum, peakLabel, g, r) {
  return `
    <div class="leg-card">
      <div class="leg-card-header">
        <span class="leg-num">Leg ${legNum}</span>
        <span class="leg-label">peak reach</span>
      </div>
      <div class="leg-score" style="color:#22C55E;font-size:28px;">${peakLabel}</div>
      <div class="leg-pct" style="color:#A0AEC0;font-size:13px;">highest orb burst</div>
      <div class="leg-stats">
        <div class="leg-stat">
          <span class="leg-stat-val green">${g}</span>
          <span class="leg-stat-lbl">Orbs</span>
        </div>
        <div class="leg-stat">
          <span class="leg-stat-val red">${r}</span>
          <span class="leg-stat-lbl">Leans</span>
        </div>
      </div>
    </div>
  `;
}

function _drawChart(results) {
  const canvas = document.getElementById('chart-canvas');
  if (!canvas) return;
  const ctx  = canvas.getContext('2d');
  const w    = canvas.width, h = canvas.height;
  const pad  = { top:32, right:24, bottom:52, left:60 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top  - pad.bottom;

  ctx.fillStyle = '#131A2B';
  ctx.fillRect(0, 0, w, h);

  // 4 tiers Y axis (0=waist to 3=head)
  const tierH = plotH / 4;
  for (let t = 0; t <= 4; t++) {
    const y = pad.top + plotH - t * tierH;
    ctx.strokeStyle = '#1E2A45';
    ctx.lineWidth   = 1;
    ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(w - pad.right, y); ctx.stroke();
    const lbl = t === 0 ? 'None' : TIER_LABELS[t - 1];
    ctx.fillStyle = '#A0AEC0'; ctx.font = '11px Inter, sans-serif';
    ctx.textAlign = 'right'; ctx.fillText(lbl, pad.left - 8, y + 4);
  }

  const bars = [
    { label: 'Leg 1', peak: results.leg1PeakTier, g: results.leg1Green, color: '#00E5CC' },
    { label: 'Leg 2', peak: results.leg2PeakTier, g: results.leg2Green, color: '#3b82f6' },
  ];

  const slotW = plotW / 2;
  const barW  = Math.min(90, slotW * 0.55);

  bars.forEach((bar, i) => {
    const peak  = bar.peak + 1;  // shift: -1=None→0, 0=Waist→1, ...
    const cx    = pad.left + slotW * i + slotW / 2;
    const topY  = pad.top + plotH - Math.max(0, peak) * tierH;
    const barH  = (pad.top + plotH) - topY;
    const x     = cx - barW / 2;

    if (barH > 0) {
      ctx.fillStyle = bar.color + 'CC';
      ctx.fillRect(x, topY, barW, barH);
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.fillRect(x, topY, barW, 3);
      ctx.fillStyle = '#FFFFFF'; ctx.font = 'bold 14px "Space Grotesk", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(bar.peak >= 0 ? TIER_LABELS[bar.peak] : 'None', cx, topY - 8);
    }

    ctx.fillStyle = bar.color; ctx.font = '12px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(bar.g + ' orbs', cx, h - pad.bottom + 16);
    ctx.fillStyle = '#A0AEC0'; ctx.font = '11px Inter, sans-serif';
    ctx.fillText(bar.label, cx, h - pad.bottom + 32);
  });

  // Y-axis label
  ctx.save();
  ctx.translate(14, pad.top + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(160,174,192,0.7)'; ctx.font = '11px "Space Grotesk", sans-serif';
  ctx.fillText('Peak tier reached', 0, 0);
  ctx.restore();
}

function _interpretation(ageDiff) {
  if (ageDiff < -5)  return 'Your hip flexion range is tracking younger than your age — excellent functional kick height!';
  if (ageDiff <= 5)  return 'Your kick range is right on track for your age. Keep up the hip flexibility work!';
  if (ageDiff <= 15) return 'Hip flexion ROM is a little below average for your age. Targeted hip flexor and hamstring stretches can help.';
  return 'Hip kick height needs attention. Consider working with a physiotherapist on hip flexion range and mobility.';
}

function _recTitle(pct) {
  if (pct >= 87.5) return 'Excellent';
  if (pct >= 75)   return 'Good';
  if (pct >= 50)   return 'Adequate';
  if (pct >= 25)   return 'Needs Work';
  return 'See Your Physio';
}

function _recText(pct) {
  if (pct >= 87.5) return 'Outstanding hip flexion ROM! Both legs showed high kick consistency with minimal trunk compensation. Maintain this with regular hip flexor stretching and dynamic kick drills.';
  if (pct >= 75)   return 'Good hip kick height. You performed well on both legs. To push higher, focus on hip flexor lengthening and hamstring flexibility through full range of motion.';
  if (pct >= 50)   return 'Moderate kick height. Daily hip flexor stretches (lunges, leg swings, yoga hip openers) and progressive kick training can noticeably improve your ROM and reduce compensation lean.';
  if (pct >= 25)   return 'Below-average hip kick height detected. Add hip mobility and flexibility exercises to your routine. If you have hip or lower-back tightness, discuss it with your physiotherapist first.';
  return 'Hip flexion ROM is significantly below average. A clinical assessment of hip mobility and flexor strength is recommended before intensive training.';
}

function _renderNoData(container) {
  container.innerHTML = `
    <div class="report-header"><h1>High Front Kick — Incomplete</h1></div>
    <div class="report-section">
      <div style="background:rgba(255,77,106,0.1);border:2px solid #FF4D6A;border-radius:16px;
                  padding:28px 24px;text-align:center;">
        <div style="font-size:48px;margin-bottom:10px;">⚠</div>
        <div style="font-family:var(--font-heading);font-size:22px;font-weight:700;color:#FF4D6A;margin-bottom:12px;">No score recorded</div>
        <div style="color:var(--text-muted);font-size:15px;line-height:1.7;">
          Make sure your full body is visible and complete at least one kick on each leg.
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
