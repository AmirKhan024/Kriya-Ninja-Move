// activity.js — BB7 Cat Stance tap engine
// 2 sets × 6 taps; 3 compensation gates (WT, BH, FP) with hysteresis.
// startSet(setIndex, baseline) ← called by app.js after calibration countdown ends.
// Calls onSetComplete(setIndex, rawData) from app.js when each set finishes.

import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import {
  drawSkeleton, drawTapTarget, drawWeightMeter, drawFaultLight,
  drawSwayRing, drawBallPop, drawScoreLabel, drawSetProgressLabel
} from './ui.js';
import { sfxGreen, sfxRed, sfxSpawn, sfxMiss, speak, cancelAllSpeech } from './audio.js';
import { onSetComplete } from './app.js';
import { debugLog, debugError } from './debug.js';

// ============================================================
// Constants — must match calibration.js verbatim
// ============================================================
const GAME = {
  SETS: 2, TAPS_PER_SET: 6, DURATION_S: 90,
  CALIB_STABLE_FRAMES: 25, CALIB_EMA: 0.1, VIS_MIN: 0.5,
  STAGGER_Y_MIN: 0.03, STAGGER_Z_TOL: 0.04,
  TOE_BELOW_HEEL_MIN: 0.01, HEEL_LIFT_MIN: 0.012,
  KNEE_FLEX_MAX: 0.92, WEIGHT_BACK_RATIO: 0.85, COM_Z_TOL: 0.05,
  ENABLE_PRACTICE_TAP: true,
  BALL_RADIUS_K: 0.55, TAP_REACH_K: 0.45, PERSP_K: 0.5, HIT_K: 1.15, REARM_K: 1.2,
  WEIGHT_BACK_K: 0.35, WEIGHT_TRANSFER_K: 0.45, COM_Z_TRANSFER: 0.06,
  BACK_HOP_TOL: 0.03, PLANT_DROP_TOL: 0.02, PLANT_DWELL_MS: 500,
  FAULT_CLEAR_FRAMES: 8, TAP_WINDOW_MS: 2600, ISI_MS: 450,
  PTS_GREEN: 5, PTS_SPEED_MAX: 2, PTS_RED: -5,
  EMA_COM: 0.4, EMA_CALIB: 0.1,
};
const MAX_GREEN = 12;

// ============================================================
// Module state
// ============================================================
let _curSet  = 0;
let _bl      = null;   // baseline from calibration
let _roles   = null;   // lm role assignments for current set
let _running = false;
let _setStartTime = 0;
let _targetSpawnTime = 0;

// Tap machine state
const _TAP = { IDLE: 'idle', ARM: 'arm_wait', ACTIVE: 'active', ISI: 'isi' };
let _tapPhase   = _TAP.IDLE;
let _tapArmed   = false;   // toe crossed outside REARM radius at least once after spawn
let _isiStartMs = 0;
let _targetPos  = null;    // { x, y } normalized
let _outSign    = 1;       // +1 or -1

// Hit flash / pop state
let _lastHitMs   = -9999;
let _lastHitScore = 0;
let _lastHitGreen = false;

// COM EMA
const _ewmaCOM = { x: 0, y: 0, z: 0 };

// Compensation state per type
const _comp = {
  wt: { active: false, clearCount: 0, events: 0 },
  bh: { active: false, clearCount: 0, events: 0 },
  fp: { active: false, clearCount: 0, events: 0, plantStart: 0 },
};

// Per-set accumulators — index by setIndex
const _sets = [
  { cleanTaps: 0, compHits: 0, misses: 0, score: 0, compEvents: { wt: 0, bh: 0, fp: 0 } },
  { cleanTaps: 0, compHits: 0, misses: 0, score: 0, compEvents: { wt: 0, bh: 0, fp: 0 } },
];

// Pose-lost flag
let _poseLost = false;

