/**
 * TypeScript types for FA9 Cross-Body Reach game engine.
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
  shoulderW: number;
  shoulderMidX: number;
  shoulderMidY: number;
  hipW: number;
  foreshortenRef: number;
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

export type PhaseState = 'left_play' | 'changeover' | 'right_calib' | 'right_play' | 'complete';

export interface PenalViolation {
  level: 1 | 2 | 3;
  reason: string;
}

/** Shape returned by getRawData() / onComplete in activity.ts */
export interface RawGameData {
  testId: string;
  leftReachCount: number;
  rightReachCount: number;
  shoulderAsymmetry: number;
  penalViolations: PenalViolation[];
  elapsed: number;
}

/** HUD state pushed to onHUDUpdate every frame */
export interface HUDState {
  phaseState: PhaseState;
  leftReachCount: number;
  rightReachCount: number;
  remaining: number;
  holdFraction: number;
  holdCountdown: number;
  changeoverSecsLeft: number;
  penalCount: number;
  lastPenaltyReason: string | null;
}
