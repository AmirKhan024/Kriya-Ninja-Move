'use client';

/**
 * ReportView — FA8 Horse Stance Side Bend.
 * Port of report.js: musculage hero, pipeline detail, key metrics,
 * L/R breakdown, compensation breakdown, recommendation.
 */

import React, { useMemo } from 'react';
import { RotateCcw } from 'lucide-react';
import { computeCDE, AGE_COHORTS } from '@/games/horse-stance-sidebend/scoring';
import type { RawGameData } from '@/games/horse-stance-sidebend/types';
import type { ReportViewProps } from '@/components/games/registry';

function heroColor(ageDiff: number): string {
  if (ageDiff <= 0)  return 'text-emerald-400';
  if (ageDiff <= 5)  return 'text-accent-teal';
  if (ageDiff <= 15) return 'text-yellow-400';
  return 'text-red-400';
}

function heroHex(ageDiff: number): string {
  if (ageDiff <= 0)  return '#22C55E';
  if (ageDiff <= 5)  return '#00E5CC';
  if (ageDiff <= 15) return '#FFB547';
  return '#FF4D6A';
}

function interpretation(ageDiff: number): string {
  if (ageDiff < -5)  return 'Your lateral spinal flexion is tracking younger than your age — excellent trunk mobility!';
  if (ageDiff <= 5)  return 'Your side-bend range is right on track for your age. Keep up the lateral mobility work!';
  if (ageDiff <= 15) return 'Lateral flexion ROM is a little below average. Targeted side-stretches and lateral hip-opener work can help.';
  return 'Side-bend ROM needs attention. Consider working with a physiotherapist on lateral spinal mobility.';
}

function recTitle(pct: number): string {
  if (pct >= 87.5) return 'Excellent';
  if (pct >= 75)   return 'Good';
  if (pct >= 50)   return 'Adequate';
  if (pct >= 25)   return 'Needs Work';
  return 'See Your Physio';
}

function recText(pct: number): string {
  if (pct >= 87.5) return 'Outstanding lateral spinal flexibility! Both sides show deep, clean side-bends with minimal compensation. Maintain this with regular quadratus-lumborum and lateral hip-flexor stretching.';
  if (pct >= 75)   return 'Good lateral trunk mobility. To go deeper, focus on side-stretch exercises — standing lateral lunges, triangle pose, and seated side-bends with a resistance band.';
  if (pct >= 50)   return 'Moderate side-bend depth. Daily lateral stretching (doorframe side-stretches, standing lateral lunges, yoga triangle pose) can noticeably improve your ROM over weeks.';
  if (pct >= 25)   return 'Below-average lateral flexion detected. Add spinal mobility and quadratus-lumborum stretches to your routine. If you have back or hip tightness, discuss with your physiotherapist first.';
  return 'Lateral spinal ROM is significantly below average. A clinical assessment of spinal mobility and paraspinal muscle flexibility is recommended before intensive training.';
}

function asymmetryText(asym: number, peakLeanL: number, peakLeanR: number): { label: string; detail: string; positive: boolean } {
  const asymPct = (asym * 100).toFixed(0) + '%';
  if (asym < 0.10) {
    return {
      label: 'Symmetric lateral flexion',
      detail: 'Both sides show similar lean depth — excellent bilateral balance for spinal mobility.',
      positive: true,
    };
  }
  const dominant = peakLeanL >= peakLeanR ? 'left' : 'right';
  const asymSym  = asym < 0.25 ? 'Mild asymmetry' : 'Significant asymmetry';
  const tip      = asym >= 0.25
    ? ' Consider targeted quadratus-lumborum stretching on the restricted side.'
    : ' Mild asymmetry is common; monitor over time.';
  return {
    label: `Lean asymmetry: ${asymSym} (${asymPct})`,
    detail: `Your ${dominant} side shows greater lateral flexion. Asymmetry may reflect unilateral spinal tightness, quadratus-lumborum restriction, or scoliotic posture.${tip}`,
    positive: false,
  };
}

