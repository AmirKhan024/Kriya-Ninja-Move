'use client';

/**
 * GameLayer — KS8 Standing Hip Opener.
 *
 * Phase machine: init → loading → calib → playing → done
 * Mirror convention: CSS scaleX(-1) on canvas; raw lm.x * w in game engine.
 * Internal activity phases: left_play → changeover → right_calib → right_play → complete.
 */

import React, { useEffect, useRef, useState } from 'react';
import { createCalibrationEngine, type CalibrationEngine } from '@/games/standing-hip-opener/calibration';
import { createActivityEngine, type ActivityEngine } from '@/games/standing-hip-opener/activity';
import { cancelAllSpeech } from '@/games/standing-hip-opener/audio';
import type {
  RawGameData,
  FrameCallback,
  CalibrationUIState,
  HUDState,
  CheckItem,
} from '@/games/standing-hip-opener/types';
import type { GameLayerProps } from '@/components/games/registry';
import type { GameResult } from '@/lib/game/use-game-store';

type Phase = 'init' | 'loading' | 'calib' | 'playing' | 'done';

const RING_C = 2 * Math.PI * 35;

const PHASE_LABELS: Record<string, string> = {
  left_play:    'Left leg',
  changeover:   'Changeover',
  right_calib:  'Re-checking stance',
  right_play:   'Right leg',
  complete:     'Done',
};

export function GameLayer({ onComplete }: GameLayerProps) {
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
    phaseState:         'left_play',
    leftRaiseCount:     0,
    rightRaiseCount:    0,
    remaining:          120,
    holdFraction:       0,
    holdCountdown:      0,
    changeoverSecsLeft: 0,
    penalCount:         0,
    lastPenaltyReason:  null,
  });
  const [poseLost, setPoseLost] = useState(false);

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
      const rawScore = Math.round(Math.min(100, Math.max(0, ((rawData.leftRaiseCount + rawData.rightRaiseCount) / 20) * 100)));
      setPhase('done');
      onCompleteRef.current({
        rawScore,
        duration: 120,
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
          message:     'Step back so I can see you from head to feet, then stand tall and still.',
          checklist:   [],
          progress:    0,
          timerText:   '',
          showTimeout: false,
        });
        engines.calib!.start();
      } catch (err) {
        console.error('[StandingHipOpener] Init failed:', err);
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
  const isChangeover      = hud.phaseState === 'changeover' || hud.phaseState === 'right_calib';

  const timerSecs = Math.ceil(Math.max(0, hud.remaining));
  const timerMins = Math.floor(timerSecs / 60);
  const timerRem  = timerSecs % 60;
  const timerText = `${timerMins}:${String(timerRem).padStart(2, '0')}`;

  const phaseLabel  = PHASE_LABELS[hud.phaseState] ?? hud.phaseState;
  const activeCount = hud.phaseState === 'right_play' ? hud.rightRaiseCount : hud.leftRaiseCount;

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

      <video ref={videoRef} autoPlay playsInline muted
        className="absolute inset-0 w-full h-full object-cover"
        style={{ transform: 'scaleX(-1)' }} />
      <canvas ref={canvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none"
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
                Calibration timed out. Make sure your feet are visible and you are standing tall and still.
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

      {showHUD && (
        <>
          {/* Timer — top center */}
          <div className="absolute top-4 left-1/2 -translate-x-1/2 pointer-events-none">
            <p className="text-white font-bold text-[20px] tabular-nums drop-shadow-lg">{timerText}</p>
          </div>

          {/* Phase label — top left */}
          <div className="absolute top-4 left-4 pointer-events-none">
            <p className="text-[#00E5CC] text-[14px] font-bold drop-shadow">{phaseLabel}</p>
          </div>

          {/* Rep counter — top right */}
          {!isChangeover && (
            <div className="absolute top-3 right-4 text-right pointer-events-none">
              <p className="text-[9px] text-slate-400 uppercase tracking-wider">
                {hud.phaseState === 'right_play' ? 'RIGHT-LEG RAISES' : 'LEFT-LEG RAISES'}
              </p>
              <p className="text-white font-bold text-[17px] tabular-nums">
                {activeCount}/10
              </p>
            </div>
          )}

          {/* Changeover countdown — center */}
          {isChangeover && hud.changeoverSecsLeft > 0 && (
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none">
              <p className="text-white font-black text-[48px] tabular-nums drop-shadow-lg">{hud.changeoverSecsLeft}</p>
            </div>
          )}

          {/* Penalty flash — bottom center */}
          {hud.penalCount > 0 && hud.lastPenaltyReason && (
            <div className="absolute bottom-16 left-1/2 -translate-x-1/2 pointer-events-none max-w-xs">
              <div className="bg-red-900/70 backdrop-blur-sm rounded-lg px-3 py-1.5 text-center">
                <span className="text-red-300 font-semibold text-[12px]">{hud.lastPenaltyReason}</span>
              </div>
            </div>
          )}
        </>
      )}

      {poseLost && (
        <div className="absolute bottom-20 left-1/2 -translate-x-1/2 bg-red-600/90 backdrop-blur-sm text-white text-[14px] font-bold px-4 py-2 rounded-lg shadow-lg pointer-events-none">
          Get back in frame!
        </div>
      )}
    </div>
  );
}
