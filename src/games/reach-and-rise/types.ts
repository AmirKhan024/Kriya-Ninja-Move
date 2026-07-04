/**
 * TypeScript types for KS9 Reach & Rise game engine.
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
  floorY: number;
  noseStandY: number;
  shoulderStandY: number;
  hipStandY: number;
  kneeStandY: number;
  shoulderW: number;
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

export type PhaseState = 'forward_play' | 'changeover' | 'extend_calib' | 'extend_play' | 'complete';

export interface PenalViolation {
  level: 1 | 2 | 3;
  reason: string;
}

/** Shape returned by getRawData() / onComplete in activity.ts */
export interface RawGameData {
  testId: string;
  forwardReachCount: number;
  extensionReachCount: number;
  sagittalBalance: number;
  penalViolations: PenalViolation[];
  elapsed: number;
}

/** HUD state pushed to onHUDUpdate every frame */
export interface HUDState {
  phaseState: PhaseState;
  forwardReachCount: number;
  extensionReachCount: number;
  remaining: number;
  holdFraction: number;
  holdCountdown: number;
  changeoverSecsLeft: number;
  penalCount: number;
  lastPenaltyReason: string | null;
}
