'use client';

/**
 * ReportView — BB6 Peacock Stance.
 * Port of report.js: musculage hero, pipeline breakdown, per-leg cards,
 * reduction reasons, live age-slider recalculation.
 */

import React, { useState, useMemo } from 'react';
import { RotateCcw } from 'lucide-react';
import { computeCDE, AGE_COHORTS } from '@/games/peacock-stance/scoring';
import type { RawGameData } from '@/games/peacock-stance/types';

const RING_C = 2 * Math.PI * 35;
const BAND_PCT_LABELS = ['61%', '71%', '81%', '91%', '100%'];

interface ReportViewProps {
  rawData: Record<string, unknown>;
  profile: { age: number; gender: string };
  onPlayAgain: () => void;
}

export function ReportView({ rawData: rawDataRec, profile, onPlayAgain }: ReportViewProps) {
  const rawData = rawDataRec as unknown as RawGameData;
  const [sliderAge, setSliderAge] = useState(Math.max(18, Math.min(85, profile.age)));

  const cde = useMemo(
    () => computeCDE(rawData.greenBusts, rawData.redBusts, sliderAge, rawData.penalL3Points ?? 0),
    [rawData, sliderAge],
  );

  const ageDiff   = cde.musculage - sliderAge;
  const verdict   = ageDiff < -3 ? 'younger' : ageDiff <= 3 ? 'same' : ageDiff <= 12 ? 'older' : 'much-older';
  const verdictLabel =
    ageDiff < -3  ? `${Math.abs(ageDiff)} yrs younger` :
    ageDiff <= 3  ? 'Same as your age' :
    ageDiff <= 12 ? `${ageDiff} yrs older` :
                    `${ageDiff} yrs older — needs attention`;

  const verdictColor =
    verdict === 'younger'    ? 'text-emerald-400' :
    verdict === 'same'       ? 'text-accent-teal' :
    verdict === 'older'      ? 'text-yellow-400'  :
                               'text-red-400';

  // Reduction reasons — verbatim from report.js
  const reductions: string[] = [];
  const maxGreen = 18;
  const missed   = maxGreen - rawData.greenBusts;
  if (missed > 0) reductions.push(`${missed} missed green target${missed > 1 ? 's' : ''} (lower green-bust band)`);
  if (rawData.redBusts > 0) reductions.push(`${rawData.redBusts} foot-drop${rawData.redBusts > 1 ? 's' : ''} (Penal Level 2 — priced into red-bust band)`);
  if ((rawData.penalL3Points ?? 0) > 0) reductions.push(`${rawData.penalLevel3Count ?? 0} standing-posture break${(rawData.penalLevel3Count ?? 0) > 1 ? 's' : ''} — Penal Level 3 (−${rawData.penalL3Points} pts deducted)`);
  if (cde.conditionedPct > 100) reductions.push(`Conditioned score (${cde.conditionedPct.toFixed(1)}) exceeded 100 — displayed as 100; uncapped value used for musculage`);
  if (reductions.length === 0) reductions.push('No reductions — excellent performance!');

  const ringFrac = Math.min(1, Math.max(0, cde.preCondPct / 100));

  return (
    <div className="min-h-full bg-[#0A0E17] text-slate-50 overflow-y-auto">
      <div className="max-w-[520px] mx-auto px-4 py-8 space-y-5">

        {/* ── Header ── */}
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-purple-400 font-heading">
            Peacock Stance · BB6
          </p>
          <h1 className="text-[22px] font-bold font-heading mt-1">Your Results</h1>
          <p className="text-[12px] text-slate-400 mt-0.5">
            {new Date().toLocaleDateString()} · {profile.gender}
          </p>
        </div>

        {/* ── Musculage hero ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-2xl p-5">
          <div className="flex items-center gap-4">
            <div className="flex-shrink-0">
              <svg viewBox="0 0 80 80" className="w-16 h-16">
                <circle cx="40" cy="40" r="35" fill="none" stroke="#1E2A45" strokeWidth="5" />
                <circle
                  cx="40" cy="40" r="35"
                  fill="none"
                  stroke="#a855f7"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={RING_C}
                  strokeDashoffset={RING_C * (1 - ringFrac)}
                  transform="rotate(-90 40 40)"
                />
              </svg>
            </div>
            <div className="flex-1 space-y-1">
              <p className="text-[10px] text-slate-400 uppercase tracking-widest font-heading">Muscle Age</p>
              <p className="text-4xl font-black text-purple-400 font-heading tabular-nums leading-none">
                {cde.musculage}
              </p>
              <p className={`text-[12px] font-medium ${verdictColor}`}>{verdictLabel}</p>
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between">
            <p className="text-[12px] text-slate-500">Display Score</p>
            <p className="text-[22px] font-bold tabular-nums">
              {Math.round(cde.displayScore)}
              <span className="text-[14px] text-slate-400 font-normal"> / 100</span>
            </p>
          </div>
          {/* Score bar */}
          <div className="mt-2 h-1.5 bg-white/5 rounded-full overflow-hidden">
            <div
              className="h-full bg-purple-400 rounded-full transition-all"
              style={{ width: `${Math.round(cde.displayScore)}%` }}
            />
          </div>
        </div>

        {/* ── Per-leg cards ── */}
        <div className="grid grid-cols-2 gap-3">
          {[
            { title: 'Leg 1', g: rawData.leg1Green, r: rawData.leg1Red, sway: rawData.leg1MaxSway },
            { title: 'Leg 2', g: rawData.leg2Green, r: rawData.leg2Red, sway: rawData.leg2MaxSway },
          ].map(leg => (
            <div key={leg.title} className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
              <p className="text-[11px] font-semibold text-slate-400">{leg.title}</p>
              <div className="space-y-1.5 text-[13px]">
                <div className="flex justify-between">
                  <span className="text-slate-500">Green busts</span>
                  <span className="text-emerald-400 font-bold">{leg.g}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Foot drops</span>
                  <span className="text-red-400 font-bold">{leg.r}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Max sway</span>
                  <span className="text-white font-medium">{leg.sway}°</span>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* ── Scoring pipeline ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Scoring Pipeline (CDE)</p>
          <div className="space-y-1.5 text-[12px]">
            {([
              { label: 'Green busts (X-axis, 70%)', value: `${rawData.greenBusts} / 18 → Band ${cde.xb} (${BAND_PCT_LABELS[cde.xb]})`, colour: 'text-emerald-400' },
              { label: 'Red busts (Y-axis, 30%)',   value: `${rawData.redBusts} → Band ${cde.yb} (${BAND_PCT_LABELS[cde.yb]})`,        colour: 'text-red-400' },
              { label: 'Pre-conditioned score',     value: `${cde.preCondPct.toFixed(1)}%`,                                            colour: 'text-white' },
              { label: 'Age cohort',                value: `${AGE_COHORTS[cde.cohort]}`,                                               colour: 'text-white' },
              { label: 'Age-norm factor',           value: `× ${cde.factor.toFixed(2)}`,                                              colour: 'text-purple-300' },
              { label: 'Conditioned score',         value: `${cde.conditionedPct.toFixed(1)}%${cde.conditionedPct > 100 ? ' (capped)' : ''}`, colour: 'text-white' },
              { label: 'Penal deductions',          value: (rawData.penalL3Points ?? 0) > 0 ? `−${rawData.penalL3Points} pts` : 'None', colour: 'text-red-400' },
              { label: 'Effective score',           value: `${cde.effectivePct.toFixed(1)}%`,                                         colour: 'text-white' },
              { label: 'Display score (≤ 100)',     value: `${Math.round(cde.displayScore)}`,                                         colour: 'text-purple-400' },
            ] as const).map(({ label, value, colour }) => (
              <div key={label} className="flex justify-between">
                <span className="text-slate-500">{label}</span>
                <span className={`font-medium ${colour}`}>{value}</span>
              </div>
            ))}
          </div>
        </div>

        {/* ── Reduction reasons ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Reasons for Score Reduction</p>
          <div className="space-y-1.5">
            {reductions.map((r, i) => (
              <p key={i} className="text-[12px] text-slate-300 leading-relaxed">{r}</p>
            ))}
          </div>
        </div>

        {/* ── Age slider ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-3">
          <div className="flex justify-between items-center">
            <p className="text-[12px] font-semibold text-slate-400">Recalculate for age</p>
            <p className="text-purple-400 font-bold tabular-nums">{sliderAge}</p>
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
          <p className="text-[12px] text-slate-400">
            Muscle age: <span className="text-purple-400 font-bold">{cde.musculage}</span>
            {' · '}Display score: <span className="text-white font-bold">{Math.round(cde.displayScore)}</span>
          </p>
        </div>

        {/* ── Disclaimer ── */}
        <p className="text-[11px] text-slate-600 leading-relaxed">
          This assessment is for informational purposes only and does not constitute medical advice.
          Avoid if you have active pain or ankle/knee injury.
          Consult a physician before starting any exercise programme.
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
