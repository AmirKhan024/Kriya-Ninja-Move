'use client';

/**
 * GameLayer — FA6 Flamingo Shoulder Sunrise.
 *
 * Phase machine: init → loading → calib → playing → switch_prompt → lift_leg2 → done
 * Mirror convention: CSS scaleX(-1) on canvas; raw lm.x * w in game engine.
 * Two-leg test: leg1_play → switch_prompt → lift_leg2 → leg2_play → complete.
 */

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { createCalibrationEngine, type CalibrationEngine } from '@/games/flamingo-shoulder-sunrise/calibration';
import { createActivityEngine, type ActivityEngine } from '@/games/flamingo-shoulder-sunrise/activity';
import { cancelAllSpeech } from '@/games/flamingo-shoulder-sunrise/audio';
import type {
  RawGameData, FrameCallback, HUDState, CheckItem,
} from '@/games/flamingo-shoulder-sunrise/types';
import type { GameLayerProps } from '@/components/games/registry';

type UIPhase = 'init' | 'loading' | 'calib' | 'playing' | 'switch_prompt' | 'lift_leg2' | 'done';

const RING_C = 2 * Math.PI * 35;

interface CalibUIState {
  message:     string;
  checklist:   CheckItem[];
  progress:    number;
  timerText:   string;
  showTimeout: boolean;
}

interface LiftLeg2UIState {
  message:   string;
  checklist: CheckItem[];
  progress:  number;
}

