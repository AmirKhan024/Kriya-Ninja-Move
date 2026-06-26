// activity.ts — NN8 Snake Strike game engine
//
// Phase machine: idle → playing (3 tiers: Coil → Strike → Venom) → complete
//
// Clinical channels:
//   greenBusts (X-axis, ceiling 18): clean strikes; higher = better
//   redBusts   (Y-axis):             trap strikes + stance-rise events; fewer = better
//
// Policy: CSS scaleX(-1) on canvas; draw landmark raw coords (lm.x * w, lm.y * h). No JS flip.
// Direct port of activity.js — DOM coupling replaced with callbacks.

import type {
  NormalizedLandmark,
  CalibrationData,
  RawGameData,
  HUDState,
  FrameCallback,
  GreenTarget,
  RedTrap,
  PopEffect,
} from './types';
import {
  drawSkeleton,
  drawGreenTarget,
  drawRedTrap,
  drawBallPop,
  drawScoreLabel,
} from './ui';
import {
  sfxGreen, sfxRed, sfxSpawn, sfxMiss, sfxGo, sfxComplete,
  speak, cancelAllSpeech,
} from './audio';

// ============================================================
// Constants (build guide §4.1 — verbatim)
// ============================================================
const LM = {
  NOSE: 0, L_SH: 11, R_SH: 12, L_EL: 13, R_EL: 14, L_WR: 15, R_WR: 16,
  L_HIP: 23, R_HIP: 24, L_KN: 25, R_KN: 26, L_ANK: 27, R_ANK: 28,
};

const GAME = {
  TIERS: [
    { name: 'Coil',   count: 6, lifespan: 1800, isi: 450 },
    { name: 'Strike', count: 6, lifespan: 1300, isi: 350 },
    { name: 'Venom',  count: 6, lifespan: 800,  isi: 250 },
  ],
  TOTAL_GREEN:      18,
  DURATION_S:       75,
  BALL_RADIUS_K:    0.60,
  ARM_REACH_K:      1.8,
  OVERHEAD_RISE_K:  0.9,
  HIT_K:            1.15,
  RECOIL_K:         0.9,
  EXTEND_K:         0.7,
  STANCE_RISE_TOL:  0.05,
  FAULT_CLEAR_FRAMES: 8,
  RED_TRAP_PROB:    0.22,
  RED_TRAP_MS:      1100,
  PTS_GREEN:        5,
  PTS_SPEED_MAX:    3,
  PTS_RED:          -5,
  EMA_CALIB:        0.1,
};
const MAX_GREEN    = 18;
const MARGIN       = 0.05;
const POSE_LOST_MS = 3000;

