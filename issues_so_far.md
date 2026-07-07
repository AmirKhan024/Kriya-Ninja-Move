# Kriya Ninja Move — Issues Log

Running log of reported issues, their root causes, and the fixes applied. Purpose: avoid
re-introducing fixed bugs and avoid re-reporting things already handled. Newest round on top.

> The **live** game (what `npm run dev` serves) is the Next.js/TS version under `src/`, route
> `/app/games/<id>`. The root folders (e.g. `flamingo_shoulder_sunrise/`) are standalone vanilla
> copies **not** served by `npm run dev`; they are kept in sync for engine logic only.

---

## Game: Flamingo Shoulder Sunrise (FA6)

### Round 2 — 2026-07-07 (branch `fix/flamingo-round2`)

| # | Issue (as reported) | Root cause | Fix | Files |
|---|---|---|---|---|
| 1 | Knee/leg-drop penalty never detected, especially after switching legs | Calibration captured ankles **below the frame** (`standingAnkleYNorm = 1.126`, logs) because the user was close to the laptop; drop detection compared the lifted **ankle** Y to that off-screen value, so it could never fire. **Zero** `[PENALTY]` events in the session. | (a) Detection rewritten to **knee side-asymmetry** (`(rKneeY−lKneeY)/torso`) — knees stay in frame even when feet don't; penalty when the lifted knee levels with the standing knee, with hysteresis + 1.2 s debounce. (b) Calibration now **rejects** feet-off-frame (`ankleY < 0.98`) with a "show your feet" prompt. New `[PENALTY]`/`[DROP]` console logs. | `src/games/flamingo-shoulder-sunrise/activity.ts`, `calibration.ts`; mirrored in `flamingo_shoulder_sunrise/js/{activity.js,calibration.js}` |
| 2 | Calibration text "— upper body must be" cut/broken across the middle | Instruction text was drawn on the **canvas**, which round-1's `object-fit:cover` crops on the sides in the portrait stage. The DOM overlay already shows the same message → duplicate + broken. | Removed all `drawCalibrationInstruction(...)` canvas draws; rely on the DOM overlay only, and enlarged the calibration message (`font-heading`, ~22px) for far viewing. | `src/games/flamingo-shoulder-sunrise/{activity.ts,calibration.ts}`, `src/components/games/flamingo-shoulder-sunrise/game-layer.tsx`; mirrored in vanilla `js/` |
| 3 | No feedback if the user lifts the wrong (opposite) leg mid-play | Not implemented | Added a **wrong-leg warning**: compares the currently-lifted side (knee asymmetry) to the expected side; after an 800 ms confirm it shows a red banner + a queued voice line "Lift your `<side>` leg, the same one as before" (repeat-throttled 4 s; uses the existing `speak()` dedup queue so it never overlaps other audio). | `activity.ts` (`onWarning` callback), `game-layer.tsx` (banner); vanilla mirror is audio-only |
| 5 | In-game HUD + report should match production Kriya UI | The ninja build used an older HUD (corner pills) + report (mobility-age card + scoring-pipeline list) | **HUD** rebuilt to the production look: top banner with **REPS / TIME / ARM ANGLE** + back button + LEG/HITS/DROPS/SYM chips, and a **big dynamic bottom instruction** banner. **Report** rebuilt to match reference images: FA6·Flexibility badge → "Shoulder Sunrise — Assessment Report" → Mobility-Age hero → **WHERE YOU STAND** gradient bar (two markers) → interpretation → **How You Did** (WHAT WENT WELL / FOCUS NEXT TIME) → **PEAK LEFT / PEAK RIGHT / SYMMETRY** cards → Attention box → **Movement Over Time** line chart → Retake / Home → **NEXT ACTION** card. Required a new per-frame arm-angle **time-series** (`angleSeries` on `RawGameData`) for the chart. | `game-layer.tsx`, `report-view.tsx`, `activity.ts`, `types.ts` |

Kept unchanged on purpose: scoring math, rep state machine, MediaPipe config, and the
green-ball / one-leg / red-ball **mechanic** (manager wants it kept, just fixed + restyled).

**Deferred (recorded so they aren't mistaken for regressions):**
- **Issue #4 — extra "lift your knee" voice line on drop:** de-scoped by the user; the red-ball
  penalty + DROPS counter already signal a drop. Revisit if the manager still wants a spoken cue.
- **Vanilla visual redesign:** the root `flamingo_shoulder_sunrise/` copy got the **engine** fixes
  (knee-drop, calibration gate, canvas-text removal, wrong-leg audio) but **not** the HUD/report
  visual redesign. It isn't served by `npm run dev`; redo there only if that build ships.

### Round 3 — 2026-07-07 (branch `fix/flamingo-round3`) — UI polish only

| # | Issue (as reported) | Fix | Files |
|---|---|---|---|
| R3-1 | In-game banner + report title said "Shoulder Sunrise" (wrong — game is **Flamingo Shoulder Sunrise**) | Renamed the HUD top-banner title, the report `<h1>`, and the report disclaimer to the full game name (matches `config.name`). | `game-layer.tsx`, `report-view.tsx` |
| R3-2 | Warnings needed the nicer banner style + severity colors (amber = subtle, red = extreme) | Consolidated the 3 overlapping bottom elements (neutral instruction, red wrong-leg banner, centered "get back in frame") into **one** severity-colored banner, derived by priority in React: wrong-leg → **red/⚠**, pose-lost + knee-drop "lift your leg back up" → **amber/◎**, normal coaching → **neutral/teal**. Only one shows at a time, so they can't overlap. | `game-layer.tsx` |
| R3-3 | HUD metrics too small to read from a distance; must not overlap/cut on laptop **and** mobile | Bumped REPS/TIME/ANGLE values 22→34px, labels 10→12px, chips 11→14px, bottom banner 20→23px. Used fixed px (the portrait stage is a ~360–410px column on both devices, so px is consistent) + `flex-wrap` on chips + wrapping banner text so nothing is cut on small (≤320px) phones. | `game-layer.tsx` |

No engine/mechanic changes this round — severity is derived from existing engine signals
(`onWarning`, `poseLost`, `hud.instruction`).

### Round 1 — 2026-07-07 (branch `fix/flamingo-shoulder-mobile-laptop`)

| Issue | Fix |
|---|---|
| Mobile: green balls too high / can't tap despite hand on ball | Canvas overlay had no `object-fit`, so the drawn skeleton/balls didn't sit on the `object-cover` video. Added `object-fit:cover` to the canvas so overlay maps identically to the video. |
| Laptop: wide "horizontal" layout couldn't fit green + red balls | Reworked the camera view into a centered **portrait 9:16 stage** (`min(100vw, 56.25dvh)`) for all screen sizes. |
| Green balls too high / tap too strict | `REACH_FACTOR` 0.85 → 0.70, `TOUCH_RADIUS` 42 → 64, top clamp → `GREEN_BALL_RADIUS+6`. Added throttled `[Flamingo]` debug logs. |

---

## Conventions
- Every changed line carries a dated backup comment: `BACKUP 2026-07-07: was <old> — Reason … Rollback …`.
- Rollback via git: each round is a branch pushed to the user's remote `amir`
  (`https://github.com/AmirKhan024/Kriya-Ninja-Move.git`).
- Reuse design tokens in `src/app/globals.css` / `tailwind.config.ts` (accent-teal/amber/danger/green).
