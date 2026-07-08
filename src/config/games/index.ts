/**
 * Master game registry — the three active Kriya Move assessments.
 * BACKUP 2026-07-08: was 15 configs (all Kriya Move games) — Reason: scoped the platform down to
 * the three finished/fixed games (Fish Tap, Flamingo Shoulder Sunrise, Horse Stance Side Bend);
 * the other 12 games + all vanilla root copies were removed. Rollback: restore this file and the
 * deleted src/games, src/components/games, and src/config/games/*.config.ts folders from git history.
 */

import { fishTapConfig } from './fish-tap.config';
import { flamingoShoulderSunriseConfig } from './flamingo-shoulder-sunrise.config';
import { horseStanceSidebendConfig } from './horse-stance-sidebend.config';
import type { GameConfig } from './types';

export type { GameConfig };
export * from './types';

// All registered game configs — add each new game here when its config is created.
export const ALL_GAME_CONFIGS: GameConfig[] = [
  fishTapConfig,
  flamingoShoulderSunriseConfig,
  horseStanceSidebendConfig,
];

export function getGameConfig(id: string): GameConfig | undefined {
  return ALL_GAME_CONFIGS.find(c => c.id === id);
}

export const VISIBLE_GAME_CONFIGS: GameConfig[] = ALL_GAME_CONFIGS
  .filter(c => c.isVisible !== false)
  .sort((a, b) => a.sortOrder - b.sortOrder);
