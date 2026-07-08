'use client';

/**
 * ReportView — FA7 High Front Kick.
 * Port of report.js: musculage/mobility-age hero, per-leg breakdown, pipeline, recommendation.
 */

import React, { useMemo } from 'react';
import { RotateCcw } from 'lucide-react';
import { computeCDE, AGE_COHORTS } from '@/games/high-kick/scoring';
import type { RawGameData } from '@/games/high-kick/types';
import type { ReportViewProps } from '@/components/games/registry';

const TIER_LABELS = ['Waist', 'Chest', 'Shoulder', 'Head'];

function interpretation(ageDiff: number): string {
  if (ageDiff < -5)  return 'Your hip flexion range is tracking younger than your age — excellent functional kick height!';
  if (ageDiff <= 5)  return 'Your kick range is right on track for your age. Keep up the hip flexibility work!';
  if (ageDiff <= 15) return 'Hip flexion ROM is a little below average for your age. Targeted hip flexor and hamstring stretches can help.';
  return 'Hip kick height needs attention. Consider working with a physiotherapist on hip flexion range and mobility.';
}

function recTitle(pct: number): string {
  if (pct >= 87.5) return 'Excellent';
  if (pct >= 75)   return 'Good';
  if (pct >= 50)   return 'Adequate';
  if (pct >= 25)   return 'Needs Work';
  return 'See Your Physio';
}

function recText(pct: number): string {
  if (pct >= 87.5) return 'Outstanding hip flexion ROM! Both legs showed high kick consistency with minimal trunk compensation. Maintain this with regular hip flexor stretching and dynamic kick drills.';
  if (pct >= 75)   return 'Good hip kick height. You performed well on both legs. To push higher, focus on hip flexor lengthening and hamstring flexibility through full range of motion.';
  if (pct >= 50)   return 'Moderate kick height. Daily hip flexor stretches (lunges, leg swings, yoga hip openers) and progressive kick training can noticeably improve your ROM and reduce compensation lean.';
  if (pct >= 25)   return 'Below-average hip kick height detected. Add hip mobility and flexibility exercises to your routine. If you have hip or lower-back tightness, discuss it with your physiotherapist first.';
  return 'Hip flexion ROM is significantly below average. A clinical assessment of hip mobility and flexor strength is recommended before intensive training.';
}

