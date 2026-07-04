'use client';

/**
 * ReportView — React port of cat_stance/js/report.js.
 * Renders musculage hero, CDE pipeline, per-set cards, comp breakdown,
 * leg asymmetry, Gantt bar, and live age-slider recalculation.
 * Layout mirrors the original HTML report screen.
 */

import React, { useState, useMemo } from 'react';
import { RotateCcw } from 'lucide-react';
import { computeCDE, AGE_COHORTS } from '@/games/cat-stance/scoring';
import type { RawGameData } from '@/games/cat-stance/types';

const RING_C = 2 * Math.PI * 35;

interface ReportViewProps {
  rawData: Record<string, unknown>;
  profile: { age: number; gender: string };
  onPlayAgain: () => void;
}

export function ReportView({ rawData: rawDataRec, profile, onPlayAgain }: ReportViewProps) {
  const rawData = rawDataRec as unknown as RawGameData;
  const [sliderAge, setSliderAge] = useState(Math.max(18, Math.min(85, profile.age)));

  const cde = useMemo(
    () => computeCDE(rawData.totalCleanTaps, rawData.totalCompHits, sliderAge, 0),
    [rawData, sliderAge],
  );

  const ageDiff = sliderAge - cde.musculage;
  const musMsg =
    ageDiff > 0
      ? `Your balance moves ${ageDiff} year${ageDiff !== 1 ? 's' : ''} younger.`
      : ageDiff === 0
        ? 'Your balance matches your age exactly.'
        : `Balance age is ${Math.abs(ageDiff)} year${Math.abs(ageDiff) !== 1 ? 's' : ''} older than biological.`;

  const sets = rawData.sets;
  const SET_LABELS = ['Set 1 — Right foot back', 'Set 2 — Left foot back'];

  const wt = (sets[0]?.compEvents?.wt ?? 0) + (sets[1]?.compEvents?.wt ?? 0);
  const bh = (sets[0]?.compEvents?.bh ?? 0) + (sets[1]?.compEvents?.bh ?? 0);
  const fp = (sets[0]?.compEvents?.fp ?? 0) + (sets[1]?.compEvents?.fp ?? 0);
  const maxComp  = Math.max(wt, bh, fp, 1);
  const totalComp = wt + bh + fp;

  const asymPct  = Math.round(rawData.legAsymmetry * 100);
  const asymLabel =
    asymPct <= 10 ? 'Excellent'
      : asymPct <= 20 ? 'Moderate asymmetry'
        : 'Significant asymmetry — left/right balance training recommended';

  const cleanFrac = rawData.totalCleanTaps / 12;
  const compFrac  = rawData.totalCompHits / Math.max(rawData.totalCleanTaps + rawData.totalCompHits, 1);

  // CDE pre-cond as 0-1 for progress ring
  const ringFrac  = Math.min(1, Math.max(0, cde.preCondPct / 100));

  return (
    <div className="min-h-full bg-[#0A0E17] text-slate-50 overflow-y-auto">
      <div className="max-w-[520px] mx-auto px-4 py-8 space-y-5">

        {/* ── Header ── */}
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-accent-teal font-heading">
            Cat Stance · BB7
          </p>
          <h1 className="text-[22px] font-bold font-heading mt-1">Your Results</h1>
          <p className="text-[12px] text-slate-400 mt-0.5">
            {new Date().toLocaleDateString()} · {profile.gender}
          </p>
        </div>

        {/* ── Musculage hero ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-2xl p-5">
          <div className="flex items-center gap-4">
            {/* Progress ring */}
            <div className="flex-shrink-0">
              <svg viewBox="0 0 80 80" className="w-16 h-16">
                <circle cx="40" cy="40" r="35" fill="none" stroke="#1E2A45" strokeWidth="5" />
                <circle
                  cx="40" cy="40" r="35"
                  fill="none"
                  stroke="#00E5CC"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={RING_C}
                  strokeDashoffset={RING_C * (1 - ringFrac)}
                  transform="rotate(-90 40 40)"
                />
              </svg>
            </div>
            {/* Hero values */}
            <div className="flex-1 space-y-1">
              <p className="text-[10px] text-slate-400 uppercase tracking-widest font-heading">Balance Age</p>
              <p className="text-4xl font-black text-accent-teal font-heading tabular-nums leading-none">
                {cde.musculage}
              </p>
              <p className="text-[12px] text-slate-300">{musMsg}</p>
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between">
            <p className="text-[12px] text-slate-500">Display Score</p>
            <p className="text-[22px] font-bold tabular-nums">
              {Math.round(cde.displayScore)}
              <span className="text-[14px] text-slate-400 font-normal"> / 100</span>
            </p>
          </div>
        </div>

        {/* ── Per-set cards ── */}
        {sets.map((s, i) => (
          <div key={i} className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4">
            <p className="text-[11px] font-semibold text-slate-400 mb-3">{SET_LABELS[i]}</p>
            <div className="grid grid-cols-4 gap-2 text-center">
              {([
                { label: 'Clean', value: s.cleanTaps, colour: 'text-emerald-400' },
                { label: 'Comps', value: s.compHits,  colour: 'text-red-400' },
                { label: 'Misses', value: s.misses,   colour: 'text-slate-400' },
                { label: 'Score', value: `${s.score} pts`, colour: 'text-white' },
              ] as const).map(({ label, value, colour }) => (
                <div key={label}>
                  <p className={`text-[18px] font-bold ${colour}`}>{value}</p>
                  <p className="text-[10px] text-slate-500 mt-0.5">{label}</p>
                </div>
              ))}
            </div>
          </div>
        ))}

        {/* ── Leg asymmetry ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 flex items-center justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold text-slate-400 mb-0.5">Left / Right Asymmetry</p>
            <p className="text-[13px] text-slate-300">{asymLabel}</p>
          </div>
          <p className="text-2xl font-bold text-accent-teal tabular-nums flex-shrink-0">{asymPct}%</p>
        </div>

        {/* ── Compensation breakdown ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-3">
          <div className="flex justify-between items-baseline">
            <p className="text-[11px] font-semibold text-slate-400">Compensations</p>
            <p className="text-[12px] text-slate-300">
              {totalComp} event{totalComp !== 1 ? 's' : ''}
            </p>
          </div>
          {([
            { label: 'Weight transfer', value: wt },
            { label: 'Back hop',        value: bh },
            { label: 'Front heel plant', value: fp },
          ] as const).map(({ label, value }) => (
            <div key={label} className="space-y-1">
              <div className="flex justify-between text-[12px]">
                <span className="text-slate-400">{label}</span>
                <span className="text-white font-medium">{value}</span>
              </div>
              <div className="h-1.5 bg-white/8 rounded-full overflow-hidden">
                <div
                  className="h-full bg-red-400/70 rounded-full transition-all"
                  style={{ width: `${Math.round((value / maxComp) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>

        {/* ── Gantt bar ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Tap vs Compensation Ratio</p>
          <div className="h-4 bg-white/5 rounded-full overflow-hidden flex">
            <div
              className="h-full bg-emerald-400 rounded-l-full"
              style={{ width: `${Math.round(cleanFrac * 100)}%` }}
            />
            <div
              className="h-full bg-red-400"
              style={{ width: `${Math.round(compFrac * 100)}%` }}
            />
          </div>
          <div className="flex gap-5 text-[11px] text-slate-500">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
              Clean taps ({rawData.totalCleanTaps})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-red-400 inline-block" />
              Comp hits ({rawData.totalCompHits})
            </span>
          </div>
        </div>

        {/* ── CDE pipeline ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Score Pipeline (CDE)</p>
          <div className="space-y-1.5 text-[12px]">
            {([
              { label: 'Clean taps', value: `${rawData.totalCleanTaps} / 12 → band ${cde.xb}`, colour: 'text-emerald-400' },
              { label: 'Comp hits',  value: `${rawData.totalCompHits} → band ${cde.yb}`,       colour: 'text-red-400' },
              { label: 'Pre-conditioned', value: `${Math.round(cde.preCondPct)}%`,              colour: 'text-white' },
              { label: 'Age cohort', value: `${AGE_COHORTS[cde.cohort]} ×${cde.factor.toFixed(2)}`, colour: 'text-white' },
              { label: 'Conditioned', value: `${Math.round(cde.conditionedPct)}%`,              colour: 'text-white' },
              { label: 'Display score', value: `${Math.round(cde.displayScore)}`,               colour: 'text-accent-teal' },
            ] as const).map(({ label, value, colour }) => (
              <div key={label} className="flex justify-between">
                <span className="text-slate-500">{label}</span>
                <span className={`font-medium ${colour}`}>{value}</span>
              </div>
            ))}
          </div>
        </div>

        {/* ── Age slider ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-3">
          <div className="flex justify-between items-center">
            <p className="text-[12px] font-semibold text-slate-400">Recalculate for age</p>
            <p className="text-accent-teal font-bold tabular-nums">{sliderAge}</p>
          </div>
          <input
            type="range"
            min={18}
            max={85}
            value={sliderAge}
            onChange={e => setSliderAge(parseInt(e.target.value, 10))}
            className="w-full accent-teal-slider"
          />
          <div className="flex justify-between text-[10px] text-slate-600">
            <span>18</span><span>85</span>
          </div>
        </div>

        {/* ── Safety copy ── */}
        <p className="text-[11px] text-slate-600 leading-relaxed">
          This assessment is for informational purposes only and does not constitute medical advice.
          Consult a qualified healthcare professional before starting any balance or movement programme.
        </p>

        {/* ── Play again ── */}
        <button
          type="button"
          onClick={onPlayAgain}
          className="
            w-full py-3.5 rounded-[10px] font-bold text-[15px]
            bg-accent-teal text-[#0A0E17]
            hover:bg-accent-teal-hover active:scale-[0.97]
            transition-all duration-200
            flex items-center justify-center gap-2
            shadow-[0_6px_24px_var(--color-accent-teal-glow)]
            mb-6
          "
        >
          <RotateCcw size={18} />
          Play Again
        </button>

      </div>
    </div>
  );
}
