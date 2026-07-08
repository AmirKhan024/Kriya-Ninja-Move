// calibration.ts — Full-body head-to-feet-visible + stand-still calibration for KS9 Reach & Rise
//
// Gate criteria (all must hold ~1.5 s, ~CALIB_STABLE_FRAMES):
//   1. chkVisible: nose/shoulder/wrist/hip/knee/ankle visibility > 0.5 AND
//                  feet not cut off at bottom of frame (max(ankle.y) < 0.97)
//   2. chkStill:   standing upright (hipMid.y < kneeMid.y - 0.10) AND
//                  frame-to-frame wrist/hip motion < MOTION_STILL
//
// On confirm: locks baseline (EMA α=0.1): floorY, noseStandY, shoulderStandY,
// hipStandY, kneeStandY, shoulderW → exports CalibrationData.
//
// Cloned from standing-hip-opener/calibration.ts head-to-feet pattern.

import type { NormalizedLandmark, CalibrationData, CheckItem, FrameCallback } from './types';
import {
  drawSkeleton,
  drawStandingGhost,
  drawCalibrationInstruction,
} from './ui';
import { playCalibrationBeep, playRisingTone, speak } from './audio';

const CONFIRM_MS  = 1500; // ~ CALIB_STABLE_FRAMES (25 frames ≈ 1.5s)
const TIMEOUT_MS   = 30000;
const MIN_VIS      = 0.5;
const MOTION_STILL = 0.01;
const EMA_ALPHA    = 0.1;

export interface CalibrationCallbacks {
  startDetectionLoop: (cb: FrameCallback) => void;
  stopDetectionLoop:  () => void;
  onChecklist:        (items: CheckItem[]) => void;
  onProgress:         (fraction: number) => void;
  onMessage:          (msg: string) => void;
  onTimerText:        (text: string) => void;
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

  let prevMotionMid: { x: number; y: number } | null = null;

  let _ewmaFloorY         = 0;
  let _ewmaNoseStandY     = 0;
  let _ewmaShoulderStandY = 0;
  let _ewmaHipStandY      = 0;
  let _ewmaKneeStandY     = 0;
  let _ewmaShoulderW      = 0;

  function _onFrame(
    landmarks: NormalizedLandmark[] | null,
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
  ): void {
    if (!calibrating) return;

    const now     = performance.now();
    const elapsed = now - calibStartTime;

    callbacks.onTimerText((elapsed / 1000).toFixed(0) + 's / 30s');

    if (elapsed > TIMEOUT_MS) {
      calibrating = false;
      callbacks.stopDetectionLoop();
      callbacks.onTimeout();
      speak('Calibration timed out. Please try again.', 'high');
      return;
    }

    drawStandingGhost(ctx, w, h);

    if (!landmarks) {
      drawCalibrationInstruction(ctx, w, h, 'Move back so I can see you head to feet.');
      callbacks.onMessage('Move back so I can see you head to feet.');
      callbacks.onChecklist([
        { label: 'Head to feet visible', pass: false },
        { label: 'Standing tall',        pass: false },
        { label: 'Holding still',        pass: false },
      ]);
      callbacks.onProgress(0);
      holdStartTime  = 0;
      isHolding      = false;
      prevMotionMid  = null;
      return;
    }

    drawSkeleton(landmarks, ctx, w, h);

    const lm = landmarks;
    const nose = lm[0];
    const ls = lm[11], rs = lm[12];
    const lw = lm[15], rw = lm[16];
    const lh = lm[23], rh = lm[24];
    const lk = lm[25], rk = lm[26];
    const la = lm[27], ra = lm[28];

    const vis = (v: NormalizedLandmark | undefined): boolean =>
      v == null ? false : (v.visibility ?? 0) >= MIN_VIS;

    const chkBody = !!(
      vis(nose) && vis(ls) && vis(rs) && vis(lw) && vis(rw) &&
      vis(lh) && vis(rh) && vis(lk) && vis(rk) && vis(la) && vis(ra)
    );

    const feetNotCut = !!(la && ra && Math.max(la.y, ra.y) < 0.97);
    const chkVisible  = chkBody && feetNotCut;

    let chkStill = false;
    let hipMid   = { x: 0, y: 0 };

    if (chkVisible && nose && ls && rs && lw && rw && lh && rh && lk && rk && la && ra) {
      hipMid = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 };
      const kneeMid     = { x: (lk.x + rk.x) / 2, y: (lk.y + rk.y) / 2 };
      const wristMid    = { x: (lw.x + rw.x) / 2, y: (lw.y + rw.y) / 2 };
      const shoulderMid = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
      const shoulderW   = Math.hypot(rs.x - ls.x, rs.y - ls.y);

      const upright = hipMid.y < kneeMid.y - 0.10;

      // motion check combines wrist-mid and hip-mid drift (manual §5.3: frame-to-frame wrist/hip motion)
      const motionMid = { x: (wristMid.x + hipMid.x) / 2, y: (wristMid.y + hipMid.y) / 2 };
      let motionOk = true;
      if (prevMotionMid) {
        const motion = Math.hypot(motionMid.x - prevMotionMid.x, motionMid.y - prevMotionMid.y);
        motionOk = motion < MOTION_STILL;
      }
      prevMotionMid = motionMid;

      chkStill = upright && motionOk;

      if (upright) {
        const floorY = Math.max(la.y, ra.y);
        const kneeY  = (lk.y + rk.y) / 2;

        _ewmaFloorY         = _ewmaFloorY         === 0 ? floorY            : EMA_ALPHA * floorY            + (1 - EMA_ALPHA) * _ewmaFloorY;
        _ewmaNoseStandY     = _ewmaNoseStandY     === 0 ? nose.y            : EMA_ALPHA * nose.y             + (1 - EMA_ALPHA) * _ewmaNoseStandY;
        _ewmaShoulderStandY = _ewmaShoulderStandY === 0 ? shoulderMid.y      : EMA_ALPHA * shoulderMid.y      + (1 - EMA_ALPHA) * _ewmaShoulderStandY;
        _ewmaHipStandY      = _ewmaHipStandY      === 0 ? hipMid.y           : EMA_ALPHA * hipMid.y           + (1 - EMA_ALPHA) * _ewmaHipStandY;
        _ewmaKneeStandY     = _ewmaKneeStandY     === 0 ? kneeY              : EMA_ALPHA * kneeY              + (1 - EMA_ALPHA) * _ewmaKneeStandY;
        _ewmaShoulderW      = _ewmaShoulderW      === 0 ? shoulderW          : EMA_ALPHA * shoulderW          + (1 - EMA_ALPHA) * _ewmaShoulderW;
      }
    } else {
      prevMotionMid = null;
    }

