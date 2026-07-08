// activity.ts — FA8 Horse Stance Side Bend game engine
//
// Phase machine (internal): playing(6 reps) → complete
// Clinical channels:
//   greenBusts (X-axis, ceiling 12): clean lateral-flexion tiers
//   redBusts   (Y-axis):             compensation events (fold/stance-rise)
//
// Policy: CSS scaleX(-1) on canvas; draw landmarks with raw lm.x * w. No JS flip.
// leanDeg sign: positive = user leans right (raw space). Validate with SIGN constant.
// Direct port of activity.js — DOM coupling replaced with callbacks.

import type { NormalizedLandmark, CalibrationData, RawGameData, HUDState, FrameCallback, PopEffect, TargetData, LeanSample } from './types';
import {
  drawSkeleton, drawTargetDisc, drawTiltIndicator,
  drawFoldLight, drawStanceLight, drawRepPips,
  drawBallPop, drawScoreLabel,
} from './ui';
import {
  sfxGreen, sfxRed, sfxGo, sfxMiss,
  playCompleteChime, speak, cancelAllSpeech,
} from './audio';

// ============================================================
// Constants (from build guide §14 — use verbatim)
// ============================================================
const LM = {
  NOSE:  0, L_SH: 11, R_SH: 12, L_EL: 13, R_EL: 14, L_WR: 15, R_WR: 16,
  L_HIP: 23, R_HIP: 24, L_KN: 25, R_KN: 26, L_ANK: 27, R_ANK: 28,
};

const GAME = {
  REPS:               6,
  TIERS_PER_BEND:     2,
  DURATION_S:         90,
  BALL_RADIUS_K:      0.55,
  // BACKUP 2026-07-08: 1.3 → 1.15 → 1.8 — user: "balls too close to me, hard to touch". Pushed the
  // targets further to the side (where the reaching hand actually goes during a deep side bend).
  SIDE_OUT_K:         1.8,
  // BACKUP 2026-07-07: was HIT_K: 1.15 → 1.4 (smoother pops). BACKUP 2026-07-08: 1.4 → 1.5 —
  // playtest showed even T1 was marginal; widened the reach zone a bit more. Rollback: restore 1.4.
  HIT_K:              1.5,
  LEAN_THRESHOLD_DEG: 14,
  // BACKUP 2026-07-08: FOLD_RATIO 0.80 → 0.70 (needs more shortening) + new FOLD_LEAN_MAX (was reusing
  // LEAN_THRESHOLD_DEG=14). A side bend also shortens the 2D torso, so fold false-fired at lean ~10-14°.
  // Now fold only fires when nearly upright (|lean| < 6°) AND the torso is clearly short. Rollback: 0.80/14.
  FOLD_RATIO:         0.70,
  FOLD_LEAN_MAX:      6,
  STANCE_RISE_TOL:    0.05,
  // ADDED 2026-07-08: squat gate via KNEE-BEND ANGLE (distance-independent, unlike the old raw hip-knee
  // gap which read "squatting" even while standing when the user is far from the camera). Knees must be
  // bent below this angle (standing ≈ 175°, real squat ≈ 110-140°). Tune via the [FRAME] kneeAngle log.
  KNEE_BEND_MAX:      155,
  // BACKUP 2026-07-08: was REP_WINDOW_MS: 4000 — a bit more time per rep to reach both tiers
  // (playtest: reps expired before the deep reach). Rollback: restore 4000.
  REP_WINDOW_MS:      5000,
  FAULT_CLEAR_FRAMES: 8,
  PTS_T1:             4,
  PTS_T2:             6,
  PTS_RED:           -5,
  EMA_LEAN:           0.4,
  EMA_CALIB:          0.1,
  // ADDED 2026-07-08: strict per-rep sequence. inSquat = hips within SQUAT_MAX_GAP of knee height
  // (a genuinely low squat); arms-overhead prep held for PREP_HOLD_MS before targets appear.
  SQUAT_MAX_GAP:      0.22,
  ARMS_UP_MARGIN:     0.03,
  PREP_HOLD_MS:       400,
};

const MAX_GREEN  = 12;
const SIDE_ORDER = ['R', 'L', 'R', 'L', 'R', 'L'];
// ADDED 2026-07-08: the two tiers sit this far BELOW the calibration hip (fraction of frame height).
// Stable + on-screen (locked at spawn). T2 is the deeper reach. BACKUP: were 0.10/0.20 — separated
// more (0.12/0.32) so the lower circle needs a genuinely deeper bend (was firing with T1). Tunable.
const TIER1_DROP = 0.12;
const TIER2_DROP = 0.32;
const SIGN       = 1;  // flip to -1 if lean sign inverted on device

