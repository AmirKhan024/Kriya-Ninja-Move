/**
 * TypeScript types for NN8 Snake Strike game engine.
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
  shoulderW:    number;
  coilHipY:     number;
  shoulderMidY: number;
  floorY:       number;
  overheadY:    number;
  centreX:      number;
  timestamp:    number;
}

export interface RawGameData {
  testId:           string;
  greenBusts:       number;
  redBusts:         number;
  misses:           number;
  targetsPresented: number;
  trapStrikes:      number;
  stanceRiseFaults: number;
  hitsFirstHalf:    number;
  hitsSecondHalf:   number;
  avgReactionMs:    number | null;
  leftHandHits:     number;
  rightHandHits:    number;
  elapsed:          number;
}

export interface HUDState {
  hudScore:    number;
  tierName:    string;
  tierIndex:   number;
  greenBusts:  number;
  redBusts:    number;
  remaining:   number;
  recoilReady: boolean;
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

// Active green target
export interface GreenTarget {
  kind:               'green';
  x:                  number;
  y:                  number;
  radiusNorm:         number;
  spawnT:             number;
  lifespan:           number;
  handsOutsideAtSpawn: { L: boolean; R: boolean };
  resolved:           boolean;
}

// Active red trap
export interface RedTrap {
  kind:               'red';
  x:                  number;
  y:                  number;
  radiusNorm:         number;
  spawnT:             number;
  lifespan:           number;
  handsOutsideAtSpawn: { L: boolean; R: boolean };
  resolved:           boolean;
}

export interface PopEffect {
  x:         number;
  y:         number;
  startTime: number;
  color:     string;
  label:     string;
}
