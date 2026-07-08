'use client';

/**
 * Game component registry — maps each game id to its (GameLayer, ReportView) pair.
 * Dynamic imports keep the heavy MediaPipe bundle out of the initial load.
 * Add an entry here as each Phase B game is ported.
 */

import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import type { GameResult } from '@/lib/game/use-game-store';

export interface GameLayerProps {
  age: number;
  gender: string;
  onComplete: (result: GameResult) => void;
}

export interface ReportViewProps {
  rawData: Record<string, unknown>;
  profile: { age: number; gender: string };
  onPlayAgain: () => void;
}

export interface GameComponents {
  GameLayer: ComponentType<GameLayerProps>;
  ReportView: ComponentType<ReportViewProps>;
}

// BACKUP 2026-07-08: was 15 game entries — Reason: platform scoped to the three active games
// (Fish Tap, Flamingo Shoulder Sunrise, Horse Stance Side Bend); the other 12 were removed along
// with their component folders. Rollback: restore this file + the deleted folders from git history.
export const GAME_COMPONENTS: Record<string, GameComponents> = {
  'fish-tap': {
    GameLayer: dynamic(
      () => import('./fish-tap/game-layer').then(m => ({ default: m.GameLayer })),
      { ssr: false },
    ) as ComponentType<GameLayerProps>,
    ReportView: dynamic(
      () => import('./fish-tap/report-view').then(m => ({ default: m.ReportView })),
      { ssr: false },
    ) as ComponentType<ReportViewProps>,
  },
  'flamingo-shoulder-sunrise': {
    GameLayer: dynamic(
      () => import('./flamingo-shoulder-sunrise/game-layer').then(m => ({ default: m.GameLayer })),
      { ssr: false },
    ) as ComponentType<GameLayerProps>,
    ReportView: dynamic(
      () => import('./flamingo-shoulder-sunrise/report-view').then(m => ({ default: m.ReportView })),
      { ssr: false },
    ) as ComponentType<ReportViewProps>,
  },
  'horse-stance-sidebend': {
    GameLayer: dynamic(
      () => import('./horse-stance-sidebend/game-layer').then(m => ({ default: m.GameLayer })),
      { ssr: false },
    ) as ComponentType<GameLayerProps>,
    ReportView: dynamic(
      () => import('./horse-stance-sidebend/report-view').then(m => ({ default: m.ReportView })),
      { ssr: false },
    ) as ComponentType<ReportViewProps>,
  },
};
