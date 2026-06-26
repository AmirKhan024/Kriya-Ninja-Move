'use client';

/**
 * ReportView — NN7 Chuvadukal Footwork.
 * Port of report.js: musculage hero, scoring pipeline, reflex readouts, recommendation.
 */

import React, { useMemo } from 'react';
import { RotateCcw } from 'lucide-react';
import { computeCDE, AGE_COHORTS } from '@/games/chuvadukal-footwork/scoring';
import type { RawGameData } from '@/games/chuvadukal-footwork/types';
import type { ReportViewProps } from '@/components/games/registry';

function heroColor(ageDiff: number): string {
  if (ageDiff <= 0)   return 'text-emerald-400';
  if (ageDiff <= 8)   return 'text-accent-teal';
  if (ageDiff <= 15)  return 'text-yellow-400';
  return 'text-red-400';
}

function heroHex(ageDiff: number): string {
  if (ageDiff <= 0)   return '#22C55E';
  if (ageDiff <= 8)   return '#00E5CC';
  if (ageDiff <= 15)  return '#FFB547';
  return '#FF4D6A';
}

function interpretation(ageDiff: number): string {
  if (ageDiff < -5)  return 'Your lower-limb reflex is tracking younger than your age — excellent foot reaction speed!';
  if (ageDiff <= 8)  return 'Your footwork reflex is right on track for your age. Keep up the agility and footwork drills!';
  if (ageDiff <= 15) return 'Foot reaction time is slightly below average. Targeted ladder drills, agility training, and reaction exercises can help.';
  return 'Lower-limb reflex needs attention. Consider balance and footwork training with a qualified instructor, or consult a physiotherapist.';
}

function recTitle(pct: number): string {
  if (pct >= 87.5) return 'Excellent';
  if (pct >= 75)   return 'Good';
  if (pct >= 50)   return 'Adequate';
  if (pct >= 25)   return 'Needs Work';
  return 'See Your Physio';
}

function recText(pct: number): string {
  if (pct >= 87.5) return 'Outstanding lower-limb reflex! You consistently stepped on targets under rising tempo with few errors. Maintain this with regular Chuvadukal footwork drills and agility training.';
  if (pct >= 75)   return 'Good foot reaction time. You performed well under the increasing tempo. To push further, add ladder drills, quick-step exercises, and tempo variations to your routine.';
  if (pct >= 50)   return 'Moderate footwork reflex. Consistent agility training — quick-step drills, rhythmic step patterns, and balance work — can noticeably improve your reaction time under pressure.';
  if (pct >= 25)   return 'Below-average lower-limb reaction speed detected. Focus on footwork fundamentals: simple step patterns, agility ladders, and slow-to-fast tempo progressions. Check with a physiotherapist if you experience balance issues.';
  return 'Lower-limb reflex is significantly below average. A clinical assessment of balance, proprioception, and lower-limb coordination is recommended before intensive reflex training.';
}

