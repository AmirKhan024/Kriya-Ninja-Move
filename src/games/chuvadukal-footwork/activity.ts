// activity.ts — NN7 Chuvadukal Footwork game engine
//
// Policy: CSS scaleX(-1) on canvas; draw landmark raw coords (lm.x * w, lm.y * h). No JS flip.
// Both feet live throughout — no leg switch overlay.
// One green active at a time. ISI enforced. Reds may overlap green, independent objects.
// Hit-from-outside: feetOutsideAtSpawn guard prevents resting foot from auto-hitting.
// Direct port of activity.js — DOM coupling replaced with callbacks.

import type {
  NormalizedLandmark, CalibrationData, RawGameData, HUDState, FrameCallback,
  GreenTarget, RedTarget, PopEffect, TierBanner,
} from './types';
import {
  drawSkeleton, drawGreenTarget, drawRedTrap,
  drawBallPop, drawScoreLabel, drawCalibrationInstruction,
  drawTierBanner,
} from './ui';
import {
  sfxSpawn, sfxGreen, sfxRed, sfxMiss, sfxGo,
  sfxTick, playCompleteChime, speak, cancelAllSpeech,
} from './audio';

// ============================================================
// Constants
// ============================================================
const LM = {
  NOSE:0, L_SH:11, R_SH:12, L_HIP:23, R_HIP:24,
  L_ANK:27, R_ANK:28, L_FOOT:31, R_FOOT:32,
} as const;

const GAME = {
  TIERS: [
    { name:'Warm-up', count:8, lifespan:2000, isi:500 },
    { name:'Build',   count:8, lifespan:1400, isi:400 },
    { name:'Surge',   count:8, lifespan:900,  isi:300 },
  ],
  TOTAL_GREEN:      24,
  DURATION_S:       75,
  BALL_RADIUS_K:    0.60,
  STEP_REACH_X_K:   1.8,
  STEP_REACH_Y_K:   0.5,
  PERSP_K:          0.5,
  STEP_HIT_K:       1.35,
  PRIMARY_SLOT_PROB: 0.75,
  RED_TRAP_PROB:    0.25,
  RED_TRAP_MS:      1200,
  PTS_GREEN:        5,
  PTS_SPEED_MAX:    3,
  PTS_RED:          -5,
} as const;

const MAX_GREEN    = 24;
const POSE_LOST_MS = 3000;
const COUNTDOWN_MS = 3000;

// Slot multipliers relative to (homeX + rx * mX, homeY + ry * mY)
const SLOT_DEFS: Array<{ mX: number; mY: number; primary: boolean }> = [
  { mX: +1.0,  mY:  0,     primary: true  },  // RIGHT
  { mX: -1.0,  mY:  0,     primary: true  },  // LEFT
  { mX: +0.7,  mY: +1.0,   primary: true  },  // FRONT_RIGHT
  { mX: -0.7,  mY: +1.0,   primary: true  },  // FRONT_LEFT
  { mX: +0.6,  mY: -0.7,   primary: false },  // BACK_RIGHT
  { mX: -0.6,  mY: -0.7,   primary: false },  // BACK_LEFT
  { mX:  0,    mY: +1.1,   primary: false },  // FRONT
  { mX:  0,    mY: -0.7,   primary: false },  // BACK
];

// ============================================================
// Helpers
// ============================================================
function dist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// ============================================================
// Callback interfaces
// ============================================================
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