const POSE_LOST_MS = 3000;
const POP_DURATION = 600;

// ============================================================
// Helpers
// ============================================================
const dist  = (a: { x: number; y: number }, b: { x: number; y: number }): number =>
  Math.hypot(a.x - b.x, a.y - b.y);
const ema   = (val: number, prev: number | null, alpha: number): number =>
  prev === null ? val : alpha * val + (1 - alpha) * prev;
const midpt = (a: NormalizedLandmark, b: NormalizedLandmark): { x: number; y: number } =>
  ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
// ADDED 2026-07-08: knee flexion angle (deg) at the knee, between thigh (knee→hip) and shin (knee→ankle).
// Scale-invariant → a reliable squat metric at any distance. Standing ≈ 175°, deep squat ≈ 100-140°.
const kneeAngle = (hip: NormalizedLandmark, knee: NormalizedLandmark, ankle: NormalizedLandmark): number => {
  const ax = hip.x - knee.x,   ay = hip.y - knee.y;
  const bx = ankle.x - knee.x, by = ankle.y - knee.y;
  const magA = Math.hypot(ax, ay), magB = Math.hypot(bx, by);
  if (magA === 0 || magB === 0) return 180;
  const cos = Math.max(-1, Math.min(1, (ax * bx + ay * by) / (magA * magB)));
  return Math.acos(cos) * 180 / Math.PI;
};

// ADDED 2026-07-07: lightweight console logging so the user can review logs AFTER playing (from the
// report screen — logs persist since game→report is a same-page React transition, no reload).
// Throttled per-category (~1 line / throttleMs) so it doesn't flood. Format: `[HorseStance][CAT] msg | {data}`.
// Rollback: delete this helper + its call sites.
const _dbgLast: Record<string, number> = {};
function dbg(category: string, message: string, data?: unknown, throttleMs = 500): void {
  const now = (typeof performance !== 'undefined' ? performance.now() : 0);
  if (throttleMs > 0) {
    const last = _dbgLast[category] ?? -Infinity;
    if (now - last < throttleMs) return;
    _dbgLast[category] = now;
  }
  const suffix = data !== undefined ? ' | ' + JSON.stringify(data) : '';
  console.log('[HorseStance][' + category + '] ' + message + suffix);
}

// ============================================================
// Public interfaces
// ============================================================
export interface ActivityCallbacks {
  startDetectionLoop: (cb: FrameCallback) => void;
  stopDetectionLoop:  () => void;
  onHUDUpdate:        (state: HUDState) => void;
  onPoseLost:         (lost: boolean) => void;
  onComplete:         (rawData: RawGameData) => void;
  // ADDED 2026-07-07: transient coaching warning (compensations). msg='' clears the banner.
  onWarning:          (msg: string) => void;
}

export interface ActivityEngine {
  start: (calData: CalibrationData) => void;
  stop:  () => void;
}

