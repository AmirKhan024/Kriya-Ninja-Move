// debug.js — BB7 Cat Stance
// Exports: debugLog, debugError, runSelfTest ONLY.
// NOTE: debugWarn is intentionally NOT exported — importing a non-existent named
// export from an ES module silently breaks the entire module graph in this codebase.

import { computeCDE } from './scoring.js';

const PREFIX = '[CatStance]';
const ENABLED = true;

export function debugLog(...args) {
  if (ENABLED) console.log(PREFIX, ...args);
}

export function debugError(...args) {
  console.error(PREFIX, ...args);
}

// ============================================================
// Self-test — verified against Excel 6×5 age-norm matrix
// Notation: mus = musculage (Math.round), disp = displayScore (Math.round)
// ============================================================
const SELF_TEST_CASES = [
  // [g,  r, age, pen, expMus, expDisp]
  { g: 12, r: 0, age: 30, pen: 0, mus: 29, disp: 100 },
  { g: 12, r: 0, age: 70, pen: 0, mus: 56, disp: 100 },
  { g:  9, r: 1, age: 45, pen: 0, mus: 47, disp:  96 },
  { g:  6, r: 2, age: 55, pen: 0, mus: 65, disp:  85 },
  { g:  3, r: 3, age: 60, pen: 0, mus: 80, disp:  75 },
  { g:  2, r: 6, age: 35, pen: 0, mus: 77, disp:  46 },
];

export function runSelfTest() {
  let pass = true;
  const results = [];

  for (const tc of SELF_TEST_CASES) {
    let ok = false;
    let gotMus = null;
    let gotDisp = null;
    let err = '';
    try {
      const r = computeCDE(tc.g, tc.r, tc.age, tc.pen);
      gotMus  = r.musculage;
      gotDisp = Math.round(r.displayScore);
      ok = (gotMus === tc.mus && gotDisp === tc.disp);
      if (!ok) err = `expected mus=${tc.mus} disp=${tc.disp}, got mus=${gotMus} disp=${gotDisp}`;
    } catch (e) {
      err = e.message;
      ok  = false;
    }
    if (!ok) pass = false;
    results.push({ input: `[${tc.g},${tc.r},${tc.age},${tc.pen}]`, ok, err });
  }

  const label = pass ? 'PASS' : 'FAIL';
  debugLog('SELF-TEST', label);
  for (const r of results) {
    const status = r.ok ? '  ✓' : '  ✗ ' + r.err;
    debugLog('SELF-TEST', r.input, status);
  }

  return { pass, results };
}