// ============================================================
// Public API
// ============================================================
export function startSet(setIndex, baseline) {
  _curSet      = setIndex;
  _bl          = baseline;
  _running     = true;
  _setStartTime = performance.now();
  _poseLost    = false;

  // Reset set accumulator
  _sets[setIndex] = { cleanTaps: 0, compHits: 0, misses: 0, score: 0, compEvents: { wt: 0, bh: 0, fp: 0 } };

  // Reset comp state
  _resetComp();

  // Reset COM EMA to comNeutral
  _ewmaCOM.x = baseline.comNeutral.x;
  _ewmaCOM.y = baseline.comNeutral.y;
  _ewmaCOM.z = baseline.comNeutral.z;

  // outSign: targets spawn to the outside of the front foot
  // frontAnkle.x > 0.5 means it's on the LEFT side of raw frame (person's left = viewer's right after CSS flip)
  _outSign = baseline.frontAnkle.x > 0.5 ? +1 : -1;

  // Show activity HUD, hide overlays
  _showActivityHUD();
  _updateHUD(performance.now(), 0);

  debugLog('ACT', 'startSet set=' + setIndex + ' outSign=' + _outSign + ' tapRadius=' + baseline.tapRadius.toFixed(3));

  // Spawn first target
  _spawnTarget(performance.now());

  startDetectionLoop(_onFrame);
}

export function stopSet() {
  _running = false;
  stopDetectionLoop();
}

export function getRawData() {
  const s0 = _sets[0];
  const s1 = _sets[1];
  const t0 = s0.cleanTaps;
  const t1 = s1.cleanTaps;
  const legAsymmetry = Math.abs(t0 - t1) / Math.max(t0, t1, 1);
  return {
    sets: [
      { cleanTaps: s0.cleanTaps, compHits: s0.compHits, misses: s0.misses,
        score: s0.score, compEvents: { ...s0.compEvents } },
      { cleanTaps: s1.cleanTaps, compHits: s1.compHits, misses: s1.misses,
        score: s1.score, compEvents: { ...s1.compEvents } },
    ],
    totalCleanTaps: s0.cleanTaps + s1.cleanTaps,
    totalCompHits:  s0.compHits  + s1.compHits,
    totalMisses:    s0.misses    + s1.misses,
    legAsymmetry:   Math.min(1, legAsymmetry),
  };
}

// ============================================================
// Per-frame callback
// ============================================================
function _onFrame(lm, ctx, w, h) {
  if (!_running) return;

  const now     = performance.now();
  const elapsed = (now - _setStartTime) / 1000;

  // Timer check — time limit
  if (elapsed >= GAME.DURATION_S) {
    debugLog('ACT', 'Time limit set=' + _curSet);
    _endSet(now, ctx, w, h);
    return;
  }

  ctx.clearRect(0, 0, w, h);

  // Pose lost / regained
  if (!lm && !_poseLost) {
    _poseLost = true;
    _showPoseLost(true);
  } else if (lm && _poseLost) {
    _poseLost = false;
    _showPoseLost(false);
  }

  if (lm) {
    drawSkeleton(lm, ctx, w, h);
    _roles = _getRoles(lm);
    _processFrame(lm, ctx, w, h, now);
  } else {
    // Tap window still drains while pose is lost — handle miss
    if (_tapPhase === _TAP.ACTIVE && now - _targetSpawnTime > GAME.TAP_WINDOW_MS) {
      _registerMiss(now);
    }
  }

  _drawHUDOverlays(ctx, w, h, now);
  _updateHUD(now, elapsed);
}

