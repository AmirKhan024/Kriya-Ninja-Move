/**
 * TypeScript types for KS6 Snake Coil game engine.
 */

export type NormalizedLandmark = {
  x: number;
  y: number;
  z: number;
  visibility?: number;
};

export type FrameCallback = (
  lm: NormalizedLandmark[] | null,
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
) => void;

export interface CalibrationData {
  baseShoulderW: number;
  baseHipW:      number;
  lowHipY:       number;
  shoulderY:     number;
  zNoise:        number;
  timestamp:     number;
}

export interface RawGameData {
  testId:             string;  // 'KS6'
  greenBusts:         number;
  redBusts:           number;
  misses:             number;
  leftRotations:      number;
  rightRotations:     number;
  peakRotL:           number;
  peakRotR:           number;
  rotationAsymmetry:  number | null;
  hipTurnFaults:      number;
  stanceRiseFaults:   number;
  elapsed:            number;
}

export interface HUDState {
  hudScore:   number;
  greenBusts: number;
  redBusts:   number;
  repIndex:   number;
  curSide:    'R' | 'L' | '—';
  phase:      string;
  waitingReturn: boolean;
  timerText:  string;
}

export interface CheckItem {
  label: string;
  pass:  boolean;
}

export interface CalibrationUIState {
  message:     string;
  checklist:   CheckItem[];
  progress:    number;
  timerText:   string;
  showTimeout: boolean;
}

// Pop effect for canvas animations
export interface PopEffect {
  x:         number;
  y:         number;
  startTime: number;
  color:     string;
  label:     string;
}

// Rotation target on canvas
export interface RotTarget {
  x:      number;
  y:      number;
  side:   'R' | 'L';
  radius: number;
}
