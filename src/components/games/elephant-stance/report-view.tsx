'use client';

/**
 * ReportView — KS4 Elephant Stance.
 * Port of report.js: musculage hero, Gantt bar, pipeline detail,
 * fault breakdown, key metrics, recommendation.
 */

import React, { useMemo } from 'react';
import { RotateCcw } from 'lucide-react';
import { computeCDE, AGE_COHORTS } from '@/games/elephant-stance/scoring';
import type { RawGameData } from '@/games/elephant-stance/types';
import type { ReportViewProps } from '@/components/games/registry';

function ageDiffColor(ageDiff: number): string {
  if (ageDiff <= 0)  return 'text-emerald-400';
  if (ageDiff <= 8)  return 'text-[#00E5CC]';
  if (ageDiff <= 20) return 'text-yellow-400';
  return 'text-red-400';
}

function ageDiffHex(ageDiff: number): string {
  if (ageDiff <= 0)  return '#22C55E';
  if (ageDiff <= 8)  return '#00E5CC';
  if (ageDiff <= 20) return '#FFB547';
  return '#FF4D6A';
}

function interpretation(ageDiff: number): string {
  if (ageDiff < -5)  return 'Your compound mobility is tracking younger than your age — excellent squat depth and knee tracking!';
  if (ageDiff <= 8)  return 'Your mobility is right on track for your age. Keep up the hip and ankle flexibility work!';
  if (ageDiff <= 20) return 'Compound mobility is a little below average for your age. Hip flexor, ankle, and calf stretching can help.';
  return 'Deep squat mobility needs attention. Consider targeted hip, ankle, and knee mobility work with a physiotherapist.';
}

function recTitle(pct: number): string {
  if (pct >= 87.5) return 'Excellent';
  if (pct >= 75)   return 'Good';
  if (pct >= 50)   return 'Adequate';
  if (pct >= 25)   return 'Needs Work';
  return 'See Your Physio';
}

function recText(pct: number, results: RawGameData): string {
  const faultHint = (results.caveFaultL + results.caveFaultR) > 0
    ? ' Focus on hip external rotation to reduce knee cave-in.'
    : '';
  const heelHint = (results.heelFaultL + results.heelFaultR) > 0
    ? ' Ankle dorsiflexion stretches will help keep your heels down.'
    : '';
  if (pct >= 87.5) return 'Outstanding deep squat mobility! Knees tracked well over the feet with sustained hold depth. Maintain with regular hip-flexor and ankle stretching.' + faultHint + heelHint;
  if (pct >= 75)   return 'Good compound mobility. You reached reasonable depth with decent knee tracking. To go deeper, work on hip external rotation and calf flexibility.' + faultHint + heelHint;
  if (pct >= 50)   return 'Moderate squat depth. Daily hip flexor stretches, ankle circles, and progressive squat holds can noticeably improve your range.' + faultHint + heelHint;
  if (pct >= 25)   return 'Below-average squat mobility. Consistent mobility work on hips, ankles, and thoracic spine is recommended. Consider guidance from a physiotherapist.' + faultHint + heelHint;
  return 'Squat mobility is significantly limited. A clinical assessment of hip, knee, and ankle range is recommended before intensive training.';
}

