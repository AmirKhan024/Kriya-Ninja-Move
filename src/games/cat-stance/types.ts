/**
 * TypeScript types for the BB7 Cat Stance game engine.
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

export interface Vec3 extends Vec2 {
  z: number;
}

/** Persists between set 0 and set 1 calibration */
export interface CalibrationBaseData {
  shoulderW: number;
  legLength: number;
  torso: number;
  floorY: number;
  captured: boolean;
}

/** Full personalised baseline captured at end of stage C */
export interface Baseline {
  backAnkle: NormalizedLandmark;
  frontAnkle: NormalizedLandmark;
  frontFootRest: NormalizedLandmark;
  comNeutral: Vec3;
  comFrontVec: Vec2;
  frontHeelRestY: number;
  backKneeBase: number;
  swayBaseline: Vec2;
  shoulderW: number;
  legLength: number;
  floorY: number;
  tapRadius: number;
  tapReach: number;
  WEIGHT_BACK_RADIUS: number;
  backSide: 'RIGHT' | 'LEFT';
  setIndex: number;
}

export interface CheckItem {
  label: string;
  pass: boolean;
}

/** Per-set statistics */
export interface SetData {
  cleanTaps: number;
  compHits: number;
  misses: number;
  score: number;
  compEvents: {
    wt: number;
    bh: number;
    fp: number;
  };
}

/** Full raw data returned after both sets */
export interface RawGameData {
  sets: [SetData, SetData];
  totalCleanTaps: number;
  totalCompHits: number;
  totalMisses: number;
  legAsymmetry: number;
}

/** Player profile collected during age/gender layer */
export interface PlayerProfile {
  name: string;
  age: number;
  gender: string;
}

/** CDE pipeline result from scoring engine */
export interface CDEResult {
  xb: number;
  yb: number;
  preCondPct: number;
  cohort: number;
  factor: number;
  conditionedPct: number;
  penalPoints: number;
  effectivePct: number;
  displayScore: number;
  musculage: number;
}

/** Frame callback type used by detection loop */
export type FrameCallback = (
  lm: NormalizedLandmark[] | null,
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
) => void;

/** Landmark role assignments for a given set */
export interface LandmarkRoles {
  backAnkle: NormalizedLandmark;
  frontAnkle: NormalizedLandmark;
  backKnee: NormalizedLandmark;
  frontKnee: NormalizedLandmark;
  backHip: NormalizedLandmark;
  frontHip: NormalizedLandmark;
  frontHeel: NormalizedLandmark;
  frontToe: NormalizedLandmark;
}

/** HUD state surfaced to the React overlay */
export interface HUDState {
  timerText: string;
  setLabel: string;
  tapsText: string;
  compsText: string;
}

/** Calibration UI state surfaced to the React overlay */
export interface CalibrationUIState {
  message: string;
  checklist: CheckItem[];
  progress: number;
  timerText: string;
  showTimeout: boolean;
}