export function ReportView({ rawData: rawDataRec, profile, onPlayAgain }: ReportViewProps) {
  const rawData = rawDataRec as unknown as RawGameData;

  const scores = useMemo(
    () => computeCDE(rawData.greenBusts ?? 0, rawData.redBusts ?? 0, profile.age, 0),
    [rawData.greenBusts, rawData.redBusts, profile.age],
  );

  const ageDiff  = scores.musculage - profile.age;
  const hColor   = heroColor(ageDiff);
  const hHex     = heroHex(ageDiff);
  const interp   = interpretation(ageDiff);
  const recT     = recTitle(scores.displayScore);
  const recBody  = recText(scores.displayScore);
  const asym     = rawData.leanAsymmetry ?? 0;
  const asymInfo = asymmetryText(asym, rawData.peakLeanL ?? 0, rawData.peakLeanR ?? 0);
  const capped   = scores.conditionedPct > 100 ? ' (capped to 100 for display)' : '';

  return (
    <div className="min-h-full bg-[#0A0E17] text-slate-50 overflow-y-auto">
      <div className="max-w-[520px] mx-auto px-4 py-8 space-y-5">

        {/* ── Header ── */}
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#00E5CC] font-heading">
            Horse Stance Side Bend · FA8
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
              <p className="text-[10px] text-slate-400 uppercase tracking-widest font-heading">Mobility Age</p>
              <p className={`text-4xl font-black font-heading tabular-nums leading-none ${hColor}`}>
                {scores.musculage}
              </p>
              <p className="text-[12px] text-slate-300">{interp}</p>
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

        {/* ── Key numbers ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 grid grid-cols-3 gap-3 text-center">
          <div>
            <p className="text-[20px] font-bold text-emerald-400">
              {rawData.greenBusts ?? 0}
              <span className="text-[12px] text-slate-500 font-normal">/12</span>
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5">Bend Tiers</p>
          </div>
          <div>
            <p className="text-[20px] font-bold text-red-400">{rawData.redBusts ?? 0}</p>
            <p className="text-[10px] text-slate-500 mt-0.5">Compensations</p>
          </div>
          <div>
            <p className="text-[20px] font-bold text-slate-300">{rawData.misses ?? 0}</p>
            <p className="text-[10px] text-slate-500 mt-0.5">Misses</p>
          </div>
        </div>

        {/* ── Left vs Right breakdown ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-3">
          <p className="text-[11px] font-semibold text-slate-400">Left vs Right</p>
          <div className="grid grid-cols-2 gap-3">
            {[
              { label: 'Right',  bends: rawData.rightBends ?? 0, peak: rawData.peakLeanR ?? 0, color: '#00E5CC' },
              { label: 'Left',   bends: rawData.leftBends  ?? 0, peak: rawData.peakLeanL ?? 0, color: '#F472B6' },
            ].map(s => (
              <div key={s.label} className="bg-black/30 rounded-xl p-3 text-center">
                <p className="text-[10px] text-slate-500 uppercase tracking-wider">{s.label}</p>
                <p className="text-[24px] font-bold mt-1" style={{ color: s.color }}>
                  {s.bends}
                  <span className="text-[12px] text-slate-500 font-normal">/6</span>
                </p>
                <p className="text-[12px] text-slate-400">tiers</p>
                <p className="text-[11px] mt-1" style={{ color: s.color }}>{s.peak.toFixed(1)}° peak</p>
              </div>
            ))}
          </div>
          <div className={`rounded-xl p-3 text-[12px] leading-relaxed ${asymInfo.positive ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-300' : 'bg-amber-500/10 border border-amber-500/20 text-amber-200'}`}>
            <span className="font-semibold">{asymInfo.label}.</span> {asymInfo.detail}
          </div>
        </div>

        {/* ── Peak lean angles ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Peak Lean Angles</p>
          <div className="grid grid-cols-2 gap-3 text-center">
            <div>
              <p className="text-[20px] font-bold" style={{ color: '#F472B6' }}>{(rawData.peakLeanL ?? 0).toFixed(1)}°</p>
              <p className="text-[10px] text-slate-500 mt-0.5">Peak Lean Left</p>
            </div>
            <div>
              <p className="text-[20px] font-bold" style={{ color: '#00E5CC' }}>{(rawData.peakLeanR ?? 0).toFixed(1)}°</p>
              <p className="text-[10px] text-slate-500 mt-0.5">Peak Lean Right</p>
            </div>
          </div>
        </div>

        {/* ── Compensation breakdown ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Compensation Breakdown</p>
          <div className="space-y-1.5 text-[12px]">
            {([
              { label: 'Forward-fold faults',   value: `${rawData.foldFaults ?? 0}`,        note: 'bending toward camera' },
              { label: 'Stance-rise faults',    value: `${rawData.stanceRiseFaults ?? 0}`,  note: 'rising out of horse stance' },
              { label: 'Total compensations',   value: `${rawData.redBusts ?? 0}`,           note: 'priced into red band' },
              { label: 'Misses',                value: `${rawData.misses ?? 0}`,             note: 'targets not reached within window' },
            ] as const).map(({ label, value, note }) => (
              <div key={label} className="flex justify-between">
                <span className="text-slate-500">{label} <span className="text-slate-600 text-[10px]">({note})</span></span>
                <span className="font-medium text-white">{value}</span>
              </div>
            ))}
          </div>
        </div>

        {/* ── Scoring pipeline ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Scoring Pipeline</p>
          <div className="space-y-1.5 text-[12px]">
            {([
              { label: 'Bend tiers (X-axis)',        value: `${rawData.greenBusts ?? 0}/12 → Band ${scores.xb}`,  colour: 'text-emerald-400' },
              { label: 'Compensations (Y-axis)',      value: `${rawData.redBusts ?? 0} → Band ${scores.yb}`,      colour: 'text-red-400'     },
              { label: 'Pre-conditioned (70/30)',     value: `${scores.preCondPct.toFixed(1)}%`,                  colour: 'text-white'       },
              { label: 'Age cohort',                  value: AGE_COHORTS[scores.cohort],                          colour: 'text-white'       },
              { label: 'Age-norm factor',             value: `× ${scores.factor}`,                               colour: 'text-[#00E5CC]'  },
              { label: `Conditioned${capped}`,        value: `${scores.conditionedPct.toFixed(1)}%`,             colour: 'text-white'       },
              { label: 'Display score',               value: `${Math.round(scores.displayScore)}/100`,           colour: 'text-white'       },
              { label: 'Mobility Age',                value: `${scores.musculage} yrs`,                          colour: hColor             },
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
          <div className={`text-[15px] font-bold ${hColor}`} style={{ color: hHex }}>{recT}</div>
          <p className="text-[13px] text-slate-300 leading-relaxed">{recBody}</p>
        </div>

        {/* ── Disclaimer ── */}
        <p className="text-[11px] text-slate-600 leading-relaxed">
          Horse Stance Side Bend is a wellness assessment, not a medical diagnosis.
          Mobility Age is a tracking metric, not a clinical result.
          Bend only within a comfortable range; never force the lean.
          Skip if you have back, hip, or knee pain. Consult a physician before starting.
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
