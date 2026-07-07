// activity.ts — FA6 Flamingo Shoulder Sunrise game engine
// Direct port of activity.js — DOM coupling replaced with callbacks.
//
// Phase state machine:
//   leg1_play → switch_prompt → lift_leg2 → leg2_play → complete
//
// Scoring per leg:
//   +5 per green ball pop; one pop per ball per rep cycle.
//   −5 per red ball pop (debounced; single leg drop ≠ multiple penalties).
//   A rep = both balls touched while arms up, then arms returned down.
//   5 reps per leg × 2 balls = max 10 green hits = max 50 net per leg.
//
// Key policies applied:
//   A: Mirror — CSS scaleX(-1) handles display; lm.x * w = canvas coords.
//   B: Audio on state-change only (transition guards).
//   C: Phase transitions use elapsed >= threshold + guard flag.
//   D: Lifted leg by ankle-Y asymmetry (leftAnkleY − rightAnkleY > 0.05).
//   G: EMA smoothing α=0.30 on shoulder, ankle, wrist Y.
//   H: Debounce penalty (one penalty per drop cycle).
//   I: Pose-lost after ≥3 s → pause scoring, resume on return.
//   O: Render order: clearRect → skeleton → balls → pop effects.

import type {
  NormalizedLandmark, CalibrationData, RawGameData, HUDState, FrameCallback, PopEffect,
} from './types';
import {
  drawSkeleton, drawGreenBall, drawRedBall, drawBallPop, drawScoreLabel,
  drawCalibrationInstruction, drawCalibrationGhost,
} from './ui';
import {
  playGreenBallPop, playRedBallPenalty, playRepComplete,
  playLegSwitch, playCompleteChime, playCalibrationBeep,
  playRisingTone, playCountdownTick, speak, cancelAllSpeech,
} from './audio';

// ============================================================
// Constants
// ============================================================
const MAX_REPS_PER_LEG   = 5;
// BACKUP 2026-07-07: was `const TOUCH_RADIUS = 42;`
// Reason: tap zone too tight — manager "couldn't tap the ball despite hand being on it". Widened for forgiveness. Rollback: restore 42.
const TOUCH_RADIUS       = 64;
const RED_BALL_RADIUS    = 22;
const GREEN_BALL_RADIUS  = 26;
// BACKUP 2026-07-07: was `const REACH_FACTOR = 0.85;`
// Reason: green balls sat too high/medial for a natural overhead-V reach — manager "balls too high to tap". Lowered so they land where the hand actually reaches. Rollback: restore 0.85.
const REACH_FACTOR       = 0.70;
const POSE_LOST_MS       = 3000;
const EMA_ALPHA          = 0.30;

const ARMS_UP_ENTER_OFFSET   = -0.02;
const ARMS_UP_EXIT_OFFSET    =  0.14;

const DROP_BAND_ENTER    = 0.05;
const DROP_BAND_EXIT     = 0.08;
const DROP_COOLDOWN_MS   = 1200;

const ANKLE_ASYM_ENTER   = 0.05;
const ANKLE_ASYM_EXIT    = 0.03;
const LIFT2_CONFIRM_MS   = 600;

const SWITCH_PROMPT_MS         = 4000;
const SWITCH_CALIB_TIMEOUT_MS  = 25000;

// ============================================================
// Callbacks and engine interfaces
// ============================================================
export interface ActivityCallbacks {
  startDetectionLoop: (cb: FrameCallback) => void;
  stopDetectionLoop:  () => void;
  onHUDUpdate:        (state: HUDState) => void;
  onPoseLost:         (lost: boolean) => void;
  onPhaseChange:      (phase: string) => void;
  onSwitchCountdown:  (secsLeft: number) => void;
  onLiftLeg2Checklist:(items: Array<{ label: string; pass: boolean }>) => void;
  onLiftLeg2Progress: (frac: number) => void;
  onLiftLeg2Message:  (msg: string) => void;
  onComplete:         (rawData: RawGameData) => void;
}