export function ReportView({ rawData: rawDataRec, profile, onPlayAgain }: ReportViewProps) {
  const rawData = rawDataRec as unknown as RawGameData;

  const scores = useMemo(
    () => computeCDE(rawData.greenBusts ?? 0, rawData.redBusts ?? 0, profile.age, 0),
    [rawData.greenBusts, rawData.redBusts, profile.age],
  );

  const ageDiff   = scores.musculage - profile.age;
  const heroColor = ageDiffColor(ageDiff);
  const heroHex   = ageDiffHex(ageDiff);

  const minAge     = Math.floor(profile.age * 0.5);
  const maxAge     = Math.ceil(profile.age * 2.5);
  const range      = maxAge - minAge || 1;
  const userAgePos = ((profile.age - minAge) / range) * 100;
  const musAgePos  = ((Math.max(minAge, Math.min(maxAge, scores.musculage)) - minAge) / range) * 100;

  const holdSec = rawData.maxHoldMs > 0 ? (rawData.maxHoldMs / 1000).toFixed(1) : '0.0';
  const depthPct = rawData.depthAchieved > 0
    ? Math.round(Math.min(100, rawData.depthAchieved / 1.1 * 100)) + '%'
    : '—';

  const cappedNote = scores.conditionedPct > 100 ? ' (capped to 100 for display)' : '';

  return (
    <div className="min-h-full bg-[#0A0E17] text-slate-50 overflow-y-auto">
      <div className="max-w-[520px] mx-auto px-4 py-8 space-y-5">

        {/* ── Header ── */}
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-emerald-400 font-heading">
            Elephant Stance · KS4
          </p>
          <h1 className="text-[22px] font-bold font-heading mt-1">Your Results</h1>
          <p className="text-[12px] text-slate-400 mt-0.5">
            {new Date().toLocaleDateString()} · Age {profile.age} · {profile.gender}
          </p>
        </div>

        {/* ── Mobility Age hero ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-2xl p-5">
          <div className="flex items-center gap-4">
            <div className="flex-1 space-y-1">
              <p className="text-[10px] text-slate-400 uppercase tracking-widest font-heading">Mobility Age</p>
              <p className={`text-4xl font-black font-heading tabular-nums leading-none ${heroColor}`}>
                {scores.musculage}
              </p>
              <p className="text-[12px] text-slate-300 leading-snug">{interpretation(ageDiff)}</p>
            </div>
            <div className="text-right">
              <p className="text-[10px] text-slate-500 uppercase tracking-wider">Your age</p>
              <p className="text-2xl font-bold text-slate-300 tabular-nums">{profile.age}</p>
            </div>
          </div>

          {/* Gantt bar */}
          <div className="mt-4 relative h-6">
            {/* Zone bar */}
            <div className="absolute inset-0 rounded-md overflow-hidden flex">
              <div className="flex-1 bg-emerald-500/30" />
              <div className="flex-1 bg-teal-400/20" />
              <div className="flex-1 bg-yellow-400/20" />
              <div className="flex-1 bg-red-500/20" />
            </div>
            {/* Your age marker */}
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-white/60"
              style={{ left: `${userAgePos}%` }}
            />
            {/* Mobility age marker */}
            <div
              className="absolute top-0 bottom-0 w-1 rounded"
              style={{ left: `${musAgePos}%`, background: heroHex }}
            />
          </div>
          <div className="flex justify-between text-[9px] text-slate-500 mt-0.5">
            <span>{minAge}</span>
            <span>{Math.round(minAge + range * 0.5)}</span>
            <span>{maxAge}</span>
          </div>

          <div className="mt-3 pt-3 border-t border-white/10 flex items-center justify-between">
            <p className="text-[12px] text-slate-500">Display Score</p>
            <p className="text-[22px] font-bold tabular-nums">
              {Math.round(scores.displayScore)}
              <span className="text-[14px] text-slate-400 font-normal"> / 100</span>
            </p>
          </div>
        </div>

        {/* ── Key metrics ── */}
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: 'Green Busts', value: `${rawData.greenBusts ?? 0}/9`, color: 'text-emerald-400', sub: '3 balls × 3 cycles' },
            { label: 'Form Faults', value: String(rawData.redBusts ?? 0), color: 'text-red-400', sub: 'Cave, heel, lean' },
            { label: 'Mobility Age', value: `${scores.musculage}`, color: heroColor, sub: 'Lower = better' },
            { label: 'Best Hold', value: `${holdSec}s`, color: 'text-white', sub: 'Continuous depth hold' },
            { label: 'Peak Depth', value: depthPct, color: 'text-white', sub: '% of parallel squat' },
            { label: 'Active Time', value: `${Math.round(rawData.elapsed ?? 0)}s`, color: 'text-slate-300', sub: 'Total session time' },
          ].map(m => (
            <div key={m.label} className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-3 text-center">
              <p className={`text-[20px] font-bold tabular-nums ${m.color}`}>{m.value}</p>
              <p className="text-[10px] text-slate-500 mt-0.5">{m.label}</p>
              <p className="text-[10px] text-slate-600">{m.sub}</p>
            </div>
          ))}
        </div>

        {/* ── Fault breakdown ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Form Fault Breakdown</p>
          <div className="grid grid-cols-2 gap-2 text-[12px]">
            {[
              { label: 'Cave-in Left',    value: rawData.caveFaultL ?? 0 },
              { label: 'Cave-in Right',   value: rawData.caveFaultR ?? 0 },
              { label: 'Heel-rise Left',  value: rawData.heelFaultL ?? 0 },
              { label: 'Heel-rise Right', value: rawData.heelFaultR ?? 0 },
              { label: 'Lean collapse',   value: rawData.leanFaults  ?? 0 },
            ].map(f => (
              <div key={f.label} className="flex justify-between">
                <span className="text-slate-500">{f.label}</span>
                <span className={f.value > 0 ? 'text-red-400 font-medium' : 'text-slate-400'}>
                  ×{f.value}
                </span>
              </div>
            ))}
          </div>
          <p className="text-[10px] text-slate-600 pt-1">
            Faults priced into red band — not deducted twice from display score.
          </p>
        </div>

        {/* ── Scoring pipeline ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Scoring Pipeline</p>
          <div className="space-y-1.5 text-[12px]">
            {[
              { label: 'Green busts',                value: `${rawData.greenBusts ?? 0}/9 → Green band: ${scores.xb}`,    colour: 'text-emerald-400' },
              { label: 'Form faults',                value: `${rawData.redBusts ?? 0} → Red band: ${scores.yb}`,          colour: 'text-red-400' },
              { label: 'Pre-conditioned (70/30)',     value: `${scores.preCondPct.toFixed(1)}%`,                            colour: 'text-white' },
              { label: 'Age cohort',                 value: AGE_COHORTS[scores.cohort],                                    colour: 'text-white' },
              { label: 'Age-norm factor',            value: `× ${scores.factor}`,                                          colour: 'text-[#00E5CC]' },
              { label: `Conditioned${cappedNote}`,   value: `${scores.conditionedPct.toFixed(1)}%`,                        colour: 'text-white' },
              { label: 'Display score',              value: `${Math.round(scores.displayScore)}/100`,                      colour: 'text-white' },
              { label: 'Mobility Age',               value: `${scores.musculage} yrs`,                                    colour: heroColor },
            ].map(({ label, value, colour }) => (
              <div key={label} className="flex justify-between">
                <span className="text-slate-500">{label}</span>
                <span className={`font-medium ${colour}`}>{value}</span>
              </div>
            ))}
          </div>
        </div>

        {/* ── Recommendation ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <div className={`text-[15px] font-bold ${heroColor}`}>{recTitle(scores.displayScore)}</div>
          <p className="text-[13px] text-slate-300 leading-relaxed">
            {recText(scores.displayScore, rawData)}
          </p>
        </div>

        {/* ── Disclaimer ── */}
        <p className="text-[11px] text-slate-600 leading-relaxed">
          Elephant Stance is a <strong>wellness assessment</strong>, not a diagnostic tool.
          Mobility Age is a tracking metric, not a medical result. Skip if you have active knee,
          hip, or ankle pain. Warm up first. Consult a physician before starting.
        </p>

        {/* ── Play again ── */}
        <button type="button" onClick={onPlayAgain}
          className="w-full py-3.5 rounded-[10px] font-bold text-[15px] bg-accent-teal text-[#0A0E17] hover:bg-accent-teal-hover active:scale-[0.97] transition-all duration-200 flex items-center justify-center gap-2 shadow-[0_6px_24px_var(--color-accent-teal-glow)] mb-6">
          <RotateCcw size={18} />
          Try Again
        </button>

      </div>
    </div>
  );
}
