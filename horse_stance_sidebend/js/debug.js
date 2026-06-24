// debug.js — Structured logging + self-test for FA8 Horse Stance Side Bend
// Exports: debugLog, debugError, runSelfTest (only these three)

import { computeCDE } from './scoring.js';

export function debugLog(category, message, data) {
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.log('[FA8][' + category + '] ' + message + dataStr);
}

export function debugError(category, message, data) {
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.error('[ERROR][FA8][' + category + '] ' + message + dataStr);
}

// ============================================================
// Self-test — verifies scoring pipeline against Excel 6×5 matrix
// Expected values computed against high_kick/js/scoring.js (NOT §10 or §17 of build guide)
// ============================================================
export function runSelfTest() {
  // [green, red, age, penal, expectedMusculage, expectedDisplayRounded]
  const cases = [
    [12, 0, 30, 0,  29, 100],  // full bend young    — Excel gives 29, not §17's 30
    [12, 0, 70, 0,  56, 100],  // full bend older     — Excel gives 56, not §17's 58
    [ 9, 1, 45, 0,  47,  96],  // good
    [ 6, 2, 55, 0,  65,  85],  // mid                — Excel gives 65, not §17's 68
    [ 3, 3, 60, 0,  80,  75],  // limited
    [ 2, 6, 35, 0,  77,  46],  // poor               — Excel gives 77, not §17's 65
  ];

  let allPass = true;

  for (const [g, r, a, p, em, ed] of cases) {
    const c = computeCDE(g, r, a, p);
    const muscOk = c.musculage === em;
    const dispOk = Math.round(c.displayScore) === ed;
    console.assert(
      muscOk && dispOk,
      '[FA8][SELF-TEST] FAIL g' + g + ' r' + r + ' a' + a +
      ': got musc=' + c.musculage + ' disp=' + Math.round(c.displayScore) +
      ', want musc=' + em + ' disp=' + ed
    );
    if (!muscOk || !dispOk) allPass = false;
  }

  // Green band monotonicity (ceiling 12): more green → younger musculage
  const monoG1 = computeCDE(12, 0, 40, 0).musculage <= computeCDE(6, 0, 40, 0).musculage;
  const monoG2 = computeCDE(9,  0, 40, 0).musculage <= computeCDE(3, 0, 40, 0).musculage;
  const monoR  = computeCDE(12, 0, 40, 0).musculage <= computeCDE(12, 5, 40, 0).musculage;

  console.assert(monoG1, '[FA8][SELF-TEST] FAIL green mono');
  console.assert(monoG2, '[FA8][SELF-TEST] FAIL green mono 2');
  console.assert(monoR,  '[FA8][SELF-TEST] FAIL red mono');

  if (!monoG1 || !monoG2 || !monoR) allPass = false;

  console.log('[FA8] Self-test complete — ' + (allPass ? 'PASS ✓' : 'FAIL ✗'));
  return allPass;
}
