import type { GameConfig } from './types';

export const horseStanceSidebendConfig: GameConfig = {
  id: 'horse-stance-sidebend',
  name: 'Horse Stance Side Bend',
  category: 'mobility',
  difficulty: 2,
  durationSeconds: 90,
  isKriya360: true,
  isVisible: true,
  sortOrder: 4,
  description:
    'Hold a wide horse stance while bending sideways to reach two tiered targets — tests lateral spinal flexion ROM across six alternating reps (R-L-R-L-R-L).',

  detailedInstructions: {
    title: 'Horse Stance Side Bend — Assessment',
    subtitle: 'Hold a wide horse stance and reach sideways to hit two tiered targets. Six alternating reps, right and left.',
    quickSteps: [
      'Stand about 2 metres from the camera so your full body from head to ankles is visible.',
      'Take a wide horse stance — feet roughly twice shoulder-width apart, knees slightly bent, trunk upright.',
      'On each rep, bend sideways to reach the glowing green targets (T1 then T2). Stay facing the camera — do not twist or fold forward.',
      'Keep your hips low throughout — rising out of the horse stance triggers a compensation warning.',
      'After each bend, return to centre before the next rep begins. Six reps total (R-L-R-L-R-L).',
      'You have 90 seconds. Aim for clean bends with no forward fold.',
    ],
    safetyNotice:
      'Stop if you feel discomfort in your back, hips, or knees. This assessment requires lateral trunk bending. Consult a physician before starting if you have spinal or hip conditions.',
  },

  instructions: [
    { image: '', text: 'Stand 2 metres from the camera so your full body is visible.' },
    { image: '', text: 'Take a wide horse stance — feet apart, knees slightly bent.' },
    { image: '', text: 'Bend sideways to reach the green T1 then T2 targets. Do not twist forward.' },
    { image: '', text: 'Keep your hips low — rising out of the stance counts as a compensation.' },
    { image: '', text: 'Return upright between reps. Six bends total — 90 seconds.' },
  ],

  calibration: {
    requiredLandmarks: [
      'LEFT_SHOULDER',  'RIGHT_SHOULDER',
      'LEFT_HIP',       'RIGHT_HIP',
      'LEFT_WRIST',     'RIGHT_WRIST',
      'LEFT_KNEE',      'RIGHT_KNEE',
      'LEFT_ANKLE',     'RIGHT_ANKLE',
    ],
    confidenceThreshold: 0.35,
    instruction:
      'Take a wide horse stance — feet apart, knees bent, stand tall so your full body is visible.',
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
