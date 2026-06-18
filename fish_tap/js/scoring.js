// scoring.js — NN6 Fish Tap scoring pipeline
// Raw data → bands → MATRIX_60_40 → age norm → conditioned → musculage
// Framework: Reflex Capacity (RCS, 60%) × Sustained Reflex Index (SRI, 40%)

import { debugLog, debugError, debugWarn, guardNaN } from './debug.js';

// ============================================================
// Band score lookup: index 0..4 → percentage score
// ============================================================
const BAND_PCT = [60, 70, 80, 90, 100];

// Y axis (60%): Reflex Capacity Score (totalPoints 0–100) → band index 0..4
function bandNN6Capacity(rcs) {
  if (rcs >= 85) return 4;   // 100%
  if (rcs >= 70) return 3;   //  90%
  if (rcs >= 55) return 2;   //  80%
  if (rcs >= 40) return 1;   //  70%
  return 0;                  //  60%
}

// X axis (40%): Sustained Reflex Index — W3 hit-rate % (0–100) → band index 0..4
function bandNN6Sustain(sri) {
  if (sri >= 66) return 4;   // 100%  (≥20/30)
  if (sri >= 50) return 3;   //  90%  (≥15/30)
  if (sri >= 34) return 2;   //  80%  (≥~10/30)
  if (sri >= 17) return 1;   //  70%  (≥~5/30)
  return 0;                  //  60%
}

// Weighted matrix: yWeight × BAND_PCT[yBand] + xWeight × BAND_PCT[xBand]
function computeMatrix(yBand, xBand, yWeight, xWeight) {
  return yWeight * BAND_PCT[yBand] + xWeight * BAND_PCT[xBand];
}

