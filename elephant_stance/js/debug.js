// debug.js — Structured logging + self-test for KS4 Elephant Stance
// LOG FORMAT: [ElephantStance][CATEGORY] message | {data}
// Self-test: runSelfTest() verifies computeCDE against the Excel 6×5 matrix (called once on load).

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
  console.log('[ElephantStance][' + category + '] ' + message + dataStr);
}

export function debugError(category, message, data) {
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.error('[ERROR][ElephantStance][' + category + '] ' + message + dataStr);
}

export function debugWarn(category, message, data) {
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.warn('[WARN][ElephantStance][' + category + '] ' + message + dataStr);
}

export function guardNaN(value, fallback, label, context) {
  if (typeof value !== 'number' || isNaN(value) || !isFinite(value)) {
    debugError('MATH', 'NaN/Infinity in ' + label, { value: String(value), fallback, context: context || 'none' });
    return fallback;
  }
  return value;
}

// ============================================================
// Self-test — verifies the scoring pipeline against spec cases
// Values computed against the Excel 6×5 matrix (not the build guide §12 table).
// ============================================================
export function runSelfTest() {
  // [green, red, age, penal,  expectedMusculage, expectedDisplay]
  const cases = [
    [9, 0, 30, 0,  29, 100],   // Perfect deep clean
    [9, 0, 68, 0,  57, 100],   // Perfect older
    [7, 1, 45, 0,  47,  95],   // Good
    [5, 2, 55, 0,  65,  85],   // Mid depth + one cave
    [3, 4, 60, 0,  80,  74],   // Shallow + faults
    [1, 7, 35, 0,  77,  45],   // Poor
  ];

  let allPass = true;
  for (const [g, r, a, p, em, ed] of cases) {
    const c = computeCDE(g, r, a, p);
    const muscOk = c.musculage === em;
    const dispOk = Math.round(c.displayScore) === ed;
    if (!muscOk || !dispOk) {
      allPass = false;
      console.error(
        '[KS4][SELF-TEST] FAIL g' + g + ' r' + r + ' a' + a + ': ' +
        'got musc=' + c.musculage + ' disp=' + Math.round(c.displayScore) + ', ' +
        'want musc=' + em + ' disp=' + ed
      );
    }
  }

  // Green band monotonicity (ceiling 9): more green = younger musculage
  console.assert(computeCDE(9,0,40,0).musculage <= computeCDE(5,0,40,0).musculage, '[KS4] FAIL green mono 9vs5');
  console.assert(computeCDE(7,0,40,0).musculage <= computeCDE(3,0,40,0).musculage, '[KS4] FAIL green mono 7vs3');

  // Red band: more faults → higher (older) musculage
  console.assert(computeCDE(9,0,40,0).musculage <= computeCDE(9,5,40,0).musculage, '[KS4] FAIL red mono');

  console.log('[KS4] Self-test complete — ' + (allPass ? 'PASS ✓' : 'FAIL ✗ (check display score rounding)'));
  return allPass;
}
