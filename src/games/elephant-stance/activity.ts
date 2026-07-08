// activity.ts — KS4 Elephant Stance game engine
//
// Phase machine: countdown → playing (3 cycles) → complete
// No leg split — both legs squat together for 3 hold cycles.
//
// Green balls (per cycle, 3 balls, 20 pts max):
//   KNEE_L (+5): left knee tracks out over left foot at depth
//   KNEE_R (+5): right knee tracks out over right foot at depth
//   HIP_DEPTH (+10): hips reach parallel depth AND hold ≥ 2 s
//
// Red faults (at most once per cycle per type):
//   CAVE_L, CAVE_R: knee valgus  (−5 each)
//   HEEL_L, HEEL_R: heel rise    (−5 each)
//   LEAN:           torso collapse (−5)
//
// Policy: CSS scaleX(-1) on canvas; draw landmark raw coords (lm.x * w, lm.y * h). No JS flip.
// Direct port of activity.js — DOM coupling replaced with callbacks.

import type {
  NormalizedLandmark, CalibrationData, RawGameData, HUDState, FrameCallback,
  PopEffect, TargetPositions,
} from './types';
import {
  drawSkeleton, drawBall, drawCaveZone,
  drawBallPop, drawScoreLabel,
  drawCalibrationInstruction, drawSquatGhost,
  drawDepthGauge, drawHoldArc,
} from './ui';
import {
  playGreen, playRed, playCycleComplete,
  playCompleteChime,
  playCountdownTick, speak, cancelAllSpeech,
} from './audio';

// ============================================================
// Constants (from spec §4.1 — use verbatim)
// ============================================================
const LM = {
  NOSE:0, L_SH:11, R_SH:12,
  L_HIP:23, R_HIP:24, L_KN:25, R_KN:26,
  L_ANK:27, R_ANK:28,
  L_HEEL:29, R_HEEL:30, L_FOOT:31, R_FOOT:32,
};

const GAME = {
  CYCLES:              3,
  DURATION_S:          75,
  BALL_RADIUS_K:       0.55,
  CAVE_INSET_FRAC:     0.22,
  DEPTH_TOL:           0.04,
  RISE_RESET:          0.25,
  KNEE_ARM_DEPTH:      0.35,
  FAULT_ARM_DEPTH:     0.30,
  HOLD_DWELL_MS:       2000,
  KNEE_OUT_TOL:        0.02,
  HEEL_RISE_TOL:       0.035,
  LEAN_COLLAPSE_RATIO: 0.78,
  ENABLE_LEAN_FAULT:   true,
  FAULT_CLEAR_FRAMES:  8,
  PTS_KNEE:            5,
  PTS_HIP_DEPTH:       10,
  PTS_RED:             -5,
  EMA_DEPTH:           0.4,
  EMA_CALIB:           0.1,
};

const MAX_GREEN    = 9;   // 3 balls × 3 cycles
const POSE_LOST_MS = 3000;
const COUNTDOWN_S  = 3;
const BANNER_MS    = 2200; // cycle-complete banner display time

void MAX_GREEN; // referenced in spec, kept for documentation

// ============================================================
// Helper math
// ============================================================
const dist  = (a: NormalizedLandmark, b: NormalizedLandmark): number => Math.hypot(a.x - b.x, a.y - b.y);
const ema   = (val: number, prev: number | null, alpha: number): number =>
  prev === null ? val : alpha * val + (1 - alpha) * prev;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const mid   = (a: NormalizedLandmark, b: NormalizedLandmark): { x: number; y: number } =>
  ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

// ============================================================
// Callback / Engine interfaces
// ============================================================
export interface ActivityCallbacks {
  startDetectionLoop: (cb: FrameCallback) => void;
  stopDetectionLoop:  () => void;
  onHUDUpdate:        (state: HUDState) => void;
  onPoseLost:         (lost: boolean) => void;
  onCycleBanner:      (visible: boolean, completedCycle: number, nextCycle: number) => void;
  onComplete:         (rawData: RawGameData) => void;
}

export interface ActivityEngine {
  start: (calData: CalibrationData) => void;
  stop:  () => void;
}

// ============================================================
// Per-cycle state types
// ============================================================
interface GreenBustedThisCycle {
  KNEE_L:    boolean;
  KNEE_R:    boolean;
  HIP_DEPTH: boolean;
}

