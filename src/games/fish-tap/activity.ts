// activity.ts — NN6 Fish Tap game engine
// Direct port of activity.js — DOM coupling replaced with callbacks.
//
// Canvas coordinate system: CSS transform scaleX(-1) mirrors the canvas.
// Fish positions stored in CANVAS coords. Landmarks use raw lm.x * w for canvas coords.
// Fish swim: high canvas x → low canvas x (appears left→right on screen).
//
// Window schedule (spec §NN6):
//   W1 (0-10s):  1 fish/s  · 1.0 pt/tap · max 10
//   W2 (10-20s): 2 fish/s  · 1.5 pt/tap · max 20
//   W3 (20-30s): 3 fish/s  · 2.0 pt/tap · max 30   Total max = 100

import type { NormalizedLandmark, CalibrationData, RawGameData, HUDState, FrameCallback, Fish, PopEffect } from './types';
import { drawSkeleton, drawFish, drawHandGlow } from './ui';
import { playFishPop, playWindowChime, playCompleteChime, playCountdownTick, speak, cancelAllSpeech } from './audio';

const GAME_DURATION     = 30000;
const W1_END            = 10000;
const W2_END            = 20000;
const SPAWN_TAIL_BUFFER = 2500;

void SPAWN_TAIL_BUFFER; // used in original for comment reference only

const WINDOW_SCHEDULE: Record<number, { spawnInterval: number; pointsPerTap: number; maxFish: number }> = {
  1: { spawnInterval: 750,  pointsPerTap: 1.0, maxFish: 10 },
  2: { spawnInterval: 375,  pointsPerTap: 1.5, maxFish: 20 },
  3: { spawnInterval: 250,  pointsPerTap: 2.0, maxFish: 30 },
};

const FISH_RADIUS    = 36;
const CROSS_SECONDS: Record<number, number> = { 1: 2.2, 2: 1.7, 3: 1.3 };
const MAX_FRAME_DT   = 0.25;
const TAP_RADIUS     = 50;
const POSE_LOST_MS   = 3000;

export interface ActivityCallbacks {
  startDetectionLoop: (cb: FrameCallback) => void;
  stopDetectionLoop:  () => void;
  onHUDUpdate:   (state: HUDState) => void;
  onPoseLost:    (lost: boolean) => void;
  onComplete:    (rawData: RawGameData) => void;
}

export interface ActivityEngine {
  // ADDED 2026-07-07: `level` (1..4) sets the speed. speedMult = level/4 → L4 = current speed.
  startGame: (calData: CalibrationData, level: number) => void;
  stop:      () => void;
}

function guardNaN(val: number, fallback: number): number {
  return (isNaN(val) || !isFinite(val)) ? fallback : val;
}

