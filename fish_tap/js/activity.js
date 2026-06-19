// activity.js — NN6 Fish Tap game engine
//
// Canvas coordinate system: CSS transform scaleX(-1) mirrors the canvas.
// Fish positions stored in CANVAS coords. Landmarks use raw lm.x * w for
// canvas coords (CSS mirror handles visual display).
//
// Fish swim: high canvas x → low canvas x (appears left→right on screen).
//
// Window schedule (spec §NN6):
//   W1 (0-10s):  1 fish/s  · 1.0 pt/tap · max 10
//   W2 (10-20s): 2 fish/s  · 1.5 pt/tap · max 30
//   W3 (20-30s): 3 fish/s  · 2.0 pt/tap · max 60   Total max = 100

import { DEBUG_CONFIG, debugLog, debugWarn, guardNaN } from './debug.js';
import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import { drawSkeleton, drawFish, drawHandGlow } from './ui.js';
import { playFishPop, playWindowChime, playCompleteChime, playCountdownTick, speak, cancelAllSpeech } from './audio.js';
import { onActivityComplete } from './app.js';

// ============================================================
// Constants
// ============================================================
const GAME_DURATION = 30000;  // ms
const W1_END        = 10000;
const W2_END        = 20000;

const SPAWN_TAIL_BUFFER = 2500; // ms reserved at the end of each window so the last fish is tappable
const WINDOW_SCHEDULE = {
  1: { spawnInterval: 750, pointsPerTap: 1.0, maxFish: 10 }, // (10000-2500)/10
  2: { spawnInterval: 375, pointsPerTap: 1.5, maxFish: 20 }, // (10000-2500)/20
  3: { spawnInterval: 250, pointsPerTap: 2.0, maxFish: 30 }  // (10000-2500)/30
};

const FISH_RADIUS   = 36;   // canvas px
const CROSS_SECONDS = { 1: 2.2, 2: 1.7, 3: 1.3 }; // seconds for a fish to cross the screen, per window
const MAX_FRAME_DT  = 0.25;                         // clamp (s): cap movement after a stall/tab-switch so fish never teleport
const TAP_RADIUS    = 50;   // extra touch reach beyond fish radius
const POSE_LOST_MS = 3000; // ms before warning triggers

// ============================================================
// State
// ============================================================
let running    = false;
let startTime  = 0;
let gameWindow = 1;
let w2Started  = false;
let w3Started  = false;
let forceSpawnNow = true;   // fire a spawn immediately at the start of each window

let w1Taps = 0, w2Taps = 0, w3Taps = 0;
let w1Points = 0, w2Points = 0, w3Points = 0;
let sharkPenalties = 0;
let hits = 0, misses = 0;
let missW1 = 0, missW2 = 0, missW3 = 0;

let activeFish  = [];
let popEffects  = [];
let nextFishId  = 0;
let lastSpawnTime = 0;
let lastFishUpdate = 0;   // performance.now() of the previous fish-movement update (for dt)
let spawnedW1 = 0, spawnedW2 = 0, spawnedW3 = 0;

let isPoseLost  = false;
let lastPoseTime = 0;
let lastCountdownTick = -1;
let lastWindowAlerted = 0;

// ============================================================
// Entry point
// ============================================================
export function startActivity() {
  debugLog('GAME', 'Starting Fish Tap NN6');

  running    = true;
  startTime  = performance.now();
  gameWindow = 1;
  w2Started  = false;
  w3Started  = false;
  forceSpawnNow = true;

  w1Taps = w2Taps = w3Taps = 0;
  w1Points = w2Points = w3Points = 0;
  sharkPenalties = 0;
  hits = misses = 0;
  missW1 = missW2 = missW3 = 0;

  activeFish = [];
  popEffects = [];
  nextFishId = 0;
  lastSpawnTime = performance.now();
  lastFishUpdate = performance.now();
  spawnedW1 = spawnedW2 = spawnedW3 = 0;

  isPoseLost = false;
  lastPoseTime = performance.now();
  lastCountdownTick = -1;
  lastWindowAlerted = 0;

  document.getElementById('calibration-overlay').classList.add('hidden');
  document.getElementById('activity-hud').classList.remove('hidden');
  document.getElementById('pose-lost').classList.add('hidden');

  updateHUDEl(0, 30, 1, 0);
  speak('Go! Tap the fish with your hands!', 'high');
  startDetectionLoop(onGameFrame);
}