export function createActivityEngine(callbacks: ActivityCallbacks): ActivityEngine {
  // ============================================================
  // State (mirrors S object from activity.js)
  // ============================================================
  let running   = false;
  let phase: 'idle' | 'countdown' | 'playing' = 'idle';
  let finished  = false;

  // Tier tracking
  let tierIndex      = 0;
  let tierPresented  = 0;
  let totalPresented = 0;

  // Active targets
  let greenTarget: GreenTarget | null = null;
  let redTarget:   RedTarget   | null = null;

  // ISI
  let isiActive    = false;
  let isiEnd       = 0;
  let isiRedRolled = false;

  // Scoring
  let greenBusts     = 0;
  let redBusts       = 0;
  let misses         = 0;
  let hudScore       = 0;
  const reactionMs: number[] = [];
  let hitsFirstHalf  = 0;
  let hitsSecondHalf = 0;
  let leftFootHits   = 0;
  let rightFootHits  = 0;

  // Locked baseline (from calibration)
  const base = {
    shoulderW:  0.10,
    homeX:      0.50,
    floorY:     0.85,
    legLength:  0.30,
    stepReachX: 0.18,
    stepReachY: 0.075,
  };

  // Derived
  let radiusNorm = 0.06;

  // Live home base (updated every frame when landmarks visible)
  let liveHomeX = 0.50;
  let liveHomeY = 0.85;

  // Timer
  let tStart  = 0;
  let elapsed = 0;

  // Countdown
  let countdownStart = 0;
  let countdownTick  = -1;

  // Pop effects
  let popEffects: PopEffect[] = [];

  // Tier banner
  let tierBanner: TierBanner | null = null;

  // Pose lost
  let isPoseLost   = false;
  let lastPoseTime = 0;

  // ============================================================
  // Per-frame callback
  // ============================================================
  function _onFrame(lm: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (!running) return;

    const now = performance.now();

    // Pose-lost tracking
    if (lm) {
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

    if (phase === 'countdown') {
      _handleCountdown(lm, ctx, w, h, now);
    } else if (phase === 'playing') {
      _handlePlaying(lm, ctx, w, h, now);
    }
  }

  // ============================================================
  // Countdown (3-2-1 on canvas)
  // ============================================================
  function _handleCountdown(lm: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, now: number): void {
    ctx.clearRect(0, 0, w, h);
    if (lm) drawSkeleton(lm, ctx, w, h);

    const cdElapsed   = now - countdownStart;
    const remaining   = Math.max(0, COUNTDOWN_MS - cdElapsed);
    const val         = Math.ceil(remaining / 1000);

    if (val > 0 && val !== countdownTick) {
      countdownTick = val;
      sfxTick();
    }

    // Draw countdown text (counter-mirror so it reads correctly)
    ctx.save();
    ctx.scale(-1, 1);
    ctx.translate(-w, 0);
    const fontSize = Math.round(h * 0.22);
    ctx.font         = `bold ${fontSize}px "Space Grotesk", sans-serif`;
    ctx.textAlign    = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle    = val > 0 ? 'rgba(0,229,204,0.9)' : 'rgba(34,197,94,0.95)';
    ctx.shadowColor  = 'rgba(0,229,204,0.6)';
    ctx.shadowBlur   = 32;
    ctx.fillText(val > 0 ? String(val) : 'GO!', w / 2, h / 2);
    ctx.restore();

    if (cdElapsed >= COUNTDOWN_MS) {
      phase  = 'playing';
      tStart = now;
      sfxGo();
      speak('Go! Step on the green targets before they close!', 'high');
      _updateHUD(GAME.DURATION_S);
    }
  }

  // ============================================================
  // Playing phase
  // ============================================================
  function _handlePlaying(lm: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, now: number): void {
    if (finished) return;

    // Timer
    const remain = Math.max(0, GAME.DURATION_S - (now - tStart) / 1000);
    elapsed      = (now - tStart) / 1000;

    if (remain <= 0) {
      _endGame();
      return;
    }

    // Update live home base from current landmarks
    if (lm && !isPoseLost) {
      const la = lm[LM.L_ANK], ra = lm[LM.R_ANK];
      if (la && ra && (la.visibility ?? 0) >= 0.2 && (ra.visibility ?? 0) >= 0.2) {
        liveHomeX = (la.x + ra.x) / 2;
        liveHomeY = Math.max(la.y, ra.y);
      }
    }

    const homeX = liveHomeX;
    const homeY = liveHomeY;

    // ---- Spawn logic ----
    if (!greenTarget && !isiActive) {
      // Ready to spawn next green
      if (totalPresented < MAX_GREEN) {
        _spawnGreen(lm, now, homeX, homeY);
      }
    } else if (isiActive) {
      // Roll for red trap once per ISI (early in the ISI window)
      if (!isiRedRolled && !redTarget) {
        isiRedRolled = true;
        if (Math.random() < GAME.RED_TRAP_PROB) {
          _spawnRed(lm, now, homeX, homeY);
        }
      }
      // ISI expired → spawn next green
      if (now >= isiEnd) {
        isiActive    = false;
        isiRedRolled = false;
        if (totalPresented >= MAX_GREEN) {
          _endGame();
          return;
        }
        _spawnGreen(lm, now, homeX, homeY);
      }
    }

    // ---- Resolve active GREEN ----
    if (greenTarget && !greenTarget.resolved) {
      const t  = greenTarget;
      const tx = t.spawnTX;    // use frozen spawn position — target stays where it appeared
      const ty = t.spawnTY;

      if (now - t.spawnT >= t.lifespan) {
        // Miss
        t.resolved = true;
        misses++;
        sfxMiss();
        _scheduleISI(now);
      } else if (lm && !isPoseLost) {
        for (const side of ['L', 'R'] as const) {
          if (t.feetOutsideAtSpawn[side] && _footInside(side, tx, ty, lm)) {
            t.resolved = true;
            const rtMs  = now - t.spawnT;
            reactionMs.push(rtMs);
            greenBusts++;
            if (totalPresented <= 12) hitsFirstHalf++; else hitsSecondHalf++;
            if (side === 'L') leftFootHits++; else rightFootHits++;
            const speedBonus = Math.max(0, Math.round(GAME.PTS_SPEED_MAX * (1 - rtMs / t.lifespan)));
            hudScore += GAME.PTS_GREEN + speedBonus;
            popEffects.push({ x: tx * w, y: ty * h, startTime: now, color: '#22C55E', label: '+' + (GAME.PTS_GREEN + speedBonus) });
            sfxGreen(speedBonus);
            _scheduleISI(now);
            break;
          }
        }
      }
    }
    if (greenTarget?.resolved) greenTarget = null;

    // ---- Resolve active RED trap ----
    if (redTarget && !redTarget.resolved) {
      const rt  = redTarget;
      const rtx = rt.spawnTX;    // frozen
      const rty = rt.spawnTY;

      if (now - rt.spawnT >= rt.lifespan) {
        rt.resolved = true; // expired harmlessly
      } else if (lm && !isPoseLost) {
        for (const side of ['L', 'R'] as const) {
          if (rt.feetOutsideAtSpawn[side] && _footInside(side, rtx, rty, lm)) {
            rt.resolved = true;
            redBusts++;
            hudScore = Math.max(0, hudScore + GAME.PTS_RED);
            popEffects.push({ x: rtx * w, y: rty * h, startTime: now, color: '#ef4444', label: 'TRAP!' });
            sfxRed();
            break;
          }
        }
      }
    }
    if (redTarget?.resolved) redTarget = null;

    // ---- Render ----
    ctx.clearRect(0, 0, w, h);
    if (lm) drawSkeleton(lm, ctx, w, h);

    // Active green target
    if (greenTarget) {
      const t  = greenTarget;
      const tx = t.spawnTX;    // frozen — visual position matches hit-test position
      const ty = t.spawnTY;
      drawGreenTarget(ctx, tx * w, ty * h, radiusNorm * w, t.spawnT, now, t.lifespan);
    }

    // Active red trap
    if (redTarget) {
      const rt  = redTarget;
      const rtx = rt.spawnTX;    // frozen
      const rty = rt.spawnTY;
      drawRedTrap(ctx, rtx * w, rty * h, radiusNorm * w, rt.spawnT, now);
    }

    // Pop effects
    _renderPops(ctx, now);

    // Tier banner
    if (tierBanner && now < tierBanner.showUntil) {
      const fraction = (tierBanner.showUntil - now) / 1500;
      drawTierBanner(ctx, w, h, tierBanner.text, tierBanner.color, fraction);
    }

    // Pose-lost instruction
    if (isPoseLost) {
      drawCalibrationInstruction(ctx, w, h, 'Get back in frame!');
    }

    _updateHUD(remain);
  }

  // ============================================================
  // Spawn helpers
  // ============================================================
  function _spawnGreen(lm: NormalizedLandmark[] | null, now: number, homeX: number, homeY: number): void {
    if (totalPresented >= MAX_GREEN) return;

    const tier  = GAME.TIERS[tierIndex];
    const slot  = _pickSlot(lm, homeX, homeY);
    if (!slot) return;

    const spawnTX = homeX + slot.mX * base.stepReachX;   // absolute spawn position — frozen
    const spawnTY = homeY + slot.mY * base.stepReachY;
    const feetOutsideAtSpawn = {
      L: !_footInside('L', spawnTX, spawnTY, lm),
      R: !_footInside('R', spawnTX, spawnTY, lm),
    };

    greenTarget = {
      slotMX: slot.mX,
      slotMY: slot.mY,
      spawnTX,
      spawnTY,
      spawnT: now,
      lifespan: tier.lifespan,
      feetOutsideAtSpawn,
      resolved: false,
    };

    totalPresented++;
    tierPresented++;
    sfxSpawn();
  }

  function _spawnRed(lm: NormalizedLandmark[] | null, now: number, homeX: number, homeY: number): void {
    if (redTarget) return;

    const slot = _pickSlot(lm, homeX, homeY);
    if (!slot) return;

    const spawnTX = homeX + slot.mX * base.stepReachX;   // absolute spawn position — frozen
    const spawnTY = homeY + slot.mY * base.stepReachY;
    const feetOutsideAtSpawn = {
      L: !_footInside('L', spawnTX, spawnTY, lm),
      R: !_footInside('R', spawnTX, spawnTY, lm),
    };

    redTarget = {
      slotMX: slot.mX,
      slotMY: slot.mY,
      spawnTX,
      spawnTY,
      spawnT: now,
      lifespan: GAME.RED_TRAP_MS,
      feetOutsideAtSpawn,
      resolved: false,
    };
  }

  function _scheduleISI(now: number): void {
    // Check tier advance (before scheduling, using pre-advance tier count)
    const preTier = GAME.TIERS[tierIndex];
    if (tierPresented >= preTier.count && tierIndex < GAME.TIERS.length - 1) {
      tierIndex++;
      tierPresented = 0;
      const tierName  = GAME.TIERS[tierIndex].name;
      const colors    = ['#3b82f6', '#f59e0b', '#ef4444'];
      tierBanner      = { text: tierName + '!', showUntil: now + 1500, color: colors[tierIndex] };
      sfxGo();
      speak(tierName + '!', 'high');
    }

    isiActive    = true;
    isiEnd       = now + GAME.TIERS[tierIndex].isi;
    isiRedRolled = false;
  }

  function _pickSlot(lm: NormalizedLandmark[] | null, homeX: number, homeY: number): typeof SLOT_DEFS[number] | null {
    const usePrimary = Math.random() < GAME.PRIMARY_SLOT_PROB;
    let candidates = usePrimary
      ? SLOT_DEFS.filter(s => s.primary)
      : SLOT_DEFS.filter(s => !s.primary);

    // Prefer slots where neither foot is already inside
    if (lm) {
      const free = candidates.filter(s => {
        const sx = homeX + s.mX * base.stepReachX;
        const sy = homeY + s.mY * base.stepReachY;
        return !_footInside('L', sx, sy, lm) && !_footInside('R', sx, sy, lm);
      });
      if (free.length > 0) candidates = free;
    }

    return candidates[Math.floor(Math.random() * candidates.length)] || SLOT_DEFS[0];
  }

  // ============================================================
  // Hit detection — all math in raw normalized space
  // ============================================================
  function _footInside(side: 'L' | 'R', tx: number, ty: number, lm: NormalizedLandmark[] | null): boolean {
    if (!lm) return false;
    let foot: NormalizedLandmark | undefined = lm[side === 'L' ? LM.L_FOOT : LM.R_FOOT];
    if (!foot || (foot.visibility ?? 1) < 0.5) {
      foot = lm[side === 'L' ? LM.L_ANK : LM.R_ANK];
    }
    if (!foot) return false;
    return dist(foot, { x: tx, y: ty }) < (radiusNorm * GAME.STEP_HIT_K);
  }

  // ============================================================
  // Pop effects
  // ============================================================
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
  function _updateHUD(remain: number): void {
    const tier = GAME.TIERS[tierIndex];
    callbacks.onHUDUpdate({
      hudScore,
      tierIndex,
      tierName:      tier.name,
      remainSeconds: remain,
      greenBusts,
      redBusts,
    });
  }

  // ============================================================
  // Game end
  // ============================================================
  function _endGame(): void {
    if (finished) return;
    finished = true;
    running  = false;
    callbacks.stopDetectionLoop();
    cancelAllSpeech();
    playCompleteChime();

    const avg = reactionMs.length
      ? Math.round(reactionMs.reduce((a, b) => a + b, 0) / reactionMs.length)
      : null;

    const rawData: RawGameData = {
      testId:           'NN7',
      greenBusts,
      redBusts,
      misses,
      targetsPresented: 24,
      hitsFirstHalf,
      hitsSecondHalf,
      avgReactionMs:    avg,
      leftFootHits,
      rightFootHits,
      elapsed,
    };

    speak('Well done! Your footwork results are ready.');
    callbacks.onComplete(rawData);
  }

  // ============================================================
  // Public API
  // ============================================================
  return {
    start(calData: CalibrationData): void {
      void calData;

      // Lock baseline from calibration
      base.shoulderW  = calData.baseShoulderW  || 0.10;
      base.homeX      = calData.baseHomeX      || 0.50;
      base.floorY     = calData.baseFloorY     || 0.85;
      base.legLength  = calData.baseLegLength  || 0.30;
      base.stepReachX = calData.baseStepReachX || base.shoulderW * GAME.STEP_REACH_X_K;
      base.stepReachY = calData.baseStepReachY || base.legLength * GAME.STEP_REACH_Y_K * GAME.PERSP_K;
      radiusNorm = base.shoulderW * GAME.BALL_RADIUS_K;

      liveHomeX = base.homeX;
      liveHomeY = base.floorY;

      running        = true;
      finished       = false;
      phase          = 'countdown';
      tierIndex      = 0;
      tierPresented  = 0;
      totalPresented = 0;
      greenTarget    = null;
      redTarget      = null;
      isiActive      = false;
      isiEnd         = 0;
      isiRedRolled   = false;

      greenBusts     = 0;
      redBusts       = 0;
      misses         = 0;
      hudScore       = 0;
      reactionMs.length = 0;
      hitsFirstHalf  = 0;
      hitsSecondHalf = 0;
      leftFootHits   = 0;
      rightFootHits  = 0;

      tStart         = 0;
      elapsed        = 0;
      popEffects     = [];
      tierBanner     = null;
      isPoseLost     = false;
      lastPoseTime   = performance.now();
      countdownStart = performance.now();
      countdownTick  = -1;

      speak('Get ready!', 'high');
      callbacks.startDetectionLoop(_onFrame);
    },

    stop(): void {
      running = false;
      callbacks.stopDetectionLoop();
    },
  };
}
