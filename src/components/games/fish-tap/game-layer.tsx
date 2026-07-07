'use client';

/**
 * GameLayer — NN6 Fish Tap.
 *
 * Phase machine: init → loading → calib → playing → done
 * Mirror convention: CSS scaleX(-1) on canvas; raw lm.x * w in game engine.
 * Fish swim from canvas-right to canvas-left (appear left→right on screen via CSS mirror).
 */

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { createCalibrationEngine, type CalibrationEngine } from '@/games/fish-tap/calibration';
import { createActivityEngine, type ActivityEngine } from '@/games/fish-tap/activity';
import { cancelAllSpeech } from '@/games/fish-tap/audio';
import type {
  RawGameData, FrameCallback, CalibrationUIState, HUDState, CheckItem,
} from '@/games/fish-tap/types';
import type { GameResult } from '@/lib/game/use-game-store';

// ADDED 2026-07-07: `level_select` is the first phase — the user picks a speed level before the camera starts.
type Phase = 'level_select' | 'init' | 'loading' | 'calib' | 'playing' | 'done';

// Speed levels — L4 = the current (fastest) speed; lower levels scale fish speed down by level/4.
const SPEED_LEVELS = [
  { level: 1, label: 'Base', mult: '1×', desc: 'Slowest — easiest to catch' },
  { level: 2, label: 'Level 2', mult: '2×', desc: 'A bit quicker' },
  { level: 3, label: 'Level 3', mult: '3×', desc: 'Fast' },
  { level: 4, label: 'Level 4', mult: '4×', desc: 'Fastest — full speed' },
] as const;

export interface GameLayerProps {
  age: number;
  gender: string;
  onComplete: (result: GameResult) => void;
}

const RING_C = 2 * Math.PI * 35;

