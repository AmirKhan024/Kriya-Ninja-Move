/**
 * TypeScript types for FA6 Flamingo Shoulder Sunrise game engine.
 */

export interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface CheckItem {
  label: string;
  pass: boolean;
}

/** Snapshot from pre-calib phase */
export interface PreCalibSnapshot {
  armLengthNorm: number;
  standingAnkleYNorm: number;
  lAnkleXNorm: number;
  rAnkleXNorm: number;
  lShoulderXNorm: number;
  rShoulderXNorm: number;
  lShoulderYNorm: number;
  rShoulderYNorm: number;
}

/** Full calibration result passed from calibration engine to activity engine */
export interface CalibrationData {
  armLengthNorm: number;
  liftedSide: 'left' | 'right' | null;
  liftedAnkleXNorm: number;
  standingAnkleYNorm: number;
  liftedAnkleXNorm_L: number;
  liftedAnkleXNorm_R: number;
  lShoulderXNorm: number;
  rShoulderXNorm: number;
  lShoulderYNorm: number;
  rShoulderYNorm: number;
  timestamp: number;
}

// ADDED 2026-07-07: one time-sampled arm-angle reading for the report's
// "Movement Over Time" line chart. t = seconds since play start; l/r = shoulder-flexion deg.
export interface AngleSample {
  t: number;
  l: number;
  r: number;
}

/** Raw data from activity engine — passed to scoring and report */
export interface RawGameData {
  testId: string;
  leg1GreenHits: number;
  leg2GreenHits: number;
  leg1RedPops: number;
  leg2RedPops: number;
  leg1Net: number;
  leg2Net: number;
  totalScore: number;
  paaLeftArm: number;
  paaRightArm: number;
  liftedFirst: string;
  elapsed: number;
  // ADDED 2026-07-07: per-frame (throttled) arm-angle series for the Movement Over Time chart.
  angleSeries: AngleSample[];
}

/** HUD state pushed to React on every game frame */
export interface HUDState {
  legNum: number;
  greenHits: number;
  reps: number;
  redPops: number;
  leg1Net: number;
  leg2Net: number;
  total: number;
  phaseState: string;
  // ADDED 2026-07-07: production-style top banner needs elapsed time, live arm angle,
  // a big dynamic bottom instruction, and a symmetry read-out.
  elapsedSec: number;
  armAngle: number;
  instruction: string;
  symmetryPct: number;
}

/** Switch-prompt countdown state */
export interface SwitchState {
  active: boolean;
  secsLeft: number;
}

/** Pop effect entry for green/red ball pops */
export interface PopEffect {
  x: number;
  y: number;
  startTime: number;
  color: string;
  label: string;
}

export type FrameCallback = (
  lm: NormalizedLandmark[] | null,
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
) => void;
