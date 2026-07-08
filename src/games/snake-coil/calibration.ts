// calibration.ts — KS6 Snake Coil calibration gate + baseline lock
//
// Gate criteria (all must hold ~20 frames ≈ 300 ms):
//   1. chkBody:   both shoulders, hips, wrists, knees visibility > 0.5
//   2. chkStance: abs(lAnk.x - rAnk.x) > shoulderW*1.4 AND hipMid.y > kneeMid.y - 0.18
//   3. chkSquare: foreshortenRatio > 0.85 AND abs(hipRot) < HIP_ROT_TOL
//
// On confirm: locks baselines including zNoise → exports CalibrationData → callbacks.onComplete()
// Direct port of calibration.js — DOM coupling replaced with callbacks.

import type { NormalizedLandmark, CalibrationData, CheckItem, FrameCallback } from './types';
import {
  drawSkeleton, drawStandingGhost, drawCalibrationInstruction,
} from './ui';
import { playCalibrationBeep, playRisingTone, speak } from './audio';

const CONFIRM_MS  = 300;
const TIMEOUT_MS  = 30000;
const MIN_VIS     = 0.5;
const HIP_ROT_TOL = 0.07;
const EMA_ALPHA   = 0.1;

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
  let zNoiseAccum: number[] = [];
  let lastLogTime      = 0;

  let _ewmaShoulderW = 0;
  let _ewmaHipW      = 0;
  let _ewmaLowHipY   = 0;
  let _ewmaShoulderY = 0;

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
      drawCalibrationInstruction(ctx, w, h, 'Step closer — camera cannot see you');
      callbacks.onMessage('Step closer to the camera');
      callbacks.onChecklist([
        { label: 'Full body visible', pass: false },
        { label: 'Wide low stance',   pass: false },
        { label: 'Square to camera',  pass: false },
      ]);
      callbacks.onProgress(0);
      holdStartTime    = 0;
      isHolding        = false;
      risingTonePlayed = false;
      zNoiseAccum      = [];
      return;
    }

    drawSkeleton(landmarks, ctx, w, h);

    const ls = landmarks[11];
    const rs = landmarks[12];
    const lh = landmarks[23];
    const rh = landmarks[24];
    const lw = landmarks[15];
    const rw = landmarks[16];
    const lk = landmarks[25];
    const rk = landmarks[26];
    const la = landmarks[27];
    const ra = landmarks[28];

    // chkBody: all required landmarks with visibility > 0.5
    const vis = (lm: NormalizedLandmark | undefined): boolean =>
      !!lm && (lm.visibility == null || lm.visibility >= MIN_VIS);
    const chkBody = vis(ls) && vis(rs) && vis(lh) && vis(rh) &&
                    vis(lw) && vis(rw) && vis(lk) && vis(rk);

    // Derived measurements
    const shoulderW = (ls && rs) ? Math.abs(rs.x - ls.x) : 0;
    const hipW      = (lh && rh) ? Math.abs(rh.x - lh.x) : 0.01;
    const hipMid    = (lh && rh) ? { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 } : null;
    const kneeMid   = (lk && rk) ? { x: (lk.x + rk.x) / 2, y: (lk.y + rk.y) / 2 } : null;

    // chkStance: wide feet + lowered hips
    const ankleW    = (la && ra) ? Math.abs(la.x - ra.x) : 0;
    const stanceWide = shoulderW > 0 && ankleW > shoulderW * 1.4;
    const hipLow     = !!(hipMid && kneeMid && hipMid.y > kneeMid.y - 0.18);
    const chkStance  = stanceWide && hipLow;

    // chkSquare: facing front (foreshortening) + hips not rotated
    const foreshortenRatio = shoulderW / Math.max(hipW, 1e-3);
    const hipRot           = (lh && rh) ? (rh.z - lh.z) : 0;
    const chkSquare        = foreshortenRatio > 0.85 && Math.abs(hipRot) < HIP_ROT_TOL;

    const allPassed = chkBody && chkStance && chkSquare;

    if (now - lastLogTime > 1200) {
      lastLogTime = now;
    }

    let msg: string;
    if (!chkBody)    msg = 'Make sure shoulders, hips, wrists, and knees are all visible';
    else if (!chkStance) msg = 'Widen your stance and lower your hips into a squat';
    else if (!chkSquare) msg = 'Face the camera directly — do not twist yet';
    else              msg = 'Hold still…';

    drawCalibrationInstruction(ctx, w, h, msg);
    callbacks.onMessage(msg);

    callbacks.onChecklist([
      { label: 'Full body visible', pass: !!chkBody },
      { label: 'Wide low stance',   pass: !!chkStance },
      { label: 'Square to camera',  pass: !!chkSquare },
    ]);

    // EMA baseline accumulation (always runs when landmarks present)
    if (ls && rs) {
      const sw = Math.abs(rs.x - ls.x);
      _ewmaShoulderW = _ewmaShoulderW === 0 ? sw : EMA_ALPHA * sw + (1 - EMA_ALPHA) * _ewmaShoulderW;
      const sy = (ls.y + rs.y) / 2;
      _ewmaShoulderY = _ewmaShoulderY === 0 ? sy : EMA_ALPHA * sy + (1 - EMA_ALPHA) * _ewmaShoulderY;
    }
    if (lh && rh) {
      _ewmaHipW = _ewmaHipW === 0 ? hipW : EMA_ALPHA * hipW + (1 - EMA_ALPHA) * _ewmaHipW;
      if (hipMid) {
        _ewmaLowHipY = _ewmaLowHipY === 0 ? hipMid.y : EMA_ALPHA * hipMid.y + (1 - EMA_ALPHA) * _ewmaLowHipY;
      }
    }

    if (allPassed) {
      // Accumulate zNoise: mean |thoracicRot| while square
      if (ls && rs && lh && rh) {
        const shoulderRot = rs.z - ls.z;
        const hipRotRaw   = rh.z - lh.z;
        const thoracicRot = shoulderRot - hipRotRaw;
        zNoiseAccum.push(Math.abs(thoracicRot));
      }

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
      zNoiseAccum      = [];
      callbacks.onProgress(0);
    }
  }

  function _confirm(): void {
    const zNoise = zNoiseAccum.length > 0
      ? zNoiseAccum.reduce((a, b) => a + b, 0) / zNoiseAccum.length
      : 0.02;

    const data: CalibrationData = {
      baseShoulderW: Math.max(0.05, _ewmaShoulderW || 0.10),
      baseHipW:      Math.max(0.04, _ewmaHipW      || 0.08),
      lowHipY:       _ewmaLowHipY  || 0.65,
      shoulderY:     _ewmaShoulderY || 0.35,
      zNoise:        Math.max(0, zNoise),
      timestamp:     Date.now(),
    };

    playCalibrationBeep();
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
      zNoiseAccum      = [];
      lastLogTime      = 0;
      _ewmaShoulderW   = 0;
      _ewmaHipW        = 0;
      _ewmaLowHipY     = 0;
      _ewmaShoulderY   = 0;

      callbacks.onMessage('Take a wide low stance — face the camera squarely');
      callbacks.onChecklist([
        { label: 'Full body visible', pass: false },
        { label: 'Wide low stance',   pass: false },
        { label: 'Square to camera',  pass: false },
      ]);
      callbacks.onProgress(0);
      callbacks.onTimerText('');

      calibrating = true;
      speak('Take a wide low stance with hips lowered, and face the camera straight on.');
      callbacks.startDetectionLoop(_onFrame);
    },

    stop(): void {
      calibrating = false;
      callbacks.stopDetectionLoop();
    },
  };
}
