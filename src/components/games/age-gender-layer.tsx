'use client';

/**
 * AgeGenderLayer — Layer 1 of the game shell.
 * Mirrors Kriya V3 src/components/games/age-gender-layer.tsx exactly.
 *
 * Collects age and gender when we don't already know the user's demographics.
 * Stateless w.r.t. persistence — calls onSubmit with a validated PlayerProfile.
 */
import React, { useState, useCallback } from 'react';
import { ChevronRight } from 'lucide-react';
import type { PlayerProfile } from '@/lib/game/use-game-store';

export interface AgeGenderLayerProps {
  onSubmit: (profile: PlayerProfile) => void;
  gameName: string;
}

const GENDER_OPTIONS: Array<{ value: PlayerProfile['gender']; label: string }> = [
  { value: 'male',   label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'other',  label: 'Other' },
];

export function AgeGenderLayer({ onSubmit, gameName }: AgeGenderLayerProps) {
  const [age, setAge]       = useState('');
  const [gender, setGender] = useState<PlayerProfile['gender'] | null>(null);
  const [errors, setErrors] = useState<{ age?: string; gender?: string }>({});

  const validate = useCallback((): boolean => {
    const newErrors: { age?: string; gender?: string } = {};
    const ageNum = parseInt(age, 10);

    if (!age.trim()) {
      newErrors.age = 'Age is required';
    } else if (isNaN(ageNum) || ageNum < 5 || ageNum > 120) {
      newErrors.age = 'Enter a valid age (5–120)';
    }

    if (!gender) {
      newErrors.gender = 'Please select your gender';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }, [age, gender]);

  const handleSubmit = useCallback(() => {
    if (!validate()) return;
    onSubmit({ age: parseInt(age, 10), gender: gender! });
  }, [validate, onSubmit, age, gender]);

  return (
    <div className="min-h-full flex flex-col items-center justify-center p-4 bg-[#0A0E17]">
      <div className="w-full max-w-[400px] space-y-8">
        {/* Header */}
        <div className="text-center space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-accent-teal font-heading">
            {gameName}
          </p>
          <h1 className="text-2xl font-bold text-slate-50 font-heading">
            Before we begin
          </h1>
          <p className="text-[13px] text-slate-400">
            We need your age and gender to calculate your personalised score.
          </p>
        </div>

        {/* Age input */}
        <div className="space-y-2">
          <label
            htmlFor="age-input"
            className="text-[13px] font-semibold text-slate-300 block"
          >
            Age
          </label>
          <input
            id="age-input"
            type="number"
            inputMode="numeric"
            min={5}
            max={120}
            placeholder="Enter your age"
            value={age}
            onChange={(e) => {
              setAge(e.target.value);
              if (errors.age) setErrors((prev) => ({ ...prev, age: undefined }));
            }}
            className={`
              w-full px-4 py-3 rounded-lg text-[15px] text-slate-50 font-medium
              bg-white/5 border transition-colors outline-none
              placeholder:text-slate-500
              focus:border-accent-teal focus:ring-1 focus:ring-accent-teal/30
              ${errors.age ? 'border-red-500/60' : 'border-white/10'}
            `}
            aria-describedby={errors.age ? 'age-error' : undefined}
          />
          {errors.age && (
            <p id="age-error" className="text-[11px] text-red-400 font-medium">
              {errors.age}
            </p>
          )}
        </div>

        {/* Gender selection */}
        <div className="space-y-3">
          <label className="text-[13px] font-semibold text-slate-300 block">
            Gender
          </label>
          <div className="grid grid-cols-3 gap-3">
            {GENDER_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  setGender(option.value);
                  if (errors.gender) setErrors((prev) => ({ ...prev, gender: undefined }));
                }}
                className={`
                  py-3 rounded-lg text-[13px] font-semibold transition-all duration-200
                  active:scale-[0.97] border
                  ${
                    gender === option.value
                      ? 'bg-accent-teal/[0.12] border-accent-teal/30 text-accent-teal'
                      : 'bg-white/5 border-white/10 text-slate-400 hover:border-white/20'
                  }
                `}
                aria-pressed={gender === option.value}
              >
                {option.label}
              </button>
            ))}
          </div>
          {errors.gender && (
            <p className="text-[11px] text-red-400 font-medium">{errors.gender}</p>
          )}
        </div>

        {/* Submit */}
        <button
          type="button"
          onClick={handleSubmit}
          className="
            w-full py-3.5 rounded-[10px] font-bold text-[15px]
            bg-accent-teal text-[#0A0E17]
            hover:bg-accent-teal-hover active:scale-[0.97]
            transition-all duration-200
            flex items-center justify-center gap-2
            shadow-[0_6px_24px_var(--color-accent-teal-glow)]
          "
        >
          Continue
          <ChevronRight size={18} />
        </button>
      </div>
    </div>
  );
}
