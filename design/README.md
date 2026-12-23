# Kabaddi Online

Kabaddi Online is a fast, online kabaddi game for the web, built in three.js. This system is how it looks and moves: the game HUD, the menus, and the Kabaddi Studio animation workbench.

The feeling we are after is a dusty village court at full volume, drawn like a sports anime. Saffron and sky blue on a deep slate ground, a condensed italic face that leans forward like a raider over the midline, and big moments that smash onto the screen and hold still for a beat. Everything else stays quiet, so the big moments land.

## Principles

1. **One hot thing on screen.** Kesari (saffron) marks the single most important element: the primary action (play, save), an active toggle, the home team. Navigation and selection are never kesari. If two things are kesari, one of them is wrong.
2. **Lean in.** The raid slant (`--slant`, -10°) is the brand's one signature shape. It is used on the score bug, game chips, call-outs, the game CTA and the mark. Tool panels in Studio stay upright.
3. **Steps, not strokes.** Areas are separated by stepping surfaces (`ground` → `surface-1` → `surface-2` → `surface-3`), not by outlines. Hairlines (`line`) only where spacing cannot do the job.
4. **Selection is a neutral fill.** A selected tab, row or option gets `surface-3` with `ink` text. No underlines, no coloured side stripes, no glow, no gradient borders. Kesari fill is only for toggled-on controls (chips, play, checkboxes).
5. **Quiet until it isn't.** Hover and selection take 140 ms. Game events get the full anime treatment: smash in, hit-stop, hold, leave.
6. **Indian, not costume.** Indian flavour comes from the colour names, the court, the chant in Devanagari and the sport itself. No mandalas, paisley or rangoli wallpaper behind the UI.

## Voice

Short, sporty, plain. Sentence case in tools ("Remove key here", "Copy move as JSON"), uppercase only in the display face for game moments ("SUPER TACKLE", "DO OR DIE"). Use the real kabaddi words: raid, raider, defender, tackle, bonus line, baulk line, lobby, do-or-die, all out, super raid, super tackle, revive. Hindi appears in the chant (कबड्डी कबड्डी) and colour names, never in instructions.

## Colour

Two themes: **Dark** (the default, used by the game and Studio) and **Light** (for menus, docs and the web landing page). Dark is listed first; everything inherits from it.

| Role | Token | Dark | Light | Use |
| --- | --- | --- | --- | --- |
| Ground | `ground` | #0E1014 | #F5F1EA | App background |
| Panel | `surface-1` | #16191F | #FFFFFF | Panels, sidebars |
| Raised | `surface-2` | #1F232B | #EDE7DD | Inputs, secondary buttons, hover |
| Pressed | `surface-3` | #2A2F38 | #E2DACC | Tracks, pressed |
| Text | `ink` / `ink-muted` | #F2F0EC / #9AA3B2 | #16181D / #5A6270 | Copy |
| Brand | `kesari` | #FF7A1A | #FF7A1A | Saffron. Primary fill, home team |
| Away | `aasmani` | #38C8F5 | #38C8F5 | Sky blue. Away team |
| Points | `haldi` | #FFC53D | #FFC53D | Turmeric gold. Points, bonus, focus |
| Success | `jeet` | #3CCF7A | #1A7F48 | Point scored, saved |
| Danger | `out` | #FF5A68 | #C8283A | Out, errors, last 5 s |

**Team colours.** Home is **Kesari** (saffron), away is **Aasmani** (sky). They sit on opposite sides of the colour wheel and differ in lightness, so they stay apart for colour-blind players and on the blue mat. Team chips use the `-ink` tokens for their labels (7:1 and up).