    const allPassed = chkVisible && chkStill;

    let msg: string;
    if (!chkVisible)     msg = 'Move back so I can see you head to feet.';
    else if (!chkStill && hipMid.y === 0) msg = 'Stand up tall to begin.';
    else if (!chkStill)  msg = 'Hold still for a moment.';
    else                 msg = 'Hold still…';

    drawCalibrationInstruction(ctx, w, h, msg);
    callbacks.onMessage(msg);
    callbacks.onChecklist([
      { label: 'Head to feet visible', pass: chkVisible },
      { label: 'Standing tall',        pass: chkVisible ? hipMid.y > 0 : false },
      { label: 'Holding still',        pass: chkStill },
    ]);

    if (allPassed) {
      if (!isHolding) {
        holdStartTime    = now;
        isHolding        = true;
        risingTonePlayed = false;
      }
      if (!risingTonePlayed) {
        playRisingTone(CONFIRM_MS);
        risingTonePlayed = true;
      }
      const held     = now - holdStartTime;
      const fraction = Math.min(1, held / CONFIRM_MS);
      callbacks.onProgress(fraction);

      if (held >= CONFIRM_MS) {
        _confirm();
      }
    } else {
      holdStartTime    = 0;
      isHolding        = false;
      risingTonePlayed = false;
      callbacks.onProgress(0);
    }
  }

  function _confirm(): void {
    const data: CalibrationData = {
      floorY:         _ewmaFloorY         || 0.90,
      noseStandY:     _ewmaNoseStandY     || 0.20,
      shoulderStandY: _ewmaShoulderStandY || 0.30,
      hipStandY:      _ewmaHipStandY      || 0.55,
      kneeStandY:     _ewmaKneeStandY     || 0.75,
      shoulderW:      Math.max(0.05, _ewmaShoulderW || 0.10),
      timestamp:      Date.now(),
    };
    playCalibrationBeep();
    speak('Locked in — reach forward and down.', 'high');
    calibrating = false;
    callbacks.stopDetectionLoop();
    callbacks.onComplete(data);
  }

  return {
    start(): void {
      calibrating      = false;
      calibStartTime   = performance.now();
      holdStartTime    = 0;
      isHolding        = false;
      risingTonePlayed = false;
      prevMotionMid    = null;
      _ewmaFloorY         = 0;
      _ewmaNoseStandY     = 0;
      _ewmaShoulderStandY = 0;
      _ewmaHipStandY      = 0;
      _ewmaKneeStandY     = 0;
      _ewmaShoulderW      = 0;

      callbacks.onMessage('Step back so I can see you from head to feet, then stand tall and still.');
      callbacks.onChecklist([
        { label: 'Head to feet visible', pass: false },
        { label: 'Standing tall',        pass: false },
        { label: 'Holding still',        pass: false },
      ]);
      callbacks.onProgress(0);
      callbacks.onTimerText('');

      speak('Step back so I can see you from head to feet. Stand tall and hold still, arms relaxed by your sides.');
      calibrating = true;
      callbacks.startDetectionLoop(_onFrame);
    },

    stop(): void {
      calibrating = false;
      callbacks.stopDetectionLoop();
    },
  };
}
