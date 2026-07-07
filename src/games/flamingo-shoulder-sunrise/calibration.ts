// calibration.ts — Two-phase calibration for FA6 Flamingo Shoulder Sunrise
//
// Phase 1 (pre_calib): Full body in frame, arms relaxed at sides.
//   Gates: shoulders + hips + BOTH ankles visible, body height span ≥ threshold.
//   Capture: armLengthNorm (avg of L+R), both ankle positions, shoulder positions.
//   Confirm: ~300 ms hold.
//
// Phase 2 (lift_leg): "Lift one leg to start."
//   Detect ankle Y asymmetry > 0.05 per spec §FA6.
//   Hold: ~600 ms.
//   Capture: liftedSide, liftedAnkleXNorm, standingAnkleYNorm.
//   Calls onComplete(calibrationData) when done.
//
// Policy D: liftedRight = leftAnkleY - rightAnkleY > 0.05 (Y grows downward).
// Policy G: EMA smoothing on ankle Y during leg-lift phase.
// DOM coupling is fully replaced with callbacks.

import type { NormalizedLandmark, CalibrationData, CheckItem, FrameCallback, PreCalibSnapshot } from './types';
import {
  // BACKUP 2026-07-07: drawCalibrationInstruction removed — canvas text is cropped by object-fit:cover
  // in the portrait stage (issue #2). Instructions now come only from the DOM overlay (onMessage).
  drawSkeleton, drawStandingGhost, drawCalibrationGhost,
} from './ui';
import { playCalibrationBeep, playRisingTone, speak } from './audio';

// ============================================================
// Thresholds
// ============================================================
const PRECALIB_CONFIRM_MS  = 300;
const LIFT_CONFIRM_MS      = 600;
const TIMEOUT_MS           = 30000;
const MIN_CORE_CONF        = 0.3;
const MIN_ANKLE_CONF       = 0.2;
// ADDED 2026-07-07: ankles must sit above this normalized Y to count as "in frame"
// (Y grows downward; 1.0 = bottom edge). Guards against the feet-off-frame calibration (issue #1).
const ANKLE_IN_FRAME_MAX   = 0.98;
const MIN_WRIST_CONF       = 0.2;
const MIN_BODY_SPAN        = 0.38;
const EXIT_BODY_SPAN       = 0.28;
const ANKLE_ASYM_ENTER     = 0.05;
const ANKLE_ASYM_EXIT      = 0.03;
const EMA_ALPHA            = 0.30;
const ARM_LENGTH_FALLBACK  = 0.30;
const MIN_ARM_LENGTH       = 0.18;
const MAX_ARM_LENGTH       = 0.45;
const MIN_FINGERTIP_CONF   = 0.20;
const HAND_FACTOR          = 1.10;

// ============================================================
// Callbacks and engine interfaces
// ============================================================
export interface CalibrationCallbacks {
  startDetectionLoop: (cb: FrameCallback) => void;
  stopDetectionLoop:  () => void;
  onChecklist:   (items: CheckItem[]) => void;
  onProgress:    (fraction: number) => void;
  onMessage:     (msg: string) => void;
  onTimerText:   (text: string) => void;
  onTimeout:     () => void;
  onComplete:    (data: CalibrationData) => void;
}

export interface CalibrationEngine {
  start: () => void;
  stop:  () => void;
}

