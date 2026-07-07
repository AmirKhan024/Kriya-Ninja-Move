// scoring.ts — NN6 Fish Tap scoring pipeline
// Raw data → bands → MATRIX_60_40 → age norm → conditioned → musculage
// Framework: Reflex Capacity (RCS, 60%) × Sustained Reflex Index (SRI, 40%)
// Direct port of scoring.js — logic is identical, only TypeScript types added.
// DO NOT MODIFY SCORING LOGIC.

const BAND_PCT = [60, 70, 80, 90, 100];

// Y axis (60%): Reflex Capacity Score (totalPoints 0–100) → band index 0..4
export function bandNN6Capacity(rcs: number): number {
  if (rcs >= 85) return 4;
  if (rcs >= 70) return 3;
  if (rcs >= 55) return 2;
  if (rcs >= 40) return 1;
  return 0;
}

// X axis (40%): Sustained Reflex Index — W3 hit-rate % (0–100) → band index 0..4
export function bandNN6Sustain(sri: number): number {
  if (sri >= 66) return 4;
  if (sri >= 50) return 3;
  if (sri >= 34) return 2;
  if (sri >= 17) return 1;
  return 0;
}

function computeMatrix(yBand: number, xBand: number, yWeight: number, xWeight: number): number {
  return yWeight * BAND_PCT[yBand] + xWeight * BAND_PCT[xBand];
}

function getPreCondBand(score: number): string {
  if (score >= 90) return '90-100';
  if (score >= 75) return '75-89';
  if (score >= 50) return '50-74';
  if (score >= 25) return '25-49';
  return '<25';
}

function getAgeBand(age: number): string {
  if (age >= 18 && age <= 39) return '18-39';
  if (age <= 49) return '40-49';
  if (age <= 59) return '50-59';
  if (age <= 69) return '60-69';
  return '70+';
}

const AGE_NORM_MATRIX: Record<string, Record<string, number>> = {
  '90-100': { '18-39': 1.00, '40-49': 1.05, '50-59': 1.10, '60-69': 1.15, '70+': 1.20 },
  '75-89':  { '18-39': 0.90, '40-49': 1.00, '50-59': 1.05, '60-69': 1.10, '70+': 1.15 },
  '50-74':  { '18-39': 0.85, '40-49': 0.90, '50-59': 1.00, '60-69': 1.05, '70+': 1.10 },
  '25-49':  { '18-39': 0.80, '40-49': 0.85, '50-59': 0.90, '60-69': 1.00, '70+': 1.05 },
  '<25':    { '18-39': 0.75, '40-49': 0.80, '50-59': 0.85, '60-69': 0.90, '70+': 1.00 },
};

function guardNaN(val: number, fallback: number): number {
  return (isNaN(val) || !isFinite(val)) ? fallback : val;
}

export interface ScoreResult {
  totalPoints: number;
  w1Points: number;
  w2Points: number;
  w3Points: number;
  w1Pct: number;
  w2Pct: number;
  w3Pct: number;
  xBand: number;
  yBand: number;
  preConditioned: number;
  ageNormFactor: number;
  conditioned: number;
  ageBand: string;
  preCondBand: string;
  musculage: number;
  musculageWarning: boolean;
  ageDiff: number;
  rcs: number;
  sri: number;
  pointsPresented: number;
  interpretation: string;
  recTitle: string;
  recommendation: string;
  plausible: boolean;
}

