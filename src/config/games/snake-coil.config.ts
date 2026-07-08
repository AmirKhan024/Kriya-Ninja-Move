import type { GameConfig } from './types';

export const snakeCoilConfig: GameConfig = {
  id:              'snake-coil',
  name:            'Snake Coil',
  category:        'mobility',
  difficulty:      3,
  durationSeconds: 90,
  isKriya360:      true,
  isVisible:       true,
  sortOrder:       9,
  description:
    'From a wide low snake coil stance, twist the thorax left and right through 12 alternating reps — tests isolated thoracic rotation with hip-square and stance-low compensation guards.',

  detailedInstructions: {
    title:    'Snake Coil — Assessment',
    subtitle: 'Hold a wide low stance and coil your thorax left and right through 12 alternating reps. Hip-square and stance-low guards detect compensation.',
    quickSteps: [
      'Stand about 1.5–2 metres from the camera so your full body and wrists are clearly visible.',
      'Take a wide low stance: feet at least 1.4× shoulder width apart, hips lowered like a squat.',
      'Face the camera directly — do not twist before the calibration confirms.',
      'When calibration passes, a coloured target ball will appear to the left or right.',
      'Rotate your thorax (upper back) toward the target and reach the ball with your wrist — keep hips square and stay low.',
      'After each rep, return to centre facing the camera. The next target will appear on the opposite side.',
      'Complete all 12 alternating reps (6 left, 6 right). Compensations (hip turn or stance rise) score as red events.',
    ],
    safetyNotice:
      'Rotate only within a comfortable, pain-free range. Skip if you have back, hip, or knee pain. Never force the twist. Consult a physician before starting if unsure.',
  },

  instructions: [
    { image: '', text: 'Stand 1.5–2 metres from the camera — full body must be visible.' },
    { image: '', text: 'Wide low stance: feet 1.4× shoulder width, hips lowered into a partial squat.' },
    { image: '', text: 'Face the camera squarely during calibration — hold still until the ring fills.' },
    { image: '', text: 'When the coloured ball appears, rotate your thorax and reach it with your wrist.' },
    { image: '', text: 'Keep hips square and stay low. Return to centre before the next ball appears.' },
    { image: '', text: '90 seconds total — 12 alternating reps (6 left, 6 right).' },
  ],

  calibration: {
    requiredLandmarks: [
      'LEFT_SHOULDER',  'RIGHT_SHOULDER',
      'LEFT_HIP',       'RIGHT_HIP',
      'LEFT_WRIST',     'RIGHT_WRIST',
      'LEFT_KNEE',      'RIGHT_KNEE',
      'LEFT_ANKLE',     'RIGHT_ANKLE',
    ],
    confidenceThreshold:  0.35,
    instruction:          'Take a wide low stance and face the camera squarely.',
    requireDistanceBand:  true,
    requireStandingStraight: true,
    requireArmsRelaxed:   false,
  },

  scoring: {
    metric:         'accuracy_percent',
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
