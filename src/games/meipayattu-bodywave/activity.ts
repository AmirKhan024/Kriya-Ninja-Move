// activity.ts — KS5 Meipayattu wave engine
//
// 3 waves × 5 zones = 15 green ceiling.
// Zones ordered KNEE→HIP→CHEST→SHOULDER→OVERHEAD (bottom→top, largest y → smallest y).
// Policy: CSS scaleX(-1) on canvas; draw raw lm.x * w (no JS flip).
// Direct port of activity.js — DOM coupling replaced with callbacks.

import type { NormalizedLandmark, CalibrationData, RawGameData, HUDState, FrameCallback, ZonePos, PopEffect } from './types';
import {
  drawSkeleton, drawZoneDisc, drawZoneLabel, drawWristMarker,
  drawBallPop, drawScoreLabel,
  drawSmoothnessFlourish, drawCountdown,
  RED, GREEN,
} from './ui';
import {
  playGreen, playRed, playGo, playChime,
  playCompleteChime, playCountdownTick, speak, cancelAllSpeech,
} from './audio';

// ============================================================
// Landmark indices
// ============================================================
const LM = {
  NOSE:0, L_SH:11, R_SH:12, L_EL:13, R_EL:14, L_WR:15, R_WR:16,
  L_HIP:23, R_HIP:24, L_KN:25, R_KN:26, L_ANK:27, R_ANK:28,
};
void LM.L_EL; void LM.R_EL; void LM.L_ANK; void LM.R_ANK;

// ============================================================
// Constants
// ============================================================
const GAME = {
  WAVES:           3,
  ZONES:           5,
  DURATION_S:      90,
  BALL_RADIUS_K:   0.55,
  OVERHEAD_RISE_K: 0.9,
  ACT_HIT_K:       1.15,
  WAVE_MAX_MS:     5000,
  TOGETHER_K:      0.9,
  PTS_GREEN:       5,
  PTS_RED:         -5,
  PTS_SMOOTH_MAX:  5,
  EMA_WRIST:       0.4,
  EMA_CALIB:       0.1,
};
void GAME.PTS_SMOOTH_MAX; void GAME.EMA_CALIB;

const MAX_GREEN    = 15;
void MAX_GREEN;
const ZONE_NAMES   = ['KNEE', 'HIP', 'CHEST', 'SHOULDER', 'OVERHEAD'];
const POSE_LOST_MS = 3000;
const WAVE_BANNER_MS  = 2000;   // banner shown for at least this long
const COUNTDOWN_TOTAL = 3;      // 3-2-1 countdown before first wave

// ============================================================
// Math helpers
// ============================================================
const ema   = (val: number, prev: number | null, alpha: number): number =>
  (prev == null ? val : alpha * val + (1 - alpha) * prev);
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const midY  = (a: NormalizedLandmark, b: NormalizedLandmark): number => (a.y + b.y) / 2;
const midX  = (a: NormalizedLandmark, b: NormalizedLandmark): number => (a.x + b.x) / 2;

// ============================================================
// Public interfaces
// ============================================================
export interface ActivityCallbacks {
  startDetectionLoop: (cb: FrameCallback) => void;
  stopDetectionLoop:  () => void;
  onHUDUpdate:        (state: HUDState) => void;
  onPoseLost:         (lost: boolean) => void;
  onWaveBanner:       (visible: boolean, waveNum: number) => void;
  onComplete:         (rawData: RawGameData) => void;
}

export interface ActivityEngine {
  start: (calData: CalibrationData) => void;
  stop:  () => void;
}

interface BodyScale {
  shoulderW:    number;
  cx:           number;
  hipMidY:      number;
  shoulderMidY: number;
  kneeMidY:     number;
  noseY:        number;
}

interface ZoneResult {
  zones:  ZonePos[];
  radius: number;
  sc:     BodyScale;
}

