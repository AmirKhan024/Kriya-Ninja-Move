// calibration.ts — BB7 Cat Stance: Full §7 calibration manual
// Direct port of calibration.js — logic is identical.
// DOM access replaced by callbacks; circular imports eliminated via factory pattern.
// DO NOT MODIFY CALIBRATION LOGIC.
//
// Stages: A1 → A2 → B (B2+B3+B4+B5) → C (lock baseline) → D (practice tap) → countdown
// Set 0: runs full A1→A2→B→C→D  |  Set 1: skips A (reuses base data), runs B→C→D

import {
  drawSkeleton, drawStandingGhost, drawCatStanceGhost,
  drawCalibrationInstruction, drawCountdown,
} from './ui';
import { playCalibrationBeep, playRisingTone, playCountdownTick, sfxGo, speak } from './audio';
import type {
  NormalizedLandmark, CalibrationBaseData, Baseline,
  CheckItem, FrameCallback, LandmarkRoles,
} from './types';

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

const TIMEOUT_MS       = 50000;
const PRACTICE_TIMEOUT = 7000;
const COUNTDOWN_SECS   = 3;

export interface CalibrationCallbacks {
  onComplete: (setIndex: number, baseline: Baseline) => void;
  onChecklistUpdate: (items: CheckItem[]) => void;
  onProgressUpdate: (fraction: number) => void;
  onTimerUpdate: (text: string) => void;
  onMessageUpdate: (message: string) => void;
  onTimeout: () => void;
  startDetectionLoop: (cb: FrameCallback) => void;
  stopDetectionLoop: () => void;
}

export interface CalibrationEngine {
  start: (setIndex: number) => void;
  stop: () => void;
  getBaseData: () => CalibrationBaseData;
}

