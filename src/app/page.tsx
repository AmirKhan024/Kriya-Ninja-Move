/**
 * Landing page — Kriya Move assessment launcher.
 * Driven by VISIBLE_GAME_CONFIGS so the grid and the registry never drift.
 * Card visuals (badge, description, SVG icon, meta-tags) sourced verbatim from index.html.
 */

import Link from 'next/link';
import { VISIBLE_GAME_CONFIGS } from '@/config/games';
import { LAUNCHER_CARDS } from '@/config/games/launcher-cards';

export default function LandingPage() {
  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center px-5 py-10"
      style={{ background: '#0A0E17', fontFamily: 'var(--font-inter), sans-serif' }}
    >
      {/* ── Header ── */}
      <header className="text-center mb-10">
        <h1
          className="font-bold text-white mb-2"
          style={{ fontFamily: 'var(--font-space-grotesk), sans-serif', fontSize: '42px' }}
        >
          Kriya Move
        </h1>
        <p style={{ color: '#A0AEC0', fontSize: '16px' }}>Select an assessment to begin</p>
      </header>

      {/* ── Card grid ── */}
      <div
        className="flex flex-wrap justify-center gap-6 w-full"
        style={{ maxWidth: '1100px' }}
      >
        {VISIBLE_GAME_CONFIGS.map(config => {
          const card = LAUNCHER_CARDS[config.id];
          if (!card) return null;

          return (
            <Link
              key={config.id}
              href={`/app/games/${config.id}`}
              style={{
                flex: '0 1 300px',
                maxWidth: '320px',
                minHeight: '360px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                background: '#131A2B',
                border: '1px solid #1E2A45',
                borderRadius: '12px',
                padding: '28px 24px',
                textAlign: 'center',
                textDecoration: 'none',
                color: '#FFFFFF',
                transition: 'transform 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease',
                position: 'relative',
              }}
              className="activity-card"
            >
              {/* Badge */}
              <div
                style={{
                  display: 'inline-block',
                  background: '#00E5CC',
                  color: '#0A0E17',
                  fontFamily: 'var(--font-space-grotesk), sans-serif',
                  fontWeight: 700,
                  fontSize: '13px',
                  padding: '4px 14px',
                  borderRadius: '20px',
                  letterSpacing: '1px',
                  marginBottom: '16px',
                  ...card.badgeStyle,
                }}
              >
                {card.badgeLabel}
              </div>

              {/* SVG Icon */}
              <div
                style={{
                  height: '100px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: '16px',
                }}
              >
                <svg
                  viewBox="0 0 120 120"
                  width="80"
                  height="80"
                  dangerouslySetInnerHTML={{ __html: card.iconSvgContent }}
                />
              </div>

              {/* Title */}
              <h2
                style={{
                  fontFamily: 'var(--font-space-grotesk), sans-serif',
                  fontSize: '22px',
                  fontWeight: 700,
                  marginBottom: '8px',
                }}
              >
                {config.name}
              </h2>

              {/* Description */}
              <p
                style={{
                  color: '#A0AEC0',
                  fontSize: '14px',
                  marginBottom: '16px',
                  lineHeight: '1.5',
                  flexGrow: 1,
                }}
              >
                {card.cardDescription}
              </p>

              {/* Meta tags */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'center',
                  gap: '10px',
                  flexWrap: 'wrap',
                  marginTop: 'auto',
                  paddingTop: '8px',
                }}
              >
                <span
                  style={{
                    background: 'rgba(0,229,204,0.1)',
                    color: '#00E5CC',
                    fontSize: '12px',
                    fontWeight: 500,
                    padding: '4px 12px',
                    borderRadius: '20px',
                    border: '1px solid rgba(0,229,204,0.2)',
                    ...card.metaTag0Style,
                  }}
                >
                  {card.metaTags[0]}
                </span>
                <span
                  style={{
                    background: 'rgba(0,229,204,0.1)',
                    color: '#00E5CC',
                    fontSize: '12px',
                    fontWeight: 500,
                    padding: '4px 12px',
                    borderRadius: '20px',
                    border: '1px solid rgba(0,229,204,0.2)',
                  }}
                >
                  {card.metaTags[1]}
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
