// report.js — Report screen for NN6 Fish Tap
// Renders: musculage hero, Gantt bar, metric cards, window chart, recommendations

import { calculateScores } from './scoring.js';
import { retakeAssessment, goHome } from './app.js';

export function renderReport(appState) {
  const { user, results } = appState;

  // Guard: no data
  if (!results || results.totalPoints === undefined) {
    renderNoDataReport(user);
    return;
  }

  const scores = calculateScores(results, user.age);
  const container = document.getElementById('report-content');

  const now     = new Date();
  const dateStr = now.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

  // Musculage hero color
  const ageDiff = scores.ageDiff;
  let heroColor;
  if (ageDiff <= 0)        heroColor = '#22C55E';
  else if (ageDiff <= 5)   heroColor = '#00E5CC';
  else if (ageDiff <= 15)  heroColor = '#FFB547';
  else                     heroColor = '#FF4D6A';

  // Gantt bar positions
  const minAge = Math.floor(user.age * 0.5);
  const maxAge = Math.ceil(user.age * 2.5);
  const range  = maxAge - minAge;
  const userAgePos   = ((user.age - minAge) / range) * 100;
  const musculagePos = ((Math.max(minAge, Math.min(maxAge, scores.musculage)) - minAge) / range) * 100;

  // Score color helper
  function pctColor(pct) {
    if (pct >= 76) return '#22C55E';
    if (pct >= 51) return '#3b82f6';
    if (pct >= 26) return '#FFB547';
    return '#FF4D6A';
  }

  container.innerHTML = `
    <div class="report-header">
      <h1>Fish Tap — Reflex Assessment</h1>
      <div class="report-meta">
        <span>Age ${user.age}</span> &middot;
        <span>${user.gender}</span> &middot;
        <span>${dateStr} at ${timeStr}</span> &middot;
        <span>${(results.elapsed / 1000).toFixed(0)}s session</span>
      </div>
      ${!scores.plausible ? '<div style="color:#FFB547;font-size:12px;margin-top:4px;">⚠ Some data values exceeded expected bounds</div>' : ''}
    </div>

    <!-- Musculage hero & Gantt -->
    <div class="gantt-section">
      <div class="gantt-hero-value" style="color:${heroColor}">${scores.musculage}</div>
      <div class="gantt-hero-label">Your Reflex Age</div>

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
      <div class="gantt-interpretation">${scores.interpretation}</div>
    </div>

    <!-- Metric cards -->
    <div class="report-section">
      <h3>Your Numbers</h3>
      <div class="metrics-grid">
        <div class="metric-card">
          <div class="metric-value">${Math.round(scores.totalPoints)}</div>
          <div class="metric-label">Total Score</div>
          <div class="metric-subtitle">Out of 100 — higher is better</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${results.hits}</div>
          <div class="metric-label">Fish Tapped</div>
          <div class="metric-subtitle">Out of ${(results.spawnedW1 ?? 0) + (results.spawnedW2 ?? 0) + (results.spawnedW3 ?? 0)} fish shown</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${results.misses}</div>
          <div class="metric-label">Fish Missed</div>
          <div class="metric-subtitle">Swam off before tap</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" style="color:${heroColor}">${scores.musculage} yrs</div>
          <div class="metric-label">Reflex Age</div>
          <div class="metric-subtitle">At or below your real age = strong reflexes for your age</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${Math.min(100, Math.round(scores.conditioned))}/100</div>
          <div class="metric-label">Overall Score</div>
          <div class="metric-subtitle">Age-adjusted reflex performance</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${Math.round(scores.rcs)}</div>
          <div class="metric-label">Reflex Capacity</div>
          <div class="metric-subtitle">Weighted points score (RCS)</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${Math.round(scores.sri)}%</div>
          <div class="metric-label">W3 Sustain</div>
          <div class="metric-subtitle">Dense-window hit rate</div>
        </div>
      </div>
    </div>

    <!-- Window breakdown -->
    <div class="report-section">
      <h3>Window Breakdown</h3>
      <div class="metrics-grid">
        <div class="metric-card">
          <div class="metric-value" style="color:${pctColor(scores.w1Pct)}">${scores.w1Pct}%</div>
          <div class="metric-label">Window 1 (0–10s)</div>
          <div class="metric-subtitle">${results.w1Taps}/${results.spawnedW1 ?? 10} fish · ${scores.w1Points} pts · 1pt each</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" style="color:${pctColor(scores.w2Pct)}">${scores.w2Pct}%</div>
          <div class="metric-label">Window 2 (10–20s)</div>
          <div class="metric-subtitle">${results.w2Taps}/${results.spawnedW2 ?? 20} fish · ${scores.w2Points} pts · 1.5pts each</div>
        </div>
        <div class="metric-card">
          <div class="metric-value" style="color:${pctColor(scores.w3Pct)}">${scores.w3Pct}%</div>
          <div class="metric-label">Window 3 (20–30s)</div>
          <div class="metric-subtitle">${results.w3Taps}/${results.spawnedW3 ?? 30} fish · ${scores.w3Points} pts · 2pts each</div>
        </div>
      </div>
    </div>

    <!-- Chart -->
    <div class="report-section">
      <h3>Score by Window</h3>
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

    <!-- Safety note -->
    <div style="margin-bottom: 24px; background: rgba(239,68,68,0.08); border: 1px solid rgba(239,68,68,0.15);
                border-radius: 10px; padding: 12px 16px; color: #A0AEC0; font-size: 13px; line-height: 1.6;">
      Fish Tap is a <strong style="color:#fff">wellness assessment</strong>, not a diagnostic tool.
      Reflex Age is a tracking metric, not a medical result. Avoid if you have active pain.
      Consult a physician first if unsure.
    </div>

    <div class="report-actions">
      <button id="btn-retake" class="btn btn-secondary">Retake Assessment</button>
      <button id="btn-home" class="btn btn-secondary">Back to Home</button>
      <button id="btn-download" class="btn btn-primary">Save Report</button>
    </div>
  `;

  drawWindowChart(scores, results);

  document.getElementById('btn-retake').addEventListener('click', retakeAssessment);
  document.getElementById('btn-home').addEventListener('click', goHome);
  document.getElementById('btn-download').addEventListener('click', () => window.print());

  console.log('[FishTap][REPORT] Rendered');
}

