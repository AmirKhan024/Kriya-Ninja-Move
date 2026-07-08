'use client';

/**
 * ReportView — KS6 Snake Coil.
 * Port of report.js: Rotation/Mobility Age hero, Gantt, pipeline detail,
 * L/R breakdown, compensation breakdown, recommendation.
 */

import React, { useMemo, useRef, useEffect } from 'react';
import { RotateCcw } from 'lucide-react';
import { computeCDE, AGE_COHORTS } from '@/games/snake-coil/scoring';
import type { RawGameData } from '@/games/snake-coil/types';
import type { ReportViewProps } from '@/components/games/registry';

const ROT_FULL = 0.22; // matches GAME.ROT_FULL in activity.ts

function rotPct(peak: number): string {
  if (!peak || peak <= 0) return '—';
  return Math.round(Math.min(peak / ROT_FULL, 1) * 100) + '%';
}

function asymLabel(asym: number | null): string {
  if (asym === null) return '—';
  return Math.round(asym * 100) + '%';
}

function interpretation(ageDiff: number): string {
  if (ageDiff < -5)  return 'Thoracic rotation is tracking younger than your age — excellent spinal mobility!';
  if (ageDiff <= 5)  return 'Rotation range is right on track for your age. Keep up the mobility work!';
  if (ageDiff <= 15) return 'Thoracic rotation ROM is a little below average. Targeted mid-back rotation stretches can help.';
  return 'Thoracic rotation range needs attention. Consider working with a physiotherapist on spinal mobility.';
}

function recTitle(pct: number): string {
  if (pct >= 87.5) return 'Excellent';
  if (pct >= 75)   return 'Good';
  if (pct >= 50)   return 'Adequate';
  if (pct >= 25)   return 'Needs Work';
  return 'See Your Physio';
}

function recText(pct: number): string {
  if (pct >= 87.5) return 'Outstanding thoracic rotation ROM with minimal compensation! Both directions showed clean isolated trunk twist. Maintain this with regular thoracic rotation drills and mobility exercises.';
  if (pct >= 75)   return 'Good spinal rotation. You achieved clean thoracic coils in most reps. To increase range, add daily thoracic rotation stretches such as seated twists, foam-roller extensions, and open-book exercises.';
  if (pct >= 50)   return 'Moderate thoracic rotation. Regular mid-back mobility work — seated twists, thoracic extension over a roller, and rotation stretches — can meaningfully improve your ROM and reduce compensation patterns.';
  if (pct >= 25)   return 'Below-average thoracic rotation detected. Focused spinal mobility work is recommended. If you have persistent stiffness or pain with rotation, discuss it with a physiotherapist before intensive training.';
  return 'Thoracic rotation ROM is significantly below average. A clinical assessment of spinal mobility is recommended before continuing. Do not force rotation — work within a comfortable, pain-free range only.';
}

function heroColorClass(ageDiff: number): string {
  if (ageDiff <= 0)  return 'text-emerald-400';
  if (ageDiff <= 5)  return 'text-accent-teal';
  if (ageDiff <= 15) return 'text-yellow-400';
  return 'text-red-400';
}

function heroHexColor(ageDiff: number): string {
  if (ageDiff <= 0)  return '#22C55E';
  if (ageDiff <= 5)  return '#00E5CC';
  if (ageDiff <= 15) return '#FFB547';
  return '#FF4D6A';
}