export function ReportView({ rawData: rawDataRec, profile, onPlayAgain }: ReportViewProps) {
  const rawData = rawDataRec as unknown as RawGameData;

  const scores = useMemo(
    () => computeCDE(rawData.greenBusts ?? 0, rawData.redBusts ?? 0, profile.age, 0),
    [rawData, profile.age],
  );

  const ageDiff   = scores.musculage - profile.age;
  const heroColor =
    ageDiff <= 0   ? 'text-emerald-400' :
    ageDiff <= 5   ? 'text-accent-teal' :
    ageDiff <= 15  ? 'text-yellow-400'  :
                     'text-red-400';

  const heroHex =
    ageDiff <= 0   ? '#22C55E' :
    ageDiff <= 5   ? '#00E5CC' :
    ageDiff <= 15  ? '#FFB547' :
                     '#FF4D6A';

  const p0 = (rawData.leg1PeakTier ?? -1) >= 0 ? TIER_LABELS[rawData.leg1PeakTier] : 'None';
  const p1 = (rawData.leg2PeakTier ?? -1) >= 0 ? TIER_LABELS[rawData.leg2PeakTier] : 'None';
  const asymTiers = rawData.asymmetryTiers ?? Math.abs((rawData.leg1PeakTier ?? -1) - (rawData.leg2PeakTier ?? -1));
  const asymLabel = asymTiers === 0 ? 'Symmetric' : asymTiers + ' tier' + (asymTiers > 1 ? 's' : '');

  const capped = scores.conditionedPct > 100 ? ' (capped to 100 for display)' : '';

  return (
    <div className="min-h-full bg-[#0A0E17] text-slate-50 overflow-y-auto">
      <div className="max-w-[520px] mx-auto px-4 py-8 space-y-5">

        {/* ── Header ── */}
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#00E5CC] font-heading">
            High Front Kick · FA7
          </p>
          <h1 className="text-[22px] font-bold font-heading mt-1">Your Results</h1>
          <p className="text-[12px] text-slate-400 mt-0.5">
            {new Date().toLocaleDateString()} · {profile.gender}
            {rawData.elapsed ? ` · ${Math.round(rawData.elapsed)}s active` : ''}
          </p>
        </div>

        {/* ── Mobility age hero ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-2xl p-5">
          <div className="flex items-center gap-4">
            <div className="flex-1 space-y-1">
              <p className="text-[10px] text-slate-400 uppercase tracking-widest font-heading">Mobility Age</p>
              <p className={`text-4xl font-black font-heading tabular-nums leading-none ${heroColor}`}>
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

        {/* ── Key numbers ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 grid grid-cols-3 gap-3 text-center">
          {([
            { label: 'Orb Busts',      value: (rawData.greenBusts ?? 0) + '/24', color: 'text-emerald-400' },
            { label: 'Lean Penalties', value: String(rawData.redBusts ?? 0),     color: 'text-red-400'     },
            { label: 'Mobility Age',   value: String(scores.musculage),          color: heroColor           },
          ] as const).map(({ label, value, color }) => (
            <div key={label}>
              <p className={`text-[20px] font-bold ${color}`}>{value}</p>
              <p className="text-[10px] text-slate-500 mt-0.5">{label}</p>
            </div>
          ))}
        </div>

        {/* ── Per-leg breakdown ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-3">
          <p className="text-[11px] font-semibold text-slate-400">Per-Leg Breakdown</p>
          <div className="grid grid-cols-2 gap-3">
            {[
              { legNum: 1, peakLabel: p0, g: rawData.leg1Green ?? 0, r: rawData.leg1Red ?? 0, color: '#00E5CC' },
              { legNum: 2, peakLabel: p1, g: rawData.leg2Green ?? 0, r: rawData.leg2Red ?? 0, color: '#3b82f6' },
            ].map(leg => (
              <div key={leg.legNum} className="bg-black/30 rounded-xl p-3 text-center">
                <p className="text-[10px] text-slate-500 mb-1">Leg {leg.legNum}</p>
                <p className="text-[22px] font-bold" style={{ color: leg.color }}>{leg.peakLabel}</p>
                <p className="text-[10px] text-slate-500 mb-2">peak reach</p>
                <div className="flex justify-around text-[12px]">
                  <span><span className="text-emerald-400 font-bold">{leg.g}</span> <span className="text-slate-500">orbs</span></span>
                  <span><span className="text-red-400 font-bold">{leg.r}</span> <span className="text-slate-500">leans</span></span>
                </div>
              </div>
            ))}
          </div>
          {asymTiers > 0 ? (
            <div className="bg-yellow-900/20 border border-yellow-500/30 rounded-xl p-3">
              <p className="text-[12px] text-yellow-300 leading-relaxed">
                <strong>L/R asymmetry: {asymLabel}.</strong>{' '}
                One side reaches higher — consider targeted single-leg stretch work on the weaker side.
              </p>
            </div>
          ) : (
            <div className="bg-emerald-900/20 border border-emerald-500/30 rounded-xl p-3">
              <p className="text-[12px] text-emerald-300 leading-relaxed">
                <strong>Symmetric peak reach on both legs.</strong> Even hip flexion ROM across sides — excellent bilateral balance.
              </p>
            </div>
          )}
        </div>

        {/* ── Scoring pipeline ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Scoring Pipeline</p>
          <div className="space-y-1.5 text-[12px]">
            {([
              { label: 'Orb busts',           value: `${rawData.greenBusts ?? 0}/24 → Green band ${scores.xb}`, colour: 'text-emerald-400' },
              { label: 'Lean penalties',       value: `${rawData.redBusts ?? 0} → Red band ${scores.yb}`,        colour: 'text-red-400'     },
              { label: 'Pre-conditioned',      value: `${scores.preCondPct.toFixed(1)}% (70% green + 30% red)`,  colour: 'text-white'       },
              { label: 'Age cohort',           value: AGE_COHORTS[scores.cohort],                                colour: 'text-white'       },
              { label: 'Age-norm factor',      value: `× ${scores.factor}`,                                      colour: 'text-[#00E5CC]'   },
              { label: `Conditioned${capped}`, value: `${scores.conditionedPct.toFixed(1)}%`,                    colour: 'text-white'       },
              { label: 'Display score',        value: `${Math.round(scores.displayScore)}/100`,                  colour: 'text-white'       },
              { label: 'Mobility Age',         value: `${scores.musculage} yrs`,                                 colour: heroColor          },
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
          <div className={`text-[15px] font-bold`} style={{ color: heroHex }}>{recTitle(scores.displayScore)}</div>
          <p className="text-[13px] text-slate-300 leading-relaxed">{recText(scores.displayScore)}</p>
        </div>

        {/* ── Disclaimer ── */}
        <p className="text-[11px] text-slate-600 leading-relaxed">
          High Front Kick is a wellness assessment, not a diagnostic tool. Mobility Age is a tracking metric,
          not a medical result. Skip if you have hip, knee, or back pain. Consult a physician before starting.
          Clear space around you to avoid injury during kicking.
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