export function GameLayer({ onComplete }: GameLayerProps) {
  const router    = useRouter();
  const videoRef  = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onCompleteRef = useRef(onComplete);
  useEffect(() => { onCompleteRef.current = onComplete; });

  // ADDED 2026-07-07: chosen speed level (0 = not yet picked; gates camera init).
  const [level, setLevel]             = useState(0);
  const [phase, setPhase]             = useState<Phase>('level_select');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [calibUI, setCalibUI]         = useState<CalibrationUIState>({
    message:     'Setting up camera…',
    checklist:   [],
    progress:    0,
    timerText:   '',
    showTimeout: false,
  });
  const [hud, setHud] = useState<HUDState>({ totalPoints: 0, remaining: 30, gameWindow: 1, hits: 0 });
  const [poseLost, setPoseLost] = useState(false);

  useEffect(() => {
    // ADDED 2026-07-07: wait for a speed-level pick before starting the camera. Effect re-runs when
    // `level` changes from 0 → chosen, then runs init() with the selected speed.
    if (level === 0) return;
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
      const rawScore = Math.round(Math.min(100, Math.max(0, (rawData.totalPoints / 100) * 100)));
      setPhase('done');
      onCompleteRef.current({
        rawScore,
        duration: 30,
        rawData: rawData as unknown as Record<string, unknown>,
      });
    }

    engines.calib = createCalibrationEngine({
      startDetectionLoop: startDetLoop,
      stopDetectionLoop:  stopDetLoop,
      onMessageUpdate:   msg   => { if (alive) setCalibUI(p => ({ ...p, message: msg })); },
      onChecklistUpdate: items => { if (alive) setCalibUI(p => ({ ...p, checklist: items })); },
      onProgressUpdate:  frac  => { if (alive) setCalibUI(p => ({ ...p, progress: frac })); },
      onTimerUpdate:     text  => { if (alive) setCalibUI(p => ({ ...p, timerText: text })); },
      onTimeout:         ()    => { if (alive) setCalibUI(p => ({ ...p, showTimeout: true })); },
      onComplete: (calData) => {
        if (!alive) return;
        setPhase('playing');
        engines.activity!.startGame(calData, level);
      },
    });

    engines.activity = createActivityEngine({
      startDetectionLoop: startDetLoop,
      stopDetectionLoop:  stopDetLoop,
      onHUDUpdate: hudState => { if (alive) setHud(hudState); },
      onPoseLost:  lost     => { if (alive) setPoseLost(lost); },
      onComplete:  rawData  => { if (alive) finishGame(rawData); },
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
          message:     'Stand so your upper body and both arms are visible',
          checklist:   [],
          progress:    0,
          timerText:   '',
          showTimeout: false,
        });
        engines.calib!.start();
      } catch (err) {
        console.error('[FishTap] Init failed:', err);
        if (alive) setCameraError('Camera access denied or unavailable. Please allow camera access and try again.');
      }
    }

    init();
    return () => {
      alive = false;
      stopDetLoop();
      if (stream) stream.getTracks().forEach(t => t.stop());
    };
  }, [level]); // eslint-disable-line react-hooks/exhaustive-deps

  const showLevelSelect  = phase === 'level_select';
  const showCalibOverlay = phase === 'init' || phase === 'loading' || phase === 'calib';
  const showHUD          = phase === 'playing';

  const timerSecs = Math.ceil(Math.max(0, hud.remaining));

  // ADDED 2026-07-07: one severity-colored coach/warning banner (same pattern as the other games).
  const alert: { text: string; sev: 'error' | 'warn' | 'info' } | null =
    poseLost
      ? { text: 'STEP BACK — GET FULLY IN FRAME', sev: 'warn' }
      : { text: 'TAP THE FISH!', sev: 'info' };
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

      {/* Video + canvas both use CSS scaleX(-1) — same as cat-stance */}
      <video ref={videoRef} autoPlay playsInline muted
        className="absolute inset-0 w-full h-full object-cover"
        style={{ transform: 'scaleX(-1)' }} />
      {/* BACKUP 2026-07-07: canvas had no object-fit — its bitmap stretched while the video used
          object-cover, so the drawn fish/skeleton didn't sit on the video body. object-cover makes
          the canvas map identically to the video (kept LANDSCAPE — fish need width). Rollback: drop object-cover. */}
      <canvas ref={canvasRef}
        className="absolute inset-0 w-full h-full object-cover pointer-events-none"
        style={{ transform: 'scaleX(-1)' }} />

      {/* ADDED 2026-07-07: pre-game speed-level picker. Chosen level scales fish speed (L4 = current). */}
      {showLevelSelect && !cameraError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0A0E17] z-20 px-5 gap-6">
          <div className="text-center">
            <p className="text-[#00E5CC] font-heading font-bold text-[13px] tracking-[0.15em] uppercase">Fish Tap</p>
            <h2 className="text-white font-heading font-bold text-[26px] mt-1">Choose your speed</h2>
            <p className="text-slate-400 text-[14px] mt-1">Higher level = faster fish. Start at Base if it feels too quick.</p>
          </div>
          <div className="grid grid-cols-2 gap-3 w-full max-w-[420px]">
            {SPEED_LEVELS.map(l => (
              <button key={l.level} type="button" onClick={() => { setLevel(l.level); setPhase('init'); }}
                className="rounded-2xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.09] active:scale-[0.98] transition-all px-4 py-4 text-left">
                <div className="flex items-baseline justify-between">
                  <span className="font-heading font-bold text-white text-[18px]">{l.label}</span>
                  <span className="font-heading font-black text-[#FFB547] text-[24px] tabular-nums">{l.mult}</span>
                </div>
                <p className="text-slate-400 text-[12px] mt-1">{l.desc}</p>
              </button>
            ))}
          </div>
        </div>
      )}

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
                Calibration timed out. Make sure your upper body and hands are visible.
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
          BACKUP: previous HUD was corner pills (timer / window / SCORE / TAPS).
          Reason: match the production look + readable-from-distance fonts; add a big bottom banner.
          Rollback: restore the corner-pill block from git. */}
      {showHUD && (
        <>
          <div className="absolute top-0 left-0 right-0 z-10 px-2.5 pt-2.5 pointer-events-none">
            <div className="bg-black/60 backdrop-blur-sm rounded-2xl px-3 py-2.5 max-w-[440px] mx-auto">
              <div className="flex items-center justify-center relative min-h-[30px]">
                <button type="button" onClick={() => router.push('/')}
                  className="absolute left-0 p-1.5 rounded-full bg-white/10 text-white pointer-events-auto"
                  aria-label="Back to launcher">
                  <ArrowLeft size={20} />
                </button>
                <p className="text-white font-heading font-bold text-[16px] leading-tight tracking-wide uppercase text-center px-11">
                  Fish Tap
                </p>
              </div>
              <div className="mt-2 grid grid-cols-3 text-center">
                <div>
                  <p className="text-[12px] text-slate-400 uppercase tracking-wide">Taps</p>
                  <p className="text-[#00E5CC] font-heading font-bold text-[34px] tabular-nums leading-none">{hud.hits}</p>
                </div>
                <div className="border-x border-white/10">
                  <p className="text-[12px] text-slate-400 uppercase tracking-wide">Time</p>
                  <p className="text-white font-heading font-bold text-[34px] tabular-nums leading-none">{timerSecs}</p>
                </div>
                <div>
                  <p className="text-[12px] text-slate-400 uppercase tracking-wide">Score</p>
                  <p className="text-[#FFB547] font-heading font-bold text-[34px] tabular-nums leading-none">{Math.round(hud.totalPoints)}</p>
                </div>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              <span className="bg-black/55 rounded-lg px-3 py-1.5 text-[14px] font-semibold">
                <span className="text-slate-400 mr-1">SPEED</span><span className="text-[#FFB547]">L{level} · {level}×</span>
              </span>
              <span className="bg-black/55 rounded-lg px-3 py-1.5 text-[14px] font-semibold">
                <span className="text-slate-400 mr-1">WAVE</span><span className="text-white">{hud.gameWindow}</span>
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
