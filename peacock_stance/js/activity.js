// activity.js — Core game engine for BB6 Peacock Stance
// Anthropometric target placement, bust detection, sway, rep/leg flow, render

import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import { calibrationData, startCalibration } from './calibration.js';
import {
  drawSkeleton, drawGreenBall, drawRedBall,
  drawBallPop, drawScoreLabel, updateHUD, showPoseLost, hidePoseLost
} from './ui.js';
import {
  playGreenPop, playHeadHold, playRedPenalty, playRepComplete,
  playLegSwitch, playCompleteChime, playPenaltyBreak, speak
} from './audio.js';
import { onActivityComplete } from './app.js';
import { debugLog } from './debug.js';

// ── Constants ─────────────────────────────────────────────────
const LM = {
  NOSE:0, L_SH:11, R_SH:12, L_EL:13, R_EL:14, L_WR:15, R_WR:16,
  L_HIP:23, R_HIP:24, L_KN:25, R_KN:26, L_ANK:27, R_ANK:28,
  L_FOOT:31, R_FOOT:32
};

const GAME = {
  REPS_PER_LEG: 3,
  LEGS: 2,
  DURATION_S: 75,
  ARM_REACH_K: 1.75,
  HEAD_RISE_K: 0.95,
  BALL_RADIUS_K: 0.55,
  SWAY_THRESHOLD_DEG: 6,
};
const REACH_ARM   = 0.55;  // reach threshold for bust zone
const REACH_REST  = 0.35;  // reach threshold for re-arming
const REACH_ALPHA = 0.35;
const POSTURE_BREAK_MS = 500;  // sustained slouch needed for L3

// ── Module state ──────────────────────────────────────────────
const S = {
  active:         false,
  phase:          'idle',   // 'playing' | 'leg_switch' | 'complete'
  currentLeg:     0,        // 0 = leg 1, 1 = leg 2
  rep:            0,
  greenBusts:     0,
  redBusts:       0,
  hudScore:       0,
  penalL3Points:  0,
  penalL3Count:   0,
  reachEMA:       0,
  spreadEMA:      0,       // smoothed wrist-spread / shoulder-width ratio
  armed:          false,
  handLhit:       false,
  handRhit:       false,
  headHit:        false,
  redArmed:       true,
  footLifted:     false,   // true once a foot is clearly lifted; gates red-drop detection
  comBase:        null,
  perLeg:         [{ g:0, r:0, sway:0 }, { g:0, r:0, sway:0 }],
  baseShoulderW:  0,
  timerRemaining: 75,
  timerStart:     0,        // performance.now() at play start (updated on resume after leg switch)
  timerOffset:    0,        // seconds already elapsed on leg 1 before switch
  lastPostureBreak: 0,
  postureBreakStart: 0,
  postureIsBroken: false,
  postureRearmed: true,
  pops:          [],        // { nx, ny, color, label, t, tTotal }
  redFlashUntil: 0,
  lastPoseLostSpeak: 0,
  liftedSide:    'right',   // 'left' | 'right'
  activeElapsedSec: 0,
};

// ── Public API ────────────────────────────────────────────────
export function startActivity(calData) {
  debugLog('ACTIVITY', 'Starting BB6 Peacock Stance');

  // Inherit calibration
  S.baseShoulderW = calData.baseShoulderW;
  S.liftedSide    = calData.liftedSide;

  // Reset
  S.active     = true;
  S.phase      = 'playing';
  S.currentLeg = 0;
  S.rep        = 0;
  S.greenBusts = 0;
  S.redBusts   = 0;
  S.hudScore   = 0;
  S.penalL3Points = 0;
  S.penalL3Count  = 0;
  S.reachEMA      = 0;
  S.spreadEMA     = 0;
  S.armed         = false;
  S.handLhit      = false;
  S.handRhit      = false;
  S.headHit       = false;
  S.redArmed      = true;
  S.footLifted    = false;
  S.comBase       = null;
  S.perLeg        = [{ g:0, r:0, sway:0 }, { g:0, r:0, sway:0 }];
  S.timerRemaining = GAME.DURATION_S;
  S.timerStart    = performance.now();
  S.timerOffset   = 0;
  S.postureBreakStart = 0;
  S.postureIsBroken   = false;
  S.postureRearmed    = true;
  S.pops = [];
  S.redFlashUntil = 0;
  S.activeElapsedSec  = 0;

  document.getElementById('activity-hud')?.classList.remove('hidden');
  document.getElementById('switch-overlay')?.classList.add('hidden');

  speak('Game started. Lift your ' + (S.liftedSide === 'right' ? 'right' : 'left') +
        ' leg and raise both arms to hit the green balls.', 'high');

  startDetectionLoop(_onFrame);
}

