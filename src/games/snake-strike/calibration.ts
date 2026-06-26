// calibration.ts — Snake coil-stance calibration for NN8 Snake Strike
//
// Gate criteria (all must hold ~300 ms):
//   1. chkBody:     shoulders, wrists, hips, knees, ankles visibility > 0.5
//   2. chkCoil:     hipMid.y > kneeMid.y - 0.16  (hips lowered toward knees)
//   3. chkRecoiled: both wrists within armReach*RECOIL_K of their shoulders
//
// On confirm: locks baseline via EMA (α=0.1) → exports calibrationData → calls onComplete().
// Direct port of calibration.js — DOM coupling replaced with callbacks.

import type { NormalizedLandmark, CalibrationData, CheckItem, FrameCallback } from './types';
import {
  drawSkeleton,
  drawCoilGhost,
  drawCalibrationInstruction,
} from './ui';
import { sfxCalib, sfxRising, speak } from './audio';

const CONFIRM_MS  = 300;    // hold duration before calibration confirms
const TIMEOUT_MS  = 30000;  // max calibration time
const MIN_VIS     = 0.5;    // minimum landmark visibility
const RECOIL_K    = 0.9;    // wrist within armReach*RECOIL_K of shoulder = recoiled
const ARM_REACH_K = 1.8;    // shoulderW multiplier for arm reach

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
  start(): void;
  stop():  void;
}

