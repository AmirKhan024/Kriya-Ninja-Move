// activity.js — FA6 Flamingo Shoulder Sunrise game engine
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

import { debugLog, debugWarn, debugError, guardNaN, DEBUG_CONFIG } from './debug.js';
import { startDetectionLoop, stopDetectionLoop } from './mediapipe.js';
import { calibrationData } from './calibration.js';
import {
  // BACKUP 2026-07-07: drawCalibrationInstruction removed from import — no longer drawn on canvas (issue #2).
  drawSkeleton, drawGreenBall, drawRedBall,
  drawBallPop, drawScoreLabel,
  drawCalibrationGhost, updateCalibrationChecklist,
  updateCalibrationProgress
} from './ui.js';
import {
  playGreenBallPop, playRedBallPenalty, playRepComplete,
  playLegSwitch, playCompleteChime, playCalibrationBeep,
  playRisingTone, playCountdownTick, speak, cancelAllSpeech
} from './audio.js';
import { onActivityComplete } from './app.js';

// ============================================================
// Constants
// ============================================================
const MAX_REPS_PER_LEG   = 5;
// BACKUP 2026-07-07: was `const TOUCH_RADIUS = 42;` — widened tap zone for forgiveness
// (manager: "couldn't tap the ball despite hand being on it"). Rollback: restore 42.
const TOUCH_RADIUS       = 64;   // canvas px — green ball touch zone radius
const RED_BALL_RADIUS    = 22;   // canvas px — red ball visual size
const GREEN_BALL_RADIUS  = 26;   // canvas px — green ball visual size
// Green ball sits at REACH_FACTOR × the user's shoulder→fingertip reach.
// ≤ 1.0 guarantees it is never beyond arm length (manager's requirement). Tune 0.80–0.95 in playtest.
// BACKUP 2026-07-07: was `const REACH_FACTOR = 0.85;` — lowered so overhead balls land within
// natural reach (manager: "balls too high to tap"). Rollback: restore 0.85.
const REACH_FACTOR       = 0.70;
const POSE_LOST_MS       = 3000; // ms before pose-lost warning
const EMA_ALPHA          = 0.30; // landmark smoothing (Policy G)

// Arms-up detection thresholds (relative to shoulder Y, normalized)
const ARMS_UP_ENTER_OFFSET   = -0.02;  // wrist above (shoulderY + offset) → "up"
const ARMS_UP_EXIT_OFFSET    =  0.14;  // wrist below (shoulderY + offset) → "down" (hysteresis)

// Red ball drop detection
// BACKUP 2026-07-07: DROP_BAND_ENTER/EXIT (0.05/0.08) drove the OLD ankle-vs-standing drop test.
// Reason: feet leave frame (ankle Y > 1.0) so ankle-based drops never fired (issue #1). Detection
// is now knee-relative (below). Kept for rollback. Rollback: restore the ankle block in play phase.
const DROP_BAND_ENTER = 0.05;
const DROP_BAND_EXIT  = 0.08;
const DROP_COOLDOWN_MS = 1200;  // Policy H: debounce gap between consecutive penalties

// ADDED 2026-07-07: knee-relative drop detection (issue #1). Knees stay in frame even when feet don't.
// activeAsym = (standingKneeY − liftedKneeY)/torso. Penalty when it falls below ENTER; must climb
// back above EXIT before re-arming (hysteresis). Wrong-leg (issue #3) uses the side sign.
const KNEE_DROP_ENTER    = 0.06;
const KNEE_DROP_EXIT     = 0.15;
const WRONG_LEG_ASYM     = 0.10;
const WRONG_LEG_CONFIRM_MS = 800;
const WRONG_LEG_REPEAT_MS  = 4000;

// Leg-lift detection for leg 2
const ANKLE_ASYM_ENTER = 0.05;
const ANKLE_ASYM_EXIT  = 0.03;
const LIFT2_CONFIRM_MS = 600;

// Switch prompt countdown
const SWITCH_PROMPT_MS = 4000;
const SWITCH_CALIB_TIMEOUT_MS = 25000;

