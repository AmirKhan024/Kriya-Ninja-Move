// activity.ts — KS7 Ankle Rocker game engine
//
// Phase state machine:
//   heel_play → changeover → toe_calib → toe_play → complete
//
// Tracks completion (threshold + 2s hold), never a measured angle.
// Timer accumulates only during *_play phases — changeover/toe_calib pause it.
// Each penal violation level (1/2/3) fires at most once for the whole activity.
//
// Coordinate convention: CSS scaleX(-1) on canvas; draw/compute with raw
// lm.x * w / lm.y * h. Y increases downward — a lift means y decreases.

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
  HEEL_LIFT_THRESH: 0.035,
  TOE_LIFT_THRESH: 0.028,
  HEEL_STAY_TOL: 0.02,
  KNEE_BEND_TOL: 0.05,
  CHANGEOVER_S: 5,
  RELEASE_FACTOR: 0.4,
  EMA_LIFT: 0.35,
  POSE_LOST_MS: 3000,
} as const;

const LM = {
  L_SH: 11, R_SH: 12, L_WR: 15, R_WR: 16,
  L_HIP: 23, R_HIP: 24, L_KNEE: 25, R_KNEE: 26,
  L_ANKLE: 27, R_ANKLE: 28, L_HEEL: 29, R_HEEL: 30,
  L_FOOT_INDEX: 31, R_FOOT_INDEX: 32,
};