// ============================================================
// Pre-conditioned band (for age norm lookup)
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
// Plausibility check
// ============================================================
function checkPlausibility(raw) {
  const issues = [];
  if (raw.w1Taps  > 10)  issues.push('w1Taps > 10');
  if (raw.w2Taps  > 20)  issues.push('w2Taps > 20');
  if (raw.w3Taps  > 30)  issues.push('w3Taps > 30');
  if (raw.totalPoints > 100) issues.push('totalPoints > 100');
  if (raw.hits    > 60)  issues.push('hits > 60');
  if (raw.elapsed > 35000) issues.push('elapsed > 35s');
  if (raw.spawnedW1 > 12) issues.push('spawnedW1 > 12');
  if (raw.spawnedW2 > 22) issues.push('spawnedW2 > 22');
  if (raw.spawnedW3 > 32) issues.push('spawnedW3 > 32');
  if (raw.w3Taps > (raw.spawnedW3 ?? 30)) issues.push('w3Taps > spawnedW3');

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
  debugLog('SCORE', '=== SCORING PIPELINE START ===');

  const plausible = checkPlausibility(rawData);
  if (!plausible) {
    debugError('SCORE', 'Data failed plausibility check — scores may be unreliable');
  }

  const totalPoints = guardNaN(rawData.totalPoints, 0, 'totalPoints');
  const w3Points    = guardNaN(rawData.w3Points,    0, 'w3Points');
  const w3TapsRaw   = guardNaN(rawData.w3Taps,      0, 'w3Taps');
  const spawnedW3   = guardNaN(rawData.spawnedW3,   0, 'spawnedW3');

  // Points available from fish actually presented (spawned). With Fix A this is ~100 on a full run;
  // under pose-loss it is lower, so tapping all presented fish still yields RCS = 100 (fair).
  const sp1 = guardNaN(rawData.spawnedW1, 0, 'spawnedW1');
  const sp2 = guardNaN(rawData.spawnedW2, 0, 'spawnedW2');
  const sp3 = guardNaN(rawData.spawnedW3, 0, 'spawnedW3');
  const pointsPresented =
    sp1 * 1.0 + sp2 * 1.5 + sp3 * 2.0;                 // weighted, matches the points schedule
  const rcs = (pointsPresented > 0)
    ? Math.max(0, Math.min(100, totalPoints / pointsPresented * 100))
    : 0;

  // Sustained Reflex Index: W3 hit-rate %; fall back to denominator 30 if spawnedW3 absent/0
  const sriDenom = (spawnedW3 > 0) ? spawnedW3 : 30;
  const sri = Math.max(0, Math.min(100, w3TapsRaw / sriDenom * 100));

  debugLog('SCORE', 'Input', {
    totalPoints: totalPoints.toFixed(1),
    w3Points:    w3Points.toFixed(1),
    rcs:         rcs.toFixed(1),
    sri:         sri.toFixed(1),
    age:         userAge
  });

  // Step 1: Band lookup — Y = RCS (primary 60%), X = SRI (secondary 40%)
  const yBand = bandNN6Capacity(rcs);
  const xBand = bandNN6Sustain(sri);
  debugLog('SCORE', `Bands | Y(RCS)=${yBand} X(SRI)=${xBand}`);

  // Step 2: Weighted matrix (60/40)
  const preConditioned = computeMatrix(yBand, xBand, 0.60, 0.40);
  debugLog('SCORE', `Pre-conditioned | 0.60×${BAND_PCT[yBand]} + 0.40×${BAND_PCT[xBand]} = ${preConditioned.toFixed(2)}`);

  if (preConditioned < 60 || preConditioned > 100) {
    debugError('SCORE', 'Pre-conditioned out of matrix range [60,100]', { preConditioned });
  }

  // Step 3: Age normalisation
  const preCondBand  = getPreCondBand(preConditioned);
  const ageBand      = getAgeBand(userAge);
  const ageNormFactor = AGE_NORM_MATRIX[preCondBand]?.[ageBand];

  if (ageNormFactor === undefined) {
    debugError('SCORE', 'Age norm factor lookup undefined', { preCondBand, ageBand });
  }

  debugLog('SCORE', `Age norm | ageBand=${ageBand} preCondBand=${preCondBand} factor=${ageNormFactor}`);

  // Step 4: Conditioned score
  const conditioned = guardNaN(
    Math.max(0, preConditioned * (ageNormFactor || 1)),
    0, 'conditioned'
  );
  debugLog('SCORE', `Conditioned | ${preConditioned.toFixed(2)} × ${ageNormFactor} = ${conditioned.toFixed(4)}`);

  // Step 5: Musculage  (musculage = age / (conditioned/100))
  let musculage;
  let musculageWarning = false;
  if (conditioned <= 0) {
    musculage = userAge * 3;
    musculageWarning = true;
    debugWarn('SCORE', 'conditioned=0, fallback musculage = age × 3');
  } else {
    musculage = userAge / (conditioned / 100);
  }
  musculage = guardNaN(musculage, userAge * 2, 'musculage');
  musculage = Math.round(musculage * 10) / 10;

  debugLog('SCORE', `FINAL MUSCULAGE | age=${userAge} conditioned=${conditioned.toFixed(2)} musculage=${musculage} → ${musculage < userAge ? 'YOUNGER ✓' : 'OLDER'}`);

  if (musculage < 5 || musculage > 150) {
    debugError('SCORE', 'Musculage out of sane range [5,150]', { musculage, userAge, conditioned });
  }

  // Interpretation
  const ageDiff = musculage - userAge;
  let interpretation;
  if (ageDiff < -5) {
    interpretation = 'Your reflex speed is tracking younger than your age — excellent hand-eye coordination!';
  } else if (ageDiff <= 5) {
    interpretation = 'Your reflex speed is right on track for your age. Keep up the regular practice!';
  } else if (ageDiff <= 15) {
    interpretation = 'Your reflex speed is a little below average for your age. Reaction-time exercises like Fish Tap can help improve it.';
  } else {
    interpretation = 'Your reflex speed needs attention. Regular hand-eye coordination training is recommended.';
  }

  // Recommendation
  let recTitle, recommendation;
  const pct = conditioned;
  if (pct >= 87.5) {
    recTitle = 'Excellent';
    recommendation = 'Outstanding reflex performance! You tracked and tapped fish even in the dense W3 window. Keep up fast reaction exercises to maintain this level.';
  } else if (pct >= 75) {
    recTitle = 'Good';
    recommendation = 'Good reflex speed. You performed well in the early windows. Focus on maintaining speed in the busier W3 window — that\'s where scores separate.';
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

  // Window-level scores for display
  const w1Pct = rawData.w1Points / 10 * 100;
  const w2Pct = rawData.w2Points / 30 * 100;
  const w3Pct = rawData.w3Points / 60 * 100;

  debugLog('SCORE', '=== SCORING PIPELINE COMPLETE ===');

  return {
    totalPoints:    Math.round(totalPoints * 10) / 10,
    w1Points:       Math.round((rawData.w1Points || 0) * 10) / 10,
    w2Points:       Math.round((rawData.w2Points || 0) * 10) / 10,
    w3Points:       Math.round(w3Points * 10) / 10,
    w1Pct:          Math.round(w1Pct),
    w2Pct:          Math.round(w2Pct),
    w3Pct:          Math.round(w3Pct),
    xBand,
    yBand,
    preConditioned: Math.round(preConditioned * 10) / 10,
    ageNormFactor,
    conditioned:    Math.round(conditioned * 10) / 10,
    ageBand,
    preCondBand,
    musculage,
    musculageWarning,
    ageDiff:        Math.round(ageDiff * 10) / 10,
    rcs:  Math.round(rcs * 10) / 10,
    sri:  Math.round(sri * 10) / 10,
    pointsPresented: Math.round(pointsPresented * 10) / 10,
    interpretation,
    recTitle,
    recommendation,
    plausible
  };
}
