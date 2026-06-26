/**
 * TypeScript types for NN6 Fish Tap game engine.
 */

export interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface CalibrationData {
  shoulderWidth: number;
  shoulderMidY: number;
  hipY: number;
  timestamp: number;
}

export interface CheckItem {
  label: string;
  pass: boolean;
}

export interface Fish {
  id: number;
  cx: number;
  cy: number;
  radius: number;
  tapped: boolean;
  alpha: number;
  fadeStart: number;
  window: number;
  speed: number;
}

export interface PopEffect {
  cx: number;
  cy: number;
  radius: number;
  startTime: number;
}

export interface HUDState {
  totalPoints: number;
  remaining: number;
  gameWindow: number;
  hits: number;
}

export interface RawGameData {
  testId: string;
  level: number;
  w1Taps: number;
  w2Taps: number;
  w3Taps: number;
  spawnedW1: number;
  spawnedW2: number;
  spawnedW3: number;
  w1Points: number;
  w2Points: number;
  w3Points: number;
  sharkPenalties: number;
  totalPoints: number;
  hits: number;
  misses: number;
  missW1: number;
  missW2: number;
  missW3: number;
  elapsed: number;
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
