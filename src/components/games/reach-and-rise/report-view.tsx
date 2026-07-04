'use client';

/**
 * ReportView — KS9 Reach & Rise.
 * Mobility-age hero, granular reason list, flexion/extension balance, scoring pipeline.
 */

import React, { useMemo } from 'react';
import { RotateCcw } from 'lucide-react';
import { computeCDE, AGE_COHORTS } from '@/games/reach-and-rise/scoring';
import type { RawGameData } from '@/games/reach-and-rise/types';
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
  if (ageDiff < -5)  return 'Your spinal reach is tracking younger than your age — excellent flexion and extension control!';
  if (ageDiff <= 5)  return 'Your sagittal spinal reach is right on track for your age. Keep up the mobility work!';
  if (ageDiff <= 15) return 'Spinal reach is a little below average. Daily forward folds and gentle overhead reaches can help build capacity.';
  return 'Spinal mobility needs attention. Consider working with a physiotherapist on flexion and extension range.';
}

function recTitle(pct: number): string {
  if (pct >= 87.5) return 'Excellent';
  if (pct >= 75)   return 'Good';
  if (pct >= 50)   return 'Adequate';
  if (pct >= 25)   return 'Needs Work';
  return 'See Your Physio';
}

function recText(pct: number): string {
  if (pct >= 87.5) return 'Outstanding sagittal spinal reach! Clean forward folds and tall overhead reaches with no compensation. Maintain this with regular mobility work.';
  if (pct >= 75)   return 'Good spinal range of motion. To go deeper, add slow controlled forward folds and gentle overhead extension holds to your routine.';
  if (pct >= 50)   return 'Moderate spinal mobility. Daily forward reaches and gentle overhead extensions can noticeably improve your range and control over a few weeks.';
  if (pct >= 25)   return 'Below-average sagittal ROM detected. Add gentle spinal mobility drills to your routine. If you have back stiffness or pain, discuss with your physiotherapist first.';
  return 'Spinal flexion and extension range are significantly below average. A clinical assessment is recommended before intensive training.';
}

function balanceText(forward: number, extension: number): { text: string; balanced: boolean } {
  const maxV = Math.max(forward, extension);
  if (maxV <= 0) return { text: 'Balance: even', balanced: true };
  const diff = Math.abs(forward - extension) / maxV;
  if (diff < 0.20) return { text: 'Balance: even', balanced: true };
  if (extension < forward) return { text: 'Extension is your stiffer direction', balanced: false };
  return { text: 'Flexion is your stiffer direction', balanced: false };
}

