import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  darkMode: 'selector',
  theme: {
    extend: {
      colors: {
        background: 'var(--color-background)',
        foreground: 'var(--color-foreground)',
        surface: {
          DEFAULT: 'var(--color-surface)',
          '2': 'var(--color-surface-2)',
          '3': 'var(--color-surface-3)',
        },
        muted: {
          DEFAULT: 'var(--color-muted)',
          foreground: 'var(--color-muted-foreground)',
        },
        accent: {
          teal: {
            DEFAULT: 'var(--color-accent-teal)',
            hover: 'var(--color-accent-teal-hover)',
            soft: 'var(--color-accent-teal-soft)',
            border: 'var(--color-accent-teal-border)',
            glow: 'var(--color-accent-teal-glow)',
          },
          amber: {
            DEFAULT: 'var(--color-accent-amber)',
            soft: 'var(--color-accent-amber-soft)',
            border: 'var(--color-accent-amber-border)',
          },
          danger: {
            DEFAULT: 'var(--color-accent-danger)',
            soft: 'var(--color-accent-danger-soft)',
            border: 'var(--color-accent-danger-border)',
          },
          green: 'var(--color-accent-green)',
          red: 'var(--color-accent-red)',
          purple: 'var(--color-accent-purple)',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        heading: ['Space Grotesk', 'Inter', 'system-ui', 'sans-serif'],
      },
      backdropBlur: {
        glass: '20px',
      },
      boxShadow: {
        glass: '0 8px 32px rgba(0, 0, 0, 0.4)',
        'glass-sm': '0 4px 16px rgba(0, 0, 0, 0.3)',
      },
    },
  },
  plugins: [],
};

export default config;
