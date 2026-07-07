'use client';

/**
 * BasicInfoLayer — Layer 2a of the game shell (v5 UX).
 *
 * The first content screen a user sees after age/gender. Answers two
 * questions before they ever see step-by-step mechanics:
 *   1. What IS this game? (tagline)
 *   2. What will I learn from it? (outcome chip)
 *
 * Design is deliberately stripped down — hero image at the top, one
 * paragraph, optional highlights, a single green/teal "Continue" CTA.
 * No instructions here. That's Layer 2b.
 *
 * Rendered by <GameShell> only when `gameConfig.basicInfo` is populated.
 * Games without v5 basicInfo content skip this layer entirely via the
 * store's `startGame` → firstContentLayer logic.
 */

import React from 'react';
import { ChevronRight, ChevronLeft, Clock, User2, Sparkles, ShieldCheck } from 'lucide-react';
import type { GameBasicInfo } from '@/config/games/types';

/**
 * Universal privacy reassurance shown on every basic-info screen.
 * Worded warmly because some users (especially women, per UX feedback
 * 2026-05-27) are reluctant to play camera-based games unless they're
 * sure their footage isn't being uploaded. Keep this honest — it must
 * remain true that pose detection runs on-device and we never POST
 * video/image bytes anywhere.
 */
const PRIVACY_HEADING = 'Your camera stays with you';
const PRIVACY_BODY =
  'Pose detection runs entirely on your device. No video and no photos ever leave your phone — nothing is uploaded, nothing is stored on our servers. We only see the final score you choose to save.';

export interface BasicInfoLayerProps {
  /** Basic info content from the GameConfig */
  info: GameBasicInfo;
  /** Game name shown in the eyebrow label */
  gameName: string;
  /** Called when user taps "Continue" to advance to the instruction carousel */
  onContinue: () => void;
  /** Called when user taps back (only shown if we had an age/gender screen prior) */
  onBack?: () => void;
}

/**
 * Human-readable label for a posture enum.
 */
function posturePrettyLabel(posture: GameBasicInfo['posture']): string | null {
  if (!posture) return null;
  switch (posture) {
    case 'standing':
      return 'Standing';
    case 'seated':
      return 'Seated';
    case 'any':
      return 'Any posture';
    default:
      return null;
  }
}

export function BasicInfoLayer({
  info,
  gameName,
  onContinue,
  onBack,
}: BasicInfoLayerProps) {
  const postureLabel = posturePrettyLabel(info.posture);

  return (
    <div className="min-h-screen flex flex-col bg-[#0A0E17]">
      {/* Header */}
      <div className="px-4 pt-6 pb-3 flex items-center gap-3">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="
              p-2 -ml-2 rounded-lg text-slate-400
              hover:bg-white/5 active:scale-95 transition-all
            "
            aria-label="Go back"
          >
            <ChevronLeft size={20} />
          </button>
        )}
        <div className="flex-1 text-center">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-accent-teal">
            {gameName}
          </p>
          <h1 className="text-xl font-bold text-slate-50 mt-0.5 font-heading">
            What this game is
          </h1>
        </div>
        {onBack && <div className="w-9" />}
      </div>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto px-4 pb-32">
        <div className="w-full max-w-[420px] mx-auto space-y-5 pt-2">
          {/* Hero image */}
          <div
            className="
              relative w-full aspect-[3/4] rounded-2xl overflow-hidden
              border border-white/8 bg-[#0A0E17]
              shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]
            "
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={info.heroImage}
              alt={`${gameName} hero`}
              className="w-full h-full object-cover"
              loading="eager"
            />
            {/* Gradient scrim — keeps the bottom readable on bright images */}
            <div
              className="
                absolute inset-x-0 bottom-0 h-20
                bg-gradient-to-t from-[#0A0E17]/80 to-transparent
                pointer-events-none
              "
            />
          </div>

          {/* Tagline */}
          <div className="space-y-3">
            <h2 className="text-[22px] leading-tight font-bold text-slate-50 font-heading">
              {info.tagline}
            </h2>

            {/* Meta row — outcome chip + duration + posture */}
            <div className="flex flex-wrap gap-2">
              <span
                className="
                  inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full
                  bg-accent-teal-soft border border-accent-teal-border
                  text-accent-teal text-[12px] font-semibold
                "
              >
                <Sparkles size={12} />
                {info.outcome}
              </span>
              {info.durationLabel && (
                <span
                  className="
                    inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full
                    bg-white/5 border border-white/10
                    text-slate-300 text-[12px] font-medium
                  "
                >
                  <Clock size={12} />
                  {info.durationLabel}
                </span>
              )}
              {postureLabel && (
                <span
                  className="
                    inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full
                    bg-white/5 border border-white/10
                    text-slate-300 text-[12px] font-medium
                  "
                >
                  <User2 size={12} />
                  {postureLabel}
                </span>
              )}
            </div>
          </div>

          {/* Highlights (optional) */}
          {info.highlights && info.highlights.length > 0 && (
            <ul className="space-y-2.5 mt-2">
              {info.highlights.map((point, idx) => (
                <li
                  key={idx}
                  className="
                    flex items-start gap-3 px-4 py-3 rounded-xl
                    bg-white/[0.03] border border-white/8
                    shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]
                  "
                >
                  <span
                    className="
                      flex-shrink-0 w-5 h-5 rounded-full mt-0.5
                      bg-accent-teal-soft border border-accent-teal-border
                      flex items-center justify-center
                    "
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-accent-teal" />
                  </span>
                  <span className="text-[14px] text-slate-200 leading-relaxed">
                    {point}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {/* Privacy reassurance — universal across every basic-info screen.
              Reflex/balance/ROM games all use the camera, and the same wording
              applies to all of them. */}
          <div
            className="
              mt-3 px-4 py-3.5 rounded-xl
              bg-emerald-500/[0.06] border border-emerald-400/15
              shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]
            "
          >
            <div className="flex items-start gap-3">
              <span
                className="
                  flex-shrink-0 w-7 h-7 rounded-lg mt-0.5
                  bg-emerald-500/15 border border-emerald-400/25
                  flex items-center justify-center
                "
                aria-hidden="true"
              >
                <ShieldCheck size={14} className="text-emerald-300" />
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-semibold text-emerald-100 leading-snug">
                  {PRIVACY_HEADING}
                </p>
                <p className="text-[12px] text-emerald-200/85 leading-relaxed mt-1">
                  {PRIVACY_BODY}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Sticky bottom CTA - pinned to viewport so users don't scroll to find it */}
      <div
        className="
          sticky bottom-0 inset-x-0 z-30
          px-4 pb-6 pt-4
          bg-gradient-to-t from-[#0A0E17] via-[#0A0E17]/95 to-transparent
        "
      >
        <div className="w-full max-w-[420px] mx-auto">
          <button
            type="button"
            onClick={onContinue}
            className="
              w-full py-3.5 rounded-[12px] font-bold text-[15px]
              bg-accent-teal text-[#0A0E17]
              hover:bg-accent-teal-hover active:scale-[0.97]
              transition-all duration-200
              flex items-center justify-center gap-2
              shadow-[0_6px_24px_var(--color-accent-teal-glow)]
            "
          >
            Continue
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}

// Re-export the import so components that only use the layer can grab the type
export type { GameBasicInfo };
