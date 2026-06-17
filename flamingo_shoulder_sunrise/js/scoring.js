// scoring.js — FA6 Flamingo Shoulder Sunrise scoring pipeline
// Raw data → bandFA6Leg → MATRIX_50_50 → age norm → conditioned → musculage
// Spec: kriya-move-game-library.md §FA6 Scoring

import { debugLog, debugError, debugWarn, guardNaN } from './debug.js';

// ============================================================
// Band score lookup: index 0..4 → percentage score
// ============================================================
const BAND_PCT = [61, 71, 81, 91, 100];

// bandFA6Leg: net per leg (0..50) → band index 0..4
// Thresholds from kriya-move-game-library.md §FA6
export function bandFA6Leg(net) {
  if (net >= 45) return 4;   // ≥9 clean reaches, ≤1 drop
  if (net >= 40) return 3;
  if (net >= 30) return 2;
  if (net >= 20) return 1;
  return 0;
}

// MATRIX_50_50: preCond = 0.50 * BAND_PCT[xBand] + 0.50 * BAND_PCT[yBand]
// X = leg1Net band, Y = leg2Net band (equally weighted — asymmetry is clinically meaningful)
function computeMatrix50_50(xBand, yBand) {
  return 0.50 * BAND_PCT[xBand] + 0.50 * BAND_PCT[yBand];
}

// ============================================================
// Pre-conditioned band for age-norm lookup
// ============================================================
function getPreCondBand(score) {
  if (score >= 90) return '90-100';
  if (score >= 75) return '75-89';
  if (score >= 50) return '50-74';
  if (score >= 25) return '25-49';
  return '<25';
}

// ============================================================
// Age cohort
// ============================================================
function getAgeBand(age) {
  if (age >= 18 && age <= 39) return '18-39';
  if (age <= 49) return '40-49';
  if (age <= 59) return '50-59';
  if (age <= 69) return '60-69';
  return '70+';
}

// ============================================================
// Age normalisation matrix (same across all Kriya Move games)
// ============================================================
const AGE_NORM_MATRIX = {
  '90-100': { '18-39': 1.00, '40-49': 1.05, '50-59': 1.10, '60-69': 1.15, '70+': 1.20 },
  '75-89':  { '18-39': 0.90, '40-49': 1.00, '50-59': 1.05, '60-69': 1.10, '70+': 1.15 },
  '50-74':  { '18-39': 0.85, '40-49': 0.90, '50-59': 1.00, '60-69': 1.05, '70+': 1.10 },
  '25-49':  { '18-39': 0.80, '40-49': 0.85, '50-59': 0.90, '60-69': 1.00, '70+': 1.05 },
  '<25':    { '18-39': 0.75, '40-49': 0.80, '50-59': 0.85, '60-69': 0.90, '70+': 1.00 }
};

// ============================================================
// Plausibility check (Policy J)
// ============================================================
function checkPlausibility(raw) {
  const issues = [];
  if (raw.leg1GreenHits > 10)  issues.push('leg1GreenHits > 10');
  if (raw.leg2GreenHits > 10)  issues.push('leg2GreenHits > 10');
  if (raw.leg1Net  > 50)       issues.push('leg1Net > 50');
  if (raw.leg2Net  > 50)       issues.push('leg2Net > 50');
  if (raw.totalScore > 100)    issues.push('totalScore > 100');
  if (raw.elapsed  > 180000)   issues.push('elapsed > 180 s');

  if (issues.length > 0) {
    debugWarn('SCORE', 'Plausibility issues', issues);
    return false;
  }
  return true;
}

