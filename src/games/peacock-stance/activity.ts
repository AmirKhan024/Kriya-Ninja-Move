// activity.ts — Core game engine for BB6 Peacock Stance
// Factory function: createActivityEngine(callbacks)
// Direct port of activity.js — DOM coupling replaced with callbacks.

import type {
  NormalizedLandmark,
  CalibrationData,
  RawGameData,
  HUDState,
  FrameCallback,
  Vec2,
} from './types';
import {
  drawSkeleton, drawGreenBall, drawRedBall,
  drawBallPop, drawScoreLabel,
} from './ui';
import {
  playGreenPop, playHeadHold, playRedPenalty, playRepComplete,
  playLegSwitch, playCompleteChime, playPenaltyBreak, speak,
} from './audio';

// ── Constants ─────────────────────────────────────────────────────────────────
const LM = {
  NOSE: 0, L_SH: 11, R_SH: 12, L_EL: 13, R_EL: 14, L_WR: 15, R_WR: 16,
  L_HIP: 23, R_HIP: 24, L_KN: 25, R_KN: 26, L_ANK: 27, R_ANK: 28,
  L_FOOT: 31, R_FOOT: 32,
};

const GAME = {
  REPS_PER_LEG: 3,
  LEGS:          2,
  DURATION_S:    75,
  ARM_REACH_K:   1.75,
  HEAD_RISE_K:   0.95,
  BALL_RADIUS_K: 0.55,
  SWAY_THRESHOLD_DEG: 6,
};
const REACH_ALPHA  = 0.35;
const POSTURE_BREAK_MS = 500;
const LIFT_CLEAR_DIFF  = 0.12;

// ── Callbacks ─────────────────────────────────────────────────────────────────
export interface ActivityCallbacks {
  startDetectionLoop: (cb: FrameCallback) => void;
  stopDetectionLoop:  () => void;
  onHUDUpdate:    (state: HUDState) => void;
  onPoseLost:     (lost: boolean) => void;
  onLegSwitch:    () => void;
  onComplete:     (rawData: RawGameData) => void;
}

export interface ActivityEngine {
  startGame:            (calData: CalibrationData) => void;
  resumeAfterLegSwitch: (calData: CalibrationData) => void;
  stop:                 () => void;
}

// ── Pop record ─────────────────────────────────────────────────────────────
interface Pop { nx: number; ny: number; color: string; label: string; t: number; tTotal: number; }