// ============================================================
// State
// ============================================================
let running   = false;
let startTime = 0;
let phaseState = 'leg1_play';  // leg1_play | switch_prompt | lift_leg2 | leg2_play | complete

// Calibration values (loaded from calibrationData on start)
let armLengthNorm      = 0.32;
let leg1LiftedSide     = null;   // 'left' | 'right'
let leg2LiftedSide     = null;
let standingAnkleYNorm = 0.88;
let liftedAnkleXNorm   = 0.5;   // for leg 1

// Leg-2 re-calibration state
let leg2CalibStartTime  = 0;
let leg2HoldStartTime   = 0;
let leg2IsHolding       = false;
let leg2RisingTonePlayed = false;
let leg2SmoothedAnkleYL = null;
let leg2SmoothedAnkleYR = null;
let leg2DetectedSide    = null;

// Per-leg scoring
let leg1GreenHits = 0;
let leg2GreenHits = 0;
let leg1RedPops   = 0;
let leg2RedPops   = 0;
let leg1Reps      = 0;
let leg2Reps      = 0;

// Peak shoulder-flexion angles (deg) — updated every frame while pose present
let paaLeftArm  = 0;   // peak left-arm shoulder-flexion angle across whole session
let paaRightArm = 0;   // peak right-arm shoulder-flexion angle across whole session

// Current leg metrics (references to active leg)
function currentGreenHits()    { return phaseState === 'leg1_play' ? leg1GreenHits : leg2GreenHits; }
function currentReps()         { return phaseState === 'leg1_play' ? leg1Reps : leg2Reps; }
function addGreenHit()         { if (phaseState === 'leg1_play') leg1GreenHits++; else leg2GreenHits++; }
function addRep()              { if (phaseState === 'leg1_play') leg1Reps++;      else leg2Reps++;      }
function addRedPop()           { if (phaseState === 'leg1_play') leg1RedPops++;   else leg2RedPops++;   }

// Arm state machine
let armsState       = 'down';  // 'down' | 'up'
let leftBallHit     = false;
let rightBallHit    = false;

// Audio transition guards (Policy B)
let lastArmsUpAlert  = false;
let lastRepAlert     = 0;
let lastDropAlert    = 0;
let switchAudioPlayed = false;
let leg1CompleteAudioPlayed = false;

// EMA-smoothed landmark positions (canvas px)
let smLShoulder = null, smRShoulder = null;  // {x, y} per shoulder
let smLWristY   = null, smRWristY   = null;
let smLiftedAnkleY = null;  // smoothed Y of the currently lifted ankle (normalized)

// Red ball state
let redBallDropped      = false;   // currently in penalty zone
let lastRedPenaltyTime  = 0;       // Policy H: debounce
// ADDED 2026-07-07: knee-relative drop + wrong-leg state.
let smKneeSideAsym      = null;    // (rKneeY − lKneeY)/torso; + when LEFT knee higher
let wrongLegSince       = 0;
let lastWrongLegWarn    = 0;

// Green ball pop effects [{x, y, progress, color, label}]
let popEffects = [];

// Pose lost
let isPoseLost   = false;
let lastPoseTime = 0;

// Switch prompt
let switchPromptStartTime = 0;
let switchPromptAudioPlayed = false;
let switchCountdownLastTick = -1;

