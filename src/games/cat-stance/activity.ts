// activity.ts — BB7 Cat Stance tap engine
// Direct port of activity.js — logic is identical.
// DOM access replaced by callbacks; circular imports eliminated via factory pattern.
// DO NOT MODIFY GAME LOGIC.
//
// 2 sets × 6 taps; 3 compensation gates (WT, BH, FP) with hysteresis.

import {
  drawSkeleton, drawTapTarget, drawWeightMeter, drawFaultLight,
  drawSwayRing, drawBallPop, drawScoreLabel, drawSetProgressLabel,
} from './ui';
import { sfxGreen, sfxRed, sfxSpawn, sfxMiss, speak } from './audio';
import type {
  NormalizedLandmark, Baseline, SetData, RawGameData,
  LandmarkRoles, FrameCallback, HUDState,
} from './types';

// ---- Constants — must match calibration.ts verbatim ----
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

export interface ActivityCallbacks {
  onSetComplete: (setIndex: number, rawData: RawGameData) => void;
  onHUDUpdate: (hud: HUDState) => void;
  onPoseLost: (lost: boolean) => void;
  startDetectionLoop: (cb: FrameCallback) => void;
  stopDetectionLoop: () => void;
}

export interface ActivityEngine {
  startSet: (setIndex: number, baseline: Baseline) => void;
  stopSet: () => void;
  getRawData: () => RawGameData;
}

