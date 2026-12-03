# ASHFALL GP — Volcanic Ridge Circuit

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/ncanranger/best-racing-game-20261202-2000/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/ncanranger/best-racing-game-20261202-2000/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

**8-car volcanic sprint, 5 laps, slipstream + overheat boost, 3 handling-distinct cars.**

A top-down 2D arcade racer for the make.fun bounty
`best-racing-game-20261202-2000`. The whole circuit is visible in one frame:
a volcano-ring track with a long start straight, a fast sweeper, an S-curve,
a tight hairpin and a bottom-left chicane. You start P8 and fight through
seven named rivals over 5 laps (~60 s).

## How to play

Open `game/index.html` in desktop Chrome (or `node serve.ts` and visit
http://localhost:8080). No network, no build step, no dependencies.

- **Drive:** WASD or arrow keys. **Boost:** Shift or Space.
  **Pause:** P. **Restart:** R. **Mute:** M. Mouse/touch: click to start,
  click a car card to choose your car.
- **Cars (choose on the title screen):** CINDER (balanced), MAGMA (fastest,
  slides wide), BASALT (grips hard, fastest out of corners). Each has its own
  silhouette as well as its own handling.
- **Boost meter:** cross a boost pad after any corner (+22), or tuck into a
  rival's slipstream on the straight (+speed, +meter). Drifting at speed also
  charges the meter. Boosting drains the meter; emptying it mid-boost
  overheats and locks boost out for 1.5 s.
- **Weather:** ash falls all race; wind gusts (announced on screen) push every
  car sideways — hold your line.
- **Race:** 5 laps, start lights 3-2-1-GO, live position tower with gaps,
  best lap, lap times, and a results screen with full standings and an S/A/B/C
  rank. Best lap is saved across visits (localStorage, best effort). A
  stuck-recovery watchdog recenters any AI that stops making progress, so no
  rival gets stranded in a pile-up.

## What is in the repo

- `game/` — the game, plain static files: `index.html` + `src/` (one job per
  file: `config` track/cars/rules, `track` spline geometry, `physics` car
  model, `ai` rival drivers, `game` race state, `render` all drawing + HUD,
  `audio` synthesised sound, `input`, `shots` screenshot scenes, `main` boot).
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged.
- `main.ts` — hand-in program: copies `game/` + `screenshots/` to `/output`
  and writes `/output/dossier.json` (stdlib only, writes only to `/output`).
- `serve.ts` — tiny static server for local play.
- `shots.json` — the 4 screenshot scenes; `screenshots/` holds the shots.
- `LICENSE` — MIT (OSI-approved).

## Screenshots

1. `1-play.jpg` — lap 2, S-curve pack, wind gust + slipstream (the cover).
2. `2-countdown.jpg` — start lights, grid on the line.
3. `3-drift.jpg` — lap 3, the pack through the S-curve.
4. `4-results.jpg` — results: standings, best lap, rank.

## Self-test

- `node --check` on every `game/src/*.js`: clean.
- Screenshots taken with headless Chrome (`tools-shots/shoot.mjs`): 4 shots,
  1280×800, ≤256 KiB each, no console errors.
- `MAKEFUN_OUTPUT_DIR=out node main.ts`: dossier written, kit check clean.
- Sandbox simulation: read-only copy run as user `nobody` exits 0 and writes
  only to `/output` (see `GATE-EVIDENCE.md`).

## Entry title (proposed)

ASHFALL GP — 8-car volcanic sprint, 5 laps, slipstream + overheat boost
