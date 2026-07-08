// activity.ts — KS6 Snake Coil game engine
//
// Phase machine: countdown(3s) → playing(12 alternating reps) → complete
//
// Clinical channels:
//   greenBusts (X-axis, ceiling 12): clean thoracic rotations
//   redBusts   (Y-axis):             compensation events (hip turn / stance rise)
//
// Policy: CSS scaleX(-1) on canvas; draw raw lm.x * w (no JS flip).
// z is NEVER mirrored — rotation math uses raw poseLandmarks z.
// SIGN=1 constant at source; flip to -1 if device z-convention is inverted.
// Direct port of activity.js — DOM coupling replaced with callbacks.

import type {
  NormalizedLandmark, CalibrationData, RawGameData, HUDState, FrameCallback, PopEffect, RotTarget,
} from './types';
import {
  drawSkeleton, drawRotationTarget, drawTwistDial,
  drawHipLight, drawStanceLight, drawBallPop, drawScoreLabel,
  drawCalibrationInstruction,
} from './ui';
import {
  sfxGo, sfxGreen, sfxRed, sfxTick, sfxMiss, playCompleteChime,
  speak, cancelAllSpeech,
} from './audio';

const LM = {
  NOSE: 0, L_SH: 11, R_SH: 12, L_EL: 13, R_EL: 14, L_WR: 15, R_WR: 16,
  L_HIP: 23, R_HIP: 24, L_KN: 25, R_KN: 26, L_ANK: 27, R_ANK: 28,
} as const;

const GAME = {
  REPS:                12,
  DURATION_S:          90,
  BALL_RADIUS_K:       0.55,
  ROT_TARGET_K:        1.9,
  HIT_K:               1.15,
  ROT_THRESHOLD:       0.10,
  ROT_FULL:            0.22,
  FORESHORTEN_THRESHOLD: 0.80,
  HIP_ROT_TOL:         0.07,
  STANCE_RISE_TOL:     0.05,
  REP_WINDOW_MS:       3500,
  FAULT_CLEAR_FRAMES:  8,
  PTS_GREEN:           5,
  PTS_DEPTH_MAX:       3,
  PTS_RED:             -5,
  EMA_ROT:             0.4,
  EMA_CALIB:           0.1,
} as const;

const MAX_GREEN  = 12;
const SIDE_ORDER = ['R','L','R','L','R','L','R','L','R','L','R','L'] as const;
const POSE_LOST_MS = 3000;

// Flip to -1 if z convention is inverted on device (single source change)
const SIGN = 1;

void MAX_GREEN; // matches source — no double-usage needed

const ema   = (v: number, p: number | null, a: number): number => p === null ? v : a * v + (1 - a) * p;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const dist2 = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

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

interface Base {
  shoulderW: number;
  hipW:      number;
  lowHipY:   number;
  shoulderY: number;
  zNoise:    number;
}

interface RotResult {
  rotMag:          number;
  rotating:        boolean;
  hipSquare:       boolean;
  inLowStance:     boolean;
  foreshortenRatio: number;
  hipRot:          number;
}

