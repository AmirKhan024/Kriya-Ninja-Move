// scoring.ts — FA8 Horse Stance Side Bend scoring pipeline (PURE — no DOM)
// Framework: Excel age-norm 6×5 matrix, 70/30 green/red weighting, 12-tier ceiling
// Cloned from high_kick/js/scoring.js; only bandGreenBusts changed for ceiling 12.
// Direct port of scoring.js — logic is identical, only TypeScript types added.
// DO NOT MODIFY SCORING LOGIC.

// Band index 0..4 → percentage fraction (not %)
const BAND_PCT = [0.61, 0.71, 0.81, 0.91, 1.00];

// X axis: clean lateral-flexion tiers (ceiling 12 — 2 tiers × 6 bends)
export function bandGreenBusts(g: number): number {
  if (g >= 11) return 4;
  if (g >= 9)  return 3;
  if (g >= 6)  return 2;
  if (g >= 3)  return 1;
  return 0;
}

// Y axis: compensation events (lower is better — inverted)
export function bandRedBusts(r: number): number {
  if (r <= 0) return 4;
  if (r <= 1) return 3;
  if (r <= 2) return 2;
  if (r <= 4) return 1;
  return 0;
}

// Pre-conditioned score: green primary 70%, red 30%
export function preConditioned(g: number, r: number): { xb: number; yb: number; value: number } {
  const xb = bandGreenBusts(g);
  const yb = bandRedBusts(r);
  return { xb, yb, value: 0.70 * BAND_PCT[xb] + 0.30 * BAND_PCT[yb] };
}

// Excel age-norm matrix — 6 rows (pre-cond % band) × 5 cols (age cohort)
// Rows: 95-100, 90-94.99, 80-89.99, 70-79.99, 60-69.99, <60
// Cols: 18-39, 40-49, 50-59, 60-69, 70+
export const AGE_NORM_MATRIX: number[][] = [
  [1.05, 1.10, 1.15, 1.20, 1.25],
  [1.00, 1.05, 1.10, 1.15, 1.20],
  [0.95, 1.00, 1.05, 1.10, 1.15],
  [0.85, 0.95, 1.00, 1.05, 1.10],
  [0.75, 0.85, 0.95, 1.00, 1.05],
  [0.65, 0.75, 0.85, 0.95, 1.00],
];

export const AGE_COHORTS = ['18–39', '40–49', '50–59', '60–69', '70+'];

export function preCondRowIdx(pct: number): number {
  if (pct >= 95) return 0;
  if (pct >= 90) return 1;
  if (pct >= 80) return 2;
  if (pct >= 70) return 3;
  if (pct >= 60) return 4;
  return 5;
}

export function ageCohortIdx(age: number): number {
  if (age <= 39) return 0;
  if (age <= 49) return 1;
  if (age <= 59) return 2;
  if (age <= 69) return 3;
  return 4;
}

export interface CDEResult {
  xb: number;
  yb: number;
  preCondPct: number;
  cohort: number;
  factor: number;
  conditionedPct: number;
  penalPoints: number;
  effectivePct: number;
  displayScore: number;
  musculage: number;
}

// Full pipeline: lateral-flexion tiers + compensations + age → musculage + display score
// penalPoints = 0 (compensations priced into red band — no double-count)
export function computeCDE(greenBusts: number, redBusts: number, age: number, penalPoints: number): CDEResult {
  const pre        = preConditioned(greenBusts, redBusts);
  const preCondPct = pre.value * 100;
  const cohort     = ageCohortIdx(age);
  const rowIdx     = preCondRowIdx(preCondPct);
  const factor     = AGE_NORM_MATRIX[rowIdx][cohort];
  const conditionedPct = preCondPct * factor;                         // may exceed 100
  const effectivePct   = conditionedPct - (penalPoints || 0);
  const displayScore   = Math.min(100, Math.max(0, effectivePct));   // cap display at 100
  const condFraction   = Math.max(0.01, effectivePct / 100);
  // BACKUP 2026-07-07: was `const musculage = Math.round(age / condFraction);` (uncapped).
  // Reason: a low effectivePct made age/condFraction explode to 2×–100× the real age (manager:
  // "muscle age can't be double or triple my actual age"). Clamp Mobility Age to [0.6×, 1.5×] age.
  // Rollback: restore the uncapped line above. (Note in issues_so_far.md: the same age/condFraction
  // formula is shared by other games and should get the same cap when each is touched.)
  const rawMusculage   = age / condFraction;
  const musculage      = Math.round(
    Math.min(age * 1.5, Math.max(age * 0.6, rawMusculage)),
  );
  return {
    xb: pre.xb, yb: pre.yb,
    preCondPct, cohort, factor,
    conditionedPct, penalPoints: (penalPoints || 0),
    effectivePct, displayScore, musculage,
  };
}
