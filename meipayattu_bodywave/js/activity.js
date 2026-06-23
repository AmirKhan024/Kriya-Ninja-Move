// activity.js — KS5 Meipayattu wave engine
//
// 3 waves × 5 zones = 15 green ceiling.
// Zones ordered KNEE→HIP→CHEST→SHOULDER→OVERHEAD (bottom→top, largest y → smallest y).
// Policy: CSS scaleX(-1) on canvas; draw raw lm.x * w (no JS flip).

import { debugLog, debugWarn } from './debug.js';
import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import { calibrationData } from './calibration.js';
import {
  drawSkeleton, drawZoneDisc, drawZoneLabel, drawWristMarker,
  drawBallPop, drawScoreLabel, drawCalibrationInstruction,
  drawSmoothnessFlourish, drawCountdown, updateWavePips
} from './ui.js';
import {
  playGreen, playRed, playGo, playChime,
  playCompleteChime, playCountdownTick, speak, cancelAllSpeech
} from './audio.js';
import { onActivityComplete } from './app.js';

// ============================================================
// Landmark indices
// ============================================================
const LM = {
  NOSE:0, L_SH:11, R_SH:12, L_EL:13, R_EL:14, L_WR:15, R_WR:16,
  L_HIP:23, R_HIP:24, L_KN:25, R_KN:26, L_ANK:27, R_ANK:28
};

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
const MAX_GREEN = 15;

const ZONE_NAMES = ['KNEE', 'HIP', 'CHEST', 'SHOULDER', 'OVERHEAD'];
const POSE_LOST_MS     = 3000;
const WAVE_BANNER_MS   = 2000;   // banner shown for at least this long
const COUNTDOWN_TOTAL  = 3;      // 3-2-1 countdown before first wave

// ============================================================
// Math helpers
// ============================================================
const ema   = (val, prev, alpha) => (prev == null ? val : alpha * val + (1 - alpha) * prev);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const midY  = (a, b) => (a.y + b.y) / 2;
const midX  = (a, b) => (a.x + b.x) / 2;

// ============================================================
// State
// ============================================================
const S = {
  running:  false,
  phase:    'idle',      // 'countdown' | 'playing' | 'inter_wave' | 'complete'

  // Wave state
  wave:       0,         // current wave index (0, 1, 2)
  nextZone:   0,         // next zone index to activate (0..4)
  zoneDone:   [false, false, false, false, false],
  zoneT:      [null, null, null, null, null],
  waveStartT: null,
  breakArmed: true,

  // Scores
  greenBusts: 0,
  redBusts:   0,
  misses:     0,
  hudScore:   0,

  // Smoothness
  smoothnessByWave: [],
  overheadReached:  0,
  lastWaveSmoothness: 0,   // for flourish display

  // Wrist EMA (in normalized space)
  wristEMAy: null,

  // Timer
  tStart:    null,

  // Inter-wave gate
  waveGateLowReached: false,
  waveBannerStartT:   null,

  // Countdown
  countdownStart: null,
  lastCountTick:  -1,

  // Pose lost
  isPoseLost:   false,
  lastPoseTime: 0,

  // Pop effects
  popEffects: [],

  // Last frame zones (for render)
  lastZones:  null,
  lastCx:     0.5,
  lastRadius: 0.08,
  lastHipY:   0.6,
};

// ============================================================
// Public API
// ============================================================
export function startActivity() {
  debugLog('GAME', 'KS5 Meipayattu starting');

  S.running  = true;
  S.phase    = 'countdown';

  S.wave       = 0;
  S.nextZone   = 0;
  S.zoneDone   = [false, false, false, false, false];
  S.zoneT      = [null, null, null, null, null];
  S.waveStartT = null;
  S.breakArmed = true;

  S.greenBusts = 0;
  S.redBusts   = 0;
  S.misses     = 0;
  S.hudScore   = 0;

  S.smoothnessByWave     = [];
  S.overheadReached      = 0;
  S.lastWaveSmoothness   = 0;

  S.wristEMAy = null;
  S.tStart    = null;   // set when countdown ends

  S.waveGateLowReached = false;
  S.waveBannerStartT   = null;

  S.countdownStart = performance.now();
  S.lastCountTick  = -1;

  S.isPoseLost   = false;
  S.lastPoseTime = performance.now();
  S.popEffects   = [];
  S.lastZones    = null;

  document.getElementById('calibration-overlay').classList.add('hidden');
  document.getElementById('activity-hud').classList.add('hidden');   // show after countdown
  document.getElementById('pose-lost').classList.add('hidden');
  document.getElementById('wave-banner').classList.add('hidden');

  speak('Get ready! Sweep both arms up through the five zones in order.', 'high');
  startDetectionLoop(_onFrame);
}

