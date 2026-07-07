'use client';

/**
 * GameShell — layer orchestrator for all Kriya Move games.
 * Mirrors Kriya V3 GameShell starting-step flow (v5 UX):
 *   age_gender → basic_info → instructions → (detailed_instructions) → playing → complete (inline report)
 *
 * Game-agnostic: resolves GameLayer and ReportView from GAME_COMPONENTS
 * registry keyed by config.id. No hard-coded per-game imports.
 *
 * NOTE: Ninja has NO separate calibration layer — each game's GameLayer runs
 * its own init → loading → calib → playing internally. So every "start" CTA
 * on the instruction screens advances straight to the `playing` layer.
 *
 * The shell does NOT make session API calls — it drives the Zustand store
 * directly and renders the appropriate layer for each state.
 */

import React from 'react';
import { useGameStore, type PlayerProfile, type GameResult } from '@/lib/game/use-game-store';
import type { GameConfig } from '@/config/games/types';
import { AgeGenderLayer } from './age-gender-layer';
import { BasicInfoLayer } from './basic-info-layer';
import { InstructionsLayer } from './instructions-layer';
import { InstructionsLayerV2 } from './instructions-layer-v2';
import { DetailedInstructionsLayer } from './detailed-instructions-layer';
import { GAME_COMPONENTS } from './registry';

interface GameShellProps {
  config: GameConfig;
}

export function GameShell({ config }: GameShellProps) {
  const {
    currentLayer,
    playerProfile,
    gameResult,
    startGame,
    goToLayer,
    setPlayerProfile,
    setGameResult,
    reset,
  } = useGameStore();

  // Boot the store on first render if idle
  React.useEffect(() => {
    if (currentLayer === 'idle') {
      startGame(config);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Resolve per-game components from registry
  const components = GAME_COMPONENTS[config.id];
  const { GameLayer, ReportView } = components ?? {};

  // ── Layer 1: age/gender collection ─────────────────────────────────────────
  if (currentLayer === 'age_gender') {
    return (
      <div className="min-h-screen bg-[#0A0E17]">
        <AgeGenderLayer
          gameName={config.name}
          onSubmit={(profile: PlayerProfile) => {
            setPlayerProfile(profile);
            goToLayer(config.basicInfo ? 'basic_info' : 'instructions');
          }}
        />
      </div>
    );
  }

  // ── Layer 2a: basic info (v5 intro) ─────────────────────────────────────────
  if (currentLayer === 'basic_info' && config.basicInfo) {
    return (
      <div className="min-h-screen bg-[#0A0E17]">
        <BasicInfoLayer
          info={config.basicInfo}
          gameName={config.name}
          onContinue={() => goToLayer('instructions')}
          onBack={() => goToLayer('age_gender')}
        />
      </div>
    );
  }

  // ── Layer 2b: instructions ───────────────────────────────────────────────────
  // v5 UX: if the config provides `swipeSlides`, use the image-first carousel
  // (InstructionsLayerV2). Otherwise fall back to the legacy text list so games
  // that haven't been migrated keep working.
  if (currentLayer === 'instructions' || currentLayer === 'basic_info') {
    if (config.swipeSlides && config.swipeSlides.length > 0) {
      return (
        <div className="min-h-screen bg-[#0A0E17]">
          <InstructionsLayerV2
            slides={config.swipeSlides}
            gameName={config.name}
            hasDetailedInstructions={Boolean(config.detailedInstructions)}
            onStartCalibration={() => goToLayer('playing')}
            onOpenDetailed={() => goToLayer('detailed_instructions')}
            onBack={() => goToLayer(config.basicInfo ? 'basic_info' : 'age_gender')}
          />
        </div>
      );
    }

    // Legacy fallback — text list for games without v5 content
    return (
      <div className="min-h-screen bg-[#0A0E17]">
        <InstructionsLayer
          gameName={config.name}
          slides={config.instructions}
          detailedInstructions={config.detailedInstructions}
          onComplete={() => goToLayer('playing')}
          onBack={() => goToLayer(config.basicInfo ? 'basic_info' : 'age_gender')}
        />
      </div>
    );
  }

  // ── Layer 2c: detailed instructions (opt-in) ─────────────────────────────────
  if (currentLayer === 'detailed_instructions' && config.detailedInstructions) {
    return (
      <div className="min-h-screen bg-[#0A0E17]">
        <DetailedInstructionsLayer
          content={config.detailedInstructions}
          onUnderstand={() => goToLayer('playing')}
          onBack={() => goToLayer('instructions')}
        />
      </div>
    );
  }

  // ── Layer 3: playing (calibration + activity, handled inside GameLayer) ─────
  if (currentLayer === 'playing' || currentLayer === 'calibration') {
    const profile = playerProfile ?? { age: 35, gender: 'other' as const };

    if (!GameLayer) {
      return (
        <div className="min-h-screen bg-[#0A0E17] flex items-center justify-center">
          <p className="text-red-400 text-[14px]">Game &quot;{config.id}&quot; not found in registry.</p>
        </div>
      );
    }

    return (
      <GameLayer
        age={profile.age}
        gender={profile.gender}
        onComplete={(result: GameResult) => {
          setGameResult(result);
        }}
      />
    );
  }

  // ── Layer 4: complete / report ───────────────────────────────────────────────
  if (currentLayer === 'complete' || currentLayer === 'report') {
    const profile = playerProfile ?? { age: 35, gender: 'other' as const };
    const rawData = gameResult?.rawData;

    if (!rawData || !ReportView) {
      return (
        <div className="min-h-screen bg-[#0A0E17] flex items-center justify-center p-6">
          <div className="text-center space-y-4">
            <p className="text-slate-400">Assessment complete.</p>
            <button
              type="button"
              onClick={() => { reset(); startGame(config); }}
              className="px-6 py-3 rounded-lg bg-accent-teal text-[#0A0E17] font-bold"
            >
              Play Again
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-[#0A0E17]">
        <ReportView
          rawData={rawData}
          profile={{ age: profile.age, gender: profile.gender }}
          onPlayAgain={() => {
            reset();
            startGame(config, profile);
          }}
        />
      </div>
    );
  }

  // ── Fallback: idle or unknown ─────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[#0A0E17] flex items-center justify-center">
      <div className="space-y-3 text-center">
        <p className="text-slate-400 text-[14px]">Loading {config.name}…</p>
      </div>
    </div>
  );
}