export function createActivityEngine(callbacks: ActivityCallbacks): ActivityEngine {
  let running     = false;
  let startTime   = 0;
  let gameWindow  = 1;
  // ADDED 2026-07-07: user-selected speed level (1..4) + its multiplier (level/4). L4 = current speed.
  let selectedLevel = 4;
  let speedMult     = 1;
  let w2Started   = false;
  let w3Started   = false;
  let forceSpawnNow = true;

  let w1Taps = 0, w2Taps = 0, w3Taps = 0;
  let w1Points = 0, w2Points = 0, w3Points = 0;
  let hits = 0, misses = 0;
  let missW1 = 0, missW2 = 0, missW3 = 0;

  let activeFish: Fish[]      = [];
  let popEffects: PopEffect[] = [];
  let nextFishId      = 0;
  let lastSpawnTime   = 0;
  let lastFishUpdate  = 0;
  let spawnedW1 = 0, spawnedW2 = 0, spawnedW3 = 0;

  let isPoseLost        = false;
  let lastPoseTime      = 0;
  let lastCountdownTick = -1;
  let lastWindowAlerted = 0;

  function _count(): number {
    return gameWindow === 1 ? spawnedW1 : gameWindow === 2 ? spawnedW2 : spawnedW3;
  }

  function _spawnOneFish(w: number, h: number): void {
    const cx  = w + FISH_RADIUS;
    const cy  = h * 0.18 + Math.random() * h * 0.64;
    // BACKUP 2026-07-07: was `const spd = (w + FISH_RADIUS) / CROSS_SECONDS[gameWindow];`
    // Reason: manager felt the speed was too high; that speed is now Level 4. speedMult=level/4 scales
    // fish velocity (L1 0.25× … L4 1×). Same fish spawn at every level. Rollback: drop `* speedMult`.
    const spd = ((w + FISH_RADIUS) / CROSS_SECONDS[gameWindow]) * speedMult;

    activeFish.push({
      id: nextFishId++, cx, cy,
      radius: FISH_RADIUS,
      tapped: false, alpha: 1, fadeStart: 0,
      window: gameWindow, speed: spd,
    });

    if (gameWindow === 1) spawnedW1++;
    else if (gameWindow === 2) spawnedW2++;
    else spawnedW3++;
  }

  function _spawnFish(now: number, w: number, h: number): void {
    const sched = WINDOW_SCHEDULE[gameWindow];

    if (forceSpawnNow) {
      forceSpawnNow = false;
      if (_count() >= sched.maxFish) return;
      lastSpawnTime = now;
      _spawnOneFish(w, h);
    }

    while (_count() < sched.maxFish && (now - lastSpawnTime) >= sched.spawnInterval) {
      lastSpawnTime += sched.spawnInterval;
      _spawnOneFish(w, h);
    }
  }

  function _getHandPoints(landmarks: NormalizedLandmark[] | null, w: number, h: number): Array<{ x: number; y: number; active: boolean }> {
    if (!landmarks) return [];
    const pts: Array<{ x: number; y: number; active: boolean }> = [];
    for (const idx of [15, 16, 19, 20]) {
      const lm = landmarks[idx];
      if (lm && (lm.visibility ?? 0) >= 0.15) {
        pts.push({ x: lm.x * w, y: lm.y * h, active: false });
      }
    }
    return pts;
  }

  function _updateFish(now: number, handPoints: Array<{ x: number; y: number; active: boolean }>): void {
    let dt = (now - lastFishUpdate) / 1000;
    lastFishUpdate = now;
    if (dt > MAX_FRAME_DT) dt = MAX_FRAME_DT;
    if (dt < 0) dt = 0;

    const toRemove: number[] = [];

    for (const fish of activeFish) {
      if (fish.tapped) {
        const age  = now - fish.fadeStart;
        fish.alpha = Math.max(0, 1 - age / 350);
        if (fish.alpha <= 0) toRemove.push(fish.id);
        continue;
      }

      fish.cx -= fish.speed * dt;

      if (fish.cx < -(fish.radius * 2)) {
        misses++;
        if (fish.window === 1) missW1++;
        else if (fish.window === 2) missW2++;
        else missW3++;
        toRemove.push(fish.id);
        continue;
      }

      for (const pt of handPoints) {
        const dx   = pt.x - fish.cx;
        const dy   = pt.y - fish.cy;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist < fish.radius + TAP_RADIUS) {
          fish.tapped    = true;
          fish.fadeStart = now;
          pt.active      = true;

          const pts = WINDOW_SCHEDULE[fish.window].pointsPerTap;
          _registerTap(fish.window, pts);
          popEffects.push({ cx: fish.cx, cy: fish.cy, radius: fish.radius, startTime: now });
          playFishPop();
          break;
        }
      }
    }

    if (toRemove.length > 0) {
      const rm = new Set(toRemove);
      activeFish = activeFish.filter(f => !rm.has(f.id));
    }
  }

  function _registerTap(win: number, pts: number): void {
    hits++;
    if (win === 1) { w1Taps++; w1Points = guardNaN(w1Points + pts, w1Points); }
    else if (win === 2) { w2Taps++; w2Points = guardNaN(w2Points + pts, w2Points); }
    else { w3Taps++; w3Points = guardNaN(w3Points + pts, w3Points); }
  }

  function _computeTotalPoints(): number {
    const raw = w1Points + w2Points + w3Points;
    return guardNaN(Math.max(0, Math.min(100, raw)), 0);
  }

  function _drawPopEffects(ctx: CanvasRenderingContext2D, now: number): void {
    const alive: PopEffect[] = [];
    for (const pop of popEffects) {
      const age      = now - pop.startTime;
      const duration = 450;
      if (age >= duration) continue;

      const progress = age / duration;
      const r        = pop.radius + progress * pop.radius * 1.8;
      const alpha    = (1 - progress) * 0.9;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#00E5CC';
      ctx.lineWidth   = 3;
      ctx.beginPath();
      ctx.arc(pop.cx, pop.cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      alive.push(pop);
    }
    popEffects = alive;
  }

  function _endGame(elapsed: number): void {
    running = false;
    callbacks.stopDetectionLoop();
    cancelAllSpeech();
    playCompleteChime();

    const totalPoints = _computeTotalPoints();

    for (const fish of activeFish) {
      if (!fish.tapped) {
        misses++;
        if (fish.window === 1) missW1++;
        else if (fish.window === 2) missW2++;
        else missW3++;
      }
    }
    activeFish = [];

    const rawData: RawGameData = {
      testId: 'NN6',
      // BACKUP 2026-07-07: was hard-coded `level: 1`. Now the user-selected speed level.
      level: selectedLevel,
      w1Taps, w2Taps, w3Taps,
      spawnedW1, spawnedW2, spawnedW3,
      w1Points:  guardNaN(Math.round(w1Points * 10) / 10, 0),
      w2Points:  guardNaN(Math.round(w2Points * 10) / 10, 0),
      w3Points:  guardNaN(Math.round(w3Points * 10) / 10, 0),
      sharkPenalties: 0,
      totalPoints: guardNaN(Math.round(totalPoints * 10) / 10, 0),
      hits, misses, missW1, missW2, missW3,
      elapsed: Math.round(elapsed),
    };

    speak('Well done! Your results are ready.');
    callbacks.onComplete(rawData);
  }

  function _onFrame(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (!running) return;

    const now       = performance.now();
    const elapsed   = now - startTime;
    const remaining = Math.max(0, GAME_DURATION - elapsed);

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

    if (elapsed >= W1_END && !w2Started) {
      w2Started = true; gameWindow = 2; lastSpawnTime = now; forceSpawnNow = true;
      if (lastWindowAlerted !== 2) {
        lastWindowAlerted = 2; playWindowChime(); speak('Wave 2 — fish are faster!');
      }
    }
    if (elapsed >= W2_END && !w3Started) {
      w3Started = true; gameWindow = 3; lastSpawnTime = now; forceSpawnNow = true;
      if (lastWindowAlerted !== 3) {
        lastWindowAlerted = 3; playWindowChime(); speak('Final wave — give it everything!');
      }
    }

    if (elapsed >= GAME_DURATION) { _endGame(elapsed); return; }

    const secsLeft = Math.ceil(remaining / 1000);
    if (secsLeft <= 5 && secsLeft !== lastCountdownTick && secsLeft > 0) {
      lastCountdownTick = secsLeft;
      playCountdownTick();
    }

    if (!isPoseLost) _spawnFish(now, w, h);

    const handPoints = _getHandPoints(landmarks, w, h);
    _updateFish(now, handPoints);

    ctx.clearRect(0, 0, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);
    for (const fish of activeFish) {
      if (fish.alpha > 0) drawFish(ctx, fish.cx, fish.cy, fish.radius, fish.alpha);
    }
    _drawPopEffects(ctx, now);
    for (const pt of handPoints) drawHandGlow(ctx, pt.x, pt.y, pt.active);

    callbacks.onHUDUpdate({
      totalPoints: _computeTotalPoints(),
      remaining:   remaining / 1000,
      gameWindow,
      hits,
    });
  }

  return {
    startGame(calData: CalibrationData, level: number): void {
      void calData;
      // ADDED 2026-07-07: apply the chosen speed level (1..4). speedMult = level/4 (L4 = current speed).
      selectedLevel = Math.min(4, Math.max(1, Math.round(level || 4)));
      speedMult     = selectedLevel / 4;
      running     = true;
      startTime   = performance.now();
      gameWindow  = 1;
      w2Started   = false; w3Started = false; forceSpawnNow = true;
      w1Taps = w2Taps = w3Taps = 0;
      w1Points = w2Points = w3Points = 0;
      hits = misses = 0; missW1 = missW2 = missW3 = 0;
      activeFish = []; popEffects = [];
      nextFishId = 0;
      lastSpawnTime   = performance.now();
      lastFishUpdate  = performance.now();
      spawnedW1 = spawnedW2 = spawnedW3 = 0;
      isPoseLost = false; lastPoseTime = performance.now();
      lastCountdownTick = -1; lastWindowAlerted = 0;

      speak('Go! Tap the fish with your hands!', 'high');
      callbacks.startDetectionLoop(_onFrame);
    },

    stop(): void {
      running = false;
      callbacks.stopDetectionLoop();
    },
  };
}