export function ReportView({ rawData: rawDataRec, profile, onPlayAgain }: ReportViewProps) {
  const rawData = rawDataRec as unknown as RawGameData;

  const scores = useMemo(
    () => computeCDE(rawData.greenBusts ?? 0, rawData.redBusts ?? 0, profile.age, 0),
    [rawData, profile.age],
  );

  const ageDiff   = scores.musculage - profile.age;
  const colorCls  = heroColorClass(ageDiff);
  const hexColor  = heroHexColor(ageDiff);

  const minAge     = Math.floor(profile.age * 0.5);
  const maxAge     = Math.ceil(profile.age * 2.5);
  const range      = maxAge - minAge;
  const userAgePos = ((profile.age - minAge) / range) * 100;
  const musAgePos  = ((Math.max(minAge, Math.min(maxAge, scores.musculage)) - minAge) / range) * 100;

  const asym     = rawData.rotationAsymmetry;
  const asymLbl  = asymLabel(asym);
  const asymIsOk = asym !== null && asym < 0.2;

  const peakLPct = rotPct(rawData.peakRotL ?? 0);
  const peakRPct = rotPct(rawData.peakRotR ?? 0);

  // Chart canvas ref
  const chartRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = chartRef.current;
    if (!canvas) return;
    const ctx  = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const pad = { top: 32, right: 24, bottom: 48, left: 60 };
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top  - pad.bottom;

    ctx.fillStyle = '#131A2B';
    ctx.fillRect(0, 0, w, h);

    const leftRots  = rawData.leftRotations  ?? 0;
    const rightRots = rawData.rightRotations ?? 0;
    const maxVal    = Math.max(6, leftRots, rightRots);

    // Y grid
    for (let i = 0; i <= maxVal; i++) {
      const y = pad.top + plotH - (i / maxVal) * plotH;
      ctx.strokeStyle = '#1E2A45';
      ctx.lineWidth   = 1;
      ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(w - pad.right, y); ctx.stroke();
      ctx.fillStyle = '#A0AEC0'; ctx.font = '11px Inter, sans-serif';
      ctx.textAlign = 'right'; ctx.fillText(String(i), pad.left - 6, y + 4);
    }

    const bars = [
      { label: 'Left',  count: leftRots,  peak: rawData.peakRotL ?? 0, color: '#00E5CC' },
      { label: 'Right', count: rightRots, peak: rawData.peakRotR ?? 0, color: '#22C55E' },
    ];

    const slotW = plotW / 2;
    const barW  = Math.min(90, slotW * 0.55);

    bars.forEach((bar, i) => {
      const cx   = pad.left + slotW * i + slotW / 2;
      const barH = (bar.count / maxVal) * plotH;
      const topY = pad.top + plotH - barH;
      const x    = cx - barW / 2;

      if (barH > 0) {
        ctx.fillStyle = bar.color + 'CC';
        ctx.fillRect(x, topY, barW, barH);
        ctx.fillStyle = 'rgba(255,255,255,0.2)';
        ctx.fillRect(x, topY, barW, 3);
        ctx.fillStyle = '#FFFFFF'; ctx.font = 'bold 14px "Space Grotesk", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(String(bar.count) + '/6', cx, topY - 8);
      }

      ctx.fillStyle = bar.color; ctx.font = '11px "Space Grotesk", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('peak ' + rotPct(bar.peak), cx, h - pad.bottom + 16);
      ctx.fillStyle = '#A0AEC0'; ctx.font = '11px Inter, sans-serif';
      ctx.fillText(bar.label, cx, h - pad.bottom + 32);
    });

    ctx.save();
    ctx.translate(14, pad.top + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(160,174,192,0.7)'; ctx.font = '11px "Space Grotesk", sans-serif';
    ctx.fillText('Clean rotations', 0, 0);
    ctx.restore();
  }, [rawData]);

  const noData = !rawData || rawData.greenBusts === undefined;

  if (noData) {
    return (
      <div className="min-h-full bg-[#0A0E17] text-slate-50 overflow-y-auto">
        <div className="max-w-[520px] mx-auto px-4 py-8 space-y-5">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#00E5CC] font-heading">Snake Coil · KS6</p>
            <h1 className="text-[22px] font-bold font-heading mt-1">Incomplete</h1>
          </div>
          <div className="bg-red-900/20 border-2 border-red-500 rounded-2xl p-6 text-center space-y-3">
            <p className="text-[48px]">&#9888;</p>
            <p className="text-red-400 font-bold text-[18px]">No score recorded</p>
            <p className="text-slate-400 text-[14px] leading-relaxed">Complete at least a few rotation reps to generate a report.</p>
          </div>
          <button type="button" onClick={onPlayAgain}
            className="w-full py-3.5 rounded-[10px] font-bold text-[15px] bg-accent-teal text-[#0A0E17] flex items-center justify-center gap-2">
            <RotateCcw size={18} /> Try Again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-[#0A0E17] text-slate-50 overflow-y-auto">
      <div className="max-w-[520px] mx-auto px-4 py-8 space-y-5">

        {/* Header */}
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#00E5CC] font-heading">
            Snake Coil · KS6
          </p>
          <h1 className="text-[22px] font-bold font-heading mt-1">Spinal Rotation Report</h1>
          <p className="text-[12px] text-slate-400 mt-0.5">
            {new Date().toLocaleDateString()} · Age {profile.age} · {profile.gender}
            {rawData.elapsed ? ` · ${Math.round(rawData.elapsed)}s active` : ''}
          </p>
        </div>

        {/* Musculage hero */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-2xl p-5">
          <div className="flex items-center gap-4">
            <div className="flex-1 space-y-1">
              <p className="text-[10px] text-slate-400 uppercase tracking-widest font-heading">Rotation / Mobility Age</p>
              <p className={`text-4xl font-black font-heading tabular-nums leading-none ${colorCls}`}>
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

        {/* Gantt bar */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-3">
          <p className="text-[11px] font-semibold text-slate-400">Age Comparison</p>
          <div className="relative h-6 bg-gradient-to-r from-emerald-900/50 via-yellow-900/40 to-red-900/50 rounded-full overflow-hidden">
            {/* Your age marker */}
            <div className="absolute top-0 bottom-0 w-0.5 bg-white/60" style={{ left: `${userAgePos}%` }} />
            {/* Rotation age marker */}
            <div className="absolute top-0 bottom-0 w-1" style={{ left: `${musAgePos}%`, background: hexColor }} />
          </div>
          <div className="flex justify-between text-[10px] text-slate-500">
            <span>{minAge}</span>
            <span className="text-white/50">Your age: {profile.age}</span>
            <span className={colorCls}>Rotation age: {scores.musculage}</span>
            <span>{maxAge}</span>
          </div>
        </div>

        {/* Key metrics */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 grid grid-cols-3 gap-3 text-center">
          <div>
            <p className="text-[20px] font-bold text-emerald-400 tabular-nums">{rawData.greenBusts}<span className="text-[12px] text-slate-500">/12</span></p>
            <p className="text-[10px] text-slate-500 mt-0.5">Clean Rots (X)</p>
          </div>
          <div>
            <p className="text-[20px] font-bold text-red-400 tabular-nums">{rawData.redBusts}</p>
            <p className="text-[10px] text-slate-500 mt-0.5">Compensations (Y)</p>
          </div>
          <div>
            <p className="text-[20px] font-bold text-slate-300 tabular-nums">{rawData.misses}</p>
            <p className="text-[10px] text-slate-500 mt-0.5">Misses</p>
          </div>
          <div>
            <p className={`text-[20px] font-bold tabular-nums ${colorCls}`}>{scores.musculage}<span className="text-[11px] text-slate-400"> yrs</span></p>
            <p className="text-[10px] text-slate-500 mt-0.5">Rotation Age</p>
          </div>
          <div>
            <p className="text-[20px] font-bold text-slate-300 tabular-nums">{rawData.hipTurnFaults}</p>
            <p className="text-[10px] text-slate-500 mt-0.5">Hip Faults</p>
          </div>
          <div>
            <p className="text-[20px] font-bold text-slate-300 tabular-nums">{asymLbl}</p>
            <p className="text-[10px] text-slate-500 mt-0.5">L/R Asymmetry</p>
          </div>
        </div>

        {/* Left vs Right */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-3">
          <p className="text-[11px] font-semibold text-slate-400">Left vs Right Rotation</p>
          <div className="grid grid-cols-2 gap-3">
            {[
              { label: 'Left',  count: rawData.leftRotations  ?? 0, peak: rawData.peakRotL ?? 0, peakPct: peakLPct, color: '#00E5CC' },
              { label: 'Right', count: rawData.rightRotations ?? 0, peak: rawData.peakRotR ?? 0, peakPct: peakRPct, color: '#22C55E' },
            ].map(side => (
              <div key={side.label} className="bg-black/30 rounded-xl p-3 text-center">
                <p className="text-[11px] text-slate-400 uppercase tracking-wider mb-1">{side.label}</p>
                <p className="text-[24px] font-bold tabular-nums" style={{ color: side.color }}>
                  {side.count}/6
                </p>
                <p className="text-[11px] text-slate-500 mt-1">clean reps</p>
                <p className="text-[11px] mt-1" style={{ color: side.color }}>peak {side.peakPct}</p>
              </div>
            ))}
          </div>
          {/* Asymmetry banner */}
          {asym === null ? (
            <div className="rounded-lg px-3 py-2 bg-slate-800/50 border border-slate-700/50 text-[12px] text-slate-400">
              Asymmetry could not be calculated — complete reps on both sides.
            </div>
          ) : asymIsOk ? (
            <div className="rounded-lg px-3 py-2 bg-emerald-900/20 border border-emerald-700/40 text-[12px] text-emerald-300">
              <strong>Symmetric thoracic rotation ({asymLbl}).</strong> Left and right ROM are closely matched — excellent bilateral symmetry.
            </div>
          ) : (
            <div className="rounded-lg px-3 py-2 bg-yellow-900/20 border border-yellow-700/40 text-[12px] text-yellow-300">
              <strong>Rotation asymmetry: {asymLbl}.</strong> One side shows notably less thoracic range — consider targeted stretches for the stiffer direction.
            </div>
          )}
        </div>

        {/* L/R chart */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">L/R Rotation Comparison</p>
          <canvas ref={chartRef} width={480} height={220} className="w-full rounded-lg" />
        </div>

        {/* Compensation breakdown */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Compensation Breakdown</p>
          <div className="space-y-1 text-[12px]">
            {[
              { label: 'Hip-turn faults',    value: rawData.hipTurnFaults    ?? 0, colour: 'text-amber-400' },
              { label: 'Stance-rise faults', value: rawData.stanceRiseFaults ?? 0, colour: 'text-amber-400' },
              { label: 'Total compensations', value: rawData.redBusts         ?? 0, colour: 'text-red-400' },
            ].map(({ label, value, colour }) => (
              <div key={label} className="flex justify-between">
                <span className="text-slate-500">{label}</span>
                <span className={`font-bold ${colour}`}>{value}</span>
              </div>
            ))}
            <p className="text-slate-600 text-[11px] mt-1">
              Compensations are priced into the red band — not deducted twice (penal = 0).
              Each compensation fires once per cycle; re-arms after 8 clean frames.
            </p>
          </div>
        </div>

        {/* Scoring pipeline */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400">Scoring Pipeline</p>
          <div className="space-y-1.5 text-[12px]">
            {([
              { label: 'Clean rotations',      value: `${rawData.greenBusts}/12 → Green band: ${scores.xb}`, colour: 'text-emerald-400' },
              { label: 'Compensations',         value: `${rawData.redBusts} → Red band: ${scores.yb}`,       colour: 'text-red-400' },
              { label: 'Pre-conditioned (70/30)', value: `${scores.preCondPct.toFixed(1)}%`,                  colour: 'text-white' },
              { label: 'Age cohort',             value: AGE_COHORTS[scores.cohort],                           colour: 'text-white' },
              { label: 'Age-norm factor',        value: `× ${scores.factor}`,                                 colour: 'text-[#00E5CC]' },
              { label: 'Conditioned',            value: `${scores.conditionedPct.toFixed(1)}%`,               colour: 'text-white' },
              { label: 'Display score',          value: `${Math.round(scores.displayScore)}/100`,             colour: 'text-white' },
              { label: 'Rotation Age',           value: `${scores.musculage} yrs`,                            colour: colorCls },
            ] as const).map(({ label, value, colour }) => (
              <div key={label} className="flex justify-between">
                <span className="text-slate-500">{label}</span>
                <span className={`font-medium ${colour}`}>{value}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Recommendation */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-2">
          <div className={`text-[15px] font-bold ${colorCls}`}>{recTitle(scores.displayScore)}</div>
          <p className="text-[13px] text-slate-300 leading-relaxed">{recText(scores.displayScore)}</p>
        </div>

        {/* Safety disclaimer */}
        <p className="text-[11px] text-slate-600 leading-relaxed">
          Snake Coil is a <strong>wellness assessment</strong>, not a diagnostic tool.
          Rotation Age is a tracking metric, not a medical result.
          <strong> Rotate only within a comfortable range; never force the twist.
          Skip if you have back, hip, or knee pain. Consult a physician before starting.</strong>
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