export function ReportView({ rawData: rawDataRec, profile, onPlayAgain }: ReportViewProps) {
  const rawData = rawDataRec as unknown as RawGameData;

  const penalPoints = useMemo(
    () => (rawData.penalViolations ?? []).reduce((s, v) => s + ({ 1: 5, 2: 10, 3: 15 }[v.level] ?? 0), 0),
    [rawData.penalViolations],
  );

  const scores = useMemo(
    () => computeCDE(rawData.forwardReachCount ?? 0, 10 - (rawData.extensionReachCount ?? 0), profile.age, penalPoints),
    [rawData.forwardReachCount, rawData.extensionReachCount, profile.age, penalPoints],
  );

  const ageDiff  = scores.musculage - profile.age;
  const hColor   = heroColor(ageDiff);
  const hHex     = heroHex(ageDiff);
  const interp   = interpretation(ageDiff);
  const recT     = recTitle(scores.displayScore);
  const recBody  = recText(scores.displayScore);
  const capped   = scores.conditionedPct > 100 ? ' (capped to 100 for display)' : '';

  const balance = balanceText(rawData.forwardReachCount ?? 0, rawData.extensionReachCount ?? 0);

  const penalties = rawData.penalViolations ?? [];
  const penalLabel = (level: number): string => ({ 1: '−5', 2: '−10', 3: '−15' }[level] ?? '');

  return (
    <div className="min-h-full bg-[#0A0E17] text-slate-50 overflow-y-auto">
      <div className="max-w-[520px] mx-auto px-4 py-8 space-y-5">

        {/* ── Header ── */}
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#00E5CC] font-heading">
            Reach & Rise · KS9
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
              {rawData.forwardReachCount ?? 0}
              <span className="text-[12px] text-slate-500 font-normal">/10</span>
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5">Forward reaches</p>
          </div>
          <div>
            <p className="text-[20px] font-bold text-[#00E5CC]">
              {rawData.extensionReachCount ?? 0}
              <span className="text-[12px] text-slate-500 font-normal">/10</span>
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5">Extension reaches</p>
          </div>
          <div>
            <p className="text-[20px] font-bold text-red-400">{penalties.length}</p>
            <p className="text-[10px] text-slate-500 mt-0.5">Penalties</p>
          </div>
        </div>

        {/* ── Granular reason line ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Breakdown</p>
          <p className="text-[13px] text-slate-200 leading-relaxed">
            Forward reaches: {rawData.forwardReachCount ?? 0}/10 · Extension reaches: {rawData.extensionReachCount ?? 0}/10 · {balance.text}
            {penalties.length > 0
              ? penalties.map((v) => ` · ${penalLabel(v.level)} penalty: ${v.reason}`).join('')
              : ' · No penalties'}
          </p>
        </div>

        {/* ── Penalty breakdown ── */}
        {penalties.length > 0 && (
          <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
            <p className="text-[11px] font-semibold text-slate-400">Penalty Breakdown</p>
            <div className="space-y-1.5 text-[12px]">
              {penalties.map((v, i) => (
                <div key={i} className="flex justify-between">
                  <span className="text-slate-500">{v.reason}</span>
                  <span className="font-medium text-red-400">{penalLabel(v.level)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── Scoring pipeline ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Scoring Pipeline</p>
          <div className="space-y-1.5 text-[12px]">
            {([
              { label: 'Forward reaches (green, X-axis)',    value: `${rawData.forwardReachCount ?? 0}/10 → Band ${scores.xb}`,              colour: 'text-emerald-400' },
              { label: 'Extension missed (red, Y-axis)',     value: `${10 - (rawData.extensionReachCount ?? 0)} → Band ${scores.yb}`,         colour: 'text-red-400'     },
              { label: 'Pre-conditioned (70/30)',            value: `${scores.preCondPct.toFixed(1)}%`,                                  colour: 'text-white'       },
              { label: 'Age cohort',                         value: AGE_COHORTS[scores.cohort],                                          colour: 'text-white'       },
              { label: 'Age-norm factor',                    value: `× ${scores.factor}`,                                              colour: 'text-[#00E5CC]'  },
              { label: `Conditioned${capped}`,                value: `${scores.conditionedPct.toFixed(1)}%`,                              colour: 'text-white'       },
              { label: 'Penalty deduction',                  value: `−${scores.penalPoints}`,                                          colour: 'text-red-400'     },
              { label: 'Display score',                      value: `${Math.round(scores.displayScore)}/100`,                          colour: 'text-white'       },
              { label: 'Mobility Age',                       value: `${scores.musculage} yrs`,                                         colour: hColor              },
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

        {/* ── Next steps ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4">
          <p className="text-[11px] font-semibold text-slate-400 mb-1">Next Steps</p>
          <p className="text-[13px] text-slate-300 leading-relaxed">
            Practise gentle overhead reaches and controlled forward folds daily, focusing on your stiffer direction; retest in 2 weeks.
          </p>
        </div>

        {/* ── Disclaimer ── */}
        <p className="text-[11px] text-slate-600 leading-relaxed">
          Reach & Rise is a wellness assessment, not a medical diagnosis.
          Mobility Age is a tracking metric, not a clinical result.
          Move within a comfortable range and never force the backward reach.
          Stop if you feel back pain or dizziness. Consult a physician before starting if you have back or balance conditions.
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