// ============================================================
// Entry point (called by app.js after calibration)
// ============================================================
export function startActivity() {
  debugLog('GAME', 'Starting FA6 Flamingo Shoulder Sunrise');

  // Load calibration data
  armLengthNorm      = calibrationData.armLengthNorm;
  leg1LiftedSide     = calibrationData.liftedSide;
  standingAnkleYNorm = calibrationData.standingAnkleYNorm;
  liftedAnkleXNorm   = calibrationData.liftedAnkleXNorm;

  debugLog('GAME', 'Calib loaded', {
    armLengthNorm, leg1LiftedSide, standingAnkleYNorm, liftedAnkleXNorm
  });

  // Reset all state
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
  // ADDED 2026-07-07: reset knee-drop / wrong-leg state.
  smKneeSideAsym   = null;
  wrongLegSince    = 0;
  lastWrongLegWarn = 0;

  redBallDropped      = false;
  lastRedPenaltyTime  = 0;
  popEffects          = [];

  isPoseLost        = false;
  lastPoseTime      = performance.now();
  lastArmsUpAlert   = false;
  lastRepAlert      = 0;
  lastDropAlert     = 0;
  switchAudioPlayed = false;
  leg1CompleteAudioPlayed = false;
  switchPromptAudioPlayed  = false;
  switchCountdownLastTick  = -1;

  leg2LiftedSide        = null;
  leg2CalibStartTime    = 0;
  leg2HoldStartTime     = 0;
  leg2IsHolding         = false;
  leg2RisingTonePlayed  = false;
  leg2SmoothedAnkleYL   = null;
  leg2SmoothedAnkleYR   = null;
  leg2DetectedSide      = null;

  // Show HUD, hide calibration overlay
  document.getElementById('calibration-overlay').classList.add('hidden');
  document.getElementById('activity-hud').classList.remove('hidden');
  document.getElementById('pose-lost').classList.add('hidden');
  document.getElementById('switch-overlay').classList.add('hidden');

  _updateHUD();
  speak('Go! Raise both arms to touch the green balls. Keep your leg lifted!', 'high');
  startDetectionLoop(onGameFrame);
}

export function stopActivity() {
  running = false;
  stopDetectionLoop();
}

export function forceComplete() {
  if (!running) return;
  _endGame();
}

// ============================================================
// Per-frame callback
// ============================================================
function onGameFrame(landmarks, ctx, w, h) {
  if (!running) return;

  const now = performance.now();

  // ---- Pose-lost tracking (Policy I) ----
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
      debugWarn('POSE', 'Lost — pausing scoring');
    }
  }

  // ---- Route to phase handler ----
  switch (phaseState) {
    case 'leg1_play':    _handlePlayPhase(landmarks, ctx, w, h, now, 1); break;
    case 'switch_prompt': _handleSwitchPrompt(landmarks, ctx, w, h, now);  break;
    case 'lift_leg2':    _handleLiftLeg2(landmarks, ctx, w, h, now);       break;
    case 'leg2_play':    _handlePlayPhase(landmarks, ctx, w, h, now, 2);   break;
    case 'complete':     _endGame(); break;
  }
}

// ============================================================
// Shoulder-flexion angle helper (RR1 convention: 0°=arm down, 180°=overhead)
// Uses NORMALISED landmark coords (.x and .y are 0..1).
// ============================================================
function shoulderFlexionDeg(shoulder, hip, wrist) {
  if (!shoulder || !hip || !wrist) return 0;
  const ax = hip.x - shoulder.x,   ay = hip.y - shoulder.y;     // torso-down vector
  const bx = wrist.x - shoulder.x, by = wrist.y - shoulder.y;   // arm vector
  const dot = ax * bx + ay * by;
  const magA = Math.hypot(ax, ay), magB = Math.hypot(bx, by);
  if (magA === 0 || magB === 0) return 0;
  let cos = dot / (magA * magB);
  cos = Math.max(-1, Math.min(1, cos));
  return Math.acos(cos) * 180 / Math.PI;
}

