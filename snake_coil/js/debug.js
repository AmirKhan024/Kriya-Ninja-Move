// debug.js — KS6 Snake Coil self-test + debug logging helpers

import { computeCDE, bandGreenBusts, bandRedBusts } from './scoring.js';

const DEBUG_ENABLED = true;

export function debugLog(tag, ...args) {
  if (DEBUG_ENABLED) console.log(`[SnakeCoil][${tag}]`, ...args);
}

export function debugError(tag, ...args) {
  console.error(`[SnakeCoil][${tag}]`, ...args);
}

export function runSelfTest() {
  console.group('[SnakeCoil][SELF-TEST]');
  let passed = 0;
  let failed = 0;

  // 6×5 matrix test cases: [greenBusts, redBusts, age, penal, expectedScore, expectedMusculage]
  const cases = [
    [12, 0, 30, 0,  29, 100],
    [12, 0, 70, 0,  56, 100],
    [ 9, 1, 45, 0,  47,  96],
    [ 6, 2, 55, 0,  65,  85],
    [ 3, 3, 60, 0,  80,  75],
    [ 2, 6, 35, 0,  77,  46],
  ];

  for (const [g, r, age, penal, expMus, expScore] of cases) {
    const result = computeCDE(g, r, age, penal);
    const musCk   = result.musculage  === expMus;
    const scoreCk = Math.round(result.displayScore) === expScore;
    const label   = `g=${g} r=${r} age=${age}`;

    if (musCk && scoreCk) {
      console.log(`  ✓ ${label} → musculage=${result.musculage} score=${Math.round(result.displayScore)}`);
      passed++;
    } else {
      console.warn(`  ✗ ${label} → musculage=${result.musculage} (exp ${expMus}), score=${Math.round(result.displayScore)} (exp ${expScore})`);
      failed++;
    }
  }

  // Monotonicity: more greens → lower musculage
  let monoOk = true;
  const samples = [0, 3, 6, 9, 12];
  let prevMus = Infinity;
  for (const g of samples) {
    const m = computeCDE(g, 0, 40, 0).musculage;
    if (m > prevMus) { monoOk = false; break; }
    prevMus = m;
  }
  if (monoOk) { console.log('  ✓ monotonicity: more greens → lower musculage'); passed++; }
  else         { console.warn('  ✗ monotonicity violated'); failed++; }

  // Monotonicity: more reds → higher musculage
  let redMono = true;
  let prevRedMus = 0;
  for (const r of [0, 1, 2, 3, 4, 6]) {
    const m = computeCDE(6, r, 40, 0).musculage;
    if (m < prevRedMus) { redMono = false; break; }
    prevRedMus = m;
  }
  if (redMono) { console.log('  ✓ monotonicity: more reds → higher musculage'); passed++; }
  else          { console.warn('  ✗ red monotonicity violated'); failed++; }

  // bandGreenBusts breakpoints
  const gBands = [[0,0],[2,0],[3,1],[5,1],[6,2],[8,2],[9,3],[10,3],[11,4],[12,4]];
  for (const [g, expected] of gBands) {
    const got = bandGreenBusts(g);
    if (got === expected) { console.log(`  ✓ bandGreenBusts(${g})=${got}`); passed++; }
    else { console.warn(`  ✗ bandGreenBusts(${g})=${got} exp ${expected}`); failed++; }
  }

  // bandRedBusts breakpoints
  const rBands = [[0,0],[1,1],[2,1],[3,2],[4,2],[5,2],[6,3],[8,3],[12,4]];
  for (const [r, expected] of rBands) {
    const got = bandRedBusts(r);
    if (got === expected) { console.log(`  ✓ bandRedBusts(${r})=${got}`); passed++; }
    else { console.warn(`  ✗ bandRedBusts(${r})=${got} exp ${expected}`); failed++; }
  }

  console.log(`\n  Result: ${passed} passed, ${failed} failed`);
  console.groupEnd();

  if (failed > 0) console.error('[SnakeCoil][SELF-TEST] FAILED — check scoring.js');
  else            console.log('[SnakeCoil][SELF-TEST] All tests passed');

  return { passed, failed };
}
