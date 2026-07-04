/**
 * Game configuration types — mirrors Kriya V3 src/config/games/types.ts
 */

export type GameCategory = 'balance' | 'reflex' | 'rom' | 'mobility' | 'posture';

export type ScoringMetric =
  | 'duration_seconds'
  | 'rep_count'
  | 'angle_degrees'
  | 'reaction_time_ms'
  | 'sway_area_cm2'
  | 'hold_duration_seconds'
  | 'accuracy_percent'
  | 'distance_cm'
  | 'tap_score';

export interface ScoringBand {
  ageMin: number;
  ageMax: number;
  gender: 'male' | 'female' | 'all';
  excellent: number;
  good: number;
  fair: number;
  poor: number;
}

export interface GameBasicInfo {
  tagline: string;
  outcome: string;
  heroImage: string;
  highlights?: string[];
  durationLabel?: string;
  posture?: 'standing' | 'seated' | 'any';
}

export interface InstructionSlide {
  image: string;
  caption: string;
  stepTag?: string;
}

export interface DetailedInstructions {
  title: string;
  subtitle: string;
  quickSteps: string[];
  safetyNotice: string;
  imageSteps?: Array<{
    image: string;
    caption: string;
    stepTag?: string;
  }>;
}

export interface GameConfig {
  id: string;
  name: string;
  category: GameCategory;
  difficulty: 1 | 2 | 3;
  durationSeconds: number;
  isKriya360: boolean;
  isVisible?: boolean;
  sortOrder: number;
  description: string;
  basicInfo?: GameBasicInfo;
  swipeSlides?: InstructionSlide[];
  detailedInstructions?: DetailedInstructions;
  instructions: Array<{
    image: string;
    text: string;
  }>;
  calibration: {
    requiredLandmarks: string[];
    confidenceThreshold: number;
    instruction: string;
    requireDistanceBand?: boolean;
    requireStandingStraight?: boolean;
    requireArmsRelaxed?: boolean;
  };
  scoring: {
    metric: ScoringMetric;
    higherIsBetter: boolean;
    bands: ScoringBand[];
  };
}
