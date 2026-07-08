'use client';

/**
 * GameLayer — FA8 Horse Stance Side Bend.
 *
 * Phase machine: init → loading → calib → playing → done
 * Mirror convention: CSS scaleX(-1) on canvas; raw lm.x * w in game engine.
 * 6 alternating reps (R-L-R-L-R-L) with T1/T2 tiered targets.
 */

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { createCalibrationEngine, type CalibrationEngine } from '@/games/horse-stance-sidebend/calibration';
import { createActivityEngine, type ActivityEngine } from '@/games/horse-stance-sidebend/activity';
import { cancelAllSpeech } from '@/games/horse-stance-sidebend/audio';
import type {
  RawGameData,
  FrameCallback,
  CalibrationUIState,
  HUDState,
  CheckItem,
} from '@/games/horse-stance-sidebend/types';
import type { GameLayerProps } from '@/components/games/registry';
import type { GameResult } from '@/lib/game/use-game-store';

type Phase = 'init' | 'loading' | 'calib' | 'playing' | 'done';

// SVG progress ring — r=35, circumference ≈ 219.9
const RING_C = 2 * Math.PI * 35;

export function GameLayer({ onComplete }: GameLayerProps) {
  const router    = useRouter();
  const videoRef  = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const onCompleteRef = useRef<(result: GameResult) => void>(onComplete);
  useEffect(() => { onCompleteRef.current = onComplete; });

  const [phase, setPhase]             = useState<Phase>('init');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [calibUI, setCalibUI]         = useState<CalibrationUIState>({
    message:     'Setting up camera…',
    checklist:   [],
    progress:    0,
    timerText:   '',
    showTimeout: false,
  });
  const [hud, setHud] = useState<HUDState>({
    hudScore:   0,
    repIndex:   0,
    totalReps:  6,
    redBusts:   0,
    greenBusts: 0,
    remaining:  90,
    side:       'Lean R →',
    instruction: '',
  });
  // ADDED 2026-07-07: transient amber compensation warnings (fold / stance-rise / pose-lost).
  // Pose-lost is surfaced through this same banner (engine emits "STEP BACK ..."), so no separate state.
  const [warning, setWarning] = useState('');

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
      // rawScore: simple percentage of max tiers (ceiling 12)
      const rawScore = Math.round(Math.min(100, Math.max(0, (rawData.greenBusts / 12) * 100)));
      setPhase('done');
      onCompleteRef.current({
        rawScore,
        duration: 90,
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
        setPhase('playing');
        engines.activity!.start(calData);
      },
    });

    engines.activity = createActivityEngine({
      startDetectionLoop: startDetLoop,
      stopDetectionLoop:  stopDetLoop,
      onHUDUpdate: hudState => { if (alive) setHud(hudState); },
      onPoseLost:  ()       => { /* surfaced via onWarning "STEP BACK …" instead of a separate banner */ },
      onComplete:  rawData  => { if (alive) finishGame(rawData); },
      onWarning:   msg      => { if (alive) setWarning(msg); },
    });

    async function init() {
      setPhase('loading');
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
        // ADDED 2026-07-07: one-time display diagnostics so overlay/scaling issues are debuggable from
        // the console after a session. Rollback: delete this block.
        if (canvas) {
          const rect = canvas.getBoundingClientRect();
          console.log('[HorseStance][DISPLAY] camera + canvas sizing | ' + JSON.stringify({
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
        setPhase('calib');
        setCalibUI({
          message:     'Take a wide horse stance — feet apart, knees bent, stand tall',
          checklist:   [],
          progress:    0,
          timerText:   '',
          showTimeout: false,
        });
        engines.calib!.start();
      } catch (err) {
        console.error('[HorseStanceSidebend] Init failed:', err);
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

  const showCalibOverlay = phase === 'init' || phase === 'loading' || phase === 'calib';
  const showHUD          = phase === 'playing';

  const timerSecs = Math.ceil(Math.max(0, hud.remaining));
  const timerMins = Math.floor(timerSecs / 60);
  const timerRem  = timerSecs % 60;
  const timerText = `${timerMins}:${String(timerRem).padStart(2, '0')}`;

  // ADDED 2026-07-07: one severity-colored coach/warning banner (same pattern as Flamingo).
  // Priority: engine warning (amber corrections / pose-lost) > neutral instruction. Only one shows.
  const alert: { text: string; sev: 'error' | 'warn' | 'info' } | null =
    warning
      ? { text: warning, sev: 'warn' }
      : hud.instruction
        ? { text: hud.instruction, sev: 'info' }
        : null;
  const alertCls = {
    error: 'bg-[#FF4D6A]/90 border-[#C01040] text-white',
    warn:  'bg-[#FFB547]/90 border-[#B8791F] text-[#0A0E17]',
    info:  'bg-black/60 border-[#00E5CC] text-white',
  } as const;
  const alertIcon = { error: '⚠', warn: '◎', info: '' } as const;

  return (
    <div className="relative w-full bg-black overflow-hidden" style={{ height: '100dvh' }}>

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

      {/* Video + canvas both use CSS scaleX(-1) */}
      <video ref={videoRef} autoPlay playsInline muted
        className="absolute inset-0 w-full h-full object-cover"
        style={{ transform: 'scaleX(-1)' }} />
      {/* BACKUP 2026-07-07: canvas had no object-fit — the 1280x720 bitmap stretched to the box while
          the video used object-cover, so the drawn target discs/skeleton didn't sit on the video body
          (manager: "balls not popping smoothly"). object-cover makes the canvas map identically to the
          video. Kept LANDSCAPE (no portrait stage) so the wide horse stance fits. Rollback: drop object-cover. */}
      <canvas ref={canvasRef}
        className="absolute inset-0 w-full h-full object-cover pointer-events-none"
        style={{ transform: 'scaleX(-1)' }} />

      {showCalibOverlay && !cameraError && (
        <div className="absolute inset-0 flex flex-col items-center justify-start pt-8 bg-black/55 gap-5 px-4">
          <svg viewBox="0 0 80 80" className="w-16 h-16 flex-shrink-0">
            <circle cx="40" cy="40" r="35" fill="none" stroke="#1E2A45" strokeWidth="5" />
            <circle cx="40" cy="40" r="35" fill="none" stroke="#00E5CC" strokeWidth="5"
              strokeLinecap="round" strokeDasharray={RING_C}
              strokeDashoffset={RING_C * (1 - calibUI.progress)}
              transform="rotate(-90 40 40)" />
          </svg>
          <p className="text-white text-[15px] font-medium text-center max-w-xs drop-shadow">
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
                Calibration timed out. Make sure your full body is visible and you are in a wide horse stance.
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

      {/* ── HUD — production-style (ADDED 2026-07-07) ──────────────────────────────
          BACKUP: previous HUD was corner pills (timer / side cue / REP / SCORE / TIERS / COMPS).
          Reason: match the Flamingo production look + readable-from-distance fonts; add a big bottom
          instruction and a severity warning banner. Rollback: restore the corner-pill block from git. */}
      {showHUD && (
        <>
          {/* Top banner: back + title, then REP / TIME / SCORE, then TIERS/COMPS chips */}
          <div className="absolute top-0 left-0 right-0 z-10 px-2.5 pt-2.5 pointer-events-none">
            <div className="bg-black/60 backdrop-blur-sm rounded-2xl px-3 py-2.5 max-w-[440px] mx-auto">
              <div className="flex items-center justify-center relative min-h-[30px]">
                <button type="button" onClick={() => router.push('/')}
                  className="absolute left-0 p-1.5 rounded-full bg-white/10 text-white pointer-events-auto"
                  aria-label="Back to launcher">
                  <ArrowLeft size={20} />
                </button>
                <p className="text-white font-heading font-bold text-[16px] leading-tight tracking-wide uppercase text-center px-11">
                  Horse Stance Side Bend
                </p>
              </div>
              <div className="mt-2 grid grid-cols-3 text-center">
                <div>
                  <p className="text-[12px] text-slate-400 uppercase tracking-wide">Rep</p>
                  <p className="text-[#00E5CC] font-heading font-bold text-[34px] tabular-nums leading-none">
                    {Math.min(hud.repIndex + 1, hud.totalReps)}<span className="text-slate-500 text-[18px]">/{hud.totalReps}</span>
                  </p>
                </div>
                <div className="border-x border-white/10">
                  <p className="text-[12px] text-slate-400 uppercase tracking-wide">Time</p>
                  <p className="text-white font-heading font-bold text-[34px] tabular-nums leading-none">{timerText}</p>
                </div>
                <div>
                  <p className="text-[12px] text-slate-400 uppercase tracking-wide">Score</p>
                  <p className="text-[#FFB547] font-heading font-bold text-[34px] tabular-nums leading-none">{hud.hudScore}</p>
                </div>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              <span className="bg-black/55 rounded-lg px-3 py-1.5 text-[14px] font-semibold">
                <span className="text-slate-400 mr-1">TIERS</span><span className="text-emerald-400">{hud.greenBusts}/12</span>
              </span>
              <span className="bg-black/55 rounded-lg px-3 py-1.5 text-[14px] font-semibold">
                <span className="text-slate-400 mr-1">COMPS</span><span className="text-red-400">{hud.redBusts}</span>
              </span>
            </div>
          </div>

          {/* Unified bottom coach/warning banner */}
          {alert && (
            <div className="absolute bottom-0 left-0 right-0 z-30 px-2.5 pb-4 pointer-events-none">
              <div className={`backdrop-blur-sm rounded-2xl px-4 py-3 flex items-center justify-center gap-2.5 border-b-4 max-w-[440px] mx-auto ${alertCls[alert.sev]}`}>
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
    </div>
  );
}
