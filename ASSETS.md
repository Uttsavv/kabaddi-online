# Assets: what the game expects

This is the spec for replacing the 3D models, animation clips and other assets. A replacement that follows it should drop in with no code changes: put the new file at the same path and run `npm run build`.

## Conventions shared by every 3D file

| Rule | Value |
|---|---|
| Format | glTF 2.0 binary (`.glb`), one file per asset. No Draco or meshopt compression (the loaders are not set up for it). `KHR_mesh_quantization` and plain textures (PNG/JPEG, embedded) are fine. |
| Units | Metres. |
| Up axis | +Y. |
| Facing | The character faces **+Z**. Their left hand is on **+X**. |
| Origin | On the floor between the feet (feet at y = 0). |
| Bind pose | T-pose, arms straight out along ±X. |
| Size | Head bone at about 1.6 m, so the athlete is about 1.8 m tall. Hands at about ±0.7 to ±0.95 m in T-pose. |
| Animation rate | Any keyframe rate works; the baked kabaddi clips are 20 fps. |

## The skeleton (must match exactly)

All clips bind to bones **by name**, so a new character must use this skeleton: the Quaternius Universal Base Characters rig, which uses Unreal Engine mannequin bone names. 65 joints:

```
root
└ pelvis
  ├ spine_01 ─ spine_02 ─ spine_03
  │   ├ neck_01 ─ Head
  │   ├ clavicle_l ─ upperarm_l ─ lowerarm_l ─ hand_l
  │   │     fingers: thumb_0[1-3]_l, index_0[1-3]_l, middle_0[1-3]_l, ring_0[1-3]_l, pinky_0[1-3]_l, each ending in *_04_leaf_l
  │   └ clavicle_r ─ upperarm_r ─ lowerarm_r ─ hand_r   (same fingers, _r)
  ├ thigh_l ─ calf_l ─ foot_l ─ ball_l ─ ball_leaf_l
  └ thigh_r ─ calf_r ─ foot_r ─ ball_r ─ ball_leaf_r
```

Notes:

- Names are case-sensitive (`Head` has a capital H, everything else is lower case).
- The `root` bone carries the crouch drop and jump height in the baked clips, so keep it at the origin in the bind pose. The game moves the whole character itself; travel across the mat is not in the clips.
- The game runs IK on `upperarm/lowerarm/hand` and `thigh/calf/foot` (hand on a partner's hand in a chain, on a tagged defender, foot on the mat), and turns `spine_01..03` for upper-body twist. Bone rest orientations should match the Quaternius rig so these stay correct; the simplest way is to skin the new mesh to the existing armature from `raid/assets/athlete.glb`.
- If you bring a different rig, retarget it first. `studio/mocap/retarget.js` maps any humanoid (Mixamo FBX, CMU BVH and so on) onto this skeleton by bone direction.

## Model files

| File | Used by | What it is |
|---|---|---|
| `raid/assets/athlete.glb` (1 MB) | Raid game, Raid Lab, studio, workbench | **The athlete.** Quaternius Universal Base Characters male body plus face, eyes and hair meshes, skinned to the rig above, with 28 base animation clips embedded (below). |
| `studio/athlete/athlete_mh.glb` (3 MB) | Workbench ("Stocky athlete", body v2) | A stockier MakeHuman (CC0) body on the same rig, built by `studio/athlete/build.py` with the shape in `stocky.json`. Provisional: still choosing between this, a stylized body and a paid one. |

### How the athlete mesh is used

- The game finds the body by **mesh name matching `/SuperHero/i`** (`SuperHero_Male` today). Keep that in the name of the main body mesh, or edit `paintRegions` in `raid/src/athletes.js`.
- Team kit colours are not textures. `paintRegions` sorts body vertices into skin, jersey and shorts by their **bone weights** (torso and clavicles above 56% of height = jersey, pelvis and thighs between 40% and 60% = shorts, arms and head = skin), and a shader tints jersey and shorts with the team colours. So a new body needs normal skin weights on those bones, and its base texture should be light and fairly neutral on the torso and hips (it is multiplied by the kit colour).
- Three render styles change the material (toon, Lambert, standard PBR), so use a single base colour texture. Normal or roughness maps are ignored.
- Keep it light: there are 14 to 15 athletes on screen and it has to run on phones. Aim for under 15k triangles and one 1024 px texture per athlete.

## Animation clips

### Base clips inside `athlete.glb` (Quaternius Universal Animation Library)

The game calls these by name, so a replacement athlete file must contain clips with **these exact names** (or bring them in a separate clip file and add them to the clip list):

| Clip | Roughly used for |
|---|---|
| `Idle_Loop`, `Crouch_Idle_Loop`, `Idle_FoldArms_Loop`, `Sitting_Idle_Loop` | Standing, ready stance, waiting, bench |
| `Walk_Loop`, `Jog_Fwd_Loop`, `Sprint_Loop`, `Crouch_Fwd_Loop` | Locomotion |
| `Punch_Jab`, `Shield_Dash`, `Sword_Dash` | Hand touch, dash, lunge |
| `Push_Loop` | Struggle and push |
| `Roll`, `Slide_Start`, `Slide_Loop` | Dubki (duck under), dives |
| `Jump_Start`, `NinjaJump_Start` | Jumps |
| `Hit_Chest`, `Hit_Knockback`, `Death01`, `LayToIdle` | Being caught, falling, getting up |
| `Yes` | Celebration |

Also present but unused: `Dance_Loop`, `Interact`, `PickUp_Table`, `Punch_Cross`, `Melee_Hook`, `Slide_Exit`.

### Kabaddi moves: `studio/clips/kabaddi_moves.glb`

73 clips baked by the studio from the poses in `studio/src/moves.js`. Skeleton only, no mesh. See [`studio/clips/README.md`](studio/clips/README.md) for the full contract. In short:

- Names are `KB_<move>` for a solo move and `KB_<move>__<role>` for moves with partners (`raider`, `defender`, `left_corner`, `cover`, `right_corner`...). Partner clips are timed to each other and start on the same frame.
- 20 fps, in place. Travel across the mat is in `kabaddi_moves_rootmotion.json` as `[t, right, forward, turnDeg]` per clip.
- Fingers are not keyed.

The move list, with the real-match reference for each, is in [`data/moves/kabaddi_moves.csv`](data/moves/kabaddi_moves.csv) and [its schema](data/moves/kabaddi_moves_SCHEMA.md). `workbench/src/videos_db.json` links 358 timestamped YouTube clips of real Pro Kabaddi matches to those moves (built by `workbench/mkvideos.py` from the CSV).

### Real mocap: `studio/mocap/kabaddi_mocap.glb`

Clips named `MC_*` (walk, prowl, shuffle, duck, stance, defender stance) retargeted from the CMU motion capture database onto the rig. `mocap_info.json` describes each one. Add more by listing sources in `jobs.json` and running `studio/mocap/run.mjs`.

## Sound and music

- Sound effects are synthesised in code (`raid/src/audio.js`, `workbench/src/sound.js`), so there are no sound files to replace.
- `audio/*.mp3` are music candidates (menu, theme, raid loop, stinger, victory, variants A to D), 48 kHz, 192 kbps stereo MP3. They are not wired into the builds yet.

## 2D design assets

`design/` holds the design system: `tokens.css` / `tokens.json` (colours, type, spacing), `components.css`, the logo set in `design/logos/` and HUD icons in `design/icons/` (SVG). The workbench inlines all of these at build time, so a new SVG with the same file name replaces the old one.

## Checklist for a replacement character

1. Same 65 bone names and hierarchy, T-pose, metres, +Y up, facing +Z, feet at y = 0.
2. Main body mesh name contains `SuperHero`.
3. Torso, hips and thighs skinned to `spine_*`/`clavicle_*`, `pelvis` and `thigh_*`, with a light base texture there.
4. The 22 base clips above, under the same names.
5. Export as `.glb`, save over `raid/assets/athlete.glb`, run `npm run build`, and open `workbench/index.html` to check it in the Animations tab.