// ============================================================
// Frame processing
// ============================================================
function _processFrame(lm, ctx, w, h, now) {
  if (!_roles) return;
  const bl = _bl;
  const s  = _sets[_curSet];

  // ---- COM (EMA) ----
  const hiMid = _midpt(lm[23], lm[24]);
  const shMid = _midpt(lm[11], lm[12]);
  const rawCOM = {
    x: hiMid.x * 0.65 + shMid.x * 0.35,
    y: hiMid.y * 0.65 + shMid.y * 0.35,
    z: (hiMid.z || 0) * 0.65 + (shMid.z || 0) * 0.35,
  };
  _ewmaCOM.x = _ema(rawCOM.x, _ewmaCOM.x, GAME.EMA_COM);
  _ewmaCOM.y = _ema(rawCOM.y, _ewmaCOM.y, GAME.EMA_COM);
  _ewmaCOM.z = _ema(rawCOM.z, _ewmaCOM.z, GAME.EMA_COM);

  // ---- Compensation checks — capture previous state BEFORE updating ----
  const prevWt = _comp.wt.active;
  const prevBh = _comp.bh.active;
  const prevFp = _comp.fp.active;

  const wtFault = _checkWT(bl);
  const bhFault = _checkBH(bl);
  const fpFault = _checkFP(bl, now);

  _updateComp(_comp.wt, wtFault);
  _updateComp(_comp.bh, bhFault);
  _updateComp(_comp.fp, fpFault);

  // Count fault onsets (rising edge only)
  if (_comp.wt.active && !prevWt) s.compEvents.wt++;
  if (_comp.bh.active && !prevBh) s.compEvents.bh++;
  if (_comp.fp.active && !prevFp) s.compEvents.fp++;

  const anyComp = _comp.wt.active || _comp.bh.active || _comp.fp.active;

  // ---- Tap logic ----
  const frontToe = _roles.frontToe;
  const tapTargetReady = !!_targetPos;

  if (_tapPhase === _TAP.ARM && tapTargetReady) {
    // Wait for toe to exit arming radius before counting as armed
    const d = _dist2d(frontToe, _targetPos);
    if (d > bl.tapRadius * GAME.REARM_K) {
      _tapArmed   = true;
      _tapPhase   = _TAP.ACTIVE;
    }
    // Also activate if never armed after 2 s (in case person starts with toe on target)
    if (!_tapArmed && now - _targetSpawnTime > 2000) {
      _tapArmed = true;
      _tapPhase = _TAP.ACTIVE;
    }
  }

  if (_tapPhase === _TAP.ACTIVE && tapTargetReady) {
    const d = _dist2d(frontToe, _targetPos);

    // Miss: window expired
    if (now - _targetSpawnTime > GAME.TAP_WINDOW_MS) {
      _registerMiss(now);
    } else if (_tapArmed && d < bl.tapRadius * GAME.HIT_K) {
      // Hit!
      _registerTap(anyComp, now, s);
    }
  }

  if (_tapPhase === _TAP.ISI) {
    if (now - _isiStartMs >= GAME.ISI_MS) {
      const totalTaps = s.cleanTaps + s.compHits;
      if (totalTaps >= GAME.TAPS_PER_SET) {
        _endSet(now, ctx, w, h);
        return;
      }
      _spawnTarget(now);
    }
  }

  // ---- Draw target ----
  if (_targetPos && (_tapPhase === _TAP.ARM || _tapPhase === _TAP.ACTIVE)) {
    const elapsed2 = now - _targetSpawnTime;
    const tx = _targetPos.x * w;
    const ty = _targetPos.y * h;
    const r  = bl.tapRadius * w;
    const isHit = now - _lastHitMs < 300 && _lastHitGreen !== null;
    const flashAlpha = Math.max(0, 1 - (now - _lastHitMs) / 300);
    drawTapTarget(ctx, tx, ty, r, elapsed2, GAME.TAP_WINDOW_MS, isHit, flashAlpha);
  }

  // ---- Draw pop / score label ----
  const popElapsed = now - _lastHitMs;
  if (popElapsed < 700 && _lastHitMs > 0) {
    const fx = (_targetPos ? _targetPos.x : bl.frontAnkle.x) * w;
    const fy = (_targetPos ? _targetPos.y : bl.floorY) * h;
    drawBallPop(ctx, fx, fy, popElapsed, 700, _lastHitGreen);
    drawScoreLabel(ctx, fx, fy - 40 - popElapsed * 0.08, _lastHitScore, _lastHitGreen);
  }

  // ---- Draw weight meter ----
  const delta = { x: _ewmaCOM.x - bl.comNeutral.x, y: _ewmaCOM.y - bl.comNeutral.y };
  const drift = delta.x * bl.comFrontVec.x + delta.y * bl.comFrontVec.y;
  const driftFrac = Math.max(0, Math.min(1.5, drift / (bl.shoulderW * GAME.WEIGHT_TRANSFER_K)));
  drawWeightMeter(ctx, w, h, driftFrac);

  // ---- Fault lights ----
  drawFaultLight(ctx, w * 0.15, h * 0.88, 'WEIGHT', _comp.wt.active);
  drawFaultLight(ctx, w * 0.50, h * 0.88, 'BACK HOP', _comp.bh.active);
  drawFaultLight(ctx, w * 0.85, h * 0.88, 'PLANT', _comp.fp.active);

  // ---- Sway ring ----
  const swayPx = Math.hypot(
    (_ewmaCOM.x - bl.comNeutral.x) * w,
    (_ewmaCOM.y - bl.comNeutral.y) * h
  );
  drawSwayRing(ctx, _ewmaCOM.x * w, _ewmaCOM.y * h, swayPx);
}

