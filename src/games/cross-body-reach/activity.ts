// activity.ts — FA9 Cross-Body Reach game engine
//
// Phase state machine:
//   left_play → changeover → right_calib → right_play → complete
//
// Single-arm-at-a-time movement (not bilateral): only the working arm's wrist
// is measured for the rep; the resting arm stays down and is watched for the
// external-support penalty. The primary signal is scale-normalized horizontal
// (x-axis) wrist travel across the locked chest midline toward the opposite
// shoulder.
//
// Tracks completion (cross-midline threshold + 2s hold), never a measured
// shoulder angle. Timer accumulates only during *_play phases —
// changeover/right_calib pause it. Each penal violation level (1/2/3) fires
// at most once for the whole activity.
//
// Coordinate convention: CSS scaleX(-1) on canvas; draw/compute with raw
// lm.x * w / lm.y * h. Y increases downward. Mirror only at render.
//
// Cloned from standing-hip-opener/activity.ts (phase-machine + changeover +
// _advanceHold + paused-timer + penalty-Set + correct-side gate shape), with
// the play-phase math replaced by arm-vs-midline cross-reach geometry.

import type {
  NormalizedLandmark, CalibrationData, RawGameData, HUDState, FrameCallback, PenalViolation, PhaseState,
} from './types';
import {
  drawSkeleton, drawStandingGhost, drawCalibrationInstruction, drawHoldRing, drawRepPips, drawPenaltyFlash,
  drawMidlineGuide,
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
  CROSS_THRESH: 0.45,
  HEIGHT_TOL: 0.6,
  ROT_TOL: 0.85,
  SHRUG_TOL: 0.05,
  CHANGEOVER_S: 5,
  RELEASE_FACTOR: 0.3,
  EMA_REACH: 0.35,
  POSE_LOST_MS: 3000,
} as const;

const LM = {
  L_SH: 11, R_SH: 12, L_EL: 13, R_EL: 14, L_WR: 15, R_WR: 16,
  L_HIP: 23, R_HIP: 24,
};

type Side = 'left' | 'right';