export function calculateScores(rawData: {
  totalPoints: number;
  w3Points: number;
  w3Taps: number;
  spawnedW3: number;
  spawnedW1: number;
  spawnedW2: number;
  w1Points: number;
  w2Points: number;
}, userAge: number): ScoreResult {
  const totalPoints = guardNaN(rawData.totalPoints, 0);
  const w3Points    = guardNaN(rawData.w3Points,    0);
  const w3TapsRaw   = guardNaN(rawData.w3Taps,      0);
  const spawnedW3   = guardNaN(rawData.spawnedW3,   0);

  const sp1 = guardNaN(rawData.spawnedW1, 0);
  const sp2 = guardNaN(rawData.spawnedW2, 0);
  const sp3 = guardNaN(rawData.spawnedW3, 0);
  const pointsPresented = sp1 * 1.0 + sp2 * 1.5 + sp3 * 2.0;
  const rcs = (pointsPresented > 0)
    ? Math.max(0, Math.min(100, totalPoints / pointsPresented * 100))
    : 0;

  const sriDenom = (spawnedW3 > 0) ? spawnedW3 : 30;
  const sri = Math.max(0, Math.min(100, w3TapsRaw / sriDenom * 100));

  const yBand = bandNN6Capacity(rcs);
  const xBand = bandNN6Sustain(sri);

  const preConditioned = computeMatrix(yBand, xBand, 0.60, 0.40);

  const preCondBand   = getPreCondBand(preConditioned);
  const ageBand       = getAgeBand(userAge);
  const ageNormFactor = AGE_NORM_MATRIX[preCondBand]?.[ageBand] ?? 1;

  const conditioned = guardNaN(
    Math.max(0, preConditioned * ageNormFactor),
    0,
  );

  let musculage: number;
  let musculageWarning = false;
  if (conditioned <= 0) {
    musculage = userAge * 3;
    musculageWarning = true;
  } else {
    musculage = userAge / (conditioned / 100);
  }
  musculage = guardNaN(musculage, userAge * 2);
  // BACKUP 2026-07-07: previously just `musculage = Math.round(musculage * 10) / 10;` (uncapped —
  // could reach ~2×, or 3× via the conditioned<=0 branch). Reason: Mobility Age must not be double/
  // triple the real age (manager, per the shared cap in issues_so_far.md). Clamp to [0.6×, 1.5×] age.
  // Rollback: remove the clamp line below.
  musculage = Math.min(userAge * 1.5, Math.max(userAge * 0.6, musculage));
  musculage = Math.round(musculage * 10) / 10;

  const ageDiff = musculage - userAge;

  let interpretation: string;
  if (ageDiff < -5) {
    interpretation = 'Your reflex speed is tracking younger than your age — excellent hand-eye coordination!';
  } else if (ageDiff <= 5) {
    interpretation = 'Your reflex speed is right on track for your age. Keep up the regular practice!';
  } else if (ageDiff <= 15) {
    interpretation = 'Your reflex speed is a little below average for your age. Reaction-time exercises like Fish Tap can help improve it.';
  } else {
    interpretation = 'Your reflex speed needs attention. Regular hand-eye coordination training is recommended.';
  }

  let recTitle: string;
  let recommendation: string;
  const pct = conditioned;
  if (pct >= 87.5) {
    recTitle = 'Excellent';
    recommendation = 'Outstanding reflex performance! You tracked and tapped fish even in the dense W3 window. Keep up fast reaction exercises to maintain this level.';
  } else if (pct >= 75) {
    recTitle = 'Good';
    recommendation = "Good reflex speed. You performed well in the early windows. Focus on maintaining speed in the busier W3 window — that's where scores separate.";
  } else if (pct >= 50) {
    recTitle = 'Adequate';
    recommendation = 'Moderate reflex performance. Daily reaction-time practice — tapping games, ball sports, or rhythmic exercises — can noticeably improve your score.';
  } else if (pct >= 25) {
    recTitle = 'Needs Work';
    recommendation = 'Below-average reflex score. Consider adding hand-eye coordination activities to your routine. If this is a new change, discuss it with your GP.';
  } else {
    recTitle = 'See Your GP';
    recommendation = 'Reflex speed is significantly below average. A clinical assessment of coordination and neurological health is recommended before intensive training.';
  }

  const w1Pct = rawData.w1Points / 10 * 100;
  const w2Pct = rawData.w2Points / 30 * 100;
  const w3Pct = rawData.w3Points / 60 * 100;

  // Plausibility (not used to block, just returned)
  const plausible = true;

  return {
    totalPoints:    Math.round(totalPoints * 10) / 10,
    w1Points:       Math.round((rawData.w1Points || 0) * 10) / 10,
    w2Points:       Math.round((rawData.w2Points || 0) * 10) / 10,
    w3Points:       Math.round(w3Points * 10) / 10,
    w1Pct:          Math.round(w1Pct),
    w2Pct:          Math.round(w2Pct),
    w3Pct:          Math.round(w3Pct),
    xBand, yBand,
    preConditioned: Math.round(preConditioned * 10) / 10,
    ageNormFactor,
    conditioned:    Math.round(conditioned * 10) / 10,
    ageBand, preCondBand,
    musculage, musculageWarning,
    ageDiff:        Math.round(ageDiff * 10) / 10,
    rcs:  Math.round(rcs * 10) / 10,
    sri:  Math.round(sri * 10) / 10,
    pointsPresented: Math.round(pointsPresented * 10) / 10,
    interpretation, recTitle, recommendation, plausible,
  };
}
