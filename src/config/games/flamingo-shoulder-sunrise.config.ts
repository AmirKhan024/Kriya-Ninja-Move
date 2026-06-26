import type { GameConfig } from './types';

export const flamingoShoulderSunriseConfig: GameConfig = {
  id: 'flamingo-shoulder-sunrise',
  name: 'Flamingo Shoulder Sunrise',
  category: 'mobility',
  difficulty: 2,
  durationSeconds: 75,
  isKriya360: true,
  isVisible: true,
  sortOrder: 2,
  description:
    'Balance on one leg while sweeping your opposite arm in a sunrise arc — tests single-leg stability and shoulder mobility across six repetitions per side.',

  detailedInstructions: {
    title: 'Flamingo Shoulder Sunrise — Assessment',
    subtitle: 'Balance on one leg and raise both arms overhead to touch the green balls. Five reps per leg — keep your lifted foot off the ground!',
    quickSteps: [
      'Stand about 1.5–2 metres from the camera so your full body is visible from head to feet.',
      'Hold both arms relaxed at your sides until calibration completes.',
      'When prompted, lift one leg off the floor — hold it up and hold still to confirm.',
      'Raise both arms overhead to touch the green target balls; lower them to complete a rep.',
      'Keep your lifted leg raised throughout — touching the floor triggers a red-ball penalty.',
      'After 5 reps on leg 1 you will be prompted to switch to the other leg for 5 more reps.',
    ],
    safetyNotice: 'Stop if you feel ankle or knee pain. Clear a wide space around you. Skip this assessment if you have active balance or joint injuries.',
  },

  instructions: [
    { image: '', text: 'Stand 1.5–2 metres from the camera so your full body fits in frame.' },
    { image: '', text: 'Hold still with arms at your sides for the standing calibration.' },
    { image: '', text: 'Lift one leg when prompted — hold it raised to confirm.' },
    { image: '', text: 'Raise both arms overhead to touch the green balls — lower to complete a rep.' },
    { image: '', text: 'Keep your lifted leg off the floor — touching down costs you penalty points.' },
    { image: '', text: 'After 5 reps switch legs and repeat for another 5 reps.' },
  ],

  calibration: {
    requiredLandmarks: [
      'LEFT_SHOULDER',  'RIGHT_SHOULDER',
      'LEFT_HIP',       'RIGHT_HIP',
      'LEFT_ANKLE',     'RIGHT_ANKLE',
    ],
    confidenceThreshold: 0.35,
    instruction: 'Stand so your full body is visible — arms relaxed at sides.',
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
