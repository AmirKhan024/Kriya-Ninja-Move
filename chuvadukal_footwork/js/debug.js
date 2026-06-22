// debug.js — Structured logging + self-test for NN7 Chuvadukal Footwork
// LOG FORMAT: [Chuvadukal][CATEGORY] message | {data}
// Self-test: runSelfTest() verifies computeCDE against known cases (called once on load).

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
  console.log('[Chuvadukal][' + category + '] ' + message + dataStr);
}

export function debugError(category, message, data) {
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.error('[ERROR][Chuvadukal][' + category + '] ' + message + dataStr);
}

export function debugWarn(category, message, data) {
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.warn('[WARN][Chuvadukal][' + category + '] ' + message + dataStr);
}

// ============================================================
// Self-test — verifies scoring pipeline against corrected NN7 cases
// Values computed against the Excel 6×5 matrix (NOT the build-guide §12 table)
// ============================================================
export function runSelfTest() {
  // [green, red, age, penal, expectedMusculage, expectedDisplayRounded]
  const cases = [
    [24, 0, 30, 0,  29, 100],   // All hit — Excel gives 29, not §19's 30
    [24, 0, 70, 0,  56, 100],   // All hit older — Excel gives 56, not §19's 58
    [18, 1, 45, 0,  47,  96],   // Strong
    [12, 2, 55, 0,  65,  85],   // Mid — Excel gives 65, not §19's 68
    [ 6, 3, 60, 0,  80,  75],   // Slow
    [ 3, 6, 35, 0,  77,  46],   // Poor — Excel gives 77, not §19's 65
  ];

  let allPass = true;
  for (const [g, r, a, p, em, ed] of cases) {
    const c      = computeCDE(g, r, a, p);
    const muscOk = c.musculage === em;
    const dispOk = Math.round(c.displayScore) === ed;
    if (!muscOk || !dispOk) {
      allPass = false;
      console.error(
        `[Chuvadukal][SELF-TEST] FAIL g${g} r${r} a${a}: ` +
        `got musc=${c.musculage} disp=${Math.round(c.displayScore)}, ` +
        `want musc=${em} disp=${ed}`
      );
    }
  }

  // Green band monotonicity (ceiling 24): rises at 6, 12, 17, 22
  const mono1 = computeCDE(24, 0, 40, 0).musculage <= computeCDE(12, 0, 40, 0).musculage;
  const mono2 = computeCDE(17, 0, 40, 0).musculage <= computeCDE(6,  0, 40, 0).musculage;

  // Red band monotonicity: more traps → higher musculage
  const mono3 = computeCDE(24, 0, 40, 0).musculage <= computeCDE(24, 5, 40, 0).musculage;

  if (!mono1) { allPass = false; console.error('[Chuvadukal][SELF-TEST] FAIL green mono (24 vs 12)'); }
  if (!mono2) { allPass = false; console.error('[Chuvadukal][SELF-TEST] FAIL green mono (17 vs 6)');  }
  if (!mono3) { allPass = false; console.error('[Chuvadukal][SELF-TEST] FAIL red mono');               }

  console.log('[NN7] Self-test complete — ' + (allPass ? 'PASS ✓' : 'FAIL ✗'));
  return allPass;
}
