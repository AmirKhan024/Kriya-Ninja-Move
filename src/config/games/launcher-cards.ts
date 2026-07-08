/**
 * Launcher card visual data — badge, description, meta-tags, and SVG icon
 * for each game. Sourced verbatim from index.html.
 * Keyed by game id so the landing page and VISIBLE_GAME_CONFIGS never drift.
 */

export interface LauncherCard {
  badgeLabel: string;
  badgeStyle?: React.CSSProperties;
  cardDescription: string;
  metaTags: readonly [string, string];
  metaTag0Style?: React.CSSProperties;
  /** Raw SVG content (viewBox="0 0 120 120") pasted verbatim from index.html */
  iconSvgContent: string;
}

import type React from 'react';

export const LAUNCHER_CARDS: Record<string, LauncherCard> = {
  'fish-tap': {
    badgeLabel: 'NN6',
    cardDescription: 'Reflex assessment — tap fish as they swim past using your hands',
    metaTags: ['Reflex · Neural Ninja', '30 seconds'],
    iconSvgContent: `
      <ellipse cx="52" cy="60" rx="26" ry="16" fill="none" stroke="#00E5CC" stroke-width="2.5"/>
      <polygon points="78,50 98,60 78,70" fill="none" stroke="#00E5CC" stroke-width="2.5" stroke-linejoin="round"/>
      <circle cx="38" cy="56" r="4" fill="#00E5CC"/>
      <path d="M50 46 Q60 38 68 50" fill="none" stroke="#FFB547" stroke-width="2" stroke-linecap="round"/>
      <line x1="20" y1="20" x2="30" y2="40" stroke="#FFB547" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="24" y1="18" x2="34" y2="38" stroke="#FFB547" stroke-width="2" stroke-linecap="round" opacity="0.5"/>
      <circle cx="32" cy="42" r="3" fill="#FFB547" opacity="0.7"/>
      <circle cx="26" cy="36" r="2" fill="#00E5CC" opacity="0.6"/>
      <circle cx="38" cy="38" r="2" fill="#00E5CC" opacity="0.5"/>
    `,
  },

  'flamingo-shoulder-sunrise': {
    badgeLabel: 'FA6',
    badgeStyle: { background: '#F472B6', color: '#fff' },
    cardDescription: 'Balance & overhead reach — stand on one leg, raise both arms to touch the targets',
    metaTags: ['ROM · Flowfield Arc', '5 reps · 2 legs'],
    metaTag0Style: { background: 'rgba(244,114,182,0.1)', color: '#F472B6', borderColor: 'rgba(244,114,182,0.2)' },
    iconSvgContent: `
      <line x1="60" y1="90" x2="60" y2="112" stroke="#00E5CC" stroke-width="3" stroke-linecap="round"/>
      <line x1="60" y1="90" x2="90" y2="88" stroke="#F472B6" stroke-width="3" stroke-linecap="round"/>
      <ellipse cx="60" cy="72" rx="12" ry="18" fill="none" stroke="#00E5CC" stroke-width="2.5"/>
      <circle cx="60" cy="48" r="10" fill="none" stroke="#00E5CC" stroke-width="2.5"/>
      <line x1="52" y1="66" x2="30" y2="30" stroke="#FFB547" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="68" y1="66" x2="90" y2="30" stroke="#FFB547" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="30" cy="26" r="8" fill="none" stroke="#22C55E" stroke-width="2.5"/>
      <circle cx="30" cy="26" r="3" fill="#22C55E" opacity="0.6"/>
      <circle cx="90" cy="26" r="8" fill="none" stroke="#22C55E" stroke-width="2.5"/>
      <circle cx="90" cy="26" r="3" fill="#22C55E" opacity="0.6"/>
      <line x1="60" y1="8" x2="60" y2="2" stroke="#FFB547" stroke-width="2" stroke-linecap="round" opacity="0.7"/>
      <line x1="48" y1="10" x2="44" y2="5" stroke="#FFB547" stroke-width="1.5" stroke-linecap="round" opacity="0.5"/>
      <line x1="72" y1="10" x2="76" y2="5" stroke="#FFB547" stroke-width="1.5" stroke-linecap="round" opacity="0.5"/>
      <circle cx="60" cy="112" r="5" fill="none" stroke="#FF4D6A" stroke-width="2" opacity="0.7"/>
    `,
  },

  'horse-stance-sidebend': {
    badgeLabel: 'FA8',
    badgeStyle: { background: '#22c55e', color: '#fff' },
    cardDescription: 'Lateral spinal flexion ROM — bend sideways in Ashwa Vadivu horse stance to reach the depth targets',
    metaTags: ['ROM · Flowfield Arc', '6 bends · L/R alt'],
    metaTag0Style: { background: 'rgba(34,197,94,0.1)', color: '#22c55e', borderColor: 'rgba(34,197,94,0.2)' },
    iconSvgContent: `
      <circle cx="60" cy="20" r="8" fill="none" stroke="#00E5CC" stroke-width="2.5"/>
      <line x1="60" y1="28" x2="52" y2="56" stroke="#F472B6" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="36" y1="48" x2="74" y2="42" stroke="#00E5CC" stroke-width="2" stroke-linecap="round"/>
      <line x1="36" y1="48" x2="20" y2="70" stroke="#FFB547" stroke-width="2" stroke-linecap="round"/>
      <line x1="74" y1="42" x2="84" y2="34" stroke="#FFB547" stroke-width="2" stroke-linecap="round"/>
      <line x1="38" y1="56" x2="70" y2="56" stroke="#00E5CC" stroke-width="2" stroke-linecap="round"/>
      <line x1="44" y1="56" x2="28" y2="95" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="66" y1="56" x2="84" y2="95" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="16" cy="70" r="5.5" fill="none" stroke="#22C55E" stroke-width="2" opacity="0.7"/>
      <circle cx="10" cy="88" r="6.5" fill="none" stroke="#22C55E" stroke-width="2.5"/>
      <circle cx="10" cy="88" r="3" fill="#22C55E" opacity="0.7"/>
    `,
  },
};
