'use client';

/**
 * GameLayer — full BB7 Cat Stance game component.
 *
 * Responsibilities:
 * - MediaPipe PoseLandmarker initialisation (npm package, CDN WASM)
 * - Camera acquisition via getUserMedia
 * - requestAnimationFrame detection loop (mirrors mediapipe.js)
 * - Phase machine: init → loading → calib0 → play0 → switch → calib1 → play1 → done
 * - Calibration and Activity engines wired via callbacks (no circular imports)
 * - Overlays: calibration UI, set-switch countdown, activity HUD, pose-lost banner
 * - Calls onComplete(GameResult) when both sets are finished
 *
 * Canvas/video both use CSS transform: scaleX(-1) for the mirror flip.
 * All drawing is done in raw lm.x * w coordinates (no JS flip) — same as mediapipe.js.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  createCalibrationEngine,
  type CalibrationEngine,
} from '@/games/cat-stance/calibration';
import {
  createActivityEngine,
  type ActivityEngine,
} from '@/games/cat-stance/activity';
import { sfxSetSwitch, cancelAllSpeech, speak } from '@/games/cat-stance/audio';
import type {
  RawGameData,
  FrameCallback,
  CalibrationUIState,
  HUDState,
  CheckItem,
} from '@/games/cat-stance/types';
import type { GameResult } from '@/lib/game/use-game-store';

// ── Types ─────────────────────────────────────────────────────────────────────
type Phase =
  | 'init'
  | 'loading'
  | 'calib0'
  | 'play0'
  | 'switch'
  | 'calib1'
  | 'play1'
  | 'done';

export interface GameLayerProps {
  age: number;
  gender: string;
  onComplete: (result: GameResult) => void;
}

// SVG progress ring — r=35, circumference ≈ 219.9
const RING_C = 2 * Math.PI * 35;

// ── Component ──────────────────────────────────────────────────────────────────
export function GameLayer({ onComplete }: GameLayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Keep onComplete stable across renders without adding it to the effect deps.
  const onCompleteRef = useRef(onComplete);
  useEffect(() => { onCompleteRef.current = onComplete; });

  // ── UI state ──
  const [phase, setPhase]             = useState<Phase>('init');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [calibUI, setCalibUI]         = useState<CalibrationUIState>({
    message: 'Setting up camera…',
    checklist: [],
    progress: 0,
    timerText: '',
    showTimeout: false,
  });
  const [hud, setHud] = useState<HUDState>({
    timerText: '1:30',
    setLabel: 'Set 1 / 2',
    tapsText: '0 / 6',
    compsText: '0',
  });
  const [switchCountdown, setSwitchCountdown] = useState(4);
  const [poseLost, setPoseLost]               = useState(false);

  // ── One-time effect: full game lifecycle ──────────────────────────────────
  useEffect(() => {
    let alive = true;

    // MediaPipe / camera
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let poseLandmarker: any    = null;
    let stream: MediaStream | null = null;
    let animFrameId: number | null = null;
    let detecting              = false;
    let frameCallback: FrameCallback | null = null;
    let lastDetectionTime      = 0;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let lastLandmarks: any     = null;
    let fpsBuffer: number[]    = [];
    let adaptiveSkip           = 1;
    let frameCount             = 0;

    // Engine instances — held in a mutable object so `const` is satisfied while
    // still allowing the calibration engine callback to reference the activity engine
    // before it's created (the callback only fires after both engines exist).
    const engines: { calib?: CalibrationEngine; activity?: ActivityEngine } = {};

    let switchIntervalId: ReturnType<typeof setInterval> | null = null;

    // ── Detection loop (exact port of mediapipe.js) ──────────────────────────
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
        if (result?.landmarks?.length > 0) {
          lastLandmarks = result.landmarks[0];
          fresh = true;
        }
        frameCallback?.(fresh ? lastLandmarks : null, ctx, canvas.width, canvas.height);
      } catch {
        frameCallback?.(null, ctx, canvas.width, canvas.height);
      }

      lastDetectionTime = now;
    }

    function startDetLoop(cb: FrameCallback) {
      frameCallback     = cb;
      detecting         = true;
      frameCount        = 0;
      fpsBuffer         = [];
      adaptiveSkip      = 1;
      lastDetectionTime = 0;
      detectFrame();
    }

    function stopDetLoop() {
      detecting     = false;
      frameCallback = null;
      if (animFrameId !== null) {
        cancelAnimationFrame(animFrameId);
        animFrameId = null;
      }
    }

    // ── Phase transition helpers ─────────────────────────────────────────────

    function finishGame(rawData: RawGameData) {
      if (!alive) return;
      stopDetLoop();
      if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }

      // rawScore: simple percentage of max taps for the store.
      // Real CDE is computed in ReportView via the slider.
      const rawScore = Math.round(Math.min(100, Math.max(0, (rawData.totalCleanTaps / 12) * 100)));

      setPhase('done');
      onCompleteRef.current({
        rawScore,
        duration: 180,
        rawData: rawData as unknown as Record<string, unknown>,
      });
    }

    function startCalib1() {
      if (!alive) return;
      setPhase('calib1');
      setCalibUI({
        message: 'Now step your LEFT foot back and adopt Cat Stance.',
        checklist: [],
        progress: 0,
        timerText: '',
        showTimeout: false,
      });
      engines.calib!.start(1);
    }

    function showSwitchOverlay(rawData: RawGameData) {
      if (!alive) return;
      void rawData; // no-op — final rawData comes from set 1 via activityEngine.getRawData()
      setPhase('switch');
      sfxSetSwitch();
      cancelAllSpeech();
      speak('Set one complete. Now step your left foot back, right foot forward and light.', 'high');

      let secs = 4;
      setSwitchCountdown(secs);

      switchIntervalId = setInterval(() => {
        secs--;
        setSwitchCountdown(Math.max(0, secs));
        if (secs <= 0) {
          if (switchIntervalId) clearInterval(switchIntervalId);
          startCalib1();
        }
      }, 1000);
    }

    function startCalib0() {
      if (!alive) return;
      setPhase('calib0');
      setCalibUI({
        message: 'Stand so your full body is visible — arms relaxed, feet level.',
        checklist: [],
        progress: 0,
        timerText: '',
        showTimeout: false,
      });
      engines.calib!.start(0);
    }

    // ── Create engines ───────────────────────────────────────────────────────
    // engines.calib callback references engines.activity — safe because the
    // callback only fires after both engines have been assigned.

    engines.calib = createCalibrationEngine({
      onMessageUpdate:   msg   => { if (alive) setCalibUI(p => ({ ...p, message: msg })); },
      onChecklistUpdate: items => { if (alive) setCalibUI(p => ({ ...p, checklist: items })); },
      onProgressUpdate:  frac  => { if (alive) setCalibUI(p => ({ ...p, progress: frac })); },
      onTimerUpdate:     text  => { if (alive) setCalibUI(p => ({ ...p, timerText: text })); },
      onTimeout:         ()    => { if (alive) setCalibUI(p => ({ ...p, showTimeout: true })); },
      startDetectionLoop: startDetLoop,
      stopDetectionLoop:  stopDetLoop,
      onComplete: (setIdx, baseline) => {
        if (!alive) return;
        if (setIdx === 0) {
          setPhase('play0');
          engines.activity!.startSet(0, baseline);
        } else {
          setPhase('play1');
          engines.activity!.startSet(1, baseline);
        }
      },
    });

    engines.activity = createActivityEngine({
      onSetComplete: (setIndex, rawData) => {
        if (!alive) return;
        if (setIndex === 0) {
          showSwitchOverlay(rawData);
        } else {
          finishGame(rawData);
        }
      },
      onHUDUpdate:  hudState => { if (alive) setHud(hudState); },
      onPoseLost:   lost     => { if (alive) setPoseLost(lost); },
      startDetectionLoop: startDetLoop,
      stopDetectionLoop:  stopDetLoop,
    });

    // ── Initialise camera + MediaPipe ────────────────────────────────────────
    async function init() {
      setPhase('loading');

      try {
        // Camera
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 1280 }, height: { ideal: 720 } },
          });
        }

        if (!alive) { stream.getTracks().forEach(t => t.stop()); return; }

        const video = videoRef.current;
        if (!video) return;

        video.srcObject = stream;
        await new Promise<void>(resolve => {
          video.onloadedmetadata = () => { video.play(); resolve(); };
        });

        const canvas = canvasRef.current;
        if (canvas) {
          canvas.width  = video.videoWidth;
          canvas.height = video.videoHeight;
        }

        if (!alive) return;

        // Pose model
        setCalibUI(p => ({ ...p, message: 'Loading pose model…' }));

        const { PoseLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
        if (!alive) return;

        const resolver = await FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm',
        );
        if (!alive) return;

        poseLandmarker = await PoseLandmarker.createFromOptions(resolver, {
          baseOptions: {
            modelAssetPath:
              'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
            delegate: 'GPU',
          },
          runningMode:                'VIDEO',
          numPoses:                   1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence:  0.5,
          minTrackingConfidence:      0.5,
        });

        if (!alive) return;

        startCalib0();
      } catch (err) {
        console.error('[CatStance] Init failed:', err);
        if (alive) setCameraError(
          'Camera access denied or unavailable. Please allow camera access and try again.',
        );
      }
    }

    init();

    // Cleanup on unmount
    return () => {
      alive = false;
      if (switchIntervalId) clearInterval(switchIntervalId);
      stopDetLoop();
      if (stream) stream.getTracks().forEach(t => t.stop());
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Derived display flags ─────────────────────────────────────────────────
  const showCalibOverlay = phase === 'init' || phase === 'loading' || phase === 'calib0' || phase === 'calib1';
  const showHUD          = phase === 'play0' || phase === 'play1';
  const showSwitch       = phase === 'switch';

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="relative w-full bg-black overflow-hidden" style={{ height: '100dvh' }}>

      {/* ── Camera error ── */}
      {cameraError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0A0E17] z-50 gap-5 px-6">
          <p className="text-red-400 text-[14px] text-center max-w-xs leading-relaxed">
            {cameraError}
          </p>
          <button
            type="button"
            onClick={() => { if (typeof window !== 'undefined') window.location.reload(); }}
            className="px-6 py-2.5 rounded-lg bg-accent-teal text-[#0A0E17] font-bold text-[14px]"
          >
            Retry
          </button>
        </div>
      )}

      {/* ── Video feed ── */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="absolute inset-0 w-full h-full object-cover"
        style={{ transform: 'scaleX(-1)' }}
      />

      {/* ── Pose canvas (overlaid; same CSS flip as video) ── */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none"
        style={{ transform: 'scaleX(-1)' }}
      />

      {/* ── Calibration overlay ── */}
      {showCalibOverlay && !cameraError && (
        <div className="absolute inset-0 flex flex-col items-center justify-start pt-8 bg-black/55 gap-5 px-4">
          {/* Progress ring */}
          <svg viewBox="0 0 80 80" className="w-16 h-16 flex-shrink-0">
            <circle cx="40" cy="40" r="35" fill="none" stroke="#1E2A45" strokeWidth="5" />
            <circle
              cx="40" cy="40" r="35"
              fill="none"
              stroke="#a855f7"
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={RING_C}
              strokeDashoffset={RING_C * (1 - calibUI.progress)}
              transform="rotate(-90 40 40)"
            />
          </svg>

          {/* Message */}
          <p className="text-white text-[15px] font-medium text-center max-w-xs drop-shadow">
            {calibUI.message}
          </p>

          {/* Checklist */}
          {calibUI.checklist.length > 0 && (
            <div className="bg-black/60 backdrop-blur-sm rounded-xl p-3 space-y-2 w-full max-w-xs">
              {calibUI.checklist.map((item: CheckItem, i: number) => (
                <div key={i} className="flex items-center gap-2 text-[13px]">
                  <span className={item.pass ? 'text-emerald-400' : 'text-slate-500'}>
                    {item.pass ? '✓' : '○'}
                  </span>
                  <span className={item.pass ? 'text-emerald-300' : 'text-slate-400'}>
                    {item.label}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Timer */}
          {calibUI.timerText ? (
            <p className="text-slate-400 text-[12px]">{calibUI.timerText}</p>
          ) : null}

          {/* Timeout state */}
          {calibUI.showTimeout && (
            <div className="bg-red-900/70 backdrop-blur-sm rounded-xl p-4 space-y-3 text-center w-full max-w-xs">
              <p className="text-red-300 text-[13px] leading-relaxed">
                Calibration timed out. Make sure your full body is visible from head to feet.
              </p>
              <button
                type="button"
                onClick={() => { if (typeof window !== 'undefined') window.location.reload(); }}
                className="text-accent-teal text-[13px] font-semibold underline underline-offset-2"
              >
                Retry
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── Set-switch overlay ── */}
      {showSwitch && (
        <div className="absolute inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center">
          <div className="text-center space-y-5 px-6">
            <p className="text-[11px] text-slate-400 uppercase tracking-[0.18em] font-semibold">
              Set 1 Complete!
            </p>
            <p className="text-white text-[20px] font-semibold leading-snug">
              Step your <span className="text-accent-teal">LEFT foot back</span>
              <br />
              Right foot forward and light
            </p>
            <div className="text-7xl font-black text-accent-teal tabular-nums leading-none">
              {switchCountdown}
            </div>
          </div>
        </div>
      )}

      {/* ── Activity HUD ── */}
      {showHUD && (
        <>
          {/* Timer — top center */}
          <div className="absolute top-4 left-1/2 -translate-x-1/2 pointer-events-none">
            <p className="text-white font-bold text-[20px] tabular-nums drop-shadow-lg">
              {hud.timerText}
            </p>
          </div>

          {/* Set label — top left */}
          <div className="absolute top-4 left-4 pointer-events-none">
            <p className="text-slate-300 text-[13px] font-semibold drop-shadow">
              {hud.setLabel}
            </p>
          </div>

          {/* Taps — top right */}
          <div className="absolute top-3 right-4 text-right pointer-events-none">
            <p className="text-[9px] text-slate-400 uppercase tracking-wider">TAPS</p>
            <p className="text-white font-bold text-[17px] tabular-nums">{hud.tapsText}</p>
          </div>

          {/* Comps — bottom left */}
          <div className="absolute bottom-5 left-4 pointer-events-none">
            <div className="flex items-center gap-2 bg-black/50 backdrop-blur-sm rounded-lg px-2.5 py-1.5">
              <span className="text-[9px] text-slate-400 uppercase tracking-wider">COMPS</span>
              <span className="text-red-400 font-bold text-[14px] tabular-nums">{hud.compsText}</span>
            </div>
          </div>
        </>
      )}

      {/* ── Pose-lost banner ── */}
      {poseLost && (
        <div className="absolute bottom-20 left-1/2 -translate-x-1/2 bg-red-600/90 backdrop-blur-sm text-white text-[14px] font-bold px-4 py-2 rounded-lg shadow-lg pointer-events-none">
          Get back in frame!
        </div>
      )}

    </div>
  );
}
