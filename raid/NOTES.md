# Kabaddi Raid: rebuild notes

Play: https://claude.ai/artifact/73r8tbPAs94MFJqne5PYWZ (styles switch in the menu, with 🎨 or G, or with #spike / #prime / #neon on the link)
Files: `kabaddi/raid/index.html` (single file), source in `kabaddi/raid/src/` (`node build.mjs` with three + esbuild).

## How it plays
- **Raiding:** a close over-the-shoulder camera (2.8 m behind, offset right, like Fortnite). The mouse or a right-thumb drag turns the view, and WASD or the left stick moves you relative to it. J or click does a hand touch, K or right-click a toe touch (past the yellow bonus line it scores the bonus), Space a dubki, Shift a sprint. Touches aim at the defender ringed in green. If they catch you, mash to drag the pile to the midline.
- **Defending:** a raised camera behind your own end line, like the endline camera in volleyball, which is the view coaches use to read spacing. You steer one linked chain, ringed in yellow. J (CHAIN) wraps it around the raider. The links turn red while it closes, and that window is when he can escape. K (HOLD) is an ankle hold up close, a thigh dive from range, or a dash near the sideline. Space switches to another chain. Joined hands block the raider unless he dubkis under them. V switches to a chain-level camera.
- **Rules (PKL):** 30-second raids, the baulk line, a bonus line with 6+ defenders, do-or-die after 2 empty raids, a super tackle when 3 or fewer defenders are left, all out +2, and revivals.
- **Stats:** SPD, STR, AGI, RAID, TKL and STAM drive speed, reach, body mass (STR), grip strength (TKL) and fatigue. You can edit them in dev mode.
- **Contact physics (`src/physics.js`):** every player is a mass whose centre of mass rides over his feet. Legs push only as hard as the mat grips, and past that feet skid. Collisions, shoves and grips act on both bodies, equal and opposite. Holds are grips with a strength that tear when pulled harder, an ankle hold pins the feet so a driving raider topples, linked hands are a rope the raider is stopped by or bursts, and a dubki goes under it. The struggle is a tug of war between the raider's legs and the holders'. The dev panel's Physics group has every constant.
- **Dev mode:** F5 (click the game first), ` or ⚙ opens about 90 live sliders. Changes are saved in the browser. Export shows the JSON to copy, because the artifact viewer blocks file downloads. Import takes pasted JSON or a file. There's also a squad editor and a CPU-vs-CPU toggle.

## Drama that never takes control
- **Hyperfocus:** at a touch, a hold, a chain closing or the final reach, the venue fades out (to white with speed lines in Spike) while the players stay sharp.
- **Close-up panel:** a corner picture-in-picture shows the moment from a second camera for about 1 s. The main view never cuts.
- **Hit-stop:** 0.07 s on contact.
- **Sound:** the crowd hushes for 0.3 s when a chain starts closing, then a drum hits on contact.
- **Replay:** a slow orbit replay of big plays plays only after the whistle, and any key skips it.
- Everything above has a dev slider, and you can set each one to 0.

## How I researched it (I can't watch video)
I read written material and didn't watch any footage:
- Haikyuu: Sakugabooru blog articles on the anime's action animation. These covered precise layouts, stylised moments set apart "like cut-ins in a videogame", and long buildup before the payoff. I also read an interview where an animator breaks down a season 2 spike scene (the background drops away so the scene is all about one player), and a Real Sound piece on how the manga uses two-page spreads, with the net or wall sitting on the page fold.
- Volleyball: articles on broadcast and endline camera use, and reviews of Haikyu!! Fly High and Just Volleyball. The reviews' main complaint about Fly High was that you control almost nothing, so here you never lose control.
- Kabaddi: Pro Kabaddi and Sportskeeda explainers on defensive positions (corners, covers, ins), chain tackles, blocks, dashes and ankle and thigh holds.

## What I checked
- **Headless Chrome, 1280×720 and 844×390 (phone landscape):** screenshots of the raid, touch, struggle, defence and chain close in all three styles, plus the dev panel. F5 opened the panel without reloading the page. No page errors.
- **Bot-played matches using real inputs:** well-timed chain closes catch the CPU raider. A raider who sprints and dubkis gets home sometimes, and one who backpedals slowly gets chain-tackled.
- **About 250 CPU-vs-CPU raids:** 25% successful, 35% tackled (about two thirds of them chain tackles), 35% empty and 5% raider out. That includes about 30 bonus points and about 10 super tackles.
- **Draw calls:** about 65 (Spike), 68 (Prime Time) and 34 (Neon). Resolution adapts to hold the frame rate.
- **Not tested on a real phone or GPU.** The headless browser renders in software, so its FPS figures don't mean anything.
