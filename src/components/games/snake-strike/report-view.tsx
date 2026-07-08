'use client';

/**
 * ReportView — NN8 Snake Strike.
 * Port of report.js: musculage/reflex-age hero, pipeline detail, reflex readouts, recommendation.
 */

import React, { useMemo } from 'react';
import { RotateCcw } from 'lucide-react';
import { computeCDE, AGE_COHORTS } from '@/games/snake-strike/scoring';
import type { RawGameData } from '@/games/snake-strike/types';
import type { ReportViewProps } from '@/components/games/registry';

function pctColor(pct: number): string {
  if (pct >= 76) return 'text-emerald-400';
  if (pct >= 51) return 'text-blue-400';
  if (pct >= 26) return 'text-yellow-400';
  return 'text-red-400';
}

function _interpretation(ageDiff: number): string {
  if (ageDiff < -5)  return 'Exceptional strike reflex — your reaction speed and accuracy are tracking younger than your age!';
  if (ageDiff <= 5)  return 'Your strike reflex is right on track for your age. Keep training the coil-and-strike pattern!';
  if (ageDiff <= 15) return 'Strike reaction is a little below average for your age. Focus on quick extension drills and low-stance conditioning.';
  return 'Strike reflex needs attention. Low-stance speed drills and reaction training can help. Consider working with a trainer.';
}

function _recTitle(pct: number): string {
  if (pct >= 87.5) return 'Excellent';
  if (pct >= 75)   return 'Good';
  if (pct >= 50)   return 'Adequate';
  if (pct >= 25)   return 'Needs Work';
  return 'See Your Trainer';
}

function _recText(pct: number): string {
  if (pct >= 87.5) return 'Outstanding strike reflex from the low coil base! You hit most targets cleanly, stayed low, and recoiled well between strikes. Maintain with sprint-reaction and Sarpa Vadivu drills.';
  if (pct >= 75)   return 'Good reaction performance. You hit the majority of targets cleanly from the coiled stance. To improve further, practise snap-extension and retraction drills from a low base.';
  if (pct >= 50)   return 'Moderate strike reflex. Increasing the speed and range of upper-limb extensions from a low squat position — like partner pad work or resistance band drills — will improve your hit rate.';
  if (pct >= 25)   return 'Below-average strike reflex from the coil base. Work on maintaining a deep coil stance while training rapid arm extension. Start slowly and build up with progressive tempo drills.';
  return 'Strike reaction from the low base requires focused training. Consider working with a practitioner on Sarpa Vadivu stance drills and graded reaction exercises before retaking this assessment.';
}

