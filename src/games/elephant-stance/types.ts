/**
 * TypeScript types for KS4 Elephant Stance game engine.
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
  shoulderW:  number;
  standHipY:  number;
  standKneeY: number;
  thighLen:   number;
  lAnkleX:    number;
  rAnkleX:    number;
  heelGapL:   number;
  heelGapR:   number;
  torso:      number;
  timestamp:  number;
}

export interface RawGameData {
  testId:        string;
  greenBusts:    number;
  redBusts:      number;
  cycles:        number;
  depthAchieved: number;
  maxHoldMs:     number;
  caveFaultL:    number;
  caveFaultR:    number;
  heelFaultL:    number;
  heelFaultR:    number;
  leanFaults:    number;
  formScore:     number;
  elapsed:       number;
}

export interface HUDState {
  score:     number;
  cycle:     number;
  totalCycles: number;
  redBusts:  number;
  greenBusts: number;
  timerText: string;
  phase:     string;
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

export interface PopEffect {
  x:         number;
  y:         number;
  startTime: number;
  color:     string;
  label:     string;
}

export interface TargetPositions {
  KNEE_L:    { x: number; y: number };
  KNEE_R:    { x: number; y: number };
  HIP_DEPTH: { x: number; y: number };
  CAVE_L:    { x: number; y: number };
  CAVE_R:    { x: number; y: number };
  radius:    number;
  hipMid:    { x: number; y: number };
  kneeMid:   { x: number; y: number };
}

export interface CycleBannerState {
  visible:        boolean;
  completedCycle: number;
  nextCycle:      number;
}