export function stopActivity() {
  running = false;
  stopDetectionLoop();
}

// Allow manual early completion (Complete button)
export function forceComplete() {
  if (!running) return;
  endGame(performance.now() - startTime);
}

// ============================================================
// Per-frame callback
// ============================================================
function onGameFrame(landmarks, ctx, w, h) {
  if (!running) return;

  const now       = performance.now();
  const elapsed   = now - startTime;
  const remaining = Math.max(0, GAME_DURATION - elapsed);

  // Pose lost detection
  if (landmarks) {
    lastPoseTime = now;
    if (isPoseLost) {
      isPoseLost = false;
      document.getElementById('pose-lost').classList.add('hidden');
      debugLog('POSE', 'Recovered');
    }
  } else {
    if (!isPoseLost && (now - lastPoseTime) >= POSE_LOST_MS) {
      isPoseLost = true;
      document.getElementById('pose-lost').classList.remove('hidden');
      debugWarn('POSE', 'Lost — pausing fish scoring');
    }
  }

  // Window transitions — use <= with guard flags (never === which can miss a tick)
  if (elapsed >= W1_END && !w2Started) {
    w2Started  = true;
    gameWindow = 2;
    lastSpawnTime = now;
    forceSpawnNow = true;
    debugLog('GAME', 'Window 2 start');
    if (lastWindowAlerted !== 2) {
      lastWindowAlerted = 2;
      playWindowChime();
      speak('Level 2 — fish are faster!');
    }
  }
  if (elapsed >= W2_END && !w3Started) {
    w3Started  = true;
    gameWindow = 3;
    lastSpawnTime = now;
    forceSpawnNow = true;
    debugLog('GAME', 'Window 3 start');
    if (lastWindowAlerted !== 3) {
      lastWindowAlerted = 3;
      playWindowChime();
      speak('Final level — give it everything!');
    }
  }

  // Game complete
  if (elapsed >= GAME_DURATION) {
    endGame(elapsed);
    return;
  }

  // Countdown ticks (5, 4, 3, 2, 1)
  const secsLeft = Math.ceil(remaining / 1000);
  if (secsLeft <= 5 && secsLeft !== lastCountdownTick && secsLeft > 0) {
    lastCountdownTick = secsLeft;
    playCountdownTick();
  }

  // Spawn fish — only when pose is available
  if (!isPoseLost) spawnFish(now, w, h);

  // Update fish + tap detection
  const handPoints = getHandPoints(landmarks, w, h);
  updateFish(now, handPoints);

  // Render
  ctx.clearRect(0, 0, w, h);

  if (landmarks) drawSkeleton(landmarks, ctx, w, h);

  for (const fish of activeFish) {
    if (fish.alpha > 0) drawFish(ctx, fish.cx, fish.cy, fish.radius, fish.alpha);
  }

  drawPopEffects(ctx, now);

  for (const pt of handPoints) drawHandGlow(ctx, pt.x, pt.y, pt.active);

  // HUD update
  updateHUDEl(computeTotalPoints(), remaining / 1000, gameWindow, hits);
}

// ============================================================
// Hand positions in canvas coords
// Wrists: 15 (L), 16 (R) | Index tips: 19 (L), 20 (R)
// Canvas x = lm.x * w  (CSS scaleX(-1) mirrors to screen)
// ============================================================
function getHandPoints(landmarks, w, h) {
  if (!landmarks) return [];
  const pts = [];
  for (const idx of [15, 16, 19, 20]) {
    const lm = landmarks[idx];
    if (lm && (lm.visibility ?? 0) >= 0.15) {
      pts.push({ x: lm.x * w, y: lm.y * h, active: false });
    }
  }
  return pts;
}