export function createActivityEngine(callbacks: ActivityCallbacks): ActivityEngine {
  // ---- tap state machine ----
  const _TAP = { IDLE: 'idle', ARM: 'arm_wait', ACTIVE: 'active', ISI: 'isi' };

  // ---- module state (closure) ----
  let _curSet  = 0;
  let _bl: Baseline | null = null;
  let _roles: LandmarkRoles | null = null;
  let _running = false;
  let _setStartTime    = 0;
  let _targetSpawnTime = 0;

  let _tapPhase   = _TAP.IDLE;
  let _tapArmed   = false;
  let _isiStartMs = 0;
  let _targetPos: { x: number; y: number } | null = null;
  let _outSign    = 1;

  let _lastHitMs    = -9999;
  let _lastHitScore = 0;
  let _lastHitGreen = false;

  const _ewmaCOM = { x: 0, y: 0, z: 0 };

  const _comp = {
    wt: { active: false, clearCount: 0, events: 0 },
    bh: { active: false, clearCount: 0, events: 0 },
    fp: { active: false, clearCount: 0, events: 0, plantStart: 0 },
  };

  const _sets: [SetData, SetData] = [
    { cleanTaps: 0, compHits: 0, misses: 0, score: 0, compEvents: { wt: 0, bh: 0, fp: 0 } },
    { cleanTaps: 0, compHits: 0, misses: 0, score: 0, compEvents: { wt: 0, bh: 0, fp: 0 } },
  ];

  let _poseLost = false;

  // ---- helpers ----
  const _ema    = (v: number, p: number, a: number) => a * v + (1 - a) * p;
  const _dist2d = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot(a.x - b.x, a.y - b.y);
  const _midpt  = (a: NormalizedLandmark, b: NormalizedLandmark) => ({
    x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
    z: ((a.z || 0) + (b.z || 0)) / 2,
  });

  function _getRoles(lm: NormalizedLandmark[]): LandmarkRoles | null {
    if (!_bl) return null;
    const vis = (i: number) => lm[i] && (lm[i].visibility ?? 1) >= 0.3;
    if (_bl.backSide === 'RIGHT') {
      if (!vis(28) || !vis(27) || !vis(31) || !vis(29)) return null;
      return {
        backAnkle: lm[28], frontAnkle: lm[27],
        backKnee:  lm[26], frontKnee:  lm[25],
        backHip:   lm[24], frontHip:   lm[23],
        frontHeel: lm[29], frontToe:   lm[31],
      };
    } else {
      if (!vis(27) || !vis(28) || !vis(32) || !vis(30)) return null;
      return {
        backAnkle: lm[27], frontAnkle: lm[28],
        backKnee:  lm[25], frontKnee:  lm[26],
        backHip:   lm[23], frontHip:   lm[24],
        frontHeel: lm[30], frontToe:   lm[32],
      };
    }
  }

  function _resetComp() {
    _comp.wt = { active: false, clearCount: 0, events: 0 };
    _comp.bh = { active: false, clearCount: 0, events: 0 };
    _comp.fp = { active: false, clearCount: 0, events: 0, plantStart: 0 };
  }

  function _updateComp(state: typeof _comp.wt & { plantStart?: number }, rawFault: boolean) {
    if (rawFault) {
      state.clearCount = 0;
      state.active = true;
    } else {
      state.clearCount++;
      if (state.clearCount >= GAME.FAULT_CLEAR_FRAMES) {
        state.active = false;
      }
    }
  }

  function _checkWT(bl: Baseline): boolean {
    const dx = _ewmaCOM.x - bl.comNeutral.x;
    const dy = _ewmaCOM.y - bl.comNeutral.y;
    const drift = dx * bl.comFrontVec.x + dy * bl.comFrontVec.y;
    return (drift / bl.shoulderW) > GAME.WEIGHT_TRANSFER_K;
  }

  function _checkBH(bl: Baseline): boolean {
    if (!_roles) return false;
    return (bl.backAnkle.y - _roles.backAnkle.y) > GAME.BACK_HOP_TOL;
  }

  function _checkFP(bl: Baseline, now: number): boolean {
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

  function _spawnTarget(now: number) {
    if (!_bl) return;
    const bl = _bl;
    _targetPos = {
      x: Math.max(0.05, Math.min(0.95, bl.frontAnkle.x + _outSign * bl.tapReach)),
      y: Math.max(0.05, Math.min(0.95, bl.floorY)),
    };
    _targetSpawnTime = now;
    _tapArmed        = false;
    _tapPhase        = _TAP.ARM;
    sfxSpawn();
  }

  function _registerTap(anyComp: boolean, now: number, s: SetData) {
    if (anyComp) {
      const pts = GAME.PTS_RED;
      s.compHits++;
      s.score += pts;
      _lastHitGreen  = false;
      _lastHitScore  = pts;
      sfxRed();
      speak('Keep weight back', 'normal');
    } else {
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

  function _registerMiss(now: number) {
    const s = _sets[_curSet];
    s.misses++;
    sfxMiss();
    _lastHitGreen  = false;
    _lastHitMs     = now;
    _targetPos     = null;
    _tapPhase      = _TAP.ISI;
    _isiStartMs    = now;
  }

  function _getRawData(): RawGameData {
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

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  function _endSet(_now: number, _ctx: CanvasRenderingContext2D, _w: number, _h: number) {
    _running   = false;
    _tapPhase  = _TAP.IDLE;
    _targetPos = null;
    callbacks.stopDetectionLoop();
    callbacks.onSetComplete(_curSet, _getRawData());
  }

  function _processFrame(lm: NormalizedLandmark[], ctx: CanvasRenderingContext2D, w: number, h: number, now: number) {
    if (!_roles) return;
    const bl = _bl!;
    const s  = _sets[_curSet];

    // COM (EMA)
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

    // Compensation checks
    const prevWt = _comp.wt.active;
    const prevBh = _comp.bh.active;
    const prevFp = _comp.fp.active;

    const wtFault = _checkWT(bl);
    const bhFault = _checkBH(bl);
    const fpFault = _checkFP(bl, now);

    _updateComp(_comp.wt, wtFault);
    _updateComp(_comp.bh, bhFault);
    _updateComp(_comp.fp, fpFault);

    if (_comp.wt.active && !prevWt) s.compEvents.wt++;
    if (_comp.bh.active && !prevBh) s.compEvents.bh++;
    if (_comp.fp.active && !prevFp) s.compEvents.fp++;

    const anyComp = _comp.wt.active || _comp.bh.active || _comp.fp.active;

    // Tap logic
    const frontToe       = _roles.frontToe;
    const tapTargetReady = !!_targetPos;

    if (_tapPhase === _TAP.ARM && tapTargetReady && _targetPos) {
      const d = _dist2d(frontToe, _targetPos);
      if (d > bl.tapRadius * GAME.REARM_K) {
        _tapArmed = true;
        _tapPhase = _TAP.ACTIVE;
      }
      if (!_tapArmed && now - _targetSpawnTime > 2000) {
        _tapArmed = true;
        _tapPhase = _TAP.ACTIVE;
      }
    }

    if (_tapPhase === _TAP.ACTIVE && tapTargetReady && _targetPos) {
      const d = _dist2d(frontToe, _targetPos);

      if (now - _targetSpawnTime > GAME.TAP_WINDOW_MS) {
        _registerMiss(now);
      } else if (_tapArmed && d < bl.tapRadius * GAME.HIT_K) {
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

    // Draw target
    if (_targetPos && (_tapPhase === _TAP.ARM || _tapPhase === _TAP.ACTIVE)) {
      const elapsed2  = now - _targetSpawnTime;
      const tx = _targetPos.x * w;
      const ty = _targetPos.y * h;
      const r  = bl.tapRadius * w;
      const isHit = now - _lastHitMs < 300 && _lastHitGreen !== null;
      const flashAlpha = Math.max(0, 1 - (now - _lastHitMs) / 300);
      drawTapTarget(ctx, tx, ty, r, elapsed2, GAME.TAP_WINDOW_MS, isHit, flashAlpha);
    }

    // Draw pop / score label (preserved exactly as in activity.js — see ui.ts notes)
    const popElapsed = now - _lastHitMs;
    if (popElapsed < 700 && _lastHitMs > 0) {
      const fx = (_targetPos ? _targetPos.x : bl.frontAnkle.x) * w;
      const fy = (_targetPos ? _targetPos.y : bl.floorY) * h;
      drawBallPop(ctx, fx, fy, popElapsed, 700, _lastHitGreen as unknown as string);
      drawScoreLabel(ctx, fx, fy - 40 - popElapsed * 0.08, _lastHitScore, _lastHitGreen);
    }

    // Draw weight meter
    const delta = { x: _ewmaCOM.x - bl.comNeutral.x, y: _ewmaCOM.y - bl.comNeutral.y };
    const drift = delta.x * bl.comFrontVec.x + delta.y * bl.comFrontVec.y;
    const driftFrac = Math.max(0, Math.min(1.5, drift / (bl.shoulderW * GAME.WEIGHT_TRANSFER_K)));
    drawWeightMeter(ctx, w, h, driftFrac);

    // Fault lights
    drawFaultLight(ctx, w * 0.15, h * 0.88, 'WEIGHT',   _comp.wt.active);
    drawFaultLight(ctx, w * 0.50, h * 0.88, 'BACK HOP', _comp.bh.active);
    drawFaultLight(ctx, w * 0.85, h * 0.88, 'PLANT',    _comp.fp.active);

    // Sway ring
    const swayPx = Math.hypot(
      (_ewmaCOM.x - bl.comNeutral.x) * w,
      (_ewmaCOM.y - bl.comNeutral.y) * h,
    );
    drawSwayRing(ctx, _ewmaCOM.x * w, _ewmaCOM.y * h, swayPx);
  }

  // ---- main per-frame callback ----
  function _onFrame(lm: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number) {
    if (!_running) return;

    const now     = performance.now();
    const elapsed = (now - _setStartTime) / 1000;

    if (elapsed >= GAME.DURATION_S) {
      _endSet(now, ctx, w, h);
      return;
    }

    ctx.clearRect(0, 0, w, h);

    if (!lm && !_poseLost) {
      _poseLost = true;
      callbacks.onPoseLost(true);
    } else if (lm && _poseLost) {
      _poseLost = false;
      callbacks.onPoseLost(false);
    }

    if (lm) {
      drawSkeleton(lm, ctx, w, h);
      _roles = _getRoles(lm);
      _processFrame(lm, ctx, w, h, now);
    } else {
      if (_tapPhase === _TAP.ACTIVE && now - _targetSpawnTime > GAME.TAP_WINDOW_MS) {
        _registerMiss(now);
      }
    }

    drawSetProgressLabel(ctx, w, h, 'Set ' + (_curSet + 1) + ' / 2');

    // HUD update
    const remaining = Math.max(0, GAME.DURATION_S - elapsed);
    const s = _sets[_curSet];
    const totalTaps  = s.cleanTaps + s.compHits;
    const totalComps = s.compEvents.wt + s.compEvents.bh + s.compEvents.fp;
    callbacks.onHUDUpdate({
      timerText: Math.ceil(remaining) + 's',
      setLabel:  'Set ' + (_curSet + 1) + ' / 2',
      tapsText:  totalTaps + ' / ' + GAME.TAPS_PER_SET,
      compsText: totalComps + ' comp' + (totalComps !== 1 ? 's' : ''),
    });
  }

  // ---- Public API ----
  return {
    startSet(setIndex: number, baseline: Baseline) {
      _curSet       = setIndex;
      _bl           = baseline;
      _running      = true;
      _setStartTime = performance.now();
      _poseLost     = false;

      _sets[setIndex] = { cleanTaps: 0, compHits: 0, misses: 0, score: 0, compEvents: { wt: 0, bh: 0, fp: 0 } };
      _resetComp();

      _ewmaCOM.x = baseline.comNeutral.x;
      _ewmaCOM.y = baseline.comNeutral.y;
      _ewmaCOM.z = baseline.comNeutral.z;

      _outSign = baseline.frontAnkle.x > 0.5 ? +1 : -1;

      callbacks.onHUDUpdate({
        timerText: GAME.DURATION_S + 's',
        setLabel:  'Set ' + (setIndex + 1) + ' / 2',
        tapsText:  '0 / ' + GAME.TAPS_PER_SET,
        compsText: '0 comps',
      });

      _spawnTarget(performance.now());
      callbacks.startDetectionLoop(_onFrame);
    },

    stopSet() {
      _running = false;
      callbacks.stopDetectionLoop();
    },

    getRawData() {
      return _getRawData();
    },
  };
}