// ============================================================
// Play phase (shared for both legs)
// ============================================================
function _handlePlayPhase(landmarks, ctx, w, h, now, legNum) {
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

    // EMA for lifted ankle Y (normalized) — for red ball detection
    const liftedAnkle = (legNum === 1 ? leg1LiftedSide : leg2LiftedSide) === 'left' ? la : ra;
    if (liftedAnkle && (liftedAnkle.visibility ?? 0) >= 0.15) {
      smLiftedAnkleY = smLiftedAnkleY === null
        ? liftedAnkle.y : alpha * liftedAnkle.y + (1 - alpha) * smLiftedAnkleY;
    }

    // Peak shoulder-flexion angle capture (PAA) — BlazePose indices L:11,23,15 R:12,24,16
    const flexL = shoulderFlexionDeg(landmarks[11], landmarks[23], landmarks[15]);
    const flexR = shoulderFlexionDeg(landmarks[12], landmarks[24], landmarks[16]);
    if (flexL > paaLeftArm)  paaLeftArm  = flexL;
    if (flexR > paaRightArm) paaRightArm = flexR;

    // ADDED 2026-07-07: knee side-asymmetry (issues #1/#3) — knees stay in frame; ankles don't.
    const lKnee = landmarks[25], rKnee = landmarks[26];
    const lHip = landmarks[23], rHip = landmarks[24];
    const midShoulderY = (landmarks[11] && landmarks[12]) ? (landmarks[11].y + landmarks[12].y) / 2 : null;
    const midHipY = (lHip && rHip) ? (lHip.y + rHip.y) / 2 : null;
    const torso = (midShoulderY !== null && midHipY !== null) ? Math.abs(midHipY - midShoulderY) : null;
    if (lKnee && rKnee && torso && torso > 0.05 &&
        (lKnee.visibility ?? 0) >= 0.15 && (rKnee.visibility ?? 0) >= 0.15) {
      const kneeSideAsym = (rKnee.y - lKnee.y) / torso;   // + when LEFT knee higher (left lifted)
      smKneeSideAsym = smKneeSideAsym === null ? kneeSideAsym : alpha * kneeSideAsym + (1 - alpha) * smKneeSideAsym;
    }
  }

  // ---- Green ball positions (dynamic, follow shoulders) ----
  const armPx = armLengthNorm * h * REACH_FACTOR;   // capped to ≤ shoulder→fingertip reach
  // BACKUP 2026-07-07: top clamp was `Math.max(8, …)` — y=8 pinned the ball against the top edge.
  // Now clamp to GREEN_BALL_RADIUS + 6 so a clamped ball stays fully on-screen (detection uses the
  // same value, so it stays consistent). Rollback: restore Math.max(8, …).
  const GREEN_BALL_TOP_MARGIN = GREEN_BALL_RADIUS + 6;
  const greenBallL = smLShoulder
    ? { x: smLShoulder.x, y: Math.max(GREEN_BALL_TOP_MARGIN, smLShoulder.y - armPx) }
    : null;
  const greenBallR = smRShoulder
    ? { x: smRShoulder.x, y: Math.max(GREEN_BALL_TOP_MARGIN, smRShoulder.y - armPx) }
    : null;

  // ---- Red ball position (fixed from calib) ----
  const liftedSide = legNum === 1 ? leg1LiftedSide : leg2LiftedSide;
  const redBallXNorm = liftedSide === 'left'
    ? (calibrationData.liftedAnkleXNorm_L ?? calibrationData.liftedAnkleXNorm)
    : (calibrationData.liftedAnkleXNorm_R ?? calibrationData.liftedAnkleXNorm);
  const redBallX = redBallXNorm * w;
  // BACKUP 2026-07-07: was `const redBallY = standingAnkleYNorm * h;` — standingAnkleYNorm can be > 1
  // (feet off-frame) drawing off-screen. Detection is knee-based now, so clamp into frame. Rollback: restore above.
  const redBallY = Math.min(h - RED_BALL_RADIUS - 6, standingAnkleYNorm * h);

  // ---- Arm state machine (up/down) — only when pose available ----
  const shoulderY = smLShoulder ? smLShoulder.y / h : 0.3;

  if (!isPoseLost && smLWristY !== null && smRWristY !== null) {
    const lWristYNorm = smLWristY / h;
    const rWristYNorm = smRWristY / h;

    if (armsState === 'down') {
      // Enter 'up' when EITHER wrist clears the up-enter threshold
      const upThresh = shoulderY + ARMS_UP_ENTER_OFFSET;
      if (lWristYNorm < upThresh || rWristYNorm < upThresh) {
        armsState    = 'up';
        leftBallHit  = false;
        rightBallHit = false;
        debugLog('REP', 'Arms UP — leg ' + legNum);
      }
    } else if (armsState === 'up') {
      // ---- Check ball hits while arms up ----
      if (landmarks && !isPoseLost) {
        const lw  = landmarks[15];
        const li  = landmarks[19];
        const rw  = landmarks[16];
        const ri  = landmarks[20];

        // Left ball (hit by left hand: wrist 15 or index 19)
        if (!leftBallHit && greenBallL) {
          for (const lm of [lw, li]) {
            if (!lm || (lm.visibility ?? 0) < 0.15) continue;
            const dx = lm.x * w - greenBallL.x;
            const dy = lm.y * h - greenBallL.y;
            if (Math.sqrt(dx * dx + dy * dy) < TOUCH_RADIUS) {
              leftBallHit = true;
              addGreenHit();
              popEffects.push({
                x: greenBallL.x, y: greenBallL.y,
                startTime: now, color: '#22C55E', label: '+5'
              });
              playGreenBallPop(); // Policy B: on state change only
              debugLog('REP', 'Left green ball HIT — leg ' + legNum + ' hits=' + currentGreenHits());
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
              popEffects.push({
                x: greenBallR.x, y: greenBallR.y,
                startTime: now, color: '#22C55E', label: '+5'
              });
              playGreenBallPop();
              debugLog('REP', 'Right green ball HIT — leg ' + legNum + ' hits=' + currentGreenHits());
              break;
            }
          }
        }
      }

      // Exit 'up' when BOTH wrists drop below down threshold (hysteresis)
      const downThresh = shoulderY + ARMS_UP_EXIT_OFFSET;
      if (lWristYNorm > downThresh && rWristYNorm > downThresh) {
        // Arms back down — check if rep was completed
        if (leftBallHit && rightBallHit) {
          addRep();
          const reps = currentReps();
          debugLog('REP', 'REP COMPLETE — leg ' + legNum + ' rep ' + reps);

          if (now - lastRepAlert > 500) { // Policy B guard
            playRepComplete();
            lastRepAlert = now;
          }

          // Check if 5 reps done on this leg
          if (reps >= MAX_REPS_PER_LEG) {
            if (legNum === 1) {
              if (!leg1CompleteAudioPlayed) {
                leg1CompleteAudioPlayed = true;
              }
              _transitionToSwitchPrompt(now);
            } else {
              phaseState = 'complete';
            }
          }
        }
        armsState    = 'down';
        leftBallHit  = false;
        rightBallHit = false;
        debugLog('REP', 'Arms DOWN — rep state reset, leg ' + legNum);
      }
    }
  }

  // ---- Red ball penalty detection — knee-relative (issue #1) ----
  // BACKUP 2026-07-07: used lifted ANKLE Y vs standingAnkleYNorm (dropZoneY/exitZoneY). Feet leave
  // frame so it never fired. Now uses knee side-asymmetry. Rollback: restore the ankle block.
  if (!isPoseLost && smKneeSideAsym !== null) {
    const activeLifted = legNum === 1 ? leg1LiftedSide : leg2LiftedSide;
    const activeAsym   = activeLifted === 'left' ? smKneeSideAsym : -smKneeSideAsym;
    const dropped      = activeAsym < KNEE_DROP_ENTER;

    if (dropped && !redBallDropped && (now - lastRedPenaltyTime > DROP_COOLDOWN_MS)) {
      redBallDropped     = true;
      lastRedPenaltyTime = now;
      addRedPop();
      popEffects.push({
        x: redBallX, y: redBallY,
        startTime: now, color: '#FF4D6A', label: '-5'
      });
      playRedBallPenalty();
      debugLog('PENALTY', 'Leg dropped — leg ' + legNum + ' total=' + (legNum === 1 ? leg1RedPops : leg2RedPops));
    } else if (activeAsym > KNEE_DROP_EXIT) {
      redBallDropped = false;   // clearly re-lifted → re-arm
    }
  }

  // ---- Wrong-leg warning (issue #3) — audio + log (vanilla has no banner element) ----
  if (!isPoseLost && smKneeSideAsym !== null) {
    const expectedSide = legNum === 1 ? leg1LiftedSide : leg2LiftedSide;
    let detectedSide = null;
    if (smKneeSideAsym >  WRONG_LEG_ASYM) detectedSide = 'left';
    else if (smKneeSideAsym < -WRONG_LEG_ASYM) detectedSide = 'right';

    if (expectedSide && detectedSide && detectedSide !== expectedSide) {
      if (wrongLegSince === 0) wrongLegSince = now;
      if (now - wrongLegSince >= WRONG_LEG_CONFIRM_MS && now - lastWrongLegWarn >= WRONG_LEG_REPEAT_MS) {
        lastWrongLegWarn = now;
        speak('Lift your ' + expectedSide + ' leg, the same one as before.', 'normal');
        debugWarn('WRONGLEG', 'expected ' + expectedSide + ' but ' + detectedSide + ' lifted');
      }
    } else {
      wrongLegSince = 0;
    }
  }

  // ---- Render (Policy O) ----
  ctx.clearRect(0, 0, w, h);

  // 1. Skeleton
  if (landmarks) drawSkeleton(landmarks, ctx, w, h);

  // 2. Game elements
  if (greenBallL) drawGreenBall(ctx, greenBallL.x, greenBallL.y, GREEN_BALL_RADIUS, leftBallHit);
  if (greenBallR) drawGreenBall(ctx, greenBallR.x, greenBallR.y, GREEN_BALL_RADIUS, rightBallHit);
  drawRedBall(ctx, redBallX, redBallY, RED_BALL_RADIUS, redBallDropped);

  // 3. Pop effects
  _renderPopEffects(ctx, now);

  // ---- HUD ----
  _updateHUD();
}