export interface ActivityEngine {
  start:   (calData: CalibrationData) => void;
  stop:    () => void;
}

function guardNaN(val: number, fallback: number): number {
  return (isNaN(val) || !isFinite(val)) ? fallback : val;
}

// ADDED 2026-07-07: lightweight console logging so the user can paste logs to diagnose
// tap/placement issues. Throttled per-category (~1 line / 500ms) to avoid flooding the console.
// Format matches the vanilla build: `[Flamingo][CATEGORY] message | {data}`.
// Rollback: delete this helper and its call sites.
const _dbgLast: Record<string, number> = {};
function dbg(category: string, message: string, data?: unknown, throttleMs = 500): void {
  const now = (typeof performance !== 'undefined' ? performance.now() : 0);
  if (throttleMs > 0) {
    const last = _dbgLast[category] ?? -Infinity;
    if (now - last < throttleMs) return;
    _dbgLast[category] = now;
  }
  const suffix = data !== undefined ? ' | ' + JSON.stringify(data) : '';
  console.log('[Flamingo][' + category + '] ' + message + suffix);
}

export function createActivityEngine(callbacks: ActivityCallbacks): ActivityEngine {
  let running    = false;
  let startTime  = 0;
  let phaseState = 'leg1_play';

  // Calibration values (loaded on start)
  let armLengthNorm      = 0.32;
  let leg1LiftedSide: 'left' | 'right' | null = null;
  let leg2LiftedSide: 'left' | 'right' | null = null;
  let standingAnkleYNorm = 0.88;
  let calDataRef: CalibrationData | null = null;

  // Leg-2 re-calibration state
  let leg2CalibStartTime    = 0;
  let leg2HoldStartTime     = 0;
  let leg2IsHolding         = false;
  let leg2RisingTonePlayed  = false;
  let leg2SmoothedAnkleYL: number | null = null;
  let leg2SmoothedAnkleYR: number | null = null;

  // Per-leg scoring
  let leg1GreenHits = 0, leg2GreenHits = 0;
  let leg1RedPops   = 0, leg2RedPops   = 0;
  let leg1Reps      = 0, leg2Reps      = 0;

  // Peak shoulder-flexion angles
  let paaLeftArm  = 0;
  let paaRightArm = 0;

  // Arm state machine
  let armsState     = 'down';
  let leftBallHit   = false;
  let rightBallHit  = false;

  // Audio transition guards
  let lastRepAlert    = 0;
  let switchAudioPlayed         = false;
  let leg1CompleteAudioPlayed   = false;
  let switchPromptStartTime     = 0;
  let switchPromptAudioPlayed   = false;
  let switchCountdownLastTick   = -1;

  // EMA-smoothed landmark positions (canvas px)
  let smLShoulder: { x: number; y: number } | null = null;
  let smRShoulder: { x: number; y: number } | null = null;
  let smLWristY: number | null = null;
  let smRWristY: number | null = null;
  let smLiftedAnkleY: number | null = null;

  // Red ball state
  let redBallDropped     = false;
  let lastRedPenaltyTime = 0;

  // Pop effects
  let popEffects: PopEffect[] = [];

  // Pose lost
  let isPoseLost   = false;
  let lastPoseTime = 0;

  // ──────────────────────────────────────────────────────────────
  // Helpers
  // ──────────────────────────────────────────────────────────────
  function _currentGreenHits(): number { return phaseState === 'leg1_play' ? leg1GreenHits : leg2GreenHits; }
  function currentReps():      number { return phaseState === 'leg1_play' ? leg1Reps : leg2Reps; }
  function addGreenHit():       void  { if (phaseState === 'leg1_play') leg1GreenHits++; else leg2GreenHits++; }
  function addRep():            void  { if (phaseState === 'leg1_play') leg1Reps++;      else leg2Reps++;      }
  function addRedPop():         void  { if (phaseState === 'leg1_play') leg1RedPops++;   else leg2RedPops++;   }

  function _updateHUD(): void {
    const legNum  = phaseState === 'leg1_play' ? 1 : 2;
    const hits    = phaseState === 'leg1_play' ? leg1GreenHits : leg2GreenHits;
    const reps    = phaseState === 'leg1_play' ? leg1Reps : leg2Reps;
    const redPops = phaseState === 'leg1_play' ? leg1RedPops : leg2RedPops;

    const leg1Net = Math.max(0, Math.min(50, leg1GreenHits * 5 - leg1RedPops * 5));
    const leg2Net = Math.max(0, Math.min(50, leg2GreenHits * 5 - leg2RedPops * 5));
    const total   = leg1Net + leg2Net;

    callbacks.onHUDUpdate({ legNum, greenHits: hits, reps, redPops, leg1Net, leg2Net, total, phaseState });
  }

  // Shoulder-flexion angle helper (RR1 convention: 0°=arm down, 180°=overhead)
  function shoulderFlexionDeg(shoulder: NormalizedLandmark, hip: NormalizedLandmark, wrist: NormalizedLandmark): number {
    if (!shoulder || !hip || !wrist) return 0;
    const ax = hip.x - shoulder.x,   ay = hip.y - shoulder.y;
    const bx = wrist.x - shoulder.x, by = wrist.y - shoulder.y;
    const dot = ax * bx + ay * by;
    const magA = Math.hypot(ax, ay), magB = Math.hypot(bx, by);
    if (magA === 0 || magB === 0) return 0;
    let cos = dot / (magA * magB);
    cos = Math.max(-1, Math.min(1, cos));
    return Math.acos(cos) * 180 / Math.PI;
  }

  // ──────────────────────────────────────────────────────────────
  // Play phase (shared for both legs)
  // ──────────────────────────────────────────────────────────────
  function _handlePlayPhase(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, now: number, legNum: number): void {
    // EMA-smooth landmark positions (Policy G)
    if (landmarks) {
      const ls  = landmarks[11], rs  = landmarks[12];
      const lw  = landmarks[15], rw  = landmarks[16];
      const la  = landmarks[27], ra  = landmarks[28];
      const alpha = EMA_ALPHA;

      if (ls && (ls.visibility ?? 0) >= 0.2) {
        smLShoulder = smLShoulder
          ? { x: alpha * ls.x * w + (1 - alpha) * smLShoulder.x,
              y: alpha * ls.y * h + (1 - alpha) * smLShoulder.y }
          : { x: ls.x * w, y: ls.y * h };
      }
      if (rs && (rs.visibility ?? 0) >= 0.2) {
        smRShoulder = smRShoulder
          ? { x: alpha * rs.x * w + (1 - alpha) * smRShoulder.x,
              y: alpha * rs.y * h + (1 - alpha) * smRShoulder.y }
          : { x: rs.x * w, y: rs.y * h };
      }
      if (lw && (lw.visibility ?? 0) >= 0.15) {
        smLWristY = smLWristY === null
          ? lw.y * h : alpha * lw.y * h + (1 - alpha) * smLWristY;
      }
      if (rw && (rw.visibility ?? 0) >= 0.15) {
        smRWristY = smRWristY === null
          ? rw.y * h : alpha * rw.y * h + (1 - alpha) * smRWristY;
      }

      // EMA for lifted ankle Y
      const liftedAnkle = (legNum === 1 ? leg1LiftedSide : leg2LiftedSide) === 'left' ? la : ra;
      if (liftedAnkle && (liftedAnkle.visibility ?? 0) >= 0.15) {
        smLiftedAnkleY = smLiftedAnkleY === null
          ? liftedAnkle.y : alpha * liftedAnkle.y + (1 - alpha) * smLiftedAnkleY;
      }

      // PAA — peak shoulder-flexion
      const flexL = shoulderFlexionDeg(landmarks[11], landmarks[23], landmarks[15]);
      const flexR = shoulderFlexionDeg(landmarks[12], landmarks[24], landmarks[16]);
      if (flexL > paaLeftArm)  paaLeftArm  = flexL;
      if (flexR > paaRightArm) paaRightArm = flexR;
    }

    // Green ball positions (dynamic, follow shoulders)
    const armPx = armLengthNorm * h * REACH_FACTOR;
    // BACKUP 2026-07-07: top clamp was `Math.max(8, …)` on both balls.
    // Reason: y=8 pinned the ball hard against the top edge, half-hidden and above natural reach.
    // Now clamp to GREEN_BALL_RADIUS + 6 so a clamped ball stays fully on-screen (detection uses this
    // same value, so it stays consistent). Rollback: restore Math.max(8, …).
    const GREEN_BALL_TOP_MARGIN = GREEN_BALL_RADIUS + 6;
    const greenBallL = smLShoulder
      ? { x: smLShoulder.x, y: Math.max(GREEN_BALL_TOP_MARGIN, smLShoulder.y - armPx) }
      : null;
    const greenBallR = smRShoulder
      ? { x: smRShoulder.x, y: Math.max(GREEN_BALL_TOP_MARGIN, smRShoulder.y - armPx) }
      : null;

    // Red ball position (fixed from calib)
    const liftedSide = legNum === 1 ? leg1LiftedSide : leg2LiftedSide;
    const redBallXNorm = calDataRef
      ? (liftedSide === 'left'
          ? (calDataRef.liftedAnkleXNorm_L ?? calDataRef.liftedAnkleXNorm)
          : (calDataRef.liftedAnkleXNorm_R ?? calDataRef.liftedAnkleXNorm))
      : 0.5;
    const redBallX = redBallXNorm * w;
    const redBallY = standingAnkleYNorm * h;

    // Arm state machine (up/down)
    const shoulderY = smLShoulder ? smLShoulder.y / h : 0.3;

    if (!isPoseLost && smLWristY !== null && smRWristY !== null) {
      const lWristYNorm = smLWristY / h;
      const rWristYNorm = smRWristY / h;

      if (armsState === 'down') {
        const upThresh = shoulderY + ARMS_UP_ENTER_OFFSET;
        if (lWristYNorm < upThresh || rWristYNorm < upThresh) {
          armsState    = 'up';
          leftBallHit  = false;
          rightBallHit = false;
        }
      } else if (armsState === 'up') {
        // Check ball hits while arms up
        if (landmarks && !isPoseLost) {
          const lw = landmarks[15];
          const li = landmarks[19];
          const rw = landmarks[16];
          const ri = landmarks[20];

          // Left ball (hit by left hand: wrist 15 or index 19)
          if (!leftBallHit && greenBallL) {
            for (const lm of [lw, li]) {
              if (!lm || (lm.visibility ?? 0) < 0.15) continue;
              const dx = lm.x * w - greenBallL.x;
              const dy = lm.y * h - greenBallL.y;
              if (Math.sqrt(dx * dx + dy * dy) < TOUCH_RADIUS) {
                leftBallHit = true;
                addGreenHit();
                popEffects.push({ x: greenBallL.x, y: greenBallL.y, startTime: now, color: '#22C55E', label: '+5' });
                playGreenBallPop();
                dbg('HIT', 'Left green ball popped', { leg: legNum, greenHits: _currentGreenHits() }, 0);
                break;
              }
            }
          }

          // Right ball (hit by right hand: wrist 16 or index 20)
          if (!rightBallHit && greenBallR) {
            for (const lm of [rw, ri]) {
              if (!lm || (lm.visibility ?? 0) < 0.15) continue;
              const dx = lm.x * w - greenBallR.x;
              const dy = lm.y * h - greenBallR.y;
              if (Math.sqrt(dx * dx + dy * dy) < TOUCH_RADIUS) {
                rightBallHit = true;
                addGreenHit();
                popEffects.push({ x: greenBallR.x, y: greenBallR.y, startTime: now, color: '#22C55E', label: '+5' });
                playGreenBallPop();
                dbg('HIT', 'Right green ball popped', { leg: legNum, greenHits: _currentGreenHits() }, 0);
                break;
              }
            }
          }
        }

        // Exit 'up' when BOTH wrists drop below down threshold (hysteresis)
        const downThresh = shoulderY + ARMS_UP_EXIT_OFFSET;
        if (smLWristY / h > downThresh && smRWristY / h > downThresh) {
          if (leftBallHit && rightBallHit) {
            addRep();
            const reps = currentReps();
            dbg('REP', 'Rep complete', { leg: legNum, reps }, 0);

            if (now - lastRepAlert > 500) {
              playRepComplete();
              lastRepAlert = now;
            }

            if (reps >= MAX_REPS_PER_LEG) {
              if (legNum === 1) {
                if (!leg1CompleteAudioPlayed) {
                  leg1CompleteAudioPlayed = true;
                }
                _transitionToSwitchPrompt(now);
              } else {
                phaseState = 'complete';
                callbacks.onPhaseChange('complete');
              }
            }
          }
          armsState    = 'down';
          leftBallHit  = false;
          rightBallHit = false;
        }
      }
    }

    // Red ball penalty detection (Policy H)
    if (!isPoseLost && smLiftedAnkleY !== null) {
      const dropZoneY    = standingAnkleYNorm - DROP_BAND_ENTER;
      const exitZoneY    = standingAnkleYNorm - DROP_BAND_EXIT;
      const isInDropZone = smLiftedAnkleY > dropZoneY;

      if (isInDropZone && !redBallDropped && (now - lastRedPenaltyTime > DROP_COOLDOWN_MS)) {
        redBallDropped     = true;
        lastRedPenaltyTime = now;
        addRedPop();
        popEffects.push({ x: redBallX, y: redBallY, startTime: now, color: '#FF4D6A', label: '-5' });
        playRedBallPenalty();
        dbg('PENALTY', 'Red ball drop', { leg: legNum, liftedAnkleY: Math.round((smLiftedAnkleY ?? 0) * 1000) / 1000 }, 0);
      } else if (!isInDropZone && smLiftedAnkleY < exitZoneY) {
        redBallDropped = false;
      }
    }

    // Throttled per-frame diagnostics — nearest hand→ball distance vs TOUCH_RADIUS.
    // Lets the user see WHY a ball did/didn't pop (distance too large, pose lost, ball clamped).
    if (landmarks) {
      const handDist = (ball: { x: number; y: number } | null, ...pts: (NormalizedLandmark | undefined)[]): number | null => {
        if (!ball) return null;
        let min = Infinity;
        for (const p of pts) {
          if (!p || (p.visibility ?? 0) < 0.15) continue;
          const dx = p.x * w - ball.x, dy = p.y * h - ball.y;
          min = Math.min(min, Math.sqrt(dx * dx + dy * dy));
        }
        return min === Infinity ? null : Math.round(min);
      };
      dbg('PLAY', 'frame', {
        leg: legNum,
        armsState,
        poseLost: isPoseLost,
        ballL: greenBallL ? [Math.round(greenBallL.x), Math.round(greenBallL.y)] : null,
        ballR: greenBallR ? [Math.round(greenBallR.x), Math.round(greenBallR.y)] : null,
        distL: handDist(greenBallL, landmarks[15], landmarks[19]),
        distR: handDist(greenBallR, landmarks[16], landmarks[20]),
        touchR: TOUCH_RADIUS,
      });
    }

    // Render (Policy O)
    ctx.clearRect(0, 0, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);
    if (greenBallL) drawGreenBall(ctx, greenBallL.x, greenBallL.y, GREEN_BALL_RADIUS, leftBallHit);
    if (greenBallR) drawGreenBall(ctx, greenBallR.x, greenBallR.y, GREEN_BALL_RADIUS, rightBallHit);
    drawRedBall(ctx, redBallX, redBallY, RED_BALL_RADIUS, redBallDropped);
    _renderPopEffects(ctx, now);

    _updateHUD();
  }

  // ──────────────────────────────────────────────────────────────
  // Switch prompt phase (between legs)
  // ──────────────────────────────────────────────────────────────
  function _transitionToSwitchPrompt(now: number): void {
    phaseState              = 'switch_prompt';
    switchPromptStartTime   = now;
    switchPromptAudioPlayed = false;
    switchCountdownLastTick = -1;
    switchAudioPlayed       = false;
    callbacks.onPhaseChange('switch_prompt');
  }

  function _handleSwitchPrompt(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, now: number): void {
    ctx.clearRect(0, 0, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);

    const elapsed   = now - switchPromptStartTime;
    const remaining = Math.max(0, SWITCH_PROMPT_MS - elapsed);
    const secsLeft  = Math.ceil(remaining / 1000);

    if (!switchPromptAudioPlayed) {
      switchPromptAudioPlayed = true;
      switchAudioPlayed       = true;
      playLegSwitch();
      speak('Great! Switch to your other leg and hold it lifted.', 'high');
    }
    void switchAudioPlayed;

    if (secsLeft <= 3 && secsLeft !== switchCountdownLastTick && secsLeft > 0) {
      switchCountdownLastTick = secsLeft;
      playCountdownTick();
    }

    callbacks.onSwitchCountdown(secsLeft);

    if (elapsed >= SWITCH_PROMPT_MS) {
      _transitionToLiftLeg2(now);
    }
  }

  // ──────────────────────────────────────────────────────────────
  // Lift-leg-2 re-calibration (inside activity)
  // ──────────────────────────────────────────────────────────────
  function _transitionToLiftLeg2(now: number): void {
    phaseState           = 'lift_leg2';
    leg2CalibStartTime   = now;
    leg2HoldStartTime    = 0;
    leg2IsHolding        = false;
    leg2RisingTonePlayed = false;
    leg2SmoothedAnkleYL  = null;
    leg2SmoothedAnkleYR  = null;

    const oppositeLabel = leg1LiftedSide === 'left' ? 'right' : 'left';
    callbacks.onPhaseChange('lift_leg2');
    callbacks.onLiftLeg2Message('Now lift your ' + oppositeLabel + ' leg to start leg 2');
    callbacks.onLiftLeg2Progress(0);
    callbacks.onLiftLeg2Checklist([
      { label: 'Upper body visible', pass: false },
      { label: 'Both feet visible',  pass: false },
      { label: oppositeLabel.charAt(0).toUpperCase() + oppositeLabel.slice(1) + ' leg lifted', pass: false },
    ]);
    speak('Now lift your ' + oppositeLabel + ' leg and hold it up.', 'high');
  }

  function _handleLiftLeg2(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number, now: number): void {
    ctx.clearRect(0, 0, w, h);
    drawCalibrationGhost(ctx, w, h);
    if (landmarks) drawSkeleton(landmarks, ctx, w, h);

    const elapsed = now - leg2CalibStartTime;

    // Timeout
    if (elapsed > SWITCH_CALIB_TIMEOUT_MS) {
      leg2LiftedSide = leg1LiftedSide === 'left' ? 'right' : 'left';
      _startLeg2Play();
      return;
    }

    if (!landmarks) {
      drawCalibrationInstruction(ctx, w, h, 'Step back into frame');
      callbacks.onLiftLeg2Progress(0);
      leg2HoldStartTime = 0;
      leg2IsHolding     = false;
      return;
    }

    const lAnkle    = landmarks[27];
    const rAnkle    = landmarks[28];
    const lShoulder = landmarks[11];
    const rShoulder = landmarks[12];

    const coreVis = lShoulder && rShoulder &&
      (lShoulder.visibility ?? 0) >= 0.25 &&
      (rShoulder.visibility ?? 0) >= 0.25;

    const anklesAvail = lAnkle && rAnkle &&
      (lAnkle.visibility ?? 0) >= 0.15 &&
      (rAnkle.visibility ?? 0) >= 0.15;

    // EMA smooth
    if (anklesAvail) {
      const alpha = EMA_ALPHA;
      leg2SmoothedAnkleYL = leg2SmoothedAnkleYL === null
        ? lAnkle.y : alpha * lAnkle.y + (1 - alpha) * leg2SmoothedAnkleYL;
      leg2SmoothedAnkleYR = leg2SmoothedAnkleYR === null
        ? rAnkle.y : alpha * rAnkle.y + (1 - alpha) * leg2SmoothedAnkleYR;
    }

    // Policy D: detect opposite leg
    const expectedSide = leg1LiftedSide === 'left' ? 'right' : 'left';
    let detectedSide: 'left' | 'right' | null = null;

    if (leg2SmoothedAnkleYL !== null && leg2SmoothedAnkleYR !== null) {
      const diff      = leg2SmoothedAnkleYL - leg2SmoothedAnkleYR;
      const threshold = leg2IsHolding ? ANKLE_ASYM_EXIT : ANKLE_ASYM_ENTER;
      if (diff > threshold)  detectedSide = 'right';
      if (diff < -threshold) detectedSide = 'left';
    }

    const isCorrectSide = detectedSide === expectedSide;
    const allPassed     = !!(coreVis && anklesAvail && isCorrectSide);

    const oppositeLabel = expectedSide.charAt(0).toUpperCase() + expectedSide.slice(1);

    callbacks.onLiftLeg2Checklist([
      { label: 'Upper body visible',              pass: !!coreVis },
      { label: 'Both feet visible',               pass: !!anklesAvail },
      { label: oppositeLabel + ' leg lifted',     pass: isCorrectSide },
    ]);

    let msg: string;
    if (!coreVis)                              msg = 'Upper body must be visible';
    else if (!anklesAvail)                     msg = 'Make sure both feet are in frame';
    else if (!isCorrectSide && detectedSide)   msg = 'Lift your ' + oppositeLabel + ' leg (other leg!)';
    else if (!isCorrectSide)                   msg = 'Lift your ' + oppositeLabel + ' leg to continue';
    else                                       msg = 'Hold still — ' + oppositeLabel + ' leg lifted!';

    drawCalibrationInstruction(ctx, w, h, msg);
    callbacks.onLiftLeg2Message(msg);

    if (allPassed) {
      if (!leg2IsHolding) {
        leg2HoldStartTime    = now;
        leg2IsHolding        = true;
        leg2RisingTonePlayed = false;
      }
      if (!leg2RisingTonePlayed) {
        playRisingTone(LIFT2_CONFIRM_MS);
        leg2RisingTonePlayed = true;
      }
      const held     = now - leg2HoldStartTime;
      const fraction = Math.min(1, held / LIFT2_CONFIRM_MS);
      callbacks.onLiftLeg2Progress(fraction);

      if (held >= LIFT2_CONFIRM_MS) {
        leg2LiftedSide = expectedSide;
        playCalibrationBeep();
        _startLeg2Play();
      }
    } else {
      leg2HoldStartTime    = 0;
      leg2IsHolding        = false;
      leg2RisingTonePlayed = false;
      callbacks.onLiftLeg2Progress(0);
    }
  }

  function _startLeg2Play(): void {
    phaseState     = 'leg2_play';
    armsState      = 'down';
    leftBallHit    = false;
    rightBallHit   = false;
    redBallDropped = false;
    lastRedPenaltyTime = 0;
    smLiftedAnkleY = null;

    callbacks.onPhaseChange('leg2_play');
    _updateHUD();
    speak('Leg 2 — go! Raise both arms to touch the green balls!', 'high');
  }

  // ──────────────────────────────────────────────────────────────
  // Pop effect rendering
  // ──────────────────────────────────────────────────────────────
  function _renderPopEffects(ctx: CanvasRenderingContext2D, now: number): void {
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

  // ──────────────────────────────────────────────────────────────
  // Game end
  // ──────────────────────────────────────────────────────────────
  function _endGame(): void {
    running = false;
    callbacks.stopDetectionLoop();
    cancelAllSpeech();
    playCompleteChime();

    const elapsed = performance.now() - startTime;

    const leg1Net = guardNaN(
      Math.max(0, Math.min(50, leg1GreenHits * 5 - leg1RedPops * 5)),
      0,
    );
    const leg2Net = guardNaN(
      Math.max(0, Math.min(50, leg2GreenHits * 5 - leg2RedPops * 5)),
      0,
    );
    const totalScore = guardNaN(leg1Net + leg2Net, 0);

    const rawData: RawGameData = {
      testId:        'FA6',
      leg1GreenHits: Math.min(10, leg1GreenHits),
      leg2GreenHits: Math.min(10, leg2GreenHits),
      leg1RedPops,
      leg2RedPops,
      leg1Net,
      leg2Net,
      totalScore,
      paaLeftArm:  Math.round(paaLeftArm),
      paaRightArm: Math.round(paaRightArm),
      liftedFirst: calDataRef?.liftedSide || 'left',
      elapsed:     Math.round(elapsed),
    };

    speak('Well done! Your results are ready.');
    callbacks.onComplete(rawData);
  }

  // ──────────────────────────────────────────────────────────────
  // Per-frame callback
  // ──────────────────────────────────────────────────────────────
  function onGameFrame(landmarks: NormalizedLandmark[] | null, ctx: CanvasRenderingContext2D, w: number, h: number): void {
    if (!running) return;

    const now = performance.now();

    // Pose-lost tracking (Policy I)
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

    // Route to phase handler
    switch (phaseState) {
      case 'leg1_play':     _handlePlayPhase(landmarks, ctx, w, h, now, 1); break;
      case 'switch_prompt': _handleSwitchPrompt(landmarks, ctx, w, h, now);  break;
      case 'lift_leg2':     _handleLiftLeg2(landmarks, ctx, w, h, now);      break;
      case 'leg2_play':     _handlePlayPhase(landmarks, ctx, w, h, now, 2);  break;
      case 'complete':      _endGame(); break;
    }
  }

  // ──────────────────────────────────────────────────────────────
  // Public API
  // ──────────────────────────────────────────────────────────────
  return {
    start(calData: CalibrationData): void {
      calDataRef         = calData;
      armLengthNorm      = calData.armLengthNorm;
      leg1LiftedSide     = calData.liftedSide;
      standingAnkleYNorm = calData.standingAnkleYNorm;

      running    = true;
      startTime  = performance.now();
      phaseState = 'leg1_play';

      leg1GreenHits = leg2GreenHits = 0;
      leg1RedPops   = leg2RedPops   = 0;
      leg1Reps      = leg2Reps      = 0;
      paaLeftArm    = paaRightArm   = 0;

      armsState    = 'down';
      leftBallHit  = false;
      rightBallHit = false;

      smLShoulder = null;
      smRShoulder = null;
      smLWristY   = null;
      smRWristY   = null;
      smLiftedAnkleY = null;

      redBallDropped     = false;
      lastRedPenaltyTime = 0;
      popEffects         = [];

      isPoseLost        = false;
      lastPoseTime      = performance.now();
      lastRepAlert      = 0;
      switchAudioPlayed = false;
      leg1CompleteAudioPlayed  = false;
      switchPromptAudioPlayed  = false;
      switchCountdownLastTick  = -1;

      leg2LiftedSide        = null;
      leg2CalibStartTime    = 0;
      leg2HoldStartTime     = 0;
      leg2IsHolding         = false;
      leg2RisingTonePlayed  = false;
      leg2SmoothedAnkleYL   = null;
      leg2SmoothedAnkleYR   = null;

      dbg('GAME', 'Leg 1 play started', {
        armLengthNorm, standingAnkleYNorm, leg1LiftedSide,
        REACH_FACTOR, TOUCH_RADIUS,
      }, 0);

      callbacks.onPhaseChange('leg1_play');
      _updateHUD();
      speak('Go! Raise both arms to touch the green balls. Keep your leg lifted!', 'high');
      callbacks.startDetectionLoop(onGameFrame);
    },

    stop(): void {
      running = false;
      callbacks.stopDetectionLoop();
    },
  };
}
