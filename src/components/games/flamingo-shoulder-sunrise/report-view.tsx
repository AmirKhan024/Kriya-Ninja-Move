'use client';

/**
 * ReportView — FA6 Flamingo Shoulder Sunrise.
 *
 * REWRITTEN 2026-07-07 to match the production Kriya "Shoulder Sunrise" report design
 * (manager reference images): badge → assessment title → mobility-age hero → WHERE YOU STAND
 * gradient bar → interpretation → How You Did (two cards) → PEAK L/R + SYMMETRY metric cards →
 * Attention box → Movement Over Time line chart → Retake/Home → NEXT ACTION card.
 *
 * BACKUP: the previous layout (mobility-age card + per-leg grid + scoring-pipeline list +
 * Play Again button) lives in git history on branch fix/flamingo-shoulder-mobile-laptop.
 * It relied only on scores; this version additionally reads rawData.angleSeries for the chart.
 * Rollback: restore the prior report-view.tsx from git.
 */

import React, { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { RotateCcw, Home, ArrowRight, AlertTriangle, Check } from 'lucide-react';
import { calculateScores } from '@/games/flamingo-shoulder-sunrise/scoring';
import type { RawGameData, AngleSample } from '@/games/flamingo-shoulder-sunrise/types';
import type { ReportViewProps } from '@/components/games/registry';

// Band color from how the mobility age compares to real age.
function band(ageDiff: number): { hex: string } {
  if (ageDiff <= 0)  return { hex: '#22C55E' };
  if (ageDiff <= 5)  return { hex: '#00E5CC' };
  if (ageDiff <= 15) return { hex: '#FFB547' };
  return { hex: '#FF4D6A' };
}

// Small dependency-free SVG line chart for arm angle over time.
function MovementChart({ series }: { series: AngleSample[] }) {
  const W = 320, H = 180, padL = 30, padR = 10, padT = 12, padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxT = Math.max(1, ...series.map(s => s.t));
  const maxA = 180;
  const x = (t: number) => padL + (t / maxT) * plotW;
  const y = (a: number) => padT + plotH - (Math.min(maxA, Math.max(0, a)) / maxA) * plotH;
  const toPts = (key: 'l' | 'r') => series.map(s => `${x(s.t).toFixed(1)},${y(s[key]).toFixed(1)}`).join(' ');

  if (series.length < 2) {
    return (
      <p className="text-slate-500 text-[13px] text-center py-8">
        Not enough movement was recorded to chart. Complete a few reps to see your angle curve.
      </p>
    );
  }

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Arm angle over time">
      {[0, 45, 90, 135, 180].map(a => (
        <g key={a}>
          <line x1={padL} x2={W - padR} y1={y(a)} y2={y(a)} stroke="#1E2A45" strokeWidth={1} />
          <text x={padL - 5} y={y(a) + 3} textAnchor="end" fontSize={8} fill="#64748b">{a}</text>
        </g>
      ))}
      {[0, maxT / 2, maxT].map((t, i) => (
        <text key={i} x={x(t)} y={H - 8} textAnchor="middle" fontSize={8} fill="#64748b">{t.toFixed(0)}s</text>
      ))}
      <polyline points={toPts('l')} fill="none" stroke="#00E5CC" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <polyline points={toPts('r')} fill="none" stroke="#FFB547" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function ReportView({ rawData: rawDataRec, profile, onPlayAgain }: ReportViewProps) {
  const router  = useRouter();
  const rawData = rawDataRec as unknown as RawGameData;

  const scores = useMemo(
    () => calculateScores(rawData, profile.age),
    [rawData, profile.age],
  );

  const { hex }     = band(scores.ageDiff);
  const durationSec = Math.round((rawData.elapsed || 0) / 1000);
  const series        = rawData.angleSeries ?? [];

  // WHERE YOU STAND scale (same convention as the original report): 0.5×age … 2.5×age.
  const minAge = Math.floor(profile.age * 0.5);
  const maxAge = Math.ceil(profile.age * 2.5);
  const range  = Math.max(1, maxAge - minAge);
  const pos    = (v: number) => ((Math.max(minAge, Math.min(maxAge, v)) - minAge) / range) * 100;

  // How You Did bullets, derived from scores.
  const wentWell: string[] = ['Completed the assessment', 'Movement detected end-to-end'];
  if (scores.symmetryIndex <= 10) wentWell.push('Balanced left / right reach');
  if (scores.paaAvg >= 130)       wentWell.push('Strong overhead range');
  if (scores.totalBreaches === 0) wentWell.push('Kept your leg lifted — no drops');

  const focusNext: string[] = [];
  if (scores.paaAvg < 150)        focusNext.push('Expand your overhead range');
  if (scores.symmetryIndex > 10)  focusNext.push('Even out left / right reach');
  if (scores.totalBreaches > 0)   focusNext.push('Hold the lifted leg steadier');
  focusNext.push('Track your progress over time');
  focusNext.push('Listen to your body — stop if it hurts');

  return (
    <div className="min-h-full bg-[#0A0E17] text-slate-50 overflow-y-auto">
      <div className="max-w-[560px] mx-auto px-4 py-8 space-y-6">

        {/* ── Header ── */}
        <div className="text-center space-y-2">
          <span className="inline-block text-[12px] font-semibold text-[#00E5CC] border border-[#00E5CC]/40 rounded-full px-3 py-1 font-heading">
            FA6 · Flexibility
          </span>
          {/* BACKUP 2026-07-07: was "Shoulder Sunrise — Assessment Report" — use the full game name. */}
          <h1 className="text-[26px] font-bold font-heading leading-tight">Flamingo Shoulder Sunrise — Assessment Report</h1>
          <p className="text-[13px] text-slate-400">Age: {profile.age} · Duration: {durationSec}s</p>
        </div>

        {/* ── Mobility-age hero ── */}
        <div className="text-center py-2">
          <p className="font-heading font-black tabular-nums leading-none"
            style={{ fontSize: '84px', color: hex, textShadow: `0 0 40px ${hex}55` }}>
            {Math.round(scores.musculage)}
          </p>
          <p className="text-[15px] text-slate-300 mt-1">Your Shoulder Mobility Age</p>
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
            {/* Your biological age marker (white) */}
            <div className="absolute -top-1 flex flex-col items-center" style={{ left: `${pos(profile.age)}%`, transform: 'translateX(-50%)' }}>
              <div className="w-[3px] h-10 bg-white rounded" />
              <span className="text-[11px] text-slate-300 mt-1 whitespace-nowrap">Your age {profile.age}</span>
            </div>
            {/* Shoulder age marker (band color) */}
            <div className="absolute -top-1 flex flex-col items-center" style={{ left: `${pos(scores.musculage)}%`, transform: 'translateX(-50%)' }}>
              <div className="w-[3px] h-10 rounded" style={{ background: hex }} />
              <span className="text-[11px] mt-1 font-semibold whitespace-nowrap" style={{ color: hex }}>Shoulder Age {Math.round(scores.musculage)}</span>
            </div>
          </div>
          <div className="flex items-center justify-center gap-4 mt-12 text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5"><span className="inline-block w-3 h-[3px]" style={{ background: hex }} /> Shoulder Age</span>
            <span className="flex items-center gap-1.5"><span className="inline-block w-3 h-[3px] bg-white" /> Your biological age</span>
          </div>
          <p className="text-center text-[14px] text-slate-300 mt-4 leading-relaxed">{scores.interpretation}</p>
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
            { value: `${scores.paaLeftArm}°`,  label: 'PEAK LEFT',  sub: 'Highest left arm raise',  color: '#00E5CC' },
            { value: `${scores.paaRightArm}°`, label: 'PEAK RIGHT', sub: 'Highest right arm raise', color: '#00E5CC' },
            { value: `${scores.symmetryIndex}%`, label: 'SYMMETRY', sub: 'Lower % is better',        color: '#22C55E' },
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
          <p className="font-heading font-bold text-[16px] mb-1" style={{ color: hex }}>{scores.recTitle}</p>
          <p className="text-[14px] text-slate-200 leading-relaxed">{scores.recommendation}</p>
          <p className="text-[13px] text-slate-400 italic leading-relaxed mt-2">
            Measures how high you can raise both arms overhead — a clinical gauge of shoulder flexion
            range and left–right symmetry. Important for everyday reaching, lifting, and posture.
          </p>
          {scores.asymmetryNote ? (
            <p className="text-[13px] text-[#FFB547] leading-relaxed mt-2">{scores.asymmetryNote}</p>
          ) : null}
        </div>

        {/* ── Movement Over Time ── */}
        <div>
          <h2 className="text-[18px] font-bold font-heading mb-3">Movement Over Time</h2>
          <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-3">
            <MovementChart series={series} />
            <div className="flex items-center justify-center gap-5 mt-1 text-[11px] text-slate-400">
              <span className="flex items-center gap-1.5"><span className="inline-block w-3 h-[3px] bg-[#00E5CC]" /> Left Arm</span>
              <span className="flex items-center gap-1.5"><span className="inline-block w-3 h-[3px] bg-[#FFB547]" /> Right Arm</span>
            </div>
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
              <p className="text-[16px] font-bold font-heading">There is room to improve. Start small.</p>
              <p className="text-[13px] text-slate-400 mt-0.5">Try another assessment to build confidence, then come back to this one in a few days.</p>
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

        {/* ── Safety disclaimer ── */}
        <p className="text-[11px] text-slate-600 leading-relaxed">
          Flamingo Shoulder Sunrise is a <strong>wellness assessment</strong>, not a diagnostic tool. Mobility
          Age is a tracking metric, not a medical result. Consult a physician first if unsure.
        </p>

      </div>
    </div>
  );
}
