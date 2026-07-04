// calibration.js — BB7 Cat Stance: Full §7 calibration manual
// Stages: A1 → A2 → B (B2+B3+B4+B5) → C (lock baseline) → D (practice tap) → countdown
// Set 0: runs full A1→A2→B→C→D  |  Set 1: skips A (reuses base data), runs B→C→D
// Consecutive-frame gate: all conditions must hold for CALIB_STABLE_FRAMES before stage advances.
// Calls onCalibrationComplete(setIndex, baseline) from app.js when done.

import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import {
  drawSkeleton, drawStandingGhost, drawCatStanceGhost,
  updateCalibrationChecklist, updateCalibrationProgress,
  drawCalibrationInstruction, drawCountdown
} from './ui.js';
import { playCalibrationBeep, playRisingTone, playCountdownTick, sfxGo, speak } from './audio.js';
import { onCalibrationComplete } from './app.js';
import { debugLog, debugError } from './debug.js';

// ============================================================
// Constants (from build guide §14.3)
// ============================================================
const GAME = {
  CALIB_STABLE_FRAMES: 25,
  CALIB_EMA:  0.1,
  EMA_COM:    0.4,
  VIS_MIN:    0.5,
  STAGGER_Y_MIN:    0.03,
  STAGGER_Z_TOL:    0.04,
  TOE_BELOW_HEEL_MIN: 0.01,
  HEEL_LIFT_MIN:      0.012,
  WEIGHT_BACK_RATIO:  0.85,
  COM_Z_TOL:          0.05,
  BALL_RADIUS_K:      0.55,
  TAP_REACH_K:        0.45,
  PERSP_K:            0.5,
  HIT_K:              1.15,
  REARM_K:            1.2,
  WEIGHT_BACK_K:      0.35,
  ENABLE_PRACTICE_TAP: true,
};

const TIMEOUT_MS        = 50000;
const PRACTICE_TIMEOUT  = 7000;
const COUNTDOWN_SECS    = 3;

// ============================================================
// Module state
// ============================================================
let _setIndex   = 0;
let _backSide   = 'RIGHT';   // 'RIGHT' for set 0, 'LEFT' for set 1
let _stage      = 'A1';
let _stableCount = 0;
let _calibStartTime = 0;
let _risingPlayed   = false;
let _holdStartTime  = 0;

// Stage D (practice tap) state
let _practiceTarget   = null;
let _practiceArmed    = false;
let _practiceStartMs  = 0;

// Countdown
let _countdownStartMs = 0;
let _lastCountdownTick = 4;

// Baseline accumulation (slow EMA during A2 and B)
let _ewmaShoulderW = 0;
let _ewmaLegLength = 0;
let _ewmaTorso     = 0;
let _ewmaFloorY    = 0;
let _ewmaCOMX      = 0;
let _ewmaCOMY      = 0;
let _ewmaCOMZ      = 0;
let _ewmaBackZ     = 0;
let _ewmaFrontZ    = 0;

// Persists between sets (captured in set 0's Stage A2)
export let calibrationBaseData = {
  shoulderW:  0.12,
  legLength:  0.45,
  torso:      0.22,
  floorY:     0.92,
  captured:   false,
};

let _isRunning = false;

