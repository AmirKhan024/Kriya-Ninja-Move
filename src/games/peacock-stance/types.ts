/**
 * TypeScript types for the BB6 Peacock Stance game engine.
 */

export interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface CalibrationData {
  baseShoulderW: number;
  liftedSide: 'left' | 'right';
  standingAnkleY: number;
  lShoulderX: number;
  rShoulderX: number;
  shoulderMidY: number;
  timestamp: number;
}

export interface CheckItem {
  label: string;
  pass: boolean;
}

export interface RawGameData {
  testId: string;
  greenBusts: number;
  redBusts: number;
  penalLevel3Count: number;
  penalL3Points: number;
  leg1Green: number;
  leg1Red: number;
  leg1MaxSway: number;
  leg2Green: number;
  leg2Red: number;
  leg2MaxSway: number;
  maxSwayDeg: number;
  elapsed: number;
}

export interface HUDState {
  hudScore: number;
  rep: number;
  repsPerLeg: number;
  legLabel: string;
  greenBusts: number;
  redBusts: number;
  timerRemaining: number;
  reachEMA: number;
}

export interface CalibrationUIState {
  message: string;
  checklist: CheckItem[];
  progress: number;
  timerText: string;
  showTimeout: boolean;
}

export type FrameCallback = (
  lm: NormalizedLandmark[] | null,
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
) => void;