// ============================================================
// Switch prompt phase (between legs)
// ============================================================
function _transitionToSwitchPrompt(now) {
  phaseState            = 'switch_prompt';
  switchPromptStartTime = now;
  switchPromptAudioPlayed = false;
  switchCountdownLastTick = -1;

  document.getElementById('activity-hud').classList.add('hidden');
  document.getElementById('switch-overlay').classList.remove('hidden');

  debugLog('GAME', 'Transitioning to switch_prompt');
}

function _handleSwitchPrompt(landmarks, ctx, w, h, now) {
  // Draw skeleton while waiting
  ctx.clearRect(0, 0, w, h);
  if (landmarks) drawSkeleton(landmarks, ctx, w, h);

  const elapsed  = now - switchPromptStartTime;
  const remaining = Math.max(0, SWITCH_PROMPT_MS - elapsed);
  const secsLeft  = Math.ceil(remaining / 1000);

  // Audio (Policy B)
  if (!switchPromptAudioPlayed) {
    switchPromptAudioPlayed = true;
    playLegSwitch();
    speak('Great! Switch to your other leg and hold it lifted.', 'high');
  }

  // Countdown ticks
  if (secsLeft <= 3 && secsLeft !== switchCountdownLastTick && secsLeft > 0) {
    switchCountdownLastTick = secsLeft;
    playCountdownTick();
  }

  // Update switch overlay countdown display
  const countEl = document.getElementById('switch-countdown');
  if (countEl) countEl.textContent = secsLeft > 0 ? secsLeft : '';

  if (elapsed >= SWITCH_PROMPT_MS) {
    _transitionToLiftLeg2(now);
  }
}

