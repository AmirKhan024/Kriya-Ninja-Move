import type { GameConfig } from './types';

export const crossBodyReachConfig: GameConfig = {
  id: 'cross-body-reach',
  name: 'Cross-Body Reach',
  category: 'mobility',
  difficulty: 2,
  durationSeconds: 120,
  isKriya360: true,
  isVisible: true,
  sortOrder: 15,
  description:
    'Sweep each arm across your chest toward the opposite shoulder — measures shoulder horizontal-adduction mobility and left/right symmetry, up to 10 reaches per arm.',

  detailedInstructions: {
    title: 'Cross-Body Reach — Assessment',
    subtitle: 'Sweep each arm across your chest, one at a time, with control. Up to 10 reaches per arm.',
    quickSteps: [
      'Place your device so the camera can see you from head to hips — stand back about 2 metres, facing the camera.',
      'Stand tall, shoulders relaxed and square to the camera, arms down.',
      'When prompted, raise your left arm to shoulder height and reach it across your body toward your right shoulder. Hold for 2 seconds, then return. Up to 10 left-arm reaches.',
      'The timer pauses for a short changeover while your stance is re-checked.',
      'Raise your right arm and reach it across toward your left shoulder. Hold for 2 seconds, then return. Up to 10 right-arm reaches.',
      'Keep your shoulders square and level throughout — don’t twist your torso or shrug.',
    ],
    safetyNotice:
      'Sweep your arm across your chest slowly and only within a comfortable range — never force or bounce it. Stop if you feel any shoulder or neck pain. This is a wellness check, not a medical diagnosis.',
  },

  instructions: [
    { image: '', text: 'Stand about 2 metres from the camera, facing it, so your head, shoulders and both arms are visible.' },
    { image: '', text: 'Stand tall, shoulders square and relaxed, arms down.' },
    { image: '', text: 'Reach your left arm across your chest toward your right shoulder — hold 2 seconds. Up to 10 reps.' },
    { image: '', text: 'Short changeover pause while your stance is re-checked.' },
    { image: '', text: 'Reach your right arm across your chest toward your left shoulder — hold 2 seconds. Up to 10 reps.' },
  ],

  calibration: {
    requiredLandmarks: [
      'LEFT_SHOULDER',   'RIGHT_SHOULDER',
      'LEFT_ELBOW',      'RIGHT_ELBOW',
      'LEFT_WRIST',      'RIGHT_WRIST',
      'LEFT_HIP',        'RIGHT_HIP',
    ],
    confidenceThreshold: 0.35,
    instruction:
      'Step back so I can see your head, shoulders and both arms, then stand tall and still, shoulders square.',
    requireDistanceBand:     true,
    requireStandingStraight: true,
    requireArmsRelaxed:      true,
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
