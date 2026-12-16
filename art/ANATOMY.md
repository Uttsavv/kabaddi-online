# Kabaddi athlete review · orange v4

**First pass — give the legs more load-bearing mass and soften the outer chest.** In the front view of Chain shuffle at 2.17 s, the jersey flares into the sleeves while the thighs narrow abruptly below the shorts. The calves end in thin, straight stalks above broad shoes. Keep the reach. Change the contours before changing bone lengths.

## Shape in Blender

Measured on the main body mesh in the exported T-pose, excluding separate hair. H is sole-to-crown height. Widths are horizontal triangle sections, left leg only below the hips. These are comparisons between assets, not human norms.

| Bind measurement | v3 League | v4 Fit |
| --- | ---: | ---: |
| Fingertip span / H | 116% | 102% |
| Torso width × depth at 70% H | 27.2 × 17.5% H | 18.8 × 11.5% H |
| Shoulder pivot spacing / H | 27.6% | 24.3% |
| Thigh width at 42% H | 11.8% H | 8.9% H |
| Calf width at 20% H | 8.3% H | 6.1% H |
| Lower shin width at 9% H | 3.8% H | 3.0% H |

Fit already lost considerable torso depth. Its shoulder spacing spans **2.72 thigh widths** versus 2.34 on League. For the next sculpt, try 2.4–2.5 with Fit’s pivots fixed. At H = 1.745 m that means a 170–177 mm thigh versus 156 mm now. Treat this as a silhouette trial for both builds.

- **Pelvis to knee.** Carry glute volume behind the hip sockets. Fill the inner thigh under the shorts and continue the outer quad past the hem. Keep a low inner quad bulge above the kneecap. Fit drops from 156 mm at 42% H to 105 mm at 35% H. Add fullness through that lower stretch so the hem stops reading as a hard step. Preserve the hollow behind the knee.
- **Calf to shoe.** Keep the calf belly high, fuller and slightly lower on the inside. Broaden the soleus below it. Try 118–123 mm at 20% H and 60–64 mm at 9% H, up from 106 and 52 mm. Keep the shin ridge in front. Narrow the Achilles locally at the back, then fan it into the heel. Show the ankle bones above the collar, outer one lower. In profile, check the bend from shin into instep and a distinct heel behind the joint. Avoid scaling the shoe with the shin.
- **Ribs, back and neck.** Round the side ribs under the armpit. Pull in the outer pec and sleeve corner, leaving a distinct deltoid cap. Keep shallow shoulder-blade planes and sweep the lats toward the waist. Preserve depth behind the sternum. Slope the traps down from the neck and leave daylight between jaw and shoulder in a reach.
- **Arm and elbow.** Taper the deltoid into the upper arm. Keep a bony point behind the elbow, a crease in front and the forearm swell just below it toward the thumb. Check the wrist taper with the tape hidden.

## Pose and skinning checks

Replayed the original workbench study in `workbench/src/footwork.js` on `studio/athlete/fit.glb` at unit scale. Sides below are the defender’s.

1. **Track the knees.** At 2.17 s both feet point straight ahead. The right knee is 37 mm outside its ankle and the left is 40 mm inside its ankle in front view. Check from overhead too. Aim each knee pole along that leg’s intended toe direction under load. Set the foot angle before planting and keep it stable through transfer.
2. **Check contact at the sole.** At 2.17 s the right sole is on the mat and the left is about 6 mm up, landing by 2.30 s. At 2.05 s the left heel and forefoot are both 46 mm up. The study holds both shoes flat through swing. Try a small heel release and forefoot push-off, then settle the receiving sole. Check for sliding or gaps against a lit floor through reversal. Keep the planted foot fixed.
3. **Keep the defender ready to move.** At 2.17 s knee flexion is about 58° right and 53° left, measured from straight. Use this as a comparison frame. For an excessively folded stance, check pelvis drop and cumulative spine bend in profile. Share the lowering across hip, knee and ankle. Keep the eyes on the raider and reserve the deep fold for a dubki.
4. **Isolate twists.** Bend each elbow alone to 90° with palms forward at rest. The forearm should come forward and the elbow point stay behind. Then test the chain reach and wrist turn. Check mirrored bone axes and elbow poles if the skeleton bends backward. If the bones track but the surface spirals, inspect twist weights and joint loops. Repeat at the knee with the kneecap facing along the thigh’s bend plane.

For each new body, compare front, side and rear at matched height in bind, loaded stance, swing and landing. Check the untextured silhouette first, then the kit at phone size.