// ============================================================
// Lift-leg-2 re-calibration (inside activity)
// ============================================================
function _transitionToLiftLeg2(now) {
  phaseState         = 'lift_leg2';
  leg2CalibStartTime = now;
  leg2HoldStartTime  = 0;
  leg2IsHolding      = false;
  leg2RisingTonePlayed = false;
  leg2SmoothedAnkleYL = null;
  leg2SmoothedAnkleYR = null;
  leg2DetectedSide    = null;

  document.getElementById('switch-overlay').classList.add('hidden');
  document.getElementById('calibration-overlay').classList.remove('hidden');
  document.getElementById('activity-hud').classList.add('hidden');

  const oppositeLabel = leg1LiftedSide === 'left' ? 'right' : 'left';
  const el = document.getElementById('calibration-text');
  if (el) el.textContent = 'Now lift your ' + oppositeLabel + ' leg to start leg 2';
  speak('Now lift your ' + oppositeLabel + ' leg and hold it up.', 'high');

  updateCalibrationProgress(0);
  updateCalibrationChecklist([
    { label: 'Upper body visible', pass: false },
    { label: 'Both feet visible',  pass: false },
    { label: oppositeLabel.charAt(0).toUpperCase() + oppositeLabel.slice(1) + ' leg lifted', pass: false }
  ]);

  debugLog('GAME', 'Transitioning to lift_leg2, expecting: ' + oppositeLabel);
}

