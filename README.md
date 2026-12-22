# Kabaddi Online

A browser kabaddi game built with [three.js](https://threejs.org/), plus the tools used to make it: the Kabaddi Studio workbench, a one-raid Raid Lab, an animation studio for kabaddi moves, a design system, an earlier 3D first-person prototype and five 2D prototypes.

Everything runs as a single HTML file, with no server and no install for players.

| Folder | What it is | Play |
|---|---|---|
| [`game/`](game/), [`engine/`](engine/) | **Kabaddi Online**, the full game: quick matches, a twelve match career, raid rush, lessons, and online rooms with friends on either side. The rules, robots and tackles are one Rust engine that runs in the page and on the server. | `game/index.html` |
| [`raid/`](raid/) | **Kabaddi Raid**, the earlier 3D game. Raid with an over-the-shoulder camera and defend by steering a chain of linked defenders. PKL rules, player stats, three looks (Spike, Prime Time, Neon), phone and desktop controls, and a dev panel. | `raid/index.html` |
| [`workbench/`](workbench/) | **Kabaddi Studio workbench**, the newest tool: tabs for animations, players and body versions, arenas, sounds, tuning, the design system and the real-match video library (358 timestamped clips). | `workbench/index.html` |
| [`raidlab/`](raidlab/) | **Raid Lab**, a phone-first prototype of a single raid: you against four defenders, tag one and race back to the midline. Uses the studio's baked move clips. | `raidlab/index.html` |
| [`studio/`](studio/) | **Animation studio**, a workbench that shows every raid move, hold and celebration on the rigged athletes. Scrub, slow down, blend and compare clips, check foot sliding, and bake all moves to `studio/clips/kabaddi_moves.glb`. | `studio/index.html` |
| [`3d/`](3d/) | **Kabaddi 3D**, an earlier first-person prototype with visible arms, a radar, a TV camera and replays. | `3d/index.html` |
| root `*.html` | Five retro 2D prototypes (1v1 duel, 7v7 team, breath-hold raid, rope-physics chain, raider cam) with a hub page. | `index.html` |
| [`design/`](design/) | Design system: tokens, components CSS, logos, HUD icons and component previews. See [`design/README.md`](design/README.md). | `design/previews/` |
| [`data/moves/`](data/moves/) | `kabaddi_moves.csv`, a table of kabaddi moves, and [its schema](data/moves/kabaddi_moves_SCHEMA.md). | |
| [`audio/`](audio/) | Music candidates: menu, theme, raid loop, stinger and victory tracks in variants A to D (MP3, about 12 MB in all). Four of them play in `game/`. | |
| [`reference/`](reference/), [`research/`](research/) | Notes on Pro Kabaddi movement and on what other sports games teach about kabaddi. Design notes for the main game are in [`raid/DESIGN.md`](raid/DESIGN.md) and [`raid/NOTES.md`](raid/NOTES.md). | |

## Play

The committed `index.html` in each folder is already built, so you can open it straight in a browser. To serve the whole repo locally:

```sh
npm run serve        # then open http://localhost:3000/raid/ or /workbench/
```

Controls are explained on each game's start screen. In short, for the main game: WASD or the left stick moves, the mouse or a right-thumb drag looks, J / click tags, K / right-click does a toe touch or hold, Space ducks under or switches chain, Shift sprints. F5 or the ` key opens the dev panel.

## Play online

```sh
npm run serve:game        # the page and the game server together, on http://localhost:8080
```

`engine/Dockerfile` packs the same thing for any host that runs containers. Settings: `PORT`, `GAME_PAGE`, `ORIGINS` (sites allowed to connect) and `PROXIED` (set it behind a proxy). A page hosted elsewhere finds the server through `<meta name="game-server">`.

## Build

Needs Node 22 or newer.

```sh
npm install
npm run build              # every 3D build; or build:game, build:raid, build:raidlab, build:studio, build:workbench, build:3d
npm run check              # lint, tests and the asset validator (CI runs this)
```

Each build writes one self-contained `<folder>/dist/index.html`. Copy it over `<folder>/index.html` to update the playable version; `npm test` fails until you do.

## Replacing a model or clips

The rig, scale and clip names the game expects are in [`contract/athlete.contract.json`](contract/athlete.contract.json). Check a file before dropping it in:

```sh
npx kabaddi-check-asset path/to/athlete.glb --as body    # or --as moves, --as mocap
```

What the validator can't judge: team kit colours are tinted onto the body's base texture from its bone weights, so keep that texture light and fairly neutral on the torso and hips. To bring a different humanoid rig, retarget it with `studio/mocap/retarget.js` first.

## Third-party assets and licences

| Asset | Source | Licence |
|---|---|---|
| `raid/assets/athlete.glb` (character mesh and skeleton) | [Quaternius, Universal Base Characters](https://quaternius.com/packs/universalbasecharacters.html) | CC0 1.0 (public domain) |
| Base animation clips used by the athletes, and the skeleton that `studio/clips/kabaddi_moves.glb` is keyed to | [Quaternius, Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html) | CC0 1.0 (public domain) |
| `raid/assets/league.glb` | MakeHuman via ara3d-data and Quaternius, Blender adaptation | CC0 1.0 sources |
| `studio/athlete/raider.glb` | Raider sculpt based on Fit (MakeHuman and Quaternius) | CC0 1.0 sources |
| `studio/athlete/cover.glb` | Cover sculpt based on Fit (MakeHuman and Quaternius) | CC0 1.0 sources |
| `studio/athlete/fit.glb` | League mesh refitted to Quaternius skeleton | CC0 1.0 sources |
| `raid/assets/pavilion.glb` | Original arena geometry | Project licence |
| `raid/assets/village.glb` | Original village geometry | Project licence |
| `studio/athlete/athlete_mh.glb` (stocky body) | [MakeHuman](http://www.makehumancommunity.org/), via ara3d-data | CC0 1.0 |
| `studio/athlete/roster*.glb` and `art/Roster.blend` | [Meta MHR](https://github.com/facebookresearch/MHR), modified with player sculpts, portraits, uniforms and footwear. MakeHuman skin and Quaternius rig and clips | [Apache 2.0](studio/athlete/LICENSE-MHR.txt) and CC0 1.0 |
| `studio/athlete/court*.glb` and `art/Court.blend` | [Meta MHR](https://github.com/facebookresearch/MHR), modified with athlete proportions, fitted strip, new shoes and baked joint corrections. MakeHuman skin and Quaternius rig and clips | [Apache 2.0](studio/athlete/LICENSE-MHR.txt) and CC0 1.0 |
| `studio/athlete/athletic.glb` | MakeHuman athletic kit on the Quaternius rig | CC0 1.0 |
| `studio/athlete/kit.glb` (modular kit body) | [MakeHuman](http://www.makehumancommunity.org/) body, clothes, shoes and hair via [ara3d-data](https://www.npmjs.com/package/ara3d-data) 1.3.0, on the Quaternius rig | CC0 1.0 |
| `studio/athlete/mhr.glb` (MHR athlete) | [Meta Momentum Human Rig](https://github.com/facebookresearch/MHR) v1.2.2 body and pose correctives (licence in `studio/athlete/LICENSE-MHR.txt`), skin texture, kit and hair from the MakeHuman data above, on the Quaternius rig | Apache-2.0 (MHR), CC0 1.0 (MakeHuman parts) |
| `studio/mocap/kabaddi_mocap.glb` (`MC_*` clips) | [CMU Graphics Lab Motion Capture Database](http://mocap.cs.cmu.edu/) | Free to use, including commercially; CMU asks for a credit line |
| `workbench/src/videos_db.json` | Links and timestamps to YouTube videos (no video is stored here) | The videos belong to their channels |
| `studio/clips/kabaddi_moves.glb` and `kabaddi_moves_rootmotion.json` | Made in this repo's studio (`studio/src/moves.js`) | Same as this repo |
| Archivo (built into `game/index.html`) | [Omnibus-Type, via Fontsource](https://fontsource.org/fonts/archivo) | SIL Open Font License 1.1 |
| three.js r187 (bundled into the built HTML files) | [mrdoob/three.js](https://github.com/mrdoob/three.js) | MIT |
| `audio/*.mp3` | Generated with ElevenLabs (each file carries an ElevenLabs C2PA content credential) | Governed by the ElevenLabs terms of the account that made them. Paid plans allow commercial use; the free plan needs attribution and is non-commercial. Check the plan before shipping these publicly. |
| `super/assets/athletes/*` | Base meshes, via Objaverse: [Male Base Mesh](https://sketchfab.com/3d-models/a55c995cadc64b029fadce8072040fb8) by alexeykurash98, [Study Human Male Sculpt](https://sketchfab.com/3d-models/65836fbba6974f3cbe8fbd7bc6bebc4d) by uladzislau, [Male Human Strong Body](https://sketchfab.com/3d-models/c370d7b22dd249129acad646e04d2452) by orthovasky, [Super Hero base-mesh](https://sketchfab.com/3d-models/4539cc20ccb04d9b86b87924f0670562) by FredDrabble, [Male body base mesh](https://sketchfab.com/3d-models/9311f4f8fa1a4fe4bb0027ff7e8fd795) by mandrake_3d. Changes and the rest per file in `super/assets/licences.json` | CC BY 4.0 for the bodies |
| `super/assets/sound/*.mp3` | Original synthesis in `super/tools/sound`, with voices spoken by [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M). Per file in `super/assets/licences.json` | Project licence, Apache 2.0 for the voices |
| esbuild (build only) | [evanw/esbuild](https://github.com/evanw/esbuild) | MIT |
| Press Start 2P and Chakra Petch fonts (2D prototypes, loaded from Google Fonts) | Google Fonts | SIL Open Font License 1.1 |

CC0 needs no attribution, but credit to Quaternius is kept here as a courtesy. The built HTML files strip licence comments, so this table is the notice for three.js. The concept images and screenshots in `3d/concept/` and `*/shots/` were made for this project.

The project's own code has no licence file yet, so it stays all rights reserved until one is added.
