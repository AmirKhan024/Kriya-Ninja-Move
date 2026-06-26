// activity.ts — FA7 High Front Kick game engine
// Factory pattern — no DOM coupling, all UI updates via callbacks.
//
// Phase machine: leg1_play → switch_prompt → leg2_calib → leg2_play → complete
//
// Clinical channels:
//   greenBusts (X-axis, ceiling 24): orb busts count; higher kick = more orbs = higher X
//   redBusts   (Y-axis):             lean penalties; fewer = better Y
//
// Policy: CSS scaleX(-1) on canvas; draw landmark raw coords (lm.x * w, lm.y * h). No JS flip.

import type { NormalizedLandmark, CalibrationData, RawGameData, HUDState, FrameCallback, PopEffect, PerLegData } from './types';
import type { CheckItem } from './types';
import {
  drawSkeleton, drawOrb, drawRedZone, drawRedZoneLabel,
  drawBallPop, drawScoreLabel, drawCalibrationInstruction,
  drawStandingGhost, drawKickGauge,
  type OrbTarget,
} from './ui';
import {
  playGreen, playRed, playRepComplete,
  playLegSwitch, playCompleteChime, playCalibrationBeep,
  playRisingTone, playCountdownTick, speak, cancelAllSpeech,
} from './audio';

// ============================================================
// Constants (from spec Part A1 — use verbatim)
// ============================================================
const LM = {
  NOSE:0, L_SH:11, R_SH:12, L_EL:13, R_EL:14, L_WR:15, R_WR:16,
  L_HIP:23, R_HIP:24, L_KN:25, R_KN:26, L_ANK:27, R_ANK:28, L_FOOT:31, R_FOOT:32
};

const TIERS = [
  { key:'waist',    pts:3, label:'Waist' },
  { key:'chest',    pts:4, label:'Chest' },
  { key:'shoulder', pts:5, label:'Shoulder' },
  { key:'head',     pts:6, label:'Head' },
];

const GAME = {
  REPS_PER_LEG:    3,
  LEGS:            2,
  DURATION_S:      75,
  BALL_RADIUS_K:   0.55,
  LADDER_OFFSET_K: 0.0,
  FOOT_DOWN_NORM:  0.12,
  LEAN_THRESHOLD:  0.55,
};

const EMA_ALPHA    = 0.4;    // kick EMA smoothing
const POSE_LOST_MS = 3000;

// Leg-2 re-calibration thresholds
const LEG2_MIN_VIS      = 0.30;
const LEG2_MAX_FEET_GAP = 0.08;
const LEG2_MIN_TORSO    = 0.10;
const LEG2_CONFIRM_MS   = 300;
const LEG2_TIMEOUT_MS   = 25000;

const SWITCH_PROMPT_MS = 4000;