// ── Factory ───────────────────────────────────────────────────────────────────
export function createActivityEngine(callbacks: ActivityCallbacks): ActivityEngine {
  // ── Module state ──
  const S = {
    active:            false,
    phase:             'idle' as 'idle' | 'playing' | 'leg_switch' | 'complete',
    currentLeg:        0,
    rep:               0,
    greenBusts:        0,
    redBusts:          0,
    hudScore:          0,
    penalL3Points:     0,
    penalL3Count:      0,
    reachEMA:          0,
    spreadEMA:         0,
    armed:             false,
    handLhit:          false,
    handRhit:          false,
    headHit:           false,
    redArmed:          true,
    footLifted:        false,
    comBase:           null as Vec2 | null,
    perLeg:            [{ g: 0, r: 0, sway: 0 }, { g: 0, r: 0, sway: 0 }],
    baseShoulderW:     0,
    liftedSide:        'right' as 'left' | 'right',
    timerRemaining:    75,
    timerStart:        0,
    timerOffset:       0,
    lastPostureBreak:  0,
    postureBreakStart: 0,
    postureIsBroken:   false,
    postureRearmed:    true,
    pops:              [] as Pop[],
    redFlashUntil:     0,
    lastPoseLostSpeak: 0,
    activeElapsedSec:  0,
  };

  function _getRawData(): RawGameData {
    return {
      testId:            'BB6',
      greenBusts:        S.greenBusts,
      redBusts:          S.redBusts,
      penalLevel3Count:  S.penalL3Count,
      penalL3Points:     S.penalL3Points,
      leg1Green:         S.perLeg[0].g,
      leg1Red:           S.perLeg[0].r,
      leg1MaxSway:       +S.perLeg[0].sway.toFixed(2),
      leg2Green:         S.perLeg[1].g,
      leg2Red:           S.perLeg[1].r,
      leg2MaxSway:       +S.perLeg[1].sway.toFixed(2),
      maxSwayDeg:        +Math.max(S.perLeg[0].sway, S.perLeg[1].sway).toFixed(2),
      elapsed:           S.activeElapsedSec,
    };
  }

  // ── Per-frame ─────────────────────────────────────────────────────────────
  function _onFrame(lm: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, W: number, H: number): void {
    if (!S.active || S.phase === 'complete') return;

    const now = performance.now();

    if (S.phase === 'playing') {
      const elapsed    = (now - S.timerStart) / 1000 + S.timerOffset;
      S.timerRemaining    = Math.max(0, GAME.DURATION_S - elapsed);
      S.activeElapsedSec  = elapsed;
      if (S.timerRemaining <= 0) { _complete(); return; }
    }

    if (!lm) {
      callbacks.onPoseLost(true);
      if (now - S.lastPoseLostSpeak > 4000) {
        speak('Get back in frame!');
        S.lastPoseLostSpeak = now;
      }
      _renderPops(ctx, W, H, now);
      _updateHUD();
      return;
    }
    callbacks.onPoseLost(false);

    if (S.phase !== 'playing') return;

    // ── Anthropometry ───────────────────────────────────────────────────────
    const { targets, sc } = _computeTargets(lm);

    // ── Reach EMA ─────────────────────────────────────────────────────────
    const torso      = _dist(sc.shoulderMid, sc.hipMid);
    const lWr        = lm[LM.L_WR], rWr = lm[LM.R_WR];
    const wristMeanY = ((lWr?.y ?? 0.5) + (rWr?.y ?? 0.5)) / 2;
    const rawReach   = (sc.shoulderMid.y + torso * 0.4 - wristMeanY) / (torso * 0.9 + 0.001);
    const reach      = Math.max(0, Math.min(1, rawReach));
    S.reachEMA       = REACH_ALPHA * reach + (1 - REACH_ALPHA) * S.reachEMA;

    // ── Arm-spread EMA ────────────────────────────────────────────────────
    const SPREAD_ALPHA = 0.35;
    const wristSpread  = Math.abs((lWr?.x ?? 0.5) - (rWr?.x ?? 0.5));
    const spreadRatio  = wristSpread / (sc.shoulderW + 0.001);
    S.spreadEMA        = SPREAD_ALPHA * spreadRatio + (1 - SPREAD_ALPHA) * S.spreadEMA;

    // ── Sway ─────────────────────────────────────────────────────────────
    const com: Vec2 = {
      x: sc.hipMid.x * 0.6 + sc.shoulderMid.x * 0.4,
      y: sc.hipMid.y * 0.6 + sc.shoulderMid.y * 0.4,
    };
    if (!S.comBase) S.comBase = { ...com };
    const swayDeg = Math.atan2(_dist(com, S.comBase), 1) * 180 / Math.PI;
    if (swayDeg > S.perLeg[S.currentLeg].sway) S.perLeg[S.currentLeg].sway = swayDeg;

    // ── Posture break (L3) ───────────────────────────────────────────────
    _checkPostureBreak(lm, now);

    // ── Arming ───────────────────────────────────────────────────────────
    const SPREAD_REST = 1.4;
    if (S.spreadEMA < SPREAD_REST) {
      if (!S.armed) {
        S.armed    = true;
        S.handLhit = false;
        S.handRhit = false;
        S.headHit  = false;
      }
    }

    // ── Green busts ──────────────────────────────────────────────────────
    const SPREAD_ARM = 2.2;
    if (S.armed && S.spreadEMA > SPREAD_ARM) {
      const r    = targets.radius;
      const lWrN = lm[LM.L_WR], rWrN = lm[LM.R_WR];
      const nose = lm[LM.NOSE];

      if (!S.handLhit && lWrN && _distN(lWrN, targets.handL) < r) {
        S.handLhit = true; S.greenBusts++; S.perLeg[S.currentLeg].g++; S.hudScore += 5;
        playGreenPop();
        S.pops.push({ nx: targets.handL.x, ny: targets.handL.y, color: '#22c55e', label: '+5', t: now, tTotal: 600 });
      }
      if (!S.handRhit && rWrN && _distN(rWrN, targets.handR) < r) {
        S.handRhit = true; S.greenBusts++; S.perLeg[S.currentLeg].g++; S.hudScore += 5;
        playGreenPop();
        S.pops.push({ nx: targets.handR.x, ny: targets.handR.y, color: '#22c55e', label: '+5', t: now, tTotal: 600 });
      }
      if (S.handLhit && S.handRhit && !S.headHit && nose && _distN(nose, targets.head) < r * 1.4) {
        S.headHit = true; S.greenBusts++; S.perLeg[S.currentLeg].g++; S.hudScore += 5;
        playHeadHold();
        S.pops.push({ nx: targets.head.x, ny: targets.head.y, color: '#a855f7', label: '+5', t: now, tTotal: 700 });
      }
      if (S.handLhit && S.handRhit) {
        S.armed = false;
        _advanceRep();
      }
    }

    // ── Red bust ─────────────────────────────────────────────────────────
    _checkRedBust(lm, targets, now);

    // ── Render ───────────────────────────────────────────────────────────
    ctx.clearRect(0, 0, W, H);
    drawSkeleton(lm, ctx, W, H);

    const redFlash = now < S.redFlashUntil;
    drawGreenBall(ctx, targets.handL.x, targets.handL.y, targets.radius * W, W, H, S.handLhit);
    drawGreenBall(ctx, targets.handR.x, targets.handR.y, targets.radius * W, W, H, S.handRhit);
    drawGreenBall(ctx, targets.head.x,  targets.head.y,  targets.radius * W * 0.9, W, H, S.headHit);
    drawRedBall(ctx, targets.redFloor.x, targets.redFloor.y, targets.radius * W, W, H, redFlash);

    _renderPops(ctx, W, H, now);
    _updateHUD();
  }

  // ── Targets ─────────────────────────────────────────────────────────────────
  function _computeTargets(lm: NormalizedLandmark[]) {
    const lSh = lm[LM.L_SH], rSh = lm[LM.R_SH];
    const lHip = lm[LM.L_HIP], rHip = lm[LM.R_HIP];
    const lAnk = lm[LM.L_ANK], rAnk = lm[LM.R_ANK];

    const shoulderW   = _dist(lSh, rSh);
    const shoulderMid = _mid(lSh, rSh);
    const hipMid      = _mid(lHip, rHip);
    const torso       = _dist(shoulderMid, hipMid);

    if (S.baseShoulderW < 0.01) S.baseShoulderW = shoulderW;
    else S.baseShoulderW = 0.1 * shoulderW + 0.9 * S.baseShoulderW;

    const baseW  = S.baseShoulderW;
    const reach  = baseW * GAME.ARM_REACH_K;
    const rise   = baseW * GAME.HEAD_RISE_K;
    const radius = shoulderW * GAME.BALL_RADIUS_K;

    const shY   = shoulderMid.y;
    const handL = { x: lSh.x + reach, y: shY };
    const handR = { x: rSh.x - reach, y: shY };
    const head  = { x: shoulderMid.x,  y: shY - rise };

    const standingAnkle = (lAnk.y >= rAnk.y) ? lAnk : rAnk;
    const liftedHipX    = (lAnk.y < rAnk.y) ? lHip.x : rHip.x;
    const redFloor      = { x: liftedHipX, y: standingAnkle.y };

    return {
      targets: { handL, handR, head, redFloor, radius },
      sc:      { shoulderW, shoulderMid, hipMid, torso, Ls: lSh, Rs: rSh },
    };
  }

  // ── Red bust ─────────────────────────────────────────────────────────────
  function _checkRedBust(lm: NormalizedLandmark[], targets: { redFloor: Vec2; radius: number }, now: number): void {
    const lAnk = lm[LM.L_ANK], rAnk = lm[LM.R_ANK];
    if (!lAnk || !rAnk) return;
    const ankleDiff = Math.abs(lAnk.y - rAnk.y);
    if (ankleDiff > LIFT_CLEAR_DIFF) {
      S.footLifted = true; S.redArmed = true; return;
    }
    if (S.footLifted && S.redArmed) {
      S.footLifted    = false;
      S.redArmed      = false;
      S.redBusts++;
      S.perLeg[S.currentLeg].r++;
      S.redFlashUntil = now + 600;
      playRedPenalty();
      S.pops.push({ nx: targets.redFloor.x, ny: targets.redFloor.y, color: '#ef4444', label: '−L2', t: now, tTotal: 700 });
      speak('Foot dropped — Penal Level 2');
    }
  }

  // ── Posture break (L3) ───────────────────────────────────────────────────
  function _checkPostureBreak(lm: NormalizedLandmark[], now: number): void {
    const lSh  = lm[LM.L_SH],  rSh  = lm[LM.R_SH];
    const lHip = lm[LM.L_HIP], rHip = lm[LM.R_HIP];
    const lKn  = lm[LM.L_KN],  rKn  = lm[LM.R_KN];
    const lAnk = lm[LM.L_ANK], rAnk = lm[LM.R_ANK];
    if (!lSh || !rSh || !lHip || !rHip || !lKn || !rKn || !lAnk || !rAnk) return;

    const lAnkY     = lAnk.y, rAnkY = rAnk.y;
    const standKnee = lAnkY >= rAnkY ? lKn  : rKn;
    const standAnk  = lAnkY >= rAnkY ? lAnk : rAnk;
    const standHip  = lAnkY >= rAnkY ? lHip : rHip;
    const shMid     = _mid(lSh, rSh);
    const hipMid    = _mid(lHip, rHip);

    const kneeAngle  = _angle3(standHip, standKnee, standAnk);
    const trunkAngle = _angle3(shMid, hipMid, standKnee);
    const broken     = kneeAngle < 155 || trunkAngle < 155;

    if (broken) {
      if (!S.postureIsBroken) {
        S.postureIsBroken   = true;
        S.postureBreakStart = now;
      } else if (now - S.postureBreakStart > POSTURE_BREAK_MS && S.postureRearmed) {
        S.postureRearmed = false;
        S.penalL3Points += 15;
        S.penalL3Count++;
        playPenaltyBreak();
        speak('Standing posture broken — Penal Level 3, minus 15 points', 'high');
      }
    } else {
      S.postureIsBroken   = false;
      S.postureBreakStart = 0;
      if (!S.postureRearmed) S.postureRearmed = true;
    }
  }

  // ── Rep / leg flow ───────────────────────────────────────────────────────
  function _advanceRep(): void {
    S.rep++;
    playRepComplete();
    if (S.rep >= GAME.REPS_PER_LEG) {
      if (S.currentLeg === 0) {
        _startLegSwitch();
      } else {
        _complete();
      }
    }
  }

  function _startLegSwitch(): void {
    S.phase = 'leg_switch';
    callbacks.stopDetectionLoop();
    S.timerOffset = GAME.DURATION_S - S.timerRemaining;
    playLegSwitch();
    speak('Great work on leg one! Now switch — lift the other leg and spread your arms.', 'high');
    callbacks.onLegSwitch();
  }

  function _complete(): void {
    S.active = false;
    S.phase  = 'complete';
    callbacks.stopDetectionLoop();
    S.activeElapsedSec = S.timerOffset + (GAME.DURATION_S - S.timerRemaining);
    playCompleteChime();
    callbacks.onComplete(_getRawData());
  }

  // ── Pop animations ───────────────────────────────────────────────────────
  function _renderPops(ctx: CanvasRenderingContext2D, W: number, H: number, now: number): void {
    S.pops = S.pops.filter(p => now - p.t < p.tTotal);
    for (const p of S.pops) {
      const progress = (now - p.t) / p.tTotal;
      drawBallPop(ctx, p.nx, p.ny, progress, p.color, W, H);
      drawScoreLabel(ctx, p.nx, p.ny, progress, p.label, p.color, W, H);
    }
  }

  // ── HUD ──────────────────────────────────────────────────────────────────
  function _updateHUD(): void {
    callbacks.onHUDUpdate({
      hudScore:       S.hudScore,
      rep:            S.rep,
      repsPerLeg:     GAME.REPS_PER_LEG,
      legLabel:       'Leg ' + (S.currentLeg + 1),
      greenBusts:     S.greenBusts,
      redBusts:       S.redBusts,
      timerRemaining: S.timerRemaining,
      reachEMA:       Math.max(0, Math.min(1, (S.spreadEMA - 1.4) / (2.2 - 1.4))),
    });
  }

  // ── Math helpers ─────────────────────────────────────────────────────────
  function _dist(a: Vec2 | NormalizedLandmark | undefined, b: Vec2 | NormalizedLandmark | undefined): number {
    if (!a || !b) return 0;
    return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
  }
  function _distN(a: Vec2, b: Vec2): number { return _dist(a, b); }
  function _mid(a: NormalizedLandmark | undefined, b: NormalizedLandmark | undefined): Vec2 {
    if (!a || !b) return { x: 0.5, y: 0.5 };
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  function _angle3(a: Vec2, vertex: Vec2, c: Vec2): number {
    if (!a || !vertex || !c) return 180;
    const v1  = { x: a.x - vertex.x, y: a.y - vertex.y };
    const v2  = { x: c.x - vertex.x, y: c.y - vertex.y };
    const dot  = v1.x * v2.x + v1.y * v2.y;
    const mag1 = Math.sqrt(v1.x ** 2 + v1.y ** 2);
    const mag2 = Math.sqrt(v2.x ** 2 + v2.y ** 2);
    if (mag1 * mag2 < 1e-6) return 180;
    return Math.acos(Math.max(-1, Math.min(1, dot / (mag1 * mag2)))) * 180 / Math.PI;
  }

  // ── Public API ────────────────────────────────────────────────────────────
  function _resetForLeg(calData: CalibrationData, legIdx: number): void {
    S.baseShoulderW = calData.baseShoulderW;
    S.liftedSide    = calData.liftedSide;
    S.currentLeg    = legIdx;
    S.rep           = 0;
    S.comBase       = null;
    S.armed         = false;
    S.handLhit      = false;
    S.handRhit      = false;
    S.headHit       = false;
    S.redArmed      = true;
    S.footLifted    = false;
    S.spreadEMA     = 0;
    S.postureIsBroken  = false;
    S.postureRearmed   = true;
  }

  return {
    startGame(calData: CalibrationData): void {
      S.active         = true;
      S.phase          = 'playing';
      S.greenBusts     = 0;
      S.redBusts       = 0;
      S.hudScore       = 0;
      S.penalL3Points  = 0;
      S.penalL3Count   = 0;
      S.reachEMA       = 0;
      S.spreadEMA      = 0;
      S.perLeg         = [{ g: 0, r: 0, sway: 0 }, { g: 0, r: 0, sway: 0 }];
      S.timerRemaining = GAME.DURATION_S;
      S.timerStart     = performance.now();
      S.timerOffset    = 0;
      S.pops           = [];
      S.redFlashUntil  = 0;
      S.activeElapsedSec = 0;
      _resetForLeg(calData, 0);

      speak('Game started. Lift your ' + (S.liftedSide === 'right' ? 'right' : 'left') +
            ' leg and raise both arms to hit the green balls.', 'high');
      callbacks.startDetectionLoop(_onFrame);
    },

    resumeAfterLegSwitch(calData: CalibrationData): void {
      _resetForLeg(calData, 1);
      S.phase      = 'playing';
      S.timerStart = performance.now();
      speak('Leg two — go!', 'high');
      callbacks.startDetectionLoop(_onFrame);
    },

    stop(): void {
      S.active = false;
      callbacks.stopDetectionLoop();
    },
  };
}