function _handleLiftLeg2(landmarks, ctx, w, h, now) {
  ctx.clearRect(0, 0, w, h);
  drawCalibrationGhost(ctx, w, h);
  if (landmarks) drawSkeleton(landmarks, ctx, w, h);

  const elapsed = now - leg2CalibStartTime;

  // Timeout
  if (elapsed > SWITCH_CALIB_TIMEOUT_MS) {
    debugWarn('GAME', 'lift_leg2 timeout — using opposite side default');
    leg2LiftedSide = leg1LiftedSide === 'left' ? 'right' : 'left';
    _startLeg2Play(now);
    return;
  }

  const timerEl = document.getElementById('calibration-timer');
  if (timerEl) timerEl.textContent = (elapsed / 1000).toFixed(0) + 's / 25s';

  if (!landmarks) {
    // BACKUP 2026-07-07: removed canvas drawCalibrationInstruction (issue #2). DOM text below.
    const el0 = document.getElementById('calibration-text');
    if (el0) el0.textContent = 'Step back into frame';
    updateCalibrationProgress(0);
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
  let detectedSide   = null;

  if (leg2SmoothedAnkleYL !== null && leg2SmoothedAnkleYR !== null) {
    const diff      = leg2SmoothedAnkleYL - leg2SmoothedAnkleYR;
    const threshold = leg2IsHolding ? ANKLE_ASYM_EXIT : ANKLE_ASYM_ENTER;
    if (diff > threshold)  detectedSide = 'right';
    if (diff < -threshold) detectedSide = 'left';
  }

  leg2DetectedSide = detectedSide;

  const isCorrectSide = detectedSide === expectedSide;
  const allPassed     = coreVis && anklesAvail && isCorrectSide;

  const oppositeLabel = expectedSide.charAt(0).toUpperCase() + expectedSide.slice(1);

  updateCalibrationChecklist([
    { label: 'Upper body visible',              pass: !!coreVis },
    { label: 'Both feet visible',               pass: !!anklesAvail },
    { label: oppositeLabel + ' leg lifted',     pass: isCorrectSide }
  ]);

  let msg;
  if (!coreVis)        msg = 'Upper body must be visible';
  else if (!anklesAvail) msg = 'Make sure both feet are in frame';
  else if (!isCorrectSide && detectedSide) msg = 'Lift your ' + oppositeLabel + ' leg (other leg!)';
  else if (!isCorrectSide) msg = 'Lift your ' + oppositeLabel + ' leg to continue';
  else msg = 'Hold still — ' + oppositeLabel + ' leg lifted!';

  // BACKUP 2026-07-07: removed canvas drawCalibrationInstruction (issue #2). DOM text only.
  const textEl = document.getElementById('calibration-text');
  if (textEl) textEl.textContent = msg;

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
    updateCalibrationProgress(fraction);

    if (held >= LIFT2_CONFIRM_MS) {
      leg2LiftedSide = expectedSide;
      playCalibrationBeep();
      _startLeg2Play(now);
    }
  } else {
    if (leg2IsHolding) debugLog('GAME', 'lift_leg2 hold broken');
    leg2HoldStartTime    = 0;
    leg2IsHolding        = false;
    leg2RisingTonePlayed = false;
    updateCalibrationProgress(0);
  }
}

