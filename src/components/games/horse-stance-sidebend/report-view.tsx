'use client';

/**
 * ReportView — FA8 Horse Stance Side Bend.
 *
 * REWRITTEN 2026-07-07 to match the production Kriya report design (same as Flamingo):
 * badge → assessment title → mobility-age hero → WHERE YOU STAND gradient bar → interpretation →
 * How You Did (two cards) → PEAK LEAN L/R + ASYMMETRY metric cards → Attention box → Movement Over
 * Time line chart (signed lean) → Retake/Home → NEXT ACTION card.
 *
 * BACKUP: previous layout (mobility-age card + L/R grid + compensation + scoring-pipeline list +
 * Play Again button) lives in git history. Rollback: restore the prior report-view.tsx.
 */

import React, { useMemo, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { RotateCcw, Home, ArrowRight, AlertTriangle, Check } from 'lucide-react';
import { computeCDE } from '@/games/horse-stance-sidebend/scoring';
import type { RawGameData, LeanSample } from '@/games/horse-stance-sidebend/types';
import type { ReportViewProps } from '@/components/games/registry';

// Band color from how the mobility age compares to real age.
function band(ageDiff: number): { hex: string } {
  if (ageDiff <= 0)  return { hex: '#22C55E' };
  if (ageDiff <= 5)  return { hex: '#00E5CC' };
  if (ageDiff <= 15) return { hex: '#FFB547' };
  return { hex: '#FF4D6A' };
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
  if (pct >= 75)   return 'Good lateral trunk mobility. To go deeper, focus on side-stretch exercises — standing lateral lunges, triangle pose, and seated side-bends with a band.';
  if (pct >= 50)   return 'Moderate side-bend depth. Daily lateral stretching (doorframe side-stretches, standing lateral lunges, yoga triangle pose) can noticeably improve your ROM over weeks.';
  if (pct >= 25)   return 'Below-average lateral flexion detected. Add spinal mobility and quadratus-lumborum stretches to your routine. If you have back or hip tightness, discuss with your physiotherapist first.';
  return 'Lateral spinal ROM is significantly below average. A clinical assessment of spinal mobility is recommended before intensive training.';
}

// Signed-lean line chart (Right = +, Left = −). Zero axis in the middle shows the alternation.
function MovementChart({ series }: { series: LeanSample[] }) {
  const W = 320, H = 180, padL = 32, padR = 10, padT = 12, padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxT  = Math.max(1, ...series.map(s => s.t));
  const maxA  = Math.max(20, ...series.map(s => Math.abs(s.lean)));
  const x = (t: number) => padL + (t / maxT) * plotW;
  const y = (a: number) => padT + plotH / 2 - (Math.max(-maxA, Math.min(maxA, a)) / maxA) * (plotH / 2);
  const pts = series.map(s => `${x(s.t).toFixed(1)},${y(s.lean).toFixed(1)}`).join(' ');

  if (series.length < 2) {
    return (
      <p className="text-slate-500 text-[13px] text-center py-8">
        Not enough movement was recorded to chart. Complete a few side-bends to see your lean curve.
      </p>
    );
  }

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Lean angle over time">
      {[maxA, 0, -maxA].map(a => (
        <g key={a}>
          <line x1={padL} x2={W - padR} y1={y(a)} y2={y(a)} stroke={a === 0 ? '#334155' : '#1E2A45'} strokeWidth={1} />
          <text x={padL - 5} y={y(a) + 3} textAnchor="end" fontSize={8} fill="#64748b">
            {a > 0 ? `R${Math.round(a)}` : a < 0 ? `L${Math.round(-a)}` : '0'}
          </text>
        </g>
      ))}
      {[0, maxT / 2, maxT].map((t, i) => (
        <text key={i} x={x(t)} y={H - 8} textAnchor="middle" fontSize={8} fill="#64748b">{t.toFixed(0)}s</text>
      ))}
      <polyline points={pts} fill="none" stroke="#00E5CC" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function ReportView({ rawData: rawDataRec, profile, onPlayAgain }: ReportViewProps) {
  const router  = useRouter();
  const rawData = rawDataRec as unknown as RawGameData;

  const scores = useMemo(
    () => computeCDE(rawData.greenBusts ?? 0, rawData.redBusts ?? 0, profile.age, 0),
    [rawData.greenBusts, rawData.redBusts, profile.age],
  );

  const ageDiff     = scores.musculage - profile.age;
  const { hex }     = band(ageDiff);
  const durationSec = Math.round(rawData.elapsed || 0);

  // ADDED 2026-07-07: log a full summary when the report mounts, so the key results are in the console
  // at the report screen (the game→report transition doesn't reload, so the game-layer logs are still
  // there too). Filter the console by "HorseStance" to see this game only. Rollback: delete this effect.
  // ADDED 2026-07-08: useRef guard so React StrictMode's double effect-invoke doesn't print it twice.
  const loggedRef = useRef(false);
  useEffect(() => {
    if (loggedRef.current) return;
    loggedRef.current = true;
    console.log('[HorseStance][REPORT] summary | ' + JSON.stringify({
      age: profile.age,
      musculage: scores.musculage,
      displayScore: scores.displayScore,
      greenBusts: rawData.greenBusts, redBusts: rawData.redBusts, misses: rawData.misses,
      leftBends: rawData.leftBends, rightBends: rawData.rightBends,
      peakLeanL: rawData.peakLeanL, peakLeanR: rawData.peakLeanR,
      leanAsymmetry: rawData.leanAsymmetry,
      foldFaults: rawData.foldFaults, stanceRiseFaults: rawData.stanceRiseFaults,
      elapsed: rawData.elapsed,
      leanSeriesLen: rawData.leanSeries?.length ?? 0,
    }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const series      = rawData.leanSeries ?? [];
  const asymPct     = Math.round((rawData.leanAsymmetry ?? 0) * 100);

  // WHERE YOU STAND scale — musculage is capped to ≤1.5× age, so a 0.5×…1.6× window fits both markers.
  const minAge = Math.floor(profile.age * 0.5);
  const maxAge = Math.ceil(profile.age * 1.6);
  const range  = Math.max(1, maxAge - minAge);
  const pos    = (v: number) => ((Math.max(minAge, Math.min(maxAge, v)) - minAge) / range) * 100;

  const wentWell: string[] = ['Completed the assessment', 'Movement detected end-to-end'];
  if (asymPct <= 10)                  wentWell.push('Balanced left / right side-bend');
  if ((rawData.greenBusts ?? 0) >= 9) wentWell.push('Deep, clean lateral bends');
  if ((rawData.redBusts ?? 0) === 0)  wentWell.push('No compensations — great form');

  const focusNext: string[] = [];
  if ((rawData.greenBusts ?? 0) < 11) focusNext.push('Reach deeper into the side-bend');
  if ((rawData.redBusts ?? 0) > 0)    focusNext.push('Cut compensations — bend sideways, stay low');
  if (asymPct > 10)                   focusNext.push('Even out your left / right range');
  focusNext.push('Track your progress over time');
  focusNext.push('Listen to your body — stop if it hurts');

  return (
    <div className="min-h-full bg-[#0A0E17] text-slate-50 overflow-y-auto">
      <div className="max-w-[560px] mx-auto px-4 py-8 space-y-6">

        {/* ── Header ── */}
        <div className="text-center space-y-2">
          {/* BACKUP 2026-07-08: was "FA8 · Mobility" — user asked to drop the internal test code from the UI. */}
          <span className="inline-block text-[12px] font-semibold text-[#00E5CC] border border-[#00E5CC]/40 rounded-full px-3 py-1 font-heading">
            Mobility
          </span>
          <h1 className="text-[26px] font-bold font-heading leading-tight">Horse Stance Side Bend — Assessment Report</h1>
          <p className="text-[13px] text-slate-400">Age: {profile.age} · Duration: {durationSec}s</p>
        </div>

        {/* ── Mobility-age hero ── */}
        <div className="text-center py-2">
          <p className="font-heading font-black tabular-nums leading-none"
            style={{ fontSize: '84px', color: hex, textShadow: `0 0 40px ${hex}55` }}>
            {scores.musculage}
          </p>
          <p className="text-[15px] text-slate-300 mt-1">Your Mobility Age</p>
        </div>

        {/* ── WHERE YOU STAND ── */}
        <div>
          <p className="text-center text-[12px] font-semibold tracking-[0.15em] text-slate-400 mb-6">WHERE YOU STAND</p>
          <div className="relative">
            <div className="h-8 rounded-lg overflow-hidden flex"
              style={{ background: 'linear-gradient(to right, #22C55E, #00E5CC 33%, #FFB547 66%, #FF4D6A)' }}>
              {['EXCELLENT', 'ON TRACK', 'NEEDS WORK', 'ATTENTION'].map(z => (
                <div key={z} className="flex-1 flex items-center justify-center text-[9px] font-semibold tracking-wide"
                  style={{ color: 'rgba(10,14,23,0.65)' }}>{z}</div>
              ))}
            </div>
            <div className="absolute -top-1 flex flex-col items-center" style={{ left: `${pos(profile.age)}%`, transform: 'translateX(-50%)' }}>
              <div className="w-[3px] h-10 bg-white rounded" />
              <span className="text-[11px] text-slate-300 mt-1 whitespace-nowrap">Your age {profile.age}</span>
            </div>
            <div className="absolute -top-1 flex flex-col items-center" style={{ left: `${pos(scores.musculage)}%`, transform: 'translateX(-50%)' }}>
              <div className="w-[3px] h-10 rounded" style={{ background: hex }} />
              <span className="text-[11px] mt-1 font-semibold whitespace-nowrap" style={{ color: hex }}>Mobility Age {scores.musculage}</span>
            </div>
          </div>
          <div className="flex items-center justify-center gap-4 mt-12 text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5"><span className="inline-block w-3 h-[3px]" style={{ background: hex }} /> Mobility Age</span>
            <span className="flex items-center gap-1.5"><span className="inline-block w-3 h-[3px] bg-white" /> Your biological age</span>
          </div>
          <p className="text-center text-[14px] text-slate-300 mt-4 leading-relaxed">{interpretation(ageDiff)}</p>
        </div>

        {/* ── How You Did ── */}
        <div>
          <h2 className="text-[18px] font-bold font-heading mb-3">How You Did</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl p-4 border-l-4 border-[#22C55E] bg-[#22C55E]/5">
              <p className="text-[12px] font-semibold tracking-wide text-[#22C55E] mb-2">WHAT WENT WELL</p>
              <ul className="space-y-1.5">
                {wentWell.map(t => (
                  <li key={t} className="flex items-start gap-2 text-[14px] text-slate-200">
                    <Check size={15} className="text-[#22C55E] mt-0.5 flex-shrink-0" />{t}
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl p-4 border-l-4 border-[#FFB547] bg-[#FFB547]/5">
              <p className="text-[12px] font-semibold tracking-wide text-[#FFB547] mb-2">FOCUS NEXT TIME</p>
              <ul className="space-y-1.5">
                {focusNext.map(t => (
                  <li key={t} className="flex items-start gap-2 text-[14px] text-slate-200">
                    <ArrowRight size={15} className="text-[#FFB547] mt-0.5 flex-shrink-0" />{t}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        {/* ── Metric cards ── */}
        <div className="grid grid-cols-3 gap-3">
          {([
            { value: `${(rawData.peakLeanL ?? 0).toFixed(0)}°`, label: 'PEAK LEAN LEFT',  sub: 'Deepest left bend',  color: '#F472B6' },
            { value: `${(rawData.peakLeanR ?? 0).toFixed(0)}°`, label: 'PEAK LEAN RIGHT', sub: 'Deepest right bend', color: '#00E5CC' },
            { value: `${asymPct}%`,                             label: 'ASYMMETRY',       sub: 'Lower is better',    color: asymPct <= 10 ? '#22C55E' : '#FFB547' },
          ] as const).map(m => (
            <div key={m.label} className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-3 text-center">
              <p className="font-heading font-bold text-[24px] tabular-nums" style={{ color: m.color }}>{m.value}</p>
              <p className="text-[11px] font-semibold text-slate-300 mt-1">{m.label}</p>
              <p className="text-[10px] text-slate-500 mt-0.5 leading-tight">{m.sub}</p>
            </div>
          ))}
        </div>

        {/* ── Attention / recommendation ── */}
        <div className="rounded-xl p-4 border-l-4" style={{ borderColor: hex, background: `${hex}0F` }}>
          <p className="font-heading font-bold text-[16px] mb-1" style={{ color: hex }}>{recTitle(scores.displayScore)}</p>
          <p className="text-[14px] text-slate-200 leading-relaxed">{recText(scores.displayScore)}</p>
          <p className="text-[13px] text-slate-400 italic leading-relaxed mt-2">
            Measures how far you can bend sideways from a wide horse stance — a gauge of lateral spinal
            flexion range and left–right symmetry, important for everyday twisting, reaching, and posture.
          </p>
        </div>

        {/* ── Movement Over Time ── */}
        <div>
          <h2 className="text-[18px] font-bold font-heading mb-3">Movement Over Time</h2>
          <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-3">
            <MovementChart series={series} />
            <p className="text-center text-[11px] text-slate-400 mt-1">Lean angle · above 0 = right bend, below 0 = left bend</p>
          </div>
        </div>

        {/* ── Primary actions ── */}
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={onPlayAgain}
            className="py-3.5 rounded-xl font-bold text-[15px] border border-[#00E5CC] text-[#00E5CC] hover:bg-[#00E5CC]/10 transition-colors flex items-center justify-center gap-2">
            <RotateCcw size={17} /> Retake Assessment
          </button>
          <button type="button" onClick={() => router.push('/')}
            className="py-3.5 rounded-xl font-bold text-[15px] border border-white/15 text-slate-200 hover:bg-white/5 transition-colors flex items-center justify-center gap-2">
            <Home size={17} /> Home
          </button>
        </div>

        {/* ── Next action ── */}
        <div className="bg-white/[0.04] border border-white/[0.07] rounded-2xl p-4">
          <div className="flex items-start gap-3 mb-3">
            <div className="w-9 h-9 rounded-lg bg-[#FFB547]/15 flex items-center justify-center flex-shrink-0">
              <AlertTriangle size={18} className="text-[#FFB547]" />
            </div>
            <div>
              <p className="text-[11px] font-semibold tracking-wide text-[#FFB547]">NEXT ACTION</p>
              <p className="text-[16px] font-bold font-heading">Keep your spine mobile.</p>
              <p className="text-[13px] text-slate-400 mt-0.5">Try another assessment, then come back to this one in a few days to track your range.</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={() => router.push('/')}
              className="py-3 rounded-xl font-bold text-[14px] bg-[#00E5CC] text-[#0A0E17] hover:bg-[#00ccb5] transition-colors flex items-center justify-center gap-2">
              <ArrowRight size={16} /> Browse Assessments
            </button>
            <button type="button" onClick={onPlayAgain}
              className="py-3 rounded-xl font-bold text-[14px] bg-white/8 text-slate-200 hover:bg-white/12 transition-colors flex items-center justify-center gap-2">
              <RotateCcw size={16} /> Retry this game
            </button>
          </div>
        </div>

        {/* ── Disclaimer ── */}
        <p className="text-[11px] text-slate-600 leading-relaxed">
          Horse Stance Side Bend is a <strong>wellness assessment</strong>, not a medical diagnosis.
          Mobility Age is a tracking metric, not a clinical result. Bend only within a comfortable range;
          never force the lean. Skip if you have back, hip, or knee pain. Consult a physician first.
        </p>

      </div>
    </div>
  );
}
