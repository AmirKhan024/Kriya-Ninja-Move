// calibration.ts — NN6 Fish Tap calibration engine
// Gates: upper body visible, wrists in frame, distance OK (body height span ≥ 0.30).
// CONFIRM_DURATION = 200ms (instant confirm for reflex game).
// Direct port of calibration.js — DOM coupling replaced with callbacks.

import type { NormalizedLandmark, CalibrationData, CheckItem, FrameCallback } from './types';
import { drawSkeleton, drawCalibrationGhost, drawCalibrationInstruction } from './ui';
import { playCalibrationBeep, playRisingTone, speak } from './audio';

const CONFIRM_DURATION  = 200;
const TIMEOUT_DURATION  = 25000;
const MIN_LANDMARK_CONF = 0.3;
const MIN_WRIST_CONF    = 0.2;
const MIN_BODY_HEIGHT   = 0.30;
const EXIT_BODY_HEIGHT  = 0.22;

export interface CalibrationCallbacks {
  startDetectionLoop: (cb: FrameCallback) => void;
  stopDetectionLoop:  () => void;
  onMessageUpdate:    (msg: string) => void;
  onChecklistUpdate:  (items: CheckItem[]) => void;
  onProgressUpdate:   (frac: number) => void;
  onTimerUpdate:      (text: string) => void;
  onTimeout:          () => void;
  onComplete:         (data: CalibrationData) => void;
}

export interface CalibrationEngine {
  start: () => void;
  stop:  () => void;
}

export function createCalibrationEngine(callbacks: CalibrationCallbacks): CalibrationEngine {
  let calibrating      = false;
  let calibStartTime   = 0;
  let holdStartTime    = 0;
  let isHolding        = false;
  let risingTonePlayed = false;

  function _onFrame(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (!calibrating) return;

    const now     = performance.now();
    const elapsed = now - calibStartTime;

    callbacks.onTimerUpdate((elapsed / 1000).toFixed(0) + 's / 25s');

    drawCalibrationGhost(ctx, w, h);

    if (elapsed > TIMEOUT_DURATION) {
      calibrating = false;
      callbacks.stopDetectionLoop();
      callbacks.onTimeout();
      speak('Calibration timed out. Please try again.', 'high');
      return;
    }

    if (!landmarks) {
      drawCalibrationInstruction(ctx, w, h, 'Step closer — camera cannot see you');
      callbacks.onMessageUpdate('Step closer to the camera');
      callbacks.onChecklistUpdate([
        { label: 'Upper body visible',  pass: false },
        { label: 'Both wrists in frame', pass: false },
        { label: 'Distance OK',          pass: false },
      ]);
      callbacks.onProgressUpdate(0);
      holdStartTime = 0; isHolding = false;
      return;
    }

    drawSkeleton(landmarks, ctx, w, h);

    const lShoulder = landmarks[11], rShoulder = landmarks[12];
    const lHip      = landmarks[23], rHip      = landmarks[24];
    const lWrist    = landmarks[15], rWrist    = landmarks[16];

    const vis = (lm: NormalizedLandmark | undefined): boolean => (lm?.visibility ?? 0) >= MIN_LANDMARK_CONF;

    const coreVisible =
      lShoulder && rShoulder && lHip && rHip &&
      vis(lShoulder) && vis(rShoulder) && vis(lHip) && vis(rHip);

    let bodyHeightSpan = 0;
    if (coreVisible) {
      const shoulderMidY = (lShoulder.y + rShoulder.y) / 2;
      const hipMidY      = (lHip.y + rHip.y) / 2;
      bodyHeightSpan     = Math.abs(hipMidY - shoulderMidY);
    }
    const gateA = coreVisible && bodyHeightSpan >= (isHolding ? EXIT_BODY_HEIGHT : MIN_BODY_HEIGHT);

    const gateB = !!(
      lWrist && rWrist &&
      (lWrist.visibility ?? 0) >= MIN_WRIST_CONF &&
      (rWrist.visibility ?? 0) >= MIN_WRIST_CONF
    );

    const allPassed = gateA && gateB;

    let msg: string;
    if (!coreVisible) {
      msg = 'Step closer — full upper body must be visible';
    } else if (!gateA) {
      msg = 'Step back slightly — you are too close';
    } else if (!gateB) {
      msg = 'Hold both arms out so your hands are visible';
    } else {
      msg = 'Hold still…';
    }

    drawCalibrationInstruction(ctx, w, h, msg);
    callbacks.onMessageUpdate(msg);
    callbacks.onChecklistUpdate([
      { label: 'Upper body visible',  pass: !!coreVisible },
      { label: 'Both wrists in frame', pass: gateB },
      { label: 'Distance OK',          pass: gateA },
    ]);

    if (allPassed) {
      if (!isHolding) {
        holdStartTime    = now;
        isHolding        = true;
        risingTonePlayed = false;
      }
      if (!risingTonePlayed) {
        playRisingTone(CONFIRM_DURATION);
        risingTonePlayed = true;
      }
      const frac = Math.min(1, (now - holdStartTime) / CONFIRM_DURATION);
      callbacks.onProgressUpdate(frac);
      if (now - holdStartTime >= CONFIRM_DURATION) {
        _calibSuccess(landmarks!);
      }
    } else {
      holdStartTime    = 0;
      isHolding        = false;
      risingTonePlayed = false;
      callbacks.onProgressUpdate(0);
    }
  }

  function _calibSuccess(landmarks: NormalizedLandmark[]): void {
    calibrating = false;
    callbacks.stopDetectionLoop();

    const ls = landmarks[11], rs = landmarks[12];
    const lh = landmarks[23], rh = landmarks[24];

    const data: CalibrationData = {
      shoulderWidth: Math.abs(ls.x - rs.x),
      shoulderMidY:  (ls.y + rs.y) / 2,
      hipY:          (lh.y + rh.y) / 2,
      timestamp:     Date.now(),
    };

    playCalibrationBeep();
    callbacks.onComplete(data);
  }

  return {
    start(): void {
      calibrating      = true;
      calibStartTime   = performance.now();
      holdStartTime    = 0;
      isHolding        = false;
      risingTonePlayed = false;

      const msg = 'Stand so your upper body and both arms are visible';
      callbacks.onMessageUpdate(msg);
      callbacks.onChecklistUpdate([]);
      callbacks.onProgressUpdate(0);
      callbacks.onTimerUpdate('');
      speak('Stand so the camera can see your shoulders and both hands. Then tap the fish as they swim by!');
      callbacks.startDetectionLoop(_onFrame);
    },

    stop(): void {
      calibrating = false;
      callbacks.stopDetectionLoop();
    },
  };
}
