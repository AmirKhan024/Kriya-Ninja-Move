/**
 * Zustand store managing the game state machine.
 * Mirrors Kriya V3 src/lib/game/use-game-store.ts exactly.
 *
 * States:
 *   idle → age_gender → instructions → calibration → playing → complete → report
 */
import { create } from 'zustand';
import type { GameConfig } from '@/config/games/types';

export type GameLayer =
  | 'idle'
  | 'age_gender'
  | 'basic_info'
  | 'instructions'
  | 'detailed_instructions'
  | 'calibration'
  | 'playing'
  | 'complete'
  | 'report';

export interface PlayerProfile {
  age: number;
  gender: 'male' | 'female' | 'other';
}

export interface GameResult {
  rawScore: number;
  duration: number;
  rawData: Record<string, unknown>;
}

interface GameState {
  gameConfig: GameConfig | null;
  currentLayer: GameLayer;
  playerProfile: PlayerProfile | null;
  gameResult: GameResult | null;
  error: string | null;

  startGame: (config: GameConfig, existingProfile?: PlayerProfile | null) => void;
  nextLayer: () => void;
  goToLayer: (layer: GameLayer) => void;
  setPlayerProfile: (profile: PlayerProfile) => void;
  setGameResult: (result: GameResult) => void;
  setError: (error: string) => void;
  reset: () => void;
}

const LAYER_ORDER: GameLayer[] = [
  'idle',
  'age_gender',
  'basic_info',
  'instructions',
  'calibration',
  'playing',
  'complete',
  'report',
];

function getNextLayer(current: GameLayer): GameLayer {
  const idx = LAYER_ORDER.indexOf(current);
  if (idx === -1 || idx >= LAYER_ORDER.length - 1) return 'report';
  return LAYER_ORDER[idx + 1];
}

export const useGameStore = create<GameState>()((set, get) => ({
  gameConfig: null,
  currentLayer: 'idle',
  playerProfile: null,
  gameResult: null,
  error: null,

  startGame: (config, existingProfile) => {
    const skipAgeGender =
      existingProfile != null &&
      existingProfile.age > 0 &&
      existingProfile.gender != null;

    const firstContentLayer: GameLayer = config.basicInfo ? 'basic_info' : 'instructions';

    set({
      gameConfig: config,
      currentLayer: skipAgeGender ? firstContentLayer : 'age_gender',
      playerProfile: existingProfile ?? null,
      gameResult: null,
      error: null,
    });
  },

  nextLayer: () => {
    const { currentLayer } = get();
    const next = getNextLayer(currentLayer);
    set({ currentLayer: next });
  },

  goToLayer: (layer) => {
    set({ currentLayer: layer });
  },

  setPlayerProfile: (profile) => {
    set({ playerProfile: profile });
  },

  setGameResult: (result) => {
    set({ gameResult: result, currentLayer: 'complete' });
  },

  setError: (error) => {
    set({ error });
  },

  reset: () => {
    set({
      gameConfig: null,
      currentLayer: 'idle',
      playerProfile: null,
      gameResult: null,
      error: null,
    });
  },
}));