interface RedFiredThisCycle {
  CAVE_L: boolean;
  CAVE_R: boolean;
  HEEL_L: boolean;
  HEEL_R: boolean;
  LEAN:   boolean;
}

interface FaultArmed {
  CAVE_L: boolean;
  CAVE_R: boolean;
  HEEL_L: boolean;
  HEEL_R: boolean;
  LEAN:   boolean;
}

interface FaultClearCount {
  CAVE_L: number;
  CAVE_R: number;
  HEEL_L: number;
  HEEL_R: number;
  LEAN:   number;
}

type FaultKey = keyof FaultArmed;

// ============================================================
// Factory
// ============================================================
export function createActivityEngine(callbacks: ActivityCallbacks): ActivityEngine {
  let base: CalibrationData = {
    shoulderW: 0.10, standHipY: 0.55, standKneeY: 0.75,
    thighLen: 0.20, lAnkleX: 0.35, rAnkleX: 0.65,
    heelGapL: 0, heelGapR: 0, torso: 0.25, timestamp: 0,
  };

  // ── Module-level state ──
  let running      = false;
  let phase: 'countdown' | 'playing' | 'banner' | 'complete' = 'countdown';

  // Scoring
  let greenBusts = 0;
  let redBusts   = 0;
  let hudScore   = 0;

  // Per-cycle
  let cycle        = 0;
  let cyclePhase: 'descending' | 'holding' = 'descending';
  let greenBustedThisCycle: GreenBustedThisCycle = { KNEE_L: false, KNEE_R: false, HIP_DEPTH: false };
  let redFiredThisCycle: RedFiredThisCycle       = { CAVE_L: false, CAVE_R: false, HEEL_L: false, HEEL_R: false, LEAN: false };
  let faultArmed: FaultArmed                     = { CAVE_L: true,  CAVE_R: true,  HEEL_L: true,  HEEL_R: true,  LEAN: true  };
  let faultClearCount: FaultClearCount           = { CAVE_L: 0,     CAVE_R: 0,     HEEL_L: 0,     HEEL_R: 0,     LEAN: 0     };
  let anyEventThisCycle = false;

  // Depth
  let depthEMA: number | null = null;
  let holdTimerStart: number | null = null;
  let maxHoldMs  = 0;
  let depthAchieved = 0;

  // Fault totals for report
  let caveFaultL = 0, caveFaultR = 0;
  let heelFaultL = 0, heelFaultR = 0;
  let leanFaults = 0;

  // Countdown
  let countdownTick = -1;

  // Banner
  let bannerStartTime = 0;
  let bannerCycle     = 0;

  // Timer
  let startTime = 0;
  let elapsed   = 0;

  // Pose lost
  let isPoseLost  = false;
  let lastPoseTime = 0;

  // Pop effects
  let popEffects: PopEffect[] = [];

  // Last targets (for render even without landmarks)
  let lastTargets: TargetPositions | null = null;

  // Active fault state for rendering
  let activeFaultCaveL = false;
  let activeFaultCaveR = false;

  // ── Helper: depth EMA ──
  function getDepthEMA(): number {
    return depthEMA ?? 0;
  }

  // ── Cycle state reset ──
  function _resetCycleState(): void {
    greenBustedThisCycle = { KNEE_L: false, KNEE_R: false, HIP_DEPTH: false };
    redFiredThisCycle    = { CAVE_L: false, CAVE_R: false, HEEL_L: false, HEEL_R: false, LEAN: false };
    faultArmed           = { CAVE_L: true,  CAVE_R: true,  HEEL_L: true,  HEEL_R: true,  LEAN: true  };
    faultClearCount      = { CAVE_L: 0,     CAVE_R: 0,     HEEL_L: 0,     HEEL_R: 0,     LEAN: 0     };
    anyEventThisCycle    = false;
    holdTimerStart       = null;
    cyclePhase           = 'descending';
    activeFaultCaveL     = false;
    activeFaultCaveR     = false;
  }

  // ── HUD update ──
  function _updateHUD(): void {
    const m = Math.floor(Math.max(0, GAME.DURATION_S - elapsed) / 60);
    const s = Math.floor(Math.max(0, GAME.DURATION_S - elapsed) % 60);
    const timerText = m + ':' + String(s).padStart(2, '0');
    callbacks.onHUDUpdate({
      score:       hudScore,
      cycle:       cycle + 1,
      totalCycles: GAME.CYCLES,
      redBusts,
      greenBusts,
      timerText,
      phase,
    });
  }

  // ── Anthropometric target computation (§4.4) ──
  function _computeTargets(lm: NormalizedLandmark[]): TargetPositions {
    const ls = lm[LM.L_SH], rs = lm[LM.R_SH];
    const lh = lm[LM.L_HIP], rh = lm[LM.R_HIP];
    const lk = lm[LM.L_KN],  rk = lm[LM.R_KN];

    const shoulderW  = dist(ls, rs);
    const hipMid     = mid(lh, rh);
    const kneeMid    = mid(lk, rk);
    const radius     = shoulderW * GAME.BALL_RADIUS_K;

    const depthTargetY = kneeMid.y;
    const caveInsetX   = (base.rAnkleX - base.lAnkleX) * GAME.CAVE_INSET_FRAC;

    return {
      KNEE_L:    { x: base.lAnkleX,              y: depthTargetY },
      KNEE_R:    { x: base.rAnkleX,              y: depthTargetY },
      HIP_DEPTH: { x: hipMid.x,                  y: depthTargetY },
      CAVE_L:    { x: base.lAnkleX + caveInsetX, y: depthTargetY },
      CAVE_R:    { x: base.rAnkleX - caveInsetX, y: depthTargetY },
      radius, hipMid, kneeMid,
    };
  }

  // ── Knee-out check (§4.6 Step 1 + §7) ──
  function _kneeTracksOut(lm: NormalizedLandmark[], side: 'L' | 'R'): boolean {
    const knee  = lm[side === 'L' ? LM.L_KN  : LM.R_KN];
    const ankle = lm[side === 'L' ? LM.L_ANK : LM.R_ANK];
    if (!knee || !ankle || (knee.visibility ?? 0) < 0.5) return false;
    return side === 'L'
      ? knee.x <= ankle.x + GAME.KNEE_OUT_TOL
      : knee.x >= ankle.x - GAME.KNEE_OUT_TOL;
  }

  // ── Fault conditions ──
  function _isCaveL(lm: NormalizedLandmark[]): boolean {
    const kn = lm[LM.L_KN];
    if (!kn || (kn.visibility ?? 0) < 0.5) return false;
    const caveInsetX = (base.rAnkleX - base.lAnkleX) * GAME.CAVE_INSET_FRAC;
    return kn.x > (base.lAnkleX + caveInsetX);
  }

  function _isCaveR(lm: NormalizedLandmark[]): boolean {
    const kn = lm[LM.R_KN];
    if (!kn || (kn.visibility ?? 0) < 0.5) return false;
    const caveInsetX = (base.rAnkleX - base.lAnkleX) * GAME.CAVE_INSET_FRAC;
    return kn.x < (base.rAnkleX - caveInsetX);
  }

  function _isHeelRiseL(lm: NormalizedLandmark[]): boolean {
    const foot = lm[LM.L_FOOT], heel = lm[LM.L_HEEL];
    if (!foot || !heel) return false;
    const liveGap = foot.y - heel.y;
    return (liveGap - base.heelGapL) > GAME.HEEL_RISE_TOL;
  }

  function _isHeelRiseR(lm: NormalizedLandmark[]): boolean {
    const foot = lm[LM.R_FOOT], heel = lm[LM.R_HEEL];
    if (!foot || !heel) return false;
    const liveGap = foot.y - heel.y;
    return (liveGap - base.heelGapR) > GAME.HEEL_RISE_TOL;
  }

  // ── Fault evaluation: fire once per cycle, re-arm after clear frames ──
  function _evalFault(type: FaultKey, active: boolean, now: number, px: number, py: number): void {
    if (active) {
      faultClearCount[type] = 0;
      if (faultArmed[type] && !redFiredThisCycle[type]) {
        redFiredThisCycle[type] = true;
        faultArmed[type] = false;
        _registerRed(type, px, py, now);
      }
    } else {
      faultClearCount[type]++;
      if (faultClearCount[type] >= GAME.FAULT_CLEAR_FRAMES) {
        faultArmed[type] = true;
      }
    }
  }

  // ── Register green / red events ──
  function _registerGreen(key: string, px: number, py: number, now: number, pts: number): void {
    greenBusts++;
    hudScore += pts;
    anyEventThisCycle = true;
    popEffects.push({ x: px, y: py, startTime: now, color: '#22C55E', label: '+' + pts });
    playGreen(key === 'HIP_DEPTH' ? 1 : 0);
  }

  function _registerRed(type: FaultKey, px: number, py: number, now: number): void {
    redBusts++;
    hudScore = Math.max(0, hudScore + GAME.PTS_RED);
    anyEventThisCycle = true;
    popEffects.push({ x: px, y: py, startTime: now, color: '#FF4D6A', label: type.replace('_', '!') });
    playRed();

    if (type === 'CAVE_L') { caveFaultL++; speak('Left knee in!'); }
    else if (type === 'CAVE_R') { caveFaultR++; speak('Right knee in!'); }
    else if (type === 'HEEL_L') { heelFaultL++; speak('Left heel down!'); }
    else if (type === 'HEEL_R') { heelFaultR++; speak('Right heel down!'); }
    else if (type === 'LEAN')   { leanFaults++;  speak('Chest up!'); }
  }

  // ── Cycle management ──
  function _closeCycle(now: number): void {
    const completedCycle = cycle;
    cycle++;

    playCycleComplete();

    if (cycle >= GAME.CYCLES) {
      phase = 'complete';
      return;
    }

    // Brief cycle-complete banner
    phase           = 'banner';
    bannerStartTime = now;
    bannerCycle     = cycle;

    callbacks.onCycleBanner(true, completedCycle, cycle + 1);
    speak('Cycle ' + completedCycle + ' done! Stand up and go again.', 'high');
  }

  // ── Pop effects ──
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

  // ── Game end ──
  function _endGame(): void {
    running = false;
    callbacks.stopDetectionLoop();
    cancelAllSpeech();
    playCompleteChime();

    elapsed = (performance.now() - startTime) / 1000;

    const rawData: RawGameData = {
      testId:        'KS4',
      greenBusts,
      redBusts,
      cycles:        GAME.CYCLES,
      depthAchieved,
      maxHoldMs,
      caveFaultL,
      caveFaultR,
      heelFaultL,
      heelFaultR,
      leanFaults,
      formScore:     clamp(1 - redBusts / 9, 0, 1),
      elapsed,
    };

    speak('Well done! Your elephant stance results are ready.');
    callbacks.onComplete(rawData);
  }

  // ── Countdown phase ──
  function _handleCountdown(
    landmarks: NormalizedLandmark[] | null,
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    now: number,
  ): void {
    ctx.clearRect(0, 0, w, h);
    drawSquatGhost(ctx, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);

    const elapsedSec = (now - startTime) / 1000;
    const tick       = COUNTDOWN_S - Math.floor(elapsedSec);

    if (tick !== countdownTick && tick > 0) {
      countdownTick = tick;
      playCountdownTick();
    }

    drawCalibrationInstruction(ctx, w, h, tick > 0 ? String(tick) : 'Go!');

    if (elapsedSec >= COUNTDOWN_S) {
      phase     = 'playing';
      startTime = now;
      speak('Go! Squat wide and deep — push your knees out!', 'high');
      _updateHUD();
    }
  }

  // ── Playing phase ──
  function _handlePlaying(
    landmarks: NormalizedLandmark[] | null,
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    now: number,
  ): void {
    elapsed = (now - startTime) / 1000;
    const remain = Math.max(0, GAME.DURATION_S - elapsed);

    if (remain <= 0 && !isPoseLost) {
      _endGame();
      return;
    }

    let T: TargetPositions | null = null;

    if (landmarks && !isPoseLost) {
      const ls = landmarks[LM.L_SH], rs = landmarks[LM.R_SH];
      const lh = landmarks[LM.L_HIP], rh = landmarks[LM.R_HIP];
      const lk = landmarks[LM.L_KN],  rk = landmarks[LM.R_KN];
      const la = landmarks[LM.L_ANK], ra = landmarks[LM.R_ANK];

      if (ls && rs && lh && rh && lk && rk && la && ra &&
          (ls.visibility ?? 0) >= 0.2 && (rs.visibility ?? 0) >= 0.2 &&
          (lk.visibility ?? 0) >= 0.2 && (rk.visibility ?? 0) >= 0.2 &&
          (la.visibility ?? 0) >= 0.2 && (ra.visibility ?? 0) >= 0.2) {

        T = _computeTargets(landmarks);
        lastTargets = T;

        // Normalized squat depth
        const hipMidY  = (lh.y + rh.y) / 2;
        const kneeMidY = (lk.y + rk.y) / 2;
        const rawDepth = clamp((hipMidY - base.standHipY) / Math.max(0.05, base.thighLen), 0, 1.4);
        depthEMA       = ema(rawDepth, depthEMA, GAME.EMA_DEPTH);
        depthAchieved  = Math.max(depthAchieved, getDepthEMA());

        const DEPTH_AT_BOTTOM = hipMidY >= (kneeMidY - GAME.DEPTH_TOL);
        const DEPTH_RISEN     = getDepthEMA() < GAME.RISE_RESET;

        // --- Step 1: Knee-out greens ---
        if (getDepthEMA() > GAME.KNEE_ARM_DEPTH) {
          if (!greenBustedThisCycle.KNEE_L && _kneeTracksOut(landmarks, 'L')) {
            greenBustedThisCycle.KNEE_L = true;
            _registerGreen('KNEE_L', T.KNEE_L.x * w, T.KNEE_L.y * h, now, GAME.PTS_KNEE);
          }
          if (!greenBustedThisCycle.KNEE_R && _kneeTracksOut(landmarks, 'R')) {
            greenBustedThisCycle.KNEE_R = true;
            _registerGreen('KNEE_R', T.KNEE_R.x * w, T.KNEE_R.y * h, now, GAME.PTS_KNEE);
          }
        }

        // --- Step 2: Hip-depth green (held ball) ---
        if (DEPTH_AT_BOTTOM) {
          if (holdTimerStart === null) holdTimerStart = now;
          const heldMs = now - holdTimerStart;
          if (heldMs >= GAME.HOLD_DWELL_MS && !greenBustedThisCycle.HIP_DEPTH) {
            greenBustedThisCycle.HIP_DEPTH = true;
            _registerGreen('HIP_DEPTH', T.HIP_DEPTH.x * w, T.HIP_DEPTH.y * h, now, GAME.PTS_HIP_DEPTH);
          }
          maxHoldMs = Math.max(maxHoldMs, heldMs);
        } else {
          holdTimerStart = null;
        }

        // --- Step 3: Red faults ---
        if (getDepthEMA() > GAME.FAULT_ARM_DEPTH) {
          _evalFault('CAVE_L', _isCaveL(landmarks), now, T.CAVE_L.x * w, T.CAVE_L.y * h);
          _evalFault('CAVE_R', _isCaveR(landmarks), now, T.CAVE_R.x * w, T.CAVE_R.y * h);
          _evalFault('HEEL_L', _isHeelRiseL(landmarks), now, la.x * w, la.y * h);
          _evalFault('HEEL_R', _isHeelRiseR(landmarks), now, ra.x * w, ra.y * h);
          if (GAME.ENABLE_LEAN_FAULT) {
            const shMid = mid(ls, rs);
            const hiMid = mid(lh, rh);
            const liveTorso = Math.hypot(shMid.x - hiMid.x, shMid.y - hiMid.y);
            _evalFault('LEAN', liveTorso < base.torso * GAME.LEAN_COLLAPSE_RATIO, now, hiMid.x * w, hiMid.y * h);
          }

          // Update active fault state for cave zone rendering
          activeFaultCaveL = _isCaveL(landmarks);
          activeFaultCaveR = _isCaveR(landmarks);
        } else {
          activeFaultCaveL = false;
          activeFaultCaveR = false;
        }

        // --- Step 4: Cycle completion ---
        if (DEPTH_RISEN && anyEventThisCycle) {
          _closeCycle(now);
        }

        // Update cycle phase
        cyclePhase = DEPTH_AT_BOTTOM ? 'holding' : 'descending';
      }
    }

    void cyclePhase; // used for state tracking

    // --- Render ---
    ctx.clearRect(0, 0, w, h);

    if (landmarks) drawSkeleton(landmarks, ctx, w, h);

    const td = T || lastTargets;
    if (td) {
      const r = td.radius * w;

      // Cave zone circles
      drawCaveZone(ctx, td.CAVE_L.x * w, td.CAVE_L.y * h, r, activeFaultCaveL);
      drawCaveZone(ctx, td.CAVE_R.x * w, td.CAVE_R.y * h, r, activeFaultCaveR);

      // Green balls (tier 0 = knee, tier 1 = hip)
      drawBall(ctx, td.KNEE_L.x * w, td.KNEE_L.y * h, r, greenBustedThisCycle.KNEE_L,    0);
      drawBall(ctx, td.KNEE_R.x * w, td.KNEE_R.y * h, r, greenBustedThisCycle.KNEE_R,    0);
      drawBall(ctx, td.HIP_DEPTH.x * w, td.HIP_DEPTH.y * h, r, greenBustedThisCycle.HIP_DEPTH, 1);

      // Hold progress arc around HIP_DEPTH ball
      if (holdTimerStart !== null) {
        const heldFrac = Math.min(1, (performance.now() - holdTimerStart) / GAME.HOLD_DWELL_MS);
        drawHoldArc(ctx, td.HIP_DEPTH.x * w, td.HIP_DEPTH.y * h, r, heldFrac);
      }

      drawDepthGauge(ctx, w, h, getDepthEMA());
    }

    _renderPops(ctx, performance.now());
    _updateHUD();
  }

  // ── Cycle-complete banner phase ──
  function _handleBanner(
    landmarks: NormalizedLandmark[] | null,
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    now: number,
  ): void {
    ctx.clearRect(0, 0, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);
    if (lastTargets) {
      const td = lastTargets;
      const r  = td.radius * w;
      drawBall(ctx, td.KNEE_L.x * w, td.KNEE_L.y * h, r, greenBustedThisCycle.KNEE_L, 0);
      drawBall(ctx, td.KNEE_R.x * w, td.KNEE_R.y * h, r, greenBustedThisCycle.KNEE_R, 0);
      drawBall(ctx, td.HIP_DEPTH.x * w, td.HIP_DEPTH.y * h, r, greenBustedThisCycle.HIP_DEPTH, 1);
      drawDepthGauge(ctx, w, h, getDepthEMA());
    }

    if (now - bannerStartTime >= BANNER_MS) {
      callbacks.onCycleBanner(false, bannerCycle, 0);
      _resetCycleState();
      phase     = 'playing';
      startTime = performance.now();
      speak('Cycle ' + (cycle + 1) + ' — squat again!', 'high');
      _updateHUD();
    }
  }

  // ── Per-frame callback ──
  function _onFrame(
    landmarks: NormalizedLandmark[] | null,
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
  ): void {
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
      if (!isPoseLost && (now - lastPoseTime) >= POSE_LOST_MS) {
        isPoseLost = true;
        callbacks.onPoseLost(true);
      }
    }

    switch (phase) {
      case 'countdown': _handleCountdown(landmarks, ctx, w, h, now); break;
      case 'playing':   _handlePlaying(landmarks, ctx, w, h, now);   break;
      case 'banner':    _handleBanner(landmarks, ctx, w, h, now);    break;
      case 'complete':  _endGame(); break;
    }
  }

  return {
    start(calData: CalibrationData): void {
      base = { ...calData };

      running   = true;
      phase     = 'countdown';
      greenBusts = 0;
      redBusts   = 0;
      hudScore   = 0;
      cycle      = 0;
      cyclePhase = 'descending';
      depthEMA   = null;
      holdTimerStart = null;
      maxHoldMs  = 0;
      depthAchieved = 0;
      caveFaultL = 0; caveFaultR = 0;
      heelFaultL = 0; heelFaultR = 0;
      leanFaults = 0;
      countdownTick = -1;
      isPoseLost = false;
      lastPoseTime = performance.now();
      popEffects = [];
      lastTargets = null;
      activeFaultCaveL = false;
      activeFaultCaveR = false;
      _resetCycleState();

      startTime = performance.now();
      elapsed   = 0;

      _updateHUD();
      speak('Get ready!', 'high');
      callbacks.startDetectionLoop(_onFrame);
    },

    stop(): void {
      running = false;
      callbacks.stopDetectionLoop();
    },
  };
}
