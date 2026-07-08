// calibration.ts — Single-phase calibration for FA7 High Front Kick
// Factory pattern — no DOM coupling, all UI updates via callbacks.
//
// Gate criteria (all must hold ~300 ms):
//   1. Full body visible: nose + shoulders + hips + both ankles (visibility > 0.35 or null)
//   2. Feet level: |L_ANK.y − R_ANK.y| < 0.06
//   3. Far enough: torso > 0.12 (shoulder-mid to hip-mid, normalized)
//
// On confirm: locks baseShoulderW (slow EMA) → exports CalibrationData → calls onComplete().

import type { NormalizedLandmark, CalibrationData, CheckItem, FrameCallback } from './types';
import {
  drawSkeleton, drawStandingGhost, drawCalibrationInstruction,
} from './ui';
import { playCalibrationBeep, playRisingTone, speak } from './audio';

const CONFIRM_MS   = 300;    // hold duration before calibration confirms
const TIMEOUT_MS   = 30000;  // max calibration time
const MIN_VIS      = 0.35;   // minimum landmark visibility (null treated as visible)
const MIN_TORSO    = 0.12;   // shoulder→hip distance in normalized coords
const MAX_FEET_GAP = 0.06;   // max allowed ankle-Y asymmetry while standing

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
  let _ewmaShoulderW   = 0;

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
        { label: 'Feet level',        pass: false },
        { label: 'Distance OK',       pass: false },
      ]);
      callbacks.onProgress(0);
      holdStartTime = 0;
      isHolding     = false;
      return;
    }

    drawSkeleton(landmarks, ctx, w, h);

    // Gate 1: full body visible (nose, shoulders, hips, ankles)
    const nose = landmarks[0];
    const ls   = landmarks[11], rs = landmarks[12];
    const lh   = landmarks[23], rh = landmarks[24];
    const la   = landmarks[27], ra = landmarks[28];

    const vis = (v: NormalizedLandmark | undefined): boolean =>
      v == null ? true : (v.visibility ?? 1) >= MIN_VIS;

    const bodyVis = vis(nose) && vis(ls) && vis(rs) && vis(lh) && vis(rh) && vis(la) && vis(ra)
      && !!(ls && rs && lh && rh && la && ra);

    // Gate 2: feet level
    const feetLevel = !!(la && ra && Math.abs(la.y - ra.y) < MAX_FEET_GAP);

    // Gate 3: far enough (torso span)
    let torso = 0;
    if (ls && rs && lh && rh) {
      const shMidY = (ls.y + rs.y) / 2;
      const hiMidY = (lh.y + rh.y) / 2;
      torso = Math.abs(hiMidY - shMidY);
    }
    const distOk = torso >= (isHolding ? MIN_TORSO * 0.85 : MIN_TORSO);

    const allPassed = bodyVis && feetLevel && distOk;

    let msg: string;
    if (!bodyVis)    msg = 'Step back so your full body fits in frame';
    else if (!feetLevel) msg = 'Keep both feet flat on the floor';
    else if (!distOk)    msg = 'Step back — you are too close to the camera';
    else                  msg = 'Hold still…';

    drawCalibrationInstruction(ctx, w, h, msg);
    callbacks.onMessage(msg);
    callbacks.onChecklist([
      { label: 'Full body visible', pass: !!bodyVis },
      { label: 'Feet level',        pass: !!feetLevel },
      { label: 'Distance OK',       pass: !!distOk },
    ]);

    if (allPassed) {
      // Slow EMA for shoulder width
      if (ls && rs) {
        const sw = Math.abs(rs.x - ls.x);
        _ewmaShoulderW = _ewmaShoulderW === 0 ? sw : 0.1 * sw + 0.9 * _ewmaShoulderW;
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
    const sw = Math.max(0.05, _ewmaShoulderW || 0.10);

    const data: CalibrationData = {
      baseShoulderW: sw,
      timestamp: Date.now(),
    };

    playCalibrationBeep();
    calibrating = false;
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
      _ewmaShoulderW   = 0;

      callbacks.onMessage('Stand so your full body is visible — arms relaxed, feet level');
      callbacks.onChecklist([
        { label: 'Full body visible', pass: false },
        { label: 'Feet level',        pass: false },
        { label: 'Distance OK',       pass: false },
      ]);
      callbacks.onProgress(0);
      callbacks.onTimerText('');
      speak('Stand so your full body is visible from head to feet, with both feet flat on the floor.');
      callbacks.startDetectionLoop(_onFrame);
    },

    stop(): void {
      calibrating = false;
      callbacks.stopDetectionLoop();
    },
  };
}
