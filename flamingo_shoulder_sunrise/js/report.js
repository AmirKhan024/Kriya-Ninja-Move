// report.js — Report screen for FA6 Flamingo Shoulder Sunrise
// Renders: musculage hero, Gantt bar, per-leg breakdown, asymmetry flag, recommendation

import { calculateScores } from './scoring.js';
import { retakeAssessment, goHome } from './app.js';

export function renderReport(appState) {
  const { user, results } = appState;

  if (!results || results.totalScore === undefined) {
    renderNoDataReport(user);
    return;
  }

  const scores    = calculateScores(results, user.age);
  const container = document.getElementById('report-content');

  const now     = new Date();
  const dateStr = now.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

  // Musculage hero color
  const ageDiff = scores.ageDiff;
  let heroColor;
  if (ageDiff <= 0)       heroColor = '#22C55E';
  else if (ageDiff <= 5)  heroColor = '#00E5CC';
  else if (ageDiff <= 15) heroColor = '#FFB547';
  else                    heroColor = '#FF4D6A';

  // Gantt positions
  const minAge       = Math.floor(user.age * 0.5);
  const maxAge       = Math.ceil(user.age * 2.5);
  const range        = maxAge - minAge;
  const userAgePos   = ((user.age - minAge) / range) * 100;
  const musculagePos = ((Math.max(minAge, Math.min(maxAge, scores.musculage)) - minAge) / range) * 100;

  function pctColor(pct) {
    if (pct >= 76) return '#22C55E';
    if (pct >= 51) return '#3b82f6';
    if (pct >= 26) return '#FFB547';
    return '#FF4D6A';
  }

  // Leg labels
  const leg1Label = 'Leg 1 (' + (results.liftedFirst || 'first') + ' lifted)';
  const leg2Label = 'Leg 2 (' + (results.liftedFirst === 'left' ? 'right' : results.liftedFirst === 'right' ? 'left' : 'second') + ' lifted)';

  container.innerHTML = `
    <div class="report-header">
      <h1>Flamingo Shoulder Sunrise — Assessment</h1>
      <div class="report-meta">
        <span>Age ${user.age}</span> &middot;
        <span>${user.gender}</span> &middot;
        <span>${dateStr} at ${timeStr}</span> &middot;
        <span>${(results.elapsed / 1000).toFixed(0)}s session</span>
      </div>
      ${!scores.plausible ? '<div class="plausibility-warn">⚠ Some data values exceeded expected bounds</div>' : ''}
    </div>

    <!-- Musculage hero & Gantt -->
    <div class="gantt-section">
      <div class="gantt-hero-value" style="color:${heroColor}">${scores.musculage}</div>
      <div class="gantt-hero-label">Your Mobility Age</div>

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
          <div class="gantt-marker-label" style="color:#A0AEC0">Your Age: ${user.age}</div>
        </div>
        <div class="gantt-marker" style="left:${musculagePos}%">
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
      <div class="gantt-interpretation">${scores.interpretation}</div>
    </div>

    <!-- Overall metrics -->
    <div class="report-section">
      <h3>Your Numbers</h3>
      <div class="metrics-grid">
        <div class="metric-card">
          <div class="metric-value">${scores.totalScore}</div>
          <div class="metric-label">Total Score</div>
          <div class="metric-subtitle">Out of 100 — higher is better</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" style="color:${pctColor(scores.leg1Pct)}">${scores.leg1Pct}%</div>
          <div class="metric-label">Leg 1 Score</div>
          <div class="metric-subtitle">${scores.leg1Net}/50 pts</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" style="color:${pctColor(scores.leg2Pct)}">${scores.leg2Pct}%</div>
          <div class="metric-label">Leg 2 Score</div>
          <div class="metric-subtitle">${scores.leg2Net}/50 pts</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" style="color:${heroColor}">${scores.musculage} yrs</div>
          <div class="metric-label">Mobility Age</div>
          <div class="metric-subtitle">Lower than your real age = better</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${Math.min(100, Math.round(scores.conditioned))}/100</div>
          <div class="metric-label">Overall Score</div>
          <div class="metric-subtitle">Age-adjusted performance</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${scores.paaLeftArm}° / ${scores.paaRightArm}°</div>
          <div class="metric-label">Shoulder Reach L / R</div>
          <div class="metric-subtitle">Peak flexion angle per arm</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${scores.symmetryIndex}%</div>
          <div class="metric-label">Symmetry</div>
          <div class="metric-subtitle">L/R difference — lower is better</div>
        </div>
      </div>
    </div>

    <!-- Per-leg breakdown -->
    <div class="report-section">
      <h3>Per-Leg Breakdown</h3>
      <div class="leg-cards">
        ${_renderLegCard(1, leg1Label, scores.leg1Net, scores.leg1Pct, scores.leg1GreenHits, scores.leg1RedPops, pctColor)}
        ${_renderLegCard(2, leg2Label, scores.leg2Net, scores.leg2Pct, scores.leg2GreenHits, scores.leg2RedPops, pctColor)}
      </div>
      ${scores.asymmetryNote ? `
        <div class="asymmetry-banner">
          <span class="asym-icon">⚖</span>
          <span>${scores.asymmetryNote}</span>
        </div>
      ` : ''}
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
        <div class="rec-title" style="color:${heroColor}">${scores.recTitle}</div>
        <div class="rec-text">${scores.recommendation}</div>
      </div>
    </div>

    <!-- Safety note (mandatory, non-dismissable per spec) -->
    <div class="safety-report-note">
      Flamingo Shoulder Sunrise is a <strong>wellness assessment</strong>, not a diagnostic tool.
      Mobility Age is a tracking metric, not a medical result.
      <strong>Clear space around you. Skip if you have ankle or knee injuries.</strong>
      Consult a physician first if unsure.
    </div>

    <div class="report-actions">
      <button id="btn-retake" class="btn btn-secondary">Retake Assessment</button>
      <button id="btn-home" class="btn btn-secondary">Back to Home</button>
      <button id="btn-download" class="btn btn-primary">Save Report</button>
    </div>
  `;

  _drawLegChart(scores);

  document.getElementById('btn-retake').addEventListener('click', retakeAssessment);
  document.getElementById('btn-home').addEventListener('click', goHome);
  document.getElementById('btn-download').addEventListener('click', () => window.print());

  console.log('[Flamingo][REPORT] Rendered');
}

