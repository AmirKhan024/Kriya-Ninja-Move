// scoring.ts — FA6 Flamingo Shoulder Sunrise scoring pipeline
// Raw data → ROM bands (PAA×SI 60/40) × Balance Stability Factor → age norm → musculage
// Framework: RR1 Shoulder Sunrise with Balance Baron breach overlay
// Direct port of scoring.js — logic is identical, only TypeScript types added.
// DO NOT MODIFY SCORING LOGIC.

const BAND_PCT = [60, 70, 80, 90, 100];

// Y axis (60%): PAA — peak shoulder-flexion angle (avg deg) → band index 0..4
export function bandFA6PAA(deg: number): number {
  if (deg >= 150) return 4;   // 100%
  if (deg >= 130) return 3;   //  90%
  if (deg >= 110) return 2;   //  80%
  if (deg >=  90) return 1;   //  70%
  return 0;                   //  60%
}

// X axis (40%): Symmetry Index % (lower = better) → band index 0..4
export function bandFA6SI(si: number): number {
  if (si <=  5) return 4;     // 100%  (0–5%)
  if (si <= 10) return 3;     //  90%  (5–10%)
  if (si <= 20) return 2;     //  80%  (10–20%)
  if (si <= 30) return 1;     //  70%  (20–30%)
  return 0;                   //  60%  (>30%)
}

// Weighted matrix: yWeight × BAND_PCT[yBand] + xWeight × BAND_PCT[xBand]
function computeMatrix(yBand: number, xBand: number, yWeight: number, xWeight: number): number {
  return yWeight * BAND_PCT[yBand] + xWeight * BAND_PCT[xBand];
}

// Balance Stability Factor tunable constants
const FA6_DROP_PENALTY = 0.04;   // each leg-drop breach costs 4% of ROM score
const FA6_BSF_FLOOR    = 0.80;   // balance can never pull score below 80% of ROM value

// Pre-conditioned band for age-norm lookup
function getPreCondBand(score: number): string {
  if (score >= 90) return '90-100';
  if (score >= 75) return '75-89';
  if (score >= 50) return '50-74';
  if (score >= 25) return '25-49';
  return '<25';
}

// Age cohort
function getAgeBand(age: number): string {
  if (age >= 18 && age <= 39) return '18-39';
  if (age <= 49) return '40-49';
  if (age <= 59) return '50-59';
  if (age <= 69) return '60-69';
  return '70+';
}

// Age normalisation matrix (same across all Kriya Move games)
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

// Plausibility check (Policy J)
function checkPlausibility(raw: {
  leg1GreenHits: number;
  leg2GreenHits: number;
  leg1Net: number;
  leg2Net: number;
  totalScore: number;
  elapsed: number;
  paaLeftArm: number;
  paaRightArm: number;
}): boolean {
  const issues: string[] = [];
  if (raw.leg1GreenHits > 10)  issues.push('leg1GreenHits > 10');
  if (raw.leg2GreenHits > 10)  issues.push('leg2GreenHits > 10');
  if (raw.leg1Net  > 50)       issues.push('leg1Net > 50');
  if (raw.leg2Net  > 50)       issues.push('leg2Net > 50');
  if (raw.totalScore > 100)    issues.push('totalScore > 100');
  if (raw.elapsed  > 180000)   issues.push('elapsed > 180 s');
  if (raw.paaLeftArm  > 180)   issues.push('paaLeftArm > 180');
  if (raw.paaRightArm > 180)   issues.push('paaRightArm > 180');

  if (issues.length > 0) {
    console.warn('[FA6][SCORE] Plausibility issues', issues);
    return false;
  }
  return true;
}

export interface ScoreResult {
  leg1Net: number;
  leg2Net: number;
  totalScore: number;
  leg1Pct: number;
  leg2Pct: number;
  leg1GreenHits: number;
  leg2GreenHits: number;
  leg1RedPops: number;
  leg2RedPops: number;
  asymmetry: number;
  asymmetryNote: string;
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
  interpretation: string;
  recTitle: string;
  recommendation: string;
  plausible: boolean;
  paaLeftArm: number;
  paaRightArm: number;
  paaAvg: number;
  symmetryIndex: number;
  balanceStabilityFactor: number;
  totalBreaches: number;
}

