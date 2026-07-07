// calibration.ts — Horse-stance calibration gate for FA8
//
// Gate criteria (all must hold ~300 ms):
//   1. chkBody:    both shoulders, hips, wrists, knees, ankles visibility > 0.5
//   2. chkStance:  |lAnk.x - rAnk.x| > shoulderW*1.4 AND hipMid.y > kneeMid.y - 0.18 (wide+low)
//   3. chkUpright: |leanDeg| < 8 AND liveTorso near full length
//
// On confirm: locks baseline (EMA α=0.1): shoulderW, torso, lowHipY → exports calibrationData
// Direct port of calibration.js — DOM coupling replaced with callbacks.

import type { NormalizedLandmark, CalibrationData, CheckItem, FrameCallback } from './types';
import {
  // BACKUP 2026-07-07: drawCalibrationInstruction removed — canvas text can be cropped by
  // object-fit:cover; the DOM overlay (onMessage) already shows it. Rollback: re-add + restore calls.
  drawSkeleton,
  drawHorseStanceGhost,
} from './ui';
import { playCalibrationBeep, playRisingTone, speak } from './audio';

const CONFIRM_MS = 300;
const TIMEOUT_MS = 30000;
const MIN_VIS    = 0.5;
const SIGN       = 1;  // flip to -1 if lean sign inverted on device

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

  let _ewmaShoulderW = 0;
  let _ewmaTorso     = 0;
  let _ewmaLowHipY   = 0;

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

    drawHorseStanceGhost(ctx, w, h);

    if (!landmarks) {
      // BACKUP 2026-07-07: removed canvas drawCalibrationInstruction (cropping). DOM overlay only.
      callbacks.onMessage('Step back so your full body is visible');
      callbacks.onChecklist([
        { label: 'Full body visible', pass: false },
        { label: 'Wide horse stance', pass: false },
        { label: 'Standing upright',  pass: false },
      ]);
      callbacks.onProgress(0);
      holdStartTime = 0;
      isHolding     = false;
      return;
    }

    drawSkeleton(landmarks, ctx, w, h);

    const lm = landmarks;
    const ls = lm[11], rs = lm[12];
    const lh = lm[23], rh = lm[24];
    const lw = lm[15], rw = lm[16];
    const lk = lm[25], rk = lm[26];
    const la = lm[27], ra = lm[28];

    const vis = (v: NormalizedLandmark | undefined): boolean =>
      v == null ? true : (v.visibility ?? 1) >= MIN_VIS;

    const chkBody = !!(
      vis(ls) && vis(rs) && vis(lh) && vis(rh) &&
      vis(lw) && vis(rw) && vis(lk) && vis(rk) && vis(la) && vis(ra) &&
      ls && rs && lh && rh && lw && rw && lk && rk && la && ra
    );

    let chkStance  = false;
    let chkUpright = false;
    let leanDeg    = 0;
    let liveTorso  = 0;
    let shoulderW  = 0;

    if (chkBody && ls && rs && lh && rh && lk && rk && la && ra) {
      const shoulderMid = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
      const hipMid      = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 };
      const kneeMid     = { x: (lk.x + rk.x) / 2, y: (lk.y + rk.y) / 2 };

      shoulderW = Math.abs(rs.x - ls.x);
      liveTorso = Math.hypot(shoulderMid.x - hipMid.x, shoulderMid.y - hipMid.y);

      // chkStance: feet wide + hips low
      const feetWide = Math.abs(la.x - ra.x) > shoulderW * 1.4;
      const hipsLow  = hipMid.y > kneeMid.y - 0.18;
      chkStance = feetWide && hipsLow;

      // chkUpright: small lean angle + torso not foreshortened
      const leanAngle = Math.atan2(shoulderMid.x - hipMid.x, hipMid.y - shoulderMid.y) * SIGN;
      leanDeg = leanAngle * 180 / Math.PI;
      const torsoOk = liveTorso > 0.06; // not folded forward
      chkUpright = Math.abs(leanDeg) < 8 && torsoOk;

      // EMA baselines
      const alpha    = 0.1;
      _ewmaShoulderW = _ewmaShoulderW === 0 ? shoulderW : alpha * shoulderW + (1 - alpha) * _ewmaShoulderW;
      _ewmaTorso     = _ewmaTorso     === 0 ? liveTorso : alpha * liveTorso + (1 - alpha) * _ewmaTorso;
      _ewmaLowHipY   = _ewmaLowHipY   === 0 ? hipMid.y  : alpha * hipMid.y  + (1 - alpha) * _ewmaLowHipY;
    }

    const allPassed = chkBody && chkStance && chkUpright;

    let msg: string;
    if (!chkBody)      msg = 'Step back so your full body is in frame';
    else if (!chkStance)   msg = 'Widen your stance — feet apart, knees bent';
    else if (!chkUpright)  msg = 'Stand tall — trunk upright, less than 8° lean';
    else                   msg = 'Hold still…';

    // BACKUP 2026-07-07: removed canvas drawCalibrationInstruction (cropping). DOM overlay only.
    callbacks.onMessage(msg);
    callbacks.onChecklist([
      { label: 'Full body visible', pass: !!chkBody },
      { label: 'Wide horse stance', pass: !!chkStance },
      { label: 'Standing upright',  pass: !!chkUpright },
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

    // suppress unused leanDeg, liveTorso, shoulderW in strict mode
    void leanDeg; void liveTorso; void shoulderW;
  }

  function _confirm(): void {
    const data: CalibrationData = {
      baseShoulderW: Math.max(0.05, _ewmaShoulderW || 0.10),
      baseTorso:     Math.max(0.06, _ewmaTorso     || 0.20),
      baseLowHipY:   _ewmaLowHipY || 0.70,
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
      _ewmaShoulderW   = 0;
      _ewmaTorso       = 0;
      _ewmaLowHipY     = 0;

      callbacks.onMessage('Take a wide horse stance — feet apart, knees bent, stand tall');
      callbacks.onChecklist([
        { label: 'Full body visible', pass: false },
        { label: 'Wide horse stance', pass: false },
        { label: 'Standing upright',  pass: false },
      ]);
      callbacks.onProgress(0);
      callbacks.onTimerText('');

      speak('Stand in a wide horse stance — feet wide apart, knees slightly bent, trunk upright.');
      calibrating = true;
      callbacks.startDetectionLoop(_onFrame);
    },

    stop(): void {
      calibrating = false;
      callbacks.stopDetectionLoop();
    },
  };
}
