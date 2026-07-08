/**
 * TypeScript types for FA8 Horse Stance Side Bend game engine.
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
  baseShoulderW: number;
  baseTorso: number;
  baseLowHipY: number;
  timestamp: number;
}

export interface CheckItem {
  label: string;
  pass: boolean;
}

export interface CalibrationUIState {
  message: string;
  checklist: CheckItem[];
  progress: number;
  timerText: string;
  showTimeout: boolean;
}

// ADDED 2026-07-07: one time-sampled lean reading for the report's Movement Over Time chart.
// t = seconds since play start; lean = signed lateral-lean degrees (+ right, − left).
export interface LeanSample {
  t: number;
  lean: number;
}

/** Shape returned by getRawData() / onComplete in activity.ts */
export interface RawGameData {
  testId: string;
  greenBusts: number;
  redBusts: number;
  misses: number;
  leftBends: number;
  rightBends: number;
  peakLeanL: number;
  peakLeanR: number;
  leanAsymmetry: number;
  foldFaults: number;
  stanceRiseFaults: number;
  elapsed: number;
  // ADDED 2026-07-07: per-frame (throttled) signed-lean series for the Movement Over Time chart.
  leanSeries: LeanSample[];
}

/** HUD state pushed to onHUDUpdate every frame */
export interface HUDState {
  hudScore: number;
  repIndex: number;
  totalReps: number;
  redBusts: number;
  greenBusts: number;
  remaining: number;
  side: string;
  // ADDED 2026-07-07: big dynamic bottom-instruction text for the production HUD.
  instruction: string;
}

/** Pop effect entry — green hit or red fault burst */
export interface PopEffect {
  x: number;
  y: number;
  startTime: number;
  color: string;
  label: string;
}

/** Live computed target positions for the current rep */
export interface TargetData {
  T1: { x: number; y: number };
  T2: { x: number; y: number };
  radius: number;
  forwardFold: boolean;
  inHorseStance: boolean;  // now aliases inSquat (strict knee-relative squat gate)
  // ADDED 2026-07-08: strict-sequence gates.
  inSquat: boolean;        // knees bent below KNEE_BEND_MAX (scale-invariant squat gate)
  armsOverhead: boolean;   // both wrists above the shoulders (prep gesture)
  kneeAngle: number;       // avg knee-flexion angle (deg) — for debug/tuning
  shoulderMid: { x: number; y: number };
  hipMid: { x: number; y: number };
  side: string;
  sideSign: number;
}
