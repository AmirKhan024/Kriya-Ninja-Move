// calibration.ts — Upper-body (head-to-hips, both arms) square-stand calibration for FA9 Cross-Body Reach
//
// Gate criteria (all must hold ~1.5 s, ~CALIB_STABLE_FRAMES):
//   1. chkArms:  shoulder/elbow/wrist/hip visibility > 0.5 AND shoulderW > 0.10
//   2. chkStill: both wrists resting below hips (wrist.y > hipMid.y) AND
//                facing front (foreshortenRatio = shoulderW / hipW > 0.85) AND
//                frame-to-frame motion < MOTION_STILL
//
// On confirm: locks baseline (EMA α=0.1): shoulderW, shoulderMidX, shoulderMidY,
// hipW, foreshortenRef → exports CalibrationData.
//
// NO ankle/feet landmarks required — this is an upper-body game.
//
// Cloned from standing-hip-opener/calibration.ts feet-visible pattern, reframed
// to upper-body head-to-hips + both-arms square-stand capture.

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
const FORESHORTEN_MIN = 0.85;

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

  let prevWristMid: { x: number; y: number } | null = null;

  let _ewmaShoulderW    = 0;
  let _ewmaShoulderMidX = 0;
  let _ewmaShoulderMidY = 0;
  let _ewmaHipW         = 0;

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
      drawCalibrationInstruction(ctx, w, h, 'Step back so I can see both arms.');
      callbacks.onMessage('Step back so I can see both arms.');
      callbacks.onChecklist([
        { label: 'Arms visible',   pass: false },
        { label: 'Facing front',   pass: false },
        { label: 'Holding still',  pass: false },
      ]);
      callbacks.onProgress(0);
      holdStartTime = 0;
      isHolding     = false;
      prevWristMid  = null;
      return;
    }

    drawSkeleton(landmarks, ctx, w, h);

    const lm = landmarks;
    const ls = lm[11], rs = lm[12];
    const le = lm[13], re = lm[14];
    const lw = lm[15], rw = lm[16];
    const lh = lm[23], rh = lm[24];

    const vis = (v: NormalizedLandmark | undefined): boolean =>
      v == null ? false : (v.visibility ?? 0) >= MIN_VIS;

    const chkBody = !!(
      vis(ls) && vis(rs) && vis(le) && vis(re) && vis(lw) && vis(rw) && vis(lh) && vis(rh)
    );

    const shoulderWRaw = (chkBody && ls && rs) ? Math.hypot(rs.x - ls.x, rs.y - ls.y) : 0;
    const chkArms = chkBody && shoulderWRaw > 0.10;

    let chkStill   = false;
    let chkFront   = false;
    let hipMid     = { x: 0, y: 0 };

    if (chkArms && ls && rs && le && re && lw && rw && lh && rh) {
      hipMid = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 };
      const shoulderMid = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
      const wristMid     = { x: (lw.x + rw.x) / 2, y: (lw.y + rw.y) / 2 };
      const hipW         = Math.abs(lh.x - rh.x);

      const armsDown = lw.y > hipMid.y && rw.y > hipMid.y;
      chkFront       = shoulderWRaw / Math.max(hipW, 1e-3) > FORESHORTEN_MIN;

      let motionOk = true;
      if (prevWristMid) {
        const motion = Math.hypot(wristMid.x - prevWristMid.x, wristMid.y - prevWristMid.y);
        motionOk = motion < MOTION_STILL;
      }
      prevWristMid = wristMid;

      chkStill = armsDown && motionOk;

      if (armsDown && chkFront) {
        _ewmaShoulderW    = _ewmaShoulderW    === 0 ? shoulderWRaw     : EMA_ALPHA * shoulderWRaw     + (1 - EMA_ALPHA) * _ewmaShoulderW;
        _ewmaShoulderMidX = _ewmaShoulderMidX === 0 ? shoulderMid.x    : EMA_ALPHA * shoulderMid.x    + (1 - EMA_ALPHA) * _ewmaShoulderMidX;
        _ewmaShoulderMidY = _ewmaShoulderMidY === 0 ? shoulderMid.y    : EMA_ALPHA * shoulderMid.y    + (1 - EMA_ALPHA) * _ewmaShoulderMidY;
        _ewmaHipW         = _ewmaHipW         === 0 ? hipW             : EMA_ALPHA * hipW             + (1 - EMA_ALPHA) * _ewmaHipW;
      }
    } else {
      prevWristMid = null;
    }

    const allPassed = chkArms && chkFront && chkStill;

    let msg: string;
    if (!chkArms)         msg = 'Step back so I can see both arms.';
    else if (!chkFront)   msg = 'Turn to face me, shoulders square.';
    else if (!chkStill)   msg = 'Hold still for a moment, arms down.';
    else                  msg = 'Hold still…';

    drawCalibrationInstruction(ctx, w, h, msg);
    callbacks.onMessage(msg);
    callbacks.onChecklist([
      { label: 'Arms visible',  pass: chkArms },
      { label: 'Facing front',  pass: chkFront },
      { label: 'Holding still', pass: chkStill },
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
    const shoulderW = Math.max(0.05, _ewmaShoulderW || 0.10);
    const hipW      = _ewmaHipW || 0.08;
    const data: CalibrationData = {
      shoulderW,
      shoulderMidX:   _ewmaShoulderMidX || 0.50,
      shoulderMidY:   _ewmaShoulderMidY || 0.35,
      hipW,
      foreshortenRef: shoulderW / Math.max(hipW, 1e-3),
      timestamp:      Date.now(),
    };
    playCalibrationBeep();
    speak('Locked in — sweep your LEFT arm across your chest.', 'high');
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
      prevWristMid     = null;
      _ewmaShoulderW    = 0;
      _ewmaShoulderMidX = 0;
      _ewmaShoulderMidY = 0;
      _ewmaHipW         = 0;

      callbacks.onMessage('Step back so I can see your head, shoulders and both arms.');
      callbacks.onChecklist([
        { label: 'Arms visible',  pass: false },
        { label: 'Facing front',  pass: false },
        { label: 'Holding still', pass: false },
      ]);
      callbacks.onProgress(0);
      callbacks.onTimerText('');

      speak('Step back so I can see your head, shoulders and both arms. Stand tall, shoulders square and relaxed, arms down.');
      calibrating = true;
      callbacks.startDetectionLoop(_onFrame);
    },

    stop(): void {
      calibrating = false;
      callbacks.stopDetectionLoop();
    },
  };
}