// ============================================================
// Factory
// ============================================================
export function createActivityEngine(callbacks: ActivityCallbacks): ActivityEngine {
  // Clinical
  let running           = false;
  let greenBusts        = 0;
  let redBusts          = 0;
  let misses            = 0;
  let leftBends         = 0;
  let rightBends        = 0;
  let peakLeanL         = 0;
  let peakLeanR         = 0;
  let foldFaults        = 0;
  let stanceRiseFaults  = 0;
  let hudScore          = 0;

  // Rep state
  let repIndex          = 0;
  let repResolved       = false;
  let spawnT            = 0;
  let tierDone          = { T1: false, T2: false };
  let compArmed         = true;
  let faultClearCount   = 0;
  let waitingForReturn  = false;
  // BACKUP 2026-07-08: removed `spawnOut` anti-cheat ({lT1,rT1,lT2,rT2}). Reason: it disabled the
  // hand that was already near a target at spawn — but the near-side targets appear right where that
  // hand hangs, so the correct hand was permanently disabled and real touches didn't count (playtest:
  // distT<hitR yet no HIT). validBend (lean > threshold toward the side) already prevents resting-cheat.
  // Rollback: restore the spawnOut state + its checks in _spawnRep/_processFrame.
  // ADDED 2026-07-08: strict per-rep sub-state machine. Each rep: 'prep' (squat + arms overhead) →
  // 'reach' (targets shown; bend sideways and touch with the bending-side hand). `repActive` = in reach.
  let repPhase: 'prep' | 'reach' = 'prep';
  let prepHoldStart     = 0;
  let prepAudioPlayed   = false;
  let repActive         = false;
  // ADDED 2026-07-08: target positions are LOCKED at spawn (stable + on-screen) and reused all rep,
  // instead of recomputed live from knee/ankle (which drifted off-screen, y>1). See _computeLockedTargets.
  let lockedT1: { x: number; y: number } | null = null;
  let lockedT2: { x: number; y: number } | null = null;

  // Signals
  let leanEMA: number | null = null;
  // ADDED 2026-07-07: user's real "right" direction in raw x (from shoulders). Used to sign the tilt
  // indicator + lean chart so "positive/right" always means the user's actual right (mirror-safe).
  let lastUserRightDir = 1;

  // Baseline (locked at calibration)
  const base = {
    shoulderW: 0.10,
    torso:     0.20,
    lowHipY:   0.70,
  };

  // Timer
  let tStart = 0;

  // Pose lost
  let isPoseLost  = false;
  let lastPoseTime = 0;

  // Pop effects
  let popEffects: PopEffect[] = [];

  // Cache for render when landmarks are null
  let lastT: TargetData | null = null;

  // ADDED 2026-07-07: production-HUD + report support.
  let leanSeries: LeanSample[] = [];   // {t, signed-lean-deg} for the Movement Over Time chart
  let lastLeanSample = 0;
  let currentInstruction = '';
  let lastWarning = '';                // last string sent to onWarning (dedup)
  const ANGLE_SAMPLE_MS  = 200;
  const ANGLE_SAMPLE_MAX = 400;

  function _emitWarning(msg: string): void {
    if (msg !== lastWarning) {
      lastWarning = msg;
      callbacks.onWarning(msg);
    }
  }

  // ============================================================
  // Per-frame callback
  // ============================================================
  function _onFrame(
    landmarks: NormalizedLandmark[] | null,
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
  ): void {
    if (!running) return;

    const now = performance.now();

    // Pose-lost tracking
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

    // Timer check
    const remain = Math.max(0, GAME.DURATION_S - (now - tStart) / 1000);
    if (remain <= 0 && running) {
      _endGame();
      return;
    }

    // Game logic (only when pose visible)
    let T: TargetData | null = null;
    if (landmarks && !isPoseLost) {
      T = _computeTargets(landmarks);
      if (T) {
        lastT = T;
        _processFrame(landmarks, T, now, w, h);
      }
    }

    // Render
    ctx.clearRect(0, 0, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);

    const renderT = T || lastT;
    // ADDED 2026-07-07: only draw the target discs while a rep is active (tappable). During
    // return-to-centre they're hidden so the user isn't shown targets they can't yet hit, and each
    // side's targets appear together with its spoken cue.
    if (renderT && repActive) {
      drawTargetDisc(ctx, renderT.T1.x * w, renderT.T1.y * h, renderT.radius * w, tierDone.T1, 'T1');
      drawTargetDisc(ctx, renderT.T2.x * w, renderT.T2.y * h, renderT.radius * w, tierDone.T2, 'T2');
    }

    // Live lean for indicator. ADDED 2026-07-07: sign by the user's real right so the needle points
    // toward the side they're actually bending to (matches the corrected target side).
    const leanDeg = (leanEMA ?? 0) * 180 / Math.PI;
    const displayLean = leanDeg * lastUserRightDir;
    drawTiltIndicator(ctx, w, h, displayLean, GAME.LEAN_THRESHOLD_DEG);

    if (renderT) {
      drawFoldLight(ctx, w, h, renderT.forwardFold);
      drawStanceLight(ctx, w, h, !renderT.inHorseStance);
    }

    drawRepPips(ctx, w, h, repIndex, tierDone, SIDE_ORDER);
    _renderPops(ctx, now);

    // ADDED 2026-07-07: throttled signed-lean sampling for the Movement Over Time chart.
    // Signed by the user's real right (displayLean) so the chart's "above 0 = right bend" is correct.
    if (!isPoseLost && now - lastLeanSample >= ANGLE_SAMPLE_MS && leanSeries.length < ANGLE_SAMPLE_MAX) {
      lastLeanSample = now;
      leanSeries.push({ t: Math.round((now - tStart) / 100) / 10, lean: Math.round(displayLean) });
    }

    // ADDED 2026-07-07/08: amber correction warnings — only during the REACH phase (fold/stance are
    // reach-phase concerns; during prep the bottom instruction guides the squat + arms).
    if (isPoseLost) {
      _emitWarning('STEP BACK — GET FULLY IN FRAME');
    } else if (repPhase === 'reach' && renderT && renderT.forwardFold) {
      _emitWarning('BEND SIDEWAYS, NOT FORWARD');
    } else if (repPhase === 'reach' && renderT && !renderT.inSquat) {
      _emitWarning('STAY LOW — KEEP YOUR SQUAT');
    } else {
      _emitWarning('');
    }

    // ADDED 2026-07-07/08: big bottom instruction, phase-aware.
    currentInstruction =
      repIndex >= GAME.REPS   ? 'DONE!'
      : waitingForReturn      ? 'RETURN TO CENTRE'
      : repPhase === 'prep'   ? 'SQUAT LOW & RAISE BOTH ARMS OVERHEAD'
      : SIDE_ORDER[repIndex] === 'R' ? 'BEND RIGHT — TOUCH BOTH CIRCLES →'
      : '← BEND LEFT — TOUCH BOTH CIRCLES';

    // ADDED 2026-07-07: throttled per-frame diagnostics — the key log for reviewing mirror / tapping /
    // scoring issues after a session. Shows lean, side, the valid-bend sub-checks, and how close each
    // wrist is to each target vs the hit radius.
    if (renderT && landmarks) {
      const hitR = renderT.radius * GAME.HIT_K;
      // Distance from the BENDING-SIDE hand (the one that must touch) to each tier.
      const bendHand = renderT.side === 'R' ? landmarks[LM.R_WR] : landmarks[LM.L_WR];
      const nd = (t: { x: number; y: number }): number | null =>
        bendHand ? Math.round(dist(bendHand, t) * 1000) / 1000 : null;
      const leanedTowardTarget = Math.sign(renderT.shoulderMid.x - renderT.hipMid.x) === renderT.sideSign;
      dbg('FRAME', 'tick', {
        rep: repIndex,
        phase: repPhase,
        side: renderT.side,
        sideSign: renderT.sideSign,
        leanDeg: Math.round(leanDeg * 10) / 10,
        leanedTowardTarget,
        inSquat: renderT.inSquat,
        kneeAngle: renderT.kneeAngle,
        armsOverhead: renderT.armsOverhead,
        forwardFold: renderT.forwardFold,
        distT1: nd(renderT.T1),
        distT2: nd(renderT.T2),
        hitR: Math.round(hitR * 1000) / 1000,
        waitingForReturn,
        poseLost: isPoseLost,
      });
    }

    _updateHUD(remain);
  }

  // ============================================================
  // Compute live targets and signals from landmarks
  // ============================================================
  function _computeTargets(lm: NormalizedLandmark[]): TargetData | null {
    const ls = lm[LM.L_SH], rs = lm[LM.R_SH];
    const lh = lm[LM.L_HIP], rh = lm[LM.R_HIP];
    const lk = lm[LM.L_KN],  rk = lm[LM.R_KN];
    const la = lm[LM.L_ANK], ra = lm[LM.R_ANK];

    if (!ls || !rs || !lh || !rh || !lk || !rk || !la || !ra) return null;
    if ((ls.visibility ?? 0) < 0.2 || (rs.visibility ?? 0) < 0.2) return null;

    const shoulderMid = midpt(ls, rs);
    const hipMid      = midpt(lh, rh);

    // Lean angle (signed: positive = user's right in raw space)
    const leanAngle = Math.atan2(shoulderMid.x - hipMid.x, hipMid.y - shoulderMid.y) * SIGN;
    leanEMA = ema(leanAngle, leanEMA, GAME.EMA_LEAN);

    // Forward-fold gate: torso foreshortens when pitching toward camera.
    // BACKUP 2026-07-08: was `const forwardFold = liveTorso < base.torso * GAME.FOLD_RATIO;`
    // Reason: a deep LATERAL side-bend also foreshortens the 2D torso, so it false-flagged FOLD at
    // large lean (playtest: 8 fold faults at −28°/−30°/−52°) — penalizing the exact motion the game
    // asks for. Only flag a fold when the torso is short AND lateral lean is small (a real forward
    // slouch), so deep side bends are not penalized. Rollback: restore the single-condition line.
    const liveTorso    = dist(shoulderMid, hipMid);
    const leanDegLocal = (leanEMA ?? 0) * 180 / Math.PI;
    // BACKUP 2026-07-08: fold gate used `< GAME.LEAN_THRESHOLD_DEG` (14°) → false-fired at the start of a
    // side bend. Now only when nearly upright (< FOLD_LEAN_MAX) + FOLD_RATIO tightened. Rollback: use 14°.
    const forwardFold  = (liveTorso < base.torso * GAME.FOLD_RATIO)
                         && Math.abs(leanDegLocal) < GAME.FOLD_LEAN_MAX;

    // BACKUP 2026-07-08: squat gate was `(kneeMid.y - hipMid.y) < SQUAT_MAX_GAP` — a RAW pixel gap that
    // read true even standing when the user is far from the camera (small body in frame). Now use the
    // scale-invariant KNEE-BEND ANGLE: both knees must be bent below KNEE_BEND_MAX. Rollback: restore gap.
    const kneeAngleL = kneeAngle(lh, lk, la);
    const kneeAngleR = kneeAngle(rh, rk, ra);
    const kneeAngleAvg = (kneeAngleL + kneeAngleR) / 2;
    const inSquat = kneeAngleAvg < GAME.KNEE_BEND_MAX;
    const inHorseStance = inSquat;  // existing consumers (rise-fault, stance light) now use the strict gate

    // ADDED 2026-07-08: arms-overhead prep gesture — both wrists above the shoulders.
    const lw = lm[LM.L_WR], rw = lm[LM.R_WR];
    const armsOverhead = !!(lw && rw
      && lw.y < shoulderMid.y - GAME.ARMS_UP_MARGIN
      && rw.y < shoulderMid.y - GAME.ARMS_UP_MARGIN);

    const side     = SIDE_ORDER[repIndex];
    // BACKUP 2026-07-07: was `const sideSign = side === 'R' ? +1 : -1;` (hard-coded raw-x direction).
    // Reason: MediaPipe labels landmarks by the person's true body side, so a fixed sign put the "R"
    // target on the user's LEFT for a normal front camera — "bend right" contradicted the real side
    // (left/right felt mirrored). Derive the user's real right direction in raw x from the shoulders
    // (rs=right shoulder, ls=left shoulder) so "R" is always the user's actual right, on any device.
    // Rollback: restore the hard-coded line above.
    const userRightDir = Math.sign(rs.x - ls.x) || 1;
    lastUserRightDir = userRightDir;
    const sideSign = side === 'R' ? userRightDir : -userRightDir;

    const radius   = base.shoulderW * GAME.BALL_RADIUS_K;
    const outX     = base.shoulderW * GAME.SIDE_OUT_K;

    // BACKUP 2026-07-08: targets used to be recomputed live from knee/ankle every frame and drifted
    // OFF-SCREEN (y>1 in playtest). Now they are LOCKED at spawn (see _spawnRep) and reused for the
    // whole rep. Here we just return those locked positions; before the first spawn we use a stable
    // provisional position anchored on the calibration hip. Rollback: restore the live thigh-based T1/T2.
    const T1 = lockedT1 ?? { x: hipMid.x + sideSign * outX,        y: Math.min(0.88, base.lowHipY + TIER1_DROP) };
    const T2 = lockedT2 ?? { x: hipMid.x + sideSign * outX * 1.05, y: Math.min(0.94, base.lowHipY + TIER2_DROP) };

    return { T1, T2, radius, forwardFold, inHorseStance, inSquat, armsOverhead, kneeAngle: Math.round(kneeAngleAvg), shoulderMid, hipMid, side, sideSign };
  }

  // ============================================================
  // Per-frame game logic
  // ============================================================
  function _processFrame(
    lm: NormalizedLandmark[],
    T: TargetData,
    now: number,
    w: number,
    h: number,
  ): void {
    const leanDeg = (leanEMA ?? 0) * 180 / Math.PI;

    // ── Return-to-centre gate → then PREP (ADDED 2026-07-08) ──
    if (waitingForReturn) {
      if (Math.abs(leanDeg) < GAME.LEAN_THRESHOLD_DEG * 0.4) {
        waitingForReturn = false;
        _enterPrep();
      }
      return; // don't process targets while waiting
    }

    // ── PREP phase: must squat low + raise both arms overhead before the targets appear ──
    if (repPhase === 'prep') {
      if (!prepAudioPlayed) {
        prepAudioPlayed = true;
        speak('Squat low and raise both arms overhead.', 'high');
      }
      currentInstruction = 'SQUAT LOW & RAISE BOTH ARMS OVERHEAD';
      if (T.inSquat && T.armsOverhead) {
        if (prepHoldStart === 0) prepHoldStart = now;
        if (now - prepHoldStart >= GAME.PREP_HOLD_MS) {
          _spawnRep(lm, T, now);   // → enters 'reach', locks targets, announces the bend
        }
      } else {
        prepHoldStart = 0;
      }
      dbg('PREP', 'waiting', { rep: repIndex, inSquat: T.inSquat, armsOverhead: T.armsOverhead });
      return;
    }

    // ── REACH phase ──
    const lWrist = lm[LM.L_WR];
    const rWrist = lm[LM.R_WR];
    if (!lWrist || !rWrist) return;
    // The touching hand must be the BENDING-SIDE hand (bend right → right hand; bend left → left hand).
    const bendHand = T.side === 'R' ? rWrist : lWrist;

    // ── Compensation check (while target active) ──
    if (compArmed) {
      if (T.forwardFold) {
        redBusts++;
        foldFaults++;
        hudScore = Math.max(0, hudScore + GAME.PTS_RED);
        compArmed = false;
        faultClearCount = 0;
        popEffects.push({ x: T.T1.x * w, y: T.T1.y * h, startTime: now, color: '#FF4D6A', label: 'FOLD' });
        sfxRed();
        dbg('COMP', 'forward-fold fault', { rep: repIndex, redBusts, foldFaults }, 0);
        // BACKUP 2026-07-07: removed `speak('Bend sideways, not forward!')` — spoken compensations
        // queued up and played late, burying the direction cues. The amber banner already shows this
        // live (driven by forwardFold). Kept sfxRed. Rollback: restore the speak() call.
      } else if (!T.inHorseStance) {
        redBusts++;
        stanceRiseFaults++;
        hudScore = Math.max(0, hudScore + GAME.PTS_RED);
        compArmed = false;
        faultClearCount = 0;
        popEffects.push({ x: T.hipMid.x * w, y: T.hipMid.y * h, startTime: now, color: '#FF4D6A', label: 'RISE' });
        sfxRed();
        dbg('COMP', 'stance-rise fault', { rep: repIndex, redBusts, stanceRiseFaults }, 0);
        // BACKUP 2026-07-07: removed `speak('Stay low — keep your stance!')` — shown live via the
        // amber banner (driven by inHorseStance); the speech desynced. Kept sfxRed. Rollback: restore.
      }
    } else {
      // Re-arm after clean frames
      if (!T.forwardFold && T.inHorseStance) {
        faultClearCount++;
        if (faultClearCount >= GAME.FAULT_CLEAR_FRAMES) {
          compArmed = true;
          faultClearCount = 0;
        }
      } else {
        faultClearCount = 0;
      }
    }

    // ── Green tier reach ──
    // BACKUP 2026-07-07: side check was `Math.sign(leanEMA) === (T.side === 'R' ? 1 : -1)` (fixed sign).
    // Now judged by "shoulders displaced toward the target side" using the body-derived T.sideSign, so
    // it matches the (now-corrected) target placement + spoken cue on any camera. Rollback: restore above.
    const leanedTowardTarget = Math.sign(T.shoulderMid.x - T.hipMid.x) === T.sideSign;
    // BACKUP 2026-07-08: validBend used T.inHorseStance (loose). Now requires a genuine squat (T.inSquat)
    // as well, so you can't score standing upright. Rollback: swap T.inSquat → T.inHorseStance.
    const validBend = Math.abs(leanDeg) > GAME.LEAN_THRESHOLD_DEG
                      && leanedTowardTarget
                      && !T.forwardFold
                      && T.inSquat;

    const tiers = [
      { key: 'T1' as const, pos: T.T1, pts: GAME.PTS_T1 },
      { key: 'T2' as const, pos: T.T2, pts: GAME.PTS_T2 },
    ];

    for (const tier of tiers) {
      if (tier.key === 'T2' && !tierDone.T1) continue; // tier order enforced
      if (tierDone[tier.key]) continue;

      const r       = T.radius * GAME.HIT_K;
      // ADDED 2026-07-08: only the BENDING-SIDE hand counts (touch the circles with the lower/leading
      // hand as you bend). BACKUP: previously either wrist within r counted.
      const handReached = dist(bendHand, tier.pos) < r;

      if (handReached && validBend) {
        tierDone[tier.key] = true;
        greenBusts++;
        hudScore += tier.pts;

        if (T.side === 'L') {
          leftBends++;
          peakLeanL = Math.max(peakLeanL, Math.abs(leanDeg));
        } else {
          rightBends++;
          peakLeanR = Math.max(peakLeanR, Math.abs(leanDeg));
        }

        const px = tier.pos.x * w;
        const py = tier.pos.y * h;
        popEffects.push({ x: px, y: py, startTime: now, color: '#22C55E', label: '+' + tier.pts });
        sfxGreen(tier.key);
        dbg('HIT', 'tier reached', { rep: repIndex, tier: tier.key, side: T.side, greenBusts, hudScore }, 0);

        if (tier.key === 'T2') {
          _advanceRep(now);
          return;
        }
      }
    }

    // ── Window expiry ──
    if (now - spawnT > GAME.REP_WINDOW_MS && !repResolved) {
      const bustedCount = (tierDone.T1 ? 1 : 0) + (tierDone.T2 ? 1 : 0);
      const missesAdded = GAME.TIERS_PER_BEND - bustedCount;
      misses += missesAdded;
      if (missesAdded > 0) sfxMiss();
      _advanceRep(now);
    }
  }

  // ============================================================
  // advanceRep
  // ============================================================
  function _advanceRep(now: number): void {
    void now;
    dbg('REP', 'rep resolved', { rep: repIndex, tierDone, greenBusts, misses }, 0);
    repResolved = true;
    repIndex++;

    if (repIndex >= GAME.REPS) {
      _endGame();
      return;
    }

    // Require return-to-centre before next rep. ADDED 2026-07-07: mark the rep inactive (targets
    // hidden) and announce the transition once, so audio + visuals stay in sync.
    waitingForReturn = true;
    repActive        = false;
    speak('Good — return to the centre.');
  }

  // ADDED 2026-07-08: enter the PREP phase for the current rep (squat + arms overhead required before
  // the targets appear). Called for rep 0 and after each return-to-centre.
  function _enterPrep(): void {
    repPhase        = 'prep';
    repActive       = false;
    prepHoldStart   = 0;
    prepAudioPlayed = false;
    lockedT1        = null;
    lockedT2        = null;
  }

  // Spawn the current rep's targets (enters the REACH phase)
  function _spawnRep(lm: NormalizedLandmark[], T: TargetData, now: number): void {
    void lm;
    repResolved     = false;
    tierDone        = { T1: false, T2: false };
    compArmed       = true;
    faultClearCount = 0;
    spawnT          = now;
    repPhase        = 'reach';  // ADDED 2026-07-08
    repActive       = true;     // targets become live/tappable now.

    // ADDED 2026-07-08: LOCK the two target positions for this whole rep, anchored on the calibration
    // hip Y (stable, so they can't drift below the frame like the old live knee/ankle version) and the
    // live hip X (so they stay centred on the user). Reused for draw + hit detection until the next rep.
    const outX = base.shoulderW * GAME.SIDE_OUT_K;
    lockedT1 = { x: T.hipMid.x + T.sideSign * outX,        y: Math.min(0.88, base.lowHipY + TIER1_DROP) };
    lockedT2 = { x: T.hipMid.x + T.sideSign * outX * 1.05, y: Math.min(0.94, base.lowHipY + TIER2_DROP) };

    // ADDED 2026-07-07: announce the side exactly when its targets appear (in sync with the visuals).
    const side = SIDE_ORDER[repIndex];
    dbg('SPAWN', 'rep targets live', {
      rep: repIndex, side, userRightDir: lastUserRightDir, sideSign: T.sideSign,
      T1: { x: Math.round(lockedT1.x * 1000) / 1000, y: Math.round(lockedT1.y * 1000) / 1000 },
      T2: { x: Math.round(lockedT2.x * 1000) / 1000, y: Math.round(lockedT2.y * 1000) / 1000 },
    }, 0);
    sfxGo();
    speak('Bend to the ' + (side === 'R' ? 'right' : 'left') + '!', 'high');
  }

  // ============================================================
  // Pop effects
  // ============================================================
  function _renderPops(ctx: CanvasRenderingContext2D, now: number): void {
    const alive: PopEffect[] = [];
    for (const pop of popEffects) {
      const age  = now - pop.startTime;
      if (age >= POP_DURATION) continue;
      const prog = age / POP_DURATION;
      drawBallPop(ctx, pop.x, pop.y, prog, pop.color);
      drawScoreLabel(ctx, pop.x, pop.y, prog, pop.label, pop.color);
      alive.push(pop);
    }
    popEffects = alive;
  }

  // ============================================================
  // HUD
  // ============================================================
  function _updateHUD(remain: number): void {
    const sideLabel = repIndex < GAME.REPS
      ? (SIDE_ORDER[repIndex] === 'R' ? 'Lean R →' : '← Lean L')
      : 'Done!';

    callbacks.onHUDUpdate({
      hudScore,
      repIndex,
      totalReps:  GAME.REPS,
      redBusts,
      greenBusts,
      remaining:  remain,
      side:       sideLabel,
      instruction: currentInstruction,
    });
  }

  // ============================================================
  // leanAsymmetry helper
  // ============================================================
  function _computeAsymmetry(): number {
    const l = peakLeanL;
    const r = peakLeanR;
    const maxLean = Math.max(l, r);
    if (maxLean === 0) return 0;
    return Math.abs(l - r) / maxLean;
  }

  // ============================================================
  // End game
  // ============================================================
  function _endGame(): void {
    if (!running) return;
    running = false;
    callbacks.stopDetectionLoop();
    cancelAllSpeech();
    playCompleteChime();

    const elapsed = (performance.now() - tStart) / 1000;
    const rawData: RawGameData = {
      testId:           'FA8',
      greenBusts,
      redBusts,
      misses,
      leftBends,
      rightBends,
      peakLeanL:        Math.round(peakLeanL * 10) / 10,
      peakLeanR:        Math.round(peakLeanR * 10) / 10,
      leanAsymmetry:    _computeAsymmetry(),
      foldFaults,
      stanceRiseFaults,
      elapsed,
      // ADDED 2026-07-07: signed-lean time-series for the Movement Over Time chart.
      leanSeries:       leanSeries.slice(),
    };

    dbg('END', 'game complete', rawData as unknown as Record<string, unknown>, 0);
    speak('Well done! Your side-bend results are ready.');
    callbacks.onComplete(rawData);
  }

  // suppress unused import (MAX_GREEN kept for parity with source)
  void MAX_GREEN;

  return {
    start(calData: CalibrationData): void {
      base.shoulderW = calData.baseShoulderW || 0.10;
      base.torso     = calData.baseTorso     || 0.20;
      base.lowHipY   = calData.baseLowHipY   || 0.70;

      running           = true;
      tStart            = performance.now();

      greenBusts        = 0;
      redBusts          = 0;
      misses            = 0;
      leftBends         = 0;
      rightBends        = 0;
      peakLeanL         = 0;
      peakLeanR         = 0;
      foldFaults        = 0;
      stanceRiseFaults  = 0;
      hudScore          = 0;

      repIndex          = 0;
      repResolved       = false;
      tierDone          = { T1: false, T2: false };
      compArmed         = true;
      faultClearCount   = 0;
      waitingForReturn  = false;
      spawnT            = performance.now();
      // ADDED 2026-07-08: start each rep in the PREP phase (squat + arms overhead) before targets.
      repPhase          = 'prep';
      prepHoldStart     = 0;
      prepAudioPlayed   = false;
      repActive         = false;
      lockedT1          = null;
      lockedT2          = null;

      leanEMA           = null;
      isPoseLost        = false;
      lastPoseTime      = performance.now();
      popEffects        = [];
      lastT             = null;

      // ADDED 2026-07-07: reset production-HUD/report state.
      leanSeries         = [];
      lastLeanSample     = 0;
      currentInstruction = '';
      lastWarning        = '';
      callbacks.onWarning('');

      dbg('CALIB', 'game started', {
        baseShoulderW: base.shoulderW, baseTorso: base.torso, baseLowHipY: base.lowHipY,
        sideOrder: SIDE_ORDER, reps: GAME.REPS, hitK: GAME.HIT_K, leanThreshold: GAME.LEAN_THRESHOLD_DEG,
      }, 0);
      // BACKUP 2026-07-07: was `speak('Go! Lean to the ' + SIDE_ORDER[0] + ' side ...')` — that spoke
      // the bare letter "R". Now a neutral start line; the actual side is announced by _spawnRep when
      // rep 0's targets appear (in sync). Rollback: restore the old line.
      speak('Get ready — bend to alternating sides. Stay low!', 'high');
      callbacks.startDetectionLoop(_onFrame);
    },

    stop(): void {
      running = false;
      callbacks.stopDetectionLoop();
    },
  };
}