export function ReportView({ rawData: rawDataRec, profile, onPlayAgain }: ReportViewProps) {
  const rawData = rawDataRec as unknown as RawGameData;

  const scores = useMemo(
    () => computeCDE(rawData.greenBusts, rawData.redBusts, profile.age, 0),
    [rawData.greenBusts, rawData.redBusts, profile.age],
  );

  const ageDiff    = scores.musculage - profile.age;
  const hColor     = heroColor(ageDiff);
  const hHex       = heroHex(ageDiff);

  const rxDisplay    = rawData.avgReactionMs != null ? rawData.avgReactionMs + ' ms' : '—';
  const firstHalf    = rawData.hitsFirstHalf  ?? 0;
  const secondHalf   = rawData.hitsSecondHalf ?? 0;
  const leftFoot     = rawData.leftFootHits   ?? 0;
  const rightFoot    = rawData.rightFootHits  ?? 0;
  const missCount    = rawData.misses         ?? 0;
  const trapCount    = rawData.redBusts       ?? 0;

  const fatigue  = firstHalf > 0 && secondHalf < firstHalf * 0.7 ? ' (fatigue drop detected)' : '';
  const footBal  = leftFoot === 0 && rightFoot === 0 ? '—'
    : Math.abs(leftFoot - rightFoot) <= 2 ? 'Balanced'
    : leftFoot > rightFoot ? 'Left dominant' : 'Right dominant';

  const capped = scores.conditionedPct > 100 ? ' (capped to 100 for display)' : '';

  return (
    <div className="min-h-full bg-[#0A0E17] text-slate-50 overflow-y-auto">
      <div className="max-w-[520px] mx-auto px-4 py-8 space-y-5">

        {/* Header */}
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#00E5CC] font-heading">
            Chuvadukal Footwork · NN7
          </p>
          <h1 className="text-[22px] font-bold font-heading mt-1">Your Results</h1>
          <p className="text-[12px] text-slate-400 mt-0.5">
            {new Date().toLocaleDateString()} · {profile.gender}
            {rawData.elapsed ? ` · ${rawData.elapsed.toFixed(0)}s` : ''}
          </p>
        </div>

        {/* Reflex age hero */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-2xl p-5">
          <div className="flex items-center gap-4">
            <div className="flex-1 space-y-1">
              <p className="text-[10px] text-slate-400 uppercase tracking-widest font-heading">Reflex Age</p>
              <p className={`text-4xl font-black font-heading tabular-nums leading-none ${hColor}`}>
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
              {Math.round(scores.displayScore)}
              <span className="text-[14px] text-slate-400 font-normal"> / 100</span>
            </p>
          </div>
        </div>

        {/* Key metrics */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 grid grid-cols-3 gap-3 text-center">
          {([
            { label: 'Steps Hit', value: `${rawData.greenBusts}/24`, color: 'text-emerald-400' },
            { label: 'Trap Steps', value: String(trapCount), color: 'text-red-400' },
            { label: 'Misses', value: String(missCount), color: 'text-slate-400' },
            { label: 'Avg Reaction', value: rxDisplay, color: 'text-yellow-400' },
            { label: 'Left Foot', value: String(leftFoot), color: 'text-[#00E5CC]' },
            { label: 'Right Foot', value: String(rightFoot), color: 'text-[#00E5CC]' },
          ] as const).map(({ label, value, color }) => (
            <div key={label}>
              <p className={`text-[18px] font-bold ${color}`}>{value}</p>
              <p className="text-[10px] text-slate-500 mt-0.5">{label}</p>
            </div>
          ))}
        </div>

        {/* Reflex readouts */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Reflex Readouts</p>
          <div className="space-y-1 text-[12px] text-slate-300 leading-relaxed">
            <div><span className="text-slate-500">Avg reaction time: </span>{rxDisplay}</div>
            <div>
              <span className="text-slate-500">First-half hits (1–12): </span>{firstHalf}
              <span className="text-slate-600 mx-2">|</span>
              <span className="text-slate-500">Second-half hits (13–24): </span>{secondHalf}{fatigue}
            </div>
            <div>
              <span className="text-slate-500">Left-foot hits: </span>{leftFoot}
              <span className="text-slate-600 mx-2">|</span>
              <span className="text-slate-500">Right-foot hits: </span>{rightFoot}
              <span className="text-slate-600 mx-2">|</span>
              <span className="text-slate-500">Foot balance: </span>{footBal}
            </div>
            <div>
              <span className="text-slate-500">Misses: </span>{missCount}
              <span className="text-slate-600 mx-2">|</span>
              <span className="text-slate-500">Traps stepped: </span>{trapCount}
              <span className="text-[11px] text-slate-600"> (priced into red band — not deducted twice)</span>
            </div>
          </div>
        </div>

        {/* Scoring pipeline */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Scoring Pipeline</p>
          <div className="space-y-1.5 text-[12px]">
            {([
              { label: 'Steps hit (X)',                    value: `${rawData.greenBusts}/24 → Green band: ${scores.xb}`,   colour: 'text-emerald-400' },
              { label: 'Trap steps (Y)',                   value: `${rawData.redBusts} → Red band: ${scores.yb}`,          colour: 'text-red-400' },
              { label: 'Pre-conditioned (70% green / 30% red)', value: `${scores.preCondPct.toFixed(1)}%`,                 colour: 'text-white' },
              { label: 'Age cohort',                       value: AGE_COHORTS[scores.cohort],                              colour: 'text-white' },
              { label: 'Age-norm factor',                  value: `× ${scores.factor}`,                                    colour: 'text-[#00E5CC]' },
              { label: 'Conditioned',                      value: `${scores.conditionedPct.toFixed(1)}%${capped}`,         colour: 'text-white' },
              { label: 'Display score',                    value: `${Math.round(scores.displayScore)}/100`,                colour: 'text-white' },
              { label: 'Reflex Age',                       value: `${scores.musculage} yrs`,                               colour: hColor },
            ] as const).map(({ label, value, colour }) => (
              <div key={label} className="flex justify-between">
                <span className="text-slate-500">{label}</span>
                <span className={`font-medium ${colour}`}>{value}</span>
              </div>
            ))}
            <div className="text-[11px] text-slate-600 pt-1">
              Trap steps are priced into the red band — not deducted twice (penal = 0)
            </div>
          </div>
        </div>

        {/* Recommendation */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <div className={`text-[15px] font-bold`} style={{ color: hHex }}>{recTitle(scores.displayScore)}</div>
          <p className="text-[13px] text-slate-300 leading-relaxed">{recText(scores.displayScore)}</p>
        </div>

        {/* Safety disclaimer */}
        <p className="text-[11px] text-slate-600 leading-relaxed">
          Chuvadukal Footwork is a wellness assessment, not a diagnostic tool. Reflex Age is a tracking metric,
          not a medical result. Ensure a clear, non-slip floor with space to step in all directions.
          Skip if you have balance impairment, dizziness, or lower-limb injury. Consult a physician before starting.
        </p>

        {/* Play again */}
        <button type="button" onClick={onPlayAgain}
          className="w-full py-3.5 rounded-[10px] font-bold text-[15px] bg-accent-teal text-[#0A0E17] hover:bg-accent-teal-hover active:scale-[0.97] transition-all duration-200 flex items-center justify-center gap-2 shadow-[0_6px_24px_var(--color-accent-teal-glow)] mb-6">
          <RotateCcw size={18} />
          Play Again
        </button>

      </div>
    </div>
  );
}
