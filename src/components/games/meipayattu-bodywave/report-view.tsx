'use client';

/**
 * ReportView — KS5 Meipayattu Body Wave.
 * Port of report.js: musculage/mobility-age hero, pipeline detail, key metrics,
 * per-wave smoothness, recommendation.
 */

import React, { useMemo } from 'react';
import { RotateCcw } from 'lucide-react';
import { computeCDE, AGE_COHORTS } from '@/games/meipayattu-bodywave/scoring';
import type { RawGameData } from '@/games/meipayattu-bodywave/types';
import type { ReportViewProps } from '@/components/games/registry';

function heroColorClass(ageDiff: number): string {
  if (ageDiff <= 0)  return 'text-emerald-400';
  if (ageDiff <= 8)  return 'text-accent-teal';
  if (ageDiff <= 15) return 'text-yellow-400';
  return 'text-red-400';
}

function heroColorHex(ageDiff: number): string {
  if (ageDiff <= 0)  return '#22C55E';
  if (ageDiff <= 8)  return '#00E5CC';
  if (ageDiff <= 15) return '#FFB547';
  return '#FF4D6A';
}

function pctColor(pct: number): string {
  if (pct >= 76) return 'text-emerald-400';
  if (pct >= 51) return 'text-blue-400';
  if (pct >= 26) return 'text-yellow-400';
  return 'text-red-400';
}

function interpretation(ageDiff: number): string {
  if (ageDiff < -5)  return 'Your movement sequencing is tracking younger than your age — excellent body-wave integration!';
  if (ageDiff <= 5)  return 'Body wave flow is right on track for your age. Keep practising the sequential sweep!';
  if (ageDiff <= 15) return 'Sequencing is a little below average for your age. Regular body-wave drills can improve the integration.';
  return 'Multi-segment sequencing needs attention. Consider working with a movement coach on progressive body-wave exercises.';
}

function recTitle(pct: number): string {
  if (pct >= 87.5) return 'Excellent';
  if (pct >= 75)   return 'Good';
  if (pct >= 50)   return 'Adequate';
  if (pct >= 25)   return 'Needs Work';
  return 'See Your Movement Coach';
}

function recText(pct: number): string {
  if (pct >= 87.5) return 'Outstanding body-wave sequencing! All five zones were activated smoothly in order across waves. Your motor-control integration is excellent — maintain it with regular Kalaripayattu conditioning flows.';
  if (pct >= 75)   return 'Good movement sequencing. You swept through most zones in order with reasonable smoothness. To improve, practise slower, more deliberate waves — focusing on each zone as a distinct beat.';
  if (pct >= 50)   return 'Moderate sequencing ability. Some zones were skipped or missed before the window closed. Slow down the wave and practise one zone at a time, then link them progressively into a continuous sweep.';
  if (pct >= 25)   return 'Below-average sequencing detected. The wave may be starting too fast or skipping segments. Try a guided body-wave drill with a partner or mirror — slow motion first, then build speed.';
  return 'Multi-segment body-wave sequencing is significantly below average. A movement assessment with a Kalaripayattu instructor or physiotherapist is recommended to identify restriction or motor-control gaps.';
}