export function ReportView({ rawData: rawDataRec, profile, onPlayAgain }: ReportViewProps) {
  const rawData = rawDataRec as unknown as RawGameData;

  const scores = useMemo(
    () => computeCDE(rawData.greenBusts ?? 0, rawData.redBusts ?? 0, profile.age, 0),
    [rawData.greenBusts, rawData.redBusts, profile.age],
  );

  const ageDiff   = scores.musculage - profile.age;
  const heroColor =
    ageDiff <= 0   ? 'text-emerald-400' :
    ageDiff <= 8   ? 'text-accent-teal' :
    ageDiff <= 20  ? 'text-yellow-400'  :
                     'text-red-400';

  const heroHex =
    ageDiff <= 0   ? '#22C55E' :
    ageDiff <= 8   ? '#00E5CC' :
    ageDiff <= 20  ? '#FFB547' :
                     '#FF4D6A';

  const capped = scores.conditionedPct > 100 ? ' (capped to 100 for display)' : '';

  const avgRt = rawData.avgReactionMs !== null ? rawData.avgReactionMs + ' ms' : '—';
  const lh    = rawData.leftHandHits  ?? 0;
  const rh    = rawData.rightHandHits ?? 0;
  const h1    = rawData.hitsFirstHalf  ?? 0;
  const h2    = rawData.hitsSecondHalf ?? 0;

  const interpretation = _interpretation(ageDiff);
  const recTitle       = _recTitle(scores.displayScore);
  const recText        = _recText(scores.displayScore);

  return (
    <div className="min-h-full bg-[#0A0E17] text-slate-50 overflow-y-auto">
      <div className="max-w-[520px] mx-auto px-4 py-8 space-y-5">

        {/* ── Header ── */}
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#00E5CC] font-heading">
            Snake Strike · NN8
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
              <p className="text-[10px] text-slate-400 uppercase tracking-widest font-heading">Reflex / Strike Age</p>
              <p className={`text-4xl font-black font-heading tabular-nums leading-none ${heroColor}`}>
                {scores.musculage}
              </p>
              <p className="text-[12px] text-slate-300">{interpretation}</p>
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

        {/* ── Key metrics ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 grid grid-cols-3 gap-3 text-center">
          {([
            { label: 'Clean Strikes', value: `${rawData.greenBusts ?? 0}/18`, color: 'text-emerald-400' },
            { label: 'Red Events',    value: rawData.redBusts ?? 0,           color: 'text-red-400' },
            { label: 'Misses',        value: rawData.misses ?? 0,             color: 'text-slate-400' },
          ] as const).map(({ label, value, color }) => (
            <div key={label}>
              <p className={`text-[20px] font-bold ${color}`}>{value}</p>
              <p className="text-[10px] text-slate-500 mt-0.5">{label}</p>
            </div>
          ))}
        </div>

        {/* ── Reflex readouts ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-3">
          <p className="text-[11px] font-semibold text-slate-400">Reflex Readouts</p>
          <div className="grid grid-cols-2 gap-3">
            {/* First / Second half */}
            <div className="bg-black/30 rounded-xl p-3">
              <p className="text-[10px] text-slate-500 uppercase tracking-wider mb-2">Endurance</p>
              <div className="flex justify-around">
                <div className="text-center">
                  <p className={`text-[18px] font-bold tabular-nums ${pctColor(h1 / 9 * 100)}`}>{h1}</p>
                  <p className="text-[10px] text-slate-500">Hits 1–9</p>
                </div>
                <div className="text-center">
                  <p className={`text-[18px] font-bold tabular-nums ${pctColor(h2 / 9 * 100)}`}>{h2}</p>
                  <p className="text-[10px] text-slate-500">Hits 10–18</p>
                </div>
              </div>
            </div>

            {/* Hand balance */}
            <div className="bg-black/30 rounded-xl p-3">
              <p className="text-[10px] text-slate-500 uppercase tracking-wider mb-2">Laterality</p>
              <div className="flex justify-around">
                <div className="text-center">
                  <p className="text-[18px] font-bold tabular-nums text-[#00E5CC]">{lh}</p>
                  <p className="text-[10px] text-slate-500">Left hand</p>
                </div>
                <div className="text-center">
                  <p className="text-[18px] font-bold tabular-nums text-[#00E5CC]">{rh}</p>
                  <p className="text-[10px] text-slate-500">Right hand</p>
                </div>
              </div>
            </div>
          </div>

          {/* Avg reaction time */}
          <div className="flex items-center justify-between bg-black/20 rounded-lg px-3 py-2">
            <span className="text-[12px] text-slate-400">Avg Reaction Time</span>
            <span className="text-[14px] font-bold text-[#00E5CC]">{avgRt}</span>
          </div>

          {/* Red breakdown */}
          <div className="bg-red-900/20 border border-red-800/30 rounded-lg px-3 py-2 text-[12px] text-slate-400 leading-relaxed">
            <span className="text-red-400 font-semibold">Red events: </span>
            {rawData.trapStrikes ?? 0} trap strike{(rawData.trapStrikes ?? 0) !== 1 ? 's' : ''}
            {' + '}
            {rawData.stanceRiseFaults ?? 0} stance-rise fault{(rawData.stanceRiseFaults ?? 0) !== 1 ? 's' : ''}.
            {' '}Red events are priced into the red band — not deducted twice from display score.
          </div>
        </div>

        {/* ── Scoring pipeline ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Scoring Pipeline</p>
          <div className="space-y-1.5 text-[12px]">
            {([
              { label: 'Clean strikes',               value: `${rawData.greenBusts ?? 0}/18 → Green band ${scores.xb}`, colour: 'text-emerald-400' },
              { label: 'Red events',                  value: `${rawData.redBusts ?? 0} → Red band ${scores.yb}`,        colour: 'text-red-400' },
              { label: 'Pre-conditioned (70/30)',      value: `${scores.preCondPct.toFixed(1)}%`,                        colour: 'text-white' },
              { label: 'Age cohort',                  value: AGE_COHORTS[scores.cohort],                                 colour: 'text-white' },
              { label: 'Age-norm factor',              value: `× ${scores.factor}`,                                      colour: 'text-[#00E5CC]' },
              { label: `Conditioned${capped}`,         value: `${scores.conditionedPct.toFixed(1)}%`,                   colour: 'text-white' },
              { label: 'Display score',               value: `${Math.round(scores.displayScore)} / 100`,                 colour: 'text-white' },
              { label: 'Reflex / Strike Age',         value: `${scores.musculage} yrs`,                                  colour: heroColor },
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
          <div className={`text-[15px] font-bold`} style={{ color: heroHex }}>{recTitle}</div>
          <p className="text-[13px] text-slate-300 leading-relaxed">{recText}</p>
        </div>

        {/* ── Disclaimer ── */}
        <p className="text-[11px] text-slate-600 leading-relaxed">
          Snake Strike is a wellness assessment, not a diagnostic tool. Reflex Age is a tracking metric,
          not a medical result. Clear the space around you before striking. Move within a comfortable range;
          do not over-extend. Skip if you have shoulder, back, hip, or knee pain. Consult a physician before starting.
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
