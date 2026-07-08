import type { GameConfig } from './types';

export const snakeStrikeConfig: GameConfig = {
  id: 'snake-strike',
  name: 'Snake Strike',
  category: 'reflex',
  difficulty: 3,
  durationSeconds: 75,
  isKriya360: false,
  isVisible: true,
  sortOrder: 7,
  description:
    'From a low snake coil stance, strike green targets and avoid red traps across three speed tiers (Coil → Strike → Venom) — 18 total targets test upper-limb reaction reflex.',

  detailedInstructions: {
    title: 'Snake Strike — Assessment',
    subtitle: 'Adopt a low snake coil stance and strike the green targets as they appear. Avoid red traps. Stay low throughout.',
    quickSteps: [
      'Stand so your FULL BODY (head to ankles) is visible in frame.',
      'Adopt a low coil stance — bend your knees deeply, keep both hands at your sides.',
      'When a green disc appears, strike it with your wrist or hand, then RECOIL back to your sides.',
      'If a red disc appears, DO NOT strike it — wait for it to disappear.',
      'Stay in the low coil stance throughout; rising up triggers a red penalty.',
      'Three speed tiers: Coil (slow) → Strike (medium) → Venom (fast) — 6 targets each.',
      '75 seconds total. Score is based on clean strikes and red events avoided.',
    ],
    safetyNotice:
      'Clear the space around you before striking. Move within a comfortable range; do not over-extend. Skip if you have shoulder, back, hip, or knee pain. Consult a physician before starting.',
  },

  instructions: [
    { image: '', text: 'Stand so your full body is visible — head to ankles in frame.' },
    { image: '', text: 'Adopt the snake coil stance: knees bent low, both hands at your sides.' },
    { image: '', text: 'Strike green discs with your wrist or hand, then recoil immediately.' },
    { image: '', text: 'Avoid red trap discs — striking them costs you points.' },
    { image: '', text: '75 seconds, three speed tiers. Stay low and recoil between every strike.' },
  ],

  calibration: {
    requiredLandmarks: [
      'LEFT_SHOULDER',  'RIGHT_SHOULDER',
      'LEFT_WRIST',     'RIGHT_WRIST',
      'LEFT_HIP',       'RIGHT_HIP',
      'LEFT_KNEE',      'RIGHT_KNEE',
      'LEFT_ANKLE',     'RIGHT_ANKLE',
    ],
    confidenceThreshold: 0.35,
    instruction: 'Adopt a low coiled stance — knees bent, hands at sides, ready to strike.',
    requireDistanceBand:     true,
    requireStandingStraight: false,
    requireArmsRelaxed:      false,
  },

  scoring: {
    metric: 'accuracy_percent',
    higherIsBetter: true,
    bands: [
      { ageMin: 18, ageMax: 39, gender: 'all', excellent: 90, good: 75, fair: 55, poor: 35 },
      { ageMin: 40, ageMax: 49, gender: 'all', excellent: 85, good: 70, fair: 50, poor: 30 },
      { ageMin: 50, ageMax: 59, gender: 'all', excellent: 80, good: 65, fair: 45, poor: 25 },
      { ageMin: 60, ageMax: 69, gender: 'all', excellent: 75, good: 60, fair: 40, poor: 20 },
      { ageMin: 70, ageMax: 99, gender: 'all', excellent: 70, good: 55, fair: 35, poor: 15 },
    ],
  },
};
