'use client';

/**
 * ReportView — NN6 Fish Tap.
 *
 * REWRITTEN 2026-07-07 to match the production Kriya report design (same as the other games):
 * badge (+ speed tag) → title → mobility-age hero → WHERE YOU STAND → interpretation → How You Did →
 * TAPS / ACCURACY / W3-SUSTAIN cards → Attention box → Reflex-by-Wave breakdown → Retake/Home →
 * NEXT ACTION. Mobility Age is now capped in scoring.ts to [0.6×, 1.5×] age.
 *
 * BACKUP: previous layout (reflex-age card + window breakdown + scoring-pipeline list + Play Again)
 * lives in git history. Rollback: restore the prior report-view.tsx.
 */

import React, { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { RotateCcw, Home, ArrowRight, AlertTriangle, Check } from 'lucide-react';
import { calculateScores } from '@/games/fish-tap/scoring';
import type { RawGameData } from '@/games/fish-tap/types';

interface ReportViewProps {
  rawData: Record<string, unknown>;
  profile: { age: number; gender: string };
  onPlayAgain: () => void;
}

function band(ageDiff: number): { hex: string } {
  if (ageDiff <= 0)  return { hex: '#22C55E' };
  if (ageDiff <= 5)  return { hex: '#00E5CC' };
  if (ageDiff <= 15) return { hex: '#FFB547' };
  return { hex: '#FF4D6A' };
}

export function ReportView({ rawData: rawDataRec, profile, onPlayAgain }: ReportViewProps) {
  const router  = useRouter();
  const rawData = rawDataRec as unknown as RawGameData;

  const scores = useMemo(
    () => calculateScores(rawData, profile.age),
    [rawData, profile.age],
  );

  const { hex }     = band(scores.ageDiff);
  const durationSec = Math.round(rawData.elapsed || 0) || 30;
  const level       = rawData.level ?? 4;

  const hits     = rawData.hits ?? 0;
  const misses   = rawData.misses ?? 0;
  const totalFish = hits + misses;
  const accuracy = totalFish > 0 ? Math.round((hits / totalFish) * 100) : 0;

  const waves = [
    { label: 'Wave 1', caught: rawData.w1Taps ?? 0, presented: rawData.spawnedW1 ?? 0 },
    { label: 'Wave 2', caught: rawData.w2Taps ?? 0, presented: rawData.spawnedW2 ?? 0 },
    { label: 'Wave 3', caught: rawData.w3Taps ?? 0, presented: rawData.spawnedW3 ?? 0 },
  ];

  // WHERE YOU STAND scale — musculage is capped to ≤1.5× age.
  const minAge = Math.floor(profile.age * 0.5);
  const maxAge = Math.ceil(profile.age * 1.6);
  const range  = Math.max(1, maxAge - minAge);
  const pos    = (v: number) => ((Math.max(minAge, Math.min(maxAge, v)) - minAge) / range) * 100;

  const wentWell: string[] = ['Completed the assessment', 'Movement detected end-to-end'];
  if (accuracy >= 70)      wentWell.push('Sharp, accurate taps');
  if (scores.sri >= 50)    wentWell.push('Held your speed in the fast wave');
  if (hits >= 20)          wentWell.push('Great volume of catches');

  const focusNext: string[] = [];
  if (accuracy < 80)       focusNext.push('Sharpen reaction time — anticipate the fish');
  if (scores.sri < 50)     focusNext.push('Keep pace when the fish speed up');
  focusNext.push('Keep both hands up and in frame');
  focusNext.push('Track your progress over time');
  focusNext.push('Try the next speed level when ready');

  return (
    <div className="min-h-full bg-[#0A0E17] text-slate-50 overflow-y-auto">
      <div className="max-w-[560px] mx-auto px-4 py-8 space-y-6">

        {/* ── Header ── */}
        <div className="text-center space-y-2">
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <span className="inline-block text-[12px] font-semibold text-[#00E5CC] border border-[#00E5CC]/40 rounded-full px-3 py-1 font-heading">
              NN6 · Reflex
            </span>
            <span className="inline-block text-[12px] font-semibold text-[#FFB547] border border-[#FFB547]/40 rounded-full px-3 py-1 font-heading">
              Speed L{level} · {level}×
            </span>
          </div>
          <h1 className="text-[26px] font-bold font-heading leading-tight">Fish Tap — Assessment Report</h1>
          <p className="text-[13px] text-slate-400">Age: {profile.age} · Duration: {durationSec}s</p>
        </div>

        {/* ── Mobility-age hero ── */}
        <div className="text-center py-2">
          <p className="font-heading font-black tabular-nums leading-none"
            style={{ fontSize: '84px', color: hex, textShadow: `0 0 40px ${hex}55` }}>
            {scores.musculage}
          </p>
          <p className="text-[15px] text-slate-300 mt-1">Your Reflex Age</p>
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
              <span className="text-[11px] mt-1 font-semibold whitespace-nowrap" style={{ color: hex }}>Reflex Age {scores.musculage}</span>
            </div>
          </div>
          <div className="flex items-center justify-center gap-4 mt-12 text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5"><span className="inline-block w-3 h-[3px]" style={{ background: hex }} /> Reflex Age</span>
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
            { value: `${hits}`,          label: 'TAPS',       sub: 'Fish caught',       color: '#00E5CC' },
            { value: `${accuracy}%`,     label: 'ACCURACY',   sub: 'Caught vs missed',  color: accuracy >= 70 ? '#22C55E' : '#FFB547' },
            { value: `${Math.round(scores.sri)}%`, label: 'FAST-WAVE', sub: 'Wave 3 sustain', color: scores.sri >= 50 ? '#22C55E' : '#FFB547' },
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
            Measures how quickly and accurately you react to moving targets — a gauge of hand-eye
            reaction speed. You played at speed level {level} ({level}× base).
          </p>
        </div>

        {/* ── Reflex by Wave ── */}
        <div>
          <h2 className="text-[18px] font-bold font-heading mb-3">Reflex by Wave</h2>
          <div className="bg-white/[0.04] border border-white/[0.07] rounded-xl p-4 space-y-3">
            {waves.map(w => {
              const rate = w.presented > 0 ? Math.round((w.caught / w.presented) * 100) : 0;
              return (
                <div key={w.label}>
                  <div className="flex justify-between text-[13px] mb-1">
                    <span className="text-slate-300 font-medium">{w.label}</span>
                    <span className="text-slate-400 tabular-nums">{w.caught}/{w.presented} caught · {rate}%</span>
                  </div>
                  <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${rate}%`, background: hex }} />
                  </div>
                </div>
              );
            })}
            <p className="text-[11px] text-slate-500 leading-relaxed">Fish move faster each wave — a higher Wave-3 rate means you held your speed under pressure.</p>
          </div>
        </div>

        {/* ── Primary actions ── */}
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={onPlayAgain}
            className="py-3.5 rounded-xl font-bold text-[15px] border border-[#00E5CC] text-[#00E5CC] hover:bg-[#00E5CC]/10 transition-colors flex items-center justify-center gap-2">
            <RotateCcw size={17} /> Play Again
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
              <p className="text-[16px] font-bold font-heading">Level up your reflexes.</p>
              <p className="text-[13px] text-slate-400 mt-0.5">Comfortable at level {level}? Try a faster level, or another assessment.</p>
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
          Fish Tap is a <strong>wellness assessment</strong>, not a medical diagnosis. Reflex Age is a
          tracking metric, not a clinical result. Stop if you feel discomfort during rapid movements.
        </p>

      </div>
    </div>
  );
}