// ============================================================
// Main scoring function
// ============================================================
export function calculateScores(rawData, userAge) {
  debugLog('SCORE', '=== FA6 SCORING PIPELINE START ===');

  const plausible = checkPlausibility(rawData);
  if (!plausible) {
    debugError('SCORE', 'Data failed plausibility — scores may be unreliable');
  }

  const leg1Net = guardNaN(rawData.leg1Net, 0, 'leg1Net');
  const leg2Net = guardNaN(rawData.leg2Net, 0, 'leg2Net');

  debugLog('SCORE', 'Input', {
    leg1Net, leg2Net, totalScore: rawData.totalScore, age: userAge
  });

  // Step 1: Band lookup (per-leg, mirrors BB per-leg pattern)
  const xBand = bandFA6Leg(leg1Net);
  const yBand = bandFA6Leg(leg2Net);
  debugLog('SCORE', 'Bands | X(leg1)=' + xBand + ' Y(leg2)=' + yBand);

  // Step 2: MATRIX_50_50
  const preConditioned = computeMatrix50_50(xBand, yBand);
  debugLog('SCORE', 'Pre-conditioned | 0.50×' + BAND_PCT[xBand] + ' + 0.50×' + BAND_PCT[yBand] + ' = ' + preConditioned.toFixed(2));

  if (preConditioned < 60 || preConditioned > 100) {
    debugError('SCORE', 'Pre-conditioned out of range [60,100]', { preConditioned });
  }

  // Step 3: Age normalisation
  const preCondBand   = getPreCondBand(preConditioned);
  const ageBand       = getAgeBand(userAge);
  const ageNormFactor = AGE_NORM_MATRIX[preCondBand]?.[ageBand];

  if (ageNormFactor === undefined) {
    debugError('SCORE', 'Age norm lookup undefined', { preCondBand, ageBand });
  }
  debugLog('SCORE', 'Age norm | ageBand=' + ageBand + ' preCondBand=' + preCondBand + ' factor=' + ageNormFactor);

  // Step 4: Conditioned score
  const conditioned = guardNaN(
    Math.max(0, preConditioned * (ageNormFactor || 1)),
    0, 'conditioned'
  );
  debugLog('SCORE', 'Conditioned | ' + preConditioned.toFixed(2) + ' × ' + ageNormFactor + ' = ' + conditioned.toFixed(4));

  // Step 5: Musculage
  let musculage;
  let musculageWarning = false;
  if (conditioned <= 0) {
    musculage        = userAge * 3;
    musculageWarning = true;
    debugWarn('SCORE', 'conditioned=0, fallback musculage = age × 3');
  } else {
    musculage = userAge / (conditioned / 100);
  }
  musculage = guardNaN(musculage, userAge * 2, 'musculage');
  musculage = Math.round(musculage * 10) / 10;

  debugLog('SCORE', 'FINAL MUSCULAGE | age=' + userAge + ' conditioned=' + conditioned.toFixed(2) +
    ' musculage=' + musculage + ' → ' + (musculage < userAge ? 'YOUNGER ✓' : 'OLDER'));

  if (musculage < 5 || musculage > 150) {
    debugError('SCORE', 'Musculage out of sane range [5,150]', { musculage, userAge, conditioned });
  }

  // ---- Per-leg percentages ----
  const leg1Pct = (leg1Net / 50) * 100;
  const leg2Pct = (leg2Net / 50) * 100;
  const asymmetry = Math.abs(leg1Net - leg2Net);

  // ---- Interpretation ----
  const ageDiff = musculage - userAge;
  let interpretation;
  if (ageDiff < -5) {
    interpretation = 'Your shoulder mobility and single-leg balance are tracking younger than your age — excellent functional performance!';
  } else if (ageDiff <= 5) {
    interpretation = 'Your reach range and balance are right on track for your age. Keep up the shoulder mobility work!';
  } else if (ageDiff <= 15) {
    interpretation = 'Shoulder mobility or single-leg stability is a little below average for your age. Targeted overhead reach and balance exercises can help.';
  } else {
    interpretation = 'Shoulder reach or single-leg balance needs attention. Consider working with a physiotherapist on overhead mobility and proprioception.';
  }

  // ---- Asymmetry note ----
  let asymmetryNote = '';
  if (asymmetry >= 15) {
    const weakerLeg = leg1Net < leg2Net ? 'Leg 1 (' + rawData.liftedFirst + ')' : 'Leg 2';
    asymmetryNote = 'Notable left–right asymmetry detected (' + asymmetry + ' pts difference). ' +
      weakerLeg + ' scored lower — consider single-side balance and shoulder exercises to even this out.';
  }

  // ---- Recommendation ----
  let recTitle, recommendation;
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

  debugLog('SCORE', '=== FA6 SCORING PIPELINE COMPLETE ===');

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
    plausible
  };
}
