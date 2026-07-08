// scoring.ts — BB6 Peacock Stance · pure scoring, no DOM
// Framework: Excel age-norm 6×5 matrix, 70/30 green/red weighting, 18-ball ceiling
// Direct port of scoring.js — logic is identical, only TypeScript types added.
// DO NOT MODIFY SCORING LOGIC.

export const PENAL = { L1: 5, L2: 10, L3: 15 };

// Band %: index 4 = best, 0 = worst
const BAND_PCT = [0.61, 0.71, 0.81, 0.91, 1.00];

// X axis: green busts (primary 70%)
export function bandGreenBusts(g: number): number {
  if (g >= 17) return 4;
  if (g >= 14) return 3;
  if (g >= 10) return 2;
  if (g >= 6)  return 1;
  return 0;
}

// Y axis: red busts (lower is better, inverted)
export function bandRedBusts(r: number): number {
  if (r <= 0) return 4;
  if (r <= 1) return 3;
  if (r <= 2) return 2;
  if (r <= 4) return 1;
  return 0;
}

export function preConditioned(g: number, r: number): { xb: number; yb: number; value: number } {
  const xb = bandGreenBusts(g);
  const yb = bandRedBusts(r);
  return { xb, yb, value: 0.70 * BAND_PCT[xb] + 0.30 * BAND_PCT[yb] };
}

// rows: [95–100, 90–94.99, 80–89.99, 70–79.99, 60–69.99, <60]
// cols: [18–39, 40–49, 50–59, 60–69, 70+]
export const AGE_NORM_MATRIX: number[][] = [
  [1.05, 1.10, 1.15, 1.20, 1.25],
  [1.00, 1.05, 1.10, 1.15, 1.20],
  [0.95, 1.00, 1.05, 1.10, 1.15],
  [0.85, 0.95, 1.00, 1.05, 1.10],
  [0.75, 0.85, 0.95, 1.00, 1.05],
  [0.65, 0.75, 0.85, 0.95, 1.00],
];

export function preCondRowIdx(pct: number): number {
  if (pct >= 95) return 0;
  if (pct >= 90) return 1;
  if (pct >= 80) return 2;
  if (pct >= 70) return 3;
  if (pct >= 60) return 4;
  return 5;
}

export const AGE_COHORTS = ['18–39', '40–49', '50–59', '60–69', '70+'];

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

export function computeCDE(
  greenBusts: number,
  redBusts: number,
  age: number,
  penalPoints: number,
): CDEResult {
  const pre            = preConditioned(greenBusts, redBusts);
  const preCondPct     = pre.value * 100;
  const cohort         = ageCohortIdx(age);
  const rowIdx         = preCondRowIdx(preCondPct);
  const factor         = AGE_NORM_MATRIX[rowIdx][cohort];
  const conditionedPct = preCondPct * factor;
  const effectivePct   = conditionedPct - (penalPoints || 0);
  const displayScore   = Math.min(100, Math.max(0, effectivePct));
  const condFraction   = Math.max(0.01, effectivePct / 100);
  const musculage      = Math.round(age / condFraction);
  return {
    xb: pre.xb, yb: pre.yb,
    preCondPct, cohort, factor,
    conditionedPct, penalPoints: (penalPoints || 0),
    effectivePct, displayScore, musculage,
  };
}
