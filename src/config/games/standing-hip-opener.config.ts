import type { GameConfig } from './types';

export const standingHipOpenerConfig: GameConfig = {
  id: 'standing-hip-opener',
  name: 'Standing Hip Opener',
  category: 'mobility',
  difficulty: 2,
  durationSeconds: 120,
  isKriya360: true,
  isVisible: true,
  sortOrder: 13,
  description:
    'Stand on one leg and lift the other out to the side — measures hip abduction capacity and left/right symmetry with up to 10 raises per leg.',

  detailedInstructions: {
    title: 'Standing Hip Opener — Assessment',
    subtitle: 'Lift each leg out to the side, one at a time, with control. Up to 10 raises per leg.',
    quickSteps: [
      'Place your device so the camera can see you from head to feet — stand back about 2–3 metres, facing the camera.',
      'Stand tall, feet about hip-width apart, body upright — the movement is the leg opening to the side, not the body leaning.',
      'When prompted, shift onto your right leg and lift your left leg out to the side. Hold for 2 seconds, then lower. Up to 10 left-leg raises.',
      'The timer pauses for a short changeover while your stance is re-checked.',
      'Shift onto your left leg and lift your right leg out to the side. Hold for 2 seconds, then lower. Up to 10 right-leg raises.',
      'Keep your body upright throughout and don’t hold onto anything for support.',
    ],
    safetyNotice:
      'Stand next to a wall or sturdy chair you can lightly touch only if you lose balance. Lift your leg out to the side slowly and with control — don’t swing or fling it. Stop if you feel pain. This is a wellness check, not a medical diagnosis.',
  },

  instructions: [
    { image: '', text: 'Stand 2–3 metres from the camera, facing it, so your feet are fully visible.' },
    { image: '', text: 'Stand tall, feet hip-width apart, body upright.' },
    { image: '', text: 'Standing on your right leg, lift your left leg out to the side — hold 2 seconds. Up to 10 reps.' },
    { image: '', text: 'Short changeover pause while your stance is re-checked.' },
    { image: '', text: 'Standing on your left leg, lift your right leg out to the side — hold 2 seconds. Up to 10 reps.' },
  ],

  calibration: {
    requiredLandmarks: [
      'LEFT_SHOULDER',   'RIGHT_SHOULDER',
      'LEFT_HIP',        'RIGHT_HIP',
      'LEFT_KNEE',       'RIGHT_KNEE',
      'LEFT_ANKLE',      'RIGHT_ANKLE',
    ],
    confidenceThreshold: 0.35,
    instruction:
      'Step back so I can see you from head to feet, then stand tall and still, feet hip-width apart.',
    requireDistanceBand:     true,
    requireStandingStraight: true,
    requireArmsRelaxed:      false,
  },

  scoring: {
    metric: 'accuracy_percent',
    higherIsBetter: true,
    bands: [
      { ageMin: 18, ageMax: 39, gender: 'all', excellent: 90, good: 75, fair: 55, poor: 35 },
      { ageMin: 40, ageMax: 49, gender: 'all', excellent: 85, good: 70, fair: 50, poor: 30 },
      { ageMin: 50, ageMax: 59, gender: 'all', excellent: 80, good: 65, fair: 45, poor: 25 },
      { ageMin: 60, ageMax: 69, gender: 'all', excellent: 75, good: 60, fair: 40, poor: 22 },
      { ageMin: 70, ageMax: 99, gender: 'all', excellent: 70, good: 55, fair: 35, poor: 18 },
    ],
  },
};