// ============================================================
// Public API
// ============================================================
export function startCalibration(setIndex) {
  _setIndex  = setIndex;
  _backSide  = setIndex === 0 ? 'RIGHT' : 'LEFT';
  _isRunning = true;

  _stableCount    = 0;
  _holdStartTime  = 0;
  _risingPlayed   = false;
  _calibStartTime = performance.now();
  _ewmaCOMX = _ewmaCOMY = _ewmaCOMZ = 0;
  _ewmaBackZ = _ewmaFrontZ = 0;
  _practiceTarget  = null;
  _practiceArmed   = false;
  _lastCountdownTick = COUNTDOWN_SECS + 1;

  // Set 0: start from A1; Set 1: skip to B (base data from set 0)
  _stage = setIndex === 0 ? 'A1' : 'B';

  if (setIndex === 0) {
    _ewmaShoulderW = _ewmaLegLength = _ewmaTorso = _ewmaFloorY = 0;
  }

  _showCalibOverlay();
  _updateOverlayText(setIndex === 0
    ? 'Stand so your full body is visible — arms relaxed, feet level'
    : 'Now step your LEFT foot back, right foot light and forward');
  updateCalibrationChecklist(_buildChecklist());
  updateCalibrationProgress(0);

  speak(setIndex === 0
    ? 'Stand back so your full body is visible from head to feet.'
    : 'Now step your left foot back and keep your right foot forward and light.',
    'high');

  debugLog('CALIB', 'startCalibration set=' + setIndex + ' stage=' + _stage);
  startDetectionLoop(_onFrame);
}

export function stopCalibration() {
  _isRunning = false;
  stopDetectionLoop();
}

// ============================================================
// Per-frame callback
// ============================================================
function _onFrame(lm, ctx, w, h) {
  if (!_isRunning) return;

  const now     = performance.now();
  const elapsed = now - _calibStartTime;

  // Timeout guard
  if (elapsed > TIMEOUT_MS) {
    debugError('CALIB', 'Timeout set=' + _setIndex);
    stopCalibration();
    const el = document.getElementById('calibration-timeout');
    if (el) el.classList.remove('hidden');
    speak('Calibration timed out. Please try again.', 'high');
    return;
  }

  const timerEl = document.getElementById('calibration-timer');
  if (timerEl) timerEl.textContent = Math.ceil(elapsed / 1000) + 's';

  ctx.clearRect(0, 0, w, h);

  // Draw appropriate ghost
  if (_stage === 'A1' || _stage === 'A2') {
    drawStandingGhost(ctx, w, h);
  } else if (_stage === 'B' || _stage === 'C') {
    drawCatStanceGhost(ctx, w, h, _backSide === 'RIGHT');
  }
  if (lm) drawSkeleton(lm, ctx, w, h);

  switch (_stage) {
    case 'A1': _handleA1(lm, ctx, w, h, now); break;
    case 'A2': _handleA2(lm, ctx, w, h, now); break;
    case 'B':  _handleB(lm, ctx, w, h, now);  break;
    case 'C':  _lockC(lm, ctx, w, h, now);    break;
    case 'D':  _handleD(lm, ctx, w, h, now);  break;
    case 'countdown': _handleCountdown(lm, ctx, w, h, now); break;
  }
}

// ============================================================
// Stage A1 — frame + environment check
// ============================================================
function _handleA1(lm, ctx, w, h, now) {
  const ok = lm && _A1ok(lm);
  const msg = !lm ? 'Step closer — camera cannot see you'
    : !_A1ok(lm) ? _A1msg(lm) : 'Hold still…';

  drawCalibrationInstruction(ctx, w, h, msg);
  _updateOverlayText(msg);
  updateCalibrationChecklist([
    { label: 'Full body in frame', pass: !!ok },
    { label: 'Room for stance', pass: !!ok },
    { label: 'Step back far enough', pass: !!ok },
  ]);

  if (ok) {
    _stableCount++;
    const frac = Math.min(1, _stableCount / GAME.CALIB_STABLE_FRAMES);
    updateCalibrationProgress(frac);
    if (!_risingPlayed) { playRisingTone(800); _risingPlayed = true; }
    if (_stableCount >= GAME.CALIB_STABLE_FRAMES) {
      _stableCount  = 0;
      _risingPlayed = false;
      _stage = 'A2';
      speak('Good. Now stand tall with both feet together.', 'high');
      debugLog('CALIB', 'A1 → A2');
    }
  } else {
    _stableCount  = 0;
    _risingPlayed = false;
    updateCalibrationProgress(0);
  }
}

