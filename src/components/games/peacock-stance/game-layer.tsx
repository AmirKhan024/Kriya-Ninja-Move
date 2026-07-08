'use client';

/**
 * GameLayer — BB6 Peacock Stance.
 *
 * Phase machine: init → loading → calib → playing → leg_switch → calib → playing → done
 * Mirror convention: NO CSS scaleX(-1) on video or canvas — JS-level flip (1-nx)*W in ui.ts.
 * Leg switch: activity fires onLegSwitch → game-layer shows overlay → re-runs calibration
 * with isLegSwitch=true → calib completes → activity.resumeAfterLegSwitch(calData).
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  createCalibrationEngine,
  type CalibrationEngine,
} from '@/games/peacock-stance/calibration';
import {
  createActivityEngine,
  type ActivityEngine,
} from '@/games/peacock-stance/activity';
import { cancelAllSpeech } from '@/games/peacock-stance/audio';
import type {
  CalibrationData,
  RawGameData,
  FrameCallback,
  CalibrationUIState,
  HUDState,
  CheckItem,
} from '@/games/peacock-stance/types';
import type { GameResult } from '@/lib/game/use-game-store';

type Phase =
  | 'init'
  | 'loading'
  | 'calib'
  | 'playing'
  | 'leg_switch'
  | 'done';

export interface GameLayerProps {
  age: number;
  gender: string;
  onComplete: (result: GameResult) => void;
}

const RING_C = 2 * Math.PI * 35;

export function GameLayer({ onComplete }: GameLayerProps) {
  const videoRef  = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const onCompleteRef = useRef(onComplete);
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
    hudScore:       0,
    rep:            0,
    repsPerLeg:     3,
    legLabel:       'Leg 1',
    greenBusts:     0,
    redBusts:       0,
    timerRemaining: 75,
    reachEMA:       0,
  });
  const [poseLost, setPoseLost] = useState(false);

  useEffect(() => {
    let alive = true;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let poseLandmarker: any           = null;
    let stream: MediaStream | null    = null;
    let animFrameId: number | null    = null;
    let detecting                     = false;
    let frameCallback: FrameCallback | null = null;
    let lastDetectionTime             = 0;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let lastLandmarks: any            = null;
    let fpsBuffer: number[]           = [];
    let adaptiveSkip                  = 1;
    let frameCount                    = 0;

    const engines: { calib?: CalibrationEngine; activity?: ActivityEngine } = {};

    // ── Detection loop ─────────────────────────────────────────────────────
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

    // ── Phase helpers ──────────────────────────────────────────────────────
    function finishGame(rawData: RawGameData) {
      if (!alive) return;
      stopDetLoop();
      if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
      cancelAllSpeech();

      const rawScore = Math.round(
        Math.min(100, Math.max(0, (rawData.greenBusts / 18) * 100)),
      );

      setPhase('done');
      onCompleteRef.current({
        rawScore,
        duration: 75,
        rawData: rawData as unknown as Record<string, unknown>,
      });
    }

    function startCalib(isLegSwitch: boolean) {
      if (!alive) return;
      setPhase('calib');
      setCalibUI({
        message:     isLegSwitch
          ? 'Now lift the other leg and spread both arms out to the sides'
          : 'Lift one leg and spread both arms out at shoulder height',
        checklist:   [],
        progress:    0,
        timerText:   '',
        showTimeout: false,
      });
      engines.calib!.start(isLegSwitch);
    }

    // ── Create engines ─────────────────────────────────────────────────────
    engines.calib = createCalibrationEngine({
      startDetectionLoop: startDetLoop,
      stopDetectionLoop:  stopDetLoop,
      onMessageUpdate:   msg   => { if (alive) setCalibUI(p => ({ ...p, message: msg })); },
      onChecklistUpdate: items => { if (alive) setCalibUI(p => ({ ...p, checklist: items })); },
      onProgressUpdate:  frac  => { if (alive) setCalibUI(p => ({ ...p, progress: frac })); },
      onTimerUpdate:     text  => { if (alive) setCalibUI(p => ({ ...p, timerText: text })); },
      onTimeout:         ()    => { if (alive) setCalibUI(p => ({ ...p, showTimeout: true })); },
      onComplete: (calData: CalibrationData) => {
        if (!alive) return;
        setPhase('playing');
        if (calData.timestamp > 0 && engines.activity) {
          // First leg vs leg switch — distinguish by checking if activity already started
          // We use a flag approach: if we have pending leg switch data, use resumeAfterLegSwitch
          if (pendingLegSwitch) {
            engines.activity.resumeAfterLegSwitch(calData);
          } else {
            engines.activity.startGame(calData);
          }
          pendingLegSwitch = false;
        }
      },
    });

    let pendingLegSwitch = false;

    engines.activity = createActivityEngine({
      startDetectionLoop: startDetLoop,
      stopDetectionLoop:  stopDetLoop,
      onHUDUpdate: hudState => { if (alive) setHud(hudState); },
      onPoseLost:  lost     => { if (alive) setPoseLost(lost); },
      onLegSwitch: () => {
        if (!alive) return;
        pendingLegSwitch = true;
        setPhase('leg_switch');
        // Brief pause then start calibration for leg 2
        setTimeout(() => {
          if (alive) startCalib(true);
        }, 1800);
      },
      onComplete: (rawData: RawGameData) => {
        if (alive) finishGame(rawData);
      },
    });

    // ── Init camera + MediaPipe ────────────────────────────────────────────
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
        await new Promise<void>(resolve => {
          video.onloadedmetadata = () => { video.play(); resolve(); };
        });

        const canvas = canvasRef.current;
        if (canvas) {
          canvas.width  = video.videoWidth;
          canvas.height = video.videoHeight;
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

        startCalib(false);
      } catch (err) {
        console.error('[PeacockStance] Init failed:', err);
        if (alive) setCameraError(
          'Camera access denied or unavailable. Please allow camera access and try again.',
        );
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
  const showLegSwitch    = phase === 'leg_switch';

  const timerMins = Math.floor(hud.timerRemaining / 60);
  const timerSecs = Math.floor(hud.timerRemaining % 60);
  const timerText = `${timerMins}:${String(timerSecs).padStart(2, '0')}`;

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

      {/* ── Video feed — NO scaleX(-1), JS does the mirror ── */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="absolute inset-0 w-full h-full object-cover"
      />

      {/* ── Pose canvas — NO scaleX(-1) ── */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none"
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

          <p className="text-white text-[15px] font-medium text-center max-w-xs drop-shadow">
            {calibUI.message}
          </p>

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

          {calibUI.timerText ? (
            <p className="text-slate-400 text-[12px]">{calibUI.timerText}</p>
          ) : null}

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

      {/* ── Leg-switch overlay ── */}
      {showLegSwitch && (
        <div className="absolute inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center">
          <div className="text-center space-y-4 px-6">
            <p className="text-[11px] text-slate-400 uppercase tracking-[0.18em] font-semibold">
              Leg 1 Complete!
            </p>
            <p className="text-white text-[20px] font-semibold leading-snug">
              Now switch —<br />
              <span className="text-accent-teal">lift the other leg</span><br />
              and spread your arms
            </p>
            <p className="text-slate-400 text-[13px]">Hold the pose to calibrate…</p>
          </div>
        </div>
      )}

      {/* ── Activity HUD ── */}
      {showHUD && (
        <>
          {/* Timer — top center */}
          <div className="absolute top-4 left-1/2 -translate-x-1/2 pointer-events-none">
            <p className="text-white font-bold text-[20px] tabular-nums drop-shadow-lg">
              {timerText}
            </p>
          </div>

          {/* Leg label — top left */}
          <div className="absolute top-4 left-4 pointer-events-none">
            <p className="text-slate-300 text-[13px] font-semibold drop-shadow">
              {hud.legLabel} · Rep {hud.rep} / {hud.repsPerLeg}
            </p>
          </div>

          {/* Score — top right */}
          <div className="absolute top-3 right-4 text-right pointer-events-none">
            <p className="text-[9px] text-slate-400 uppercase tracking-wider">SCORE</p>
            <p className="text-white font-bold text-[17px] tabular-nums">{hud.hudScore}</p>
          </div>

          {/* Green / Red busts — bottom */}
          <div className="absolute bottom-5 left-4 pointer-events-none">
            <div className="flex items-center gap-3 bg-black/50 backdrop-blur-sm rounded-lg px-2.5 py-1.5">
              <span className="text-emerald-400 font-bold text-[14px] tabular-nums">
                {hud.greenBusts}
                <span className="text-[9px] text-slate-500 uppercase tracking-wider ml-1">Green</span>
              </span>
              <span className="text-red-400 font-bold text-[14px] tabular-nums">
                {hud.redBusts}
                <span className="text-[9px] text-slate-500 uppercase tracking-wider ml-1">Red</span>
              </span>
            </div>
          </div>

          {/* Reach meter — bottom right */}
          <div className="absolute bottom-5 right-4 pointer-events-none">
            <div className="flex flex-col items-end gap-1">
              <p className="text-[9px] text-slate-500 uppercase tracking-wider">Reach</p>
              <div className="w-20 h-1.5 bg-white/10 rounded-full overflow-hidden">
                <div
                  className="h-full bg-purple-400 rounded-full transition-all duration-100"
                  style={{ width: `${Math.round(hud.reachEMA * 100)}%` }}
                />
              </div>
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
