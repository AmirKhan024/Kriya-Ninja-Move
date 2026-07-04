/**
 * Master game registry — all 11 Kriya Move assessments.
 * Add each config here as Phase B games are ported.
 * Order matches the index.html launcher order (sortOrder field).
 */

import { catStanceConfig } from './cat-stance.config';
import { peacockStanceConfig } from './peacock-stance.config';
import { fishTapConfig } from './fish-tap.config';
import { flamingoShoulderSunriseConfig } from './flamingo-shoulder-sunrise.config';
import { highKickConfig } from './high-kick.config';
import { horseStanceSidebendConfig } from './horse-stance-sidebend.config';
import { elephantStanceConfig } from './elephant-stance.config';
import { chuvadukalFootworkConfig } from './chuvadukal-footwork.config';
import { snakeStrikeConfig } from './snake-strike.config';
import { meipayattuBodywaveConfig } from './meipayattu-bodywave.config';
import { snakeCoilConfig } from './snake-coil.config';
import { ankleRockerConfig } from './ankle-rocker.config';
import { standingHipOpenerConfig } from './standing-hip-opener.config';
import { reachAndRiseConfig } from './reach-and-rise.config';
import { crossBodyReachConfig } from './cross-body-reach.config';
import type { GameConfig } from './types';

export type { GameConfig };
export * from './types';

// All registered game configs — add each new game here when its config is created.
export const ALL_GAME_CONFIGS: GameConfig[] = [
  catStanceConfig,
  peacockStanceConfig,
  fishTapConfig,
  flamingoShoulderSunriseConfig,
  highKickConfig,
  horseStanceSidebendConfig,
  elephantStanceConfig,
  chuvadukalFootworkConfig,
  snakeStrikeConfig,
  meipayattuBodywaveConfig,
  snakeCoilConfig,
  ankleRockerConfig,
  standingHipOpenerConfig,
  reachAndRiseConfig,
  crossBodyReachConfig,
];

export function getGameConfig(id: string): GameConfig | undefined {
  return ALL_GAME_CONFIGS.find(c => c.id === id);
}

export const VISIBLE_GAME_CONFIGS: GameConfig[] = ALL_GAME_CONFIGS
  .filter(c => c.isVisible !== false)
  .sort((a, b) => a.sortOrder - b.sortOrder);