function _A1ok(lm) {
  const key = [0,11,12,23,24,25,26,27,28,31,32];
  const allVis = key.every(i => lm[i] && (lm[i].visibility ?? 1) >= GAME.VIS_MIN);
  const hipY   = (lm[23].y + lm[24].y) / 2;
  const shW    = Math.abs(lm[12].x - lm[11].x);
  return allVis && hipY < 0.85 && shW > 0.06;
}

function _A1msg(lm) {
  if (!lm) return 'Step into frame';
  const key = [0,11,12,23,24,27,28];
  if (!key.every(i => lm[i] && (lm[i].visibility ?? 1) >= GAME.VIS_MIN))
    return 'Make sure your full body is visible from head to feet';
  const hipY = (lm[23].y + lm[24].y) / 2;
  if (hipY >= 0.85) return 'Step back — your lower body is cut off';
  const shW = Math.abs(lm[12].x - lm[11].x);
  if (shW <= 0.06) return 'Step back a little further';
  return 'Hold still…';
}

// ============================================================
// Stage A2 — neutral standing EMA capture
// ============================================================
function _handleA2(lm, ctx, w, h, now) {
  const la = lm && lm[27], ra = lm && lm[28];
  const ls = lm && lm[11], rs = lm && lm[12];
  const lh = lm && lm[23], rh = lm && lm[24];

  const feetTog = la && ra && Math.abs(la.y - ra.y) < 0.06
                    && Math.abs(la.x - ra.x) < (ls && rs ? Math.abs(rs.x - ls.x) * 1.4 : 0.25);
  const upright = lh && rh && ls && rs &&
                  ((lh.y + rh.y) / 2) < ((ls.y + rs.y) / 2) - 0.10;
  const ok = !!lm && _A1ok(lm) && feetTog && upright;

  const msg = !lm ? 'Step back into frame'
    : !feetTog ? 'Bring your feet together, flat on the floor'
    : !upright ? 'Stand tall and upright'
    : 'Hold still — measuring…';

  drawCalibrationInstruction(ctx, w, h, msg);
  _updateOverlayText(msg);
  updateCalibrationChecklist([
    { label: 'Full body visible',  pass: !!lm && _A1ok(lm) },
    { label: 'Feet together',      pass: !!feetTog },
    { label: 'Standing upright',   pass: !!upright },
  ]);

  if (ok) {
    // Accumulate slow EMA for base measurements
    const shW = Math.abs(lm[12].x - lm[11].x);
    const shMid = { x: (lm[11].x + lm[12].x) / 2, y: (lm[11].y + lm[12].y) / 2 };
    const hiMid = { x: (lm[23].x + lm[24].x) / 2, y: (lm[23].y + lm[24].y) / 2 };
    const ankMid = { x: (lm[27].x + lm[28].x) / 2, y: (lm[27].y + lm[28].y) / 2 };
    const legLen = _dist(hiMid, ankMid);
    const torso  = _dist(shMid, hiMid);
    const floorY = Math.max(lm[27].y, lm[28].y);

    _ewmaShoulderW = _ema(shW,    _ewmaShoulderW, GAME.CALIB_EMA);
    _ewmaLegLength = _ema(legLen, _ewmaLegLength,  GAME.CALIB_EMA);
    _ewmaTorso     = _ema(torso,  _ewmaTorso,      GAME.CALIB_EMA);
    _ewmaFloorY    = _ema(floorY, _ewmaFloorY,     GAME.CALIB_EMA);

    _stableCount++;
    const frac = Math.min(1, _stableCount / GAME.CALIB_STABLE_FRAMES);
    updateCalibrationProgress(frac);
    if (!_risingPlayed) { playRisingTone(1000); _risingPlayed = true; }

    if (_stableCount >= GAME.CALIB_STABLE_FRAMES) {
      // Lock base data
      calibrationBaseData = {
        shoulderW:  Math.max(0.05, _ewmaShoulderW),
        legLength:  Math.max(0.15, _ewmaLegLength),
        torso:      Math.max(0.10, _ewmaTorso),
        floorY:     _ewmaFloorY,
        captured:   true,
      };
      debugLog('CALIB', 'A2 locked', calibrationBaseData);
      playCalibrationBeep();
      _stableCount  = 0;
      _risingPlayed = false;
      _stage = 'B';
      const backName = _backSide === 'RIGHT' ? 'RIGHT' : 'LEFT';
      const frontName = _backSide === 'RIGHT' ? 'LEFT' : 'RIGHT';
      _updateOverlayText(`Step your ${backName} foot back. Keep your ${frontName} foot light — only toes touching.`);
      speak(
        `Now step your ${backName.toLowerCase()} foot back about one foot-length. ` +
        `Keep your ${frontName.toLowerCase()} foot forward and light — only the toes touching. ` +
        `Bend both knees and settle your weight onto your back leg.`,
        'high'
      );
      debugLog('CALIB', 'A2 → B');
    }
  } else {
    _stableCount  = 0;
    _risingPlayed = false;
    updateCalibrationProgress(0);
  }
}