// ============================================================
// Helper math (normalized space)
// ============================================================
function dist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
function midpt(a: NormalizedLandmark, b: NormalizedLandmark): { x: number; y: number } {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
function speedBonus(rt: number, life: number): number {
  return Math.round(GAME.PTS_SPEED_MAX * clamp(1 - rt / life, 0, 1));
}

// ============================================================
// Callbacks / Engine interfaces
// ============================================================
export interface ActivityCallbacks {
  startDetectionLoop: (cb: FrameCallback) => void;
  stopDetectionLoop:  () => void;
  onHUDUpdate:        (state: HUDState) => void;
  onPoseLost:         (lost: boolean) => void;
  onTierBanner:       (name: string) => void;
  onComplete:         (rawData: RawGameData) => void;
}

export interface ActivityEngine {
  start(calData: CalibrationData): void;
  stop():  void;
}

export function createActivityEngine(callbacks: ActivityCallbacks): ActivityEngine {
  // Baseline (locked at calibration)
  const base = {
    shoulderW:    0.10,
    coilHipY:     0.60,
    shoulderMidY: 0.35,
    floorY:       0.90,
    overheadY:    0.10,
    centreX:      0.50,
  };

  // Mutable canvas size — updated each frame
  let _w = 1280;
  let _h = 720;

  // State
  let running  = false;
  let finished = false;

  // Tier progression
  let tierIndex     = 0;
  let tierPresented = 0;
  let totalPresented = 0;

  // Active targets
  let active: GreenTarget | null = null;
  let trap:   RedTrap   | null   = null;
  let isiTimer: ReturnType<typeof setTimeout> | null = null;
  let bannerTimer: ReturnType<typeof setTimeout> | null = null;

  // Clinical counts
  let greenBusts       = 0;
  let redBusts         = 0;
  let misses           = 0;
  let trapStrikes      = 0;
  let stanceRiseFaults = 0;
  const reactionMs: number[] = [];
  let hitsFirstHalf    = 0;
  let hitsSecondHalf   = 0;
  let leftHandHits     = 0;
  let rightHandHits    = 0;

  // Gates
  let compArmed               = true;
  let recoiledSinceLastStrike = true;
  let lowFrames               = 0;

  // Display
  let hudScore = 0;
  let tStart   = 0;

  // Pose lost
  let isPoseLost   = false;
  let lastPoseTime = 0;

  // Pop effects
  let popEffects: PopEffect[] = [];

  // Last fresh landmarks (for spawn positioning)
  let lastLm: NormalizedLandmark[] | null = null;

  // ============================================================
  // wristInside — normalized space (build guide §4.7)
  // ============================================================
  function wristInside(side: 'L' | 'R', target: { x: number; y: number; radiusNorm: number }, lm: NormalizedLandmark[]): boolean {
    let w = lm[side === 'L' ? LM.L_WR : LM.R_WR];
    if ((w?.visibility ?? 1) < 0.5) w = lm[side === 'L' ? LM.L_EL : LM.R_EL];
    if (!w) return false;
    return dist(w, { x: target.x, y: target.y }) < target.radiusNorm * GAME.HIT_K;
  }

  // ============================================================
  // Recoil gate check (build guide §4.4)
  // ============================================================
  function recoiledCheck(lm: NormalizedLandmark[]): boolean {
    const armReach = base.shoulderW * GAME.ARM_REACH_K;
    for (const side of ['L', 'R'] as const) {
      const wr = lm[side === 'L' ? LM.L_WR : LM.R_WR];
      const sh = lm[side === 'L' ? LM.L_SH : LM.R_SH];
      if (!wr || !sh) continue;
      const d = dist(wr, sh);
      if (d < armReach * GAME.RECOIL_K && d < armReach * GAME.EXTEND_K) return true;
    }
    return false;
  }

  // ============================================================
  // Spawn logic (build guide §4.3)
  // ============================================================
  function _computeSpawnPos(): {
    targetX: number;
    targetY: number;
    radiusNorm: number;
    handsOutsideAtSpawn: { L: boolean; R: boolean };
  } {
    const lm = lastLm;
    let liveShoulderW = base.shoulderW;
    if (lm) {
      const ls = lm[LM.L_SH], rs = lm[LM.R_SH];
      if (ls && rs) liveShoulderW = dist(ls, rs);
    }

    const armReach   = base.shoulderW * GAME.ARM_REACH_K;
    const radiusNorm = liveShoulderW * GAME.BALL_RADIUS_K;

    const v = Math.random();
    let targetY = base.floorY + (base.overheadY - base.floorY) * v;
    const h = Math.random() * 2 - 1;
    let targetX = base.centreX + h * armReach;
    targetX = clamp(targetX, MARGIN, 1 - MARGIN);
    targetY = clamp(targetY, MARGIN, 1 - MARGIN);

    // Record which hands were OUTSIDE the disc at spawn (strike-from-outside rule)
    const handsOutsideAtSpawn = { L: true, R: true };
    if (lm) {
      for (const side of ['L', 'R'] as const) {
        let w = lm[side === 'L' ? LM.L_WR : LM.R_WR];
        if ((w?.visibility ?? 1) < 0.5) w = lm[side === 'L' ? LM.L_EL : LM.R_EL];
        if (w) {
          handsOutsideAtSpawn[side] = dist(w, { x: targetX, y: targetY }) >= radiusNorm * GAME.HIT_K;
        }
      }
    }

    return { targetX, targetY, radiusNorm, handsOutsideAtSpawn };
  }

  function spawnGreen(): void {
    if (finished || totalPresented >= MAX_GREEN) return;

    const tier = GAME.TIERS[tierIndex];
    const { targetX, targetY, radiusNorm, handsOutsideAtSpawn } = _computeSpawnPos();

    active = {
      kind: 'green',
      x: targetX, y: targetY, radiusNorm,
      spawnT:   performance.now(),
      lifespan: tier.lifespan,
      handsOutsideAtSpawn,
      resolved: false,
    };

    totalPresented++;
    tierPresented++;
    sfxSpawn();
  }

  function spawnTrap(): void {
    if (finished || trap) return;

    const { targetX, targetY, radiusNorm, handsOutsideAtSpawn } = _computeSpawnPos();

    trap = {
      kind: 'red',
      x: targetX, y: targetY, radiusNorm,
      spawnT:   performance.now(),
      lifespan: GAME.RED_TRAP_MS,
      handsOutsideAtSpawn,
      resolved: false,
    };
  }

  function despawn(): void {
    active = null;
  }

  function despawnTrap(): void {
    trap = null;
  }

  // ============================================================
  // Schedule next green after ISI (build guide §4.8)
  // ============================================================
  function scheduleNext(): void {
    if (finished || totalPresented >= MAX_GREEN) return;

    // Tier advance check (before scheduling the next spawn)
    if (tierPresented >= GAME.TIERS[tierIndex].count) {
      tierIndex++;
      tierPresented = 0;
      if (tierIndex < GAME.TIERS.length) {
        const tierName = GAME.TIERS[tierIndex].name;
        _showTierBanner(tierName);
        sfxGo();
        speak(tierName + ' mode — faster!', 'high');
      }
    }

    if (tierIndex >= GAME.TIERS.length || totalPresented >= MAX_GREEN) return;

    const tier = GAME.TIERS[tierIndex];
    isiTimer = setTimeout(() => {
      if (finished) return;
      // Maybe spawn red trap
      if (Math.random() < GAME.RED_TRAP_PROB && !trap) spawnTrap();
      spawnGreen();
    }, tier.isi);
  }

  // ============================================================
  // Register events
  // ============================================================
  function registerGreen(bonus: number): void {
    hudScore += GAME.PTS_GREEN + bonus;
    const px = active ? active.x * _w : 0;
    const py = active ? active.y * _h : 0;
    popEffects.push({
      x: px, y: py,
      startTime: performance.now(),
      color: '#22C55E',
      label: '+' + (GAME.PTS_GREEN + bonus),
    });
    sfxGreen(bonus);
  }

  function registerRed(reason: 'trap' | 'rise'): void {
    hudScore = Math.max(0, hudScore + GAME.PTS_RED);
    const src = reason === 'trap' ? trap : null;
    const px = src ? src.x * _w : _w / 2;
    const py = src ? src.y * _h : _h / 2;
    popEffects.push({
      x: px, y: py,
      startTime: performance.now(),
      color: '#FF4D6A',
      label: reason === 'trap' ? 'TRAP!' : 'RISE!',
    });
    sfxRed();
    if (reason === 'rise') speak('Stay low!');
  }

  // ============================================================
  // Per-frame callback (build guide §4.6)
  // ============================================================
  function _onFrame(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (!running) return;

    _w = w;
    _h = h;

    const now = performance.now();

    // Pose-lost tracking
    if (landmarks) {
      lastLm       = landmarks;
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

    // ---- GAME LOGIC (fresh landmarks only) ----
    if (landmarks) {
      const lm = landmarks;
      const ls = lm[LM.L_SH], rs = lm[LM.R_SH];
      const lh = lm[LM.L_HIP], rh = lm[LM.R_HIP];
      const lk = lm[LM.L_KN], rk = lm[LM.R_KN];

      if (ls && rs && lh && rh && lk && rk) {
        const hipMid = midpt(lh, rh);

        // Low stance gate (build guide §4.5)
        const inLowStance = hipMid.y > base.coilHipY - GAME.STANCE_RISE_TOL;

        // STANCE-RISE compensation (build guide §4.6 — independent, hysteresis)
        if (!inLowStance && compArmed) {
          redBusts++;
          stanceRiseFaults++;
          registerRed('rise');
          compArmed = false;
        }
        if (inLowStance) {
          lowFrames++;
          if (lowFrames >= GAME.FAULT_CLEAR_FRAMES) compArmed = true;
        } else {
          lowFrames = 0;
        }

        // Recoil gate update
        if (recoiledCheck(lm)) recoiledSinceLastStrike = true;

        // ACTIVE GREEN target resolution (build guide §4.6)
        if (active && !active.resolved) {
          if (now - active.spawnT >= active.lifespan) {
            // MISS — window expired
            active.resolved = true;
            misses++;
            sfxMiss();
            despawn();
            _afterResolve();
          } else if (recoiledSinceLastStrike) {
            for (const hand of ['L', 'R'] as const) {
              if (active.handsOutsideAtSpawn[hand] && wristInside(hand, active, lm)) {
                if (inLowStance) {
                  // CLEAN STRIKE
                  active.resolved = true;
                  const rt = now - active.spawnT;
                  reactionMs.push(rt);
                  greenBusts++;
                  if (hand === 'L') leftHandHits++; else rightHandHits++;
                  if (totalPresented <= 9) hitsFirstHalf++; else hitsSecondHalf++;
                  recoiledSinceLastStrike = false;
                  const bonus = speedBonus(rt, active.lifespan);
                  registerGreen(bonus);
                  despawn();
                  _afterResolve();
                }
                break;
              }
            }
          }
        }

        // ACTIVE RED TRAP resolution (build guide §4.6)
        if (trap && !trap.resolved) {
          if (now - trap.spawnT >= trap.lifespan) {
            despawnTrap();  // expired safely
          } else {
            for (const hand of ['L', 'R'] as const) {
              if (trap.handsOutsideAtSpawn[hand] && wristInside(hand, trap, lm)) {
                redBusts++;
                trapStrikes++;
                registerRed('trap');
                despawnTrap();
                break;
              }
            }
          }
        }
      }
    }

    // Timer check (build guide §4.11 — <= guard, never ===)
    const remain = Math.max(0, GAME.DURATION_S - (now - tStart) / 1000);
    if (remain <= 0 && !finished) {
      _endGame();
      return;
    }

    // Finish when all 18 presented and active is resolved (build guide §4.6)
    if (totalPresented >= MAX_GREEN && !active && !finished) {
      // Wait one more frame to let final pop render, then end
      setTimeout(() => { if (!finished) _endGame(); }, 400);
      return;
    }

    // ---- RENDER ----
    ctx.clearRect(0, 0, w, h);

    if (landmarks) drawSkeleton(landmarks, ctx, w, h);

    // Active green target
    if (active && !active.resolved) {
      const elapsed = now - active.spawnT;
      drawGreenTarget(ctx, active.x * w, active.y * h, active.radiusNorm * w, elapsed, active.lifespan);
    }

    // Active red trap
    if (trap && !trap.resolved) {
      const elapsed = now - trap.spawnT;
      drawRedTrap(ctx, trap.x * w, trap.y * h, trap.radiusNorm * w, elapsed, trap.lifespan);
    }

    // Pop effects
    _renderPops(ctx, now);

    // HUD update
    callbacks.onHUDUpdate({
      hudScore,
      tierName:    tierIndex < GAME.TIERS.length ? GAME.TIERS[tierIndex].name : 'Done',
      tierIndex,
      greenBusts,
      redBusts,
      remaining:   remain,
      recoilReady: recoiledSinceLastStrike,
    });
  }

  // ============================================================
  // After a green resolves (hit or miss)
  // ============================================================
  function _afterResolve(): void {
    if (finished) return;
    if (totalPresented >= MAX_GREEN) return; // finish handled in frame loop
    scheduleNext();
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
  // Tier banner
  // ============================================================
  function _showTierBanner(name: string): void {
    if (bannerTimer) clearTimeout(bannerTimer);
    callbacks.onTierBanner(name);
    bannerTimer = setTimeout(() => {
      callbacks.onTierBanner('');
    }, 1500);
  }

  // ============================================================
  // Game end
  // ============================================================
  function _endGame(): void {
    if (finished) return;
    finished = true;
    running  = false;
    if (isiTimer) clearTimeout(isiTimer);
    if (bannerTimer) clearTimeout(bannerTimer);
    callbacks.stopDetectionLoop();
    cancelAllSpeech();
    sfxComplete();

    const elapsed = (performance.now() - tStart) / 1000;
    const meanArr = reactionMs;
    const avgReactionMs = meanArr.length
      ? Math.round(meanArr.reduce((a, b) => a + b, 0) / meanArr.length)
      : null;

    const rawData: RawGameData = {
      testId:           'NN8',
      greenBusts,
      redBusts,
      misses,
      targetsPresented: 18,
      trapStrikes,
      stanceRiseFaults,
      hitsFirstHalf,
      hitsSecondHalf,
      avgReactionMs,
      leftHandHits,
      rightHandHits,
      elapsed,
    };

    speak('Well done! Your Snake Strike results are ready.');
    callbacks.onComplete(rawData);
  }

  // ============================================================
  // Public API
  // ============================================================
  return {
    start(calData: CalibrationData): void {
      void calData;

      // Load baseline from calibration
      base.shoulderW    = calData.shoulderW    || 0.10;
      base.coilHipY     = calData.coilHipY     || 0.60;
      base.shoulderMidY = calData.shoulderMidY || 0.35;
      base.floorY       = calData.floorY       || 0.90;
      base.overheadY    = calData.overheadY    || 0.10;
      base.centreX      = calData.centreX      || 0.50;

      // Reset all state
      running  = true;
      finished = false;

      tierIndex      = 0;
      tierPresented  = 0;
      totalPresented = 0;
      active         = null;
      trap           = null;
      if (isiTimer) clearTimeout(isiTimer);
      if (bannerTimer) clearTimeout(bannerTimer);

      greenBusts       = 0;
      redBusts         = 0;
      misses           = 0;
      trapStrikes      = 0;
      stanceRiseFaults = 0;
      reactionMs.length = 0;
      hitsFirstHalf    = 0;
      hitsSecondHalf   = 0;
      leftHandHits     = 0;
      rightHandHits    = 0;

      compArmed               = true;
      recoiledSinceLastStrike = true;
      lowFrames               = 0;

      hudScore     = 0;
      tStart       = performance.now();
      isPoseLost   = false;
      lastPoseTime = performance.now();
      popEffects   = [];
      lastLm       = null;

      speak('Go! Strike the green targets, recoil your hand back, stay low!', 'high');
      callbacks.startDetectionLoop(_onFrame);
      scheduleNext();
    },

    stop(): void {
      running = false;
      callbacks.stopDetectionLoop();
    },
  };
}