// ============================================================
// Helper math (local to this module)
// ============================================================
function dist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot((a.x - b.x), (a.y - b.y));
}
function ema(val: number, prev: number | null, alpha: number): number {
  return prev === null ? val : alpha * val + (1 - alpha) * prev;
}
function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
function midpt(a: { x: number; y: number }, b: { x: number; y: number }): { x: number; y: number } {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

// ============================================================
// Callback interfaces
// ============================================================
export type GamePhase = 'idle' | 'leg1_play' | 'switch_prompt' | 'leg2_calib' | 'leg2_play' | 'complete';

export interface ActivityCallbacks {
  startDetectionLoop: (cb: FrameCallback) => void;
  stopDetectionLoop:  () => void;
  onHUDUpdate:        (state: HUDState) => void;
  onPoseLost:         (lost: boolean) => void;
  onComplete:         (rawData: RawGameData) => void;
  onPhaseChange:      (phase: GamePhase) => void;
  onSwitchCountdown:  (n: number) => void;
  onLeg2CalibUpdate:  (msg: string, items: CheckItem[], progress: number, timerText: string) => void;
}

export interface ActivityEngine {
  start: (calData: CalibrationData) => void;
  stop:  () => void;
}

// ============================================================
// Internal state shape
// ============================================================
interface State {
  running:   boolean;
  phase:     GamePhase;

  // Clinical tracking
  greenBusts: number;
  redBusts:   number;
  hudScore:   number;
  perLeg:     [PerLegData, PerLegData];
  legIndex:   number;

  // Per-rep orb state
  repBusted:     [boolean, boolean, boolean, boolean];
  repPeak:       number;
  repInProgress: boolean;
  repsOnLeg:     [number, number];

  // Kick detection
  kickEMA: number;

  // Lean penalty
  redArmed: boolean;

  // Body scale (from calibration)
  baseShoulderW: number;

  // Timer (active time only — excludes switch + calib pauses)
  legStartTime:      number;
  activeAccMs:       number;
  activeElapsedSec:  number;

  // Switch prompt
  switchStartTime:     number;
  switchAudioPlayed:   boolean;
  switchCountdownTick: number;

  // Leg-2 re-calibration
  leg2CalibStart:   number;
  leg2HoldStart:    number;
  leg2IsHolding:    boolean;
  leg2RisingPlayed: boolean;
  leg2SmoothYL:     number | null;
  leg2SmoothYR:     number | null;
  leg2EwmaW:        number;

  // Pose lost
  isPoseLost:   boolean;
  lastPoseTime: number;

  // Pop effects
  popEffects: PopEffect[];

  // Last computed targets (for gauge display)
  lastTargets: OrbTarget[] | null;
}

// ============================================================
// Factory
// ============================================================
export function createActivityEngine(callbacks: ActivityCallbacks): ActivityEngine {

  const S: State = {
    running: false,
    phase: 'idle',
    greenBusts: 0,
    redBusts: 0,
    hudScore: 0,
    perLeg: [{ g:0, r:0, peak:-1 }, { g:0, r:0, peak:-1 }],
    legIndex: 0,
    repBusted: [false, false, false, false],
    repPeak: -1,
    repInProgress: false,
    repsOnLeg: [0, 0],
    kickEMA: 0,
    redArmed: true,
    baseShoulderW: 0,
    legStartTime: 0,
    activeAccMs: 0,
    activeElapsedSec: 0,
    switchStartTime: 0,
    switchAudioPlayed: false,
    switchCountdownTick: -1,
    leg2CalibStart: 0,
    leg2HoldStart: 0,
    leg2IsHolding: false,
    leg2RisingPlayed: false,
    leg2SmoothYL: null,
    leg2SmoothYR: null,
    leg2EwmaW: 0,
    isPoseLost: false,
    lastPoseTime: 0,
    popEffects: [],
    lastTargets: null,
  };

  // ============================================================
  // Body scale helpers
  // ============================================================
  function _bodyScale(lm: NormalizedLandmark[]) {
    const ls = lm[LM.L_SH], rs = lm[LM.R_SH];
    const lh = lm[LM.L_HIP], rh = lm[LM.R_HIP];
    const shoulderW   = dist(ls, rs);
    const shoulderMid = midpt(ls, rs);
    const hipMid      = midpt(lh, rh);
    const torso       = dist(shoulderMid, hipMid);
    return { shoulderW, shoulderMid, hipMid, torso, ls, rs };
  }

  function _computeTargets(lm: NormalizedLandmark[]) {
    const sc     = _bodyScale(lm);
    const baseW  = S.baseShoulderW || sc.shoulderW;
    const radius = sc.shoulderW * GAME.BALL_RADIUS_K;
    const cx     = sc.shoulderMid.x + baseW * GAME.LADDER_OFFSET_K;

    const hipY   = sc.hipMid.y;
    const shY    = sc.shoulderMid.y;
    const noseY  = lm[LM.NOSE].y;
    const chestY = (shY + hipY) / 2;

    const orbs: OrbTarget[] = [
      { x:cx, y:hipY,   tier:0 },
      { x:cx, y:chestY, tier:1 },
      { x:cx, y:shY,    tier:2 },
      { x:cx, y:noseY,  tier:3 },
    ];

    // Red lean zone: standing-leg side at head height
    const la = lm[LM.L_ANK], ra = lm[LM.R_ANK];
    const standingLeft = la.y >= ra.y;
    const sideSign     = standingLeft ? +1 : -1;
    const redZone      = { x: sc.hipMid.x + sideSign * baseW * 1.5, y: noseY };

    return { orbs, redZone, radius, sc, standingLeft };
  }

  // ============================================================
  // HUD update
  // ============================================================
  function _updateHUD(): void {
    const leg = S.legIndex;
    callbacks.onHUDUpdate({
      hudScore:   S.hudScore,
      legLabel:   'Leg ' + (leg + 1),
      repsDone:   S.repsOnLeg[leg],
      repsTotal:  GAME.REPS_PER_LEG,
      greenBusts: S.greenBusts,
      redBusts:   S.redBusts,
    });
  }

  // ============================================================
  // Pop effects
  // ============================================================
  function _renderPops(ctx: CanvasRenderingContext2D, now: number): void {
    const POP_DURATION = 600;
    const alive: PopEffect[] = [];
    for (const pop of S.popEffects) {
      const age      = now - pop.startTime;
      if (age >= POP_DURATION) continue;
      const progress = age / POP_DURATION;
      drawBallPop(ctx, pop.x, pop.y, progress, pop.color);
      drawScoreLabel(ctx, pop.x, pop.y, progress, pop.label, pop.color);
      alive.push(pop);
    }
    S.popEffects = alive;
  }

  // ============================================================
  // Register green/red
  // ============================================================
  function _registerGreen(tier: number, px: number, py: number, now: number): void {
    const leg = S.legIndex;
    S.greenBusts++;
    S.perLeg[leg].g++;
    S.hudScore += TIERS[tier].pts;
    S.popEffects.push({ x: px, y: py, startTime: now, color: '#22C55E', label: '+' + TIERS[tier].pts });
    playGreen(tier);
  }

  function _registerRed(px: number, py: number, now: number): void {
    const leg = S.legIndex;
    S.redBusts++;
    S.perLeg[leg].r++;
    S.hudScore = Math.max(0, S.hudScore - 5);
    S.popEffects.push({ x: px, y: py, startTime: now, color: '#FF4D6A', label: 'LEAN!' });
    playRed();
    speak('Trunk upright — keep your torso straight!');
  }

  // ============================================================
  // Advance rep
  // ============================================================
  function _advanceRep(now: number): void {
    const leg = S.legIndex;
    S.repsOnLeg[leg]++;
    playRepComplete();
    _updateHUD();

    if (S.repsOnLeg[leg] >= GAME.REPS_PER_LEG) {
      if (leg === 0) {
        // Accumulate active time from leg 1
        S.activeAccMs += now - S.legStartTime;
        _transitionToSwitchPrompt(now);
      } else {
        S.activeAccMs += now - S.legStartTime;
        S.phase = 'complete';
        callbacks.onPhaseChange('complete');
      }
    }
  }

  // ============================================================
  // Switch prompt phase
  // ============================================================
  function _transitionToSwitchPrompt(now: number): void {
    S.phase               = 'switch_prompt';
    S.switchStartTime     = now;
    S.switchAudioPlayed   = false;
    S.switchCountdownTick = -1;
    callbacks.onPhaseChange('switch_prompt');
  }

  function _handleSwitchPrompt(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, now: number): void {
    ctx.clearRect(0, 0, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);

    const elapsed   = now - S.switchStartTime;
    const remaining = Math.max(0, SWITCH_PROMPT_MS - elapsed);
    const secsLeft  = Math.ceil(remaining / 1000);

    if (!S.switchAudioPlayed) {
      S.switchAudioPlayed = true;
      playLegSwitch();
      speak('Great! Switch legs — stand with both feet down, then kick with the other leg.', 'high');
    }

    if (secsLeft <= 3 && secsLeft !== S.switchCountdownTick && secsLeft > 0) {
      S.switchCountdownTick = secsLeft;
      playCountdownTick();
    }

    callbacks.onSwitchCountdown(secsLeft > 0 ? secsLeft : 0);

    if (elapsed >= SWITCH_PROMPT_MS) {
      _transitionToLeg2Calib(now);
    }
  }

  // ============================================================
  // Leg-2 re-calibration (timer paused throughout)
  // ============================================================
  function _transitionToLeg2Calib(now: number): void {
    S.phase            = 'leg2_calib';
    S.leg2CalibStart   = now;
    S.leg2HoldStart    = 0;
    S.leg2IsHolding    = false;
    S.leg2RisingPlayed = false;
    S.leg2SmoothYL     = null;
    S.leg2SmoothYR     = null;
    S.leg2EwmaW        = 0;

    // Reset per-rep state for leg 2
    S.repBusted     = [false, false, false, false];
    S.repPeak       = -1;
    S.repInProgress = false;
    S.kickEMA       = 0;
    S.redArmed      = true;
    S.legIndex      = 1;

    callbacks.onPhaseChange('leg2_calib');
    callbacks.onLeg2CalibUpdate(
      'Stand straight — both feet flat on the floor',
      [
        { label: 'Full body visible', pass: false },
        { label: 'Feet level',        pass: false },
        { label: 'Ready to kick',     pass: false },
      ],
      0,
      '',
    );

    speak("Now stand with both feet flat on the floor, then we'll kick with your other leg.", 'high');
  }

  function _handleLeg2Calib(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, now: number): void {
    ctx.clearRect(0, 0, w, h);
    drawStandingGhost(ctx, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);

    const elapsed   = now - S.leg2CalibStart;
    const timerText = (elapsed / 1000).toFixed(0) + 's / 25s';

    if (elapsed > LEG2_TIMEOUT_MS) {
      _startLeg2Play(now);
      return;
    }

    if (!landmarks) {
      drawCalibrationInstruction(ctx, w, h, 'Step back into frame');
      callbacks.onLeg2CalibUpdate(
        'Step back into frame',
        [
          { label: 'Full body visible', pass: false },
          { label: 'Feet level',        pass: false },
          { label: 'Ready to kick',     pass: false },
        ],
        0,
        timerText,
      );
      S.leg2HoldStart = 0;
      S.leg2IsHolding = false;
      return;
    }

    const la = landmarks[LM.L_ANK], ra = landmarks[LM.R_ANK];
    const ls = landmarks[LM.L_SH],  rs = landmarks[LM.R_SH];
    const lh = landmarks[LM.L_HIP], rh = landmarks[LM.R_HIP];

    const coreVis   = !!(ls && rs && lh && rh &&
      (ls.visibility ?? 0) >= LEG2_MIN_VIS && (rs.visibility ?? 0) >= LEG2_MIN_VIS);
    const feetLevel = !!(la && ra && Math.abs(la.y - ra.y) < LEG2_MAX_FEET_GAP);

    let torso = 0;
    if (ls && rs && lh && rh) {
      torso = Math.abs(((ls.y + rs.y) / 2) - ((lh.y + rh.y) / 2));
    }
    const distOk = torso >= (S.leg2IsHolding ? LEG2_MIN_TORSO * 0.85 : LEG2_MIN_TORSO);

    const allPassed = coreVis && feetLevel && distOk;

    // Update shoulder width EMA
    if (ls && rs) {
      const sw = Math.abs(rs.x - ls.x);
      S.leg2EwmaW = S.leg2EwmaW === 0 ? sw : 0.1 * sw + 0.9 * S.leg2EwmaW;
    }

    let msg: string;
    if (!coreVis)       msg = 'Upper body must be visible';
    else if (!feetLevel) msg = 'Keep both feet flat on the floor';
    else if (!distOk)    msg = 'Step back a little';
    else                  msg = 'Hold still — ready for leg 2!';

    drawCalibrationInstruction(ctx, w, h, msg);

    const checklist: CheckItem[] = [
      { label: 'Full body visible', pass: !!coreVis },
      { label: 'Feet level',        pass: !!feetLevel },
      { label: 'Ready to kick',     pass: allPassed },
    ];

    if (allPassed) {
      if (!S.leg2IsHolding) {
        S.leg2HoldStart    = now;
        S.leg2IsHolding    = true;
        S.leg2RisingPlayed = false;
      }
      if (!S.leg2RisingPlayed) {
        playRisingTone(LEG2_CONFIRM_MS);
        S.leg2RisingPlayed = true;
      }
      const held     = now - S.leg2HoldStart;
      const fraction = Math.min(1, held / LEG2_CONFIRM_MS);
      callbacks.onLeg2CalibUpdate(msg, checklist, fraction, timerText);

      if (held >= LEG2_CONFIRM_MS) {
        // Update baseShoulderW from leg-2 calib if available
        if (S.leg2EwmaW > 0.03) S.baseShoulderW = S.leg2EwmaW;
        playCalibrationBeep();
        _startLeg2Play(now);
      }
    } else {
      S.leg2HoldStart    = 0;
      S.leg2IsHolding    = false;
      S.leg2RisingPlayed = false;
      callbacks.onLeg2CalibUpdate(msg, checklist, 0, timerText);
    }
  }

  function _startLeg2Play(now: number): void {
    S.phase        = 'leg2_play';
    S.legStartTime = now;
    callbacks.onPhaseChange('leg2_play');
    _updateHUD();
    speak('Leg 2 — go! Kick your other leg up through the orbs!', 'high');
  }

  // ============================================================
  // Play phase (shared for both legs)
  // ============================================================
  function _handlePlay(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, now: number): void {
    let T: ReturnType<typeof _computeTargets> | null = null;

    if (landmarks && !S.isPoseLost) {
      const ls = landmarks[LM.L_SH], rs = landmarks[LM.R_SH];
      const lh = landmarks[LM.L_HIP], rh = landmarks[LM.R_HIP];
      const la = landmarks[LM.L_ANK], ra = landmarks[LM.R_ANK];

      if (ls && rs && lh && rh && la && ra &&
          (ls.visibility ?? 0) >= 0.2 && (rs.visibility ?? 0) >= 0.2 &&
          (la.visibility ?? 0) >= 0.2 && (ra.visibility ?? 0) >= 0.2) {

        T = _computeTargets(landmarks);
        S.lastTargets = T.orbs;   // for gauge display

        const rNorm = T.radius;

        // Kicking ankle = higher (smaller Y); standing = lower
        const kickAnkle  = la.y < ra.y ? la : ra;
        const standAnkle = la.y < ra.y ? ra : la;
        const kickFoot   = la.y < ra.y ? landmarks[LM.L_FOOT] : landmarks[LM.R_FOOT];

        const legLen  = Math.max(0.05, dist(T.sc.hipMid, { x: standAnkle.x, y: standAnkle.y }));
        const kickNorm = clamp((standAnkle.y - kickAnkle.y) / legLen, 0, 1.3);
        S.kickEMA = ema(kickNorm, S.kickEMA, EMA_ALPHA);

        // --- Orb busting (height-threshold: bust every orb the foot has risen to/above,
        //     while the foot is roughly in front of the body. Robust to side-offset kicks,
        //     fast motion, and frame skips — and measures true hip-flexion ROM.) ---
        if (S.kickEMA > GAME.FOOT_DOWN_NORM) {
          S.repInProgress = true;

          // Reach point = the higher (smaller-Y) of foot/ankle; foot can be low-visibility mid-kick.
          const footOk  = kickFoot && (kickFoot.visibility ?? 0) >= 0.2;
          const reachPt = (footOk && kickFoot.y < kickAnkle.y) ? kickFoot : kickAnkle;
          const reachY  = reachPt.y;                 // smaller = higher on screen
          const reachX  = reachPt.x;
          const X_WINDOW = rNorm * 2.8;              // generous: a roughly-centred front kick counts
          const Y_TOL    = rNorm * 0.5;              // small tolerance so the foot needn't pass orb centre

          for (const orb of T.orbs) {
            if (S.repBusted[orb.tier]) continue;
            const reachedHeight = reachY <= orb.y + Y_TOL;            // foot rose to/above this orb
            const inFront       = Math.abs(reachX - orb.x) < X_WINDOW; // foot roughly in front of body
            if (reachedHeight && inFront) {
              S.repBusted[orb.tier] = true;
              S.repPeak = Math.max(S.repPeak, orb.tier);
              _registerGreen(orb.tier, orb.x * w, orb.y * h, now);
            }
          }
        } else if (S.repInProgress) {
          // Foot returned down — rep complete
          const leg = S.legIndex;
          if (S.repPeak >= 0) {
            S.perLeg[leg].peak = Math.max(S.perLeg[leg].peak, S.repPeak);
          }
          S.repBusted     = [false, false, false, false];
          S.repPeak       = -1;
          S.repInProgress = false;
          _advanceRep(now);
        }

        // --- Red lean penalty ---
        const lean      = Math.abs(T.sc.shoulderMid.x - T.sc.hipMid.x) / Math.max(T.sc.torso, 0.05);
        const headInRed = dist(landmarks[LM.NOSE], T.redZone) < rNorm * 1.3;

        if (S.kickEMA > 0.25 && (lean > GAME.LEAN_THRESHOLD || headInRed) && S.redArmed) {
          S.redArmed = false;
          _registerRed(T.redZone.x * w, T.redZone.y * h, now);
        }
        if (lean < GAME.LEAN_THRESHOLD * 0.7 && !headInRed) {
          S.redArmed = true;
        }
      }
    }

    // --- Render ---
    ctx.clearRect(0, 0, w, h);

    if (landmarks) drawSkeleton(landmarks, ctx, w, h);

    if (T) {
      // Orb ladder — draw from bottom (waist) to top (head) so higher orbs render on top
      for (const orb of T.orbs) {
        drawOrb(ctx, orb.x * w, orb.y * h, T.radius * w, S.repBusted[orb.tier], orb.tier);
      }
      // Red lean zone
      drawRedZone(ctx, T.redZone.x * w, T.redZone.y * h, T.radius * w);
      drawRedZoneLabel(ctx, T.redZone.x * w, T.redZone.y * h, w);
      // Kick gauge
      drawKickGauge(ctx, w, h, S.kickEMA / 1.3, TIERS, T.orbs);
    }

    // Pop effects
    _renderPops(ctx, now);
    _updateHUD();
  }

  // ============================================================
  // Per-frame callback
  // ============================================================
  function _onFrame(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (!S.running) return;

    const now = performance.now();

    // Pose-lost tracking
    if (landmarks) {
      S.lastPoseTime = now;
      if (S.isPoseLost) {
        S.isPoseLost = false;
        callbacks.onPoseLost(false);
      }
    } else {
      if (!S.isPoseLost && (now - S.lastPoseTime) >= POSE_LOST_MS) {
        S.isPoseLost = true;
        callbacks.onPoseLost(true);
      }
    }

    switch (S.phase) {
      case 'leg1_play':    _handlePlay(landmarks, ctx, w, h, now); break;
      case 'switch_prompt': _handleSwitchPrompt(landmarks, ctx, w, h, now); break;
      case 'leg2_calib':   _handleLeg2Calib(landmarks, ctx, w, h, now); break;
      case 'leg2_play':    _handlePlay(landmarks, ctx, w, h, now); break;
      case 'complete':     _endGame(); break;
      default: break;
    }
  }

  // ============================================================
  // Game end
  // ============================================================
  function _endGame(): void {
    S.running = false;
    callbacks.stopDetectionLoop();
    cancelAllSpeech();
    playCompleteChime();

    // activeElapsedSec = accumulated from completed legs (S.activeAccMs already set on transitions)
    // If game ended mid-leg (forceComplete), add current leg's time
    if (S.phase === 'leg1_play' || S.phase === 'leg2_play') {
      S.activeAccMs += performance.now() - S.legStartTime;
    }
    S.activeElapsedSec = S.activeAccMs / 1000;

    const rawData: RawGameData = {
      testId:         'FA7',
      greenBusts:     S.greenBusts,
      redBusts:       S.redBusts,
      leg1Green:      S.perLeg[0].g,
      leg1Red:        S.perLeg[0].r,
      leg1PeakTier:   S.perLeg[0].peak,
      leg2Green:      S.perLeg[1].g,
      leg2Red:        S.perLeg[1].r,
      leg2PeakTier:   S.perLeg[1].peak,
      asymmetryTiers: Math.abs(S.perLeg[0].peak - S.perLeg[1].peak),
      elapsed:        S.activeElapsedSec,
    };

    speak('Well done! Your high kick results are ready.');
    callbacks.onComplete(rawData);
  }

  // ============================================================
  // Public API
  // ============================================================
  return {
    start(calData: CalibrationData): void {
      S.baseShoulderW = calData.baseShoulderW || 0.10;

      S.running    = true;
      S.phase      = 'leg1_play';
      S.legIndex   = 0;
      S.legStartTime = performance.now();
      S.activeAccMs  = 0;

      S.greenBusts = S.redBusts = S.hudScore = 0;
      S.perLeg     = [{ g:0, r:0, peak:-1 }, { g:0, r:0, peak:-1 }];
      S.repsOnLeg  = [0, 0];

      S.repBusted      = [false, false, false, false];
      S.repPeak        = -1;
      S.repInProgress  = false;
      S.kickEMA        = 0;
      S.redArmed       = true;

      S.switchAudioPlayed   = false;
      S.switchCountdownTick = -1;
      S.leg2CalibStart      = 0;
      S.leg2HoldStart       = 0;
      S.leg2IsHolding       = false;
      S.leg2RisingPlayed    = false;
      S.leg2SmoothYL        = null;
      S.leg2SmoothYR        = null;
      S.leg2EwmaW           = 0;

      S.isPoseLost   = false;
      S.lastPoseTime = performance.now();
      S.popEffects   = [];
      S.lastTargets  = null;
      S.activeElapsedSec = 0;

      callbacks.onPhaseChange('leg1_play');
      _updateHUD();
      speak('Go! Kick your leg up to burst the orbs. Keep your trunk upright!', 'high');
      callbacks.startDetectionLoop(_onFrame);
    },

    stop(): void {
      S.running = false;
      callbacks.stopDetectionLoop();
    },
  };
}