// ============================================================
// Per-leg card HTML
// ============================================================
function _renderLegCard(legNum, legLabel, net, pct, greenHits, redPops, pctColor) {
  const netColor = pctColor(pct);
  return `
    <div class="leg-card">
      <div class="leg-card-header">
        <span class="leg-num">Leg ${legNum}</span>
        <span class="leg-label">${legLabel}</span>
      </div>
      <div class="leg-score" style="color:${netColor}">${net}<span class="leg-score-max">/50</span></div>
      <div class="leg-pct" style="color:${netColor}">${pct}%</div>
      <div class="leg-stats">
        <div class="leg-stat">
          <span class="leg-stat-val green">${greenHits}</span>
          <span class="leg-stat-lbl">Green hits</span>
        </div>
        <div class="leg-stat">
          <span class="leg-stat-val red">${redPops}</span>
          <span class="leg-stat-lbl">Leg drops</span>
        </div>
        <div class="leg-stat">
          <span class="leg-stat-val">${greenHits - redPops > 0 ? greenHits - redPops : 0}</span>
          <span class="leg-stat-lbl">Net hits</span>
        </div>
      </div>
    </div>
  `;
}

// ============================================================
// Leg comparison bar chart
// ============================================================
function _drawLegChart(scores) {
  const canvas = document.getElementById('chart-canvas');
  if (!canvas) return;

  const ctx  = canvas.getContext('2d');
  const w    = canvas.width;
  const h    = canvas.height;
  const pad  = { top: 32, right: 24, bottom: 52, left: 52 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  ctx.fillStyle = '#131A2B';
  ctx.fillRect(0, 0, w, h);

  const toY = (pct) => pad.top + plotH - (pct / 100) * plotH;

  // Grid lines every 25%
  ctx.strokeStyle = '#1E2A45';
  ctx.lineWidth   = 1;
  for (let p = 0; p <= 100; p += 25) {
    const y = toY(p);
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
    ctx.fillStyle    = '#A0AEC0';
    ctx.font         = '11px Inter, sans-serif';
    ctx.textAlign    = 'right';
    ctx.fillText(p + '%', pad.left - 8, y + 4);
  }

  // Y-axis label
  ctx.save();
  ctx.translate(14, pad.top + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(160,174,192,0.7)';
  ctx.font      = '11px "Space Grotesk", sans-serif';
  ctx.fillText('Leg score (%)', 0, 0);
  ctx.restore();

  const bars = [
    { label: 'Leg 1\n(first lifted)', pct: scores.leg1Pct, net: scores.leg1Net, color: '#00E5CC' },
    { label: 'Leg 2\n(second lifted)', pct: scores.leg2Pct, net: scores.leg2Net, color: '#3b82f6' }
  ];

  const slotW = plotW / 2;
  const barW  = Math.min(100, slotW * 0.55);

  bars.forEach((bar, i) => {
    const cx   = pad.left + slotW * i + slotW / 2;
    const topY = toY(bar.pct);
    const barH = (pad.top + plotH) - topY;
    const x    = cx - barW / 2;

    if (barH > 0) {
      ctx.fillStyle = bar.color + 'CC';
      ctx.fillRect(x, topY, barW, barH);

      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(x, topY, barW, 3);

      ctx.fillStyle   = '#FFFFFF';
      ctx.font        = 'bold 14px "Space Grotesk", sans-serif';
      ctx.textAlign   = 'center';
      ctx.fillText(bar.pct + '%', cx, topY - 8);
    }

    ctx.fillStyle = bar.color;
    ctx.font      = '12px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(bar.net + '/50 pts', cx, h - pad.bottom + 16);

    ctx.fillStyle = '#A0AEC0';
    ctx.font      = '11px Inter, sans-serif';
    const lines   = bar.label.split('\n');
    lines.forEach((line, li) => ctx.fillText(line, cx, h - pad.bottom + 30 + li * 14));
  });
}

// ============================================================
// No-data fallback
// ============================================================
function renderNoDataReport(user) {
  const container = document.getElementById('report-content');
  container.innerHTML = `
    <div class="report-header">
      <h1>Flamingo Shoulder Sunrise — Incomplete</h1>
    </div>
    <div class="report-section">
      <div style="background:rgba(255,77,106,0.1);border:2px solid #FF4D6A;border-radius:16px;
                  padding:28px 24px;text-align:center;">
        <div style="font-size:48px;margin-bottom:10px;">⚠</div>
        <div style="font-family:var(--font-heading);font-size:22px;font-weight:700;
                    color:#FF4D6A;margin-bottom:12px;">No score recorded</div>
        <div style="color:var(--text-muted);font-size:15px;line-height:1.7;">
          Make sure your full body is visible and that you complete at least some reps on each leg.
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
