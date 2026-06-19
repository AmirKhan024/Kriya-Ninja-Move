// debug.js — Self-test + dev helpers for BB6 Peacock Stance

import { computeCDE } from './scoring.js';

export function debugLog(tag, ...args)   { console.log(`[Peacock][${tag}]`, ...args); }
export function debugWarn(tag, ...args)  { console.warn(`[Peacock][${tag}]`, ...args); }
export function debugError(tag, ...args) { console.error(`[Peacock][${tag}]`, ...args); }
export function guardNaN(val, fallback, name) {
  if (typeof val !== 'number' || isNaN(val)) {
    console.warn(`[Peacock][GUARD] ${name} is NaN, using fallback ${fallback}`);
    return fallback;
  }
  return val;
}

// ── Self-test ─────────────────────────────────────────────────
// Run computeCDE cases from the spec and assert correctness.
export function runSelfTest() {
  const cases = [
    // [green, red, age, penal,  expectedMusculage, expectedDisplay]
    [18, 0, 35, 0,  33, 100],   // best young run → muscle age YOUNGER than bio
    [18, 0, 68, 0,  57, 100],   // older top performer rewarded
    [ 5, 5, 35, 0,  77,  46],   // weak run → muscle age well above bio
    [18, 0, 35, 15, 39,  90],   // Level-3 posture break worsens score + muscle age
  ];

  let passed = 0, failed = 0;
  for (const [g, r, a, p, em, ed] of cases) {
    const c = computeCDE(g, r, a, p);
    const ok = c.musculage === em && Math.round(c.displayScore) === ed;
    console.assert(ok,
      `FAIL g${g} r${r} a${a} p${p}: got musc=${c.musculage} disp=${Math.round(c.displayScore)}, want musc=${em} disp=${ed}`);
    if (ok) passed++; else failed++;
  }

  // Monotonicity
  const monoGreen = computeCDE(18, 0, 40, 0).musculage <= computeCDE(6, 0, 40, 0).musculage;
  console.assert(monoGreen, 'FAIL green monotonicity: more green should → lower musculage');
  if (monoGreen) passed++; else failed++;

  const monoRed = computeCDE(14, 0, 40, 0).musculage <= computeCDE(14, 5, 40, 0).musculage;
  console.assert(monoRed, 'FAIL red monotonicity: more red should → higher musculage');
  if (monoRed) passed++; else failed++;

  console.log(`Peacock self-test complete — ${passed} PASS, ${failed} FAIL`);
}

runSelfTest();