export function createActivityEngine(callbacks: ActivityCallbacks): ActivityEngine {
  // Phase machine state
  let running  = false;
  let phase: 'countdown' | 'playing' | 'inter_wave' | 'complete' = 'countdown';

  // Wave state
  let wave        = 0;
  let nextZone    = 0;
  let zoneDone: boolean[]             = [false, false, false, false, false];
  let zoneT: (number | null)[]        = [null, null, null, null, null];
  let waveStartT: number | null       = null;
  let breakArmed  = true;

  // Scores
  let greenBusts = 0;
  let redBusts   = 0;
  let misses     = 0;
  let hudScore   = 0;

  // Smoothness
  let smoothnessByWave: number[]  = [];
  let overheadReached             = 0;
  let lastWaveSmoothness          = 0;

  // Wrist EMA (normalized y)
  let wristEMAy: number | null = null;

  // Timer
  let tStart: number | null = null;

  // Inter-wave gate
  let waveGateLowReached = false;
  let waveBannerStartT   = 0;

  // Countdown
  let countdownStart = 0;
  let lastCountTick  = -1;

  // Pose lost
  let isPoseLost   = false;
  let lastPoseTime = 0;

  // Pop effects
  let popEffects: PopEffect[] = [];

  // Last frame zones (for render)
  let lastZones: ZonePos[] | null = null;
  let lastCx     = 0.5;
  let lastHipY   = 0.6;

  // Canvas dimensions cache (set from onFrame)
  let _w = 0;
  let _h = 0;

  // ============================================================
  // Per-frame callback
  // ============================================================
  function _onFrame(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (!running) return;
    _w = w; _h = h;

    const now = performance.now();

    // Pose-lost tracking (only during playing/inter_wave)
    if (phase === 'playing' || phase === 'inter_wave') {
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
    }

    switch (phase) {
      case 'countdown':  _handleCountdown(landmarks, ctx, w, h, now); break;
      case 'playing':    _handlePlaying(landmarks, ctx, w, h, now);   break;
      case 'inter_wave': _handleInterWave(landmarks, ctx, w, h, now); break;
      case 'complete':   _endGame(); break;
    }
  }

  // ============================================================
  // Countdown phase (3-2-1 → Go)
  // ============================================================
  function _handleCountdown(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, now: number): void {
    ctx.clearRect(0, 0, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);

    const elapsed   = (now - countdownStart) / 1000;
    const remaining = COUNTDOWN_TOTAL - elapsed;

    if (remaining > 0) {
      const dispNum = Math.ceil(remaining);
      // Tick sound once per integer second
      if (dispNum !== lastCountTick) {
        lastCountTick = dispNum;
        playCountdownTick();
      }
      drawCountdown(ctx, w, h, dispNum);
    } else {
      // Countdown done — start playing
      phase  = 'playing';
      tStart = now;
      playGo();
      speak('Go! Sweep both hands up from knee to overhead!', 'high');
      _emitHUD(now);
    }
  }

  // ============================================================
  // Body scale (live per-frame)
  // ============================================================
  function _bodyScale(lm: NormalizedLandmark[]): BodyScale {
    const ls   = lm[LM.L_SH], rs = lm[LM.R_SH];
    const lh   = lm[LM.L_HIP], rh = lm[LM.R_HIP];
    const lk   = lm[LM.L_KN],  rk = lm[LM.R_KN];
    const nose = lm[LM.NOSE];
    const shoulderW    = Math.abs(rs.x - ls.x);
    const cx           = midX(ls, rs);
    const hipMidY      = midY(lh, rh);
    const shoulderMidY = midY(ls, rs);
    const kneeMidY     = midY(lk, rk);
    const noseY        = nose.y;
    return { shoulderW, cx, hipMidY, shoulderMidY, kneeMidY, noseY };
  }

  // Zone positions (normalized, recomputed every frame from live landmarks)
  function _computeZones(lm: NormalizedLandmark[]): ZoneResult {
    const sc       = _bodyScale(lm);
    const radius   = sc.shoulderW * GAME.BALL_RADIUS_K;
    const riseAbove = sc.shoulderW * GAME.OVERHEAD_RISE_K;
    const zones: ZonePos[] = [
      { i:0, name:'KNEE',     x:sc.cx, y:sc.kneeMidY },
      { i:1, name:'HIP',      x:sc.cx, y:sc.hipMidY },
      { i:2, name:'CHEST',    x:sc.cx, y:(sc.shoulderMidY + sc.hipMidY) / 2 },
      { i:3, name:'SHOULDER', x:sc.cx, y:sc.shoulderMidY },
      { i:4, name:'OVERHEAD', x:sc.cx, y:sc.noseY - riseAbove },
    ];
    return { zones, radius, sc };
  }

  // ============================================================
  // Playing phase
  // ============================================================
  function _handlePlaying(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, now: number): void {
    const remain = Math.max(0, GAME.DURATION_S - (now - (tStart ?? now)) / 1000);
    if (remain <= 0 && !running) return;
    if (remain <= 0) { _endGame(); return; }

    let Z: ZoneResult | null = null;

    if (landmarks && !isPoseLost) {
      const ls   = landmarks[LM.L_SH], rs = landmarks[LM.R_SH];
      const lh   = landmarks[LM.L_HIP], rh = landmarks[LM.R_HIP];
      const lk   = landmarks[LM.L_KN],  rk = landmarks[LM.R_KN];
      const lw   = landmarks[LM.L_WR],  rw = landmarks[LM.R_WR];
      const nose = landmarks[LM.NOSE];

      if (ls && rs && lh && rh && lk && rk && lw && rw && nose &&
          (ls.visibility ?? 0) >= 0.2 && (rs.visibility ?? 0) >= 0.2) {

        Z = _computeZones(landmarks);
        lastZones  = Z.zones;
        lastCx     = Z.sc.cx;
        lastHipY   = Z.sc.hipMidY;
        void lastHipY;

        // Wrist EMA (normalized y)
        const wristMeanY = (lw.y + rw.y) / 2;
        wristEMAy = ema(wristMeanY, wristEMAy, GAME.EMA_WRIST);

        // bothWristsTogether: horizontal spread < shoulderW * TOGETHER_K
        const bothTogether = Math.abs(lw.y - rw.y) < Z.sc.shoulderW * GAME.TOGETHER_K;

        // Wave window timeout check
        if (waveStartT !== null && (now - waveStartT) > GAME.WAVE_MAX_MS) {
          const remaining = GAME.ZONES - nextZone;
          misses += remaining;
          _finalizeWave(now);
        } else {
          _evalActivation(Z.zones, Z.radius, bothTogether, now);
        }
      }
    }

    // Render
    ctx.clearRect(0, 0, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);

    if (Z) {
      const pulse = 0.5 + 0.5 * Math.sin(now / 300);

      // Smoothness flourish (done zones only, if last wave was smooth)
      if (lastWaveSmoothness >= 0.6) {
        const doneZones = Z.zones.filter((_, i) => zoneDone[i]);
        drawSmoothnessFlourish(ctx, doneZones, w, h, lastWaveSmoothness, Z.radius);
      }

      // Zone discs (bottom→top render order, higher zones on top)
      for (const zone of Z.zones) {
        const done   = zoneDone[zone.i];
        const isNext = zone.i === nextZone && !done;
        drawZoneDisc(ctx, zone.x * w, zone.y * h, Z.radius * w, zone.i, done, isNext, pulse);
        drawZoneLabel(ctx, zone.x * w, zone.y * h, Z.radius * w, ZONE_NAMES[zone.i], done, isNext, w);
      }

      // Wrist height marker
      if (wristEMAy !== null) {
        drawWristMarker(ctx, Z.sc.cx, wristEMAy, w, h, Z.radius);
      }
    }

    // Pop effects
    _renderPops(ctx, now);
    _emitHUD(now);
  }

  // ============================================================
  // Zone activation logic
  // ============================================================
  function _evalActivation(zones: ZonePos[], radius: number, bothTogether: boolean, now: number): void {
    // Determine which zone the wrists currently occupy
    let curZone: number | null = null;
    if (wristEMAy !== null) {
      for (const zone of zones) {
        if (Math.abs(wristEMAy - zone.y) < radius * GAME.ACT_HIT_K) {
          curZone = zone.i;
          break;   // zones are ordered; first match = lowest matching zone
        }
      }
    }

    // Only activate if both hands are together
    if (!bothTogether) curZone = null;

    // Step 2: in-order activation
    if (curZone === nextZone && !zoneDone[nextZone]) {
      zoneDone[nextZone] = true;
      zoneT[nextZone]    = now;
      if (nextZone === 0) waveStartT = now;
      greenBusts++;
      hudScore += GAME.PTS_GREEN;
      const zoneIdx = nextZone;
      nextZone++;
      _registerGreen(zoneIdx, now);
      if (nextZone >= GAME.ZONES) {
        overheadReached++;
        playChime();
        _finalizeWave(now);
      }
      return;
    }

    // Step 3: sequence break (wrists jumped past an un-done zone)
    if (curZone !== null && curZone > nextZone && breakArmed) {
      redBusts++;
      hudScore    = Math.max(0, hudScore + GAME.PTS_RED);
      breakArmed  = false;
      _registerRed(now);
    }
    // Re-arm once wrists return to a valid (≤ nextZone) position
    if (curZone !== null && curZone <= nextZone) {
      breakArmed = true;
    }
  }

  // ============================================================
  // finalizeWave
  // ============================================================
  function _finalizeWave(now: number): void {
    // Compute smoothness for this wave
    const gaps: number[] = [];
    for (let i = 1; i < GAME.ZONES; i++) {
      const a = zoneT[i - 1], b = zoneT[i];
      if (a !== null && b !== null && b > a) gaps.push(b - a);
    }
    let smoothness = 0;
    if (gaps.length >= 2) {
      const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      const sd   = Math.sqrt(gaps.reduce((a, b) => a + (b - mean) ** 2, 0) / gaps.length);
      smoothness = clamp(1 - sd / Math.max(mean, 1), 0, 1);
    }
    smoothnessByWave.push(smoothness);
    lastWaveSmoothness = smoothness;

    wave++;

    if (wave >= GAME.WAVES) {
      phase = 'complete';
      return;
    }

    // Reset wave state
    zoneDone   = [false, false, false, false, false];
    zoneT      = [null, null, null, null, null];
    nextZone   = 0;
    waveStartT = null;
    breakArmed = true;
    waveGateLowReached = false;
    waveBannerStartT   = now;

    callbacks.onWaveBanner(true, wave + 1);
    playGo();
    speak('Wave ' + (wave + 1) + '! Drop your arms and start again from the knees.', 'high');

    phase = 'inter_wave';
  }

  // ============================================================
  // Inter-wave phase (wait for wrists to return low + banner time)
  // ============================================================
  function _handleInterWave(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, now: number): void {
    ctx.clearRect(0, 0, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);

    // Draw last zone positions (dimmed) to show the ladder
    if (lastZones && landmarks) {
      try {
        const Z = _computeZones(landmarks);
        lastZones  = Z.zones;
        lastCx     = Z.sc.cx;
        lastHipY   = Z.sc.hipMidY;
        for (const zone of Z.zones) {
          drawZoneDisc(ctx, zone.x * w, zone.y * h, Z.radius * w, zone.i, false, false, 0);
        }
      } catch { }
    }

    _renderPops(ctx, now);
    _emitHUD(now);

    // Check if wrists returned low AND banner has shown long enough
    const bannerDone = (now - waveBannerStartT) >= WAVE_BANNER_MS;

    if (landmarks) {
      const lw = landmarks[LM.L_WR], rw = landmarks[LM.R_WR];
      const lh = landmarks[LM.L_HIP], rh = landmarks[LM.R_HIP];
      if (lw && rw && lh && rh) {
        const wristMeanY = (lw.y + rw.y) / 2;
        wristEMAy = ema(wristMeanY, wristEMAy, GAME.EMA_WRIST);
        const hipMidY = (lh.y + rh.y) / 2;
        if (wristEMAy > hipMidY) waveGateLowReached = true;
      }
    }

    if (bannerDone && waveGateLowReached) {
      callbacks.onWaveBanner(false, wave + 1);
      phase = 'playing';
    }
  }

  // ============================================================
  // Pop effects
  // ============================================================
  function _registerGreen(zoneIdx: number, now: number): void {
    if (lastZones && lastZones[zoneIdx]) {
      const z = lastZones[zoneIdx];
      popEffects.push({ x: z.x * _w, y: z.y * _h, startTime: now, color: GREEN, label: '+' + GAME.PTS_GREEN });
    }
    playGreen(zoneIdx);
  }

  function _registerRed(now: number): void {
    const cx = lastCx * _w;
    const wY = wristEMAy !== null ? wristEMAy * _h : _h * 0.4;
    popEffects.push({ x: cx, y: wY, startTime: now, color: RED, label: 'BREAK!' });
    playRed();
  }

  function _renderPops(ctx: CanvasRenderingContext2D, now: number): void {
    const POP_DURATION = 600;
    const alive: PopEffect[] = [];
    for (const pop of popEffects) {
      const age = now - pop.startTime;
      if (age >= POP_DURATION) continue;
      const progress = age / POP_DURATION;
      drawBallPop(ctx, pop.x, pop.y, progress, pop.color);
      drawScoreLabel(ctx, pop.x, pop.y, progress, pop.label, pop.color);
      alive.push(pop);
    }
    popEffects = alive;
  }

  // ============================================================
  // HUD update
  // ============================================================
  function _emitHUD(now: number): void {
    const remaining = tStart !== null
      ? Math.max(0, GAME.DURATION_S - (now - tStart) / 1000)
      : 0;
    callbacks.onHUDUpdate({ wave, greenBusts, redBusts, hudScore, remaining });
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

    const elapsed = tStart ? (performance.now() - tStart) / 1000 : 0;
    speak('Well done! Your body wave results are ready.');

    const byw = smoothnessByWave;
    const avg = byw.length > 0 ? byw.reduce((a, b) => a + b, 0) / byw.length : 0;

    const rawData: RawGameData = {
      testId:           'KS5',
      greenBusts,
      redBusts,
      misses,
      waves:            3,
      avgSmoothness:    avg,
      smoothnessByWave: [...byw],
      overheadReached,
      elapsed:          elapsed || 0,
    };

    callbacks.onComplete(rawData);
  }

  return {
    start(calData: CalibrationData): void {
      void calData;

      running  = true;
      phase    = 'countdown';

      wave        = 0;
      nextZone    = 0;
      zoneDone    = [false, false, false, false, false];
      zoneT       = [null, null, null, null, null];
      waveStartT  = null;
      breakArmed  = true;

      greenBusts  = 0;
      redBusts    = 0;
      misses      = 0;
      hudScore    = 0;

      smoothnessByWave   = [];
      overheadReached    = 0;
      lastWaveSmoothness = 0;

      wristEMAy = null;
      tStart    = null;   // set when countdown ends

      waveGateLowReached = false;
      waveBannerStartT   = 0;

      countdownStart = performance.now();
      lastCountTick  = -1;

      isPoseLost   = false;
      lastPoseTime = performance.now();
      popEffects   = [];
      lastZones    = null;
      _w = 0; _h = 0;

      speak('Get ready! Sweep both arms up through the five zones in order.', 'high');
      callbacks.startDetectionLoop(_onFrame);
    },

    stop(): void {
      running = false;
      callbacks.stopDetectionLoop();
    },
  };
}