export function createCalibrationEngine(callbacks: CalibrationCallbacks): CalibrationEngine {
  // ---- mutable state (closure) ----
  let _setIndex    = 0;
  let _backSide: 'RIGHT' | 'LEFT' = 'RIGHT';
  let _stage       = 'A1';
  let _stableCount = 0;
  let _calibStartTime = 0;
  let _risingPlayed   = false;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  let _holdStartTime  = 0;

  let _practiceTarget: { x: number; y: number } | null = null;
  let _practiceArmed   = false;
  let _practiceStartMs = 0;

  let _countdownStartMs    = 0;
  let _lastCountdownTick   = 4;

  let _ewmaShoulderW = 0;
  let _ewmaLegLength = 0;
  let _ewmaTorso     = 0;
  let _ewmaFloorY    = 0;
  let _ewmaCOMX      = 0;
  let _ewmaCOMY      = 0;
  let _ewmaCOMZ      = 0;
  let _ewmaBackZ     = 0;
  let _ewmaFrontZ    = 0;

  let _baseData: CalibrationBaseData = {
    shoulderW: 0.12, legLength: 0.45, torso: 0.22, floorY: 0.92, captured: false,
  };

  let _baseline: Baseline | null = null;
  let _isRunning = false;

  // ---- helpers (identical to calibration.js) ----
  const _ema    = (v: number, p: number, a: number) => (p === 0 ? v : a * v + (1 - a) * p);
  const _dist   = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot(a.x - b.x, a.y - b.y);
  const _dist2d = _dist;
  const _midpt  = (a: NormalizedLandmark, b: NormalizedLandmark) => ({
    x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: ((a.z || 0) + (b.z || 0)) / 2,
  });
  const _copyLm = (p: NormalizedLandmark): NormalizedLandmark => ({
    x: p.x, y: p.y, z: p.z || 0, visibility: p.visibility,
  });

  function _norm2d(v: { x: number; y: number }): { x: number; y: number } {
    const l = Math.hypot(v.x, v.y);
    return l > 0.0001 ? { x: v.x / l, y: v.y / l } : { x: 0, y: -1 };
  }

  function _angleDeg(
    A: { x: number; y: number },
    B: { x: number; y: number },
    C: { x: number; y: number },
  ): number {
    const v1 = { x: A.x - B.x, y: A.y - B.y };
    const v2 = { x: C.x - B.x, y: C.y - B.y };
    const dot = v1.x * v2.x + v1.y * v2.y;
    const mag = Math.sqrt((v1.x * v1.x + v1.y * v1.y) * (v2.x * v2.x + v2.y * v2.y));
    if (mag < 0.0001) return 180;
    return Math.acos(Math.max(-1, Math.min(1, dot / mag))) * 180 / Math.PI;
  }

  function _getRoles(lm: NormalizedLandmark[]): LandmarkRoles | null {
    const vis = (i: number) => lm[i] && (lm[i].visibility ?? 1) >= 0.3;
    if (_backSide === 'RIGHT') {
      if (!vis(28) || !vis(27) || !vis(26) || !vis(25) || !vis(24) || !vis(23) || !vis(29) || !vis(31)) return null;
      return {
        backAnkle: lm[28], frontAnkle: lm[27],
        backKnee:  lm[26], frontKnee:  lm[25],
        backHip:   lm[24], frontHip:   lm[23],
        frontHeel: lm[29], frontToe:   lm[31],
      };
    } else {
      if (!vis(27) || !vis(28) || !vis(25) || !vis(26) || !vis(23) || !vis(24) || !vis(30) || !vis(32)) return null;
      return {
        backAnkle: lm[27], frontAnkle: lm[28],
        backKnee:  lm[25], frontKnee:  lm[26],
        backHip:   lm[23], frontHip:   lm[24],
        frontHeel: lm[30], frontToe:   lm[32],
      };
    }
  }

  function _resetStable() {
    _stableCount  = 0;
    _risingPlayed = false;
    callbacks.onProgressUpdate(0);
  }

  // ---- Stage A1 ----
  function _A1ok(lm: NormalizedLandmark[]): boolean {
    const key = [0, 11, 12, 23, 24, 25, 26, 27, 28, 31, 32];
    const allVis = key.every(i => lm[i] && (lm[i].visibility ?? 1) >= GAME.VIS_MIN);
    const hipY   = (lm[23].y + lm[24].y) / 2;
    const shW    = Math.abs(lm[12].x - lm[11].x);
    return allVis && hipY < 0.85 && shW > 0.06;
  }

  function _A1msg(lm: NormalizedLandmark[]): string {
    const key = [0, 11, 12, 23, 24, 27, 28];
    if (!key.every(i => lm[i] && (lm[i].visibility ?? 1) >= GAME.VIS_MIN))
      return 'Make sure your full body is visible from head to feet';
    const hipY = (lm[23].y + lm[24].y) / 2;
    if (hipY >= 0.85) return 'Step back — your lower body is cut off';
    const shW = Math.abs(lm[12].x - lm[11].x);
    if (shW <= 0.06) return 'Step back a little further';
    return 'Hold still…';
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  function _handleA1(lm: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, _now: number) {
    const ok = lm && _A1ok(lm);
    const msg = !lm ? 'Step closer — camera cannot see you'
      : !_A1ok(lm) ? _A1msg(lm) : 'Hold still…';

    drawCalibrationInstruction(ctx, w, h, msg);
    callbacks.onMessageUpdate(msg);
    callbacks.onChecklistUpdate([
      { label: 'Full body in frame', pass: !!ok },
      { label: 'Room for stance',    pass: !!ok },
      { label: 'Step back far enough', pass: !!ok },
    ]);

    if (ok) {
      _stableCount++;
      const frac = Math.min(1, _stableCount / GAME.CALIB_STABLE_FRAMES);
      callbacks.onProgressUpdate(frac);
      if (!_risingPlayed) { playRisingTone(800); _risingPlayed = true; }
      if (_stableCount >= GAME.CALIB_STABLE_FRAMES) {
        _stableCount  = 0;
        _risingPlayed = false;
        _stage = 'A2';
        speak('Good. Now stand tall with both feet together.', 'high');
      }
    } else {
      _stableCount  = 0;
      _risingPlayed = false;
      callbacks.onProgressUpdate(0);
    }
  }

  // ---- Stage A2 ----
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  function _handleA2(lm: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, _now: number) {
    const la = lm && lm[27], ra = lm && lm[28];
    const ls = lm && lm[11], rs = lm && lm[12];
    const lh = lm && lm[23], rh = lm && lm[24];

    const feetTog = la && ra && Math.abs(la.y - ra.y) < 0.06
                      && Math.abs(la.x - ra.x) < (ls && rs ? Math.abs(rs.x - ls.x) * 1.4 : 0.25);
    const upright = lh && rh && ls && rs &&
                    ((lh.y + rh.y) / 2) < ((ls.y + rs.y) / 2) - 0.10;
    const ok = !!lm && _A1ok(lm) && !!feetTog && !!upright;

    const msg = !lm ? 'Step back into frame'
      : !feetTog ? 'Bring your feet together, flat on the floor'
      : !upright ? 'Stand tall and upright'
      : 'Hold still — measuring…';

    drawCalibrationInstruction(ctx, w, h, msg);
    callbacks.onMessageUpdate(msg);
    callbacks.onChecklistUpdate([
      { label: 'Full body visible',  pass: !!lm && _A1ok(lm) },
      { label: 'Feet together',      pass: !!feetTog },
      { label: 'Standing upright',   pass: !!upright },
    ]);

    if (ok && lm) {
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
      callbacks.onProgressUpdate(frac);
      if (!_risingPlayed) { playRisingTone(1000); _risingPlayed = true; }

      if (_stableCount >= GAME.CALIB_STABLE_FRAMES) {
        _baseData = {
          shoulderW:  Math.max(0.05, _ewmaShoulderW),
          legLength:  Math.max(0.15, _ewmaLegLength),
          torso:      Math.max(0.10, _ewmaTorso),
          floorY:     _ewmaFloorY,
          captured:   true,
        };
        playCalibrationBeep();
        _stableCount  = 0;
        _risingPlayed = false;
        _stage = 'B';
        const backName  = _backSide === 'RIGHT' ? 'RIGHT' : 'LEFT';
        const frontName = _backSide === 'RIGHT' ? 'LEFT'  : 'RIGHT';
        callbacks.onMessageUpdate(
          `Step your ${backName} foot back. Keep your ${frontName} foot light — only toes touching.`
        );
        speak(
          `Now step your ${backName.toLowerCase()} foot back about one foot-length. ` +
          `Keep your ${frontName.toLowerCase()} foot forward and light — only the toes touching. ` +
          `Bend both knees and settle your weight onto your back leg.`,
          'high'
        );
      }
    } else {
      _stableCount  = 0;
      _risingPlayed = false;
      callbacks.onProgressUpdate(0);
    }
  }

  // ---- Stage B ----
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  function _handleB(lm: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, _now: number) {
    if (!lm) {
      drawCalibrationInstruction(ctx, w, h, 'Step back into frame');
      _resetStable();
      return;
    }

    const roles = _getRoles(lm);
    if (!roles) { _resetStable(); return; }

    _ewmaBackZ  = _ema(roles.backAnkle.z  || 0, _ewmaBackZ,  GAME.CALIB_EMA);
    _ewmaFrontZ = _ema(roles.frontAnkle.z || 0, _ewmaFrontZ, GAME.CALIB_EMA);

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

    const flY = _baseData.floorY;

    const staggerY     = roles.frontAnkle.y - roles.backAnkle.y;
    const staggerZ_ok  = (roles.frontAnkle.z || 0) <= (roles.backAnkle.z || 0) + GAME.STAGGER_Z_TOL;
    const B2           = staggerY > GAME.STAGGER_Y_MIN && staggerZ_ok;

    const toeAboveHeel = roles.frontToe.y - roles.frontHeel.y;
    const heelLift     = flY - roles.frontHeel.y;
    const B3           = toeAboveHeel > GAME.TOE_BELOW_HEEL_MIN && heelLift > GAME.HEEL_LIFT_MIN;

    const backKneeAngle  = _angleDeg(roles.backHip,  roles.backKnee,  roles.backAnkle);
    const frontKneeAngle = _angleDeg(roles.frontHip, roles.frontKnee, roles.frontAnkle);
    const B4             = backKneeAngle < 165 && frontKneeAngle < 172;

    const dBack  = _dist2d({ x: _ewmaCOMX, y: _ewmaCOMY }, { x: roles.backAnkle.x, y: roles.backAnkle.y });
    const dFront = _dist2d({ x: _ewmaCOMX, y: _ewmaCOMY }, { x: roles.frontAnkle.x, y: roles.frontAnkle.y });
    const B5com  = dBack < dFront * GAME.WEIGHT_BACK_RATIO;
    const B5z    = _ewmaCOMZ >= (roles.backAnkle.z || 0) - GAME.COM_Z_TOL;
    const B5     = B5com && B5z;

    const allB = B2 && B3 && B4 && B5;

    let msg: string;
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
    callbacks.onMessageUpdate(msg);
    callbacks.onChecklistUpdate([
      { label: 'Foot stagger correct', pass: B2 },
      { label: 'Front heel lifted',    pass: B3 },
      { label: 'Knees soft + loaded',  pass: B4 },
      { label: 'Weight on back leg',   pass: B5 },
    ]);

    if (allB) {
      _stableCount++;
      const frac = Math.min(1, _stableCount / GAME.CALIB_STABLE_FRAMES);
      callbacks.onProgressUpdate(frac);
      if (!_risingPlayed) { playRisingTone(1200); _risingPlayed = true; }

      if (_stableCount >= GAME.CALIB_STABLE_FRAMES) {
        playCalibrationBeep();
        _stableCount  = 0;
        _risingPlayed = false;
        _stage = 'C';
      }
    } else {
      _resetStable();
    }
  }

  // ---- Stage C — lock baseline ----
  function _lockC(lm: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, now: number) {
    if (!lm) {
      drawCalibrationInstruction(ctx, w, h, 'Hold your stance…');
      _stage = 'B';
      _resetStable();
      return;
    }

    const roles = _getRoles(lm);
    if (!roles) { _stage = 'B'; _resetStable(); return; }

    const comFrontVec = _norm2d({
      x: roles.frontAnkle.x - _ewmaCOMX,
      y: roles.frontAnkle.y - _ewmaCOMY,
    });

    const baseline: Baseline = {
      backAnkle:      _copyLm(roles.backAnkle),
      frontAnkle:     _copyLm(roles.frontAnkle),
      frontFootRest:  _copyLm(roles.frontToe),
      comNeutral:     { x: _ewmaCOMX, y: _ewmaCOMY, z: _ewmaCOMZ },
      comFrontVec,
      frontHeelRestY: roles.frontHeel.y,
      backKneeBase:   _angleDeg(roles.backHip, roles.backKnee, roles.backAnkle),
      swayBaseline:   { x: _ewmaCOMX, y: _ewmaCOMY },
      shoulderW:      _baseData.shoulderW,
      legLength:      _baseData.legLength,
      floorY:         _baseData.floorY,
      tapRadius:      _baseData.shoulderW * GAME.BALL_RADIUS_K,
      tapReach:       _baseData.legLength * GAME.TAP_REACH_K * GAME.PERSP_K,
      WEIGHT_BACK_RADIUS: _baseData.shoulderW * GAME.WEIGHT_BACK_K,
      backSide:       _backSide,
      setIndex:       _setIndex,
    };

    if (GAME.ENABLE_PRACTICE_TAP) {
      _baseline = baseline;
      _stage = 'D';
      _practiceStartMs = now;
      _practiceArmed   = false;

      const fwd = baseline.tapReach * 0.6;
      _practiceTarget = {
        x: Math.max(0.05, Math.min(0.95, baseline.frontFootRest.x)),
        y: Math.max(0.05, Math.min(0.95, baseline.frontFootRest.y + fwd)),
      };
      drawCalibrationInstruction(ctx, w, h, 'Tap the glowing spot with your front toes, then lift back');
      callbacks.onMessageUpdate('Practice tap — toes only, weight stays back');
      speak('Tap the glowing spot with your front toes, then lift back. Keep your weight on your back leg.', 'high');
      callbacks.onProgressUpdate(0);
    } else {
      _baseline = baseline;
      _startCountdown(now);
    }
  }

  // ---- Stage D — practice tap ----
  function _handleD(lm: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, now: number) {
    if (now - _practiceStartMs > PRACTICE_TIMEOUT) {
      _startCountdown(now);
      return;
    }

    drawCalibrationInstruction(ctx, w, h, 'Tap the glowing spot — then lift back');

    if (_practiceTarget && _baseline) {
      const r  = (_baseline.tapRadius * w) * 0.9;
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

    const roles = _getRoles(lm);
    if (!roles) return;
    const frontToe = roles.frontToe;
    const dist2toe = Math.hypot(frontToe.x - _practiceTarget.x, frontToe.y - _practiceTarget.y);

    if (!_practiceArmed && dist2toe > _baseline.tapRadius * GAME.HIT_K) {
      _practiceArmed = true;
    }

    if (_practiceArmed && dist2toe < _baseline.tapRadius * GAME.HIT_K) {
      drawCalibrationInstruction(ctx, w, h, 'Perfect — here we go!');
      speak('Perfect! Here we go!', 'high');
      _practiceTarget = null;
      _practiceArmed  = false;
      setTimeout(() => {
        if (_isRunning) _startCountdown(performance.now());
      }, 600);
    }
  }

  // ---- Countdown ----
  function _startCountdown(now: number) {
    _stage = 'countdown';
    _countdownStartMs  = now;
    _lastCountdownTick = COUNTDOWN_SECS + 1;
    callbacks.onProgressUpdate(0);
    callbacks.onMessageUpdate('Get ready…');
  }

  function _handleCountdown(lm: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, now: number) {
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
      drawCountdown(ctx, w, h, 0);
      sfxGo();
      _isRunning = false;
      callbacks.stopDetectionLoop();
      if (_baseline) {
        callbacks.onComplete(_setIndex, _baseline);
      }
    }
  }

  // ---- Main per-frame callback ----
  function _onFrame(lm: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number) {
    if (!_isRunning) return;

    const now     = performance.now();
    const elapsed = now - _calibStartTime;

    if (elapsed > TIMEOUT_MS) {
      _isRunning = false;
      callbacks.stopDetectionLoop();
      callbacks.onTimeout();
      return;
    }

    callbacks.onTimerUpdate(Math.ceil(elapsed / 1000) + 's');

    ctx.clearRect(0, 0, w, h);

    if (_stage === 'A1' || _stage === 'A2') {
      drawStandingGhost(ctx, w, h);
    } else if (_stage === 'B' || _stage === 'C') {
      drawCatStanceGhost(ctx, w, h, _backSide === 'RIGHT');
    }
    if (lm) drawSkeleton(lm, ctx, w, h);

    switch (_stage) {
      case 'A1':        _handleA1(lm, ctx, w, h, now);       break;
      case 'A2':        _handleA2(lm, ctx, w, h, now);       break;
      case 'B':         _handleB(lm, ctx, w, h, now);        break;
      case 'C':         _lockC(lm, ctx, w, h, now);          break;
      case 'D':         _handleD(lm, ctx, w, h, now);        break;
      case 'countdown': _handleCountdown(lm, ctx, w, h, now); break;
    }
  }

  // ---- Public API ----
  return {
    start(setIndex: number) {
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

      _stage = setIndex === 0 ? 'A1' : 'B';

      if (setIndex === 0) {
        _ewmaShoulderW = _ewmaLegLength = _ewmaTorso = _ewmaFloorY = 0;
      }

      callbacks.onMessageUpdate(
        setIndex === 0
          ? 'Stand so your full body is visible — arms relaxed, feet level'
          : 'Now step your LEFT foot back, right foot light and forward'
      );
      callbacks.onChecklistUpdate(
        setIndex === 0
          ? [
              { label: 'Full body in frame', pass: false },
              { label: 'Room for stance',    pass: false },
              { label: 'Distance OK',        pass: false },
            ]
          : [
              { label: 'Foot stagger correct', pass: false },
              { label: 'Front heel lifted',    pass: false },
              { label: 'Knees soft + loaded',  pass: false },
              { label: 'Weight on back leg',   pass: false },
            ]
      );
      callbacks.onProgressUpdate(0);

      speak(
        setIndex === 0
          ? 'Stand back so your full body is visible from head to feet.'
          : 'Now step your left foot back and keep your right foot forward and light.',
        'high'
      );

      callbacks.startDetectionLoop(_onFrame);
    },

    stop() {
      _isRunning = false;
      callbacks.stopDetectionLoop();
    },

    getBaseData() {
      return { ..._baseData };
    },
  };
}
