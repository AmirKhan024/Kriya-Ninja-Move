# Kriya Ninja Move — Issues Log

Running log of reported issues, root causes, and fixes. Purpose: avoid re-introducing fixed bugs and
avoid re-reporting things already handled. Newest on top.

> **2026-07-08 — Restored the 12 Next.js/TS games (branch `restore/twelve-ts-games`).** Reverted the
> src/ deletions from the scope reduction below: restored all 12 games' `src/games/<id>`,
> `src/components/games/<id>`, and `src/config/games/<id>.config.ts` plus the three registry files
> (`index.ts`, `registry.ts`, `launcher-cards.ts`) from commit `87a72bf`. The **vanilla root folders
> stay deleted** — only the Next.js/TS versions were brought back. The three active games (Fish Tap,
> Flamingo, Horse Stance) were NOT touched. Verified: `tsc` + `next lint` clean, `next build` succeeds
> (all 15 games registered).
>
> **2026-07-08 — Scope reduction (branch `cleanup/keep-three-games`).** The platform now ships only the
> three finished/fixed games: **Fish Tap**, **Flamingo Shoulder Sunrise**, **Horse Stance Side Bend**.
> The other 12 Next.js games (cat-stance, peacock-stance, high-kick, elephant-stance, chuvadukal-footwork,
> snake-strike, meipayattu-bodywave, snake-coil, ankle-rocker, standing-hip-opener, reach-and-rise,
> cross-body-reach) and **all** vanilla root-folder copies were deleted. Kept only the Next.js/TS versions
> under `src/`. Registries pruned: `src/config/games/index.ts`, `src/components/games/registry.ts`,
> `src/config/games/launcher-cards.ts`. Verified: `tsc` + `next lint` clean, `next build` succeeds.
> Rollback: restore the deleted folders + registry entries from git history (pre-cleanup commit).

> The **live** game (what `npm run dev` serves) is the Next.js/TS version under `src/`, route
> `/app/games/<id>`. Root folders (e.g. `flamingo_shoulder_sunrise/`) are standalone vanilla copies
> **not** served by `npm run dev`.
>
> All game fixes are merged into **`main`** and pushed to remote `amir`
> (`https://github.com/AmirKhan024/Kriya-Ninja-Move.git`). Per-game branches are kept for rollback:
> `fix/flamingo-shoulder-mobile-laptop`, `fix/flamingo-round2`, `fix/flamingo-round3`,
> `fix/horse-stance-sidebend`, `fix/fish-tap-speed-levels`.

---

## Game: Horse Stance Side Bend (FA8)

### Round 4 — reps must be completed to advance + un-flatten score (branch `fix/horse-stance-complete-to-advance`)
- **"Did 2 reps without squatting, just standing, and it still counted + moved to the next side":**
  the per-rep 5 s `REP_WINDOW_MS` timeout auto-advanced the rep (as a miss) even when the user never
  completed it. The knee-angle squat gate correctly scored 0 (standing → `inSquat:false`), but the
  timeout still advanced. **Removed the window auto-advance** — a rep now resolves ONLY on the T2 hit
  (requires: in `reach`, squatting, leaning toward the side, bending-side hand on T1 then T2). The
  90 s game timer is the backstop; the "STAY LOW — KEEP YOUR SQUAT" warning guides the user.
- **Mobility Age stuck at 32 every session:** compensation faults inflated `redBusts` (mostly transient
  stance-rise during squat transitions) → red band 0 → conditioned ~63% → uncapped musculage ~33 →
  clamped to the 1.5×21 = 32 cap every run. **Removed the compensation point-penalty path**
  (`redBusts++ / hudScore −= 5 / sfxRed`); the form gates already enforce technique, so the extra −5
  was redundant double-punishment that flattened every score. Kept the **visual** warnings via
  `_emitWarning`. Score now varies with tiers reached and no longer pins to the cap.
- **`sideSign` could flip at very deep bends** (shoulders cross the hips): locked `sideSign` at spawn
  (`lockedSideSign`) and use it for the `leanedTowardTarget` check during `reach`.