function _startLeg2Play(now) {
  phaseState     = 'leg2_play';
  armsState      = 'down';
  leftBallHit    = false;
  rightBallHit   = false;
  redBallDropped = false;
  lastRedPenaltyTime = 0;
  smLiftedAnkleY = null;
  // ADDED 2026-07-07: reset knee-drop / wrong-leg state for leg 2.
  smKneeSideAsym   = null;
  wrongLegSince    = 0;
  lastWrongLegWarn = 0;

  document.getElementById('calibration-overlay').classList.add('hidden');
  document.getElementById('activity-hud').classList.remove('hidden');

  _updateHUD();
  speak('Leg 2 — go! Raise both arms to touch the green balls!', 'high');
  debugLog('GAME', 'Leg 2 play started, liftedSide=' + leg2LiftedSide);
}

// ============================================================
// Pop effect rendering
// ============================================================
function _renderPopEffects(ctx, now) {
  const POP_DURATION = 600;
  const alive = [];
  for (const pop of popEffects) {
    const age      = now - pop.startTime;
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
function _updateHUD() {
  const legNum  = phaseState === 'leg1_play' ? 1 : 2;
  const hits    = phaseState === 'leg1_play' ? leg1GreenHits : leg2GreenHits;
  const reps    = phaseState === 'leg1_play' ? leg1Reps : leg2Reps;
  const redPops = phaseState === 'leg1_play' ? leg1RedPops : leg2RedPops;

  const leg1Net = Math.max(0, Math.min(50, leg1GreenHits * 5 - leg1RedPops * 5));
  const leg2Net = Math.max(0, Math.min(50, leg2GreenHits * 5 - leg2RedPops * 5));
  const total   = leg1Net + leg2Net;

  const scoreEl    = document.getElementById('hud-score');
  const legEl      = document.getElementById('hud-leg');
  const repEl      = document.getElementById('hud-reps');
  const penaltyEl  = document.getElementById('hud-penalties');
  const totalEl    = document.getElementById('hud-total');

  if (scoreEl)   scoreEl.textContent   = (phaseState === 'leg2_play' ? leg2Net : leg1Net);
  if (legEl)     legEl.textContent     = 'Leg ' + legNum;
  if (repEl)     repEl.textContent     = reps + '/' + MAX_REPS_PER_LEG;
  if (penaltyEl) penaltyEl.textContent = redPops;
  if (totalEl)   totalEl.textContent   = total;
}

// ============================================================
// Game end
// ============================================================
function _endGame() {
  running = false;
  stopDetectionLoop();
  cancelAllSpeech();
  playCompleteChime();

  document.getElementById('activity-hud').classList.add('hidden');
  document.getElementById('switch-overlay').classList.add('hidden');
  document.getElementById('calibration-overlay').classList.add('hidden');
  document.getElementById('pose-lost').classList.add('hidden');

  const elapsed = performance.now() - startTime;

  // Plausibility-clamped net scores (Policy J)
  const leg1Net = guardNaN(
    Math.max(0, Math.min(50, leg1GreenHits * 5 - leg1RedPops * 5)),
    0, 'leg1Net'
  );
  const leg2Net = guardNaN(
    Math.max(0, Math.min(50, leg2GreenHits * 5 - leg2RedPops * 5)),
    0, 'leg2Net'
  );
  const totalScore = guardNaN(leg1Net + leg2Net, 0, 'totalScore');

  const rawData = {
    testId:       'FA6',
    leg1GreenHits: Math.min(10, leg1GreenHits),
    leg2GreenHits: Math.min(10, leg2GreenHits),
    leg1RedPops,
    leg2RedPops,
    leg1Net,
    leg2Net,
    totalScore,
    paaLeftArm:  Math.round(paaLeftArm),
    paaRightArm: Math.round(paaRightArm),
    liftedFirst:   calibrationData.liftedSide || 'left',
    elapsed:       Math.round(elapsed)
  };

  debugLog('GAME', '=== GAME COMPLETE ===', rawData);
  speak('Well done! Your results are ready.');
  onActivityComplete(rawData);
}
