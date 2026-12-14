# Kabaddi move clips (baked from the studio)

`kabaddi_moves.glb` holds 73 animation clips for the same rig as `kabaddi/raid/assets/athlete.glb`
(Quaternius Universal Base Characters skeleton). It contains the skeleton only, no mesh: load it and add its
`animations` to the clip list. Tracks bind by bone name, so they play on the existing athletes as they are.

```js
const g = await new GLTFLoader().parseAsync(movesArrayBuffer, '');
for (const a of g.animations) clips[a.name] = a;   // e.g. clips.KB_raid_toe_touch__raider
```

- Names: `KB_<move>` for one-player moves, `KB_<move>__<role>` when the move has partners
  (raider, corner, cover, left_cover...). Partner clips are timed to each other: start them on the same frame.
- 20 fps, in place. The crouch drop and jumps are baked into the `root` bone, so place the player's root on the mat as now.
- Travel across the mat is NOT in the clip. `kabaddi_moves_rootmotion.json` gives it per clip as
  `[t, right, forward, turnDeg]` in the player's start frame, if you want to drive the body from the clip.
- Fingers are not keyed; they keep whatever the previous clip left.

## Glitch found while building this (worth fixing in the game)
three.js's AnimationMixer skips writing a bone when the clip value has not changed since its last write.
`Athletes.update` turns the spine (twist) and runs hand/foot IK on top of the mixer every frame. On any
frame where the clip pose holds still (a `clampWhenFinished` clip that has ended, a paused or very slow clip),
the mixer does not restore those bones, so the twist and IK are applied on top of last frame's result and pile
up: spines keep turning and arms drift. Fix: save each bone's quaternion right after `mixer.update`, and restore
it at the start of the next update before calling `mixer.update` (see `kabaddi/studio/src/engine.js`, evalBody).

Rebuild the clips after editing moves: `node build.mjs && node bakerun.mjs` in a copy of `kabaddi/studio`
with `three`, `esbuild` and `playwright-core` installed.
