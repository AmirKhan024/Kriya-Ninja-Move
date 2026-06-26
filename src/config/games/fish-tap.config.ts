import type { GameConfig } from './types';

export const fishTapConfig: GameConfig = {
  id: 'fish-tap',
  name: 'Fish Tap',
  category: 'reflex',
  difficulty: 1,
  durationSeconds: 30,
  isKriya360: false,
  isVisible: true,
  sortOrder: 1,
  description:
    'Tap swimming fish with your hands as they pass — three windows of escalating density test your reflex speed.',

  detailedInstructions: {
    title: 'Fish Tap — Reflex Assessment',
    subtitle: 'Tap the fish with your hands as they swim across the screen. Three windows; fish get faster.',
    quickSteps: [
      'Stand about 1.5 metres from the camera so your upper body and both arms are visible.',
      'Hold both arms out slightly so your hands are in frame.',
      'When the fish appear, tap them with your hands or fingers before they swim off-screen.',
      'Window 1 (0–10s): slow fish · Window 2 (10–20s): medium · Window 3 (20–30s): fast',
      'Each tap earns points — more points for catching fish in the faster windows.',
    ],
    safetyNotice: 'Stop if you feel discomfort. This assessment requires rapid arm movements.',
  },

  instructions: [
    { image: '', text: 'Stand 1.5 metres from the camera so your upper body is visible.' },
    { image: '', text: 'Hold both arms out — hands must be visible on screen.' },
    { image: '', text: 'Tap fish as they swim across the screen — they move from right to left.' },
    { image: '', text: 'Fish get faster in each window. Stay sharp in Window 3!' },
    { image: '', text: '30 seconds total — score as many taps as you can.' },
  ],

  calibration: {
    requiredLandmarks: [
      'LEFT_SHOULDER', 'RIGHT_SHOULDER',
      'LEFT_HIP', 'RIGHT_HIP',
      'LEFT_WRIST', 'RIGHT_WRIST',
    ],
    confidenceThreshold: 0.3,
    instruction: 'Stand so your upper body and both arms are visible.',
    requireDistanceBand:     true,
    requireStandingStraight: false,
    requireArmsRelaxed:      false,
  },

  scoring: {
    metric: 'accuracy_percent',
    higherIsBetter: true,
    bands: [
      { ageMin: 18, ageMax: 39, gender: 'all', excellent: 95, good: 80, fair: 60, poor: 40 },
      { ageMin: 40, ageMax: 49, gender: 'all', excellent: 90, good: 75, fair: 55, poor: 35 },
      { ageMin: 50, ageMax: 59, gender: 'all', excellent: 85, good: 70, fair: 50, poor: 30 },
      { ageMin: 60, ageMax: 69, gender: 'all', excellent: 80, good: 65, fair: 45, poor: 25 },
      { ageMin: 70, ageMax: 99, gender: 'all', excellent: 75, good: 60, fair: 40, poor: 20 },
    ],
  },
};