const DURATION_S               = 120;
const CHANGEOVER_PROMPT_MS     = GAME.CHANGEOVER_S * 1000;
const RIGHT_CALIB_HOLD_MS      = 1000;
const RIGHT_CALIB_TIMEOUT_MS   = 20000;
const RIGHT_CALIB_MOTION_STILL = 0.01;
const FORESHORTEN_MIN          = 0.85;
const EMA_CALIB                = 0.1;
const SHRUG_SUSTAIN_MS         = 500;
const ROT_SUSTAIN_MS           = 500;
const SUPPORT_SUSTAIN_MS       = 800;
const SUPPORT_X_FACTOR         = 1.8;
const NOT_SQUARE_TOL           = 0.5;
const NOT_SQUARE_SUSTAIN_MS    = 3000;
const QUICK_FLICK_FRACTION     = 0.3;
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
  let phaseState: PhaseState = 'left_play';

  // Baseline (locked at calibration, re-locked at changeover/right_calib)
  const base = {
    shoulderW:      0.10,
    shoulderMidX:   0.50,
    shoulderMidY:   0.35,
    hipW:           0.08,
    foreshortenRef: 1.0,
  };

  // Timer — accumulates only during *_play phases
  let activeElapsedMs = 0;
  let lastFrameTime    = 0;

  // Rep counts
  let leftReachCount  = 0;
  let rightReachCount = 0;

  // Cross-progress EMA (reset at each phase transition)
  let crossProgressEMA: number | null = null;

  // Reach-hold state machine (shared by left_play / right_play)
  let reachHolding   = false;
  let reachHeld      = false;
  let reachHoldStart = 0;
  let holdFraction   = 0;
  let holdCountdown  = 0;
  let wrongArmActive = false;

  // Penal violations
  const penalViolations: PenalViolation[] = [];
  const triggeredLevels = new Set<number>();
  let lastPenaltyReason: string | null = null;
  let penaltyFlashUntil = 0;
  let shrugSustainStart     = 0;
  let rotSustainStart       = 0;
  let supportSustainStart   = 0;
  let notSquareSustainStart = 0;
  let quickFlickCount       = 0;

  // Changeover
  let changeoverStartTime   = 0;
  let changeoverAudioPlayed = false;

  // Right-arm re-calibration
  let rightCalibStartTime  = 0;
  let rightCalibHoldStart  = 0;
  let rightCalibHolding    = false;
  let rightCalibEwma = {
    shoulderW: 0, shoulderMidX: 0, shoulderMidY: 0, hipW: 0,
  };
  let rightCalibPrevWristMid: { x: number; y: number } | null = null;

  // Pose lost
  let isPoseLost   = false;
  let lastPoseTime = 0;

  function _resetLiftState(): void {
    crossProgressEMA = null;
    reachHolding     = false;
    reachHeld        = false;
    holdFraction     = 0;
    holdCountdown    = 0;
    wrongArmActive   = false;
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
  function _checkPenalties(lm: NormalizedLandmark[], now: number, side: Side, inReach: boolean): void {
    const lSh = lm[LM.L_SH], rSh = lm[LM.R_SH];
    const lHip = lm[LM.L_HIP], rHip = lm[LM.R_HIP];
    const lWrist = lm[LM.L_WR], rWrist = lm[LM.R_WR];
    if (!lSh || !rSh || !lHip || !rHip) return;

    const hipMid          = { x: (lHip.x + rHip.x) / 2, y: (lHip.y + rHip.y) / 2 };
    const workingShoulder = side === 'left' ? lSh : rSh;
    const restingWrist    = side === 'left' ? rWrist : lWrist;
    const foreshorten      = Math.hypot(rSh.x - lSh.x, rSh.y - lSh.y) / Math.max(Math.abs(lHip.x - rHip.x), 1e-3);

    // Level 1 — shrug/bounce (working shoulder hiking toward the ear during a reach)
    if (!triggeredLevels.has(1)) {
      const shrug = (base.shoulderMidY - workingShoulder.y) > GAME.SHRUG_TOL;
      if (inReach && shrug) {
        if (shrugSustainStart === 0) shrugSustainStart = now;
        if (now - shrugSustainStart >= SHRUG_SUSTAIN_MS) {
          _triggerPenalty(1, 'Shrugged the shoulder / bounced instead of a controlled hold', now);
        }
      } else {
        shrugSustainStart = 0;
      }
    }

    // Level 2 — torso rotation (cheat: rotating the far shoulder forward during a reach)
    if (!triggeredLevels.has(2)) {
      const torsoRotated = foreshorten < base.foreshortenRef * GAME.ROT_TOL;
      if (inReach && torsoRotated) {
        if (rotSustainStart === 0) rotSustainStart = now;
        if (now - rotSustainStart >= ROT_SUSTAIN_MS) {
          _triggerPenalty(2, 'Torso rotated during reaches (keep your shoulders square to the camera)', now);
        }
      } else {
        rotSustainStart = 0;
      }
    }

    // Level 2 — external support (resting wrist braced far out, sustained)
    if (!triggeredLevels.has(2) && restingWrist) {
      const farOut = (restingWrist.visibility ?? 0) >= 0.3 &&
        Math.abs(restingWrist.x - hipMid.x) > base.shoulderW * SUPPORT_X_FACTOR;
      if (farOut) {
        if (supportSustainStart === 0) supportSustainStart = now;
        if (now - supportSustainStart >= SUPPORT_SUSTAIN_MS) {
          _triggerPenalty(2, 'Held onto external support', now);
        }
      } else {
        supportSustainStart = 0;
      }
    }

    // Level 3 — fundamentally non-square posture throughout (sustained, independent of reach state)
    if (!triggeredLevels.has(3)) {
      const grosslyRotated = foreshorten < base.foreshortenRef * NOT_SQUARE_TOL;
      if (grosslyRotated) {
        if (notSquareSustainStart === 0) notSquareSustainStart = now;
        if (now - notSquareSustainStart >= NOT_SQUARE_SUSTAIN_MS) {
          _triggerPenalty(3, 'Not standing square to the camera during the activity', now);
        }
      } else {
        notSquareSustainStart = 0;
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
      const lSh = landmarks[LM.L_SH], rSh = landmarks[LM.R_SH];
      const lWrist = landmarks[LM.L_WR], rWrist = landmarks[LM.R_WR];

      if (lSh && rSh && lWrist && rWrist) {
        const midlineX      = base.shoulderMidX;
        const workingWrist   = side === 'left' ? lWrist : rWrist;
        const restingWrist   = side === 'left' ? rWrist : lWrist;
        const oppShoulderX   = side === 'left' ? rSh.x : lSh.x;
        const sameShoulderX  = side === 'left' ? lSh.x : rSh.x;

        const dirTowardOpp = Math.sign(oppShoulderX - midlineX) || 1;
        const crossRaw      = ((workingWrist.x - midlineX) * dirTowardOpp) / base.shoulderW;
        crossProgressEMA    = ema(crossRaw, crossProgressEMA, GAME.EMA_REACH);

        const atHeight = Math.abs(workingWrist.y - base.shoulderMidY) < base.shoulderW * GAME.HEIGHT_TOL;

        const inReach  = (crossProgressEMA ?? 0) > GAME.CROSS_THRESH && atHeight;
        const released = (crossProgressEMA ?? 0) < GAME.CROSS_THRESH * GAME.RELEASE_FACTOR;

        // Wrong-arm gate: resting wrist sweeping toward the working side instead of the working wrist.
        const dirTowardSame  = Math.sign(sameShoulderX - midlineX) || 1;
        const wrongCrossRaw  = ((restingWrist.x - midlineX) * dirTowardSame) / base.shoulderW;
        const wrongAtHeight  = Math.abs(restingWrist.y - base.shoulderMidY) < base.shoulderW * GAME.HEIGHT_TOL;
        wrongArmActive = wrongCrossRaw > GAME.CROSS_THRESH && wrongAtHeight && !inReach;

        _advanceHold(inReach, released, now, side);
        _checkPenalties(landmarks, now, side, inReach);
      }
    }

    ctx.clearRect(0, 0, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);
    drawMidlineGuide(ctx, w, h, base.shoulderMidX);
    drawHoldRing(ctx, w, h, holdFraction, holdCountdown > 0 ? String(holdCountdown) : '');
    const count = side === 'left' ? leftReachCount : rightReachCount;
    drawRepPips(ctx, w, h, count, GAME.MAX_REPS_PER_PHASE, side === 'left' ? '#00E5CC' : '#FFB547');
    drawPenaltyFlash(ctx, w, h, now < penaltyFlashUntil);
    if (wrongArmActive) {
      drawCalibrationInstruction(ctx, w, h, `Use your ${side} arm.`);
    }

    _updateHUD(0);
  }

  function _advanceHold(inReach: boolean, released: boolean, now: number, side: Side): void {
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
            _triggerPenalty(1, 'Shrugged the shoulder / bounced instead of a controlled hold', now);
          }
        }
      }
      reachHolding  = false;
      holdFraction  = 0;
      holdCountdown = 0;
    }

    if (reachHeld && released) {
      if (side === 'left') {
        leftReachCount = Math.min(GAME.MAX_REPS_PER_PHASE, leftReachCount + 1);
        sfxRepComplete();
        speak(`${leftReachCount} done!`);
      } else {
        rightReachCount = Math.min(GAME.MAX_REPS_PER_PHASE, rightReachCount + 1);
        sfxRepComplete();
        speak(`${rightReachCount} done!`);
      }
      reachHolding  = false;
      reachHeld     = false;
      holdFraction  = 0;
      holdCountdown = 0;

      if (side === 'left' && leftReachCount >= GAME.MAX_REPS_PER_PHASE) {
        _transitionToChangeover(now);
      } else if (side === 'right' && rightReachCount >= GAME.MAX_REPS_PER_PHASE) {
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
      speak('Great — now the other arm.', 'high');
    }

    drawCalibrationInstruction(ctx, w, h, 'Great — now the other arm.');
    _updateHUD(secsLeft);

    if (elapsed >= CHANGEOVER_PROMPT_MS) {
      _transitionToRightCalib(now);
    }
  }

  // ============================================================
  // Right-arm re-calibration (both wrists down, square-stand, re-lock EMA)
  // ============================================================
  function _transitionToRightCalib(now: number): void {
    phaseState             = 'right_calib';
    rightCalibStartTime    = now;
    rightCalibHoldStart    = 0;
    rightCalibHolding      = false;
    rightCalibEwma         = { shoulderW: 0, shoulderMidX: 0, shoulderMidY: 0, hipW: 0 };
    rightCalibPrevWristMid = null;
    speak('Stand square and still, arms down.', 'high');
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
      drawCalibrationInstruction(ctx, w, h, 'Stand square and still, arms down.');
      rightCalibHolding = false;
      _updateHUD(0);
      return;
    }

    const ls = landmarks[LM.L_SH], rs = landmarks[LM.R_SH];
    const lw = landmarks[LM.L_WR], rw = landmarks[LM.R_WR];
    const lh = landmarks[LM.L_HIP], rh = landmarks[LM.R_HIP];

    if (!ls || !rs || !lw || !rw || !lh || !rh) {
      drawCalibrationInstruction(ctx, w, h, 'Stand square and still, arms down.');
      rightCalibHolding = false;
      _updateHUD(0);
      return;
    }

    const hipMid      = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 };
    const shoulderMid = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
    const shoulderW   = Math.hypot(rs.x - ls.x, rs.y - ls.y);
    const hipW        = Math.abs(lh.x - rh.x);
    const wristMid    = { x: (lw.x + rw.x) / 2, y: (lw.y + rw.y) / 2 };

    const armsDown    = lw.y > hipMid.y && rw.y > hipMid.y;
    const facingFront = shoulderW / Math.max(hipW, 1e-3) > FORESHORTEN_MIN;

    let motionOk = true;
    if (rightCalibPrevWristMid) {
      const motion = Math.hypot(wristMid.x - rightCalibPrevWristMid.x, wristMid.y - rightCalibPrevWristMid.y);
      motionOk = motion < RIGHT_CALIB_MOTION_STILL;
    }
    rightCalibPrevWristMid = wristMid;

    const allPassed = armsDown && facingFront && motionOk;

    let msg: string;
    if (!armsDown)         msg = 'Lower both arms to your sides.';
    else if (!facingFront) msg = 'Turn to face me, shoulders square.';
    else if (!motionOk)    msg = 'Hold still for a moment, arms down.';
    else                   msg = 'Hold still…';

    drawCalibrationInstruction(ctx, w, h, msg);

    if (allPassed) {
      rightCalibEwma.shoulderW    = rightCalibEwma.shoulderW    === 0 ? shoulderW     : EMA_CALIB * shoulderW     + (1 - EMA_CALIB) * rightCalibEwma.shoulderW;
      rightCalibEwma.shoulderMidX = rightCalibEwma.shoulderMidX === 0 ? shoulderMid.x : EMA_CALIB * shoulderMid.x + (1 - EMA_CALIB) * rightCalibEwma.shoulderMidX;
      rightCalibEwma.shoulderMidY = rightCalibEwma.shoulderMidY === 0 ? shoulderMid.y : EMA_CALIB * shoulderMid.y + (1 - EMA_CALIB) * rightCalibEwma.shoulderMidY;
      rightCalibEwma.hipW         = rightCalibEwma.hipW         === 0 ? hipW          : EMA_CALIB * hipW          + (1 - EMA_CALIB) * rightCalibEwma.hipW;

      if (!rightCalibHolding) {
        rightCalibHolding   = true;
        rightCalibHoldStart = now;
      }
      if (now - rightCalibHoldStart >= RIGHT_CALIB_HOLD_MS) {
        base.shoulderW      = Math.max(0.05, rightCalibEwma.shoulderW);
        base.shoulderMidX   = rightCalibEwma.shoulderMidX;
        base.shoulderMidY   = rightCalibEwma.shoulderMidY;
        base.hipW           = rightCalibEwma.hipW;
        base.foreshortenRef = base.shoulderW / Math.max(base.hipW, 1e-3);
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
    speak('Sweep your RIGHT arm across your chest.', 'high');
  }

  // ============================================================
  // HUD
  // ============================================================
  function _updateHUD(changeoverSecsLeft: number): void {
    const remaining = Math.max(0, DURATION_S - activeElapsedMs / 1000);
    callbacks.onHUDUpdate({
      phaseState,
      leftReachCount,
      rightReachCount,
      remaining,
      holdFraction,
      holdCountdown,
      changeoverSecsLeft,
      penalCount: penalViolations.length,
      lastPenaltyReason,
    });
  }

  // ============================================================
  // shoulderAsymmetry (report-only signal, not part of scoring — §6.2)
  // ============================================================
  function _computeShoulderAsymmetry(): number {
    if (leftReachCount + rightReachCount <= 0) return 0;
    return Math.abs(leftReachCount - rightReachCount) / Math.max(leftReachCount, rightReachCount, 1);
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
      testId:            'CROSS_BODY_REACH',
      leftReachCount:     guardNaN(leftReachCount, 0),
      rightReachCount:    guardNaN(rightReachCount, 0),
      shoulderAsymmetry:  guardNaN(_computeShoulderAsymmetry(), 0),
      penalViolations,
      elapsed:            Math.round(activeElapsedMs / 1000),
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
      base.shoulderW      = calData.shoulderW;
      base.shoulderMidX   = calData.shoulderMidX;
      base.shoulderMidY   = calData.shoulderMidY;
      base.hipW           = calData.hipW;
      base.foreshortenRef = calData.foreshortenRef;

      running          = true;
      phaseState       = 'left_play';
      activeElapsedMs  = 0;
      lastFrameTime    = performance.now();

      leftReachCount  = 0;
      rightReachCount = 0;

      penalViolations.length = 0;
      triggeredLevels.clear();
      lastPenaltyReason  = null;
      penaltyFlashUntil  = 0;
      shrugSustainStart     = 0;
      rotSustainStart       = 0;
      supportSustainStart   = 0;
      notSquareSustainStart = 0;
      quickFlickCount       = 0;

      changeoverStartTime   = 0;
      changeoverAudioPlayed = false;

      rightCalibStartTime = 0;
      rightCalibHoldStart = 0;
      rightCalibHolding   = false;

      isPoseLost   = false;
      lastPoseTime = performance.now();

      _resetLiftState();

      speak('Go! Sweep your LEFT arm across your chest and hold for two seconds.', 'high');
      callbacks.startDetectionLoop(onGameFrame);
    },

    stop(): void {
      running = false;
      callbacks.stopDetectionLoop();
    },
  };
}