export function GameLayer({ age, onComplete }: GameLayerProps) {
  void age;
  const router    = useRouter();
  const videoRef  = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onCompleteRef = useRef(onComplete);
  useEffect(() => { onCompleteRef.current = onComplete; });

  const [uiPhase, setUiPhase]   = useState<UIPhase>('init');
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [calibUI, setCalibUI]   = useState<CalibUIState>({
    message: 'Setting up camera…', checklist: [], progress: 0, timerText: '', showTimeout: false,
  });

  const [hud, setHud] = useState<HUDState>({
    legNum: 1, greenHits: 0, reps: 0, redPops: 0, leg1Net: 0, leg2Net: 0, total: 0, phaseState: 'leg1_play',
    // ADDED 2026-07-07: production-style HUD fields.
    elapsedSec: 0, armAngle: 0, instruction: '', symmetryPct: 0,
  });

  // ADDED 2026-07-07: transient coaching warning (wrong-leg). '' hides the banner.
  const [warning, setWarning] = useState('');

  const [poseLost, setPoseLost] = useState(false);
  const [switchSecsLeft, setSwitchSecsLeft] = useState(4);

  const [liftLeg2UI, setLiftLeg2UI] = useState<LiftLeg2UIState>({
    message: '', checklist: [], progress: 0,
  });

  useEffect(() => {
    let alive = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let poseLandmarker: any        = null;
    let stream: MediaStream | null = null;
    let animFrameId: number | null = null;
    let detecting                  = false;
    let frameCallback: FrameCallback | null = null;
    let lastDetectionTime          = 0;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let lastLandmarks: any         = null;
    let fpsBuffer: number[]        = [];
    let adaptiveSkip               = 1;
    let frameCount                 = 0;

    const engines: { calib?: CalibrationEngine; activity?: ActivityEngine } = {};

    function detectFrame() {
      if (!detecting) return;
      const video  = videoRef.current;
      const canvas = canvasRef.current;
      animFrameId  = requestAnimationFrame(detectFrame);
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      frameCount++;
      if (frameCount % adaptiveSkip !== 0) return;

      const now = performance.now();
      if (lastDetectionTime > 0) {
        const dt = now - lastDetectionTime;
        fpsBuffer.push(dt);
        if (fpsBuffer.length > 30) fpsBuffer.shift();
        if (fpsBuffer.length >= 10) {
          const avg = fpsBuffer.reduce((a, b) => a + b, 0) / fpsBuffer.length;
          const fps = 1000 / avg;
          if (fps < 12 && adaptiveSkip < 3) adaptiveSkip++;
          else if (fps > 20 && adaptiveSkip > 1) adaptiveSkip--;
        }
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      if (!poseLandmarker || !video || video.readyState < 2) {
        frameCallback?.(null, ctx, canvas.width, canvas.height);
        lastDetectionTime = now;
        return;
      }

      try {
        const result = poseLandmarker.detectForVideo(video, now);
        let fresh = false;
        if (result?.landmarks?.length > 0) { lastLandmarks = result.landmarks[0]; fresh = true; }
        frameCallback?.(fresh ? lastLandmarks : null, ctx, canvas.width, canvas.height);
      } catch {
        frameCallback?.(null, ctx, canvas.width, canvas.height);
      }
      lastDetectionTime = now;
    }

    function startDetLoop(cb: FrameCallback) {
      frameCallback = cb; detecting = true; frameCount = 0;
      fpsBuffer = []; adaptiveSkip = 1; lastDetectionTime = 0;
      detectFrame();
    }
    function stopDetLoop() {
      detecting = false; frameCallback = null;
      if (animFrameId !== null) { cancelAnimationFrame(animFrameId); animFrameId = null; }
    }

    function finishGame(rawData: RawGameData) {
      if (!alive) return;
      stopDetLoop();
      if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
      cancelAllSpeech();
      const rawScore = Math.round(Math.min(100, Math.max(0, (rawData.totalScore / 100) * 100)));
      setUiPhase('done');
      onCompleteRef.current({
        rawScore,
        duration: Math.round((rawData.elapsed || 0) / 1000),
        rawData: rawData as unknown as Record<string, unknown>,
      });
    }

    engines.calib = createCalibrationEngine({
      startDetectionLoop: startDetLoop,
      stopDetectionLoop:  stopDetLoop,
      onMessage:    msg   => { if (alive) setCalibUI(p => ({ ...p, message: msg })); },
      onChecklist:  items => { if (alive) setCalibUI(p => ({ ...p, checklist: items })); },
      onProgress:   frac  => { if (alive) setCalibUI(p => ({ ...p, progress: frac })); },
      onTimerText:  text  => { if (alive) setCalibUI(p => ({ ...p, timerText: text })); },
      onTimeout:    ()    => { if (alive) setCalibUI(p => ({ ...p, showTimeout: true })); },
      onComplete: (calData) => {
        if (!alive) return;
        setUiPhase('playing');
        engines.activity!.start(calData);
      },
    });

    engines.activity = createActivityEngine({
      startDetectionLoop: startDetLoop,
      stopDetectionLoop:  stopDetLoop,
      onHUDUpdate:   hudState => { if (alive) setHud(hudState); },
      onPoseLost:    lost     => { if (alive) setPoseLost(lost); },
      onPhaseChange: phase   => {
        if (!alive) return;
        if (phase === 'switch_prompt') setUiPhase('switch_prompt');
        else if (phase === 'lift_leg2') setUiPhase('lift_leg2');
        else if (phase === 'leg2_play') setUiPhase('playing');
        else if (phase === 'complete') { /* _endGame fires onComplete */ }
      },
      onSwitchCountdown:   secsLeft => { if (alive) setSwitchSecsLeft(secsLeft); },
      onLiftLeg2Checklist: items    => { if (alive) setLiftLeg2UI(p => ({ ...p, checklist: items })); },
      onLiftLeg2Progress:  frac     => { if (alive) setLiftLeg2UI(p => ({ ...p, progress: frac })); },
      onLiftLeg2Message:   msg      => { if (alive) setLiftLeg2UI(p => ({ ...p, message: msg })); },
      onComplete: rawData  => { if (alive) finishGame(rawData); },
      // ADDED 2026-07-07: wrong-leg (and future) coaching warnings.
      onWarning:  msg      => { if (alive) setWarning(msg); },
    });

    async function init() {
      setUiPhase('loading');
      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 1280 }, height: { ideal: 720 } },
          });
        }

        if (!alive) { stream?.getTracks().forEach(t => t.stop()); return; }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await new Promise<void>(r => { video.onloadedmetadata = () => { video.play(); r(); }; });

        const canvas = canvasRef.current;
        if (canvas) { canvas.width = video.videoWidth; canvas.height = video.videoHeight; }
        // ADDED 2026-07-07: one-time display diagnostics so mobile/laptop layout issues are
        // debuggable from the console (manager reported "balls too high" / "can't tap").
        // Reason: lets us compare canvas bitmap size vs on-screen display size + DPR to spot
        // overlay/video mismatch. Rollback: delete this block.
        if (canvas) {
          const rect = canvas.getBoundingClientRect();
          console.log('[Flamingo][DISPLAY] camera + canvas sizing | ' + JSON.stringify({
            videoWH: [video.videoWidth, video.videoHeight],
            canvasBitmapWH: [canvas.width, canvas.height],
            canvasDisplayWH: [Math.round(rect.width), Math.round(rect.height)],
            devicePixelRatio: window.devicePixelRatio,
            windowWH: [window.innerWidth, window.innerHeight],
          }));
        }
        if (!alive) return;

        setCalibUI(p => ({ ...p, message: 'Loading pose model…' }));
        const { PoseLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
        if (!alive) return;

        const resolver = await FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm',
        );
        if (!alive) return;

        poseLandmarker = await PoseLandmarker.createFromOptions(resolver, {
          baseOptions: {
            modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO', numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence:  0.5,
          minTrackingConfidence:      0.5,
        });

        if (!alive) return;
        setUiPhase('calib');
        setCalibUI({
          message: 'Stand so your full body is visible — arms relaxed at sides',
          checklist: [], progress: 0, timerText: '', showTimeout: false,
        });
        engines.calib!.start();
      } catch (err) {
        console.error('[Flamingo] Init failed:', err);
        if (alive) setCameraError('Camera access denied or unavailable. Please allow camera access and try again.');
      }
    }

    init();
    return () => {
      alive = false;
      stopDetLoop();
      if (stream) stream.getTracks().forEach(t => t.stop());
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const showCalibOverlay = uiPhase === 'init' || uiPhase === 'loading' || uiPhase === 'calib';
  const showHUD          = uiPhase === 'playing';
  const showSwitch       = uiPhase === 'switch_prompt';
  const showLiftLeg2     = uiPhase === 'lift_leg2';

  const liftProgress = showLiftLeg2 ? liftLeg2UI.progress : calibUI.progress;

  // ADDED 2026-07-07 (round 3): one severity-colored coach/warning banner, derived by priority so
  // the wrong-leg (extreme=red), pose-lost + knee-drop (subtle=amber), and normal coaching (neutral)
  // never overlap. Only one shows at a time.
  const alert: { text: string; sev: 'error' | 'warn' | 'info' } | null =
    warning
      ? { text: warning, sev: 'error' }
      : poseLost
        ? { text: 'STEP BACK — GET FULLY IN FRAME', sev: 'warn' }
        : hud.instruction
          ? { text: hud.instruction, sev: /back up|step back/i.test(hud.instruction) ? 'warn' : 'info' }
          : null;
  const alertCls = {
    error: 'bg-[#FF4D6A]/90 border-[#C01040] text-white',
    warn:  'bg-[#FFB547]/90 border-[#B8791F] text-[#0A0E17]',
    info:  'bg-black/60 border-[#00E5CC] text-white',
  } as const;
  const alertIcon = { error: '⚠', warn: '◎', info: '' } as const;

  return (
    // BACKUP 2026-07-07: was `<div className="relative w-full bg-black overflow-hidden" style={{ height: '100dvh' }}>`
    // Reason: full-width landscape stage on laptop left no vertical room for overhead green balls +
    // ankle red ball (manager: "horizontal screen arrangement not accommodating red and green balls").
    // Now this is an outer full-viewport black box that CENTERS a portrait camera stage (below).
    // Rollback: restore the single div above and un-nest the stage wrapper.
    <div className="relative w-full flex items-center justify-center bg-black overflow-hidden" style={{ height: '100dvh' }}>

      {cameraError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0A0E17] z-50 gap-5 px-6">
          <p className="text-red-400 text-[14px] text-center max-w-xs leading-relaxed">{cameraError}</p>
          <button type="button"
            onClick={() => { if (typeof window !== 'undefined') window.location.reload(); }}
            className="px-6 py-2.5 rounded-lg bg-accent-teal text-[#0A0E17] font-bold text-[14px]">
            Retry
          </button>
        </div>
      )}

      {/* ADDED 2026-07-07: portrait camera "stage" — a centered 9:16 column so the overhead green
          balls AND the ankle red ball both fit on laptops and phones. `min(100vw, 56.25dvh)` keeps
          it full-width on phones and a centered column (black letterbox sides) on wide laptops.
          Video, canvas, and all overlays live inside the stage so they stay aligned to the camera.
          Rollback: remove this wrapper div (and its matching </div>) and the children become
          direct children of the root again. */}
      <div className="relative overflow-hidden bg-black" style={{ height: '100dvh', width: 'min(100vw, 56.25dvh)' }}>

      {/* Video + canvas with CSS scaleX(-1) mirror */}
      <video ref={videoRef} autoPlay playsInline muted
        className="absolute inset-0 w-full h-full object-cover"
        style={{ transform: 'scaleX(-1)' }} />
      {/* BACKUP 2026-07-07: canvas className was `absolute inset-0 w-full h-full pointer-events-none`
          (no object-fit) — the 1280x720 bitmap stretched to the box while the video used object-cover,
          so the drawn skeleton/balls did NOT sit on the video body (manager: "hand on ball but no tap").
          Adding object-cover makes the canvas crop/scale identically to the video. Rollback: drop object-cover. */}
      <canvas ref={canvasRef}
        className="absolute inset-0 w-full h-full object-cover pointer-events-none"
        style={{ transform: 'scaleX(-1)' }} />

      {/* ── Calibration overlay ── */}
      {showCalibOverlay && !cameraError && (
        <div className="absolute inset-0 flex flex-col items-center justify-start pt-8 bg-black/55 gap-5 px-4 z-10">
          <svg viewBox="0 0 80 80" className="w-16 h-16 flex-shrink-0">
            <circle cx="40" cy="40" r="35" fill="none" stroke="#1E2A45" strokeWidth="5" />
            <circle cx="40" cy="40" r="35" fill="none" stroke="#00E5CC" strokeWidth="5"
              strokeLinecap="round" strokeDasharray={RING_C}
              strokeDashoffset={RING_C * (1 - calibUI.progress)}
              transform="rotate(-90 40 40)" />
          </svg>
          {/* BACKUP 2026-07-07: was text-[15px]/max-w-xs — bumped to a big, high-contrast line so it
              reads from a distance (issue #2). font-heading + backdrop for legibility over video. */}
          <p className="text-white text-[22px] leading-snug font-heading font-bold text-center max-w-md px-4 py-2 rounded-xl bg-black/50 drop-shadow-lg">
            {calibUI.message}
          </p>
          {calibUI.checklist.length > 0 && (
            <div className="bg-black/60 backdrop-blur-sm rounded-xl p-3 space-y-2 w-full max-w-xs">
              {calibUI.checklist.map((item: CheckItem, i: number) => (
                <div key={i} className="flex items-center gap-2 text-[13px]">
                  <span className={item.pass ? 'text-emerald-400' : 'text-slate-500'}>{item.pass ? '✓' : '○'}</span>
                  <span className={item.pass ? 'text-emerald-300' : 'text-slate-400'}>{item.label}</span>
                </div>
              ))}
            </div>
          )}
          {calibUI.timerText ? <p className="text-slate-400 text-[12px]">{calibUI.timerText}</p> : null}
          {calibUI.showTimeout && (
            <div className="bg-red-900/70 backdrop-blur-sm rounded-xl p-4 space-y-3 text-center w-full max-w-xs">
              <p className="text-red-300 text-[13px] leading-relaxed">
                Calibration timed out. Make sure your full body is visible.
              </p>
              <button type="button"
                onClick={() => { if (typeof window !== 'undefined') window.location.reload(); }}
                className="text-accent-teal text-[13px] font-semibold underline underline-offset-2">
                Retry
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── Lift-leg-2 overlay ── */}
      {showLiftLeg2 && !cameraError && (
        <div className="absolute inset-0 flex flex-col items-center justify-start pt-8 bg-black/55 gap-5 px-4 z-10">
          <svg viewBox="0 0 80 80" className="w-16 h-16 flex-shrink-0">
            <circle cx="40" cy="40" r="35" fill="none" stroke="#1E2A45" strokeWidth="5" />
            <circle cx="40" cy="40" r="35" fill="none" stroke="#00E5CC" strokeWidth="5"
              strokeLinecap="round" strokeDasharray={RING_C}
              strokeDashoffset={RING_C * (1 - liftProgress)}
              transform="rotate(-90 40 40)" />
          </svg>
          <p className="text-white text-[15px] font-medium text-center max-w-xs drop-shadow">
            {liftLeg2UI.message}
          </p>
          {liftLeg2UI.checklist.length > 0 && (
            <div className="bg-black/60 backdrop-blur-sm rounded-xl p-3 space-y-2 w-full max-w-xs">
              {liftLeg2UI.checklist.map((item: CheckItem, i: number) => (
                <div key={i} className="flex items-center gap-2 text-[13px]">
                  <span className={item.pass ? 'text-emerald-400' : 'text-slate-500'}>{item.pass ? '✓' : '○'}</span>
                  <span className={item.pass ? 'text-emerald-300' : 'text-slate-400'}>{item.label}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── Switch-prompt overlay ── */}
      {showSwitch && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/70 z-10 gap-4 px-6">
          <p className="text-[#00E5CC] font-bold text-[20px] text-center">Switch legs!</p>
          <p className="text-white text-[15px] text-center max-w-xs">
            Balance on your other leg, then hold still to continue.
          </p>
          <div className="text-white font-black text-[72px] tabular-nums leading-none">
            {switchSecsLeft > 0 ? switchSecsLeft : ''}
          </div>
        </div>
      )}

      {/* ── HUD — production-style (ADDED 2026-07-07) ────────────────────────────
          BACKUP: previous HUD was corner pills (Leg / reps/5 / TOTAL + bottom HITS/DROPS/L1 NET).
          Reason: manager wants the production look (image 1): a top REPS/TIME/ARM-ANGLE banner and a
          big bottom instruction. The green/red-ball mechanic underneath is unchanged.
          Rollback: restore the corner-pill block from git history. */}
      {showHUD && (
        <>
          {/* Top banner: title + back, then 3-stat row.
              BACKUP 2026-07-07 (round 3): title was "Shoulder Sunrise"; stat values text-[22px],
              labels text-[10px], chips text-[11px]. Reason: manager plays from a distance and
              couldn't read the metrics, and the name must be the full game name. Bumped sizes and
              kept everything inside the narrow portrait stage (fixed px, wrap guards). Rollback:
              restore the smaller sizes + "Shoulder Sunrise". */}
          <div className="absolute top-0 left-0 right-0 z-10 px-2.5 pt-2.5 pointer-events-none">
            <div className="bg-black/60 backdrop-blur-sm rounded-2xl px-3 py-2.5">
              <div className="flex items-center justify-center relative min-h-[30px]">
                <button type="button" onClick={() => router.push('/')}
                  className="absolute left-0 p-1.5 rounded-full bg-white/10 text-white pointer-events-auto"
                  aria-label="Back to launcher">
                  <ArrowLeft size={20} />
                </button>
                <p className="text-white font-heading font-bold text-[16px] leading-tight tracking-wide uppercase text-center px-11">
                  Flamingo Shoulder Sunrise
                </p>
              </div>
              <div className="mt-2 grid grid-cols-3 text-center">
                <div>
                  <p className="text-[12px] text-slate-400 uppercase tracking-wide">Reps</p>
                  <p className="text-[#00E5CC] font-heading font-bold text-[34px] tabular-nums leading-none">
                    {hud.reps}<span className="text-slate-500 text-[18px]">/5</span>
                  </p>
                </div>
                <div className="border-x border-white/10">
                  <p className="text-[12px] text-slate-400 uppercase tracking-wide">Time</p>
                  <p className="text-white font-heading font-bold text-[34px] tabular-nums leading-none">
                    {hud.elapsedSec}
                  </p>
                </div>
                <div>
                  <p className="text-[12px] text-slate-400 uppercase tracking-wide">Angle</p>
                  <p className="text-[#FFB547] font-heading font-bold text-[34px] tabular-nums leading-none">
                    {hud.armAngle}°
                  </p>
                </div>
              </div>
            </div>
            {/* secondary chips — wrap so a 4th chip never gets clipped on small phones */}
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              <span className="bg-black/55 rounded-lg px-3 py-1.5 text-[14px] font-semibold">
                <span className="text-slate-400 mr-1">LEG</span><span className="text-[#F472B6]">{hud.legNum}</span>
              </span>
              <span className="bg-black/55 rounded-lg px-3 py-1.5 text-[14px] font-semibold">
                <span className="text-slate-400 mr-1">HITS</span><span className="text-emerald-400">{hud.greenHits}</span>
              </span>
              <span className="bg-black/55 rounded-lg px-3 py-1.5 text-[14px] font-semibold">
                <span className="text-slate-400 mr-1">DROPS</span><span className="text-red-400">{hud.redPops}</span>
              </span>
              <span className="bg-black/55 rounded-lg px-3 py-1.5 text-[14px] font-semibold">
                <span className="text-slate-400 mr-1">SYM</span><span className="text-white">{hud.symmetryPct}%</span>
              </span>
            </div>
          </div>

          {/* Unified bottom coach/warning banner (ADDED round 3).
              BACKUP 2026-07-07: replaces THREE separate bottom elements (neutral instruction banner,
              red wrong-leg banner, centered "Get back in frame") which could overlap. Reason: manager
              wants one nicely-styled banner, color-coded by severity (amber=subtle, red=extreme).
              Rollback: restore the three separate blocks from git. */}
          {alert && (
            <div className="absolute bottom-0 left-0 right-0 z-30 px-2.5 pb-4 pointer-events-none">
              <div className={`backdrop-blur-sm rounded-2xl px-4 py-3 flex items-center justify-center gap-2.5 border-b-4 ${alertCls[alert.sev]}`}>
                {alertIcon[alert.sev] && (
                  <span className="text-[24px] leading-none flex-shrink-0">{alertIcon[alert.sev]}</span>
                )}
                <p className="font-heading font-bold text-[23px] leading-tight tracking-wide text-center">
                  {alert.text}
                </p>
              </div>
            </div>
          )}
        </>
      )}
      </div>{/* ADDED 2026-07-07: closes the portrait camera stage wrapper */}
    </div>
  );
}
