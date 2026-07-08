// calibration.ts — KS5 Meipayattu calibration engine
//
// Gate criteria (all must hold ~600 ms):
//   1. chkBody:    NOSE, both shoulders, both wrists, both hips, both knees visible > 0.5
//   2. chkArmsLow: mean(L_WR.y, R_WR.y) > hipMid.y  (wrists at/below hips)
//   3. chkUpright: noseY > OVERHEAD_RISE_K * shoulderW  (headroom for zone 5)
//
// On confirm: locks baseline (EMA α=0.1) → exports calibrationData → calls onComplete().
// Direct port of calibration.js — DOM coupling replaced with callbacks.

import type { NormalizedLandmark, CalibrationData, CheckItem, FrameCallback } from './types';
import { drawSkeleton, drawStandingGhost, drawCalibrationInstruction } from './ui';
import { playCalibrationBeep, playRisingTone, speak } from './audio';

const CONFIRM_MS      = 600;    // hold ~20 frames before confirming
const TIMEOUT_MS      = 30000;
const MIN_VIS         = 0.5;
const OVERHEAD_RISE_K = 0.9;    // zone-5 clearance constant (must match activity.ts GAME.OVERHEAD_RISE_K)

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

  // EMA accumulators (α = 0.1)
  let _ewmaShoulderW  = 0;
  let _ewmaKneeY      = 0;
  let _ewmaHipY       = 0;
  let _ewmaShoulderY  = 0;
  let _ewmaNoseY      = 0;
  let _ewmaWristLowY  = 0;

  function _ema(val: number, prev: number, alpha: number): number {
    return prev === 0 ? val : alpha * val + (1 - alpha) * prev;
  }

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
        { label: 'Full body visible', pass: false },
        { label: 'Arms resting low', pass: false },
        { label: 'Headroom OK',       pass: false },
      ]);
      callbacks.onProgress(0);
      holdStartTime = 0;
      isHolding     = false;
      return;
    }

    drawSkeleton(landmarks, ctx, w, h);

    const lm   = landmarks;
    const nose = lm[0];
    const ls   = lm[11], rs = lm[12];
    const lw   = lm[15], rw = lm[16];
    const lh   = lm[23], rh = lm[24];
    const lk   = lm[25], rk = lm[26];

    const vis = (v: NormalizedLandmark | undefined): boolean =>
      v == null ? false : (v.visibility ?? 1) >= MIN_VIS;

    // Gate 1: all key landmarks visible
    const chkBody = vis(nose) && vis(ls) && vis(rs) &&
                    vis(lw) && vis(rw) && vis(lh) && vis(rh) &&
                    vis(lk) && vis(rk);

    // Gate 2: wrists at/below hips (arms resting low)
    let chkArmsLow = false;
    if (chkBody && lw && rw && lh && rh) {
      const wristMeanY = (lw.y + rw.y) / 2;
      const hipMidY    = (lh.y + rh.y) / 2;
      chkArmsLow = wristMeanY > hipMidY;   // larger y = lower on screen
    }

    // Gate 3: nose has headroom above the overhead zone (room to render zone 5)
    let chkUpright = false;
    if (chkBody && nose && ls && rs) {
      const shoulderW = Math.abs(rs.x - ls.x);
      chkUpright = nose.y > OVERHEAD_RISE_K * shoulderW;   // nose high enough vs its own headroom
    }

    const allPassed = chkBody && chkArmsLow && chkUpright;

    let msg: string;
    if (!chkBody)         msg = 'Step back so head, hands, and knees are all visible';
    else if (!chkArmsLow) msg = 'Let your arms hang at your sides';
    else if (!chkUpright) msg = 'Step back a bit further from the camera';
    else                   msg = 'Hold still…';

    drawCalibrationInstruction(ctx, w, h, msg);
    callbacks.onMessage(msg);
    callbacks.onChecklist([
      { label: 'Full body visible', pass: !!chkBody },
      { label: 'Arms resting low', pass: !!chkArmsLow },
      { label: 'Headroom OK',       pass: !!chkUpright },
    ]);

    if (allPassed) {
      // Accumulate EMA baseline
      if (ls && rs && lh && rh && lk && rk && lw && rw && nose) {
        const sw = Math.abs(rs.x - ls.x);
        _ewmaShoulderW  = _ema(sw, _ewmaShoulderW, 0.1);
        _ewmaShoulderY  = _ema((ls.y + rs.y) / 2, _ewmaShoulderY, 0.1);
        _ewmaHipY       = _ema((lh.y + rh.y) / 2, _ewmaHipY, 0.1);
        _ewmaKneeY      = _ema((lk.y + rk.y) / 2, _ewmaKneeY, 0.1);
        _ewmaNoseY      = _ema(nose.y, _ewmaNoseY, 0.1);
        _ewmaWristLowY  = _ema((lw.y + rw.y) / 2, _ewmaWristLowY, 0.1);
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
    const data: CalibrationData = {
      shoulderW:      Math.max(0.05, _ewmaShoulderW  || 0.15),
      standKneeY:     _ewmaKneeY     || 0.75,
      standHipY:      _ewmaHipY      || 0.60,
      standShoulderY: _ewmaShoulderY || 0.35,
      noseY:          _ewmaNoseY     || 0.18,
      wristLowY:      _ewmaWristLowY || 0.65,
      timestamp:      Date.now(),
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
      _ewmaShoulderW   = 0;
      _ewmaKneeY       = 0;
      _ewmaHipY        = 0;
      _ewmaShoulderY   = 0;
      _ewmaNoseY       = 0;
      _ewmaWristLowY   = 0;

      callbacks.onMessage('Stand upright — arms at sides, feet flat on the floor');
      callbacks.onChecklist([
        { label: 'Full body visible', pass: false },
        { label: 'Arms resting low', pass: false },
        { label: 'Headroom OK',       pass: false },
      ]);
      callbacks.onProgress(0);
      callbacks.onTimerText('');

      calibrating = true;
      speak('Stand so your full body is visible from head to feet, arms relaxed at your sides.');
      callbacks.startDetectionLoop(_onFrame);
    },

    stop(): void {
      calibrating = false;
      callbacks.stopDetectionLoop();
    },
  };
}