export function createCalibrationEngine(callbacks: CalibrationCallbacks): CalibrationEngine {
  let phase: 'pre_calib' | 'lift_leg' = 'pre_calib';
  let calibStartTime  = 0;
  let holdStartTime   = 0;
  let isHolding       = false;
  let calibrating     = false;
  let risingTonePlayed = false;

  // Smoothed ankle values for leg-lift phase
  let smoothedAnkleYL: number | null = null;
  let smoothedAnkleYR: number | null = null;

  let armSamples: number[] = [];
  let preCalibSnapshot: PreCalibSnapshot | null = null;

  // ──────────────────────────────────────────────────────────────
  // Per-frame callback
  // ──────────────────────────────────────────────────────────────
  function onCalibrationFrame(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (!calibrating) return;

    const now     = performance.now();
    const elapsed = now - calibStartTime;

    callbacks.onTimerText((elapsed / 1000).toFixed(0) + 's / 30s');

    // Timeout
    if (elapsed > TIMEOUT_MS) {
      calibrating = false;
      callbacks.stopDetectionLoop();
      callbacks.onTimeout();
      speak('Calibration timed out. Please try again.', 'high');
      return;
    }

    // Draw appropriate ghost
    if (phase === 'pre_calib') drawStandingGhost(ctx, w, h);
    else drawCalibrationGhost(ctx, w, h);

    // No landmarks
    if (!landmarks) {
      // BACKUP 2026-07-07: removed canvas drawCalibrationInstruction (issue #2 — cropped text).
      callbacks.onMessage('Step closer to the camera');
      callbacks.onChecklist([
        { label: 'Full body visible', pass: false },
        { label: 'Ankles in frame',   pass: false },
        { label: 'Distance OK',       pass: false },
      ]);
      callbacks.onProgress(0);
      holdStartTime = 0;
      isHolding     = false;
      return;
    }

    drawSkeleton(landmarks, ctx, w, h);

    if (phase === 'pre_calib') {
      _runPreCalib(landmarks, ctx, w, h, now);
    } else {
      _runLiftLeg(landmarks, ctx, w, h, now);
    }
  }

  // ──────────────────────────────────────────────────────────────
  // Phase 1: Pre-calibration
  // ──────────────────────────────────────────────────────────────
  function _runPreCalib(landmarks: NormalizedLandmark[], ctx: CanvasRenderingContext2D, w: number, h: number, now: number): void {
    const lShoulder = landmarks[11];
    const rShoulder = landmarks[12];
    const lHip      = landmarks[23];
    const rHip      = landmarks[24];
    const lAnkle    = landmarks[27];
    const rAnkle    = landmarks[28];

    // Gate A: core joints visible
    const coreVis =
      lShoulder && rShoulder && lHip && rHip &&
      (lShoulder.visibility ?? 0) >= MIN_CORE_CONF &&
      (rShoulder.visibility ?? 0) >= MIN_CORE_CONF &&
      (lHip.visibility ?? 0) >= MIN_CORE_CONF &&
      (rHip.visibility ?? 0) >= MIN_CORE_CONF;

    // Gate B: both ankles visible
    const anklesVis =
      lAnkle && rAnkle &&
      (lAnkle.visibility ?? 0) >= MIN_ANKLE_CONF &&
      (rAnkle.visibility ?? 0) >= MIN_ANKLE_CONF;

    // ADDED 2026-07-07: Gate B2 — ankles must be INSIDE the frame (issue #1 root cause).
    // Logs showed standingAnkleYNorm = 1.126 (feet below frame) which broke drop detection and
    // made standingAnkleYNorm meaningless. Require ankle Y < ANKLE_IN_FRAME_MAX so the feet are
    // genuinely visible before we capture the standing pose.
    const anklesInFrame = !!(anklesVis && lAnkle.y < ANKLE_IN_FRAME_MAX && rAnkle.y < ANKLE_IN_FRAME_MAX);

    // Gate C: body height span — shoulder-to-ankle
    let bodySpan = 0;
    if (coreVis && anklesInFrame) {
      const shoulderMidY = (lShoulder.y + rShoulder.y) / 2;
      const ankleMidY    = (lAnkle.y   + rAnkle.y)   / 2;
      bodySpan = Math.abs(ankleMidY - shoulderMidY);
    }
    const threshold = isHolding ? EXIT_BODY_SPAN : MIN_BODY_SPAN;
    const gateC     = !!(coreVis && anklesInFrame && bodySpan >= threshold);

    const allPassed = !!(coreVis && anklesInFrame && gateC);

    let msg: string;
    if (!coreVis)             msg = 'Step closer — upper body must be fully visible';
    else if (!anklesVis)      msg = 'Step back so your full body fits in frame';
    else if (!anklesInFrame)  msg = 'Step back — show your feet in the frame';
    else if (!gateC)          msg = 'Step back — you are too close to the camera';
    else                      msg = 'Hold still…';

    // BACKUP 2026-07-07: removed canvas drawCalibrationInstruction (issue #2). DOM overlay only.
    callbacks.onMessage(msg);
    callbacks.onChecklist([
      { label: 'Full body visible', pass: !!(coreVis && anklesInFrame) },
      { label: 'Feet in frame',     pass: anklesInFrame },
      { label: 'Distance OK',       pass: gateC },
    ]);

    if (allPassed) {
      if (!isHolding) {
        holdStartTime    = now;
        isHolding        = true;
        risingTonePlayed = false;
      }
      if (!risingTonePlayed) {
        playRisingTone(PRECALIB_CONFIRM_MS);
        risingTonePlayed = true;
      }
      const armSample = _measureArmLengthNorm(landmarks);
      if (armSample !== null) armSamples.push(armSample);
      const held     = now - holdStartTime;
      const fraction = Math.min(1, held / PRECALIB_CONFIRM_MS);
      callbacks.onProgress(fraction);

      if (held >= PRECALIB_CONFIRM_MS) {
        _capturePreCalib(landmarks);
      }
    } else {
      holdStartTime    = 0;
      isHolding        = false;
      risingTonePlayed = false;
      armSamples       = [];
      callbacks.onProgress(0);
    }
  }

  // Vertical shoulder→fingertip length as a fraction of frame height, averaged across L+R.
  // Prefers the index fingertip (19/20); falls back to wrist (15/16) × HAND_FACTOR.
  function _measureArmLengthNorm(landmarks: NormalizedLandmark[]): number | null {
    const ls = landmarks[11], rs = landmarks[12];
    const lw = landmarks[15], rw = landmarks[16];
    const li = landmarks[19], ri = landmarks[20];
    if (!ls || !rs) return null;

    const sideLen = (shoulder: NormalizedLandmark, wrist: NormalizedLandmark | undefined, index: NormalizedLandmark | undefined): number | null => {
      if (index && (index.visibility ?? 0) >= MIN_FINGERTIP_CONF) {
        return Math.abs(index.y - shoulder.y);
      }
      if (wrist && (wrist.visibility ?? 0) >= MIN_WRIST_CONF) {
        return Math.abs(wrist.y - shoulder.y) * HAND_FACTOR;
      }
      return null;
    };

    const vals = [sideLen(ls, lw, li), sideLen(rs, rw, ri)].filter((v): v is number => v !== null);
    if (vals.length === 0) return null;
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    if (avg < MIN_ARM_LENGTH || avg > MAX_ARM_LENGTH) return null;
    return avg;
  }

  function _capturePreCalib(landmarks: NormalizedLandmark[]): void {
    const ls = landmarks[11], rs = landmarks[12];
    const la = landmarks[27], ra = landmarks[28];

    // Robust shoulder→fingertip length = median of samples gathered during the hold.
    let armLengthNorm = ARM_LENGTH_FALLBACK;
    if (armSamples.length > 0) {
      const sorted = [...armSamples].sort((a, b) => a - b);
      armLengthNorm = sorted[Math.floor(sorted.length / 2)];
    }
    armLengthNorm = Math.max(MIN_ARM_LENGTH, Math.min(MAX_ARM_LENGTH, armLengthNorm));

    const standingAnkleYNorm = ((la.y + ra.y) / 2);

    preCalibSnapshot = {
      armLengthNorm,
      standingAnkleYNorm,
      lAnkleXNorm:    la.x,
      rAnkleXNorm:    ra.x,
      lShoulderXNorm: ls.x,
      rShoulderXNorm: rs.x,
      lShoulderYNorm: ls.y,
      rShoulderYNorm: rs.y,
    };

    playCalibrationBeep();

    // Transition to lift_leg phase
    phase            = 'lift_leg';
    calibStartTime   = performance.now();
    holdStartTime    = 0;
    isHolding        = false;
    risingTonePlayed = false;
    smoothedAnkleYL  = null;
    smoothedAnkleYR  = null;

    callbacks.onMessage('Lift one leg to start — balance on the other');
    speak('Now lift one leg off the floor. Keep your balance and hold still.', 'high');
  }

  // ──────────────────────────────────────────────────────────────
  // Phase 2: Lift-leg detection (Policy D)
  // ──────────────────────────────────────────────────────────────
  function _runLiftLeg(landmarks: NormalizedLandmark[], ctx: CanvasRenderingContext2D, w: number, h: number, now: number): void {
    const lAnkle    = landmarks[27];
    const rAnkle    = landmarks[28];
    const lShoulder = landmarks[11];
    const rShoulder = landmarks[12];

    const coreVis = lShoulder && rShoulder &&
      (lShoulder.visibility ?? 0) >= MIN_CORE_CONF &&
      (rShoulder.visibility ?? 0) >= MIN_CORE_CONF;

    const anklesAvail =
      lAnkle && (lAnkle.visibility ?? 0) >= MIN_ANKLE_CONF &&
      rAnkle && (rAnkle.visibility ?? 0) >= MIN_ANKLE_CONF;

    // EMA-smooth ankle Y values (Policy G)
    if (anklesAvail) {
      const alpha = EMA_ALPHA;
      smoothedAnkleYL = smoothedAnkleYL === null
        ? lAnkle.y : alpha * lAnkle.y + (1 - alpha) * smoothedAnkleYL;
      smoothedAnkleYR = smoothedAnkleYR === null
        ? rAnkle.y : alpha * rAnkle.y + (1 - alpha) * smoothedAnkleYR;
    }

    // Policy D: liftedRight = leftAnkleY − rightAnkleY > 0.05
    let detectedSide: 'left' | 'right' | null = null;
    if (smoothedAnkleYL !== null && smoothedAnkleYR !== null) {
      const diff = smoothedAnkleYL - smoothedAnkleYR;
      const threshold = isHolding ? ANKLE_ASYM_EXIT : ANKLE_ASYM_ENTER;
      if (diff > threshold)  detectedSide = 'right';  // left lower → right raised
      if (diff < -threshold) detectedSide = 'left';   // right lower → left raised
    }

    const allPassed = !!(coreVis && anklesAvail && detectedSide !== null);

    let msg: string;
    if (!coreVis)           msg = 'Upper body must be visible — step back';
    else if (!anklesAvail)  msg = 'Make sure both feet are visible';
    else if (!detectedSide) msg = 'Lift one leg — try raising it a bit higher';
    else                    msg = 'Hold still — ' + (detectedSide === 'left' ? 'left' : 'right') + ' leg lifted!';

    // BACKUP 2026-07-07: removed canvas drawCalibrationInstruction (issue #2). DOM overlay only.
    callbacks.onMessage(msg);
    callbacks.onChecklist([
      { label: 'Standing upright',  pass: !!coreVis },
      { label: 'Both feet visible', pass: !!anklesAvail },
      { label: 'One leg lifted',    pass: !!detectedSide },
    ]);

    if (allPassed && detectedSide !== null) {
      if (!isHolding) {
        holdStartTime    = now;
        isHolding        = true;
        risingTonePlayed = false;
      }
      if (!risingTonePlayed) {
        playRisingTone(LIFT_CONFIRM_MS);
        risingTonePlayed = true;
      }
      const held     = now - holdStartTime;
      const fraction = Math.min(1, held / LIFT_CONFIRM_MS);
      callbacks.onProgress(fraction);

      if (held >= LIFT_CONFIRM_MS) {
        _captureLiftLeg(landmarks, detectedSide);
      }
    } else {
      holdStartTime    = 0;
      isHolding        = false;
      risingTonePlayed = false;
      callbacks.onProgress(0);
    }
  }

  function _captureLiftLeg(landmarks: NormalizedLandmark[], liftedSide: 'left' | 'right'): void {
    const snap   = preCalibSnapshot!;
    const lAnkle = landmarks[27];
    const rAnkle = landmarks[28];

    const liftedAnkleXNorm = liftedSide === 'left'
      ? (lAnkle?.x ?? snap.lAnkleXNorm)
      : (rAnkle?.x ?? snap.rAnkleXNorm);

    const calibrationData: CalibrationData = {
      armLengthNorm:       snap.armLengthNorm,
      liftedSide,
      liftedAnkleXNorm,
      standingAnkleYNorm:  snap.standingAnkleYNorm,
      liftedAnkleXNorm_L:  snap.lAnkleXNorm,
      liftedAnkleXNorm_R:  snap.rAnkleXNorm,
      lShoulderXNorm:      snap.lShoulderXNorm,
      rShoulderXNorm:      snap.rShoulderXNorm,
      lShoulderYNorm:      snap.lShoulderYNorm,
      rShoulderYNorm:      snap.rShoulderYNorm,
      timestamp:           Date.now(),
    };

    playCalibrationBeep();
    calibrating = false;
    callbacks.stopDetectionLoop();
    callbacks.onComplete(calibrationData);
  }

  // ──────────────────────────────────────────────────────────────
  // Public API
  // ──────────────────────────────────────────────────────────────
  return {
    start(): void {
      phase            = 'pre_calib';
      calibStartTime   = performance.now();
      holdStartTime    = 0;
      isHolding        = false;
      calibrating      = true;
      risingTonePlayed = false;
      smoothedAnkleYL  = null;
      smoothedAnkleYR  = null;
      preCalibSnapshot = null;
      armSamples       = [];

      callbacks.onMessage('Stand so your full body is visible — arms relaxed at sides');
      callbacks.onChecklist([]);
      callbacks.onProgress(0);
      callbacks.onTimerText('');

      speak('Stand so the camera can see your full body from head to feet, with both arms relaxed at your sides.');
      callbacks.startDetectionLoop(onCalibrationFrame);
    },

    stop(): void {
      calibrating = false;
      callbacks.stopDetectionLoop();
    },
  };
}
