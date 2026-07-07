'use client';

/**
 * InstructionsLayerV2 — Layer 2b of the game shell (v5 UX).
 *
 * Image-first swipeable carousel that replaces the dense text-list screen
 * (instructions-layer.tsx, which is kept for backwards-compat with games
 * that haven't been migrated to v5 yet).
 *
 * UX rationale (from the user feedback 2026-04-16): the old screen was
 * a wall of text that users didn't read. This layer shows ONE image and
 * ONE short caption per slide; users swipe/tap through them.
 *
 * Two CTAs at the bottom:
 *   • Primary (teal)   — "Start Calibration" → advances the shell to
 *                        the calibration layer.
 *   • Secondary (amber outline) — "I want detailed instructions" —
 *                        opens the detailed-instructions screen with
 *                        audio narration + full step list + safety.
 *     Hidden if the game has no `detailedInstructions` authored yet.
 *
 * Swipe implementation:
 *   Uses CSS scroll-snap (no drag library) for native feel on mobile and
 *   keyboard/mouse support on desktop. Dot indicators update on scroll via
 *   IntersectionObserver on each slide.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  FileText,
} from 'lucide-react';
import type { InstructionSlide } from '@/config/games/types';

export interface InstructionsLayerV2Props {
  /** Slides to render in the carousel */
  slides: InstructionSlide[];
  /** Game name shown in the header eyebrow */
  gameName: string;
  /**
   * Whether to show the "detailed instructions" secondary CTA.
   * The shell passes true iff the config has `detailedInstructions`.
   */
  hasDetailedInstructions: boolean;
  /** User taps "Start Calibration" — shell advances to calibration layer */
  onStartCalibration: () => void;
  /** User taps the secondary CTA — shell opens detailed-instructions layer */
  onOpenDetailed: () => void;
  /** User taps back — shell returns to basic_info (or age_gender) */
  onBack?: () => void;
}

