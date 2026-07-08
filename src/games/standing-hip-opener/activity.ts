// activity.ts — KS8 Standing Hip Opener game engine
//
// Phase state machine:
//   left_play → changeover → right_calib → right_play → complete
//
// Single-leg-balance movement (not bilateral): only the raising leg's ankle
// is measured for the rep; the standing leg must stay planted and is watched
// for the hop/support penalty.
//
// Tracks completion (lateral threshold + 2s hold), never a measured abduction angle.
// Timer accumulates only during *_play phases — changeover/right_calib pause it.
// Each penal violation level (1/2/3) fires at most once for the whole activity.
//
// Coordinate convention: CSS scaleX(-1) on canvas; draw/compute with raw
// lm.x * w / lm.y * h. Y increases downward — a lift means y decreases.
//
// Cloned from ankle-rocker/activity.ts (phase-machine + changeover shape) with
// the play-phase math replaced by horse-stance-sidebend's lateral (x-axis)
// scale-normalization pattern, applied to ankle-vs-ankle geometry.

import type {
  NormalizedLandmark, CalibrationData, RawGameData, HUDState, FrameCallback, PenalViolation, PhaseState,
} from './types';
import {
  drawSkeleton, drawStandingGhost, drawCalibrationInstruction, drawHoldRing, drawRepPips, drawPenaltyFlash,
} from './ui';
import {
  sfxRepComplete, sfxChangeover, sfxPenalty, playCalibrationBeep, playCompleteChime, speak, cancelAllSpeech,
} from './audio';

// ============================================================
// Constants (build prompt §5.2 — use verbatim)
// ============================================================
const GAME = {
  MAX_REPS_PER_PHASE: 10,
  HOLD_MS: 2000,
  ABDUCT_THRESH: 0.28,
  FOOT_LIFT_MIN: 0.02,
  LEAN_TOL: 0.45,
  HOP_TOL: 0.03,
  CHANGEOVER_S: 5,
  RELEASE_FACTOR: 0.4,
  EMA_DISP: 0.35,
  POSE_LOST_MS: 3000,
} as const;

const LM = {
  L_SH: 11, R_SH: 12, L_WR: 15, R_WR: 16,
  L_HIP: 23, R_HIP: 24, L_KNEE: 25, R_KNEE: 26,
  L_ANKLE: 27, R_ANKLE: 28,
};

type Side = 'left' | 'right';

const DURATION_S             = 120;
const CHANGEOVER_PROMPT_MS   = GAME.CHANGEOVER_S * 1000;
const RIGHT_CALIB_HOLD_MS    = 1000;
const RIGHT_CALIB_TIMEOUT_MS = 20000;
const RIGHT_CALIB_MOTION_STILL = 0.01;
const EMA_CALIB               = 0.1;
const LEAN_SUSTAIN_MS         = 500;
const HOP_SUSTAIN_MS          = 500;
const SUPPORT_SUSTAIN_MS      = 800;
const SUPPORT_X_FACTOR        = 1.8;
const NOT_STANDING_SUSTAIN_MS = 500;
const QUICK_FLICK_FRACTION    = 0.3; // held-fraction-of-HOLD_MS below which a release counts as a "flick"
const QUICK_FLICK_COUNT_TRIGGER = 3;
const PENALTY_FLASH_MS        = 400;
const WRONG_LEG_TOL_FACTOR    = 0.5; // standing-ankle drift tolerance, as a fraction of ABDUCT_THRESH

// ============================================================
// Helpers
// ============================================================
const ema = (val: number, prev: number | null, alpha: number): number =>
  prev === null ? val : alpha * val + (1 - alpha) * prev;

function guardNaN(val: number, fallback: number): number {
  return (isNaN(val) || !isFinite(val)) ? fallback : val;
}