export function ReportView({ rawData: rawDataRec, profile, onPlayAgain }: ReportViewProps) {
  const rawData = rawDataRec as unknown as RawGameData;

  const scores = useMemo(
    () => computeCDE(rawData.greenBusts ?? 0, rawData.redBusts ?? 0, profile.age, 0),
    [rawData.greenBusts, rawData.redBusts, profile.age],
  );

  const ageDiff     = scores.musculage - profile.age;
  const colorClass  = heroColorClass(ageDiff);
  const colorHex    = heroColorHex(ageDiff);
  const avgSmPct    = Math.round((rawData.avgSmoothness || 0) * 100);
  const byw         = rawData.smoothnessByWave || [];
  const smWave      = (i: number): string =>
    byw[i] !== undefined ? Math.round(byw[i] * 100) + '%' : '—';
  const overhead    = rawData.overheadReached ?? 0;

  const capped = scores.conditionedPct > 100 ? ' (capped to 100 for display)' : '';

  return (
    <div className="min-h-full bg-[#0A0E17] text-slate-50 overflow-y-auto">
      <div className="max-w-[520px] mx-auto px-4 py-8 space-y-5">

        {/* ── Header ── */}
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#00E5CC] font-heading">
            Meipayattu · KS5
          </p>
          <h1 className="text-[22px] font-bold font-heading mt-1">Your Results</h1>
          <p className="text-[12px] text-slate-400 mt-0.5">
            {new Date().toLocaleDateString()} · {profile.gender}
            {rawData.elapsed ? ` · ${Math.round(rawData.elapsed)}s` : ''}
          </p>
        </div>

        {/* ── Mobility age hero ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-2xl p-5">
          <div className="flex items-center gap-4">
            <div className="flex-1 space-y-1">
              <p className="text-[10px] text-slate-400 uppercase tracking-widest font-heading">
                Mobility Age
              </p>
              <p className={`text-4xl font-black font-heading tabular-nums leading-none ${colorClass}`}>
                {scores.musculage}
              </p>
              <p className="text-[12px] text-slate-300">{interpretation(ageDiff)}</p>
            </div>
            <div className="text-right">
              <p className="text-[10px] text-slate-500 uppercase tracking-wider">Your age</p>
              <p className="text-2xl font-bold text-slate-300 tabular-nums">{profile.age}</p>
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between">
            <p className="text-[12px] text-slate-500">Display Score</p>
            <p className="text-[22px] font-bold tabular-nums">
              {Math.min(100, Math.round(scores.displayScore))}
              <span className="text-[14px] text-slate-400 font-normal"> / 100</span>
            </p>
          </div>
        </div>

        {/* ── Key metrics grid ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 grid grid-cols-3 gap-3 text-center">
          {([
            { label: 'Zones (X)', value: `${rawData.greenBusts ?? 0}/15`, color: 'text-emerald-400', sub: 'In-order activations' },
            { label: 'Breaks (Y)', value: String(rawData.redBusts ?? 0), color: 'text-red-400', sub: 'Out-of-order events' },
            { label: 'Overhead', value: `${overhead}/3`, color: 'text-[#00E5CC]', sub: 'Waves to zone 5' },
          ] as const).map(({ label, value, color, sub }) => (
            <div key={label} className="space-y-0.5">
              <p className={`text-[20px] font-bold ${color}`}>{value}</p>
              <p className="text-[10px] text-slate-500">{label}</p>
              <p className="text-[10px] text-slate-600">{sub}</p>
            </div>
          ))}
        </div>

        {/* ── Per-wave smoothness ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-3">
          <p className="text-[11px] font-semibold text-slate-400">Wave Smoothness</p>
          <div className="grid grid-cols-3 gap-3">
            {[0, 1, 2].map(i => (
              <div key={i} className="bg-black/30 rounded-xl p-3 text-center">
                <p className={`text-[20px] font-bold tabular-nums ${pctColor(byw[i] !== undefined ? byw[i] * 100 : 0)}`}>
                  {smWave(i)}
                </p>
                <p className="text-[10px] text-slate-500 mt-0.5">Wave {i + 1}</p>
                <p className="text-[10px] text-slate-600">flow evenness</p>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-500">
            <span className="text-white font-semibold">Avg Smoothness:</span>{' '}
            {avgSmPct}% &nbsp;|&nbsp;{' '}
            <span className="text-white font-semibold">Misses:</span>{' '}
            {rawData.misses ?? 0} zone(s)
          </p>
        </div>

        {/* ── Scoring pipeline ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Scoring Pipeline</p>
          <div className="space-y-1.5 text-[12px]">
            {([
              {
                label: 'Zone activations',
                value: `${rawData.greenBusts ?? 0}/15 → Green band: ${scores.xb}`,
                colour: 'text-emerald-400',
              },
              {
                label: 'Sequence breaks',
                value: `${rawData.redBusts ?? 0} → Red band: ${scores.yb}`,
                colour: 'text-red-400',
              },
              {
                label: 'Pre-conditioned (70/30)',
                value: `${scores.preCondPct.toFixed(1)}%`,
                colour: 'text-white',
              },
              {
                label: 'Age cohort',
                value: AGE_COHORTS[scores.cohort],
                colour: 'text-white',
              },
              {
                label: 'Age-norm factor',
                value: `× ${scores.factor}`,
                colour: 'text-[#00E5CC]',
              },
              {
                label: 'Conditioned',
                value: `${scores.conditionedPct.toFixed(1)}%${capped}`,
                colour: 'text-white',
              },
              {
                label: 'Display score',
                value: `${Math.round(scores.displayScore)} / 100`,
                colour: colorClass,
              },
              {
                label: 'Mobility Age',
                value: `${scores.musculage} yrs`,
                colour: colorClass,
              },
            ] as const).map(({ label, value, colour }) => (
              <div key={label} className="flex justify-between">
                <span className="text-slate-500">{label}</span>
                <span className={`font-medium ${colour}`}>{value}</span>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-600 pt-1">
            Sequence breaks are priced into the red band — not deducted twice (penal = 0).
          </p>
        </div>

        {/* ── Recommendation ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <div className={`text-[15px] font-bold`} style={{ color: colorHex }}>
            {recTitle(scores.displayScore)}
          </div>
          <p className="text-[13px] text-slate-300 leading-relaxed">
            {recText(scores.displayScore)}
          </p>
        </div>

        {/* ── Disclaimer ── */}
        <p className="text-[11px] text-slate-600 leading-relaxed">
          Meipayattu Body Wave is a wellness assessment, not a diagnostic tool. Mobility Age is a
          tracking metric, not a medical result. Move within a comfortable range; do not force the
          overhead reach or spinal motion. Skip if you have shoulder, neck, or back pain. Consult a
          physician before starting.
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
