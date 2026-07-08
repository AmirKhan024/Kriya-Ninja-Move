/**
 * TypeScript types for FA7 High Front Kick game engine.
 */

export interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface CalibrationData {
  baseShoulderW: number;
  timestamp: number;
}

export interface CheckItem {
  label: string;
  pass: boolean;
}

export interface PopEffect {
  x: number;
  y: number;
  startTime: number;
  color: string;
  label: string;
}

export interface PerLegData {
  g: number;
  r: number;
  peak: number;
}

export interface HUDState {
  hudScore: number;
  legLabel: string;
  repsDone: number;
  repsTotal: number;
  greenBusts: number;
  redBusts: number;
}

export interface RawGameData {
  testId: string;
  greenBusts: number;
  redBusts: number;
  leg1Green: number;
  leg1Red: number;
  leg1PeakTier: number;
  leg2Green: number;
  leg2Red: number;
  leg2PeakTier: number;
  asymmetryTiers: number;
  elapsed: number;
}

export interface CalibrationUIState {
  message: string;
  checklist: CheckItem[];
  progress: number;
  timerText: string;
  showTimeout: boolean;
}

export type FrameCallback = (
  lm: NormalizedLandmark[] | null,
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
) => void;
