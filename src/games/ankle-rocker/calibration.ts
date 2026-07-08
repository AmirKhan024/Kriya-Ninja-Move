// calibration.ts — Full-body feet-visible + stand-still calibration for KS7 Ankle Rocker
//
// Gate criteria (all must hold ~1.5 s, ~CALIB_STABLE_FRAMES):
//   1. chkFeet:  hip/knee/ankle/heel/foot_index/shoulder visibility > 0.5 AND
//                feet not cut off at bottom of frame (max(footIndex.y) < 0.97)
//   2. chkStill: standing upright (hipMid.y < kneeMid.y - 0.10) AND
//                frame-to-frame ankle motion < MOTION_STILL
//
// On confirm: locks baseline (EMA α=0.1): heelRestY_mean, toeRestY_mean,
// kneeStandY, shoulderW, hipStandY → exports CalibrationData.

import type { NormalizedLandmark, CalibrationData, CheckItem, FrameCallback } from './types';
import {
  drawSkeleton,
  drawStandingGhost,
  drawCalibrationInstruction,
} from './ui';
import { playCalibrationBeep, playRisingTone, speak } from './audio';

const CONFIRM_MS    = 1500; // ~ CALIB_STABLE_FRAMES (25 frames ≈ 1.5s)
const TIMEOUT_MS     = 30000;
const MIN_VIS        = 0.5;
const MOTION_STILL   = 0.01;
const EMA_ALPHA      = 0.1;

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

  let prevAnkleMid: { x: number; y: number } | null = null;

  let _ewmaHeelRestY  = 0;
  let _ewmaToeRestY   = 0;
  let _ewmaKneeStandY = 0;
  let _ewmaShoulderW  = 0;
  let _ewmaHipStandY  = 0;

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
      drawCalibrationInstruction(ctx, w, h, 'Move back so I can see your feet.');
      callbacks.onMessage('Move back so I can see your feet.');
      callbacks.onChecklist([
        { label: 'Feet visible',      pass: false },
        { label: 'Standing tall',     pass: false },
        { label: 'Holding still',     pass: false },
      ]);
      callbacks.onProgress(0);
      holdStartTime = 0;
      isHolding     = false;
      prevAnkleMid  = null;
      return;
    }

    drawSkeleton(landmarks, ctx, w, h);

    const lm = landmarks;
    const ls = lm[11], rs = lm[12];
    const lh = lm[23], rh = lm[24];
    const lk = lm[25], rk = lm[26];
    const la = lm[27], ra = lm[28];
    const lHeel = lm[29], rHeel = lm[30];
    const lToe  = lm[31], rToe  = lm[32];

    const vis = (v: NormalizedLandmark | undefined): boolean =>
      v == null ? false : (v.visibility ?? 0) >= MIN_VIS;

    const chkBody = !!(
      vis(ls) && vis(rs) && vis(lh) && vis(rh) && vis(lk) && vis(rk) &&
      vis(la) && vis(ra) && vis(lHeel) && vis(rHeel) && vis(lToe) && vis(rToe)
    );

    const feetNotCut = !!(lToe && rToe && Math.max(lToe.y, rToe.y) < 0.97);
    const chkFeet     = chkBody && feetNotCut;

    let chkStill  = false;
    let hipMid    = { x: 0, y: 0 };
    let shoulderW = 0;

    if (chkFeet && ls && rs && lh && rh && lk && rk && la && ra && lHeel && rHeel && lToe && rToe) {
      hipMid = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 };
      const kneeMid = { x: (lk.x + rk.x) / 2, y: (lk.y + rk.y) / 2 };
      const ankleMid = { x: (la.x + ra.x) / 2, y: (la.y + ra.y) / 2 };
      shoulderW = Math.hypot(rs.x - ls.x, rs.y - ls.y);

      const upright = hipMid.y < kneeMid.y - 0.10;

      let motionOk = true;
      if (prevAnkleMid) {
        const motion = Math.hypot(ankleMid.x - prevAnkleMid.x, ankleMid.y - prevAnkleMid.y);
        motionOk = motion < MOTION_STILL;
      }
      prevAnkleMid = ankleMid;

      chkStill = upright && motionOk;

      if (upright) {
        const heelRestY  = (lHeel.y + rHeel.y) / 2;
        const toeRestY   = (lToe.y + rToe.y) / 2;
        const kneeStandY = kneeMid.y;

        _ewmaHeelRestY  = _ewmaHeelRestY  === 0 ? heelRestY  : EMA_ALPHA * heelRestY  + (1 - EMA_ALPHA) * _ewmaHeelRestY;
        _ewmaToeRestY   = _ewmaToeRestY   === 0 ? toeRestY   : EMA_ALPHA * toeRestY   + (1 - EMA_ALPHA) * _ewmaToeRestY;
        _ewmaKneeStandY = _ewmaKneeStandY === 0 ? kneeStandY : EMA_ALPHA * kneeStandY + (1 - EMA_ALPHA) * _ewmaKneeStandY;
        _ewmaShoulderW  = _ewmaShoulderW  === 0 ? shoulderW  : EMA_ALPHA * shoulderW  + (1 - EMA_ALPHA) * _ewmaShoulderW;
        _ewmaHipStandY  = _ewmaHipStandY  === 0 ? hipMid.y   : EMA_ALPHA * hipMid.y   + (1 - EMA_ALPHA) * _ewmaHipStandY;
      }
    } else {
      prevAnkleMid = null;
    }

    const allPassed = chkFeet && chkStill;

    let msg: string;
    if (!chkFeet)       msg = 'Move back so I can see your feet.';
    else if (!chkStill && hipMid.y === 0) msg = 'Stand up tall to begin.';
    else if (!chkStill) msg = 'Hold still for a moment, feet flat.';
    else                msg = 'Hold still…';

    drawCalibrationInstruction(ctx, w, h, msg);
    callbacks.onMessage(msg);
    callbacks.onChecklist([
      { label: 'Feet visible',  pass: chkFeet },
      { label: 'Standing tall', pass: chkFeet ? hipMid.y > 0 : false },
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
    const data: CalibrationData = {
      heelRestY_mean: _ewmaHeelRestY  || 0.85,
      toeRestY_mean:  _ewmaToeRestY   || 0.80,
      kneeStandY:     _ewmaKneeStandY || 0.65,
      shoulderW:      Math.max(0.05, _ewmaShoulderW || 0.10),
      hipStandY:      _ewmaHipStandY  || 0.55,
      timestamp:      Date.now(),
    };
    playCalibrationBeep();
    speak('Locked in — rise up onto your toes.', 'high');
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
      prevAnkleMid     = null;
      _ewmaHeelRestY   = 0;
      _ewmaToeRestY    = 0;
      _ewmaKneeStandY  = 0;
      _ewmaShoulderW   = 0;
      _ewmaHipStandY   = 0;

      callbacks.onMessage('Step back so I can see you from head to feet, then stand tall and still.');
      callbacks.onChecklist([
        { label: 'Feet visible',  pass: false },
        { label: 'Standing tall', pass: false },
        { label: 'Holding still', pass: false },
      ]);
      callbacks.onProgress(0);
      callbacks.onTimerText('');

      speak('Step back so I can see you from head to feet. Stand tall and hold still, feet flat.');
      calibrating = true;
      callbacks.startDetectionLoop(_onFrame);
    },

    stop(): void {
      calibrating = false;
      callbacks.stopDetectionLoop();
    },
  };
}
