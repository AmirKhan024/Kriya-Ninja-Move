'use client';

/**
 * ReportView — NN6 Fish Tap.
 * Port of report.js: musculage/reflex-age hero, window breakdown, pipeline, recommendation.
 */

import React, { useMemo } from 'react';
import { RotateCcw } from 'lucide-react';
import { calculateScores } from '@/games/fish-tap/scoring';
import type { RawGameData } from '@/games/fish-tap/types';

interface ReportViewProps {
  rawData: Record<string, unknown>;
  profile: { age: number; gender: string };
  onPlayAgain: () => void;
}

function pctColor(pct: number): string {
  if (pct >= 76) return 'text-emerald-400';
  if (pct >= 51) return 'text-blue-400';
  if (pct >= 26) return 'text-yellow-400';
  return 'text-red-400';
}

export function ReportView({ rawData: rawDataRec, profile, onPlayAgain }: ReportViewProps) {
  const rawData = rawDataRec as unknown as RawGameData;

  const scores = useMemo(
    () => calculateScores(rawData, profile.age),
    [rawData, profile.age],
  );

  const heroColor =
    scores.ageDiff <= 0   ? 'text-emerald-400' :
    scores.ageDiff <= 5   ? 'text-accent-teal' :
    scores.ageDiff <= 15  ? 'text-yellow-400'  :
                            'text-red-400';

  return (
    <div className="min-h-full bg-[#0A0E17] text-slate-50 overflow-y-auto">
      <div className="max-w-[520px] mx-auto px-4 py-8 space-y-5">

        {/* ── Header ── */}
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#00E5CC] font-heading">
            Fish Tap · NN6
          </p>
          <h1 className="text-[22px] font-bold font-heading mt-1">Your Results</h1>
          <p className="text-[12px] text-slate-400 mt-0.5">
            {new Date().toLocaleDateString()} · {profile.gender}
          </p>
        </div>

        {/* ── Reflex age hero ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-2xl p-5">
          <div className="flex items-center gap-4">
            <div className="flex-1 space-y-1">
              <p className="text-[10px] text-slate-400 uppercase tracking-widest font-heading">Reflex Age</p>
              <p className={`text-4xl font-black font-heading tabular-nums leading-none ${heroColor}`}>
                {scores.musculage}
              </p>
              <p className="text-[12px] text-slate-300">{scores.interpretation}</p>
            </div>
            <div className="text-right">
              <p className="text-[10px] text-slate-500 uppercase tracking-wider">Your age</p>
              <p className="text-2xl font-bold text-slate-300 tabular-nums">{profile.age}</p>
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between">
            <p className="text-[12px] text-slate-500">Overall Score</p>
            <p className="text-[22px] font-bold tabular-nums">
              {Math.min(100, Math.round(scores.conditioned))}
              <span className="text-[14px] text-slate-400 font-normal"> / 100</span>
            </p>
          </div>
        </div>

        {/* ── Window breakdown ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-3">
          <p className="text-[11px] font-semibold text-slate-400">Window Breakdown</p>
          <div className="grid grid-cols-3 gap-3">
            {[
              { label: 'W1 (0–10s)', pct: scores.w1Pct, pts: scores.w1Points, taps: rawData.w1Taps, spawned: rawData.spawnedW1, max: 10, color: '#00E5CC' },
              { label: 'W2 (10–20s)', pct: scores.w2Pct, pts: scores.w2Points, taps: rawData.w2Taps, spawned: rawData.spawnedW2, max: 30, color: '#3b82f6' },
              { label: 'W3 (20–30s)', pct: scores.w3Pct, pts: scores.w3Points, taps: rawData.w3Taps, spawned: rawData.spawnedW3, max: 60, color: '#FFB547' },
            ].map(w => (
              <div key={w.label} className="bg-black/30 rounded-xl p-3 text-center">
                <p className={`text-[20px] font-bold tabular-nums ${pctColor(w.pct)}`}>{w.pct}%</p>
                <p className="text-[10px] text-slate-500 mt-0.5">{w.label}</p>
                <p className="text-[11px] text-slate-400 mt-1">{w.taps}/{w.spawned ?? w.max} fish</p>
                <p className="text-[11px] text-slate-500">{w.pts} pts</p>
              </div>
            ))}
          </div>
        </div>

        {/* ── Totals ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 grid grid-cols-3 gap-3 text-center">
          {([
            { label: 'Fish Tapped', value: rawData.hits, color: 'text-emerald-400' },
            { label: 'Fish Missed', value: rawData.misses, color: 'text-red-400' },
            { label: 'Total Score', value: Math.round(scores.totalPoints), color: 'text-white' },
          ] as const).map(({ label, value, color }) => (
            <div key={label}>
              <p className={`text-[20px] font-bold ${color}`}>{value}</p>
              <p className="text-[10px] text-slate-500 mt-0.5">{label}</p>
            </div>
          ))}
        </div>

        {/* ── Scoring pipeline ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Scoring Pipeline</p>
          <div className="space-y-1.5 text-[12px]">
            {([
              { label: 'RCS (reflex capacity)',   value: `${scores.rcs} → Band ${scores.yBand}`,  colour: 'text-emerald-400' },
              { label: 'SRI (W3 sustain)',         value: `${scores.sri}% → Band ${scores.xBand}`, colour: 'text-yellow-400' },
              { label: 'Pre-conditioned (60/40)',  value: `${scores.preConditioned}`,              colour: 'text-white' },
              { label: 'Age band',                 value: scores.ageBand,                          colour: 'text-white' },
              { label: 'Age-norm factor',          value: `× ${scores.ageNormFactor?.toFixed(2)}`, colour: 'text-[#00E5CC]' },
              { label: 'Conditioned score',        value: `${scores.conditioned}`,                 colour: 'text-white' },
              { label: 'Reflex Age',               value: `${scores.musculage}`,                  colour: heroColor },
            ] as const).map(({ label, value, colour }) => (
              <div key={label} className="flex justify-between">
                <span className="text-slate-500">{label}</span>
                <span className={`font-medium ${colour}`}>{value}</span>
              </div>
            ))}
          </div>
        </div>

        {/* ── Recommendation ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <div className={`text-[15px] font-bold ${heroColor}`}>{scores.recTitle}</div>
          <p className="text-[13px] text-slate-300 leading-relaxed">{scores.recommendation}</p>
        </div>

        {/* ── Disclaimer ── */}
        <p className="text-[11px] text-slate-600 leading-relaxed">
          Fish Tap is a wellness assessment, not a diagnostic tool. Reflex Age is a tracking metric,
          not a medical result. Avoid if you have active pain. Consult a physician first if unsure.
        </p>

        {/* ── Play again ── */}
        <button type="button" onClick={onPlayAgain}
          className="w-full py-3.5 rounded-[10px] font-bold text-[15px] bg-accent-teal text-[#0A0E17] hover:bg-accent-teal-hover active:scale-[0.97] transition-all duration-200 flex items-center justify-center gap-2 shadow-[0_6px_24px_var(--color-accent-teal-glow)] mb-6">
          <RotateCcw size={18} />
          Play Again
        </button>

      </div>
    </div>
  );
}