// ============================================================
// Window performance bar chart
// ============================================================
function drawWindowChart(scores, results) {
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

  // Y axis: 0–100% (percentage of window max)
  const toY = (pct) => pad.top + plotH - (pct / 100) * plotH;

  // Grid lines every 25%
  ctx.strokeStyle = '#1E2A45';
  ctx.lineWidth = 1;
  for (let p = 0; p <= 100; p += 25) {
    const y = toY(p);
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
    ctx.fillStyle = '#A0AEC0';
    ctx.font = '11px Inter, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(p + '%', pad.left - 8, y + 4);
  }

  // Y axis title
  ctx.save();
  ctx.translate(14, pad.top + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(160,174,192,0.7)';
  ctx.font = '11px "Space Grotesk", sans-serif';
  ctx.fillText('Window score (%)', 0, 0);
  ctx.restore();

  const windows = [
    { label: 'W1\n0–10s', pct: scores.w1Pct, pts: scores.w1Points, max: 10, color: '#00E5CC' },
    { label: 'W2\n10–20s', pct: scores.w2Pct, pts: scores.w2Points, max: 30, color: '#3b82f6' },
    { label: 'W3\n20–30s', pct: scores.w3Pct, pts: scores.w3Points, max: 60, color: '#FFB547' }
  ];

  const slotW = plotW / 3;
  const barW  = Math.min(72, slotW * 0.6);

  windows.forEach((win, i) => {
    const cx    = pad.left + slotW * i + slotW / 2;
    const topY  = toY(win.pct);
    const barH  = (pad.top + plotH) - topY;
    const x     = cx - barW / 2;

    if (barH > 0) {
      ctx.fillStyle   = win.color + 'CC';
      ctx.fillRect(x, topY, barW, barH);

      // Bright top edge
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(x, topY, barW, 3);

      // Value label above bar
      ctx.fillStyle   = '#FFFFFF';
      ctx.font        = 'bold 14px "Space Grotesk", sans-serif';
      ctx.textAlign   = 'center';
      ctx.fillText(win.pct + '%', cx, topY - 8);
    }

    // Points label below bar
    ctx.fillStyle = win.color;
    ctx.font      = '12px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(win.pts + '/' + win.max + 'pts', cx, h - pad.bottom + 16);

    // Window label
    ctx.fillStyle = '#A0AEC0';
    ctx.font      = '11px Inter, sans-serif';
    const lines   = win.label.split('\n');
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
      <h1>Fish Tap — Incomplete</h1>
    </div>
    <div class="report-section">
      <div style="background:rgba(255,77,106,0.1);border:2px solid #FF4D6A;border-radius:16px;
                  padding:28px 24px;text-align:center;">
        <div style="font-size:48px;margin-bottom:10px;">⚠</div>
        <div style="font-family:var(--font-heading);font-size:22px;font-weight:700;
                    color:#FF4D6A;margin-bottom:12px;">No score recorded</div>
        <div style="color:var(--text-muted);font-size:15px;line-height:1.7;">
          Make sure your hands are clearly visible and tap the fish as they swim past.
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