// ============================================================
// Stage B — Cat Stance adoption (B2 + B3 + B4 + B5 simultaneously)
// ============================================================
function _handleB(lm, ctx, w, h, now) {
  if (!lm) {
    drawCalibrationInstruction(ctx, w, h, 'Step back into frame');
    _resetStable();
    return;
  }

  const roles = _getRoles(lm);
  if (!roles) { _resetStable(); return; }

  // Update z EMAs for corroboration
  _ewmaBackZ  = _ema(roles.backAnkle.z  || 0, _ewmaBackZ,  GAME.CALIB_EMA);
  _ewmaFrontZ = _ema(roles.frontAnkle.z || 0, _ewmaFrontZ, GAME.CALIB_EMA);

  // COM (with z)
  const shMid = _midpt(lm[11], lm[12]);
  const hiMid = _midpt(lm[23], lm[24]);
  const COMraw = {
    x: hiMid.x * 0.65 + shMid.x * 0.35,
    y: hiMid.y * 0.65 + shMid.y * 0.35,
    z: ((hiMid.z || 0) * 0.65 + (shMid.z || 0) * 0.35),
  };
  _ewmaCOMX = _ema(COMraw.x, _ewmaCOMX, GAME.EMA_COM);
  _ewmaCOMY = _ema(COMraw.y, _ewmaCOMY, GAME.EMA_COM);
  _ewmaCOMZ = _ema(COMraw.z, _ewmaCOMZ, GAME.EMA_COM);

  const sw = calibrationBaseData.shoulderW;
  const flY = calibrationBaseData.floorY;

  // B2: Stagger geometry
  const staggerY = roles.frontAnkle.y - roles.backAnkle.y;
  const staggerZ_ok = (roles.frontAnkle.z || 0) <= (roles.backAnkle.z || 0) + GAME.STAGGER_Z_TOL;
  const B2 = staggerY > GAME.STAGGER_Y_MIN && staggerZ_ok;

  // B3: Front-foot lightness (toe below heel + heel off floor)
  const toeAboveHeel = roles.frontToe.y - roles.frontHeel.y;
  const heelLift     = flY - roles.frontHeel.y;
  const B3 = toeAboveHeel > GAME.TOE_BELOW_HEEL_MIN && heelLift > GAME.HEEL_LIFT_MIN;

  // B4: Knee flex — using angle(hip,knee,ankle) in degrees
  const backKneeAngle  = _angleDeg(roles.backHip,  roles.backKnee,  roles.backAnkle);
  const frontKneeAngle = _angleDeg(roles.frontHip, roles.frontKnee, roles.frontAnkle);
  const B4 = backKneeAngle < 165 && frontKneeAngle < 172;

  // B5: Weight-back (COM closer to back foot than front foot)
  const dBack  = _dist2d({ x: _ewmaCOMX, y: _ewmaCOMY }, { x: roles.backAnkle.x, y: roles.backAnkle.y });
  const dFront = _dist2d({ x: _ewmaCOMX, y: _ewmaCOMY }, { x: roles.frontAnkle.x, y: roles.frontAnkle.y });
  const B5com  = dBack < dFront * GAME.WEIGHT_BACK_RATIO;
  const B5z    = _ewmaCOMZ >= (roles.backAnkle.z || 0) - GAME.COM_Z_TOL;
  const B5 = B5com && B5z;

  const allB = B2 && B3 && B4 && B5;

  // Error message priority
  let msg;
  if (!B2) {
    if (!staggerZ_ok) {
      msg = `Looks like the wrong foot is forward — step your ${_backSide.toLowerCase()} foot back`;
    } else {
      msg = 'Step the front foot a little further forward';
    }
  } else if (!B3) {
    msg = 'Lift your front heel — rest only your toes on the floor';
  } else if (!B4) {
    msg = 'Soften both knees and sink your weight back';
  } else if (!B5) {
    msg = `Shift your hips back onto your ${_backSide.toLowerCase()} leg`;
  } else {
    msg = 'Hold the stance…';
  }

  drawCalibrationInstruction(ctx, w, h, msg);
  _updateOverlayText(msg);
  updateCalibrationChecklist([
    { label: 'Foot stagger correct', pass: B2 },
    { label: 'Front heel lifted',    pass: B3 },
    { label: 'Knees soft + loaded',  pass: B4 },
    { label: 'Weight on back leg',   pass: B5 },
  ]);

  if (allB) {
    _stableCount++;
    const frac = Math.min(1, _stableCount / GAME.CALIB_STABLE_FRAMES);
    updateCalibrationProgress(frac);
    if (!_risingPlayed) { playRisingTone(1200); _risingPlayed = true; }

    if (_stableCount >= GAME.CALIB_STABLE_FRAMES) {
      playCalibrationBeep();
      _stableCount  = 0;
      _risingPlayed = false;
      _stage = 'C';
      debugLog('CALIB', 'B → C');
    }
  } else {
    if (_stableCount > 0) debugLog('CALIB', 'B hold broken — reset');
    _resetStable();
  }
}