export function stopActivity() {
  S.active = false;
  stopDetectionLoop();
}

export function forceComplete() {
  if (!S.active) return;
  _complete();
}

export function getRawData() {
  return {
    testId:          'BB6',
    greenBusts:      S.greenBusts,
    redBusts:        S.redBusts,
    penalLevel3Count: S.penalL3Count,
    leg1Green:       S.perLeg[0].g,
    leg1Red:         S.perLeg[0].r,
    leg1MaxSway:     +S.perLeg[0].sway.toFixed(2),
    leg2Green:       S.perLeg[1].g,
    leg2Red:         S.perLeg[1].r,
    leg2MaxSway:     +S.perLeg[1].sway.toFixed(2),
    maxSwayDeg:      +Math.max(S.perLeg[0].sway, S.perLeg[1].sway).toFixed(2),
    elapsed:         S.activeElapsedSec,
  };
}
window.getRawData = getRawData;

// ── Per-frame ─────────────────────────────────────────────────
function _onFrame(lm, ctx, W, H) {
  if (!S.active || S.phase === 'complete') return;

  const now = performance.now();

  // Timer update (only tick during play)
  if (S.phase === 'playing') {
    const elapsed = (now - S.timerStart) / 1000 + S.timerOffset;
    S.timerRemaining    = Math.max(0, GAME.DURATION_S - elapsed);
    S.activeElapsedSec  = elapsed;

    if (S.timerRemaining <= 0) {
      _complete();
      return;
    }
  }

  // No landmarks
  if (!lm) {
    const poseLostEl = document.getElementById('pose-lost');
    if (poseLostEl) poseLostEl.classList.remove('hidden');
    if (now - S.lastPoseLostSpeak > 4000) {
      speak('Get back in frame!');
      S.lastPoseLostSpeak = now;
    }
    _renderPops(ctx, W, H, now);
    _updateHUD();
    return;
  }
  hidePoseLost();

  if (S.phase !== 'playing') return;

  // ── Anthropometry ─────────────────────────────────────────
  const { targets, sc } = _computeTargets(lm, W, H);

  // ── Reach EMA ─────────────────────────────────────────────
  const torso    = _dist(sc.shoulderMid, sc.hipMid);
  const lWr      = lm[LM.L_WR], rWr = lm[LM.R_WR];
  const wristMeanY = ((lWr?.y ?? 0.5) + (rWr?.y ?? 0.5)) / 2;
  const rawReach   = (sc.shoulderMid.y + torso * 0.4 - wristMeanY) / (torso * 0.9 + 0.001);
  const reach      = Math.max(0, Math.min(1, rawReach));
  S.reachEMA       = REACH_ALPHA * reach + (1 - REACH_ALPHA) * S.reachEMA;

  // ── Arm-spread EMA (drives the green-bust gate for the wings-spread stance) ──
  const SPREAD_ALPHA = 0.35;
  const wristSpread  = Math.abs((lWr?.x ?? 0.5) - (rWr?.x ?? 0.5));
  const spreadRatio  = wristSpread / (sc.shoulderW + 0.001);
  S.spreadEMA        = SPREAD_ALPHA * spreadRatio + (1 - SPREAD_ALPHA) * S.spreadEMA;

  // ── Sway ──────────────────────────────────────────────────
  const com = {
    x: sc.hipMid.x * 0.6 + sc.shoulderMid.x * 0.4,
    y: sc.hipMid.y * 0.6 + sc.shoulderMid.y * 0.4,
  };
  if (!S.comBase) S.comBase = { ...com };
  const swayDeg = Math.atan2(_dist(com, S.comBase), 1) * 180 / Math.PI;
  if (swayDeg > S.perLeg[S.currentLeg].sway) {
    S.perLeg[S.currentLeg].sway = swayDeg;
  }

  // ── Posture break (L3) ────────────────────────────────────
  _checkPostureBreak(lm, now);

  // ── Arming (arms brought back in = ready for next rep) ─────
  const SPREAD_REST = 1.4;   // wristSpread/shoulderW below this = arms in (rest)
  if (S.spreadEMA < SPREAD_REST) {
    if (!S.armed) {
      S.armed    = true;
      S.handLhit = false;
      S.handRhit = false;
      S.headHit  = false;
    }
  }

  // ── Green busts ───────────────────────────────────────────
  const SPREAD_ARM = 2.2;   // arms spread this wide = engaged; > SPREAD_REST gives hysteresis
  if (S.armed && S.spreadEMA > SPREAD_ARM) {
    const r   = targets.radius;
    const lWrN = lm[LM.L_WR], rWrN = lm[LM.R_WR];
    const nose = lm[LM.NOSE];

    if (!S.handLhit && lWrN && _distN(lWrN, targets.handL) < r) {
      S.handLhit = true;
      S.greenBusts++;
      S.perLeg[S.currentLeg].g++;
      S.hudScore += 5;
      playGreenPop();
      S.pops.push({ nx: targets.handL.x, ny: targets.handL.y, color: '#22c55e', label: '+5', t: now, tTotal: 600 });
    }
    if (!S.handRhit && rWrN && _distN(rWrN, targets.handR) < r) {
      S.handRhit = true;
      S.greenBusts++;
      S.perLeg[S.currentLeg].g++;
      S.hudScore += 5;
      playGreenPop();
      S.pops.push({ nx: targets.handR.x, ny: targets.handR.y, color: '#22c55e', label: '+5', t: now, tTotal: 600 });
    }
    if (S.handLhit && S.handRhit && !S.headHit && nose && _distN(nose, targets.head) < r * 1.4) {
      S.headHit = true;
      S.greenBusts++;
      S.perLeg[S.currentLeg].g++;
      S.hudScore += 5;
      playHeadHold();
      S.pops.push({ nx: targets.head.x, ny: targets.head.y, color: '#a855f7', label: '+5', t: now, tTotal: 700 });
    }
    if (S.handLhit && S.handRhit) {
      S.armed = false;
      _advanceRep();
    }
  }

  // ── Red bust ──────────────────────────────────────────────
  _checkRedBust(lm, targets, now);

  // ── Render ────────────────────────────────────────────────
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

// ── Targets ───────────────────────────────────────────────────
function _computeTargets(lm, W, H) {
  const lSh = lm[LM.L_SH], rSh = lm[LM.R_SH];
  const lHip = lm[LM.L_HIP], rHip = lm[LM.R_HIP];
  const lAnk = lm[LM.L_ANK], rAnk = lm[LM.R_ANK];

  const shoulderW    = _dist(lSh, rSh);
  const shoulderMid  = _mid(lSh, rSh);
  const hipMid       = _mid(lHip, rHip);
  const torso        = _dist(shoulderMid, hipMid);

  // Lock baseW via slow EMA
  if (S.baseShoulderW < 0.01) S.baseShoulderW = shoulderW;
  else S.baseShoulderW = 0.1 * shoulderW + 0.9 * S.baseShoulderW;

  const baseW  = S.baseShoulderW;
  const reach  = baseW * GAME.ARM_REACH_K;
  const rise   = baseW * GAME.HEAD_RISE_K;
  const radius = shoulderW * GAME.BALL_RADIUS_K; // live — grows with proximity

  const shY    = shoulderMid.y;
  const handL  = { x: lSh.x + reach, y: shY };   // image-right = user's left
  const handR  = { x: rSh.x - reach, y: shY };   // image-left  = user's right
  const head   = { x: shoulderMid.x, y: shY - rise };

  // Lifted leg has smaller Y (higher on screen)
  const standingAnkle = (lAnk.y >= rAnk.y) ? lAnk : rAnk;
  const liftedHipX    = (lAnk.y < rAnk.y) ? lHip.x : rHip.x;
  const redFloor      = { x: liftedHipX, y: standingAnkle.y };

  return {
    targets: { handL, handR, head, redFloor, radius },
    sc: { shoulderW, shoulderMid, hipMid, torso, Ls: lSh, Rs: rSh },
  };
}

// ── Red bust ──────────────────────────────────────────────────
// A red penalty (Penal Level 2) is recorded only when a genuinely LIFTED
// foot returns to the floor. Standing on both feet never triggers it.
const LIFT_CLEAR_DIFF = 0.12;   // normalized ankle-Y gap that counts as "clearly lifted"

function _checkRedBust(lm, targets, now) {
  const lAnk = lm[LM.L_ANK], rAnk = lm[LM.R_ANK];
  if (!lAnk || !rAnk) return;
  const ankleDiff = Math.abs(lAnk.y - rAnk.y);

  if (ankleDiff > LIFT_CLEAR_DIFF) {
    // Foot is clearly lifted — safe. Arm the drop detector.
    S.footLifted = true;
    S.redArmed   = true;
    return;
  }

  // Ankles are ~level (foot is down). Only a foot that WAS lifted counts as a drop.
  if (S.footLifted && S.redArmed) {
    S.footLifted = false;
    S.redArmed   = false;   // deem once per lift→drop cycle
    S.redBusts++;
    S.perLeg[S.currentLeg].r++;
    S.redFlashUntil = now + 600;
    playRedPenalty();
    S.pops.push({ nx: targets.redFloor.x, ny: targets.redFloor.y, color: '#ef4444', label: '−L2', t: now, tTotal: 700 });
    speak('Foot dropped — Penal Level 2');
  }
}

// ── Posture break (L3) ────────────────────────────────────────
function _checkPostureBreak(lm, now) {
  const lSh  = lm[LM.L_SH],  rSh  = lm[LM.R_SH];
  const lHip = lm[LM.L_HIP], rHip = lm[LM.R_HIP];
  const lKn  = lm[LM.L_KN],  rKn  = lm[LM.R_KN];
  const lAnk = lm[LM.L_ANK], rAnk = lm[LM.R_ANK];

  if (!lSh || !rSh || !lHip || !rHip || !lKn || !rKn || !lAnk || !rAnk) return;

  const lAnkY = lAnk.y, rAnkY = rAnk.y;
  // Standing side: larger Y (lower on screen)
  const standKnee = lAnkY >= rAnkY ? lKn : rKn;
  const standAnk  = lAnkY >= rAnkY ? lAnk : rAnk;
  const standHip  = lAnkY >= rAnkY ? lHip : rHip;
  const shMid     = _mid(lSh, rSh);
  const hipMid    = _mid(lHip, rHip);

  const kneeAngle  = _angle3(standHip, standKnee, standAnk);
  const trunkAngle = _angle3(shMid, hipMid, standKnee);

  const broken = kneeAngle < 155 || trunkAngle < 155;

  if (broken) {
    if (!S.postureIsBroken) {
      S.postureIsBroken   = true;
      S.postureBreakStart = now;
    } else if (now - S.postureBreakStart > POSTURE_BREAK_MS && S.postureRearmed) {
      // Deem-once per break event
      S.postureRearmed = false;
      S.penalL3Points += 15;
      S.penalL3Count++;
      playPenaltyBreak();
      speak('Standing posture broken — Penal Level 3, minus 15 points', 'high');
      debugLog('ACTIVITY', 'L3 posture break #' + S.penalL3Count);
    }
  } else {
    S.postureIsBroken = false;
    S.postureBreakStart = 0;
    if (!S.postureRearmed) S.postureRearmed = true; // re-arm after they stand straight
  }
}

// ── Rep / leg flow ────────────────────────────────────────────
function _advanceRep() {
  S.rep++;
  debugLog('ACTIVITY', `Leg ${S.currentLeg + 1} Rep ${S.rep} complete. G=${S.perLeg[S.currentLeg].g} R=${S.perLeg[S.currentLeg].r}`);
  playRepComplete();

  if (S.rep >= GAME.REPS_PER_LEG) {
    if (S.currentLeg === 0) {
      _startLegSwitch();
    } else {
      _complete();
    }
  }
}

function _startLegSwitch() {
  S.phase = 'leg_switch';
  stopDetectionLoop();

  // Pause timer: record elapsed so far
  S.timerOffset = GAME.DURATION_S - S.timerRemaining;

  const overlay = document.getElementById('switch-overlay');
  if (overlay) overlay.classList.remove('hidden');
  document.getElementById('activity-hud')?.classList.add('hidden');

  playLegSwitch();
  speak('Great work on leg one! Now switch — lift the other leg and spread your arms.', 'high');

  // Brief pause so user reads the switch message before calibration overlay appears
  setTimeout(() => {
  startCalibration((calData) => {
    // Leg switch calibration done
    S.baseShoulderW = calData.baseShoulderW;
    S.liftedSide    = calData.liftedSide;
    S.currentLeg    = 1;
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
    S.phase         = 'playing';
    S.timerStart    = performance.now();

    document.getElementById('switch-overlay')?.classList.add('hidden');
    document.getElementById('activity-hud')?.classList.remove('hidden');

    speak('Leg two — go!', 'high');
    startDetectionLoop(_onFrame);
  }, true /* isLegSwitch */);
  }, 1800);  // end setTimeout — 1.8 s for user to read switch message
}

function _complete() {
  S.active = false;
  S.phase  = 'complete';
  stopDetectionLoop();

  S.activeElapsedSec = S.timerOffset + (GAME.DURATION_S - S.timerRemaining);

  playCompleteChime();
  onActivityComplete({ ...getRawData(), penalL3Points: S.penalL3Points });
}

// ── Pop animations ────────────────────────────────────────────
function _renderPops(ctx, W, H, now) {
  S.pops = S.pops.filter(p => now - p.t < p.tTotal);
  for (const p of S.pops) {
    const progress = (now - p.t) / p.tTotal;
    drawBallPop(ctx, p.nx, p.ny, progress, p.color, W, H);
    drawScoreLabel(ctx, p.nx, p.ny, progress, p.label, p.color, W, H);
  }
}

// ── HUD ───────────────────────────────────────────────────────
function _updateHUD() {
  updateHUD({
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

// ── Math helpers ──────────────────────────────────────────────
function _dist(a, b) {
  if (!a || !b) return 0;
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
}
function _distN(a, b) { return _dist(a, b); }
function _mid(a, b) {
  if (!a || !b) return { x: 0.5, y: 0.5 };
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
function _angle3(a, vertex, c) {
  if (!a || !vertex || !c) return 180;
  const v1 = { x: a.x - vertex.x, y: a.y - vertex.y };
  const v2 = { x: c.x - vertex.x, y: c.y - vertex.y };
  const dot  = v1.x * v2.x + v1.y * v2.y;
  const mag1 = Math.sqrt(v1.x ** 2 + v1.y ** 2);
  const mag2 = Math.sqrt(v2.x ** 2 + v2.y ** 2);
  if (mag1 * mag2 < 1e-6) return 180;
  return Math.acos(Math.max(-1, Math.min(1, dot / (mag1 * mag2)))) * 180 / Math.PI;
}
