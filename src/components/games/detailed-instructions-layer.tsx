'use client';

/**
 * DetailedInstructionsLayer — Layer 2c of the game shell (v5 UX, opt-in).
 *
 * Opens only when a user taps "I want detailed instructions" on the
 * swipeable carousel (InstructionsLayerV2). Matches the v5-reference
 * `docs/v5-reference/**\/index.html` structure as closely as React allows:
 *
 *   • Title + subtitle
 *   • Browser TTS audio player (play/pause, seek, speed pills)
 *   • Numbered quick-steps
 *   • Safety callout (red border)
 *   • Primary CTA — "I Understand — Let's Begin" — calibration
 *   • Secondary CTA — "I don't understand — show me pictures" — expands image panel
 *
 * Audio rationale: we use the browser's Web Speech API
 * (`window.speechSynthesis`) so we don't have to host pre-recorded .mp3
 * files. One source of truth (the quick-steps text) is narrated on
 * demand in the user's selected voice. Speed can be changed live.
 *
 * Falls back gracefully in browsers without TTS support — the audio
 * box hides itself silently and the rest of the screen still works.
 */

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Pause,
  Play,
  Image as ImageIcon,
  ChevronDown,
  ChevronUp,
  TriangleAlert,
} from 'lucide-react';
import type { DetailedInstructions } from '@/config/games/types';

export interface DetailedInstructionsLayerProps {
  /** Detailed content from the GameConfig */
  content: DetailedInstructions;
  /** User taps primary CTA — shell advances to calibration */
  onUnderstand: () => void;
  /** User taps back — shell returns to the swipeable instruction carousel */
  onBack: () => void;
}

/** Playback speeds exposed in the UI (matches v5-reference) */
const SPEED_OPTIONS = [0.75, 1, 1.15, 1.5, 2] as const;
type PlaybackSpeed = (typeof SPEED_OPTIONS)[number];

/** Internal TTS state machine */
type TtsState = 'idle' | 'playing' | 'paused' | 'unsupported';

/**
 * Build the narration text by concatenating title + subtitle + quick steps
 * + safety notice. Mirrors the v5-reference `buildText()` helper.
 */
function buildNarrationText(content: DetailedInstructions): string {
  const steps = content.quickSteps.map((s) => s.trim()).join('. ');
  return `${content.title}. ${content.subtitle} Here is how to do it. ${steps}. Safety. ${content.safetyNotice}`;
}