export function stopActivity() {
  S.running = false;
  stopDetectionLoop();
}

export function forceComplete() {
  if (!S.running) return;
  _endGame();
}

// ============================================================
// Per-frame callback
// ============================================================
function _onFrame(landmarks, ctx, w, h) {
  if (!S.running) return;

  const now = performance.now();

  // Pose-lost tracking (only during playing/inter_wave)
  if (S.phase === 'playing' || S.phase === 'inter_wave') {
    if (landmarks) {
      S.lastPoseTime = now;
      if (S.isPoseLost) {
        S.isPoseLost = false;
        document.getElementById('pose-lost').classList.add('hidden');
      }
    } else {
      if (!S.isPoseLost && (now - S.lastPoseTime) >= POSE_LOST_MS) {
        S.isPoseLost = true;
        document.getElementById('pose-lost').classList.remove('hidden');
        debugWarn('POSE', 'Lost');
      }
    }
  }

  switch (S.phase) {
    case 'countdown':  _handleCountdown(landmarks, ctx, w, h, now); break;
    case 'playing':    _handlePlaying(landmarks, ctx, w, h, now);   break;
    case 'inter_wave': _handleInterWave(landmarks, ctx, w, h, now); break;
    case 'complete':   _endGame(); break;
  }
}

// ============================================================
// Countdown phase (3-2-1 → Go)
// ============================================================
function _handleCountdown(landmarks, ctx, w, h, now) {
  ctx.clearRect(0, 0, w, h);
  if (landmarks) drawSkeleton(landmarks, ctx, w, h);

  const elapsed = (now - S.countdownStart) / 1000;
  const remaining = COUNTDOWN_TOTAL - elapsed;

  if (remaining > 0) {
    const dispNum = Math.ceil(remaining);
    // Tick sound once per integer second
    if (dispNum !== S.lastCountTick) {
      S.lastCountTick = dispNum;
      playCountdownTick();
    }
    drawCountdown(ctx, w, h, dispNum);
  } else {
    // Countdown done — start playing
    S.phase  = 'playing';
    S.tStart = now;
    document.getElementById('activity-hud').classList.remove('hidden');
    playGo();
    speak('Go! Sweep both hands up from knee to overhead!', 'high');
    _updateHUD(now);
  }
}

// ============================================================
// Body scale (live per-frame)
// ============================================================
function _bodyScale(lm) {
  const ls = lm[LM.L_SH], rs = lm[LM.R_SH];
  const lh = lm[LM.L_HIP], rh = lm[LM.R_HIP];
  const lk = lm[LM.L_KN],  rk = lm[LM.R_KN];
  const nose = lm[LM.NOSE];
  const shoulderW   = Math.abs(rs.x - ls.x);
  const cx          = midX(ls, rs);
  const hipMidY     = midY(lh, rh);
  const shoulderMidY = midY(ls, rs);
  const kneeMidY    = midY(lk, rk);
  const noseY       = nose.y;
  return { shoulderW, cx, hipMidY, shoulderMidY, kneeMidY, noseY };
}

