import type { GameConfig } from './types';

export const chuvadukalFootworkConfig: GameConfig = {
  id: 'chuvadukal-footwork',
  name: 'Chuvadukal Footwork',
  category: 'reflex',
  difficulty: 2,
  durationSeconds: 75,
  isKriya360: false,
  isVisible: true,
  sortOrder: 6,
  description:
    'Step on green floor targets before they close, avoid red traps — three escalating tiers (Warm-up, Build, Surge) test lower-limb reaction speed across 24 targets.',

  detailedInstructions: {
    title: 'Chuvadukal Footwork — Assessment',
    subtitle: 'Step on green targets as they appear at your feet. Avoid red traps. Three tiers of increasing speed test your lower-limb reaction.',
    quickSteps: [
      'Stand about 1.5–2 metres from the camera so your full body is visible from head to feet.',
      'Stand with feet roughly shoulder-width apart, flat on the floor.',
      'A 3-second countdown will start — get ready!',
      'Step on green targets when they appear. Step away before the ring closes.',
      'Avoid red traps — stepping on them deducts points.',
      'Tier 1 (Warm-up): slow targets · Tier 2 (Build): medium · Tier 3 (Surge): fast.',
      '24 total targets across 75 seconds — score as many steps as you can.',
    ],
    safetyNotice: 'Ensure a clear, non-slip floor with space to step in all directions. Stop if you feel dizzy or lose balance. Consult a physician before starting if you have balance or lower-limb issues.',
  },

  instructions: [
    { image: '', text: 'Stand 1.5–2 metres from the camera so your full body is visible, including feet.' },
    { image: '', text: 'Stand with feet shoulder-width apart, flat on the floor, for calibration.' },
    { image: '', text: 'When the countdown ends, step on green targets as they appear at your feet.' },
    { image: '', text: 'Avoid red trap discs — they appear during the rest interval between targets.' },
    { image: '', text: 'Three tiers: Warm-up (2s window) → Build (1.4s) → Surge (0.9s). 24 targets total, 75 seconds.' },
  ],

  calibration: {
    requiredLandmarks: [
      'LEFT_SHOULDER', 'RIGHT_SHOULDER',
      'LEFT_HIP', 'RIGHT_HIP',
      'LEFT_ANKLE', 'RIGHT_ANKLE',
      'LEFT_FOOT_INDEX', 'RIGHT_FOOT_INDEX',
    ],
    confidenceThreshold: 0.5,
    instruction: 'Stand so your full body is visible from head to feet, feet shoulder-width apart.',
    requireDistanceBand:     true,
    requireStandingStraight: true,
    requireArmsRelaxed:      false,
  },

  scoring: {
    metric: 'accuracy_percent',
    higherIsBetter: true,
    bands: [
      { ageMin: 18, ageMax: 39, gender: 'all', excellent: 92, good: 78, fair: 60, poor: 40 },
      { ageMin: 40, ageMax: 49, gender: 'all', excellent: 88, good: 74, fair: 55, poor: 35 },
      { ageMin: 50, ageMax: 59, gender: 'all', excellent: 83, good: 69, fair: 50, poor: 30 },
      { ageMin: 60, ageMax: 69, gender: 'all', excellent: 78, good: 63, fair: 44, poor: 25 },
      { ageMin: 70, ageMax: 99, gender: 'all', excellent: 72, good: 57, fair: 38, poor: 20 },
    ],
  },
};
