// debug.js — Structured logging + self-test for NN8 Snake Strike
// LOG FORMAT: [SnakeStrike][CATEGORY] message | {data}
// Self-test: runSelfTest() verifies computeCDE against known cases (called once on load).
// Exports: debugLog, debugError, runSelfTest  (nothing else — import exactly these names)

import { computeCDE } from './scoring.js';

const params = new URLSearchParams(window.location.search);
const _enabled = params.get('debug') === 'true' || true;

export function debugLog(category, message, data) {
  if (!_enabled) return;
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.log('[SnakeStrike][' + category + '] ' + message + dataStr);
}

export function debugError(category, message, data) {
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.error('[ERROR][SnakeStrike][' + category + '] ' + message + dataStr);
}

// ============================================================
// Self-test — verifies computeCDE against corrected spec cases
// Values computed against the Excel 6×5 matrix (NOT the build guide §10 table).
// ============================================================
export function runSelfTest() {
  // [green, red, age, penal, expectedMusculage, expectedDisplayRounded]
  const cases = [
    [18, 0, 30, 0,  29, 100],  // All strikes clean, young
    [18, 0, 70, 0,  56, 100],  // All clean, older
    [14, 1, 45, 0,  47,  96],  // Strong
    [10, 2, 55, 0,  65,  85],  // Mid
    [ 6, 3, 60, 0,  80,  75],  // Slow
    [ 3, 6, 35, 0,  77,  46],  // Poor
  ];

  let allPass = true;
  for (const [g, r, a, p, em, ed] of cases) {
    const c = computeCDE(g, r, a, p);
    const muscOk = c.musculage === em;
    const dispOk = Math.round(c.displayScore) === ed;
    if (!muscOk || !dispOk) {
      allPass = false;
      console.error(
        `[SnakeStrike][SELF-TEST] FAIL g${g} r${r} a${a}: ` +
        `got musc=${c.musculage} disp=${Math.round(c.displayScore)}, ` +
        `want ${em}/${ed}`
      );
    }
  }

  // Green band monotonicity (ceiling 18): rises at 6, 10, 14, 17
  const monoG1 = computeCDE(18, 0, 40, 0).musculage <= computeCDE(10, 0, 40, 0).musculage;
  const monoG2 = computeCDE(14, 0, 40, 0).musculage <= computeCDE(6,  0, 40, 0).musculage;
  // Red band monotonicity: more red events → higher musculage
  const monoR  = computeCDE(18, 0, 40, 0).musculage <= computeCDE(18, 5, 40, 0).musculage;

  if (!monoG1) { allPass = false; console.error('[SnakeStrike][SELF-TEST] FAIL green mono 1'); }
  if (!monoG2) { allPass = false; console.error('[SnakeStrike][SELF-TEST] FAIL green mono 2'); }
  if (!monoR)  { allPass = false; console.error('[SnakeStrike][SELF-TEST] FAIL red mono'); }

  console.log('[NN8] Self-test complete — ' + (allPass ? 'PASS ✓' : 'FAIL ✗'));
  return allPass;
}
