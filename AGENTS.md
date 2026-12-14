# Working on Kabaddi Online (for AI coding agents and people)

A browser kabaddi game in three.js with its tooling. Read [README.md](README.md) for what each folder is and [ASSETS.md](ASSETS.md) before touching any model, clip or icon.

## Layout

```
raid/        main game        src/ → build.mjs → index.html   (assets/athlete.glb is the shared athlete)
raidlab/     one-raid lab     src/ (reuses raid/src arena + audio)
workbench/   Kabaddi Studio   src/ + gamedata.js + build.mjs → index.html   (newest tool; start here)
studio/      move authoring   src/moves.js → baked clips in clips/; athlete/ (body builder), mocap/ (retargeting), pose/
3d/          old first-person prototype
design/      tokens.css/json, components.css, logos/, icons/, previews/
data/moves/  kabaddi_moves.csv + schema (the move list, with match references)
audio/       music candidates (MP3)
reference/, research/   written notes behind the design
*.html at root          five standalone 2D prototypes (no build)
```

## Build and run

```sh
npm install
npm run build:workbench     # or build:raid, build:raidlab, build:studio, build:3d, or build for all
npm run serve               # http://localhost:3000/workbench/dist/  (or open the file directly)
```

- Every build writes one self-contained `<folder>/dist/index.html` with JS, models and clips inlined as base64. `dist/` is git-ignored.
- **The committed `<folder>/index.html` is the playable build.** After changing source, run the build and copy `dist/index.html` over `index.html` in the same commit, so the committed build always matches the source.
- Builds need network only for `npm install`. There are no tests; check changes by opening the build in a browser and watching the console (no errors expected). `raid/src/phoneplay.mjs` and `raidlab/labplay.mjs` drive the games with Playwright if you need automated play (fix the hard-coded paths at the top first).

## How the workbench connects to the game

- The workbench (`workbench/src/main.js`) is where assets are previewed and tuned: animations, bodies, arenas, sounds, tuning numbers, the design system and the real-match video library (`workbench/src/videos_db.json`, 358 clips).
- It exports **`gamedata.json`** (format `kabaddi-gamedata`). The game loads it with `workbench/gamedata.js` → `applyGameData(data, { C, SQUADS, STYLES, COURT, T })`. Every section is optional; missing sections keep the game's defaults. Keep this contract backward compatible.
- **`workbench/versions.json`** lists every version of each asset (bodies, clip sets...). Nothing is deleted: add a new entry with a new id and a path relative to the repo root, and let `gamedata.json` pick which one is live.
- The workbench build inlines `raid/assets/athlete.glb`, `studio/athlete/athlete_mh.glb`, `studio/clips/kabaddi_moves.glb` (+ `kabaddi_moves_rootmotion.json`), `studio/mocap/kabaddi_mocap.glb` and the whole `design/` folder. To add a new body, add the file, an entry in `versions.json`, a `readFileSync` in `workbench/build.mjs` and a loader line next to `BODIES.v2` in `workbench/src/main.js`.

## Conventions

- Plain ES modules, no framework in the game code (the workbench pulls in React only for an overlay). three.js is pinned to 0.187.0; import addons from `three/addons/...`.
- Units are metres, +Y up, players face +Z. Bones are addressed by name (Unreal mannequin names, see ASSETS.md); never by index.
- Tuning numbers live in `raid/src/cfg.js` (`C`), each with a dev-panel slider. Add new ones there with a spec entry instead of hard-coding them.
- Animation clips are named `KB_<move>` / `KB_<move>__<role>` (baked moves) and `MC_<name>` (mocap). Base Quaternius clips keep their original names.
- Kabaddi words in UI and code: raid, raider, defender, tackle, dubki, bonus line, baulk line, do-or-die, all out, super raid, super tackle, revive. Rules follow Pro Kabaddi.
- UI follows `design/README.md`: one saffron (kesari) element at a time, selection is a fill, sentence case in tools.
- Phones matter: 14 to 15 athletes on screen, touch controls, landscape and portrait. Keep draw calls and triangle counts low.
- Third-party assets must be CC0 or similarly free; add every new one to the licence table in README.md.