// ============================================================
// Fish spawning
// Fish enter from canvas-right (screen-left) and move canvas-left (screen-right)
// ============================================================
// Create exactly one fish for the current window and bump that window's spawned counter.
function _spawnOneFish(w, h) {
  const cx  = w + FISH_RADIUS;
  const cy  = h * 0.18 + Math.random() * h * 0.64;
  const spd = (w + FISH_RADIUS) / CROSS_SECONDS[gameWindow];   // px/second (frame-rate independent)

  activeFish.push({
    id:        nextFishId++,
    cx,
    cy,
    radius:    FISH_RADIUS,
    tapped:    false,
    alpha:     1,
    fadeStart: 0,
    window:    gameWindow,
    speed:     spd
  });

  if (gameWindow === 1) spawnedW1++;
  else if (gameWindow === 2) spawnedW2++;
  else spawnedW3++;

  if (DEBUG_CONFIG.logSpawn) {
    debugLog('SPAWN', `W${gameWindow} fish#${nextFishId - 1} speed=${spd.toFixed(1)}px/s`);
  }
}

function spawnFish(now, w, h) {
  const sched = WINDOW_SCHEDULE[gameWindow];
  const count = () => (gameWindow === 1 ? spawnedW1 : gameWindow === 2 ? spawnedW2 : spawnedW3);

  // First fish of each window: spawn immediately and anchor the cadence clock to now.
  if (forceSpawnNow) {
    forceSpawnNow = false;
    if (count() >= sched.maxFish) return;
    lastSpawnTime = now;
    _spawnOneFish(w, h);
  }

  // Catch-up: spawn every fish whose scheduled slot has arrived, preserving cadence by advancing
  // lastSpawnTime ONE interval per spawn (never to `now`). A slow/stalled frame can spawn several at
  // once to get back on schedule. Always bounded by maxFish — never over-spawns.
  while (count() < sched.maxFish && (now - lastSpawnTime) >= sched.spawnInterval) {
    lastSpawnTime += sched.spawnInterval;
    _spawnOneFish(w, h);
  }
}

// ============================================================
// Fish update — move, check taps, count misses
// ============================================================
function updateFish(now, handPoints) {
  let dt = (now - lastFishUpdate) / 1000;      // seconds since previous update
  lastFishUpdate = now;
  if (dt > MAX_FRAME_DT) dt = MAX_FRAME_DT;     // stall/tab-switch guard — prevents teleport
  if (dt < 0) dt = 0;

  const toRemove = [];

  for (const fish of activeFish) {
    if (fish.tapped) {
      const age  = now - fish.fadeStart;
      fish.alpha = Math.max(0, 1 - age / 350);
      if (fish.alpha <= 0) toRemove.push(fish.id);
      continue;
    }

    // Move leftward in canvas
    fish.cx -= fish.speed * dt;       // per second × elapsed time (frame-rate independent)

    // Exited left edge of canvas (swum off-screen right)
    if (fish.cx < -(fish.radius * 2)) {
      misses++;
      if (fish.window === 1) missW1++;
      else if (fish.window === 2) missW2++;
      else missW3++;
      toRemove.push(fish.id);
      continue;
    }

    // Check every hand point — first collision wins
    for (const pt of handPoints) {
      const dx   = pt.x - fish.cx;
      const dy   = pt.y - fish.cy;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < fish.radius + TAP_RADIUS) {
        fish.tapped    = true;
        fish.fadeStart = now;
        pt.active      = true;

        // Score for the window this fish spawned in (not current window)
        const pts = WINDOW_SCHEDULE[fish.window].pointsPerTap;
        registerTap(fish.window, pts);
        popEffects.push({ cx: fish.cx, cy: fish.cy, radius: fish.radius, startTime: now });
        playFishPop();

        if (DEBUG_CONFIG.logTap) {
          debugLog('TAP', `Fish#${fish.id} W${fish.window} +${pts}pts dist=${dist.toFixed(0)}`);
        }
        break;
      }
    }
  }

  if (toRemove.length > 0) {
    const rm = new Set(toRemove);
    activeFish = activeFish.filter(f => !rm.has(f.id));
  }
}

