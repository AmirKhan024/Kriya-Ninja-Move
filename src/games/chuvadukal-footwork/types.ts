/**
 * TypeScript types for NN7 Chuvadukal Footwork game engine.
 */

export interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export type FrameCallback = (
  lm: NormalizedLandmark[] | null,
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
) => void;

export interface CalibrationData {
  baseShoulderW:  number;
  baseHomeX:      number;
  baseFloorY:     number;
  baseLegLength:  number;
  baseStepReachX: number;
  baseStepReachY: number;
  timestamp:      number;
}

export interface CheckItem {
  label: string;
  pass:  boolean;
}

export interface GreenTarget {
  slotMX:           number;
  slotMY:           number;
  spawnTX:          number;
  spawnTY:          number;
  spawnT:           number;
  lifespan:         number;
  feetOutsideAtSpawn: { L: boolean; R: boolean };
  resolved:         boolean;
}

export interface RedTarget {
  slotMX:           number;
  slotMY:           number;
  spawnTX:          number;
  spawnTY:          number;
  spawnT:           number;
  lifespan:         number;
  feetOutsideAtSpawn: { L: boolean; R: boolean };
  resolved:         boolean;
}

export interface PopEffect {
  x:         number;
  y:         number;
  startTime: number;
  color:     string;
  label:     string;
}

export interface TierBanner {
  text:      string;
  showUntil: number;
  color:     string;
}

export interface HUDState {
  hudScore:      number;
  tierIndex:     number;
  tierName:      string;
  remainSeconds: number;
  greenBusts:    number;
  redBusts:      number;
}

export interface RawGameData {
  testId:           string;
  greenBusts:       number;
  redBusts:         number;
  misses:           number;
  targetsPresented: number;
  hitsFirstHalf:    number;
  hitsSecondHalf:   number;
  avgReactionMs:    number | null;
  leftFootHits:     number;
  rightFootHits:    number;
  elapsed:          number;
}

export interface CalibrationUIState {
  message:     string;
  checklist:   CheckItem[];
  progress:    number;
  timerText:   string;
  showTimeout: boolean;
}
