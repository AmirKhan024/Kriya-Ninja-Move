// activity.ts — KS9 Reach & Rise game engine
//
// Phase state machine:
//   forward_play → changeover → extend_calib → extend_play → complete
//
// Standing, both-hands-together, vertical-reach movement (not single-leg
// balance): both phases performed on two planted feet. The primary signal is
// wrist mean Y (vertical) — EMA-smoothed per flamingo-shoulder-sunrise's
// wrist-Y pattern. Both wrists must reach the threshold together (both-
// effectors-together gate, cloned from ankle-rocker's both-feet idea).
//
// Tracks completion (threshold + 2s hold), never a measured spinal angle.
// Timer accumulates only during *_play phases — changeover/extend_calib pause it.
// Each penal violation level (1/2/3) fires at most once for the whole activity.
//
// Coordinate convention: CSS scaleX(-1) on canvas; draw/compute with raw
// lm.x * w / lm.y * h. Y increases downward — reaching down = wrist Y
// increases; reaching up = wrist Y decreases. Never mirror inside the engine.
//
// Cloned from standing-hip-opener/activity.ts (phase-machine + changeover +
// paused-timer + penalty-Set + rawData shape) and ankle-rocker's
// _advanceHold(inReach, released, now, kind) shared hold-state helper, with
// the play-phase math replaced by flamingo-shoulder-sunrise's EMA wrist-Y
// smoothing/threshold pattern applied to vertical reach-down / reach-up.

import type {
  NormalizedLandmark, CalibrationData, RawGameData, HUDState, FrameCallback, PenalViolation, PhaseState,
} from './types';
import {
  drawSkeleton, drawStandingGhost, drawCalibrationInstruction, drawHoldRing, drawRepPips, drawPenaltyFlash,
} from './ui';
import {
  sfxRepComplete, sfxChangeover, sfxPenalty, playCalibrationBeep, speak, cancelAllSpeech, playCompleteChime,
} from './audio';

// ============================================================
// Constants (build prompt §5.2 — use verbatim)
// ============================================================
const GAME = {
  MAX_REPS_PER_PHASE: 10,
  HOLD_MS: 2000,
  REACH_DOWN_MARGIN: 0.03,
  REACH_UP_MARGIN: 0.02,
  EXT_MIN: 0.015,
  EXT_TILT_MIN: 0.05,
  KNEE_BEND_TOL: 0.05,
  CHANGEOVER_S: 5,
  RELEASE_FACTOR: 0.4,
  EMA_REACH: 0.35,
  POSE_LOST_MS: 3000,
} as const;

const LM = {
  NOSE: 0,
  L_SH: 11, R_SH: 12, L_WR: 15, R_WR: 16,
  L_HIP: 23, R_HIP: 24, L_KNEE: 25, R_KNEE: 26,
  L_ANKLE: 27, R_ANKLE: 28,
};

type Kind = 'forward' | 'extend';

