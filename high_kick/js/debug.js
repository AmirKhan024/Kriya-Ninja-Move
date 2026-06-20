// debug.js — Structured logging + self-test for FA7 High Front Kick
// LOG FORMAT: [HighKick][CATEGORY] message | {data}
// Self-test: runSelfTest() verifies computeCDE against known cases (called once on load).

import { computeCDE } from './scoring.js';

const params = new URLSearchParams(window.location.search);

export const DEBUG_CONFIG = {
  enabled:    params.get('debug') === 'true' || true,
  logPerFrame: params.get('logPerFrame') === 'true',
};

export function debugLog(category, message, data) {
  if (!DEBUG_CONFIG.enabled) return;
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.log('[HighKick][' + category + '] ' + message + dataStr);
}

export function debugError(category, message, data) {
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.error('[ERROR][HighKick][' + category + '] ' + message + dataStr);
}

export function debugWarn(category, message, data) {
  const dataStr = data !== undefined
    ? ' | ' + (typeof data === 'object' ? JSON.stringify(data) : String(data))
    : '';
  console.warn('[WARN][HighKick][' + category + '] ' + message + dataStr);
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
// ============================================================
export function runSelfTest() {
  // [green, red, age, penal, expectedMusculage, expectedDisplayRounded]
  const cases = [
    [24, 0, 35, 0,  33, 100],  // perfect young ROM
    [24, 0, 70, 0,  56, 100],  // age-70 elite
    [ 6, 5, 35, 0,  69,  51],  // limited ROM + lean
    [17, 0, 35, 0,  37,  94],  // mid ROM
  ];

  let allPass = true;
  for (const [g, r, a, p, em, ed] of cases) {
    const c = computeCDE(g, r, a, p);
    const muscOk = c.musculage === em;
    const dispOk = Math.round(c.displayScore) === ed;
    if (!muscOk || !dispOk) {
      allPass = false;
      console.error(
        `[HighKick][SELF-TEST] FAIL g${g} r${r} a${a}: ` +
        `got musc=${c.musculage} disp=${Math.round(c.displayScore)}, ` +
        `want musc=${em} disp=${ed}`
      );
    }
  }

  // Monotonicity: more green = younger musculage; more red = older musculage
  const monoGreen = computeCDE(24, 0, 40, 0).musculage <= computeCDE(12, 0, 40, 0).musculage;
  const monoRed   = computeCDE(24, 0, 40, 0).musculage <= computeCDE(24, 5, 40, 0).musculage;

  if (!monoGreen) { allPass = false; console.error('[HighKick][SELF-TEST] FAIL green monotonicity'); }
  if (!monoRed)   { allPass = false; console.error('[HighKick][SELF-TEST] FAIL red monotonicity'); }

  console.log('[HighKick][SELF-TEST] High Kick self-test complete — ' + (allPass ? 'PASS ✓' : 'FAIL ✗'));
  return allPass;
}
