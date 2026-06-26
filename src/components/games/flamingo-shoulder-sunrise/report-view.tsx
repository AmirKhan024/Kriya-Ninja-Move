'use client';

/**
 * ReportView — FA6 Flamingo Shoulder Sunrise.
 * Port of report.js: musculage/mobility-age hero, per-leg breakdown,
 * asymmetry flag, scoring pipeline, recommendation.
 */

import React, { useMemo } from 'react';
import { RotateCcw } from 'lucide-react';
import { calculateScores } from '@/games/flamingo-shoulder-sunrise/scoring';
import type { RawGameData } from '@/games/flamingo-shoulder-sunrise/types';
import type { ReportViewProps } from '@/components/games/registry';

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
    scores.ageDiff <= 5   ? 'text-accent-teal'  :
    scores.ageDiff <= 15  ? 'text-yellow-400'   :
                            'text-red-400';

  const leg1Label = 'Leg 1 (' + (rawData.liftedFirst || 'first') + ' lifted)';
  const leg2Label = 'Leg 2 (' + (rawData.liftedFirst === 'left' ? 'right' : rawData.liftedFirst === 'right' ? 'left' : 'second') + ' lifted)';

  return (
    <div className="min-h-full bg-[#0A0E17] text-slate-50 overflow-y-auto">
      <div className="max-w-[520px] mx-auto px-4 py-8 space-y-5">

        {/* ── Header ── */}
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#00E5CC] font-heading">
            Flamingo Shoulder Sunrise · FA6
          </p>
          <h1 className="text-[22px] font-bold font-heading mt-1">Your Results</h1>
          <p className="text-[12px] text-slate-400 mt-0.5">
            {new Date().toLocaleDateString()} · {profile.gender}
          </p>
          {!scores.plausible && (
            <p className="text-[12px] text-yellow-400 mt-1">Some data values exceeded expected bounds</p>
          )}
        </div>

        {/* ── Mobility-age hero ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-2xl p-5">
          <div className="flex items-center gap-4">
            <div className="flex-1 space-y-1">
              <p className="text-[10px] text-slate-400 uppercase tracking-widest font-heading">Mobility Age</p>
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

        {/* ── Per-leg breakdown ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-3">
          <p className="text-[11px] font-semibold text-slate-400">Per-Leg Breakdown</p>
          <div className="grid grid-cols-2 gap-3">
            {[
              { label: leg1Label, net: scores.leg1Net, pct: scores.leg1Pct, greenHits: scores.leg1GreenHits, redPops: scores.leg1RedPops, color: '#00E5CC' },
              { label: leg2Label, net: scores.leg2Net, pct: scores.leg2Pct, greenHits: scores.leg2GreenHits, redPops: scores.leg2RedPops, color: '#3b82f6' },
            ].map(leg => (
              <div key={leg.label} className="bg-black/30 rounded-xl p-3">
                <p className="text-[10px] text-slate-500 mb-1">{leg.label}</p>
                <p className={`text-[22px] font-bold tabular-nums ${pctColor(leg.pct)}`}>
                  {leg.pct}%
                </p>
                <p className="text-[12px] text-slate-400">{leg.net}/50 pts</p>
                <div className="mt-2 space-y-0.5 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Green hits</span>
                    <span className="text-emerald-400 font-medium">{leg.greenHits}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Leg drops</span>
                    <span className="text-red-400 font-medium">{leg.redPops}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Net hits</span>
                    <span className="text-white font-medium">{Math.max(0, leg.greenHits - leg.redPops)}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
          {scores.asymmetryNote ? (
            <div className="bg-yellow-900/20 border border-yellow-600/30 rounded-lg p-3 text-[12px] text-yellow-300 leading-relaxed">
              {scores.asymmetryNote}
            </div>
          ) : null}
        </div>

        {/* ── Key metrics ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-3">
          <p className="text-[11px] font-semibold text-slate-400">Key Metrics</p>
          <div className="grid grid-cols-3 gap-3 text-center">
            {([
              { label: 'Total Score',     value: scores.totalScore,   color: 'text-white' },
              { label: 'Shoulder L/R',   value: `${scores.paaLeftArm}°/${scores.paaRightArm}°`, color: 'text-white' },
              { label: 'Symmetry',       value: `${scores.symmetryIndex}%`, color: pctColor(100 - scores.symmetryIndex) },
            ] as const).map(({ label, value, color }) => (
              <div key={label}>
                <p className={`text-[17px] font-bold ${color}`}>{value}</p>
                <p className="text-[10px] text-slate-500 mt-0.5">{label}</p>
              </div>
            ))}
          </div>
        </div>

        {/* ── Scoring pipeline ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Scoring Pipeline</p>
          <div className="space-y-1.5 text-[12px]">
            {([
              { label: 'PAA avg (shoulder reach)', value: `${scores.paaAvg}°  → Band ${scores.yBand}`, colour: 'text-emerald-400' },
              { label: 'Symmetry Index (L/R)',     value: `${scores.symmetryIndex}% → Band ${scores.xBand}`, colour: 'text-yellow-400' },
              { label: 'ROM matrix (60/40)',        value: `${scores.preConditioned}`,                colour: 'text-white' },
              { label: 'Balance Stability Factor', value: `× ${scores.balanceStabilityFactor} (${scores.totalBreaches} drops)`, colour: 'text-[#00E5CC]' },
              { label: 'Age band',                 value: scores.ageBand,                              colour: 'text-white' },
              { label: 'Age-norm factor',          value: `× ${scores.ageNormFactor?.toFixed(2)}`,     colour: 'text-[#00E5CC]' },
              { label: 'Conditioned score',        value: `${scores.conditioned}`,                     colour: 'text-white' },
              { label: 'Mobility Age',             value: `${scores.musculage}`,                      colour: heroColor },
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

        {/* ── Safety disclaimer ── */}
        <p className="text-[11px] text-slate-600 leading-relaxed">
          Flamingo Shoulder Sunrise is a <strong>wellness assessment</strong>, not a diagnostic tool.
          Mobility Age is a tracking metric, not a medical result.
          Clear space around you. Skip if you have ankle or knee injuries. Consult a physician first if unsure.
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