const DURATION_S              = 120;
const CHANGEOVER_PROMPT_MS    = GAME.CHANGEOVER_S * 1000;
const EXTEND_CALIB_HOLD_MS    = 1000;
const EXTEND_CALIB_TIMEOUT_MS = 20000;
const EXTEND_CALIB_MOTION_STILL = 0.01;
const EMA_CALIB                = 0.1;
const BOUNCE_SUSTAIN_MS        = 500;
const SUPPORT_SUSTAIN_MS       = 800;
const SUPPORT_X_FACTOR         = 1.8;
const NOT_STANDING_SUSTAIN_MS  = 500;
const QUICK_FLICK_FRACTION     = 0.3; // held-fraction-of-HOLD_MS below which a release counts as a "bounce"
const QUICK_FLICK_COUNT_TRIGGER = 3;
const PENALTY_FLASH_MS         = 400;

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
  let phaseState: PhaseState = 'forward_play';

  // Baseline (locked at calibration, re-locked at changeover/extend_calib)
  const base = {
    floorY:         0.90,
    noseStandY:     0.20,
    shoulderStandY: 0.30,
    hipStandY:      0.55,
    kneeStandY:     0.75,
    shoulderW:      0.10,
  };

  // Timer — accumulates only during *_play phases
  let activeElapsedMs = 0;
  let lastFrameTime    = 0;

  // Rep counts
  let forwardReachCount   = 0;
  let extensionReachCount = 0;

  // Wrist-Y EMA (reset at each phase transition)
  let wristMeanYEMA: number | null = null;

  // Reach-hold state machine (shared by forward_play / extend_play)
  let reachHolding   = false;
  let reachHeld      = false;
  let reachHoldStart = 0;
  let holdFraction   = 0;
  let holdCountdown  = 0;

  // Penal violations
  const penalViolations: PenalViolation[] = [];
  const triggeredLevels = new Set<number>();
  let lastPenaltyReason: string | null = null;
  let penaltyFlashUntil = 0;
  let kneeBendSustainStart    = 0;
  let supportSustainStart     = 0;
  let notStandingSustainStart = 0;
  let quickFlickCount         = 0;

  // Changeover
  let changeoverStartTime   = 0;
  let changeoverAudioPlayed = false;

  // Extend re-calibration
  let extendCalibStartTime  = 0;
  let extendCalibHoldStart  = 0;
  let extendCalibHolding    = false;
  let extendCalibEwma = {
    floorY: 0, noseStandY: 0, shoulderStandY: 0, hipStandY: 0, kneeStandY: 0, shoulderW: 0,
  };
  let extendCalibPrevMotionMid: { x: number; y: number } | null = null;
  let extendSafetySpoken = false;

  // Pose lost
  let isPoseLost   = false;
  let lastPoseTime = 0;

  function _resetReachState(): void {
    wristMeanYEMA = null;
    reachHolding  = false;
    reachHeld     = false;
    holdFraction  = 0;
    holdCountdown = 0;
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
  // Penalty checks (run during forward_play / extend_play)
  // ============================================================
  function _checkPenalties(lm: NormalizedLandmark[], now: number, kind: Kind): void {
    const lSh = lm[LM.L_SH], rSh = lm[LM.R_SH];
    const lHip = lm[LM.L_HIP], rHip = lm[LM.R_HIP];
    const lKnee = lm[LM.L_KNEE], rKnee = lm[LM.R_KNEE];
    const lWrist = lm[LM.L_WR], rWrist = lm[LM.R_WR];
    if (!lSh || !rSh || !lHip || !rHip || !lKnee || !rKnee) return;

    const hipMid = { x: (lHip.x + rHip.x) / 2, y: (lHip.y + rHip.y) / 2 };

    // Level 2 — knee-bend (squat cheat) — forward phase only
    if (kind === 'forward' && !triggeredLevels.has(2)) {
      const kneeMeanY = (lKnee.y + rKnee.y) / 2;
      const kneeBend  = base.kneeStandY - kneeMeanY;
      if (kneeBend > GAME.KNEE_BEND_TOL) {
        if (kneeBendSustainStart === 0) kneeBendSustainStart = now;
        if (now - kneeBendSustainStart >= BOUNCE_SUSTAIN_MS) {
          _triggerPenalty(2, 'Knees bent to reach lower (reach through your spine, keep knees mostly straight)', now);
        }
      } else {
        kneeBendSustainStart = 0;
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

    // Level 3 — not standing upright (sitting/kneeling)
    if (!triggeredLevels.has(3)) {
      const kneeMid = { x: (lKnee.x + rKnee.x) / 2, y: (lKnee.y + rKnee.y) / 2 };
      const upright = hipMid.y < kneeMid.y - 0.10;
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
  // Play phase (shared for forward_play and extend_play)
  // ============================================================
  function _handlePlay(
    landmarks: NormalizedLandmark[] | null,
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    now: number,
    kind: Kind,
  ): void {
    if (landmarks && !isPoseLost) {
      const lWrist = landmarks[LM.L_WR], rWrist = landmarks[LM.R_WR];
      const lSh = landmarks[LM.L_SH], rSh = landmarks[LM.R_SH];

      if (lWrist && rWrist && lSh && rSh) {
        const wristMeanYRaw = (lWrist.y + rWrist.y) / 2;
        wristMeanYEMA = ema(wristMeanYRaw, wristMeanYEMA, GAME.EMA_REACH);
        const wristMeanY = wristMeanYEMA ?? wristMeanYRaw;

        const shoulderMid = { y: (lSh.y + rSh.y) / 2 };

        let inReach: boolean;
        let released: boolean;

        if (kind === 'forward') {
          const lKnee = landmarks[LM.L_KNEE], rKnee = landmarks[LM.R_KNEE];
          const kneeMeanY = lKnee && rKnee ? (lKnee.y + rKnee.y) / 2 : base.kneeStandY;
          const reachDown     = wristMeanY > (base.kneeStandY - GAME.REACH_DOWN_MARGIN);
          const kneesStraight = (base.kneeStandY - kneeMeanY) < GAME.KNEE_BEND_TOL;
          inReach  = reachDown && kneesStraight;
          released = wristMeanY < base.hipStandY;
        } else {
          const reachUp   = wristMeanY < (base.noseStandY - GAME.REACH_UP_MARGIN);
          const gentleExt = (base.shoulderStandY - shoulderMid.y) > GAME.EXT_MIN;
          inReach  = reachUp && gentleExt;
          released = wristMeanY > base.shoulderStandY;
        }

        _advanceHold(inReach, released, now, kind);
        _checkPenalties(landmarks, now, kind);
      }
    }

    ctx.clearRect(0, 0, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);
    drawHoldRing(ctx, w, h, holdFraction, holdCountdown > 0 ? String(holdCountdown) : '');
    const count = kind === 'forward' ? forwardReachCount : extensionReachCount;
    drawRepPips(ctx, w, h, count, GAME.MAX_REPS_PER_PHASE, kind === 'forward' ? '#00E5CC' : '#FFB547');
    drawPenaltyFlash(ctx, w, h, now < penaltyFlashUntil);

    _updateHUD(0);
  }

  function _advanceHold(inReach: boolean, released: boolean, now: number, kind: Kind): void {
    if (inReach) {
      if (!reachHolding) {
        reachHolding   = true;
        reachHoldStart = now;
        reachHeld      = false;
      }
      const held = now - reachHoldStart;
      holdFraction  = Math.min(1, held / GAME.HOLD_MS);
      holdCountdown = reachHeld ? 0 : Math.max(0, Math.ceil((GAME.HOLD_MS - held) / 1000) + 1);
      if (held >= GAME.HOLD_MS && !reachHeld) {
        reachHeld = true;
      }
    } else if (!reachHeld) {
      if (reachHolding) {
        const held = now - reachHoldStart;
        if (held > 0 && held < GAME.HOLD_MS * QUICK_FLICK_FRACTION) {
          quickFlickCount++;
          if (quickFlickCount >= QUICK_FLICK_COUNT_TRIGGER) {
            _triggerPenalty(1, 'Bounced instead of a controlled 2-second hold', now);
          }
        }
      }
      reachHolding  = false;
      holdFraction  = 0;
      holdCountdown = 0;
    }

    if (reachHeld && released) {
      if (kind === 'forward') {
        forwardReachCount = Math.min(GAME.MAX_REPS_PER_PHASE, forwardReachCount + 1);
        sfxRepComplete();
        speak(`${forwardReachCount} done!`);
      } else {
        extensionReachCount = Math.min(GAME.MAX_REPS_PER_PHASE, extensionReachCount + 1);
        sfxRepComplete();
        speak(`${extensionReachCount} done!`);
      }
      reachHolding  = false;
      reachHeld     = false;
      holdFraction  = 0;
      holdCountdown = 0;

      if (kind === 'forward' && forwardReachCount >= GAME.MAX_REPS_PER_PHASE) {
        _transitionToChangeover(now);
      } else if (kind === 'extend' && extensionReachCount >= GAME.MAX_REPS_PER_PHASE) {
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
    _resetReachState();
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
      speak('Great — now we will reach up.', 'high');
    }

    drawCalibrationInstruction(ctx, w, h, 'Great — now we will reach up.');
    _updateHUD(secsLeft);

    if (elapsed >= CHANGEOVER_PROMPT_MS) {
      _transitionToExtendCalib(now);
    }
  }

  // ============================================================
  // Extend re-calibration (both feet planted, stand-still, re-lock EMA)
  // ============================================================
  function _transitionToExtendCalib(now: number): void {
    phaseState              = 'extend_calib';
    extendCalibStartTime    = now;
    extendCalibHoldStart    = 0;
    extendCalibHolding      = false;
    extendCalibEwma         = {
      floorY: 0, noseStandY: 0, shoulderStandY: 0, hipStandY: 0, kneeStandY: 0, shoulderW: 0,
    };
    extendCalibPrevMotionMid = null;
    speak('Stand tall and still.', 'high');
  }

  function _handleExtendCalib(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, now: number): void {
    ctx.clearRect(0, 0, w, h);
    drawStandingGhost(ctx, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);

    const elapsed = now - extendCalibStartTime;
    if (elapsed > EXTEND_CALIB_TIMEOUT_MS) {
      _startExtendPlay(now);
      return;
    }

    if (!landmarks) {
      drawCalibrationInstruction(ctx, w, h, 'Hold still, stand tall.');
      extendCalibHolding = false;
      _updateHUD(0);
      return;
    }

    const nose = landmarks[LM.NOSE];
    const ls = landmarks[LM.L_SH], rs = landmarks[LM.R_SH];
    const lw = landmarks[LM.L_WR], rw = landmarks[LM.R_WR];
    const lh = landmarks[LM.L_HIP], rh = landmarks[LM.R_HIP];
    const lk = landmarks[LM.L_KNEE], rk = landmarks[LM.R_KNEE];
    const la = landmarks[LM.L_ANKLE], ra = landmarks[LM.R_ANKLE];

    if (!nose || !ls || !rs || !lw || !rw || !lh || !rh || !lk || !rk || !la || !ra) {
      drawCalibrationInstruction(ctx, w, h, 'Hold still, stand tall.');
      extendCalibHolding = false;
      _updateHUD(0);
      return;
    }

    const hipMid      = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 };
    const kneeMid     = { x: (lk.x + rk.x) / 2, y: (lk.y + rk.y) / 2 };
    const wristMid    = { x: (lw.x + rw.x) / 2, y: (lw.y + rw.y) / 2 };
    const shoulderMid = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };

    // Do NOT enter extend_play while still bent over — require arms lowered first.
    const armsDown = wristMid.y < base.hipStandY;
    const upright  = hipMid.y < kneeMid.y - 0.10;

    let motionOk = true;
    const motionMid = { x: (wristMid.x + hipMid.x) / 2, y: (wristMid.y + hipMid.y) / 2 };
    if (extendCalibPrevMotionMid) {
      const motion = Math.hypot(motionMid.x - extendCalibPrevMotionMid.x, motionMid.y - extendCalibPrevMotionMid.y);
      motionOk = motion < EXTEND_CALIB_MOTION_STILL;
    }
    extendCalibPrevMotionMid = motionMid;

    const allPassed = armsDown && upright && motionOk;

    let msg: string;
    if (!armsDown)      msg = 'Stand up straight, arms by your sides.';
    else if (!upright)  msg = 'Stand up tall.';
    else if (!motionOk) msg = 'Hold still for a moment.';
    else                msg = 'Hold still…';

    drawCalibrationInstruction(ctx, w, h, msg);

    if (allPassed) {
      const shoulderW = Math.hypot(rs.x - ls.x, rs.y - ls.y);
      const floorY    = Math.max(la.y, ra.y);
      const kneeY     = (lk.y + rk.y) / 2;

      extendCalibEwma.floorY         = extendCalibEwma.floorY         === 0 ? floorY            : EMA_CALIB * floorY            + (1 - EMA_CALIB) * extendCalibEwma.floorY;
      extendCalibEwma.noseStandY     = extendCalibEwma.noseStandY     === 0 ? nose.y            : EMA_CALIB * nose.y            + (1 - EMA_CALIB) * extendCalibEwma.noseStandY;
      extendCalibEwma.shoulderStandY = extendCalibEwma.shoulderStandY === 0 ? shoulderMid.y       : EMA_CALIB * shoulderMid.y      + (1 - EMA_CALIB) * extendCalibEwma.shoulderStandY;
      extendCalibEwma.hipStandY      = extendCalibEwma.hipStandY      === 0 ? hipMid.y            : EMA_CALIB * hipMid.y           + (1 - EMA_CALIB) * extendCalibEwma.hipStandY;
      extendCalibEwma.kneeStandY     = extendCalibEwma.kneeStandY     === 0 ? kneeY               : EMA_CALIB * kneeY              + (1 - EMA_CALIB) * extendCalibEwma.kneeStandY;
      extendCalibEwma.shoulderW      = extendCalibEwma.shoulderW      === 0 ? shoulderW           : EMA_CALIB * shoulderW          + (1 - EMA_CALIB) * extendCalibEwma.shoulderW;

      if (!extendCalibHolding) {
        extendCalibHolding   = true;
        extendCalibHoldStart = now;
      }
      if (now - extendCalibHoldStart >= EXTEND_CALIB_HOLD_MS) {
        base.floorY         = extendCalibEwma.floorY;
        base.noseStandY     = extendCalibEwma.noseStandY;
        base.shoulderStandY = extendCalibEwma.shoulderStandY;
        base.hipStandY      = extendCalibEwma.hipStandY;
        base.kneeStandY     = extendCalibEwma.kneeStandY;
        base.shoulderW      = Math.max(0.05, extendCalibEwma.shoulderW);
        playCalibrationBeep();
        speak('Ready.', 'high');
        _startExtendPlay(now);
        return;
      }
    } else {
      extendCalibHolding = false;
    }

    _updateHUD(0);
  }

  function _startExtendPlay(now: number): void {
    void now;
    phaseState = 'extend_play';
    _resetReachState();
    speak('Reach up tall and gently back.', 'high');
    if (!extendSafetySpoken) {
      extendSafetySpoken = true;
      speak('Gently — don’t force it.', 'normal');
    }
  }

  // ============================================================
  // HUD
  // ============================================================
  function _updateHUD(changeoverSecsLeft: number): void {
    const remaining = Math.max(0, DURATION_S - activeElapsedMs / 1000);
    callbacks.onHUDUpdate({
      phaseState,
      forwardReachCount,
      extensionReachCount,
      remaining,
      holdFraction,
      holdCountdown,
      changeoverSecsLeft,
      penalCount: penalViolations.length,
      lastPenaltyReason,
    });
  }

  // ============================================================
  // sagittalBalance (report-only signal, not part of scoring — §6.2)
  // ============================================================
  function _computeSagittalBalance(): number {
    if (forwardReachCount + extensionReachCount <= 0) return 0;
    return Math.abs(forwardReachCount - extensionReachCount) / Math.max(forwardReachCount, extensionReachCount, 1);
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
      testId:              'REACH_AND_RISE',
      forwardReachCount:   guardNaN(forwardReachCount, 0),
      extensionReachCount: guardNaN(extensionReachCount, 0),
      sagittalBalance:     guardNaN(_computeSagittalBalance(), 0),
      penalViolations,
      elapsed:             Math.round(activeElapsedMs / 1000),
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
    if (phaseState === 'forward_play' || phaseState === 'extend_play') {
      activeElapsedMs += dt;
    }

    if ((phaseState === 'forward_play' || phaseState === 'extend_play') && activeElapsedMs / 1000 >= DURATION_S) {
      phaseState = 'complete';
    }

    switch (phaseState) {
      case 'forward_play':  _handlePlay(landmarks, ctx, w, h, now, 'forward'); break;
      case 'changeover':    _handleChangeover(landmarks, ctx, w, h, now); break;
      case 'extend_calib':  _handleExtendCalib(landmarks, ctx, w, h, now); break;
      case 'extend_play':   _handlePlay(landmarks, ctx, w, h, now, 'extend'); break;
      case 'complete':      _endGame(); break;
    }
  }

  // ============================================================
  // Public API
  // ============================================================
  return {
    start(calData: CalibrationData): void {
      base.floorY         = calData.floorY;
      base.noseStandY     = calData.noseStandY;
      base.shoulderStandY = calData.shoulderStandY;
      base.hipStandY      = calData.hipStandY;
      base.kneeStandY     = calData.kneeStandY;
      base.shoulderW      = calData.shoulderW;

      running          = true;
      phaseState       = 'forward_play';
      activeElapsedMs  = 0;
      lastFrameTime    = performance.now();

      forwardReachCount   = 0;
      extensionReachCount = 0;

      penalViolations.length = 0;
      triggeredLevels.clear();
      lastPenaltyReason  = null;
      penaltyFlashUntil  = 0;
      kneeBendSustainStart    = 0;
      supportSustainStart     = 0;
      notStandingSustainStart = 0;
      quickFlickCount         = 0;

      changeoverStartTime   = 0;
      changeoverAudioPlayed = false;

      extendCalibStartTime = 0;
      extendCalibHoldStart = 0;
      extendCalibHolding   = false;
      extendSafetySpoken   = false;

      isPoseLost   = false;
      lastPoseTime = performance.now();

      _resetReachState();

      speak('Go! Reach forward and down, both hands together, and hold for two seconds.', 'high');
      callbacks.startDetectionLoop(onGameFrame);
    },

    stop(): void {
      running = false;
      callbacks.stopDetectionLoop();
    },
  };
}