// ============================================================
// Stage C — Lock personalised baseline signature
// ============================================================
function _lockC(lm, ctx, w, h, now) {
  if (!lm) {
    drawCalibrationInstruction(ctx, w, h, 'Hold your stance…');
    _stage = 'B';
    _resetStable();
    return;
  }

  const roles = _getRoles(lm);
  if (!roles) { _stage = 'B'; _resetStable(); return; }

  const shMid = _midpt(lm[11], lm[12]);
  const hiMid = _midpt(lm[23], lm[24]);

  const comFrontVec = _norm2d({
    x: roles.frontAnkle.x - _ewmaCOMX,
    y: roles.frontAnkle.y - _ewmaCOMY,
  });

  const baseline = {
    backAnkle:      _copyLm(roles.backAnkle),
    frontAnkle:     _copyLm(roles.frontAnkle),
    frontFootRest:  _copyLm(roles.frontToe),
    comNeutral:     { x: _ewmaCOMX, y: _ewmaCOMY, z: _ewmaCOMZ },
    comFrontVec,
    frontHeelRestY: roles.frontHeel.y,
    backKneeBase:   _angleDeg(roles.backHip, roles.backKnee, roles.backAnkle),
    swayBaseline:   { x: _ewmaCOMX, y: _ewmaCOMY },
    shoulderW:      calibrationBaseData.shoulderW,
    legLength:      calibrationBaseData.legLength,
    floorY:         calibrationBaseData.floorY,
    tapRadius:      calibrationBaseData.shoulderW * GAME.BALL_RADIUS_K,
    tapReach:       calibrationBaseData.legLength * GAME.TAP_REACH_K * GAME.PERSP_K,
    WEIGHT_BACK_RADIUS: calibrationBaseData.shoulderW * GAME.WEIGHT_BACK_K,
    backSide:       _backSide,
    setIndex:       _setIndex,
  };

  debugLog('CALIB', 'C locked', {
    comNeutral: baseline.comNeutral,
    tapRadius: baseline.tapRadius.toFixed(3),
    tapReach: baseline.tapReach.toFixed(3),
  });

  // Advance to D or countdown
  if (GAME.ENABLE_PRACTICE_TAP) {
    _baseline = baseline;
    _stage = 'D';
    _practiceStartMs = now;
    _practiceArmed   = false;

    // Spawn practice target at frontFootRest + small forward offset
    const fwd = baseline.tapReach * 0.6;
    _practiceTarget = {
      x: Math.max(0.05, Math.min(0.95, baseline.frontFootRest.x)),
      y: Math.max(0.05, Math.min(0.95, baseline.frontFootRest.y + fwd)),
    };
    drawCalibrationInstruction(ctx, w, h, 'Tap the glowing spot with your front toes, then lift back');
    _updateOverlayText('Practice tap — toes only, weight stays back');
    speak('Tap the glowing spot with your front toes, then lift back. Keep your weight on your back leg.', 'high');
    updateCalibrationProgress(0);
    debugLog('CALIB', 'C → D');
  } else {
    _baseline = baseline;
    _startCountdown(now);
  }
}

