// calibration.ts — Calibration gate for BB6 Peacock Stance
// Factory function: createCalibrationEngine(callbacks)
// Direct port of calibration.js — DOM coupling replaced with callbacks.
//
// Three gates must hold simultaneously for HOLD_MS:
//   1. Full body in frame (nose, both shoulders, ankles, a hip visible)
//   2. One foot lifted: abs(L_ANK.y - R_ANK.y) > 0.05
//   3. Arms spread & level: wrist spread > shoulderW * 2.4, within ±shoulderW*0.7 of shoulder line

import type { NormalizedLandmark, CalibrationData, CheckItem, FrameCallback } from './types';
import {
  drawSkeleton,
  drawCalibrationInstruction,
} from './ui';
import { playCalibrationBeep, playRisingTone, speak } from './audio';

const HOLD_MS    = 400;
const TIMEOUT_MS = 40000;
const MIN_CONF   = 0.35;
const EMA_ALPHA  = 0.25;

export interface CalibrationCallbacks {
  startDetectionLoop: (cb: FrameCallback) => void;
  stopDetectionLoop:  () => void;
  onMessageUpdate:    (msg: string) => void;
  onChecklistUpdate:  (items: CheckItem[]) => void;
  onProgressUpdate:   (frac: number) => void;
  onTimerUpdate:      (text: string) => void;
  onTimeout:          () => void;
  onComplete:         (data: CalibrationData) => void;
}

export interface CalibrationEngine {
  start: (isLegSwitch: boolean) => void;
  stop:  () => void;
}

