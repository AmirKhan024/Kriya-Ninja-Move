// calibration.ts — NN7 Chuvadukal Footwork calibration gate
//
// Gate criteria (all must hold ~300 ms):
//   1. chkBody:  both hips, both ankles, both foot-index visibility > 0.5
//   2. chkStand: abs(lAnkle.x - rAnkle.x) < shoulderW * 1.6  (home base, not mid-step)
//   3. chkFloor: floorY < 0.9  (feet not jammed at bottom edge — room to render front targets)
//
// On confirm: EMA-locks baseline → exports calibrationData → calls onComplete().
// Direct port of calibration.js — DOM coupling replaced with callbacks.

import type { NormalizedLandmark, CalibrationData, CheckItem, FrameCallback } from './types';
import {
  drawSkeleton, drawStandingGhost, drawCalibrationInstruction,
} from './ui';
import { playCalibrationBeep, playRisingTone, speak } from './audio';

const CONFIRM_MS  = 300;    // hold duration before calibration confirms
const TIMEOUT_MS  = 30000;  // max calibration time
const EMA_ALPHA   = 0.1;    // baseline smoothing

// Spec constants used for baseline derivation
const STEP_REACH_X_K = 1.8;
const STEP_REACH_Y_K = 0.5;
const PERSP_K        = 0.5;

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

  // EMA accumulators
  let _sw  = 0;  // shoulder width
  let _hx  = 0;  // home X (foot mid)
  let _fy  = 0;  // floor Y
  let _ll  = 0;  // leg length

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

    drawStandingGhost(ctx, w, h);

    if (!landmarks) {
      drawCalibrationInstruction(ctx, w, h, 'Step closer — camera cannot see you');
      callbacks.onMessage('Step closer to the camera');
      callbacks.onChecklist([
        { label: 'Full body visible',   pass: false },
        { label: 'Feet in home stance', pass: false },
        { label: 'Floor room OK',       pass: false },
      ]);
      callbacks.onProgress(0);
      holdStartTime = 0;
      isHolding     = false;
      return;
    }

    drawSkeleton(landmarks, ctx, w, h);

    const ls = landmarks[11], rs = landmarks[12];
    const lh = landmarks[23], rh = landmarks[24];
    const la = landmarks[27], ra = landmarks[28];
    const lf = landmarks[31], rf = landmarks[32];

    const vis = (lm: NormalizedLandmark | undefined): boolean => lm == null ? true : (lm.visibility ?? 1) >= 0.5;

    // Gate 1: body visible
    const chkBody = !!(ls && rs && lh && rh && la && ra && lf && rf
      && vis(lh) && vis(rh) && vis(la) && vis(ra) && vis(lf) && vis(rf));

    // Gate 2: home stance (feet not too wide apart)
    let shoulderW = 0.10;
    if (ls && rs) shoulderW = Math.abs(rs.x - ls.x);
    const chkStand = !!(la && ra && Math.abs(la.x - ra.x) < shoulderW * 1.6);

    // Gate 3: floor room
    const floorY = la && ra ? Math.max(la.y, ra.y) : 1.0;
    const chkFloor = floorY < 0.9;

    const allPassed = chkBody && chkStand && chkFloor;

    let msg: string;
    if (!chkBody)   msg = 'Step back so your full body fits in frame';
    else if (!chkStand) msg = 'Stand with both feet shoulder-width apart, flat on floor';
    else if (!chkFloor) msg = 'Step back slightly — need floor space below your feet';
    else                msg = 'Hold still…';

    drawCalibrationInstruction(ctx, w, h, msg);
    callbacks.onMessage(msg);

    callbacks.onChecklist([
      { label: 'Full body visible',   pass: chkBody   },
      { label: 'Feet in home stance', pass: chkStand  },
      { label: 'Floor room OK',       pass: chkFloor  },
    ]);

    if (allPassed) {
      // EMA smooth the baseline values
      if (ls && rs) {
        const sw = Math.abs(rs.x - ls.x);
        _sw = _sw === 0 ? sw : EMA_ALPHA * sw + (1 - EMA_ALPHA) * _sw;
      }
      if (la && ra) {
        const hx = (la.x + ra.x) / 2;
        const fy = Math.max(la.y, ra.y);
        _hx = _hx === 0 ? hx : EMA_ALPHA * hx + (1 - EMA_ALPHA) * _hx;
        _fy = _fy === 0 ? fy : EMA_ALPHA * fy + (1 - EMA_ALPHA) * _fy;
      }
      if (lh && rh && la && ra) {
        const hipMidY  = (lh.y + rh.y) / 2;
        const hipMidX  = (lh.x + rh.x) / 2;
        const ankMidY  = (la.y + ra.y) / 2;
        const ankMidX  = (la.x + ra.x) / 2;
        const ll = Math.hypot(hipMidX - ankMidX, hipMidY - ankMidY);
        _ll = _ll === 0 ? ll : EMA_ALPHA * ll + (1 - EMA_ALPHA) * _ll;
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
      callbacks.onProgress(0);
    }
  }

  function _confirm(): void {
    const sw  = Math.max(0.05, _sw  || 0.10);
    const hx  = _hx  || 0.50;
    const fy  = _fy  || 0.85;
    const ll  = Math.max(0.05, _ll  || 0.30);

    const data: CalibrationData = {
      baseShoulderW:  sw,
      baseHomeX:      hx,
      baseFloorY:     fy,
      baseLegLength:  ll,
      baseStepReachX: sw * STEP_REACH_X_K,
      baseStepReachY: ll * STEP_REACH_Y_K * PERSP_K,
      timestamp:      Date.now(),
    };

    calibrating = false;
    playCalibrationBeep();
    callbacks.stopDetectionLoop();
    callbacks.onComplete(data);
  }

  return {
    start(): void {
      calibrating      = true;
      calibStartTime   = performance.now();
      holdStartTime    = 0;
      isHolding        = false;
      risingTonePlayed = false;
      _sw = _hx = _fy = _ll = 0;

      callbacks.onMessage('Stand so your full body is visible — feet shoulder-width apart, flat on the floor');
      callbacks.onChecklist([
        { label: 'Full body visible', pass: false },
        { label: 'Feet in home stance', pass: false },
        { label: 'Floor room OK', pass: false },
      ]);
      callbacks.onProgress(0);
      callbacks.onTimerText('');
      speak('Stand so your full body is visible from head to feet with both feet flat on the floor.');
      callbacks.startDetectionLoop(_onFrame);
    },

    stop(): void {
      calibrating = false;
      callbacks.stopDetectionLoop();
    },
  };
}