let _baseline = null;

// ============================================================
// Stage D — Optional practice tap
// ============================================================
function _handleD(lm, ctx, w, h, now) {
  // Timeout — skip to countdown
  if (now - _practiceStartMs > PRACTICE_TIMEOUT) {
    debugLog('CALIB', 'D timeout — skipping to countdown');
    _startCountdown(now);
    return;
  }

  drawCalibrationInstruction(ctx, w, h, 'Tap the glowing spot — then lift back');

  // Draw practice target disc (glowing cyan circle)
  if (_practiceTarget) {
    const r = (_baseline.tapRadius * w) * 0.9;
    const tx = _practiceTarget.x * w;
    const ty = _practiceTarget.y * h;
    ctx.save();
    ctx.beginPath();
    ctx.arc(tx, ty, r, 0, Math.PI * 2);
    ctx.strokeStyle = '#00E5CC';
    ctx.lineWidth   = 3;
    ctx.shadowColor = '#00E5CC';
    ctx.shadowBlur  = 16;
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,229,204,0.2)';
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.restore();
  }

  if (!lm || !_practiceTarget || !_baseline) return;

  const roles   = _getRoles(lm);
  if (!roles) return;
  const frontToe = roles.frontToe;
  const dist2toe = _dist2d(frontToe, _practiceTarget);
  const restDist = _dist2d(frontToe, _baseline.frontFootRest);

  // Re-arm: toe must be away from target at start
  if (!_practiceArmed && dist2toe > _baseline.tapRadius * GAME.HIT_K) {
    _practiceArmed = true;
  }

  // Tap detected
  if (_practiceArmed && dist2toe < _baseline.tapRadius * GAME.HIT_K) {
    drawCalibrationInstruction(ctx, w, h, 'Perfect — here we go!');
    speak('Perfect! Here we go!', 'high');
    debugLog('CALIB', 'D practice tap registered');
    // Brief pause then countdown
    _practiceTarget = null;
    _practiceArmed  = false;
    setTimeout(() => { if (_isRunning) _startCountdown(performance.now()); }, 600);
  }
}

// ============================================================
// Countdown (3-2-1 GO!)
// ============================================================
function _startCountdown(now) {
  _stage = 'countdown';
  _countdownStartMs   = now;
  _lastCountdownTick  = COUNTDOWN_SECS + 1;
  updateCalibrationProgress(0);
  _updateOverlayText('Get ready…');
  debugLog('CALIB', 'countdown started');
}