Anatomy reference — [Human Anatomy (OERI)](https://med.libretexts.org/Bookshelves/Anatomy_and_Physiology/Human_Anatomy_(OERI)), §6.5 on the thoracic cage, [§§8.6–8.7 on movement and joints](https://med.libretexts.org/Bookshelves/Anatomy_and_Physiology/Human_Anatomy_(OERI)/08:_Joints) and [§§10.4–10.7 on trunk and limb muscles](https://med.libretexts.org/Bookshelves/Anatomy_and_Physiology/Human_Anatomy_(OERI)/10:_Muscular_System). All trial dimensions are art direction.

## Blender builds from this pass

Run `blender -b --factory-startup --python-exit-code 1 -P art/squad.py` from the repository root. The script takes the Fit GLB as input and writes the Raider and Cover GLBs and editable Blender files. Rebuild the workbench to inline them. The Blender files open in the armature rest position, with material regions for inspection. The workbench adds the printed kit.

The new builds bring the shoulder pivots inward with the deltoids and retain the original upper arm and forearm lengths. These are measured cross-section widths in millimetres at fixed heights above the sole, rounded to the nearest millimetre. Measurements come from triangle intersections in the bind mesh. The shin measurement is above the ankle joint.

| Section | Fit v4 | Raider v5 | Cover v6 |
| --- | ---: | ---: | ---: |
| Lower shin at 157 mm | 52 | 77 | 77 |
| Calf at 349 mm | 106 | 130 | 138 |
| Knee at 540 mm | 87 | 110 | 117 |
| Lower thigh at 611 mm | 105 | 137 | 144 |
| Thigh at 733 mm | 156 | 186 | 192 |
| Torso at 1220 mm | 327 | 312 | 326 |

The builds share the head, footwear and clip library. Use Models → Standing with Clay enabled for shape checks. Raider stance and Defender stance isolate the new poses from the existing clips. The original archive still includes exaggerated crouches.

## Court athlete · v9 and v10

The first Court release used v9 (MHR LOD 3) for matches and v10 (LOD 2) for close inspection.
Both use the same joint positions. The fitted strip and compression layer share the body
surface, so joint corrections move the kit with the athlete. The court shoes have their own
foot and ball weights. The zero-strength occlusion slot stores dye masks for the home and
away strips and facial hair. External viewers display the home strip without a number.

Open `art/Court.blend` to inspect the detail mesh, rig, packed textures and corrective shape
keys. The game drives the keys using joint angles after IK. In Blender the sliders can be
inspected individually. The GLBs come from the scripts, so a rebuild replaces manual edits.

To rebuild, use Blender 4.5, Node, Chrome and Python 3.12 with `mhr==1.2.2`, SciPy and Pillow.
Use `npm run build:athlete` once if the MakeHuman data is missing from the cache.
Set BLENDER to the executable path when Blender is outside PATH. Run the following from
the repository root with MHR assets stored outside the checkout.

```sh
mkdir -p "$HOME/.cache/kabaddi/mhr"
(cd "$HOME/.cache/kabaddi/mhr" && mhr-download-assets --lod 2 && mhr-download-assets --lod 3)
python3 studio/athlete/court.py "$HOME/.cache/kabaddi/mhr/assets"
for dir in raid raidlab workbench; do
  (cd "$dir" && node build.mjs && cp dist/index.html index.html)
done
npm run check
npm run perf
```

## Full squads · v11 and v12

Raid and Raid Lab use v11. Workbench opens the detailed v12 on the Models tab.
Choose a player in the right panel, then switch angles, poses or clips. In Players,
select Both teams to check kit contrast. Previously saved selections remain available.

Each entry in `studio/athlete/roster.json` corresponds to one player key, one portrait and
one shoe palette. The game matches names first and falls back to the squad slot for a renamed
player. The 14 existing identities share a rig and 32 joint corrections. Height scales the
entire athlete uniformly. Each build changes mass around the existing joints in the bind pose.
The face controls adjust width, jaw, chin length, nose, bridge and eye spacing. The nine
`contour` values in millimetres control temples, cheekbones, jaw corners, chin width,
chin projection, forehead slope, lid opening, outer eye corner and brow depth. Build
controls adjust chest, waist, arms and legs. Keep the roster order stable across both
resolutions.

### Kit and movement review

Compare **Standing** and **Defender stance** from the front and side. Check
the raised collar against the neck and follow the waistband around the body.
The shorts should have a continuous front panel in both poses. The small
gathers belong near the outside hip. [View the kit from three angles](Roster-kit.png).

`art/tailor.py` smooths the shirt over the abdomen and cuts the collar,
cuffs, waistband and turned hems into the skinned mesh. The new vertices
inherit joint weights, UVs and morphs. The front of the shorts has its own
shading so the underlying skin creases stay hidden in a crouch. The cloth
moves with the rig. There is no separate cloth simulation.

`_pattern` stores the original position above the sole and distance to the
closest garment edge. The match shader in `raid/src/kitFabric.js` uses these
coordinates for borders and printing. The red and green channels of the
roster dye texture store contact shading and fold height. `art/kit_bake.mjs`
runs the same shader in UV space using the project's browser launcher.
Blender uses one colour map per player and a shared relief map. Standalone
GLB viewers show a plain fallback kit.

For a moving clip, compare **Raw motion** with **Workbench**. In the processed
pose, `spreadSpine` shares forward reach with the pelvis while preserving
the world position of the hip midpoint and the orientation of both thighs.
It limits the transfer by the available hip rotation on both sides. The three
spine bones share the remaining bend and twist, with more turn at the ribs.
In matches this runs before the hands reach for their targets. The final
joint limits and pose corrections still apply. `test/mobility.test.mjs`
checks ankle displacement from the transfer alone across the embedded,
mocap and kabaddi clips. It also checks that the dubki, hand touch, waist
hold and thigh dive use the hinge. Source animation sliding is a separate issue.

### Portraits and animation

The upper left quadrant of the body UV layout is the head. The shoe texture stores 14 head
tiles in reading order and 14 rows of shoe colours in the two remaining tiles. The game
selects them together. Hair volume follows the skull normals above the temples. Jersey
names and numbers are printed at runtime, including after a roster edit.

The first 14 tiles in `art/Portraits.png` are original AI-generated references.
`art/Portraits.json` stores their normalized MediaPipe face landmarks in the same order.
`studio/athlete/portraits.py` fits those points to MHR's eye, nose, lip and jaw loops
in millimetres, then blends the temples, ears and hairline in bind space. The landmarks
are baked inputs. Rebuilding does not require MediaPipe. To inspect the result, open
Workbench → Models → v12, select a player in the Standing pose and choose **Inspect face**.

The Eyes mesh replaces the MHR eye fills. The body and Eyes use the same
`Player_i` and `Blink_i` weights at both resolutions. The upper lid unfolds
over the cornea and the lower lid rises slightly. The texture bake removes
the portrait's open eye from the moving lid margins. `raid/src/groom.js`
binds beard and moustache fibres to the face so they move with the lips and jaw.

`raid/src/face.js` runs each player's blink clock independently. After the
pose settles, defenders track the raider. The raider favours a holder or the
intended tag target and otherwise watches a nearby defender. The direction
in head space offsets the iris texture on the curved eye surface. The sampled
height contracts with the opening so the iris keeps its apparent diameter.
Focus, Strain and Relief drive the brows, cheeks, mouth and jaw.

**Inspect face** runs a six-second study with a moving target and staged
contact. In Blender, open **Raid and tackle**, switch to camera view and use
Material Preview or Rendered shading to see the animated eyes. Scrub frames
1–180 at 30 fps. The study samples the same procedural controls as Workbench.
Frame 88 shows the contact blink, 104 the hold and 157 the release.
[Watch Arjun's close-up](Roster-blink.mp4) or compare the
[Blender key frames](Roster-expressions.png).

In `art/Roster.blend`, choose the **Head turntables** scene, switch to camera view
and scrub frames 1–360 for a complete rotation. The first frame faces forward.
`Roster-Cobras.png` and `Roster-Hawks.png` show eight angles at 45° intervals,
then views from above and below. Each column follows a single player.

In the full lineup scene, each player groups the body, eyes, hair and footwear.
Hide both team collections and enable **Editable rig and player keys** to edit
the shared rig. Set the same Player key to 1 on SuperHero_Court and Eyes, with
other Player keys set to 0. The game selects the texture tile and generates the
fibres at runtime. The posed studies include both. Exporting the rig directly
from Blender omits the game's identity and corrective metadata.

With the prerequisites above, run `python3 studio/athlete/court.py "$HOME/.cache/kabaddi/mhr/assets" --roster`
to rebuild both roster GLBs and the Blender file. The review renders front, side, back,
portrait and shoe views. Front, portrait, profile and shoe sheets are saved under `art/Roster-*.png`.
Rebuild the three HTML files and run the checks above after changing the assets.