// Zone positions (normalized, recomputed every frame from live landmarks)
function _computeZones(lm) {
  const sc     = _bodyScale(lm);
  const radius = sc.shoulderW * GAME.BALL_RADIUS_K;
  const riseAbove = sc.shoulderW * GAME.OVERHEAD_RISE_K;
  const zones = [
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
function _handlePlaying(landmarks, ctx, w, h, now) {
  const remain = Math.max(0, GAME.DURATION_S - (now - S.tStart) / 1000);
  if (remain <= 0 && !S.running) return;
  if (remain <= 0) { _endGame(); return; }

  let Z = null;

  if (landmarks && !S.isPoseLost) {
    const ls = landmarks[LM.L_SH], rs = landmarks[LM.R_SH];
    const lh = landmarks[LM.L_HIP], rh = landmarks[LM.R_HIP];
    const lk = landmarks[LM.L_KN],  rk = landmarks[LM.R_KN];
    const lw = landmarks[LM.L_WR],  rw = landmarks[LM.R_WR];
    const nose = landmarks[LM.NOSE];

    if (ls && rs && lh && rh && lk && rk && lw && rw && nose &&
        (ls.visibility ?? 0) >= 0.2 && (rs.visibility ?? 0) >= 0.2) {

      Z = _computeZones(landmarks);
      S.lastZones  = Z.zones;
      S.lastCx     = Z.sc.cx;
      S.lastRadius = Z.radius;
      S.lastHipY   = Z.sc.hipMidY;

      // Wrist EMA (normalized y)
      const wristMeanY = (lw.y + rw.y) / 2;
      S.wristEMAy = ema(wristMeanY, S.wristEMAy, GAME.EMA_WRIST);

      // bothWristsTogether: horizontal spread < shoulderW * TOGETHER_K
      const bothTogether = Math.abs(lw.y - rw.y) < Z.sc.shoulderW * GAME.TOGETHER_K;

      // Wave window timeout check
      if (S.waveStartT !== null && (now - S.waveStartT) > GAME.WAVE_MAX_MS) {
        const remaining = GAME.ZONES - S.nextZone;
        S.misses += remaining;
        debugLog('GAME', 'Wave timeout — misses=' + remaining);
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
    if (S.lastWaveSmoothness >= 0.6) {
      const doneZones = Z.zones.filter((_, i) => S.zoneDone[i]);
      drawSmoothnessFlourish(ctx, doneZones, w, h, S.lastWaveSmoothness, Z.radius);
    }

    // Zone discs (bottom→top render order, higher zones on top)
    for (const zone of Z.zones) {
      const done   = S.zoneDone[zone.i];
      const isNext = zone.i === S.nextZone && !done;
      drawZoneDisc(ctx, zone.x * w, zone.y * h, Z.radius * w, zone.i, done, isNext, pulse);
      drawZoneLabel(ctx, zone.x * w, zone.y * h, Z.radius * w, ZONE_NAMES[zone.i], done, isNext, w);
    }

    // Wrist height marker
    if (S.wristEMAy !== null) {
      drawWristMarker(ctx, Z.sc.cx, S.wristEMAy, w, h, Z.radius);
    }
  }

  // Pop effects
  _renderPops(ctx, now);
  _updateHUD(now);
}

// ============================================================
// Zone activation logic
// ============================================================
function _evalActivation(zones, radius, bothTogether, now) {
  // Determine which zone the wrists currently occupy
  let curZone = null;
  if (S.wristEMAy !== null) {
    for (const zone of zones) {
      if (Math.abs(S.wristEMAy - zone.y) < radius * GAME.ACT_HIT_K) {
        curZone = zone.i;
        break;   // zones are ordered; first match = lowest matching zone
      }
    }
  }

  // Only activate if both hands are together
  if (!bothTogether) curZone = null;

  // Step 2: in-order activation
  if (curZone === S.nextZone && !S.zoneDone[S.nextZone]) {
    S.zoneDone[S.nextZone] = true;
    S.zoneT[S.nextZone]    = now;
    if (S.nextZone === 0) S.waveStartT = now;
    S.greenBusts++;
    S.hudScore += GAME.PTS_GREEN;
    updateWavePips(S.zoneDone, S.nextZone + 1);
    const zoneIdx = S.nextZone;
    S.nextZone++;
    _registerGreen(zoneIdx, now);
    debugLog('GAME', 'Zone ' + zoneIdx + ' (' + ZONE_NAMES[zoneIdx] + ') wave=' + S.wave + ' g=' + S.greenBusts);
    if (S.nextZone >= GAME.ZONES) {
      S.overheadReached++;
      playChime();
      _finalizeWave(now);
    }
    return;
  }

  // Step 3: sequence break (wrists jumped past an un-done zone)
  if (curZone !== null && curZone > S.nextZone && S.breakArmed) {
    S.redBusts++;
    S.hudScore = Math.max(0, S.hudScore + GAME.PTS_RED);
    S.breakArmed = false;
    _registerRed(now);
    debugLog('GAME', 'Sequence break curZone=' + curZone + ' nextZone=' + S.nextZone);
  }
  // Re-arm once wrists return to a valid (≤ nextZone) position
  if (curZone !== null && curZone <= S.nextZone) {
    S.breakArmed = true;
  }
}

// ============================================================
// finalizeWave
// ============================================================
function _finalizeWave(now) {
  // Compute smoothness for this wave
  const gaps = [];
  for (let i = 1; i < GAME.ZONES; i++) {
    const a = S.zoneT[i - 1], b = S.zoneT[i];
    if (a !== null && b !== null && b > a) gaps.push(b - a);
  }
  let smoothness = 0;
  if (gaps.length >= 2) {
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    const sd   = Math.sqrt(gaps.reduce((a, b) => a + (b - mean) ** 2, 0) / gaps.length);
    smoothness = clamp(1 - sd / Math.max(mean, 1), 0, 1);
  }
  S.smoothnessByWave.push(smoothness);
  S.lastWaveSmoothness = smoothness;
  debugLog('GAME', 'Wave ' + S.wave + ' done. smoothness=' + smoothness.toFixed(2));

  S.wave++;

  if (S.wave >= GAME.WAVES) {
    S.phase = 'complete';
    return;
  }

  // Reset wave state
  S.zoneDone   = [false, false, false, false, false];
  S.zoneT      = [null, null, null, null, null];
  S.nextZone   = 0;
  S.waveStartT = null;
  S.breakArmed = true;
  S.waveGateLowReached = false;
  S.waveBannerStartT   = now;

  // Show inter-wave banner
  document.getElementById('wave-banner').classList.remove('hidden');
  const bannerTitle = document.getElementById('wave-banner-title');
  if (bannerTitle) bannerTitle.textContent = 'Wave ' + (S.wave + 1) + ' / ' + GAME.WAVES;

  updateWavePips([false, false, false, false, false], 0);
  playGo();
  speak('Wave ' + (S.wave + 1) + '! Drop your arms and start again from the knees.', 'high');

  S.phase = 'inter_wave';
}

// ============================================================
// Inter-wave phase (wait for wrists to return low + banner time)
// ============================================================
function _handleInterWave(landmarks, ctx, w, h, now) {
  ctx.clearRect(0, 0, w, h);
  if (landmarks) drawSkeleton(landmarks, ctx, w, h);

  // Draw last zone positions (dimmed) to show the ladder
  if (S.lastZones && landmarks) {
    try {
      const Z = _computeZones(landmarks);
      S.lastZones  = Z.zones;
      S.lastCx     = Z.sc.cx;
      S.lastRadius = Z.radius;
      S.lastHipY   = Z.sc.hipMidY;
      for (const zone of Z.zones) {
        drawZoneDisc(ctx, zone.x * w, zone.y * h, Z.radius * w, zone.i, false, false, 0);
      }
    } catch (_) {}
  }

  _renderPops(ctx, now);
  _updateHUD(now);

  // Check if wrists returned low AND banner has shown long enough
  const bannerDone = (now - S.waveBannerStartT) >= WAVE_BANNER_MS;

  if (landmarks) {
    const lw = landmarks[LM.L_WR], rw = landmarks[LM.R_WR];
    const lh = landmarks[LM.L_HIP], rh = landmarks[LM.R_HIP];
    if (lw && rw && lh && rh) {
      const wristMeanY = (lw.y + rw.y) / 2;
      S.wristEMAy = ema(wristMeanY, S.wristEMAy, GAME.EMA_WRIST);
      const hipMidY = (lh.y + rh.y) / 2;
      if (S.wristEMAy > hipMidY) S.waveGateLowReached = true;
    }
  }

  if (bannerDone && S.waveGateLowReached) {
    document.getElementById('wave-banner').classList.add('hidden');
    S.phase = 'playing';
    debugLog('GAME', 'Wave ' + S.wave + ' starting (gate open)');
  }
}

// ============================================================
// Pop effects
// ============================================================
function _registerGreen(zoneIdx, now) {
  if (S.lastZones && S.lastZones[zoneIdx]) {
    const z = S.lastZones[zoneIdx];
    const w = document.getElementById('canvas').width;
    const h = document.getElementById('canvas').height;
    S.popEffects.push({ x: z.x * w, y: z.y * h, startTime: now, color: '#22C55E', label: '+' + GAME.PTS_GREEN });
  }
  playGreen(zoneIdx);
}

function _registerRed(now) {
  const w = document.getElementById('canvas').width;
  const h = document.getElementById('canvas').height;
  const cx = S.lastCx * w;
  const wY = S.wristEMAy !== null ? S.wristEMAy * h : h * 0.4;
  S.popEffects.push({ x: cx, y: wY, startTime: now, color: '#FF4D6A', label: 'BREAK!' });
  playRed();
}

function _renderPops(ctx, now) {
  const POP_DURATION = 600;
  const alive = [];
  for (const pop of S.popEffects) {
    const age = now - pop.startTime;
    if (age >= POP_DURATION) continue;
    const progress = age / POP_DURATION;
    drawBallPop(ctx, pop.x, pop.y, progress, pop.color);
    drawScoreLabel(ctx, pop.x, pop.y, progress, pop.label, pop.color);
    alive.push(pop);
  }
  S.popEffects = alive;
}

// ============================================================
// HUD update
// ============================================================
function _updateHUD(now) {
  const scoreEl  = document.getElementById('hud-score');
  const waveEl   = document.getElementById('hud-wave');
  const timerEl  = document.getElementById('hud-timer');
  const breaksEl = document.getElementById('hud-breaks');
  const zonesEl  = document.getElementById('hud-zones');

  if (scoreEl)  scoreEl.textContent  = S.hudScore;
  if (waveEl)   waveEl.textContent   = 'Wave ' + (S.wave + 1) + '/' + GAME.WAVES;
  if (breaksEl) breaksEl.textContent = S.redBusts;
  if (zonesEl)  zonesEl.textContent  = S.greenBusts;

  if (timerEl && S.tStart !== null) {
    const remain = Math.max(0, GAME.DURATION_S - (now - S.tStart) / 1000);
    const mins   = Math.floor(remain / 60);
    const secs   = Math.floor(remain % 60);
    timerEl.textContent = mins + ':' + String(secs).padStart(2, '0');
  }
}

// ============================================================
// Game end
// ============================================================
function _endGame() {
  if (!S.running) return;
  S.running = false;
  stopDetectionLoop();
  cancelAllSpeech();
  playCompleteChime();

  document.getElementById('activity-hud').classList.add('hidden');
  document.getElementById('wave-banner').classList.add('hidden');
  document.getElementById('pose-lost').classList.add('hidden');

  const elapsed = S.tStart ? (performance.now() - S.tStart) / 1000 : 0;
  debugLog('GAME', '=== COMPLETE === g=' + S.greenBusts + ' r=' + S.redBusts + ' miss=' + S.misses);
  speak('Well done! Your body wave results are ready.');

  const rawData = getRawData(elapsed);
  onActivityComplete(rawData);
}

// ============================================================
// getRawData — KS-family shape (§12)
// ============================================================
export function getRawData(elapsed) {
  const byw   = S.smoothnessByWave;
  const avg   = byw.length > 0 ? byw.reduce((a, b) => a + b, 0) / byw.length : 0;
  return {
    testId:           'KS5',
    greenBusts:       S.greenBusts,
    redBusts:         S.redBusts,
    misses:           S.misses,
    waves:            3,
    avgSmoothness:    avg,
    smoothnessByWave: [...byw],
    overheadReached:  S.overheadReached,
    elapsed:          elapsed || 0,
  };
}
window.getRawData = () => getRawData(S.tStart ? (performance.now() - S.tStart) / 1000 : 0);