export function calculateScores(rawData: {
  leg1GreenHits: number;
  leg2GreenHits: number;
  leg1RedPops: number;
  leg2RedPops: number;
  leg1Net: number;
  leg2Net: number;
  totalScore: number;
  paaLeftArm: number;
  paaRightArm: number;
  liftedFirst: string;
  elapsed: number;
}, userAge: number): ScoreResult {
  const plausible = checkPlausibility(rawData);

  const leg1Net = guardNaN(rawData.leg1Net, 0);
  const leg2Net = guardNaN(rawData.leg2Net, 0);
  const paaL    = guardNaN(rawData.paaLeftArm,  0);
  const paaR    = guardNaN(rawData.paaRightArm, 0);
  const paaAvg  = (paaL + paaR) / 2;
  const symmetryIndex = (paaAvg === 0) ? 100 : Math.abs(paaL - paaR) / paaAvg * 100;

  // Step 1: Band lookup — Y = PAA (primary 60%), X = SI (secondary 40%)
  const yBand = bandFA6PAA(paaAvg);
  const xBand = bandFA6SI(symmetryIndex);

  // Step 2: ROM matrix (60/40)
  const romPreCond = computeMatrix(yBand, xBand, 0.60, 0.40);

  // Step 3: Balance Stability Factor (leg-drop breach overlay)
  const totalBreaches = (rawData.leg1RedPops || 0) + (rawData.leg2RedPops || 0);
  const balanceStabilityFactor = Math.max(FA6_BSF_FLOOR, 1 - FA6_DROP_PENALTY * totalBreaches);

  // Final pre-conditioned score (clamp 0..100)
  const preConditioned = Math.max(0, Math.min(100, romPreCond * balanceStabilityFactor));

  // Step 3: Age normalisation
  const preCondBand   = getPreCondBand(preConditioned);
  const ageBand       = getAgeBand(userAge);
  const ageNormFactor = AGE_NORM_MATRIX[preCondBand]?.[ageBand] ?? 1;

  // Step 4: Conditioned score
  const conditioned = guardNaN(
    Math.max(0, preConditioned * (ageNormFactor || 1)),
    0,
  );

  // Step 5: Musculage
  let musculage: number;
  let musculageWarning = false;
  if (conditioned <= 0) {
    musculage        = userAge * 3;
    musculageWarning = true;
  } else {
    musculage = userAge / (conditioned / 100);
  }
  musculage = guardNaN(musculage, userAge * 2);
  musculage = Math.round(musculage * 10) / 10;

  // Per-leg percentages
  const leg1Pct = (leg1Net / 50) * 100;
  const leg2Pct = (leg2Net / 50) * 100;
  const asymmetry = Math.abs(leg1Net - leg2Net);

  // Interpretation
  const ageDiff = musculage - userAge;
  let interpretation: string;
  if (ageDiff < -5) {
    interpretation = 'Your shoulder mobility and single-leg balance are tracking younger than your age — excellent functional performance!';
  } else if (ageDiff <= 5) {
    interpretation = 'Your reach range and balance are right on track for your age. Keep up the shoulder mobility work!';
  } else if (ageDiff <= 15) {
    interpretation = 'Shoulder mobility or single-leg stability is a little below average for your age. Targeted overhead reach and balance exercises can help.';
  } else {
    interpretation = 'Shoulder reach or single-leg balance needs attention. Consider working with a physiotherapist on overhead mobility and proprioception.';
  }

  // Asymmetry note
  let asymmetryNote = '';
  if (asymmetry >= 15) {
    const weakerLeg = leg1Net < leg2Net ? 'Leg 1 (' + rawData.liftedFirst + ')' : 'Leg 2';
    asymmetryNote = 'Notable left–right asymmetry detected (' + asymmetry + ' pts difference). ' +
      weakerLeg + ' scored lower — consider single-side balance and shoulder exercises to even this out.';
  }

  // Recommendation
  let recTitle: string;
  let recommendation: string;
  const pct = conditioned;
  if (pct >= 87.5) {
    recTitle       = 'Excellent';
    recommendation = 'Outstanding ROM and balance performance! Both legs showed high reach consistency and strong single-leg stability. Maintain this with regular overhead mobility and balance training.';
  } else if (pct >= 75) {
    recTitle       = 'Good';
    recommendation = 'Good shoulder mobility and balance. You performed well across both legs. To push higher, focus on maintaining full overhead reach through a complete range of shoulder motion.';
  } else if (pct >= 50) {
    recTitle       = 'Adequate';
    recommendation = 'Moderate performance. Daily shoulder stretch and single-leg standing practice (e.g. tree pose, flamingo stands) can noticeably improve both your reach score and stability.';
  } else if (pct >= 25) {
    recTitle       = 'Needs Work';
    recommendation = 'Below-average reach or balance. Add shoulder mobility exercises and balance training to your routine. If you have shoulder pain, discuss it with your physiotherapist first.';
  } else {
    recTitle       = 'See Your Physio';
    recommendation = 'ROM and/or balance is significantly below average. A clinical assessment of shoulder flexion range and proprioception is recommended before intensive training.';
  }

  return {
    leg1Net:         Math.round(leg1Net),
    leg2Net:         Math.round(leg2Net),
    totalScore:      Math.round(leg1Net + leg2Net),
    leg1Pct:         Math.round(leg1Pct),
    leg2Pct:         Math.round(leg2Pct),
    leg1GreenHits:   rawData.leg1GreenHits,
    leg2GreenHits:   rawData.leg2GreenHits,
    leg1RedPops:     rawData.leg1RedPops,
    leg2RedPops:     rawData.leg2RedPops,
    asymmetry,
    asymmetryNote,
    xBand,
    yBand,
    preConditioned:  Math.round(preConditioned * 10) / 10,
    ageNormFactor,
    conditioned:     Math.round(conditioned * 10) / 10,
    ageBand,
    preCondBand,
    musculage,
    musculageWarning,
    ageDiff:         Math.round(ageDiff * 10) / 10,
    interpretation,
    recTitle,
    recommendation,
    plausible,
    paaLeftArm:             paaL,
    paaRightArm:            paaR,
    paaAvg:                 Math.round(paaAvg * 10) / 10,
    symmetryIndex:          Math.round(symmetryIndex * 10) / 10,
    balanceStabilityFactor: Math.round(balanceStabilityFactor * 100) / 100,
    totalBreaches,
  };
}