- **Duplicate `[REPORT]` console log** under React StrictMode: guarded the summary effect with a
  `useRef` so it prints once.

### Round 2 — mirror + audio-sync (branch `fix/horse-stance-sidebend`)
- **Left/right was mirrored:** target placement + valid-bend used a hard-coded `SIGN`, which put the
  "R" target on the user's LEFT on a normal front camera — "bend right" contradicted the real/visual
  side. Now the side is derived from the person's own shoulders
  (`userRightDir = sign(rightShoulder.x − leftShoulder.x)`); target placement AND the valid-bend gate
  use it, so "R" = the user's actual right on any device. Tilt indicator + the report's signed-lean
  chart are signed the same way.
- **L-R-L-R audio didn't sync:** rep 0 now spawns on the first valid frame (its cue + go-chime fire
  like every rep); the side is announced (high priority) exactly when its targets appear; targets are
  hidden during return-to-centre (shown only when tappable); the start line no longer speaks the bare
  letter "R"; desynced compensation speech ("bend sideways", "stay low") removed (still shown live via
  the amber banner + `sfxRed`).

### Round 1 — bugs + production treatment
- **Balls not popping smoothly:** canvas had no `object-fit` → overlay/video misalignment. Added
  `object-cover` (kept landscape for the wide stance); bumped `HIT_K` 1.15→1.4.
- **Wild Mobility Age (double/triple):** `musculage = age / condFraction` unbounded → clamped to
  **[0.6×, 1.5×] age**.
- Production HUD + report (WHERE YOU STAND, How You Did, PEAK LEAN L/R + ASYMMETRY, Attention,
  Movement-Over-Time signed-lean chart), severity warning banner, bigger fonts; removed canvas-drawn
  calibration text.

## Game: Fish Tap (NN6) — branch `fix/fish-tap-speed-levels`
- **Speed too high → speed levels:** pre-game "Choose your speed" screen (Levels 1–4).
  `speedMult = level/4` scales fish velocity (L1 0.25× … L4 1× = the old/current speed); same fish
  spawn at every level. Selected level stored in `rawData.level`, shown in HUD + report. Internal
  wave voice lines relabeled "Wave 2/Final wave" to avoid clashing with the speed "Level".
- Applied the shared **[0.6×, 1.5×] Mobility-Age cap** (Fish Tap also used the uncapped formula +
  `age*3` branch).
- `object-cover` on the canvas (kept landscape — fish need width); production HUD (TAPS/TIME/SCORE +
  back + SPEED/WAVE chips, big banner, larger fonts, amber pose-lost warning); rebuilt report
  (badge + speed tag, Reflex-Age hero, WHERE YOU STAND, How You Did, TAPS/ACCURACY/FAST-WAVE cards,
  Attention, **Reflex-by-Wave** breakdown, Retake/Home + NEXT ACTION).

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
  Portrait 9:16 stage for narrow poses (Flamingo); keep landscape for wide/horizontal ones
  (Horse Stance, Fish Tap).
- **Uncapped `age / condFraction` Mobility Age** — clamp to **[0.6×, 1.5×] age** (also guard the
  `conditioned<=0 → age*3` branch).
- **Left/right must come from the body, not a constant** — derive the user's real right from the
  shoulder landmarks (`sign(rightShoulder.x − leftShoulder.x)`); a hard-coded sign is mirror/device
  dependent.
- **Audio must be driven by the same state machine as the visuals** — announce a cue exactly when its
  target appears; don't queue coaching speech that plays late (show it in the banner instead).
- Old **corner-pill HUD + tiny fonts** and old **`Your Results` report** → apply the production
  redesign (top stat banner, big bottom instruction, severity banner, WHERE YOU STAND, How You Did,
  metric cards, a chart, Attention box, Retake/Home + NEXT ACTION).

## Conventions
- Every changed line carries a dated backup comment: `BACKUP 2026-07-07: was <old> — Reason … Rollback …`.
- Reuse design tokens in `src/app/globals.css` / `tailwind.config.ts` (accent-teal/amber/danger/green).