export function DetailedInstructionsLayer({
  content,
  onUnderstand,
  onBack,
}: DetailedInstructionsLayerProps) {
  // --- Narration state -----------------------------------------------------
  const [ttsState, setTtsState] = useState<TtsState>(() => {
    if (typeof window === 'undefined') return 'idle';
    return 'speechSynthesis' in window ? 'idle' : 'unsupported';
  });
  const [rate, setRate] = useState<PlaybackSpeed>(1);
  const [progress, setProgress] = useState(0); // 0..1
  const fullText = useMemo(() => buildNarrationText(content), [content]);

  const utterRef = useRef<SpeechSynthesisUtterance | null>(null);
  const startCharRef = useRef(0);
  const currentCharRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const speakStartRef = useRef<number>(0);
  const speakFromAnchorRef = useRef<number>(0); // char index where latest utter started

  const stopTicker = useCallback(() => {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const updateProgressFromChar = useCallback(
    (charIdx: number) => {
      if (!fullText.length) return;
      setProgress(Math.max(0, Math.min(1, charIdx / fullText.length)));
    },
    [fullText.length]
  );

  const startTicker = useCallback(() => {
    stopTicker();
    speakStartRef.current = performance.now();
    speakFromAnchorRef.current = currentCharRef.current;
    const charsPerSec = 14 * rate;
    const step = () => {
      if (ttsState !== 'playing') {
        rafRef.current = null;
        return;
      }
      const elapsed = (performance.now() - speakStartRef.current) / 1000;
      const estimated = speakFromAnchorRef.current + elapsed * charsPerSec;
      if (estimated > currentCharRef.current) {
        currentCharRef.current = Math.min(estimated, fullText.length);
      }
      updateProgressFromChar(currentCharRef.current);
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    // ttsState is captured in closure on purpose — ticker restarts on state flips
  }, [rate, ttsState, fullText.length, stopTicker, updateProgressFromChar]);

  const speakFrom = useCallback(
    (charIndex: number) => {
      if (ttsState === 'unsupported' || typeof window === 'undefined') return;
      const synth = window.speechSynthesis;
      // Detach stale handlers so an older utterance's onend doesn't race
      if (utterRef.current) {
        utterRef.current.onend = null;
        utterRef.current.onerror = null;
        utterRef.current.onboundary = null;
      }
      synth.cancel();
      stopTicker();

      const clamped = Math.max(0, Math.min(charIndex, fullText.length));
      if (clamped >= fullText.length) {
        currentCharRef.current = 0;
        setProgress(0);
        setTtsState('idle');
        return;
      }

      startCharRef.current = clamped;
      currentCharRef.current = clamped;

      const utter = new SpeechSynthesisUtterance(fullText.slice(clamped));
      utter.rate = rate;
      utter.pitch = 1;
      utter.volume = 1;

      utter.onboundary = (e) => {
        if (typeof e.charIndex === 'number') {
          currentCharRef.current = startCharRef.current + e.charIndex;
          updateProgressFromChar(currentCharRef.current);
        }
      };
      utter.onend = () => {
        currentCharRef.current = 0;
        setProgress(0);
        setTtsState('idle');
        stopTicker();
      };
      utter.onerror = () => {
        setTtsState('idle');
        stopTicker();
      };

      utterRef.current = utter;
      synth.speak(utter);
      setTtsState('playing');
    },
    [fullText, rate, ttsState, stopTicker, updateProgressFromChar]
  );

  // Re-start ticker whenever we flip to 'playing'
  useEffect(() => {
    if (ttsState === 'playing') {
      startTicker();
    } else {
      stopTicker();
    }
    return () => stopTicker();
  }, [ttsState, startTicker, stopTicker]);

  const handlePlay = useCallback(() => {
    if (ttsState === 'unsupported') return;
    const synth = window.speechSynthesis;
    if (ttsState === 'paused') {
      synth.resume();
      setTtsState('playing');
      return;
    }
    if (ttsState === 'idle') {
      const from =
        currentCharRef.current >= fullText.length ? 0 : currentCharRef.current;
      speakFrom(from);
    }
  }, [ttsState, fullText.length, speakFrom]);

  const handlePause = useCallback(() => {
    if (ttsState === 'playing' && typeof window !== 'undefined') {
      window.speechSynthesis.pause();
      setTtsState('paused');
    }
  }, [ttsState]);

  const handleSeek = useCallback(
    (frac: number) => {
      const clamped = Math.max(0, Math.min(1, frac));
      const target = Math.floor(fullText.length * clamped);
      currentCharRef.current = target;
      setProgress(clamped);
      if (ttsState === 'playing' || ttsState === 'paused') {
        speakFrom(target);
      }
    },
    [fullText.length, ttsState, speakFrom]
  );

  const handleRateChange = useCallback(
    (newRate: PlaybackSpeed) => {
      setRate(newRate);
      if (ttsState === 'playing' || ttsState === 'paused') {
        // Re-start from current position with new rate
        speakFrom(currentCharRef.current);
      }
    },
    [ttsState, speakFrom]
  );

  // Stop speaking if the component unmounts or tab is closed
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Seek bar pointer handling
  const seekRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const onSeekPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    updateSeekFromEvent(e.clientX);
  };
  const onSeekPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateSeekFromEvent(e.clientX);
  };
  const onSeekPointerUp = () => {
    draggingRef.current = false;
  };
  const updateSeekFromEvent = (clientX: number) => {
    const el = seekRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const frac = (clientX - rect.left) / rect.width;
    handleSeek(frac);
  };

  // --- Image panel ---------------------------------------------------------
  // Default the picture panel to OPEN when imageSteps are present — V2 parity
  // (user request 2026-05-14): images should appear in the detailed-instructions
  // layer by default for every game that has imageSteps populated.
  const [imagePanelOpen, setImagePanelOpen] = useState(
    (content.imageSteps?.length ?? 0) > 0,
  );
  const hasImageSteps = (content.imageSteps?.length ?? 0) > 0;

  // --- Render --------------------------------------------------------------
  return (
    <div className="min-h-full bg-[#0A0E17]">
      {/* Header bar */}
      <div className="px-4 pt-6 pb-2 flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          className="
            p-2 -ml-2 rounded-lg text-slate-400
            hover:bg-white/5 active:scale-95 transition-all
          "
          aria-label="Back to instruction carousel"
        >
          <ArrowLeft size={20} />
        </button>
        <div className="flex-1 text-center pr-9">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-accent-teal">
            Detailed instructions
          </p>
        </div>
      </div>

      <main className="max-w-[640px] mx-auto px-4 pb-24">
        <div
          className="
            rounded-2xl border border-white/10 bg-[#131A2B]
            px-5 py-6
            shadow-[0_8px_32px_rgba(0,0,0,0.35)]
          "
        >
          {/* Title + subtitle */}
          <h1 className="text-[28px] font-bold text-white leading-tight text-center mb-2 font-heading">
            {content.title}
          </h1>
          <p className="text-[15px] text-slate-400 text-center mb-5 leading-relaxed">
            {content.subtitle}
          </p>

          {/* Audio player */}
          {ttsState !== 'unsupported' && (
            <div
              className="
                rounded-[14px] border border-accent-teal-border
                bg-accent-teal-soft
                p-3.5 mb-6
              "
            >
              <p className="text-center text-[13px] text-slate-400 mb-2.5">
                🔊 Tap play to listen
              </p>
              <div className="flex items-center gap-2.5 mb-2">
                {ttsState === 'playing' ? (
                  <button
                    type="button"
                    onClick={handlePause}
                    className="
                      shrink-0 h-10 px-4 rounded-full font-bold text-[13px]
                      bg-accent-teal text-[#0A0E17]
                      inline-flex items-center gap-1.5
                      active:scale-95 transition
                    "
                    aria-label="Pause narration"
                  >
                    <Pause size={14} fill="currentColor" />
                    Pause
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handlePlay}
                    className="
                      shrink-0 h-10 px-4 rounded-full font-bold text-[13px]
                      bg-accent-teal text-[#0A0E17]
                      inline-flex items-center gap-1.5
                      active:scale-95 transition
                    "
                    aria-label="Play narration"
                  >
                    <Play size={14} fill="currentColor" />
                    Play
                  </button>
                )}

                {/* Seek bar */}
                <div
                  ref={seekRef}
                  className="flex-1 h-7 relative cursor-pointer"
                  role="slider"
                  aria-label="Narration progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(progress * 100)}
                  tabIndex={0}
                  onPointerDown={onSeekPointerDown}
                  onPointerMove={onSeekPointerMove}
                  onPointerUp={onSeekPointerUp}
                  onPointerCancel={onSeekPointerUp}
                >
                  <div
                    className="
                      absolute inset-x-0 top-1/2 -translate-y-1/2
                      h-[6px] rounded-full bg-white/10
                    "
                  />
                  <div
                    className="
                      absolute left-0 top-1/2 -translate-y-1/2
                      h-[6px] rounded-full bg-accent-teal
                    "
                    style={{ width: `${progress * 100}%` }}
                  />
                  <div
                    className="
                      absolute top-1/2
                      w-3.5 h-3.5 rounded-full bg-accent-teal
                      -translate-x-1/2 -translate-y-1/2
                      shadow-[0_0_0_4px_var(--color-accent-teal-glow)]
                    "
                    style={{ left: `${progress * 100}%` }}
                  />
                </div>
              </div>

              {/* Speed pills */}
              <div className="flex gap-1.5 flex-wrap justify-center">
                {SPEED_OPTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => handleRateChange(s)}
                    className={`
                      px-2.5 py-1 rounded-full text-[12.5px] font-semibold
                      transition
                      ${
                        rate === s
                          ? 'bg-accent-amber text-[#0A0E17] border border-accent-amber'
                          : 'bg-transparent text-slate-400 border border-white/10 hover:border-white/20'
                      }
                    `}
                    aria-pressed={rate === s}
                  >
                    {s}x
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Quick steps */}
          <h2 className="text-[18px] font-bold text-accent-teal tracking-wide mb-3 font-heading">
            Quick Steps
          </h2>
          <ul className="space-y-3 mb-6">
            {content.quickSteps.map((step, idx) => (
              <li
                key={idx}
                className="
                  flex items-start gap-3
                  bg-white/[0.02] border border-white/10
                  rounded-[10px] px-3.5 py-3
                "
              >
                <span
                  className="
                    shrink-0 w-7 h-7 rounded-full
                    bg-accent-teal text-[#0A0E17]
                    inline-flex items-center justify-center
                    font-bold text-[15px]
                  "
                >
                  {idx + 1}
                </span>
                <span className="text-[15px] text-slate-100 leading-relaxed">
                  {step}
                </span>
              </li>
            ))}
          </ul>

          {/* Safety */}
          <div
            className="
              flex items-start gap-2.5
              rounded-[10px] border border-accent-danger-border
              bg-accent-danger-soft
              px-3.5 py-3 mb-6
            "
            role="note"
          >
            <TriangleAlert
              size={18}
              className="text-[var(--color-accent-danger)] shrink-0 mt-0.5"
            />
            <span className="text-[15px] text-slate-100 leading-snug">
              {content.safetyNotice}
            </span>
          </div>

          {/* CTAs */}
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={onUnderstand}
              className="
                w-full min-h-[54px] px-4 rounded-[12px]
                font-bold text-[16px]
                bg-accent-teal text-[#0A0E17]
                hover:bg-accent-teal-hover active:scale-[0.98]
                transition
                inline-flex items-center justify-center gap-2
                shadow-[0_6px_24px_var(--color-accent-teal-glow)]
              "
            >
              I Understand — Let&apos;s Begin
              <ArrowRight size={18} />
            </button>

            {hasImageSteps && (
              <button
                type="button"
                onClick={() => setImagePanelOpen((v) => !v)}
                className="
                  w-full min-h-[54px] px-4 rounded-[12px]
                  font-semibold text-[15px]
                  bg-transparent text-accent-amber
                  border border-accent-amber-border
                  hover:bg-accent-amber-soft active:scale-[0.98]
                  transition
                  inline-flex items-center justify-center gap-2
                "
                aria-expanded={imagePanelOpen}
              >
                <ImageIcon size={16} />
                {imagePanelOpen
                  ? 'Hide Pictures'
                  : "I don't understand — Show me pictures"}
                {imagePanelOpen ? (
                  <ChevronUp size={16} />
                ) : (
                  <ChevronDown size={16} />
                )}
              </button>
            )}
          </div>

          {/* Image panel (collapsible) */}
          {hasImageSteps && (
            <div
              className={`
                overflow-hidden
                transition-[max-height] duration-500 ease-out
                ${imagePanelOpen ? 'max-h-[4000px] mt-5' : 'max-h-0'}
              `}
              aria-hidden={!imagePanelOpen}
            >
              <p className="text-center text-[14px] text-slate-400 mb-3">
                Follow these pictures in order from top to bottom.
              </p>
              <div className="space-y-3">
                {content.imageSteps?.map((step, idx) => (
                  <div
                    key={idx}
                    className="
                      rounded-[12px] overflow-hidden
                      border border-white/10 bg-white/[0.02]
                    "
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={step.image}
                      alt={step.caption}
                      className="w-full block bg-black"
                      loading="lazy"
                    />
                    <div className="px-3.5 py-3 text-[15px] text-slate-100">
                      {step.stepTag && (
                        <span
                          className="
                            inline-block align-middle mr-2
                            bg-accent-amber text-[#0A0E17]
                            font-bold text-[12px] uppercase tracking-wide
                            px-2 py-0.5 rounded-full
                          "
                        >
                          {step.stepTag}
                        </span>
                      )}
                      {step.caption}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
