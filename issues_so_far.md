# Kriya Ninja Move — Issues Log

Running log of reported issues, root causes, and fixes. Purpose: avoid re-introducing fixed bugs and
avoid re-reporting things already handled. Newest on top.

> The **live** game (what `npm run dev` serves) is the Next.js/TS version under `src/`, route
> `/app/games/<id>`. Root folders (e.g. `flamingo_shoulder_sunrise/`) are standalone vanilla copies
> **not** served by `npm run dev`.
>
> Work is delivered as one branch per game/round, pushed to the user's remote `amir`
> (`https://github.com/AmirKhan024/Kriya-Ninja-Move.git`). Branches:
> `fix/flamingo-shoulder-mobile-laptop`, `fix/flamingo-round2`, `fix/flamingo-round3`,
> `fix/horse-stance-sidebend`, `fix/fish-tap-speed-levels`.

---

## Game: Fish Tap (NN6) — branch `fix/fish-tap-speed-levels`

| # | Issue (as reported) | Fix | Files |
|---|---|---|---|
| 1 | Speed felt very high; add speed **levels** (Base…4×), current speed = 4× | Added a pre-game **"Choose your speed"** screen (Levels 1–4). `speedMult = level/4` scales fish velocity only (L1 0.25× … L4 1× = current); same fish spawn at every level, so lower levels are just easier. The internal 3-wave escalation is preserved. Selected level is stored in `rawData.level` and shown in the HUD + report. | `activity.ts`, `game-layer.tsx` |
| 2 | (proactive) Overlay/video misalignment | Added `object-cover` to the canvas (kept landscape — fish need width). | `game-layer.tsx` |
| 3 | (proactive) Uncapped Mobility/Reflex Age | Applied the shared **[0.6×, 1.5×] cap** (Fish Tap also used the uncapped `age/(conditioned/100)` and `age*3` branch). | `scoring.ts` |
| 4 | Apply the production treatment | Production HUD (TAPS/TIME/SCORE banner + back + SPEED/WAVE chips, big bottom banner, larger fonts, severity warning for pose-lost). Rebuilt report to the production layout: badge + speed tag, Reflex-Age hero, WHERE YOU STAND, How You Did, TAPS/ACCURACY/FAST-WAVE cards, Attention box, **Reflex-by-Wave** breakdown, Retake/Home + NEXT ACTION. | `game-layer.tsx`, `report-view.tsx` |

Note: internal wave-transition voice lines relabeled "Wave 2/Final wave" (were "Level 2/Final level")
to avoid clashing with the new speed **Level**.

---

## Game: Horse Stance Side Bend (FA8) — branch `fix/horse-stance-sidebend`
- **Balls not popping smoothly:** canvas had no `object-fit` → overlay/video misalignment. Added
  `object-cover` (kept landscape for the wide stance); bumped `HIT_K` 1.15→1.4.
- **Wild Mobility Age (double/triple):** `musculage = age / condFraction` unbounded. Clamped to
  **[0.6×, 1.5×] age**. (Shared formula — cap other games as we touch them.)
- Production HUD + report (WHERE YOU STAND, How You Did, PEAK LEAN L/R + ASYMMETRY, Attention,
  Movement-Over-Time signed-lean chart), severity warning banner (fold / stance-rise / pose-lost),
  bigger fonts; removed canvas-drawn calibration text.

## Game: Flamingo Shoulder Sunrise (FA6)
### Round 3 — `fix/flamingo-round3`
- Full name in HUD banner + report; ONE severity-colored banner (wrong-leg red, pose-lost/knee-drop
  amber, coaching neutral); enlarged distance-readable HUD fonts (no overlap/cut).
### Round 2 — `fix/flamingo-round2`
- Knee-drop never detected (feet below frame) → knee side-asymmetry detection + calibration
  feet-in-frame gate; removed cropped canvas calibration text; wrong-leg warning; production HUD +
  report + arm-angle time-series chart.
### Round 1 — `fix/flamingo-shoulder-mobile-laptop`
- Mobile "balls too high / can't tap": `object-fit:cover` on canvas + centered portrait 9:16 stage;
  `REACH_FACTOR` 0.85→0.70, `TOUCH_RADIUS` 42→64.

---

## Recurring root causes to check first on any camera game
- **Canvas missing `object-fit:cover`** (overlay/video misalignment) — the #1 "taps/pops don't work".
  Use portrait 9:16 stage for narrow poses (Flamingo); keep landscape for wide/horizontal ones
  (Horse Stance, Fish Tap).
- **Uncapped `age / condFraction` Mobility Age** — clamp to **[0.6×, 1.5×] age** (also guard the
  `conditioned<=0 → age*3` branch).
- Old **corner-pill HUD + tiny fonts** and old **`Your Results` report** → apply the production
  redesign (top stat banner, big bottom instruction, severity banner, WHERE YOU STAND, How You Did,
  metric cards, a chart, Attention box, Retake/Home + NEXT ACTION).

## Conventions
- Every changed line carries a dated backup comment: `BACKUP 2026-07-07: was <old> — Reason … Rollback …`.
- Reuse design tokens in `src/app/globals.css` / `tailwind.config.ts` (accent-teal/amber/danger/green).