export function createCalibrationEngine(callbacks: CalibrationCallbacks): CalibrationEngine {
  let calibrating      = false;
  let calibStartTime   = 0;
  let holdStartTime    = 0;
  let isHolding        = false;
  let risingTonePlayed = false;

  // EMA accumulators
  let _ewmaShoulderW    = 0;
  let _ewmaCoilHipY     = 0;
  let _ewmaShoulderMidY = 0;
  let _ewmaFloorY       = 0;
  let _ewmaOverheadY    = 0;
  let _ewmaCentreX      = 0;
  let _ewmaCount        = 0;

  function _onFrame(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number): void {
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

    drawCoilGhost(ctx, w, h);

    if (!landmarks) {
      drawCalibrationInstruction(ctx, w, h, 'Step closer — camera cannot see you');
      callbacks.onMessage('Step closer to the camera');
      callbacks.onChecklist([
        { label: 'Full body visible', pass: false },
        { label: 'Low coil stance',   pass: false },
        { label: 'Hands at base',     pass: false },
      ]);
      callbacks.onProgress(0);
      holdStartTime = 0;
      isHolding     = false;
      return;
    }

    drawSkeleton(landmarks, ctx, w, h);

    const lm  = landmarks;
    const ls  = lm[11], rs  = lm[12];   // shoulders
    const lwr = lm[15], rwr = lm[16];   // wrists
    const lh  = lm[23], rh  = lm[24];   // hips
    const lk  = lm[25], rk  = lm[26];   // knees
    const la  = lm[27], ra  = lm[28];   // ankles
    const nose = lm[0];

    // Gate 1: full body visible
    const vis = (lmk: NormalizedLandmark | undefined): boolean =>
      !lmk ? false : (lmk.visibility ?? 1) >= MIN_VIS;

    const bodyVis = !!(
      ls && rs && lwr && rwr && lh && rh && lk && rk && la && ra &&
      vis(ls) && vis(rs) && vis(lwr) && vis(rwr) &&
      vis(lh) && vis(rh) && vis(lk) && vis(rk) && vis(la) && vis(ra)
    );

    // Gate 2: low coil stance — hipMid.y > kneeMid.y - 0.16
    let chkCoil = false;
    if (lh && rh && lk && rk) {
      const hipMidY  = (lh.y + rh.y) / 2;
      const kneeMidY = (lk.y + rk.y) / 2;
      chkCoil = hipMidY > kneeMidY - 0.16;
    }

    // Gate 3: hands recoiled — both wrists within armReach*RECOIL_K of their shoulder
    let chkRecoiled = false;
    if (ls && rs && lwr && rwr) {
      const shoulderW = Math.hypot(rs.x - ls.x, rs.y - ls.y);
      const armReach  = shoulderW * ARM_REACH_K;
      const distL = Math.hypot(lwr.x - ls.x, lwr.y - ls.y);
      const distR = Math.hypot(rwr.x - rs.x, rwr.y - rs.y);
      chkRecoiled = distL < armReach * RECOIL_K && distR < armReach * RECOIL_K;
    }

    const allPassed = bodyVis && chkCoil && chkRecoiled;

    let msg: string;
    if (!bodyVis)         msg = 'Step back so your full body fits in frame';
    else if (!chkCoil)    msg = 'Bend your knees lower — coil into the snake stance';
    else if (!chkRecoiled) msg = 'Bring both hands in to your sides — ready to strike';
    else                  msg = 'Hold still…';

    drawCalibrationInstruction(ctx, w, h, msg);
    callbacks.onMessage(msg);
    callbacks.onChecklist([
      { label: 'Full body visible', pass: bodyVis },
      { label: 'Low coil stance',   pass: chkCoil },
      { label: 'Hands at base',     pass: chkRecoiled },
    ]);

    // Update EMA baselines while holding
    if (allPassed && ls && rs && lh && rh && la && ra && nose) {
      const alpha = 0.1;
      const sw    = Math.hypot(rs.x - ls.x, rs.y - ls.y);
      const smidX = (ls.x + rs.x) / 2;
      const smidY = (ls.y + rs.y) / 2;
      const hmidY = (lh.y + rh.y) / 2;
      const floorY   = Math.max(la.y, ra.y);
      const overheadY = nose.y - sw * 0.9; // OVERHEAD_RISE_K = 0.9

      if (_ewmaCount === 0) {
        _ewmaShoulderW    = sw;
        _ewmaCentreX      = smidX;
        _ewmaShoulderMidY = smidY;
        _ewmaCoilHipY     = hmidY;
        _ewmaFloorY       = floorY;
        _ewmaOverheadY    = overheadY;
      } else {
        _ewmaShoulderW    = alpha * sw        + (1 - alpha) * _ewmaShoulderW;
        _ewmaCentreX      = alpha * smidX     + (1 - alpha) * _ewmaCentreX;
        _ewmaShoulderMidY = alpha * smidY     + (1 - alpha) * _ewmaShoulderMidY;
        _ewmaCoilHipY     = alpha * hmidY     + (1 - alpha) * _ewmaCoilHipY;
        _ewmaFloorY       = alpha * floorY    + (1 - alpha) * _ewmaFloorY;
        _ewmaOverheadY    = alpha * overheadY + (1 - alpha) * _ewmaOverheadY;
      }
      _ewmaCount++;

      if (!isHolding) {
        holdStartTime    = now;
        isHolding        = true;
        risingTonePlayed = false;
      }
      if (!risingTonePlayed) {
        sfxRising(CONFIRM_MS);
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
    const calData: CalibrationData = {
      shoulderW:    Math.max(0.05, _ewmaShoulderW),
      coilHipY:     _ewmaCoilHipY,
      shoulderMidY: _ewmaShoulderMidY,
      floorY:       _ewmaFloorY,
      overheadY:    _ewmaOverheadY,
      centreX:      _ewmaCentreX,
      timestamp:    Date.now(),
    };

    calibrating = false;
    sfxCalib();
    callbacks.stopDetectionLoop();
    callbacks.onComplete(calData);
  }

  return {
    start(): void {
      calibrating      = true;
      calibStartTime   = performance.now();
      holdStartTime    = 0;
      isHolding        = false;
      risingTonePlayed = false;
      _ewmaShoulderW    = 0;
      _ewmaCoilHipY     = 0;
      _ewmaShoulderMidY = 0;
      _ewmaFloorY       = 0;
      _ewmaOverheadY    = 0;
      _ewmaCentreX      = 0;
      _ewmaCount        = 0;

      callbacks.onMessage('Adopt a low coiled stance — knees bent, hands at sides, ready to strike');
      callbacks.onChecklist([
        { label: 'Full body visible', pass: false },
        { label: 'Low coil stance',   pass: false },
        { label: 'Hands at base',     pass: false },
      ]);
      callbacks.onProgress(0);
      callbacks.onTimerText('');
      speak('Get into your snake coil stance — bend your knees low, keep both hands at your sides ready to strike.', 'high');
      callbacks.startDetectionLoop(_onFrame);
    },

    stop(): void {
      calibrating = false;
      callbacks.stopDetectionLoop();
    },
  };
}