// ============================================================
// Public interfaces
// ============================================================
export interface ActivityCallbacks {
  startDetectionLoop: (cb: FrameCallback) => void;
  stopDetectionLoop:  () => void;
  onHUDUpdate:        (state: HUDState) => void;
  onPoseLost:         (lost: boolean) => void;
  onComplete:         (rawData: RawGameData) => void;
}

export interface ActivityEngine {
  start: (calData: CalibrationData) => void;
  stop:  () => void;
}

export function createActivityEngine(callbacks: ActivityCallbacks): ActivityEngine {
  let running    = false;
  let phaseState: PhaseState = 'left_play';

  // Baseline (locked at calibration, re-locked at changeover/right_calib)
  const base = {
    floorY:          0.90,
    shoulderW:       0.10,
    hipMidX:         0.50,
    shoulderMidX:    0.50,
    neutralAnkleGap: 0.08,
    legLen:          0.30,
    leftAnkleX:      0.46,
    rightAnkleX:     0.54,
  };

  // Timer — accumulates only during *_play phases
  let activeElapsedMs = 0;
  let lastFrameTime    = 0;

  // Rep counts
  let leftRaiseCount  = 0;
  let rightRaiseCount = 0;

  // Lateral displacement EMA (reset at each phase transition)
  let lateralDispEMA: number | null = null;

  // Raise-hold state machine (shared by left_play / right_play)
  let raiseHolding   = false;
  let raiseHeld      = false;
  let raiseHoldStart = 0;
  let holdFraction   = 0;
  let holdCountdown  = 0;
  let wrongLegActive = false;

  // Penal violations
  const penalViolations: PenalViolation[] = [];
  const triggeredLevels = new Set<number>();
  let lastPenaltyReason: string | null = null;
  let penaltyFlashUntil = 0;
  let leanSustainStart        = 0;
  let hopSustainStart         = 0;
  let supportSustainStart     = 0;
  let notStandingSustainStart = 0;
  let quickFlickCount         = 0;

  // Changeover
  let changeoverStartTime   = 0;
  let changeoverAudioPlayed = false;

  // Right-leg re-calibration
  let rightCalibStartTime  = 0;
  let rightCalibHoldStart  = 0;
  let rightCalibHolding    = false;
  let rightCalibEwma = {
    floorY: 0, shoulderW: 0, hipMidX: 0, shoulderMidX: 0,
    neutralAnkleGap: 0, legLen: 0, leftAnkleX: 0, rightAnkleX: 0,
  };
  let rightCalibPrevAnkleMid: { x: number; y: number } | null = null;

  // Pose lost
  let isPoseLost   = false;
  let lastPoseTime = 0;

  function _resetLiftState(): void {
    lateralDispEMA = null;
    raiseHolding   = false;
    raiseHeld      = false;
    holdFraction   = 0;
    holdCountdown  = 0;
    wrongLegActive = false;
  }

  function _triggerPenalty(level: 1 | 2 | 3, reason: string, now: number): void {
    if (triggeredLevels.has(level)) return;
    triggeredLevels.add(level);
    penalViolations.push({ level, reason });
    lastPenaltyReason = reason;
    penaltyFlashUntil = now + PENALTY_FLASH_MS;
    sfxPenalty();
    speak(reason, 'normal');
  }

  // ============================================================
  // Penalty checks (run during left_play / right_play)
  // ============================================================
  function _checkPenalties(lm: NormalizedLandmark[], standingAnkle: NormalizedLandmark, now: number, side: Side): void {
    const lSh = lm[LM.L_SH], rSh = lm[LM.R_SH];
    const lHip = lm[LM.L_HIP], rHip = lm[LM.R_HIP];
    const lKnee = lm[LM.L_KNEE], rKnee = lm[LM.R_KNEE];
    const lWrist = lm[LM.L_WR], rWrist = lm[LM.R_WR];
    if (!lSh || !rSh || !lHip || !rHip || !lKnee || !rKnee) return;

    const hipMid      = { x: (lHip.x + rHip.x) / 2, y: (lHip.y + rHip.y) / 2 };
    const shoulderMid = { x: (lSh.x + rSh.x) / 2, y: (lSh.y + rSh.y) / 2 };
    const standingKnee = side === 'left' ? rKnee : lKnee;

    // Level 2 — torso lean (cheat: leaning opposite side to hoist the leg higher)
    if (!triggeredLevels.has(2)) {
      const torsoLean = Math.abs(shoulderMid.x - hipMid.x) / base.shoulderW;
      if (torsoLean > GAME.LEAN_TOL) {
        if (leanSustainStart === 0) leanSustainStart = now;
        if (now - leanSustainStart >= LEAN_SUSTAIN_MS) {
          _triggerPenalty(2, 'Torso leaned to lift the leg (keep your body upright)', now);
        }
      } else {
        leanSustainStart = 0;
      }
    }

    // Level 2 — standing foot hopping/lifting
    if (!triggeredLevels.has(2)) {
      const standHop = (base.floorY - standingAnkle.y) > GAME.HOP_TOL;
      if (standHop) {
        if (hopSustainStart === 0) hopSustainStart = now;
        if (now - hopSustainStart >= HOP_SUSTAIN_MS) {
          _triggerPenalty(2, 'Standing foot left the floor', now);
        }
      } else {
        hopSustainStart = 0;
      }
    }

    // Level 2 — external support (wrist held far out at mid-height, sustained)
    if (!triggeredLevels.has(2) && lWrist && rWrist) {
      const midHeightTop = Math.min(lSh.y, rSh.y);
      const midHeightBot = hipMid.y + 0.05;
      const farOut = (wr: NormalizedLandmark): boolean =>
        (wr.visibility ?? 0) >= 0.3 &&
        Math.abs(wr.x - hipMid.x) > base.shoulderW * SUPPORT_X_FACTOR &&
        wr.y > midHeightTop && wr.y < midHeightBot;

      if (farOut(lWrist) || farOut(rWrist)) {
        if (supportSustainStart === 0) supportSustainStart = now;
        if (now - supportSustainStart >= SUPPORT_SUSTAIN_MS) {
          _triggerPenalty(2, 'Held onto external support', now);
        }
      } else {
        supportSustainStart = 0;
      }
    }

    // Level 3 — not standing upright (sitting/leaning on furniture)
    if (!triggeredLevels.has(3)) {
      const upright = hipMid.y < standingKnee.y - 0.10;
      if (!upright) {
        if (notStandingSustainStart === 0) notStandingSustainStart = now;
        if (now - notStandingSustainStart >= NOT_STANDING_SUSTAIN_MS) {
          _triggerPenalty(3, 'Not standing upright during the activity', now);
        }
      } else {
        notStandingSustainStart = 0;
      }
    }
  }

  // ============================================================
  // Play phase (shared for left_play and right_play)
  // ============================================================
  function _handlePlay(
    landmarks: NormalizedLandmark[] | null,
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    now: number,
    side: Side,
  ): void {
    if (landmarks && !isPoseLost) {
      const lAnkle = landmarks[LM.L_ANKLE], rAnkle = landmarks[LM.R_ANKLE];

      if (lAnkle && rAnkle) {
        const raisingAnkle    = side === 'left' ? lAnkle : rAnkle;
        const standingAnkle   = side === 'left' ? rAnkle : lAnkle;
        const standingBaseX   = side === 'left' ? base.rightAnkleX : base.leftAnkleX;

        const lateralDispRaw = Math.abs(raisingAnkle.x - standingAnkle.x) / base.legLen;
        lateralDispEMA = ema(lateralDispRaw, lateralDispEMA, GAME.EMA_DISP);

        const footOffFloor = (base.floorY - raisingAnkle.y) > GAME.FOOT_LIFT_MIN;

        // Correct-leg gate: the standing ankle must not itself be the one swinging out.
        const standingDriftRaw = Math.abs(standingAnkle.x - standingBaseX) / base.legLen;
        const correctLeg = standingDriftRaw < GAME.ABDUCT_THRESH * WRONG_LEG_TOL_FACTOR;

        const inRaise  = (lateralDispEMA ?? 0) > GAME.ABDUCT_THRESH && footOffFloor && correctLeg;
        const released = (lateralDispEMA ?? 0) < GAME.ABDUCT_THRESH * GAME.RELEASE_FACTOR;

        wrongLegActive = footOffFloor && (lateralDispEMA ?? 0) > GAME.ABDUCT_THRESH && !correctLeg;

        _advanceHold(inRaise, released, now, side);
        _checkPenalties(landmarks, standingAnkle, now, side);
      }
    }

    ctx.clearRect(0, 0, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);
    drawHoldRing(ctx, w, h, holdFraction, holdCountdown > 0 ? String(holdCountdown) : '');
    const count = side === 'left' ? leftRaiseCount : rightRaiseCount;
    drawRepPips(ctx, w, h, count, GAME.MAX_REPS_PER_PHASE, side === 'left' ? '#00E5CC' : '#FFB547');
    drawPenaltyFlash(ctx, w, h, now < penaltyFlashUntil);
    if (wrongLegActive) {
      drawCalibrationInstruction(ctx, w, h, `Use your ${side} leg.`);
    }

    _updateHUD(0);
  }

  function _advanceHold(inRaise: boolean, released: boolean, now: number, side: Side): void {
    if (inRaise) {
      if (!raiseHolding) {
        raiseHolding   = true;
        raiseHoldStart = now;
        raiseHeld      = false;
      }
      const held = now - raiseHoldStart;
      holdFraction  = Math.min(1, held / GAME.HOLD_MS);
      holdCountdown = raiseHeld ? 0 : Math.max(0, Math.ceil((GAME.HOLD_MS - held) / 1000) + 1);
      if (held >= GAME.HOLD_MS && !raiseHeld) {
        raiseHeld = true;
      }
    } else if (!raiseHeld) {
      if (raiseHolding) {
        const held = now - raiseHoldStart;
        if (held > 0 && held < GAME.HOLD_MS * QUICK_FLICK_FRACTION) {
          quickFlickCount++;
          if (quickFlickCount >= QUICK_FLICK_COUNT_TRIGGER) {
            _triggerPenalty(1, 'Leg swung with momentum instead of a controlled hold', now);
          }
        }
      }
      raiseHolding  = false;
      holdFraction  = 0;
      holdCountdown = 0;
    }

    if (raiseHeld && released) {
      if (side === 'left') {
        leftRaiseCount = Math.min(GAME.MAX_REPS_PER_PHASE, leftRaiseCount + 1);
        sfxRepComplete();
        speak(`${leftRaiseCount} done!`);
      } else {
        rightRaiseCount = Math.min(GAME.MAX_REPS_PER_PHASE, rightRaiseCount + 1);
        sfxRepComplete();
        speak(`${rightRaiseCount} done!`);
      }
      raiseHolding  = false;
      raiseHeld     = false;
      holdFraction  = 0;
      holdCountdown = 0;

      if (side === 'left' && leftRaiseCount >= GAME.MAX_REPS_PER_PHASE) {
        _transitionToChangeover(now);
      } else if (side === 'right' && rightRaiseCount >= GAME.MAX_REPS_PER_PHASE) {
        phaseState = 'complete';
      }
    }
  }

  // ============================================================
  // Changeover — timer paused, brief announcement
  // ============================================================
  function _transitionToChangeover(now: number): void {
    phaseState            = 'changeover';
    changeoverStartTime   = now;
    changeoverAudioPlayed = false;
    _resetLiftState();
  }

  function _handleChangeover(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, now: number): void {
    ctx.clearRect(0, 0, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);

    const elapsed   = now - changeoverStartTime;
    const remaining = Math.max(0, CHANGEOVER_PROMPT_MS - elapsed);
    const secsLeft  = Math.ceil(remaining / 1000);

    if (!changeoverAudioPlayed) {
      changeoverAudioPlayed = true;
      sfxChangeover();
      speak('Great — now the other side.', 'high');
    }

    drawCalibrationInstruction(ctx, w, h, 'Great — now the other side.');
    _updateHUD(secsLeft);

    if (elapsed >= CHANGEOVER_PROMPT_MS) {
      _transitionToRightCalib(now);
    }
  }

  // ============================================================
  // Right-leg re-calibration (both feet planted, stand-still, re-lock EMA)
  // ============================================================
  function _transitionToRightCalib(now: number): void {
    phaseState              = 'right_calib';
    rightCalibStartTime     = now;
    rightCalibHoldStart     = 0;
    rightCalibHolding       = false;
    rightCalibEwma          = {
      floorY: 0, shoulderW: 0, hipMidX: 0, shoulderMidX: 0,
      neutralAnkleGap: 0, legLen: 0, leftAnkleX: 0, rightAnkleX: 0,
    };
    rightCalibPrevAnkleMid  = null;
    speak('Stand flat and still.', 'high');
  }

  function _handleRightCalib(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, now: number): void {
    ctx.clearRect(0, 0, w, h);
    drawStandingGhost(ctx, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);

    const elapsed = now - rightCalibStartTime;
    if (elapsed > RIGHT_CALIB_TIMEOUT_MS) {
      _startRightPlay(now);
      return;
    }

    if (!landmarks) {
      drawCalibrationInstruction(ctx, w, h, 'Hold still, both feet flat.');
      rightCalibHolding = false;
      _updateHUD(0);
      return;
    }

    const ls = landmarks[LM.L_SH], rs = landmarks[LM.R_SH];
    const lh = landmarks[LM.L_HIP], rh = landmarks[LM.R_HIP];
    const lk = landmarks[LM.L_KNEE], rk = landmarks[LM.R_KNEE];
    const la = landmarks[LM.L_ANKLE], ra = landmarks[LM.R_ANKLE];

    if (!ls || !rs || !lh || !rh || !lk || !rk || !la || !ra) {
      drawCalibrationInstruction(ctx, w, h, 'Hold still, both feet flat.');
      rightCalibHolding = false;
      _updateHUD(0);
      return;
    }

    const hipMid   = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 };
    const kneeMid  = { x: (lk.x + rk.x) / 2, y: (lk.y + rk.y) / 2 };
    const ankleMid = { x: (la.x + ra.x) / 2, y: (la.y + ra.y) / 2 };
    const shoulderMid = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };

    const bothFeetDown = (base.floorY - la.y) < GAME.FOOT_LIFT_MIN && (base.floorY - ra.y) < GAME.FOOT_LIFT_MIN;
    const upright       = hipMid.y < kneeMid.y - 0.10;

    let motionOk = true;
    if (rightCalibPrevAnkleMid) {
      const motion = Math.hypot(ankleMid.x - rightCalibPrevAnkleMid.x, ankleMid.y - rightCalibPrevAnkleMid.y);
      motionOk = motion < RIGHT_CALIB_MOTION_STILL;
    }
    rightCalibPrevAnkleMid = ankleMid;

    const allPassed = bothFeetDown && upright && motionOk;

    let msg: string;
    if (!bothFeetDown)  msg = 'Place both feet back down.';
    else if (!upright)  msg = 'Stand up tall.';
    else if (!motionOk) msg = 'Hold still for a moment, feet flat.';
    else                msg = 'Hold still…';

    drawCalibrationInstruction(ctx, w, h, msg);

    if (allPassed) {
      const shoulderW = Math.hypot(rs.x - ls.x, rs.y - ls.y);
      const floorY    = Math.max(la.y, ra.y);
      const legLen    = Math.hypot(hipMid.x - ankleMid.x, hipMid.y - ankleMid.y);
      const gap       = Math.abs(la.x - ra.x);

      rightCalibEwma.floorY          = rightCalibEwma.floorY          === 0 ? floorY            : EMA_CALIB * floorY            + (1 - EMA_CALIB) * rightCalibEwma.floorY;
      rightCalibEwma.shoulderW       = rightCalibEwma.shoulderW       === 0 ? shoulderW          : EMA_CALIB * shoulderW          + (1 - EMA_CALIB) * rightCalibEwma.shoulderW;
      rightCalibEwma.hipMidX         = rightCalibEwma.hipMidX         === 0 ? hipMid.x           : EMA_CALIB * hipMid.x           + (1 - EMA_CALIB) * rightCalibEwma.hipMidX;
      rightCalibEwma.shoulderMidX    = rightCalibEwma.shoulderMidX    === 0 ? shoulderMid.x       : EMA_CALIB * shoulderMid.x      + (1 - EMA_CALIB) * rightCalibEwma.shoulderMidX;
      rightCalibEwma.neutralAnkleGap = rightCalibEwma.neutralAnkleGap === 0 ? gap                : EMA_CALIB * gap                + (1 - EMA_CALIB) * rightCalibEwma.neutralAnkleGap;
      rightCalibEwma.legLen          = rightCalibEwma.legLen          === 0 ? legLen             : EMA_CALIB * legLen             + (1 - EMA_CALIB) * rightCalibEwma.legLen;
      rightCalibEwma.leftAnkleX      = rightCalibEwma.leftAnkleX      === 0 ? la.x               : EMA_CALIB * la.x               + (1 - EMA_CALIB) * rightCalibEwma.leftAnkleX;
      rightCalibEwma.rightAnkleX     = rightCalibEwma.rightAnkleX     === 0 ? ra.x               : EMA_CALIB * ra.x               + (1 - EMA_CALIB) * rightCalibEwma.rightAnkleX;

      if (!rightCalibHolding) {
        rightCalibHolding   = true;
        rightCalibHoldStart = now;
      }
      if (now - rightCalibHoldStart >= RIGHT_CALIB_HOLD_MS) {
        base.floorY          = rightCalibEwma.floorY;
        base.shoulderW       = Math.max(0.05, rightCalibEwma.shoulderW);
        base.hipMidX         = rightCalibEwma.hipMidX;
        base.shoulderMidX    = rightCalibEwma.shoulderMidX;
        base.neutralAnkleGap = rightCalibEwma.neutralAnkleGap;
        base.legLen          = Math.max(0.05, rightCalibEwma.legLen);
        base.leftAnkleX      = rightCalibEwma.leftAnkleX;
        base.rightAnkleX     = rightCalibEwma.rightAnkleX;
        playCalibrationBeep();
        speak('Ready.', 'high');
        _startRightPlay(now);
        return;
      }
    } else {
      rightCalibHolding = false;
    }

    _updateHUD(0);
  }

  function _startRightPlay(now: number): void {
    void now;
    phaseState = 'right_play';
    _resetLiftState();
    speak('Lift your RIGHT leg out to the side.', 'high');
  }

  // ============================================================
  // HUD
  // ============================================================
  function _updateHUD(changeoverSecsLeft: number): void {
    const remaining = Math.max(0, DURATION_S - activeElapsedMs / 1000);
    callbacks.onHUDUpdate({
      phaseState,
      leftRaiseCount,
      rightRaiseCount,
      remaining,
      holdFraction,
      holdCountdown,
      changeoverSecsLeft,
      penalCount: penalViolations.length,
      lastPenaltyReason,
    });
  }

  // ============================================================
  // hipAsymmetry (report-only signal, not part of scoring — §6.2)
  // ============================================================
  function _computeHipAsymmetry(): number {
    if (leftRaiseCount + rightRaiseCount <= 0) return 0;
    return Math.abs(leftRaiseCount - rightRaiseCount) / Math.max(leftRaiseCount, rightRaiseCount, 1);
  }

  // ============================================================
  // Game end
  // ============================================================
  function _endGame(): void {
    if (!running) return;
    running = false;
    callbacks.stopDetectionLoop();
    cancelAllSpeech();
    playCompleteChime();

    const rawData: RawGameData = {
      testId:          'STANDING_HIP_OPENER',
      leftRaiseCount:   guardNaN(leftRaiseCount, 0),
      rightRaiseCount:  guardNaN(rightRaiseCount, 0),
      hipAsymmetry:     guardNaN(_computeHipAsymmetry(), 0),
      penalViolations,
      elapsed:          Math.round(activeElapsedMs / 1000),
    };

    speak('Well done! Your results are ready.');
    callbacks.onComplete(rawData);
  }

  // ============================================================
  // Per-frame callback
  // ============================================================
  function onGameFrame(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (!running) return;

    const now = performance.now();

    // Pose-lost tracking
    if (landmarks) {
      lastPoseTime = now;
      if (isPoseLost) {
        isPoseLost = false;
        callbacks.onPoseLost(false);
      }
    } else {
      if (!isPoseLost && (now - lastPoseTime) >= GAME.POSE_LOST_MS) {
        isPoseLost = true;
        callbacks.onPoseLost(true);
      }
    }

    // Timer accumulates only during *_play phases
    const dt = lastFrameTime > 0 ? now - lastFrameTime : 0;
    lastFrameTime = now;
    if (phaseState === 'left_play' || phaseState === 'right_play') {
      activeElapsedMs += dt;
    }

    if ((phaseState === 'left_play' || phaseState === 'right_play') && activeElapsedMs / 1000 >= DURATION_S) {
      phaseState = 'complete';
    }

    switch (phaseState) {
      case 'left_play':   _handlePlay(landmarks, ctx, w, h, now, 'left'); break;
      case 'changeover':  _handleChangeover(landmarks, ctx, w, h, now); break;
      case 'right_calib': _handleRightCalib(landmarks, ctx, w, h, now); break;
      case 'right_play':  _handlePlay(landmarks, ctx, w, h, now, 'right'); break;
      case 'complete':    _endGame(); break;
    }
  }

  // ============================================================
  // Public API
  // ============================================================
  return {
    start(calData: CalibrationData): void {
      base.floorY          = calData.floorY;
      base.shoulderW       = calData.shoulderW;
      base.hipMidX         = calData.hipMidX;
      base.shoulderMidX    = calData.shoulderMidX;
      base.neutralAnkleGap = calData.neutralAnkleGap;
      base.legLen          = calData.legLen;
      base.leftAnkleX      = calData.leftAnkleX;
      base.rightAnkleX     = calData.rightAnkleX;

      running          = true;
      phaseState       = 'left_play';
      activeElapsedMs  = 0;
      lastFrameTime    = performance.now();

      leftRaiseCount  = 0;
      rightRaiseCount = 0;

      penalViolations.length = 0;
      triggeredLevels.clear();
      lastPenaltyReason  = null;
      penaltyFlashUntil  = 0;
      leanSustainStart        = 0;
      hopSustainStart         = 0;
      supportSustainStart     = 0;
      notStandingSustainStart = 0;
      quickFlickCount         = 0;

      changeoverStartTime   = 0;
      changeoverAudioPlayed = false;

      rightCalibStartTime = 0;
      rightCalibHoldStart = 0;
      rightCalibHolding   = false;

      isPoseLost   = false;
      lastPoseTime = performance.now();

      _resetLiftState();

      speak('Go! Lift your LEFT leg out to the side and hold for two seconds.', 'high');
      callbacks.startDetectionLoop(onGameFrame);
    },

    stop(): void {
      running = false;
      callbacks.stopDetectionLoop();
    },
  };
}