// ============================================================
// Tap & Miss registration
// ============================================================
function _registerTap(anyComp, now, s) {
  debugLog('ACT', 'tap set=' + _curSet + ' comp=' + anyComp + ' tapCount=' + (s.cleanTaps + s.compHits + 1));

  if (anyComp) {
    // Red tap — compensation was active
    const pts = GAME.PTS_RED;
    s.compHits++;
    s.score += pts;
    _lastHitGreen  = false;
    _lastHitScore  = pts;
    sfxRed();
    speak('Keep weight back', 'normal');
  } else {
    // Green tap — clean
    const reactionMs  = now - _targetSpawnTime;
    const speedRatio  = Math.max(0, Math.min(1, 1 - reactionMs / GAME.TAP_WINDOW_MS));
    const speedBonus  = Math.round(GAME.PTS_SPEED_MAX * speedRatio);
    const pts         = GAME.PTS_GREEN + speedBonus;
    s.cleanTaps++;
    s.score += pts;
    _lastHitGreen  = true;
    _lastHitScore  = pts;
    sfxGreen(speedBonus);
  }

  _lastHitMs  = now;
  _targetPos  = null;
  _tapPhase   = _TAP.ISI;
  _isiStartMs = now;
}

function _registerMiss(now) {
  debugLog('ACT', 'miss set=' + _curSet);
  const s = _sets[_curSet];
  s.misses++;
  sfxMiss();
  _lastHitGreen  = null;
  _lastHitMs     = now;
  _targetPos     = null;
  _tapPhase      = _TAP.ISI;
  _isiStartMs    = now;
}

// ============================================================
// Spawn target
// ============================================================
function _spawnTarget(now) {
  if (!_bl) return;
  const bl = _bl;
  // Target: front foot position + lateral outward offset at floor level
  _targetPos = {
    x: Math.max(0.05, Math.min(0.95, bl.frontAnkle.x + _outSign * bl.tapReach)),
    y: Math.max(0.05, Math.min(0.95, bl.floorY)),
  };
  _targetSpawnTime = now;
  _tapArmed        = false;
  _tapPhase        = _TAP.ARM;
  sfxSpawn();
  debugLog('ACT', 'spawn target x=' + _targetPos.x.toFixed(3) + ' y=' + _targetPos.y.toFixed(3));
}

// ============================================================
// Compensation gate logic
// ============================================================
function _checkWT(bl) {
  // Weight-transfer: COM projection onto comFrontVec exceeds threshold
  const dx = _ewmaCOM.x - bl.comNeutral.x;
  const dy = _ewmaCOM.y - bl.comNeutral.y;
  const drift = dx * bl.comFrontVec.x + dy * bl.comFrontVec.y;
  return (drift / bl.shoulderW) > GAME.WEIGHT_TRANSFER_K;
}

function _checkBH(bl) {
  // Back-hop: support ankle rises above baseline (y decreases in normalized)
  if (!_roles) return false;
  return (bl.backAnkle.y - _roles.backAnkle.y) > GAME.BACK_HOP_TOL;
}

function _checkFP(bl, now) {
  // Front-plant: front heel drops below rest and stays > PLANT_DWELL_MS
  if (!_roles) return false;
  const heelDrop = _roles.frontHeel.y - bl.frontHeelRestY;
  if (heelDrop > GAME.PLANT_DROP_TOL) {
    if (_comp.fp.plantStart === 0) _comp.fp.plantStart = now;
    return (now - _comp.fp.plantStart) > GAME.PLANT_DWELL_MS;
  } else {
    _comp.fp.plantStart = 0;
    return false;
  }
}

