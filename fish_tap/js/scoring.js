// scoring.js — NN6 Fish Tap scoring pipeline
// Raw data → bands → MATRIX_70_30 → age norm → conditioned → musculage
// Thresholds from kriya-move-game-library.md §NN6 Scoring

import { debugLog, debugError, debugWarn, guardNaN } from './debug.js';

// ============================================================
// Band score lookup: index 0..4 → percentage score
// ============================================================
const BAND_PCT = [61, 71, 81, 91, 100];

// X axis (70%): totalPoints (0–100)
function bandNN6Total(p) {
  if (p >= 85) return 4;
  if (p >= 70) return 3;
  if (p >= 55) return 2;
  if (p >= 40) return 1;
  return 0;
}

// Y axis (30%): w3Points (0–60)
function bandNN6Late(p) {
  if (p >= 48) return 4;
  if (p >= 36) return 3;
  if (p >= 24) return 2;
  if (p >= 12) return 1;
  return 0;
}

// MATRIX_70_30: preCond = 0.70 * BAND_PCT[xBand] + 0.30 * BAND_PCT[yBand]
function computeMatrix70_30(xBand, yBand) {
  return 0.70 * BAND_PCT[xBand] + 0.30 * BAND_PCT[yBand];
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

  debugLog('SCORE', 'Input', {
    totalPoints: totalPoints.toFixed(1),
    w3Points:    w3Points.toFixed(1),
    age:         userAge
  });

  // Step 1: Band lookup
  const xBand = bandNN6Total(totalPoints);
  const yBand = bandNN6Late(w3Points);
  debugLog('SCORE', `Bands | X(total)=${xBand} Y(w3)=${yBand}`);

  // Step 2: MATRIX_70_30
  const preConditioned = computeMatrix70_30(xBand, yBand);
  debugLog('SCORE', `Pre-conditioned | 0.70×${BAND_PCT[xBand]} + 0.30×${BAND_PCT[yBand]} = ${preConditioned.toFixed(2)}`);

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
    interpretation,
    recTitle,
    recommendation,
    plausible
  };
}