export function InstructionsLayerV2({
  slides,
  gameName,
  hasDetailedInstructions,
  onStartCalibration,
  onOpenDetailed,
  onBack,
}: InstructionsLayerV2Props) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [imageErrors, setImageErrors] = useState<Set<number>>(new Set());

  // Defensive: always at least one slide
  const safeSlides = useMemo<InstructionSlide[]>(
    () =>
      slides.length > 0
        ? slides
        : [
            {
              image: '',
              caption: 'Get into position — camera at eye level, full body visible.',
            },
          ],
    [slides]
  );

  // Track which slide is centered — IntersectionObserver with scroll-snap
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && entry.intersectionRatio > 0.6) {
            const idx = slideRefs.current.findIndex((el) => el === entry.target);
            if (idx !== -1) setActiveIndex(idx);
          }
        });
      },
      {
        root: scroller,
        threshold: [0.6],
      }
    );

    slideRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [safeSlides.length]);

  const scrollToSlide = useCallback((idx: number) => {
    const el = slideRefs.current[idx];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, []);

  const goPrev = useCallback(() => {
    if (activeIndex > 0) scrollToSlide(activeIndex - 1);
  }, [activeIndex, scrollToSlide]);

  const goNext = useCallback(() => {
    if (activeIndex < safeSlides.length - 1) scrollToSlide(activeIndex + 1);
  }, [activeIndex, safeSlides.length, scrollToSlide]);

  const handleImageError = useCallback((idx: number) => {
    setImageErrors((prev) => {
      const next = new Set(prev);
      next.add(idx);
      return next;
    });
  }, []);

  // Keyboard nav for accessibility
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') goNext();
      if (e.key === 'ArrowLeft') goPrev();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [goNext, goPrev]);

  return (
    <div className="min-h-full flex flex-col bg-[#0A0E17]">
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
            How it looks
          </h1>
        </div>
        {onBack && <div className="w-9" />}
      </div>

      {/* Carousel */}
      <div className="flex-1 flex flex-col justify-center px-0 pb-4">
        <div className="relative">
          {/* Previous chevron (desktop aid — hidden on small screens) */}
          <button
            type="button"
            onClick={goPrev}
            disabled={activeIndex === 0}
            className="
              hidden md:flex absolute left-2 top-1/2 -translate-y-1/2 z-10
              w-10 h-10 rounded-full bg-black/50 border border-white/10
              items-center justify-center text-slate-200
              hover:bg-black/70 disabled:opacity-30 disabled:cursor-not-allowed
              transition
            "
            aria-label="Previous slide"
          >
            <ChevronLeft size={20} />
          </button>

          {/* Scroller */}
          <div
            ref={scrollerRef}
            className="
              flex overflow-x-auto snap-x snap-mandatory
              scroll-smooth gap-3 px-4
              scrollbar-none
            "
            style={{ scrollbarWidth: 'none' }}
          >
            {safeSlides.map((slide, idx) => {
              const hasImage = slide.image && !imageErrors.has(idx);
              return (
                <div
                  key={idx}
                  ref={(el) => {
                    slideRefs.current[idx] = el;
                  }}
                  className="
                    flex-shrink-0 w-full snap-center
                    flex flex-col items-center
                  "
                >
                  <div
                    className="
                      w-full max-w-[420px] mx-auto
                      rounded-2xl overflow-hidden
                      border border-white/8 bg-white/5
                      shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]
                      relative
                    "
                  >
                    {/* Step tag (top-left) */}
                    {slide.stepTag && (
                      <div
                        className="
                          absolute top-3 left-3 z-10
                          inline-flex items-center px-2.5 py-1 rounded-full
                          bg-accent-amber text-[#0A0E17]
                          text-[11px] font-bold uppercase tracking-wide
                        "
                      >
                        {slide.stepTag}
                      </div>
                    )}

                    {/* Image */}
                    <div className="relative w-full aspect-[3/4] bg-[#0A0E17] rounded-2xl overflow-hidden">
                      {hasImage ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={slide.image}
                          alt={slide.caption}
                          className="w-full h-full object-cover"
                          loading={idx === 0 ? 'eager' : 'lazy'}
                          onError={() => handleImageError(idx)}
                        />
                      ) : (
                        <div className="absolute inset-0 flex items-center justify-center text-slate-600">
                          <span className="text-[12px]">Image not available</span>
                        </div>
                      )}

                      {/* Gradient scrim for caption readability */}
                      <div
                        className="
                          absolute inset-x-0 bottom-0 h-32
                          bg-gradient-to-t from-black/90 via-black/60 to-transparent
                          pointer-events-none
                        "
                      />

                      {/* Caption overlay */}
                      <div className="absolute inset-x-0 bottom-0 p-4">
                        <p className="text-[15px] font-semibold text-white leading-snug">
                          {slide.caption}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Next chevron */}
          <button
            type="button"
            onClick={goNext}
            disabled={activeIndex >= safeSlides.length - 1}
            className="
              hidden md:flex absolute right-2 top-1/2 -translate-y-1/2 z-10
              w-10 h-10 rounded-full bg-black/50 border border-white/10
              items-center justify-center text-slate-200
              hover:bg-black/70 disabled:opacity-30 disabled:cursor-not-allowed
              transition
            "
            aria-label="Next slide"
          >
            <ChevronRight size={20} />
          </button>
        </div>

        {/* Dot indicators */}
        {safeSlides.length > 1 && (
          <div
            className="flex items-center justify-center gap-2 mt-4"
            role="tablist"
            aria-label="Slide position"
          >
            {safeSlides.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => scrollToSlide(idx)}
                aria-label={`Go to slide ${idx + 1}`}
                aria-selected={idx === activeIndex}
                role="tab"
                className={`
                  h-1.5 rounded-full transition-all duration-300
                  ${
                    idx === activeIndex
                      ? 'w-6 bg-accent-teal'
                      : 'w-1.5 bg-white/20 hover:bg-white/30'
                  }
                `}
              />
            ))}
          </div>
        )}
      </div>

      {/* CTAs */}
      <div
        className="
          px-4 pb-6 pt-3
          bg-gradient-to-t from-[#0A0E17] via-[#0A0E17]/95 to-transparent
        "
      >
        <div className="w-full max-w-[420px] mx-auto space-y-3">
          <button
            type="button"
            onClick={onStartCalibration}
            className="
              w-full py-3.5 rounded-[12px] font-bold text-[15px]
              bg-accent-teal text-[#0A0E17]
              hover:bg-accent-teal-hover active:scale-[0.97]
              transition-all duration-200
              flex items-center justify-center gap-2
              shadow-[0_6px_24px_var(--color-accent-teal-glow)]
            "
          >
            Start Calibration
            <ArrowRight size={18} />
          </button>
          {hasDetailedInstructions && (
            <button
              type="button"
              onClick={onOpenDetailed}
              className="
                w-full py-3 rounded-[12px] font-semibold text-[14px]
                bg-transparent text-accent-amber
                border border-accent-amber-border
                hover:bg-accent-amber-soft active:scale-[0.97]
                transition-all duration-200
                flex items-center justify-center gap-2
              "
            >
              <FileText size={16} />
              I want detailed instructions
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