const DURATION_S             = 120;
const BILATERAL_FACTOR       = 0.6;
const CHANGEOVER_PROMPT_MS   = GAME.CHANGEOVER_S * 1000;
const TOE_CALIB_HOLD_MS      = 1000;
const TOE_CALIB_TIMEOUT_MS   = 20000;
const TOE_CALIB_MOTION_STILL = 0.01;
const EMA_CALIB              = 0.1;
const KNEE_BEND_SUSTAIN_MS   = 500;
const SUPPORT_SUSTAIN_MS     = 800;
const WRIST_SUPPORT_X_FACTOR = 1.8;
const NOT_STANDING_SUSTAIN_MS = 500;
const FEET_DRIFT_FACTOR      = 2.4;
const PENALTY_FLASH_MS       = 400;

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
  let phaseState: PhaseState = 'heel_play';

  // Baseline (locked at calibration, re-locked at changeover)
  const base = {
    heelRestY_mean: 0.85,
    toeRestY_mean:  0.80,
    kneeStandY:     0.65,
    shoulderW:      0.10,
    hipStandY:      0.55,
  };

  // Timer — accumulates only during *_play phases
  let activeElapsedMs = 0;
  let lastFrameTime    = 0;

  // Rep counts
  let heelRaiseCount = 0;
  let toeRaiseCount  = 0;

  // Per-foot peak lift (for the L/R control line in the report)
  let leftHeelLifts  = 0;
  let rightHeelLifts = 0;
  let leftToeLifts   = 0;
  let rightToeLifts  = 0;

  // Lift EMA signals (reset at each phase transition)
  let combinedLiftEMA: number | null = null;
  let leftLiftEMA:      number | null = null;
  let rightLiftEMA:     number | null = null;

  // Raise-hold state machine (shared by heel_play / toe_play)
  let raiseHolding  = false;
  let raiseHeld     = false;
  let raiseHoldStart = 0;
  let holdFraction  = 0;
  let holdCountdown = 0;

  // Penal violations
  const penalViolations: PenalViolation[] = [];
  const triggeredLevels = new Set<number>();
  let lastPenaltyReason: string | null = null;
  let penaltyFlashUntil = 0;
  let kneeBendSustainStart = 0;
  let supportSustainStart  = 0;
  let notStandingSustainStart = 0;
  let feetDriftSustainStart   = 0;

  // Changeover
  let changeoverStartTime   = 0;
  let changeoverAudioPlayed = false;

  // Toe re-calibration
  let toeCalibStartTime  = 0;
  let toeCalibHoldStart  = 0;
  let toeCalibHolding    = false;
  let toeCalibEwmaHeelRestY = 0;
  let toeCalibEwmaToeRestY  = 0;
  let toeCalibPrevAnkleMid: { x: number; y: number } | null = null;

  // Pose lost
  let isPoseLost   = false;
  let lastPoseTime = 0;

  function _resetLiftState(): void {
    combinedLiftEMA = null;
    leftLiftEMA     = null;
    rightLiftEMA    = null;
    raiseHolding    = false;
    raiseHeld       = false;
    holdFraction    = 0;
    holdCountdown   = 0;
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
  // Penalty checks (run during heel_play / toe_play)
  // ============================================================
  function _checkPenalties(lm: NormalizedLandmark[], now: number): void {
    const lHip = lm[LM.L_HIP], rHip = lm[LM.R_HIP];
    const lKnee = lm[LM.L_KNEE], rKnee = lm[LM.R_KNEE];
    const lAnkle = lm[LM.L_ANKLE], rAnkle = lm[LM.R_ANKLE];
    const lWrist = lm[LM.L_WR], rWrist = lm[LM.R_WR];
    const lSh = lm[LM.L_SH], rSh = lm[LM.R_SH];
    if (!lHip || !rHip || !lKnee || !rKnee || !lAnkle || !rAnkle) return;

    const hipMid  = { x: (lHip.x + rHip.x) / 2, y: (lHip.y + rHip.y) / 2 };
    const kneeMid = { x: (lKnee.x + rKnee.x) / 2, y: (lKnee.y + rKnee.y) / 2 };

    // Level 2 — knee bend
    if (!triggeredLevels.has(2)) {
      const kneeBend = base.kneeStandY - kneeMid.y;
      if (kneeBend > GAME.KNEE_BEND_TOL) {
        if (kneeBendSustainStart === 0) kneeBendSustainStart = now;
        if (now - kneeBendSustainStart >= KNEE_BEND_SUSTAIN_MS) {
          _triggerPenalty(2, 'Knees bent during raises (use your ankles, keep knees straight)', now);
        }
      } else {
        kneeBendSustainStart = 0;
      }
    }

    // Level 2 — external support (wrist held far out at mid-height, sustained)
    if (!triggeredLevels.has(2) && lSh && rSh && lWrist && rWrist) {
      const midHeightTop = Math.min(lSh.y, rSh.y);
      const midHeightBot = hipMid.y + 0.05;
      const farOut = (w: NormalizedLandmark): boolean =>
        (w.visibility ?? 0) >= 0.3 &&
        Math.abs(w.x - hipMid.x) > base.shoulderW * WRIST_SUPPORT_X_FACTOR &&
        w.y > midHeightTop && w.y < midHeightBot;

      if (farOut(lWrist) || farOut(rWrist)) {
        if (supportSustainStart === 0) supportSustainStart = now;
        if (now - supportSustainStart >= SUPPORT_SUSTAIN_MS) {
          _triggerPenalty(2, 'Held onto external support', now);
        }
      } else {
        supportSustainStart = 0;
      }
    }

    // Level 3 — not standing upright
    if (!triggeredLevels.has(3)) {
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

    // Level 1 — feet drift wide of hip-width
    if (!triggeredLevels.has(1)) {
      const feetSpread = Math.abs(lAnkle.x - rAnkle.x);
      if (feetSpread > base.shoulderW * FEET_DRIFT_FACTOR) {
        if (feetDriftSustainStart === 0) feetDriftSustainStart = now;
        if (now - feetDriftSustainStart >= NOT_STANDING_SUSTAIN_MS) {
          _triggerPenalty(1, 'Feet drifted / arms crossed (minor posture)', now);
        }
      } else {
        feetDriftSustainStart = 0;
      }
    }
  }

  // ============================================================
  // Play phase (shared for heel_play and toe_play)
  // ============================================================
  function _handlePlay(
    landmarks: NormalizedLandmark[] | null,
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    now: number,
    kind: 'heel' | 'toe',
  ): void {
    if (landmarks && !isPoseLost) {
      const lHeel = landmarks[LM.L_HEEL], rHeel = landmarks[LM.R_HEEL];
      const lToe  = landmarks[LM.L_FOOT_INDEX], rToe = landmarks[LM.R_FOOT_INDEX];

      if (kind === 'heel' && lHeel && rHeel) {
        const leftLiftRaw     = base.heelRestY_mean - lHeel.y;
        const rightLiftRaw    = base.heelRestY_mean - rHeel.y;
        const combinedLiftRaw = base.heelRestY_mean - (lHeel.y + rHeel.y) / 2;

        combinedLiftEMA = ema(combinedLiftRaw, combinedLiftEMA, GAME.EMA_LIFT);
        leftLiftEMA     = ema(leftLiftRaw, leftLiftEMA, GAME.EMA_LIFT);
        rightLiftEMA    = ema(rightLiftRaw, rightLiftEMA, GAME.EMA_LIFT);

        leftHeelLifts  = Math.max(leftHeelLifts, leftLiftEMA);
        rightHeelLifts = Math.max(rightHeelLifts, rightLiftEMA);

        const threshold     = GAME.HEEL_LIFT_THRESH;
        const perFootThresh = threshold * BILATERAL_FACTOR;
        const inRaise  = combinedLiftEMA > threshold && leftLiftEMA > perFootThresh && rightLiftEMA > perFootThresh;
        const released = combinedLiftEMA < threshold * GAME.RELEASE_FACTOR;
        _advanceHold(inRaise, released, now, 'heel');
      } else if (kind === 'toe' && lToe && rToe && lHeel && rHeel) {
        const leftLiftRaw     = base.toeRestY_mean - lToe.y;
        const rightLiftRaw    = base.toeRestY_mean - rToe.y;
        const combinedLiftRaw = base.toeRestY_mean - (lToe.y + rToe.y) / 2;

        combinedLiftEMA = ema(combinedLiftRaw, combinedLiftEMA, GAME.EMA_LIFT);
        leftLiftEMA     = ema(leftLiftRaw, leftLiftEMA, GAME.EMA_LIFT);
        rightLiftEMA    = ema(rightLiftRaw, rightLiftEMA, GAME.EMA_LIFT);

        leftToeLifts  = Math.max(leftToeLifts, leftLiftEMA);
        rightToeLifts = Math.max(rightToeLifts, rightLiftEMA);

        const heelsDown = (lHeel.y + rHeel.y) / 2 >= base.heelRestY_mean - GAME.HEEL_STAY_TOL;
        const threshold     = GAME.TOE_LIFT_THRESH;
        const perFootThresh = threshold * BILATERAL_FACTOR;
        const inRaise  = combinedLiftEMA > threshold && leftLiftEMA > perFootThresh && rightLiftEMA > perFootThresh && heelsDown;
        const released = combinedLiftEMA < threshold * GAME.RELEASE_FACTOR;
        _advanceHold(inRaise, released, now, 'toe');
      }

      _checkPenalties(landmarks, now);
    }

    ctx.clearRect(0, 0, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);
    drawHoldRing(ctx, w, h, holdFraction, holdCountdown > 0 ? String(holdCountdown) : '');
    const count = kind === 'heel' ? heelRaiseCount : toeRaiseCount;
    drawRepPips(ctx, w, h, count, GAME.MAX_REPS_PER_PHASE, kind === 'heel' ? '#00E5CC' : '#FFB547');
    drawPenaltyFlash(ctx, w, h, now < penaltyFlashUntil);

    _updateHUD(0);
  }

  function _advanceHold(inRaise: boolean, released: boolean, now: number, kind: 'heel' | 'toe'): void {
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
      raiseHolding  = false;
      holdFraction  = 0;
      holdCountdown = 0;
    }

    if (raiseHeld && released) {
      if (kind === 'heel') {
        heelRaiseCount = Math.min(GAME.MAX_REPS_PER_PHASE, heelRaiseCount + 1);
        sfxRepComplete();
        speak(`${heelRaiseCount} done!`);
      } else {
        toeRaiseCount = Math.min(GAME.MAX_REPS_PER_PHASE, toeRaiseCount + 1);
        sfxRepComplete();
        speak(`${toeRaiseCount} done!`);
      }
      raiseHolding  = false;
      raiseHeld     = false;
      holdFraction  = 0;
      holdCountdown = 0;

      if (kind === 'heel' && heelRaiseCount >= GAME.MAX_REPS_PER_PHASE) {
        _transitionToChangeover(now);
      } else if (kind === 'toe' && toeRaiseCount >= GAME.MAX_REPS_PER_PHASE) {
        phaseState = 'complete';
      }
    }
  }

  // ============================================================
  // Changeover — timer paused, brief announcement
  // ============================================================
  function _transitionToChangeover(now: number): void {
    phaseState              = 'changeover';
    changeoverStartTime     = now;
    changeoverAudioPlayed   = false;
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
      speak("Great — now we'll switch to toe-raises.", 'high');
    }

    drawCalibrationInstruction(ctx, w, h, "Switching to toe-raises…");
    _updateHUD(secsLeft);

    if (elapsed >= CHANGEOVER_PROMPT_MS) {
      _transitionToToeCalib(now);
    }
  }

  // ============================================================
  // Toe re-calibration (stand-still, heels back at rest, re-lock EMA)
  // ============================================================
  function _transitionToToeCalib(now: number): void {
    phaseState             = 'toe_calib';
    toeCalibStartTime      = now;
    toeCalibHoldStart      = 0;
    toeCalibHolding        = false;
    toeCalibEwmaHeelRestY  = 0;
    toeCalibEwmaToeRestY   = 0;
    toeCalibPrevAnkleMid   = null;
    speak('Stand flat and still.', 'high');
  }

  function _handleToeCalib(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, now: number): void {
    ctx.clearRect(0, 0, w, h);
    drawStandingGhost(ctx, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);

    const elapsed = now - toeCalibStartTime;
    if (elapsed > TOE_CALIB_TIMEOUT_MS) {
      _startToePlay(now);
      return;
    }

    if (!landmarks) {
      drawCalibrationInstruction(ctx, w, h, 'Hold still, feet flat.');
      toeCalibHolding = false;
      _updateHUD(0);
      return;
    }

    const lHeel = landmarks[LM.L_HEEL], rHeel = landmarks[LM.R_HEEL];
    const lToe  = landmarks[LM.L_FOOT_INDEX], rToe = landmarks[LM.R_FOOT_INDEX];
    const lHip  = landmarks[LM.L_HIP], rHip = landmarks[LM.R_HIP];
    const lKnee = landmarks[LM.L_KNEE], rKnee = landmarks[LM.R_KNEE];
    const lAnkle = landmarks[LM.L_ANKLE], rAnkle = landmarks[LM.R_ANKLE];

    if (!lHeel || !rHeel || !lToe || !rToe || !lHip || !rHip || !lKnee || !rKnee || !lAnkle || !rAnkle) {
      drawCalibrationInstruction(ctx, w, h, 'Hold still, feet flat.');
      toeCalibHolding = false;
      _updateHUD(0);
      return;
    }

    const heelLift  = base.heelRestY_mean - (lHeel.y + rHeel.y) / 2;
    const heelsDown = heelLift < GAME.HEEL_STAY_TOL;

    const hipMid   = { x: (lHip.x + rHip.x) / 2, y: (lHip.y + rHip.y) / 2 };
    const kneeMid  = { x: (lKnee.x + rKnee.x) / 2, y: (lKnee.y + rKnee.y) / 2 };
    const ankleMid = { x: (lAnkle.x + rAnkle.x) / 2, y: (lAnkle.y + rAnkle.y) / 2 };
    const upright  = hipMid.y < kneeMid.y - 0.10;

    let motionOk = true;
    if (toeCalibPrevAnkleMid) {
      const motion = Math.hypot(ankleMid.x - toeCalibPrevAnkleMid.x, ankleMid.y - toeCalibPrevAnkleMid.y);
      motionOk = motion < TOE_CALIB_MOTION_STILL;
    }
    toeCalibPrevAnkleMid = ankleMid;

    const allPassed = heelsDown && upright && motionOk;

    let msg: string;
    if (!heelsDown)     msg = 'Lower your heels back down.';
    else if (!upright)  msg = 'Stand up tall.';
    else if (!motionOk) msg = 'Hold still for a moment, feet flat.';
    else                msg = 'Hold still…';

    drawCalibrationInstruction(ctx, w, h, msg);

    if (allPassed) {
      const heelRestSample = (lHeel.y + rHeel.y) / 2;
      const toeRestSample  = (lToe.y + rToe.y) / 2;
      toeCalibEwmaHeelRestY = toeCalibEwmaHeelRestY === 0 ? heelRestSample : EMA_CALIB * heelRestSample + (1 - EMA_CALIB) * toeCalibEwmaHeelRestY;
      toeCalibEwmaToeRestY  = toeCalibEwmaToeRestY  === 0 ? toeRestSample  : EMA_CALIB * toeRestSample  + (1 - EMA_CALIB) * toeCalibEwmaToeRestY;

      if (!toeCalibHolding) {
        toeCalibHolding   = true;
        toeCalibHoldStart = now;
      }
      if (now - toeCalibHoldStart >= TOE_CALIB_HOLD_MS) {
        base.heelRestY_mean = toeCalibEwmaHeelRestY;
        base.toeRestY_mean  = toeCalibEwmaToeRestY;
        playCalibrationBeep();
        speak('Ready.', 'high');
        _startToePlay(now);
        return;
      }
    } else {
      toeCalibHolding = false;
    }

    _updateHUD(0);
  }

  function _startToePlay(now: number): void {
    void now;
    phaseState = 'toe_play';
    _resetLiftState();
    speak('Lift your toes up.', 'high');
  }

  // ============================================================
  // HUD
  // ============================================================
  function _updateHUD(changeoverSecsLeft: number): void {
    const remaining = Math.max(0, DURATION_S - activeElapsedMs / 1000);
    callbacks.onHUDUpdate({
      phaseState,
      heelRaiseCount,
      toeRaiseCount,
      remaining,
      holdFraction,
      holdCountdown,
      changeoverSecsLeft,
      penalCount: penalViolations.length,
      lastPenaltyReason,
    });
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
      testId:          'ANKLE_ROCKER',
      heelRaiseCount:   guardNaN(heelRaiseCount, 0),
      toeRaiseCount:    guardNaN(toeRaiseCount, 0),
      leftHeelLifts:    guardNaN(Math.round(leftHeelLifts * 1000) / 1000, 0),
      rightHeelLifts:   guardNaN(Math.round(rightHeelLifts * 1000) / 1000, 0),
      leftToeLifts:     guardNaN(Math.round(leftToeLifts * 1000) / 1000, 0),
      rightToeLifts:    guardNaN(Math.round(rightToeLifts * 1000) / 1000, 0),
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
    if (phaseState === 'heel_play' || phaseState === 'toe_play') {
      activeElapsedMs += dt;
    }

    if ((phaseState === 'heel_play' || phaseState === 'toe_play') && activeElapsedMs / 1000 >= DURATION_S) {
      phaseState = 'complete';
    }

    switch (phaseState) {
      case 'heel_play': _handlePlay(landmarks, ctx, w, h, now, 'heel'); break;
      case 'changeover': _handleChangeover(landmarks, ctx, w, h, now); break;
      case 'toe_calib': _handleToeCalib(landmarks, ctx, w, h, now); break;
      case 'toe_play': _handlePlay(landmarks, ctx, w, h, now, 'toe'); break;
      case 'complete': _endGame(); break;
    }
  }

  // ============================================================
  // Public API
  // ============================================================
  return {
    start(calData: CalibrationData): void {
      base.heelRestY_mean = calData.heelRestY_mean;
      base.toeRestY_mean  = calData.toeRestY_mean;
      base.kneeStandY     = calData.kneeStandY;
      base.shoulderW      = calData.shoulderW;
      base.hipStandY      = calData.hipStandY;

      running          = true;
      phaseState       = 'heel_play';
      activeElapsedMs  = 0;
      lastFrameTime    = performance.now();

      heelRaiseCount  = 0;
      toeRaiseCount   = 0;
      leftHeelLifts   = 0;
      rightHeelLifts  = 0;
      leftToeLifts    = 0;
      rightToeLifts   = 0;

      penalViolations.length = 0;
      triggeredLevels.clear();
      lastPenaltyReason  = null;
      penaltyFlashUntil  = 0;
      kneeBendSustainStart    = 0;
      supportSustainStart     = 0;
      notStandingSustainStart = 0;
      feetDriftSustainStart   = 0;

      changeoverStartTime   = 0;
      changeoverAudioPlayed = false;

      toeCalibStartTime = 0;
      toeCalibHoldStart = 0;
      toeCalibHolding   = false;

      isPoseLost   = false;
      lastPoseTime = performance.now();

      _resetLiftState();

      speak('Go! Rise up onto your toes and hold for two seconds.', 'high');
      callbacks.startDetectionLoop(onGameFrame);
    },

    stop(): void {
      running = false;
      callbacks.stopDetectionLoop();
    },
  };
}
