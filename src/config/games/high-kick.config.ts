import type { GameConfig } from './types';

export const highKickConfig: GameConfig = {
  id: 'high-kick',
  name: 'High Front Kick',
  category: 'mobility',
  difficulty: 2,
  durationSeconds: 75,
  isKriya360: true,
  isVisible: true,
  sortOrder: 3,
  description:
    'Kick each leg up through four orb tiers — waist, chest, shoulder, head — to measure hip flexion ROM. Three kicks per leg, both sides, with automatic leg-switch calibration.',

  detailedInstructions: {
    title: 'High Front Kick — Assessment',
    subtitle: 'Kick your leg up to burst orbs. Higher kick = more orbs burst = better hip flexion ROM score.',
    quickSteps: [
      'Stand about 2 metres from the camera so your full body — head to feet — is visible.',
      'Keep both feet flat on the floor during calibration. The system locks your shoulder width as your body scale reference.',
      'When play begins, kick your front leg straight up. Burst as many orbs as you can — waist (3 pts), chest (4 pts), shoulder (5 pts), head (6 pts).',
      'Keep your trunk upright — leaning sideways triggers a lean penalty and subtracts points.',
      'After 3 kicks on your first leg, a switch prompt appears. Stand level, then kick with your other leg for 3 more reps.',
      'Your Mobility Age is computed from total orb busts and lean penalties, age-normalised by cohort.',
    ],
    safetyNotice: 'Stop immediately if you feel pain in your hip, knee, or lower back. Ensure clear space around you. Consult a physician before starting if you have any existing joint or mobility issues.',
  },

  instructions: [
    { image: '', text: 'Stand 2 metres from the camera so your full body is visible — head to feet.' },
    { image: '', text: 'Keep both feet flat on the floor during calibration. Stay still until the ring fills.' },
    { image: '', text: 'Kick your front leg straight up — burst the orbs: waist, chest, shoulder, head.' },
    { image: '', text: 'Keep your trunk upright — leaning sideways gives a lean penalty.' },
    { image: '', text: 'After 3 kicks, switch legs when prompted. Then kick 3 more reps with the other leg.' },
  ],

  calibration: {
    requiredLandmarks: [
      'NOSE',
      'LEFT_SHOULDER', 'RIGHT_SHOULDER',
      'LEFT_HIP', 'RIGHT_HIP',
      'LEFT_ANKLE', 'RIGHT_ANKLE',
    ],
    confidenceThreshold: 0.35,
    instruction: 'Stand so your full body is visible from head to feet, with both feet flat on the floor.',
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
      { ageMin: 60, ageMax: 69, gender: 'all', excellent: 75, good: 60, fair: 40, poor: 20 },
      { ageMin: 70, ageMax: 99, gender: 'all', excellent: 70, good: 55, fair: 35, poor: 15 },
    ],
  },
};