export function createActivityEngine(callbacks: ActivityCallbacks): ActivityEngine {
  let running  = false;
  let phase    = 'idle';
  let finished = false;

  // Clinical counts
  let greenBusts       = 0;
  let redBusts         = 0;
  let hudScore         = 0;
  let misses           = 0;
  let leftRotations    = 0;
  let rightRotations   = 0;
  let peakRotL         = 0;
  let peakRotR         = 0;
  let hipTurnFaults    = 0;
  let stanceRiseFaults = 0;

  // Rotation signal state
  let thoracicRotEMA = 0;

  // Active rep
  let repIndex             = 0;
  let resolved             = false;
  let spawnT               = 0;
  let compArmed            = true;
  let cleanFrames          = 0;
  let handsOutsideAtSpawnL = false;
  let handsOutsideAtSpawnR = false;
  let waitingReturn        = false;

  // Active target (normalized coords)
  let target: RotTarget | null = null;

  // Countdown
  let countdownStart = 0;
  let countdownLast  = 4;

  // Timer
  let tStart = 0;

  // Pose lost
  let isPoseLost   = false;
  let lastPoseTime = 0;

  // Pop effects
  let popEffects: PopEffect[] = [];

  // Canvas size (updated per frame, used by compensation pop placement)
  let canvasW = 640;
  let canvasH = 480;

  // Body baseline from calibration
  let base: Base = {
    shoulderW: 0.10,
    hipW:      0.08,
    lowHipY:   0.65,
    shoulderY: 0.35,
    zNoise:    0.02,
  };

  // ============================================================
  // Rotation signal computation (build guide §4.3)
  // z source: poseLandmarks (image-relative depth, NOT poseWorldLandmarks)
  // z is never mirrored; SIGN corrects for device convention if needed
  // ============================================================
  function _computeRotation(landmarks: NormalizedLandmark[]): RotResult | null {
    const ls = landmarks[LM.L_SH];
    const rs = landmarks[LM.R_SH];
    const lh = landmarks[LM.L_HIP];
    const rh = landmarks[LM.R_HIP];
    if (!ls || !rs || !lh || !rh) return null;

    const shoulderRot = rs.z - ls.z;
    const hipRot      = rh.z - lh.z;
    let thoracicRot   = shoulderRot - hipRot;

    // Subtract calibration zNoise baseline (sign-preserving)
    const noise  = base.zNoise;
    thoracicRot  = thoracicRot - Math.sign(thoracicRot) * Math.min(Math.abs(thoracicRot), noise);

    // Apply device sign convention and smooth
    thoracicRotEMA = ema(SIGN * thoracicRot, thoracicRotEMA, GAME.EMA_ROT);
    const rotMag   = Math.abs(thoracicRotEMA);

    const shoulderW      = Math.abs(rs.x - ls.x);
    const hipW           = Math.abs(rh.x - lh.x);
    const foreshortenRatio = shoulderW / Math.max(hipW, 1e-3);

    const rotating   = (rotMag > GAME.ROT_THRESHOLD) || (foreshortenRatio < GAME.FORESHORTEN_THRESHOLD);
    const hipSquare  = Math.abs(hipRot) < GAME.HIP_ROT_TOL;
    const hipMidY    = (lh.y + rh.y) / 2;
    const inLowStance = hipMidY > base.lowHipY - GAME.STANCE_RISE_TOL;

    return { rotMag, rotating, hipSquare, inLowStance, foreshortenRatio, hipRot };
  }

  // ============================================================
  // Countdown phase
  // ============================================================
  function _handleCountdown(
    landmarks: NormalizedLandmark[] | null,
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    now: number,
  ): void {
    ctx.clearRect(0, 0, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);

    const elapsed   = now - countdownStart;
    const remaining = 3000 - elapsed;
    const val       = Math.ceil(remaining / 1000);

    if (val >= 1 && val < countdownLast) {
      countdownLast = val;
      sfxTick();
    }

    drawCalibrationInstruction(ctx, w, h, val > 0 ? String(val) : 'GO!');

    if (elapsed >= 3000) {
      phase  = 'playing';
      tStart = now;
      if (landmarks) _spawnTarget(now, landmarks);
      sfxGo();
    }
  }

  // ============================================================
  // Playing phase
  // ============================================================
  function _handlePlay(
    landmarks: NormalizedLandmark[] | null,
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    now: number,
  ): void {
    const elapsed = (now - tStart) / 1000;
    const remain  = Math.max(0, GAME.DURATION_S - elapsed);

    // Timer guard
    if (remain <= 0 && !finished) {
      _endGame();
      return;
    }

    // Compute timer text
    const mins    = Math.floor(remain / 60);
    const secs    = Math.floor(remain % 60);
    const timerText = mins + ':' + String(secs).padStart(2, '0');

    // Compute rotation signal
    let rot: RotResult | null = null;
    if (landmarks && !isPoseLost) {
      rot = _computeRotation(landmarks);
    } else {
      // Decay EMA toward zero when no landmarks
      thoracicRotEMA = ema(0, thoracicRotEMA, GAME.EMA_ROT);
    }

    const rotMag           = rot ? rot.rotMag        : 0;
    const rotating         = rot ? rot.rotating      : false;
    const hipSquare        = rot ? rot.hipSquare     : true;
    const inLowStance      = rot ? rot.inLowStance   : true;
    const foreshortenRatio = rot ? rot.foreshortenRatio : 1;

    // --- Active target logic ---
    if (!waitingReturn && target !== null && !resolved) {
      _processActiveTarget(landmarks, now, rotating, hipSquare, inLowStance, rotMag, w, h);
    } else if (!waitingReturn && target === null && repIndex < GAME.REPS && landmarks && !isPoseLost) {
      // First spawn after countdown (landmarks were null at exact GO moment)
      _spawnTarget(now, landmarks);
    } else if (waitingReturn) {
      // Return-to-centre gate: wait until user un-twists to front
      if (foreshortenRatio > 0.9 && rotMag < GAME.ROT_THRESHOLD * 0.5) {
        waitingReturn = false;
        if (repIndex < GAME.REPS && landmarks && !isPoseLost) {
          _spawnTarget(now, landmarks);
        }
      }
    }

    // --- Render ---
    ctx.clearRect(0, 0, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);
    if (target && !waitingReturn) {
      drawRotationTarget(ctx, target.x * w, target.y * h, target.radius * w, target.side, resolved);
    }
    drawTwistDial(ctx, w, h, thoracicRotEMA, GAME.ROT_THRESHOLD, GAME.ROT_FULL);
    drawHipLight(ctx, w, h, !hipSquare);
    drawStanceLight(ctx, w, h, !inLowStance);
    _renderPops(ctx, now);

    // HUD update
    const curSide = repIndex < GAME.REPS ? SIDE_ORDER[repIndex] : '—';
    callbacks.onHUDUpdate({
      hudScore,
      greenBusts,
      redBusts,
      repIndex,
      curSide,
      phase,
      waitingReturn,
      timerText,
    });
  }

  function _processActiveTarget(
    landmarks: NormalizedLandmark[] | null,
    now: number,
    rotating: boolean,
    hipSquare: boolean,
    inLowStance: boolean,
    rotMag: number,
    w: number,
    h: number,
  ): void {
    void w; void h;

    // 1. Compensation check (hysteresis — fire once per disarm cycle)
    if (!hipSquare && compArmed) {
      redBusts++;
      hipTurnFaults++;
      _registerRed('hip', now);
      compArmed   = false;
      cleanFrames = 0;
    } else if (!inLowStance && compArmed) {
      redBusts++;
      stanceRiseFaults++;
      _registerRed('rise', now);
      compArmed   = false;
      cleanFrames = 0;
    }

    // Re-arm after FAULT_CLEAR_FRAMES consecutive clean frames
    if (hipSquare && inLowStance) {
      cleanFrames++;
      if (!compArmed && cleanFrames >= GAME.FAULT_CLEAR_FRAMES) {
        compArmed = true;
      }
    } else {
      cleanFrames = 0;
    }

    // 2. Green reach check
    if (landmarks && target) {
      const lwr  = landmarks[LM.L_WR];
      const rwr  = landmarks[LM.R_WR];
      const hitR = target.radius * GAME.HIT_K;

      const lwrReached = lwr && dist2(lwr, target) <= hitR;
      const rwrReached = rwr && dist2(rwr, target) <= hitR;

      const handReached = (lwrReached && handsOutsideAtSpawnL) ||
                          (rwrReached && handsOutsideAtSpawnR);

      const side      = SIDE_ORDER[repIndex];
      const signMatch = side === 'R' ? (thoracicRotEMA > 0) : (thoracicRotEMA < 0);
      const rotatedCorrectly = rotating && signMatch && hipSquare && inLowStance;

      if (handReached && rotatedCorrectly) {
        resolved = true;

        if (side === 'L') {
          leftRotations++;
          peakRotL = Math.max(peakRotL, rotMag);
        } else {
          rightRotations++;
          peakRotR = Math.max(peakRotR, rotMag);
        }

        greenBusts++;
        const depthBonus = Math.round(GAME.PTS_DEPTH_MAX * clamp(rotMag / GAME.ROT_FULL, 0, 1));
        hudScore += GAME.PTS_GREEN + depthBonus;

        popEffects.push({
          x: target.x * canvasW, y: target.y * canvasH,
          startTime: performance.now(), color: '#22C55E',
          label: '+' + (GAME.PTS_GREEN + depthBonus),
        });

        sfxGreen(depthBonus);
        _advanceRep(now, landmarks);
        return;
      }
    }

    // 3. Window expiry
    if ((now - spawnT) > GAME.REP_WINDOW_MS) {
      resolved = true;
      misses++;
      sfxMiss();
      _advanceRep(now, landmarks);
    }
  }

  function _spawnTarget(now: number, landmarks: NormalizedLandmark[]): void {
    if (repIndex >= GAME.REPS) return;

    const side = SIDE_ORDER[repIndex];
    let newTarget: RotTarget | null = null;

    if (landmarks) {
      const ls = landmarks[LM.L_SH];
      const rs = landmarks[LM.R_SH];
      if (ls && rs) {
        const midX     = (ls.x + rs.x) / 2;
        const midY     = (ls.y + rs.y) / 2;
        const radius   = base.shoulderW * GAME.BALL_RADIUS_K;
        const reachOut = base.shoulderW * GAME.ROT_TARGET_K;
        newTarget = {
          x:      side === 'R' ? midX + reachOut : midX - reachOut,
          y:      midY,
          side,
          radius,
        };
      }
    }

    if (!newTarget) {
      const radius   = base.shoulderW * GAME.BALL_RADIUS_K;
      const reachOut = base.shoulderW * GAME.ROT_TARGET_K;
      newTarget = {
        x:      side === 'R' ? 0.5 + reachOut : 0.5 - reachOut,
        y:      base.shoulderY,
        side,
        radius,
      };
    }

    target      = newTarget;
    spawnT      = now;
    resolved    = false;
    compArmed   = true;
    cleanFrames = 0;

    // Record which hands were outside the target at spawn
    if (landmarks) {
      const lwr  = landmarks[LM.L_WR];
      const rwr  = landmarks[LM.R_WR];
      const hitR = target.radius * GAME.HIT_K;
      handsOutsideAtSpawnL = !lwr || dist2(lwr, target) > hitR;
      handsOutsideAtSpawnR = !rwr || dist2(rwr, target) > hitR;
    } else {
      handsOutsideAtSpawnL = true;
      handsOutsideAtSpawnR = true;
    }

    sfxGo();
  }

  function _advanceRep(now: number, landmarks: NormalizedLandmark[] | null): void {
    void now; void landmarks;
    repIndex++;

    if (repIndex >= GAME.REPS) {
      phase = 'complete';
      return;
    }

    target        = null;
    waitingReturn = true;
  }

  function _registerRed(type: 'hip' | 'rise', now: number): void {
    void now;
    hudScore = Math.max(0, hudScore + GAME.PTS_RED);
    if (target) {
      popEffects.push({
        x: target.x * canvasW, y: target.y * canvasH,
        startTime: performance.now(), color: '#FF4D6A',
        label: type === 'hip' ? 'HIP!' : 'RISE!',
      });
    }
    sfxRed();
    speak(type === 'hip' ? 'Keep hips square!' : 'Stay low in the stance!');
  }

  function _renderPops(ctx: CanvasRenderingContext2D, now: number): void {
    const POP_DURATION = 600;
    const alive: PopEffect[] = [];
    for (const pop of popEffects) {
      const age      = now - pop.startTime;
      if (age >= POP_DURATION) continue;
      const progress = age / POP_DURATION;
      drawBallPop(ctx, pop.x, pop.y, progress, pop.color);
      drawScoreLabel(ctx, pop.x, pop.y, progress, pop.label, pop.color);
      alive.push(pop);
    }
    popEffects = alive;
  }

  function _getRawData(elapsed: number): RawGameData {
    const peakMax = Math.max(peakRotL, peakRotR);
    const rotationAsymmetry = peakMax > 0
      ? Math.abs(peakRotL - peakRotR) / peakMax
      : null;

    return {
      testId:             'KS6',
      greenBusts,
      redBusts,
      misses,
      leftRotations,
      rightRotations,
      peakRotL,
      peakRotR,
      rotationAsymmetry,
      hipTurnFaults,
      stanceRiseFaults,
      elapsed:            elapsed !== undefined ? elapsed : (tStart > 0 ? (performance.now() - tStart) / 1000 : 0),
    };
  }

  function _endGame(): void {
    if (finished) return;
    finished = true;
    running  = false;
    callbacks.stopDetectionLoop();
    cancelAllSpeech();
    playCompleteChime();

    const elapsed = tStart > 0 ? (performance.now() - tStart) / 1000 : 0;
    const raw = _getRawData(elapsed);
    speak('Well done! Your Snake Coil results are ready.');
    callbacks.onComplete(raw);
  }

  function _onFrame(
    landmarks: NormalizedLandmark[] | null,
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
  ): void {
    if (!running) return;

    const now = performance.now();
    canvasW = w;
    canvasH = h;

    // Pose-lost tracking
    if (landmarks) {
      lastPoseTime = now;
      if (isPoseLost) {
        isPoseLost = false;
        callbacks.onPoseLost(false);
      }
    } else {
      if (!isPoseLost && (now - lastPoseTime) >= POSE_LOST_MS) {
        isPoseLost = true;
        callbacks.onPoseLost(true);
      }
    }

    switch (phase) {
      case 'countdown': _handleCountdown(landmarks, ctx, w, h, now); break;
      case 'playing':   _handlePlay(landmarks, ctx, w, h, now);      break;
      case 'complete':  _endGame(); break;
    }
  }

  return {
    start(calData: CalibrationData): void {
      void calData;
      base = {
        shoulderW: calData.baseShoulderW || 0.10,
        hipW:      calData.baseHipW      || 0.08,
        lowHipY:   calData.lowHipY       || 0.65,
        shoulderY: calData.shoulderY     || 0.35,
        zNoise:    calData.zNoise        || 0.02,
      };

      running         = true;
      phase           = 'countdown';
      greenBusts      = redBusts = hudScore = 0;
      misses          = leftRotations = rightRotations = 0;
      peakRotL        = peakRotR = 0;
      hipTurnFaults   = stanceRiseFaults = 0;
      thoracicRotEMA  = 0;
      repIndex        = 0;
      resolved        = false;
      spawnT          = 0;
      compArmed       = true;
      cleanFrames     = 0;
      waitingReturn   = false;
      target          = null;
      countdownStart  = performance.now();
      countdownLast   = 4;
      tStart          = 0;
      finished        = false;
      isPoseLost      = false;
      lastPoseTime    = performance.now();
      popEffects      = [];

      speak('Get ready — hold your wide low stance.', 'high');
      callbacks.startDetectionLoop(_onFrame);
    },

    stop(): void {
      running = false;
      callbacks.stopDetectionLoop();
    },
  };
}
