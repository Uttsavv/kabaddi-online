# Kabaddi Online

`npm run check` is the contract: lint, tests (builds in sync, asset rig, game data, moves table, licences) and the asset validator. `npm run perf` measures the raid, Raid Lab and game builds on an emulated phone against `PHONE_BUDGET` in raid/src/budget.js. `npm run test:engine` checks the Rust engine and server. CI runs all three. What they can't check:

- Phones matter: 14 to 15 athletes on screen, touch controls, landscape and portrait. Render changes go through raid/src/render.js and its quality tiers, not ad hoc renderer settings.
- Use real kabaddi words in UI and code (raid, raider, defender, tackle, dubki, bonus line, baulk line, do-or-die, all out, super raid, super tackle, revive). Rules follow Pro Kabaddi.
- UI follows design/README.md.
- workbench/gamedata.json must stay backward compatible, and workbench/versions.json is append-only: add a new version, never delete one.