function _updateComp(state, rawFault) {
  if (rawFault) {
    state.clearCount = 0;
    if (!state.active) {
      state.active = true;
      // Fault onset counted by caller into compEvents
    }
  } else {
    state.clearCount++;
    if (state.clearCount >= GAME.FAULT_CLEAR_FRAMES) {
      state.active = false;
    }
  }
}

function _resetComp() {
  _comp.wt = { active: false, clearCount: 0, events: 0 };
  _comp.bh = { active: false, clearCount: 0, events: 0 };
  _comp.fp = { active: false, clearCount: 0, events: 0, plantStart: 0 };
}

// ============================================================
// End of set
// ============================================================
function _endSet(now, ctx, w, h) {
  _running   = false;
  _tapPhase  = _TAP.IDLE;
  _targetPos = null;
  stopDetectionLoop();

  const s = _sets[_curSet];
  debugLog('ACT', 'endSet set=' + _curSet
    + ' clean=' + s.cleanTaps
    + ' comp=' + s.compHits
    + ' miss=' + s.misses
    + ' score=' + s.score);

  onSetComplete(_curSet, getRawData());
}

// ============================================================
// Helpers — DOM / canvas
// ============================================================
function _showActivityHUD() {
  document.getElementById('activity-hud')?.classList.remove('hidden');
  document.getElementById('pose-lost')?.classList.add('hidden');
  document.getElementById('calibration-overlay')?.classList.add('hidden');
  document.getElementById('switch-overlay')?.classList.add('hidden');
}

function _showPoseLost(lost) {
  const el = document.getElementById('pose-lost');
  if (!el) return;
  if (lost) {
    el.classList.remove('hidden');
  } else {
    el.classList.add('hidden');
  }
}

function _updateHUD(now, elapsed) {
  const remaining = Math.max(0, GAME.DURATION_S - elapsed);
  const s = _sets[_curSet];
  const totalTaps = s.cleanTaps + s.compHits;
  const totalComps = s.compEvents.wt + s.compEvents.bh + s.compEvents.fp;

  const hTimer = document.getElementById('hud-timer');
  const hSet   = document.getElementById('hud-set');
  const hTaps  = document.getElementById('hud-taps');
  const hComps = document.getElementById('hud-comps');

  if (hTimer) hTimer.textContent = Math.ceil(remaining) + 's';
  if (hSet)   hSet.textContent   = 'Set ' + (_curSet + 1) + ' / 2';
  if (hTaps)  hTaps.textContent  = totalTaps + ' / ' + GAME.TAPS_PER_SET;
  if (hComps) hComps.textContent = totalComps + ' comp' + (totalComps !== 1 ? 's' : '');
}

function _drawHUDOverlays(ctx, w, h, now) {
  drawSetProgressLabel(ctx, w, h, 'Set ' + (_curSet + 1) + ' / 2');
}

// ============================================================
// Landmark roles (identical to calibration.js)
// ============================================================
function _getRoles(lm) {
  if (!_bl) return null;
  const vis = (i) => lm[i] && (lm[i].visibility ?? 1) >= 0.3;
  if (_bl.backSide === 'RIGHT') {
    if (!vis(28) || !vis(27) || !vis(31) || !vis(29)) return null;
    return {
      backAnkle:  lm[28], frontAnkle: lm[27],
      backKnee:   lm[26], frontKnee:  lm[25],
      backHip:    lm[24], frontHip:   lm[23],
      frontHeel:  lm[29], frontToe:   lm[31],
    };
  } else {
    if (!vis(27) || !vis(28) || !vis(32) || !vis(30)) return null;
    return {
      backAnkle:  lm[27], frontAnkle: lm[28],
      backKnee:   lm[25], frontKnee:  lm[26],
      backHip:    lm[23], frontHip:   lm[24],
      frontHeel:  lm[30], frontToe:   lm[32],
    };
  }
}

// ============================================================
// Math helpers
// ============================================================
const _ema    = (v, p, a) => a * v + (1 - a) * p;
const _dist2d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const _midpt  = (a, b) => ({
  x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
  z: ((a.z || 0) + (b.z || 0)) / 2,
});
