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

  'high-kick': {
    badgeLabel: 'FA7',
    badgeStyle: { background: '#22c55e', color: '#fff' },
    cardDescription: 'Hip-flexion ROM — kick one leg overhead to burst the orb ladder at waist, chest, shoulder, and head',
    metaTags: ['ROM · Flowfield Arc', '3 reps · 2 legs'],
    metaTag0Style: { background: 'rgba(34,197,94,0.1)', color: '#22c55e', borderColor: 'rgba(34,197,94,0.2)' },
    iconSvgContent: `
      <line x1="52" y1="85" x2="52" y2="108" stroke="#00E5CC" stroke-width="3" stroke-linecap="round"/>
      <ellipse cx="52" cy="68" rx="9" ry="14" fill="none" stroke="#00E5CC" stroke-width="2.5"/>
      <circle cx="52" cy="48" r="9" fill="none" stroke="#00E5CC" stroke-width="2.5"/>
      <line x1="45" y1="63" x2="35" y2="73" stroke="#FFB547" stroke-width="2" stroke-linecap="round"/>
      <line x1="59" y1="63" x2="69" y2="73" stroke="#FFB547" stroke-width="2" stroke-linecap="round"/>
      <line x1="52" y1="85" x2="52" y2="30" stroke="#F472B6" stroke-width="3" stroke-linecap="round"/>
      <line x1="46" y1="30" x2="58" y2="30" stroke="#F472B6" stroke-width="2" stroke-linecap="round"/>
      <circle cx="88" cy="80" r="5" fill="none" stroke="#22C55E" stroke-width="2" opacity="0.5"/>
      <circle cx="88" cy="64" r="5.5" fill="none" stroke="#22C55E" stroke-width="2" opacity="0.7"/>
      <circle cx="88" cy="50" r="6.5" fill="none" stroke="#22C55E" stroke-width="2" opacity="0.85"/>
      <circle cx="88" cy="36" r="7.5" fill="none" stroke="#22C55E" stroke-width="2.5"/>
      <circle cx="88" cy="36" r="3" fill="#22C55E" opacity="0.7"/>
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

  'elephant-stance': {
    badgeLabel: 'KS4',
    badgeStyle: { background: '#0ea5e9', color: '#fff' },
    cardDescription: 'Wide squat compound ROM — burst 3 balls per cycle across 3 hold-cycles, knees out, heels down',
    metaTags: ['ROM · Gaja Vadivu', '3 balls · 3 cycles'],
    metaTag0Style: { background: 'rgba(14,165,233,0.1)', color: '#0ea5e9', borderColor: 'rgba(14,165,233,0.2)' },
    iconSvgContent: `
      <circle cx="60" cy="18" r="9" fill="none" stroke="#00E5CC" stroke-width="2.5"/>
      <line x1="60" y1="27" x2="60" y2="54" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="60" y1="39" x2="34" y2="50" stroke="#FFB547" stroke-width="2" stroke-linecap="round"/>
      <line x1="60" y1="39" x2="86" y2="50" stroke="#FFB547" stroke-width="2" stroke-linecap="round"/>
      <line x1="60" y1="54" x2="34" y2="74" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="60" y1="54" x2="86" y2="74" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="34" y1="74" x2="22" y2="100" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="86" y1="74" x2="98" y2="100" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="14" y1="100" x2="30" y2="100" stroke="#00E5CC" stroke-width="2" stroke-linecap="round"/>
      <line x1="90" y1="100" x2="106" y2="100" stroke="#00E5CC" stroke-width="2" stroke-linecap="round"/>
      <circle cx="30" cy="74" r="7" fill="none" stroke="#22C55E" stroke-width="2"/>
      <circle cx="30" cy="74" r="3" fill="#22C55E" opacity="0.7"/>
      <circle cx="90" cy="74" r="7" fill="none" stroke="#22C55E" stroke-width="2"/>
      <circle cx="90" cy="74" r="3" fill="#22C55E" opacity="0.7"/>
      <circle cx="60" cy="66" r="9" fill="none" stroke="#22C55E" stroke-width="2.5"/>
      <circle cx="60" cy="66" r="4" fill="#22C55E" opacity="0.8"/>
    `,
  },

  'chuvadukal-footwork': {
    badgeLabel: 'NN7',
    badgeStyle: { background: '#10b981', color: '#fff' },
    cardDescription: 'Step on green floor targets before the ring closes — avoid red traps. Tempo rises through three tiers',
    metaTags: ['Step Patterns · Neural Ninja', '24 targets · 3 tiers'],
    metaTag0Style: { background: 'rgba(16,185,129,0.1)', color: '#10b981', borderColor: 'rgba(16,185,129,0.2)' },
    iconSvgContent: `
      <ellipse cx="60" cy="52" rx="10" ry="16" fill="none" stroke="#00E5CC" stroke-width="2.5"/>
      <circle cx="60" cy="28" r="10" fill="none" stroke="#00E5CC" stroke-width="2.5"/>
      <line x1="52" y1="46" x2="38" y2="58" stroke="#FFB547" stroke-width="2" stroke-linecap="round"/>
      <line x1="68" y1="46" x2="82" y2="58" stroke="#FFB547" stroke-width="2" stroke-linecap="round"/>
      <line x1="56" y1="68" x2="48" y2="95" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="64" y1="68" x2="72" y2="95" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="40" y1="95" x2="56" y2="95" stroke="#00E5CC" stroke-width="2" stroke-linecap="round"/>
      <line x1="64" y1="95" x2="80" y2="95" stroke="#00E5CC" stroke-width="2" stroke-linecap="round"/>
      <circle cx="22" cy="100" r="9" fill="none" stroke="#22C55E" stroke-width="2.5"/>
      <circle cx="22" cy="100" r="3.5" fill="#22C55E" opacity="0.7"/>
      <circle cx="98" cy="100" r="9" fill="none" stroke="#22C55E" stroke-width="2.5"/>
      <circle cx="98" cy="100" r="3.5" fill="#22C55E" opacity="0.7"/>
      <circle cx="60" cy="112" r="7" fill="none" stroke="#22C55E" stroke-width="2"/>
      <circle cx="98" cy="78" r="7" fill="none" stroke="#ef4444" stroke-width="2" opacity="0.7" stroke-dasharray="4 3"/>
      <circle cx="22" cy="100" r="13" fill="none" stroke="#22C55E" stroke-width="1.5" opacity="0.35" stroke-dasharray="20 60"/>
    `,
  },

  'snake-strike': {
    badgeLabel: 'NN8',
    badgeStyle: { background: '#d97706', color: '#fff' },
    cardDescription: 'Strike reflex — burst 18 green targets from a low coil stance, recoiling between each hit. Tiers accelerate from Coil to Venom',
    metaTags: ['Strike Reflex · Neural Ninja', '18 targets · 3 tiers'],
    metaTag0Style: { background: 'rgba(217,119,6,0.1)', color: '#d97706', borderColor: 'rgba(217,119,6,0.2)' },
    iconSvgContent: `
      <line x1="16" y1="100" x2="24" y2="72" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="104" y1="96" x2="94" y2="70" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="36" y1="62" x2="84" y2="62" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="36" y1="62" x2="24" y2="72" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="84" y1="62" x2="94" y2="70" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="60" y1="62" x2="60" y2="38" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="60" cy="28" r="10" fill="none" stroke="#00E5CC" stroke-width="2.5"/>
      <line x1="54" y1="46" x2="38" y2="56" stroke="#FFB547" stroke-width="2" stroke-linecap="round"/>
      <line x1="66" y1="46" x2="98" y2="28" stroke="#F472B6" stroke-width="3" stroke-linecap="round"/>
      <circle cx="106" cy="24" r="8" fill="none" stroke="#22C55E" stroke-width="2.5"/>
      <circle cx="106" cy="24" r="3.5" fill="#22C55E" opacity="0.7"/>
      <circle cx="18" cy="54" r="5" fill="none" stroke="#FF4D6A" stroke-width="1.5" stroke-dasharray="3 2" opacity="0.75"/>
      <line x1="15" y1="51" x2="21" y2="57" stroke="#FF4D6A" stroke-width="1.5" stroke-linecap="round" opacity="0.75"/>
      <line x1="21" y1="51" x2="15" y2="57" stroke="#FF4D6A" stroke-width="1.5" stroke-linecap="round" opacity="0.75"/>
    `,
  },

  'meipayattu-bodywave': {
    badgeLabel: 'KS5',
    badgeStyle: { background: '#0d9488', color: '#fff' },
    cardDescription: 'Body wave flow — sweep both hands through 5 zones in order across 3 waves; smoothness + sequencing scored',
    metaTags: ['Body Wave · Kinetic Sculptor', '3 waves · 5 zones'],
    metaTag0Style: { background: 'rgba(13,148,136,0.1)', color: '#0d9488', borderColor: 'rgba(13,148,136,0.25)' },
    iconSvgContent: `
      <ellipse cx="60" cy="68" rx="9" ry="14" fill="none" stroke="#00E5CC" stroke-width="2.5"/>
      <circle cx="60" cy="46" r="9" fill="none" stroke="#00E5CC" stroke-width="2.5"/>
      <line x1="55" y1="82" x2="50" y2="104" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="65" y1="82" x2="70" y2="104" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="53" y1="62" x2="34" y2="30" stroke="#FFB547" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="67" y1="62" x2="86" y2="30" stroke="#FFB547" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="98" cy="96" r="5" fill="none" stroke="#22C55E" stroke-width="1.8" opacity="0.4"/>
      <circle cx="98" cy="80" r="5" fill="none" stroke="#22C55E" stroke-width="1.8" opacity="0.55"/>
      <circle cx="98" cy="63" r="5.5" fill="none" stroke="#22C55E" stroke-width="2" opacity="0.72"/>
      <circle cx="98" cy="47" r="6" fill="none" stroke="#22C55E" stroke-width="2" opacity="0.88"/>
      <circle cx="98" cy="31" r="7" fill="none" stroke="#22C55E" stroke-width="2.5"/>
      <circle cx="98" cy="31" r="2.8" fill="#22C55E" opacity="0.8"/>
      <line x1="98" y1="38" x2="98" y2="100" stroke="#22C55E" stroke-width="1" stroke-dasharray="3 3" opacity="0.35"/>
    `,
  },

  'snake-coil': {
    badgeLabel: 'KS6',
    badgeStyle: { background: '#0e7490', color: '#fff' },
    cardDescription: 'Thoracic rotation — coil your spine to reach alternating L/R targets while keeping hips square',
    metaTags: ['Spinal Coil · KS6', '12 reps · alternating'],
    metaTag0Style: { background: 'rgba(14,116,144,0.12)', color: '#0e7490', borderColor: 'rgba(14,116,144,0.25)' },
    iconSvgContent: `
      <circle cx="60" cy="20" r="9" fill="none" stroke="#00E5CC" stroke-width="2.5"/>
      <line x1="60" y1="29" x2="60" y2="60" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="38" y1="60" x2="82" y2="60" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="38" y1="60" x2="26" y2="96" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="82" y1="60" x2="94" y2="96" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="60" y1="44" x2="16" y2="50" stroke="#00E5CC" stroke-width="2" stroke-linecap="round"/>
      <line x1="60" y1="44" x2="86" y2="50" stroke="#A0AEC0" stroke-width="2" stroke-linecap="round" opacity="0.4"/>
      <circle cx="10" cy="48" r="8" fill="none" stroke="#00E5CC" stroke-width="2"/>
      <circle cx="10" cy="48" r="3" fill="#00E5CC" opacity="0.8"/>
      <path d="M 54 44 Q 44 36 60 32 Q 76 28 68 44" fill="none" stroke="#22C55E" stroke-width="1.8" stroke-dasharray="3 2" opacity="0.7"/>
      <circle cx="110" cy="48" r="8" fill="none" stroke="#22C55E" stroke-width="1.5" opacity="0.3"/>
      <line x1="14" y1="104" x2="106" y2="104" stroke="#1E2A45" stroke-width="1" opacity="0.5"/>
    `,
  },

  'peacock-stance': {
    badgeLabel: 'BB6',
    badgeStyle: { background: '#a855f7', color: '#fff' },
    cardDescription: 'Balance on one leg with arms spread — hit 3 green balls per rep, avoid the red',
    metaTags: ['Balance · Mayura Vadivu', '3 reps · 2 legs'],
    metaTag0Style: { background: 'rgba(168,85,247,0.1)', color: '#a855f7', borderColor: 'rgba(168,85,247,0.2)' },
    iconSvgContent: `
      <line x1="60" y1="88" x2="60" y2="112" stroke="#00ffff" stroke-width="3" stroke-linecap="round"/>
      <line x1="60" y1="88" x2="88" y2="82" stroke="#a855f7" stroke-width="3" stroke-linecap="round"/>
      <line x1="60" y1="52" x2="60" y2="88" stroke="#00ffff" stroke-width="3" stroke-linecap="round"/>
      <circle cx="60" cy="42" r="10" fill="none" stroke="#00ffff" stroke-width="2.5"/>
      <line x1="60" y1="66" x2="24" y2="58" stroke="#f59e0b" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="60" y1="66" x2="96" y2="58" stroke="#f59e0b" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="20" cy="57" r="8" fill="none" stroke="#22c55e" stroke-width="2.5"/>
      <circle cx="20" cy="57" r="3" fill="#22c55e" opacity="0.7"/>
      <circle cx="100" cy="57" r="8" fill="none" stroke="#22c55e" stroke-width="2.5"/>
      <circle cx="100" cy="57" r="3" fill="#22c55e" opacity="0.7"/>
      <circle cx="60" cy="26" r="8" fill="none" stroke="#22c55e" stroke-width="2.5"/>
      <circle cx="60" cy="26" r="3" fill="#22c55e" opacity="0.7"/>
      <circle cx="88" cy="112" r="5" fill="none" stroke="#ef4444" stroke-width="2" opacity="0.7"/>
    `,
  },

  'ankle-rocker': {
    badgeLabel: 'KS7',
    badgeStyle: { background: '#00E5CC', color: '#0A0E17' },
    cardDescription: 'Ankle mobility — rise onto your toes and rock back onto your heels',
    metaTags: ['Mobility · Kinetic Sculptor', 'Up to 20 raises'],
    metaTag0Style: { background: 'rgba(0,229,204,0.1)', color: '#00E5CC', borderColor: 'rgba(0,229,204,0.2)' },
    iconSvgContent: `
      <path d="M30 82 Q30 62 50 60 L80 58 Q92 58 92 70 L92 78" fill="none" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="30" y1="82" x2="92" y2="82" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M40 82 Q40 90 34 96" fill="none" stroke="#FFB547" stroke-width="2" stroke-linecap="round"/>
      <path d="M82 82 Q82 90 88 96" fill="none" stroke="#FFB547" stroke-width="2" stroke-linecap="round"/>
      <line x1="48" y1="46" x2="52" y2="58" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M44 40 Q56 34 64 44" fill="none" stroke="#FFB547" stroke-width="2" stroke-linecap="round"/>
      <circle cx="80" cy="58" r="3" fill="#22C55E"/>
    `,
  },

  'standing-hip-opener': {
    badgeLabel: 'KS8',
    badgeStyle: { background: '#00E5CC', color: '#0A0E17' },
    cardDescription: 'Hip abduction — lift each leg out to the side, one at a time',
    metaTags: ['Mobility · Kinetic Sculptor', 'Up to 20 raises'],
    metaTag0Style: { background: 'rgba(0,229,204,0.1)', color: '#00E5CC', borderColor: 'rgba(0,229,204,0.2)' },
    iconSvgContent: `
      <circle cx="52" cy="30" r="9" fill="none" stroke="#00E5CC" stroke-width="2.5"/>
      <line x1="52" y1="39" x2="52" y2="70" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="52" y1="46" x2="36" y2="58" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="52" y1="46" x2="68" y2="58" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="52" y1="70" x2="52" y2="100" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="52" y1="70" x2="90" y2="82" stroke="#FFB547" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="90" cy="82" r="4" fill="#FFB547"/>
      <line x1="30" y1="100" x2="74" y2="100" stroke="#1E2A45" stroke-width="2" stroke-linecap="round" opacity="0.5"/>
    `,
  },

  'reach-and-rise': {
    badgeLabel: 'KS9',
    badgeStyle: { background: '#00E5CC', color: '#0A0E17' },
    cardDescription: 'Sagittal spinal reach — fold forward-and-down, then rise up-and-gently-back',
    metaTags: ['Mobility · Kinetic Sculptor', 'Up to 20 reaches'],
    metaTag0Style: { background: 'rgba(0,229,204,0.1)', color: '#00E5CC', borderColor: 'rgba(0,229,204,0.2)' },
    iconSvgContent: `
      <circle cx="60" cy="26" r="9" fill="none" stroke="#00E5CC" stroke-width="2.5"/>
      <line x1="60" y1="35" x2="60" y2="72" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="60" y1="44" x2="44" y2="18" stroke="#FFB547" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="60" y1="44" x2="76" y2="18" stroke="#FFB547" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="44" cy="14" r="3" fill="#FFB547"/>
      <circle cx="76" cy="14" r="3" fill="#FFB547"/>
      <line x1="60" y1="72" x2="48" y2="102" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="60" y1="72" x2="72" y2="102" stroke="#00E5CC" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M40 92 Q52 104 60 96" fill="none" stroke="#22C55E" stroke-width="2" stroke-linecap="round" opacity="0.7"/>
    `,
  },

  'cross-body-reach': {
    badgeLabel: 'FA9',
    badgeStyle: { background: '#22c55e', color: '#fff' },
    cardDescription: 'Shoulder cross-body reach — sweep each arm across the chest',
    metaTags: ['Mobility · Flowfield Arc', 'Up to 20 reaches'],
    metaTag0Style: { background: 'rgba(34,197,94,0.1)', color: '#22c55e', borderColor: 'rgba(34,197,94,0.2)' },
    iconSvgContent: `
      <circle cx="60" cy="26" r="9" fill="none" stroke="#22c55e" stroke-width="2.5"/>
      <line x1="60" y1="35" x2="60" y2="78" stroke="#22c55e" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="42" y1="52" x2="78" y2="52" stroke="#22c55e" stroke-width="2" stroke-linecap="round" opacity="0.5"/>
      <path d="M40 50 Q60 58 82 46" fill="none" stroke="#FFB547" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="82" cy="46" r="4" fill="#FFB547"/>
      <line x1="60" y1="52" x2="60" y2="52.01" stroke="#22c55e" stroke-width="2"/>
      <line x1="60" y1="78" x2="48" y2="104" stroke="#22c55e" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="60" y1="78" x2="72" y2="104" stroke="#22c55e" stroke-width="2.5" stroke-linecap="round"/>
    `,
  },

  'cat-stance': {
    badgeLabel: 'BB7',
    badgeStyle: { background: '#a855f7', color: '#fff' },
    cardDescription: 'Single-leg balance — tap the floor disc with front toes while keeping all weight on the back leg',
    metaTags: ['Balance · Marjara Vadivu', '6 taps · 2 sides'],
    metaTag0Style: { background: 'rgba(168,85,247,0.1)', color: '#a855f7', borderColor: 'rgba(168,85,247,0.2)' },
    iconSvgContent: `
      <ellipse cx="58" cy="54" rx="9" ry="14" fill="none" stroke="#a855f7" stroke-width="2.5"/>
      <circle cx="58" cy="33" r="9" fill="none" stroke="#a855f7" stroke-width="2.5"/>
      <line x1="50" y1="50" x2="40" y2="62" stroke="#FFB547" stroke-width="2" stroke-linecap="round"/>
      <line x1="66" y1="50" x2="76" y2="62" stroke="#FFB547" stroke-width="2" stroke-linecap="round"/>
      <line x1="58" y1="68" x2="48" y2="84" stroke="#a855f7" stroke-width="3" stroke-linecap="round"/>
      <line x1="48" y1="84" x2="38" y2="98" stroke="#a855f7" stroke-width="3" stroke-linecap="round"/>
      <line x1="32" y1="98" x2="42" y2="98" stroke="#a855f7" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="58" y1="68" x2="70" y2="80" stroke="#00E5CC" stroke-width="3" stroke-linecap="round"/>
      <line x1="70" y1="80" x2="80" y2="90" stroke="#00E5CC" stroke-width="3" stroke-linecap="round"/>
      <line x1="78" y1="97" x2="88" y2="93" stroke="#00E5CC" stroke-width="2" stroke-linecap="round"/>
      <circle cx="90" cy="96" r="8" fill="none" stroke="#22C55E" stroke-width="1.5" opacity="0.6"/>
      <circle cx="90" cy="96" r="13" fill="none" stroke="#22C55E" stroke-width="1" stroke-dasharray="3 2" opacity="0.3"/>
    `,
  },
};
