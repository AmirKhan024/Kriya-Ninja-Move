'use client';

/**
 * CalibrationOverlay — Kriya V3-parity calibration chrome.
 *
 * Pure presentational overlay rendered ON TOP of a game's live <video>/<canvas>
 * during the calibration phase. Mirrors Kriya V3 CalibrationLayer's visual
 * structure and CSS exactly: top/bottom gradient scrims, game-name header,
 * red "active pain" disclaimer, green on-device privacy banner, a "Position
 * Check" card (camera icon + dynamic message + checklist rows) and a linear
 * progress bar.
 *
 * This component contains NO camera, pose, or calibration logic. It only
 * renders the state passed in via props. The owning game-layer keeps running
 * its own calibration engine untouched and feeds this component its existing
 * calibration UI state (message / checklist / progress / timeout).
 */

import React from 'react';
import { Camera, CheckCircle2, Circle } from 'lucide-react';

export interface CalibrationCheckItem {
  label: string;
  pass: boolean;
}

export interface CalibrationOverlayProps {
  /** Game name shown in the header eyebrow (uppercased by CSS) */
  gameName: string;
  /** Dynamic guidance message shown in the Position Check card */
  message: string;
  /** Checklist rows — driven by the game's own calibration engine */
  checklist: CalibrationCheckItem[];
  /** Calibration hold progress, 0..1 */
  progress: number;
  /** Whether the calibration timed out */
  showTimeout?: boolean;
  /** Called when the user taps Retry on the timeout box */
  onRetry?: () => void;
}

export function CalibrationOverlay({
  gameName,
  message,
  checklist,
  progress,
  showTimeout = false,
  onRetry,
}: CalibrationOverlayProps) {
  const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100);

  return (
    <div className="absolute inset-0 z-30">
      {/* Dark gradient scrims (top + bottom) for readability — camera stays visible */}
      <div className="absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-black/70 to-transparent pointer-events-none" />
      <div className="absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-black/80 to-transparent pointer-events-none" />

      {/* Top bar: game name + Calibration */}
      <div className="absolute top-0 inset-x-0 z-30 px-4 pt-6 pb-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-400 text-center">
          {gameName}
        </p>
        <h2 className="text-lg font-bold text-white text-center mt-0.5 font-heading">
          Calibration
        </h2>
      </div>

      {/* Bottom panel */}
      <div className="absolute bottom-0 inset-x-0 z-30 px-4 pb-8 pt-4">
        <div className="w-full max-w-[400px] mx-auto space-y-4">
          {/* Health disclaimer */}
          <div className="rounded-lg p-2.5 bg-red-500/10 border border-red-500/15">
            <p className="text-[10px] font-semibold text-red-400">
              ⚠️ Avoid if you have active pain. Consult a physician first.
            </p>
          </div>

          {/* Privacy reassurance */}
          <div className="rounded-lg p-2.5 bg-emerald-500/10 border border-emerald-400/20">
            <p className="text-[10px] font-semibold text-emerald-300 leading-snug">
              🔒 On-device only. No video or images leave your phone — pose detection runs locally and nothing is uploaded.
            </p>
          </div>

          {showTimeout ? (
            /* Timeout box */
            <div className="rounded-xl bg-black/50 border border-red-500/20 backdrop-blur-sm p-4 text-center space-y-3">
              <p className="text-[13px] text-red-300 leading-relaxed">
                Calibration timed out. Make sure your full body and feet are visible.
              </p>
              <button
                type="button"
                onClick={onRetry}
                className="text-blue-400 text-[13px] font-semibold underline underline-offset-2"
              >
                Retry
              </button>
            </div>
          ) : (
            /* Position Check card */
            <div className="rounded-xl bg-black/50 border border-white/10 backdrop-blur-sm p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
              <div className="flex items-center gap-2 mb-3">
                <Camera size={14} className="text-blue-400" />
                <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-[0.12em]">
                  Position Check
                </p>
              </div>
              <p className="text-[13px] text-slate-200 leading-relaxed mb-4">
                {message}
              </p>

              {/* Checklist — driven by the game's calibration engine */}
              {checklist.length > 0 && (
                <div className="grid grid-cols-1 gap-1.5">
                  {checklist.map((item, i) => (
                    <div key={i} className="flex items-center gap-2">
                      {item.pass ? (
                        <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                      ) : (
                        <Circle size={14} className="text-slate-600 shrink-0" />
                      )}
                      <span
                        className={`text-[11px] font-medium ${
                          item.pass ? 'text-emerald-400' : 'text-slate-400'
                        }`}
                      >
                        {item.label}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Progress bar */}
              <div className="mt-4">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                    Calibrating
                  </span>
                  <span className="text-[10px] font-bold text-blue-400">{pct}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-blue-500 transition-all duration-200"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
