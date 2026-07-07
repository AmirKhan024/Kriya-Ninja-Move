# Kriya Ninja Move — Issues Log

Running log of reported issues, root causes, and fixes. Purpose: avoid re-introducing fixed bugs and
avoid re-reporting things already handled. Newest on top.

> The **live** game (what `npm run dev` serves) is the Next.js/TS version under `src/`, route
> `/app/games/<id>`. The root folders (e.g. `flamingo_shoulder_sunrise/`) are standalone vanilla
> copies **not** served by `npm run dev`; they're kept in sync for engine logic only.
>
> Work is delivered as one branch per game/round, pushed to the user's remote `amir`
> (`https://github.com/AmirKhan024/Kriya-Ninja-Move.git`). Flamingo rounds live on
> `fix/flamingo-shoulder-mobile-laptop`, `fix/flamingo-round2`, `fix/flamingo-round3`.
> Horse Stance lives on `fix/horse-stance-sidebend`.

---

## Game: Horse Stance Side Bend (FA8) — branch `fix/horse-stance-sidebend`

| # | Issue (as reported) | Root cause | Fix | Files |
|---|---|---|---|---|
| 1 | Balls not popping smoothly | The `<canvas>` overlay had **no `object-fit`** while the `<video>` used `object-cover`, so on non-16:9 windows the drawn target discs/skeleton didn't sit on the video body — the tracked wrist ≠ the visible wrist. | Added `object-cover` to the canvas so the overlay maps identically to the video (kept **landscape** — no portrait stage — so the wide horse stance fits). Also bumped `HIT_K` 1.15→1.4 for a more forgiving reach zone. | `game-layer.tsx`, `activity.ts` |
| 2 | Scoring gave a "wild" Mobility Age — double/triple the real age | `musculage = age / condFraction` with `condFraction = max(0.01, effectivePct/100)`: a low score drove it to ~2×–100× age, unbounded. | Clamp Mobility Age to **[0.6×, 1.5×] actual age** in `computeCDE`. Never double/triple again. | `scoring.ts` |
| 3 | Apply the Flamingo treatment (HUD, report, fonts, warnings) | Old corner-pill HUD + `Your Results` report; no warning banner; tiny fonts. | Production HUD (top REP/TIME/SCORE banner + back + TIERS/COMPS chips), big dynamic bottom instruction, unified **severity warning banner** (amber ◎ for fold/stance-rise/pose-lost; red ⚠ reserved), larger fonts. Rebuilt report to the production layout (badge, Mobility-Age hero, WHERE YOU STAND bar, How You Did, PEAK LEAN L/R + ASYMMETRY cards, Attention box, **Movement Over Time** signed-lean chart, Retake/Home + NEXT ACTION). Added a per-frame `leanSeries` time-series for the chart. | `game-layer.tsx`, `report-view.tsx`, `activity.ts`, `types.ts`, `calibration.ts` |

**Shared-formula note:** the `age / condFraction` Mobility-Age formula is used by several games
(Flamingo and others) and can likewise spike to ~2× age. Apply the same [0.6×, 1.5×] cap to each game
as we touch it. (Not changed for other games in this round.)

---

## Game: Flamingo Shoulder Sunrise (FA6)

### Round 3 — branch `fix/flamingo-round3` — UI polish
- Renamed HUD banner + report title/disclaimer to the full name "Flamingo Shoulder Sunrise".
- Consolidated 3 overlapping bottom elements into ONE severity-colored banner (wrong-leg = red/⚠;
  pose-lost + knee-drop = amber/◎; normal coaching = neutral/teal). Only one shows at a time.
- Enlarged HUD metrics for distance viewing (fixed px + wrapping so nothing is cut on laptop/mobile).

### Round 2 — branch `fix/flamingo-round2`
- **Knee-drop never detected:** feet were captured below frame (`standingAnkleYNorm > 1`). Rewrote
  drop detection to **knee side-asymmetry** (knees stay in frame) + a calibration feet-in-frame gate.
- **Calibration text cut/broken:** removed canvas-drawn instruction text (cropped by object-fit:cover);
  rely on the DOM overlay.
- **Wrong-leg warning:** red banner + queued voice when the opposite leg is lifted.
- **Production HUD + report** rebuilt; added arm-angle time-series for the Movement Over Time chart.
- Deferred: the extra spoken "lift your knee" cue (de-scoped); vanilla copy's visual redesign.

### Round 1 — branch `fix/flamingo-shoulder-mobile-laptop`
- Mobile "balls too high / can't tap": added `object-fit:cover` to the canvas so the overlay maps to
  the video; reworked into a centered **portrait 9:16 stage**; `REACH_FACTOR` 0.85→0.70,
  `TOUCH_RADIUS` 42→64, top clamp → `GREEN_BALL_RADIUS+6`; added throttled debug logs.

---

## Conventions
- Every changed line carries a dated backup comment: `BACKUP 2026-07-07: was <old> — Reason … Rollback …`.
- Reuse design tokens in `src/app/globals.css` / `tailwind.config.ts` (accent-teal/amber/danger/green).
- Recurring root causes to check first on any camera game: **canvas missing `object-fit:cover`**
  (overlay/video misalignment), **uncapped `age / condFraction` Mobility Age**, old corner-pill HUD +
  `Your Results` report needing the production redesign, and small/overlapping HUD fonts.