**Saffron as text.** `kesari` itself is a fill. When saffron must be read as text, use `kesari-text` (#FF8A33 on dark, #A84300 on light), which passes 4.5:1 on panels in both themes. The same goes for `aasmani-text` and `haldi-text`.

**Court.** `court-mat` (#2440B4) is the pro mat blue with `court-lobby` strips and `court-line` white markings. `court-mitti` (#A8683F) is the traditional clay court for village arenas. Court colours do not change with the theme.

**Super Raid HUD.** No plates. Score, breath and icons sit straight on the picture in **Sofia Sans Extra Condensed 800**, upright. While a raid is live there are no words, only icons, numbers, colour and motion. Words appear between raids and as the Zone opens, one at a time, painted behind the players (`super/src/stage/banner.ts`). Other tools keep `hud-plate` (#0B0D11) with `shadow-hud`.

**Never:** violet or lavender outside a clean dodge and the Zone, blue-to-purple gradients, neon glows, or a second accent colour invented for one screen.

## Type

One family does almost everything: **Archivo**, a variable grotesque with width and weight axes.

- **Display: Archivo Black Italic at its narrowest width** (weight 800 to 900, `font-stretch: var(--display-width)`, which is 62%). Heavy and leaning, like a jersey number. Logo, titles, HUD numerals, chips, call-outs. Italic is the action voice (scores, call-outs, game CTA); upright 900 is for titles and headings.
- **UI: Archivo at normal width**, 400 to 600. Everything you read in tools: rows, labels, descriptions, buttons.
- **Chant: Mukta** 700. The raid chant and Hindi words.
- **Mono: JetBrains Mono** 500. Bone names, timecodes, JSON.

All are Google Fonts, loaded by `tokens.css` and `components/bundle.css`. Because `font:` shorthand resets the width, always set `font-stretch: var(--display-width)` after it on display text. Numbers in scores, clocks and durations use tabular figures.

| Style | Size / line | Face | Use |
| --- | --- | --- | --- |
| `display-xl` | 96 / 0.9 | Archivo 900 italic, 62% | Call-outs, title screen |
| `score` | 72 / 1 | Archivo 900 italic, 62% | Score bug |
| `display-l` | 64 / 0.92 | Archivo 900, 62% | Screen titles |
| `title` | 36 / 1 | Archivo 900, 62% | Panel titles (clip name) |
| `heading` | 22 / 1.1 | Archivo 800, 62% | Section headings |
| `hud-label` | 14 / 1, +0.06em | Archivo 800 caps, 62% | HUD labels, chips |
| `body` | 15 / 22 | Archivo 400 | Reading text |
| `label` | 13 / 18 | Archivo 500 | Form labels |
| `caption` | 12 / 16, +0.08em | Archivo 600 caps | Group headers |
| `chant` | 28 / 1.1 | Mukta 700 | कबड्डी कबड्डी |

## Space, radius and shape

A 4px grid: `space-1` 4, `space-2` 8, `space-3` 12, `space-4` 16, `space-5` 20, `space-6` 24, `space-8` 32, `space-12` 48, `space-16` 64. Panels pad `space-5` on desktop and `space-4` on phones; groups inside a panel sit `space-6` apart.

Radii: `radius-xs` 4 (chips, HUD plates), `radius-sm` 6 (inputs), `radius-md` 10 (buttons, rows), `radius-lg` 14 (panels), `radius-pill` for thumbs and toggles. Slanted elements use `radius-xs` so the lean stays sharp.

The raid slant: apply `transform: skewX(var(--slant))` to the block and `skewX(calc(var(--slant) * -1))` to its label.

## Logo

The wordmark is **KABADDI** in ink over **ONLINE** in kesari, set in Archivo Black Italic at 62% width and drawn as outlines (no font needed). It continues the Kabaddi Studio lockup, now leaning forward. Files are in **Logos**:

- `wordmark-stacked-ondark.svg` / `-onlight.svg`: the main lockup.
- `wordmark-horizontal-ondark.svg` / `-onlight.svg`: for headers and narrow bars.
- `chant-lockup-ondark.svg` / `-onlight.svg`: कबड्डी over the name, for the title screen and social.
- `mark.svg`: the slanted kesari plate with a K, for favicons, app icons and loading.

Keep clear space equal to the height of the O in ONLINE. Don't recolour ONLINE, outline the letters, add a gradient, or set the lockup upright. Kabaddi Studio uses the same lockup with STUDIO in place of ONLINE.

## Iconography

24px grid, 2px stroke, round caps and joins, no fills, drawn in `currentColor`. Use Lucide for generic UI (search, settings, close) since it shares the same stroke, and the kabaddi set in **Icons** for the sport: raid, tackle, bonus, do-or-die, super-tackle, raid-clock, chant, revive, out, all-out. The asset files are drawn in kesari so they show on the page; in code, inline them and set `stroke="currentColor"`. No emoji in the UI.

## Motion

Two speeds. **Interface** motion is quick and quiet: `dur-fast` (140 ms) on `ease-out` for hover and selection, `dur-base` (220 ms) for panels and toasts. **Game** motion is anime: impact moments smash in on `ease-snap`, score digits roll on `ease-punch`, and everything leaves on `ease-in`.

The impact beat for a big event (super tackle, all out, super raid):

1. Hit-stop: freeze the 3D scene for 70 ms (`dur-instant` is 80 ms).
2. Impact frame: one 60 ms frame with the scene brightened, speed lines behind the call-out.
3. Smash: the call-out enters from the left over `dur-base` on `ease-snap`, with a 2 to 4px camera shake.
4. Hold for `dur-hold` (900 ms), then leave over `dur-fast` on `ease-in`.

No fade-in on every element, no parallax on text, no looping idle wobble on UI. With `prefers-reduced-motion`, durations drop to 0, call-outs appear in place and the camera does not shake.

## Tool chrome (Studio and workbench)

The tools borrow from Blender and Linear, not from the game. They should feel like an instrument panel: compact, flat, calm.

- **App bar.** 38px on `ground`. The mark at 18px, "Kabaddi" in Archivo 700 13px with "Workbench" in `ink-faint`, the File, Window and Help menus, then the workspaces (Characters, World, Game, Project), then the quality tier, Stats and Play on the right. The italic wordmark and the slant belong to the game, not the tool header.
- **Editor tabs.** The editors of the current workspace, under the app bar, as document tabs with a Lucide icon: Archivo 500 12px, `ink-muted`; selected `surface-2` with `ink`, weight 600. No underline. The editor's one-line description sits after the tabs in `ink-faint`. workbench/src/shell.js lists the workspaces and descriptions, and a test keeps every editor in one.
- **Docks.** The library (left) and Details (right) are titled panels that resize by dragging their edge, collapse to a 28px strip and remember their size. Details has a search box that filters rows by label.
- **Status bar.** 24px on `ground`: Find editor (Ctrl K), how to drive the current editor, and the save state.
- **Library.** Group labels are 10.5px uppercase, 0.08em tracking, `ink-faint`. Rows are single-line on desktop; selected row is `surface-3`. The status dot is the only colour in a row.
- **Inspector.** Collapsible sections with a 26px `surface-2` header in Archivo 600 12px and a `ink-faint` chevron. Labels right-aligned at 11px in `ink-muted`; values in JetBrains Mono.
- **Display type in tools.** Archivo 800 at `--display-width` only for the current clip's title in the viewport and for headings on the Design page.
- **Not allowed in tools:** two-colour wordmarks, accent underlines on tabs, accent side stripes, gradients, glows, violet.

## Components

Every component is plain CSS in `components/bundle.css` (prefix `ko-`) that reads only these tokens, so the game, Studio and the workbench can all use it without a framework. Studio parts: AppBar, Button, SegmentedControl, Tabs, ListRow, Panel, Slider, Transport, Toast. Game parts: ScoreBug, RaidClock, Callout, Chip.

## Using it in the code

Copy `tokens.css` and `components.css` from the project's `kabaddi/design/` folder, link both, and set `data-theme="light"` on `<html>` for the light theme (dark is the default). Use the tokens by name, for example `background: var(--surface-1)`, and never paste hex values into component CSS.
