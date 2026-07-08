/**
 * TypeScript types for KS7 Ankle Rocker game engine.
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
  heelRestY_mean: number;
  toeRestY_mean: number;
  kneeStandY: number;
  shoulderW: number;
  hipStandY: number;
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

export type PhaseState = 'heel_play' | 'changeover' | 'toe_calib' | 'toe_play' | 'complete';

export interface PenalViolation {
  level: 1 | 2 | 3;
  reason: string;
}

/** Shape returned by getRawData() / onComplete in activity.ts */
export interface RawGameData {
  testId: string;
  heelRaiseCount: number;
  toeRaiseCount: number;
  leftHeelLifts: number;
  rightHeelLifts: number;
  leftToeLifts: number;
  rightToeLifts: number;
  penalViolations: PenalViolation[];
  elapsed: number;
}

/** HUD state pushed to onHUDUpdate every frame */
export interface HUDState {
  phaseState: PhaseState;
  heelRaiseCount: number;
  toeRaiseCount: number;
  remaining: number;
  holdFraction: number;
  holdCountdown: number;
  changeoverSecsLeft: number;
  penalCount: number;
  lastPenaltyReason: string | null;
}
