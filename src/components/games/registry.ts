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

export const GAME_COMPONENTS: Record<string, GameComponents> = {
  'cat-stance': {
    GameLayer: dynamic(
      () => import('./cat-stance/game-layer').then(m => ({ default: m.GameLayer })),
      { ssr: false },
    ) as ComponentType<GameLayerProps>,
    ReportView: dynamic(
      () => import('./cat-stance/report-view').then(m => ({ default: m.ReportView })),
      { ssr: false },
    ) as ComponentType<ReportViewProps>,
  },
  'peacock-stance': {
    GameLayer: dynamic(
      () => import('./peacock-stance/game-layer').then(m => ({ default: m.GameLayer })),
      { ssr: false },
    ) as ComponentType<GameLayerProps>,
    ReportView: dynamic(
      () => import('./peacock-stance/report-view').then(m => ({ default: m.ReportView })),
      { ssr: false },
    ) as ComponentType<ReportViewProps>,
  },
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
  // Phase B entries are added below as each game is ported:
  // 'high-kick': { GameLayer: ..., ReportView: ... },
  // 'flamingo-shoulder-sunrise': { GameLayer: ..., ReportView: ... },
  // 'horse-stance-sidebend': { GameLayer: ..., ReportView: ... },
  // 'elephant-stance': { GameLayer: ..., ReportView: ... },
  // 'snake-coil': { GameLayer: ..., ReportView: ... },
  // 'meipayattu-bodywave': { GameLayer: ..., ReportView: ... },
  // 'chuvadukal-footwork': { GameLayer: ..., ReportView: ... },
  // 'snake-strike': { GameLayer: ..., ReportView: ... },
};
