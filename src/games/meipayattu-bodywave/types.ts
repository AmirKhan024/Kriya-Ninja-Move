/**
 * TypeScript types for KS5 Meipayattu Body Wave game engine.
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
  shoulderW:      number;
  standKneeY:     number;
  standHipY:      number;
  standShoulderY: number;
  noseY:          number;
  wristLowY:      number;
  timestamp:      number;
}

export interface RawGameData {
  testId:           string;
  greenBusts:       number;
  redBusts:         number;
  misses:           number;
  waves:            number;
  avgSmoothness:    number;
  smoothnessByWave: number[];
  overheadReached:  number;
  elapsed:          number;
}

export interface HUDState {
  wave:       number;
  greenBusts: number;
  redBusts:   number;
  hudScore:   number;
  remaining:  number;  // seconds remaining (0 before tStart set)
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

// Zone position (normalized)
export interface ZonePos {
  i:    number;
  name: string;
  x:    number;
  y:    number;
}

// Pop effect for canvas rendering
export interface PopEffect {
  x:         number;
  y:         number;
  startTime: number;
  color:     string;
  label:     string;
}
