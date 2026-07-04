'use client';

/**
 * Dynamic game route — handles all game ids via /app/games/[gameId].
 * Replaces the static per-game route folders (mirrors Kriya V3 [testId]/page.tsx).
 */

import { useParams } from 'next/navigation';
import Link from 'next/link';
import { getGameConfig } from '@/config/games';
import { GameShell } from '@/components/games/game-shell';

export default function GamePage() {
  const params = useParams<{ gameId: string }>();
  const gameId = params?.gameId ?? '';
  const config = getGameConfig(gameId);

  if (!config) {
    return (
      <div className="min-h-screen bg-[#0A0E17] flex flex-col items-center justify-center gap-6 px-6">
        <div className="text-center space-y-2">
          <p className="text-[11px] text-slate-500 uppercase tracking-widest font-semibold">
            404 — Game Not Found
          </p>
          <h1 className="text-[24px] font-bold text-white font-heading">
            &quot;{gameId}&quot; doesn&apos;t exist
          </h1>
          <p className="text-slate-400 text-[14px]">
            Check the URL or return to the launcher.
          </p>
        </div>
        <Link
          href="/"
          className="px-6 py-3 rounded-lg bg-accent-teal text-[#0A0E17] font-bold text-[14px] hover:bg-accent-teal-hover transition-colors"
        >
          Back to Launcher
        </Link>
      </div>
    );
  }

  return <GameShell config={config} />;
}