function registerTap(win, pts) {
  hits++;
  if (win === 1) { w1Taps++; w1Points = guardNaN(w1Points + pts, w1Points, 'w1Pts'); }
  else if (win === 2) { w2Taps++; w2Points = guardNaN(w2Points + pts, w2Points, 'w2Pts'); }
  else { w3Taps++; w3Points = guardNaN(w3Points + pts, w3Points, 'w3Pts'); }
}

function computeTotalPoints() {
  const raw = w1Points + w2Points + w3Points - sharkPenalties;
  return guardNaN(Math.max(0, Math.min(100, raw)), 0, 'totalPoints');
}

// ============================================================
// Pop animations
// ============================================================
function drawPopEffects(ctx, now) {
  const alive = [];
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

// ============================================================
// HUD update
// ============================================================
function updateHUDEl(totalPoints, remaining, window, tapCount) {
  const timerEl  = document.getElementById('hud-timer');
  const scoreEl  = document.getElementById('hud-score');
  const windowEl = document.getElementById('hud-window');
  const tapsEl   = document.getElementById('hud-taps');

  if (timerEl)  timerEl.textContent  = Math.ceil(Math.max(0, remaining));
  if (scoreEl)  scoreEl.textContent  = Math.round(totalPoints);
  if (windowEl) windowEl.textContent = 'W' + window;
  if (tapsEl)   tapsEl.textContent   = tapCount;
}

// ============================================================
// Game end
// ============================================================
function endGame(elapsed) {
  running = false;
  stopDetectionLoop();
  cancelAllSpeech();
  playCompleteChime();

  document.getElementById('activity-hud').classList.add('hidden');
  document.getElementById('pose-lost').classList.add('hidden');

  const totalPoints = computeTotalPoints();

  // Reconciliation: any fish still on screen and untapped when time ran out counts as a miss, so that
  // hits + misses always equals the number of fish shown (spawned). Tapped fish that are still fading
  // out were already counted as hits and are skipped. With Fix A this loop normally adds 0.
  for (const fish of activeFish) {
    if (!fish.tapped) {
      misses++;
      if (fish.window === 1) missW1++;
      else if (fish.window === 2) missW2++;
      else missW3++;
    }
  }
  activeFish = [];

  // Hard invariant check (debug log only — must never fire after the two fixes).
  const _shown = spawnedW1 + spawnedW2 + spawnedW3;
  if (hits + misses !== _shown) {
    debugWarn('GAME', `Reconciliation mismatch: hits(${hits}) + misses(${misses}) != shown(${_shown})`);
  }

  const rawData = {
    testId:         'NN6',
    level:          1,
    w1Taps,
    w2Taps,
    w3Taps,
    spawnedW1,
    spawnedW2,
    spawnedW3,
    w1Points:       guardNaN(Math.round(w1Points * 10) / 10, 0, 'w1Pts_final'),
    w2Points:       guardNaN(Math.round(w2Points * 10) / 10, 0, 'w2Pts_final'),
    w3Points:       guardNaN(Math.round(w3Points * 10) / 10, 0, 'w3Pts_final'),
    sharkPenalties: 0,
    totalPoints:    guardNaN(Math.round(totalPoints * 10) / 10, 0, 'total_final'),
    hits,
    misses,
    missW1,
    missW2,
    missW3,
    elapsed:        Math.round(elapsed)
  };

  debugLog('GAME', '=== GAME COMPLETE ===', rawData);
  speak('Well done! Your results are ready.');
  onActivityComplete(rawData);
}
