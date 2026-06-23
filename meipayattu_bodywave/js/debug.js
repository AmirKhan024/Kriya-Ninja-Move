// debug.js — Structured logging + self-test for KS5 Meipayattu
// Self-test cases verified against Excel 6×5 matrix (NOT the §11 build-guide table).

import { computeCDE } from './scoring.js';

const params = new URLSearchParams(window.location.search);

export const DEBUG_CONFIG = {
  enabled:     params.get('debug') === 'true' || true,
  logPerFrame: params.get('logPerFrame') === 'true',
};

export function debugLog(category, message, data) {
  if (!DEBUG_CONFIG.enabled) return;
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.log('[KS5][' + category + '] ' + message + dataStr);
}

export function debugError(category, message, data) {
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.error('[ERROR][KS5][' + category + '] ' + message + dataStr);
}

export function debugWarn(category, message, data) {
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.warn('[WARN][KS5][' + category + '] ' + message + dataStr);
}

// ============================================================
// Self-test — verifies KS5 scoring against Excel 6×5 matrix
// Values below computed against high_kick/scoring.js (NOT §11/§18 of the build guide).
// ============================================================
export function runSelfTest() {
  // [green, red, age, penal, expectedMusculage, expectedDisplayRounded]
  // All verified by hand against the 6×5 AGE_NORM_MATRIX in scoring.js.
  const cases = [
    [15, 0, 30, 0,  29, 100],   // Perfect wave young   : xb=4 yb=4 pre=100% row0 col0 ×1.05 → 105% → disp=100 musc=round(30/1.05)=29
    [15, 0, 68, 0,  57, 100],   // Perfect wave older   : xb=4 yb=4 pre=100% row0 col3 ×1.20 → 120% → disp=100 musc=round(68/1.20)=57
    [11, 1, 45, 0,  47,  96],   // Good                 : xb=3 yb=3 pre=91%  row1 col1 ×1.05 → 95.55% → disp=96 musc=round(45/0.9555)=47
    [ 8, 2, 55, 0,  65,  85],   // Mid                  : xb=2 yb=2 pre=81%  row2 col2 ×1.05 → 85.05% → disp=85 musc=round(55/0.8505)=65
    [ 4, 3, 60, 0,  80,  75],   // Choppy               : xb=1 yb=1 pre=71%  row3 col3 ×1.05 → 74.55% → disp=75 musc=round(60/0.7455)=80
    [ 2, 6, 35, 0,  77,  46],   // Poor                 : xb=0 yb=0 pre=61%  row4 col0 ×0.75 → 45.75% → disp=46 musc=round(35/0.4575)=77
  ];

  let allPass = true;
  for (const [g, r, a, p, em, ed] of cases) {
    const c = computeCDE(g, r, a, p);
    const muscOk = c.musculage === em;
    const dispOk = Math.round(c.displayScore) === ed;
    if (!muscOk || !dispOk) {
      allPass = false;
      console.error(
        '[KS5][SELF-TEST] FAIL g' + g + ' r' + r + ' a' + a + ': ' +
        'got musc=' + c.musculage + ' disp=' + Math.round(c.displayScore) + ', ' +
        'want musc=' + em + ' disp=' + ed
      );
    }
  }

  // Green band monotonicity: more zones → younger musculage
  const monoGreen1 = computeCDE(15, 0, 40, 0).musculage <= computeCDE(8, 0, 40, 0).musculage;
  const monoGreen2 = computeCDE(11, 0, 40, 0).musculage <= computeCDE(4, 0, 40, 0).musculage;
  // Red band monotonicity: more breaks → older musculage
  const monoRed    = computeCDE(15, 0, 40, 0).musculage <= computeCDE(15, 5, 40, 0).musculage;

  if (!monoGreen1) { allPass = false; console.error('[KS5][SELF-TEST] FAIL green mono 1'); }
  if (!monoGreen2) { allPass = false; console.error('[KS5][SELF-TEST] FAIL green mono 2'); }
  if (!monoRed)    { allPass = false; console.error('[KS5][SELF-TEST] FAIL red mono'); }

  console.log('[KS5][SELF-TEST] KS5 self-test complete — ' + (allPass ? 'PASS ✓' : 'FAIL ✗'));
  return allPass;
}
