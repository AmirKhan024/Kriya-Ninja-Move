import type { GameConfig } from './types';

export const peacockStanceConfig: GameConfig = {
  id: 'peacock-stance',
  name: 'Peacock Stance',
  category: 'balance',
  difficulty: 3,
  durationSeconds: 75,
  isKriya360: false,
  isVisible: true,
  sortOrder: 10,
  description:
    'Single-leg balance — lift one leg and hit green arm targets while keeping standing posture.',

  detailedInstructions: {
    title: 'Peacock Stance — Lateral Arm Balance',
    subtitle: 'Stand on one leg, lift the other, and reach both arms to hit the green balls.',
    quickSteps: [
      'Stand 2 metres from the camera so your full body is visible from head to feet.',
      'Lift one leg off the floor and keep it raised throughout.',
      'Spread both arms out wide to shoulder height to hit the green side balls.',
      'Then raise both wrists to hit the overhead head target.',
      'Keep your standing knee and trunk straight — avoid collapsing.',
    ],
    safetyNotice: 'Stop immediately if you feel dizzy, off-balance, or have ankle/knee pain.',
  },

  instructions: [
    { image: '', text: 'Stand 2 metres from the camera so head, shoulders, and feet are all visible.' },
    { image: '', text: 'Lift one leg and hold it off the floor.' },
    { image: '', text: 'Spread both arms wide at shoulder height to hit the two green side balls.' },
    { image: '', text: 'Once both side balls are hit, raise both wrists to tap the purple head target.' },
    { image: '', text: 'Keep your standing leg straight and trunk upright — no crouching.' },
  ],

  calibration: {
    requiredLandmarks: [
      'NOSE',
      'LEFT_SHOULDER', 'RIGHT_SHOULDER',
      'LEFT_HIP', 'RIGHT_HIP',
      'LEFT_ANKLE', 'RIGHT_ANKLE',
      'LEFT_WRIST', 'RIGHT_WRIST',
    ],
    confidenceThreshold: 0.35,
    instruction: 'Lift one leg and spread both arms out wide at shoulder height.',
    requireDistanceBand:    false,
    requireStandingStraight: false,
    requireArmsRelaxed:     false,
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