export function createCalibrationEngine(callbacks: CalibrationCallbacks): CalibrationEngine {
  let calibrating   = false;
  let holdStart     = 0;
  let isHolding     = false;
  let calibStart    = 0;
  let lastSpeakTime = 0;
  let lastGapMsg    = '';
  let risingPlayed  = false;
  let smAnkleYL: number | null = null;
  let smAnkleYR: number | null = null;

  function _emitGuidance(msg: string, now: number): void {
    if (msg === lastGapMsg) return;
    if (now - lastSpeakTime < 2500) return;
    lastGapMsg    = msg;
    lastSpeakTime = now;
    if (msg !== 'Hold still…') speak(msg);
  }

  function _capture(lm: NormalizedLandmark[], shoulderW: number): void {
    const lSh  = lm[11], rSh  = lm[12];
    const lAnk = lm[27], rAnk = lm[28];
    const smL  = smAnkleYL ?? lAnk.y;
    const smR  = smAnkleYR ?? rAnk.y;
    const liftedSide: 'left' | 'right' = smL < smR ? 'left' : 'right';

    const data: CalibrationData = {
      baseShoulderW:  shoulderW,
      liftedSide,
      standingAnkleY: Math.max(smL, smR),
      lShoulderX:     lSh.x,
      rShoulderX:     rSh.x,
      shoulderMidY:   (lSh.y + rSh.y) / 2,
      timestamp:      Date.now(),
    };

    playCalibrationBeep();
    callbacks.stopDetectionLoop();
    calibrating = false;
    callbacks.onComplete(data);
  }

  function _onFrame(lm: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, W: number, H: number): void {
    if (!calibrating) return;

    const now     = performance.now();
    const elapsed = now - calibStart;

    callbacks.onTimerUpdate(Math.ceil(elapsed / 1000) + 's / 40s');

    if (elapsed > TIMEOUT_MS) {
      calibrating = false;
      callbacks.stopDetectionLoop();
      callbacks.onTimeout();
      speak('Calibration timed out. Please try again.', 'high');
      return;
    }

    if (!lm) {
      _emitGuidance('Step closer — camera cannot see you', now);
      callbacks.onChecklistUpdate([
        { label: 'Full body visible', pass: false },
        { label: 'One leg lifted',    pass: false },
        { label: 'Arms spread level', pass: false },
      ]);
      callbacks.onProgressUpdate(0);
      holdStart = 0; isHolding = false;
      return;
    }

    drawSkeleton(lm, ctx, W, H);

    // Gate 1: full body
    const nose = lm[0];
    const lSh  = lm[11], rSh  = lm[12];
    const lHip = lm[23], rHip = lm[24];
    const lAnk = lm[27], rAnk = lm[28];
    const lWr  = lm[15], rWr  = lm[16];

    const vis = (lmk: NormalizedLandmark | undefined): boolean => (lmk?.visibility ?? 1) >= MIN_CONF;
    const gateBody = vis(nose) && vis(lSh) && vis(rSh) &&
                     (vis(lHip) || vis(rHip)) &&
                     vis(lAnk) && vis(rAnk);

    // Gate 2: foot lifted
    if (vis(lAnk) && vis(rAnk)) {
      smAnkleYL = smAnkleYL === null ? lAnk.y : EMA_ALPHA * lAnk.y + (1 - EMA_ALPHA) * smAnkleYL;
      smAnkleYR = smAnkleYR === null ? rAnk.y : EMA_ALPHA * rAnk.y + (1 - EMA_ALPHA) * smAnkleYR;
    }
    const ankleDiff = smAnkleYL !== null ? Math.abs(smAnkleYL - smAnkleYR!) : 0;
    const gateFoot  = gateBody && ankleDiff > 0.05;

    // Gate 3: arms spread & level
    let gateArms  = false;
    let shoulderW = 0;
    if (gateBody && vis(lWr) && vis(rWr)) {
      shoulderW    = Math.sqrt((lSh.x - rSh.x) ** 2 + (lSh.y - rSh.y) ** 2);
      const spread = Math.abs(lWr.x - rWr.x);
      const shY    = (lSh.y + rSh.y) / 2;
      const lOff   = Math.abs(lWr.y - shY);
      const rOff   = Math.abs(rWr.y - shY);
      gateArms = spread > shoulderW * 2.4 &&
                 lOff < shoulderW * 0.7 &&
                 rOff < shoulderW * 0.7;
    }

    const allPassed = gateBody && gateFoot && gateArms;

    let gap = '';
    if (!gateBody)      gap = 'Step back — make sure head, shoulders, and feet are all visible';
    else if (!gateFoot) gap = 'Lift one foot higher — keep balance on the other leg';
    else if (!gateArms) gap = 'Spread both arms out wide to the sides at shoulder height';
    else                gap = 'Hold still…';

    drawCalibrationInstruction(ctx, W, H, gap);
    callbacks.onMessageUpdate(gap);
    _emitGuidance(gap, now);

    callbacks.onChecklistUpdate([
      { label: 'Full body visible', pass: gateBody },
      { label: 'One leg lifted',    pass: gateFoot },
      { label: 'Arms spread level', pass: gateArms },
    ]);

    if (allPassed) {
      if (!isHolding) { holdStart = now; isHolding = true; risingPlayed = false; }
      if (!risingPlayed) { playRisingTone(HOLD_MS); risingPlayed = true; }
      const frac = Math.min(1, (now - holdStart) / HOLD_MS);
      callbacks.onProgressUpdate(frac);
      if (now - holdStart >= HOLD_MS) {
        _capture(lm, shoulderW);
      }
    } else {
      holdStart = 0; isHolding = false; risingPlayed = false;
      callbacks.onProgressUpdate(0);
    }
  }

  return {
    start(isLegSwitch: boolean): void {
      calibrating   = true;
      holdStart     = 0;
      isHolding     = false;
      calibStart    = performance.now();
      lastSpeakTime = 0;
      lastGapMsg    = '';
      risingPlayed  = false;
      smAnkleYL     = null;
      smAnkleYR     = null;

      const msg = isLegSwitch
        ? 'Now lift the other leg and spread both arms out to the sides'
        : 'Lift one leg and spread both arms out to the sides at shoulder height';
      callbacks.onMessageUpdate(msg);
      callbacks.onChecklistUpdate([]);
      callbacks.onProgressUpdate(0);
      callbacks.onTimerUpdate('');
      speak(msg, 'high');
      callbacks.startDetectionLoop(_onFrame);
    },

    stop(): void {
      calibrating = false;
      callbacks.stopDetectionLoop();
    },
  };
}
