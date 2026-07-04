'use client';

/**
 * InstructionsLayer — Legacy text-first instruction screen.
 * Mirrors Kriya V3 src/components/games/instructions-layer.tsx.
 * Used when no swipeSlides are configured (cat-stance uses this).
 */
import React from 'react';
import { ArrowRight, ArrowLeft, ShieldAlert } from 'lucide-react';
import type { GameConfig } from '@/config/games/types';

export interface InstructionsLayerProps {
  slides: GameConfig['instructions'];
  gameName: string;
  onComplete: () => void;
  onBack?: () => void;
  detailedInstructions?: GameConfig['detailedInstructions'];
}

export function InstructionsLayer({
  slides,
  gameName,
  onComplete,
  onBack,
  detailedInstructions,
}: InstructionsLayerProps) {
  return (
    <div className="min-h-full flex flex-col items-center justify-center p-4 bg-[#0A0E17]">
      <div className="w-full max-w-[480px] space-y-6">
        {/* Header */}
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-accent-teal font-heading">
            {gameName}
          </p>
          <h1 className="text-[22px] font-bold text-slate-50 font-heading leading-snug">
            {detailedInstructions?.title ?? 'How to Play'}
          </h1>
          {detailedInstructions?.subtitle && (
            <p className="text-[13px] text-slate-400 leading-relaxed">
              {detailedInstructions.subtitle}
            </p>
          )}
        </div>

        {/* Steps */}
        <div className="space-y-3">
          {(detailedInstructions?.quickSteps ?? slides.map(s => s.text)).map((step, i) => (
            <div
              key={i}
              className="flex gap-3 items-start bg-white/[0.04] border border-white/[0.06] rounded-xl p-3.5"
            >
              <span className="
                flex-shrink-0 w-6 h-6 rounded-full
                bg-accent-teal/[0.15] border border-accent-teal/30
                text-accent-teal text-[12px] font-bold
                flex items-center justify-center mt-0.5
              ">
                {i + 1}
              </span>
              <p className="text-[13px] text-slate-300 leading-relaxed">{step}</p>
            </div>
          ))}
        </div>

        {/* Safety notice */}
        {detailedInstructions?.safetyNotice && (
          <div className="flex gap-3 items-start bg-red-500/[0.08] border border-red-500/20 rounded-xl p-3.5">
            <ShieldAlert size={18} className="text-red-400 flex-shrink-0 mt-0.5" />
            <p className="text-[12px] text-red-300 leading-relaxed">
              {detailedInstructions.safetyNotice}
            </p>
          </div>
        )}

        {/* CTA row */}
        <div className={`flex gap-3 ${onBack ? 'flex-row' : 'flex-col'}`}>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="
                flex-shrink-0 w-11 h-11 rounded-[10px]
                bg-white/5 border border-white/10
                text-slate-400 hover:text-white hover:border-white/20
                flex items-center justify-center
                transition-all duration-200 active:scale-[0.97]
              "
              aria-label="Go back"
            >
              <ArrowLeft size={18} />
            </button>
          )}
          <button
            type="button"
            onClick={onComplete}
            className="
              flex-1 py-3.5 rounded-[10px] font-bold text-[15px]
              bg-accent-teal text-[#0A0E17]
              hover:bg-accent-teal-hover active:scale-[0.97]
              transition-all duration-200
              flex items-center justify-center gap-2
              shadow-[0_6px_24px_var(--color-accent-teal-glow)]
            "
          >
            I Understand — Let&apos;s Begin
            <ArrowRight size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}