function _handleCountdown(lm, ctx, w, h, now) {
  if (lm) drawSkeleton(lm, ctx, w, h);

  const elapsed = now - _countdownStartMs;
  const secLeft = COUNTDOWN_SECS - Math.floor(elapsed / 1000);

  if (secLeft > 0) {
    drawCountdown(ctx, w, h, secLeft);
    if (secLeft < _lastCountdownTick) {
      _lastCountdownTick = secLeft;
      playCountdownTick();
    }
  } else {
    drawCountdown(ctx, w, h, 0); // "GO!"
    sfxGo();
    _isRunning = false;
    stopDetectionLoop();
    document.getElementById('calibration-overlay').classList.add('hidden');
    debugLog('CALIB', 'done set=' + _setIndex);
    onCalibrationComplete(_setIndex, _baseline);
  }
}

// ============================================================
// Helpers
// ============================================================
function _getRoles(lm) {
  const vis = (i) => lm[i] && (lm[i].visibility ?? 1) >= 0.3;
  if (_backSide === 'RIGHT') {
    if (!vis(28) || !vis(27) || !vis(26) || !vis(25) || !vis(24) || !vis(23) || !vis(29) || !vis(31)) return null;
    return {
      backAnkle:  lm[28], frontAnkle: lm[27],
      backKnee:   lm[26], frontKnee:  lm[25],
      backHip:    lm[24], frontHip:   lm[23],
      frontHeel:  lm[29], frontToe:   lm[31],
    };
  } else {
    if (!vis(27) || !vis(28) || !vis(25) || !vis(26) || !vis(23) || !vis(24) || !vis(30) || !vis(32)) return null;
    return {
      backAnkle:  lm[27], frontAnkle: lm[28],
      backKnee:   lm[25], frontKnee:  lm[26],
      backHip:    lm[23], frontHip:   lm[24],
      frontHeel:  lm[30], frontToe:   lm[32],
    };
  }
}

function _resetStable() {
  _stableCount  = 0;
  _risingPlayed = false;
  updateCalibrationProgress(0);
}

function _showCalibOverlay() {
  const ov = document.getElementById('calibration-overlay');
  if (ov) ov.classList.remove('hidden');
  const hud = document.getElementById('activity-hud');
  if (hud) hud.classList.add('hidden');
  const sw = document.getElementById('switch-overlay');
  if (sw) sw.classList.add('hidden');
  const tout = document.getElementById('calibration-timeout');
  if (tout) tout.classList.add('hidden');
}

function _updateOverlayText(msg) {
  const el = document.getElementById('calibration-text');
  if (el) { el.style.visibility = 'visible'; el.textContent = msg; }
}

function _buildChecklist() {
  if (_stage === 'A1' || _stage === 'A2') {
    return [
      { label: 'Full body in frame', pass: false },
      { label: 'Room for stance',    pass: false },
      { label: 'Distance OK',        pass: false },
    ];
  }
  return [
    { label: 'Foot stagger correct', pass: false },
    { label: 'Front heel lifted',    pass: false },
    { label: 'Knees soft + loaded',  pass: false },
    { label: 'Weight on back leg',   pass: false },
  ];
}

// Math helpers (pure, no DOM)
const _ema   = (v, p, a) => (p === 0 ? v : a * v + (1 - a) * p);
const _dist  = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const _dist2d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const _midpt = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: ((a.z || 0) + (b.z || 0)) / 2 });
const _copyLm = (p) => ({ x: p.x, y: p.y, z: p.z || 0, visibility: p.visibility });

function _norm2d(v) {
  const l = Math.hypot(v.x, v.y);
  return l > 0.0001 ? { x: v.x / l, y: v.y / l } : { x: 0, y: -1 };
}

function _angleDeg(A, B, C) {
  const v1 = { x: A.x - B.x, y: A.y - B.y };
  const v2 = { x: C.x - B.x, y: C.y - B.y };
  const dot = v1.x * v2.x + v1.y * v2.y;
  const mag = Math.sqrt((v1.x * v1.x + v1.y * v1.y) * (v2.x * v2.x + v2.y * v2.y));
  if (mag < 0.0001) return 180;
  return Math.acos(Math.max(-1, Math.min(1, dot / mag))) * 180 / Math.PI;
}
