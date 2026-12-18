# Basic movement for the full squads

Open [Workbench](../workbench/index.html#animations) → **Characters → Animations**.
**Basics** comes first in **Game actions** and opens on **Walk** in profile.
Switch between **Detail · v12** and **Match · v11**, choose a player from either
squad and switch the lead. Select **Right arm** or **Left arm** to follow the
elbow, wrist and fingers. Side and three-quarter views look from the selected
arm's side. Use comma and period to step 1/30 s.

**Joint angles** follows the main athlete on both sides. Arm raise is measured
from the trunk. Elbow, wrist and knee bend are angles between adjacent links.
Middle finger reports the middle knuckle. The remaining signed readings use the
rig's parent-relative rest axes. Clavicle lift and forward rotation use mirrored
signs so that left and right can be read together.

The default Walk, Run and two ready slots preview the roster motions on v11 and
v12. Their saved clip IDs, speed, blends and editable slot controls remain in
place. Other assignments and older bodies use the clip library. **All clips**
plays the library with joint corrections. For original transforms, choose the
clip in **Models** and select **Raw motion**. Models also offers side-by-side
body comparison and the static **Standing** pose with **Inspect face**.

[Workbench playback](Movement-Workbench.mp4) shows v12 in orange from the front and
v11 in blue from the side with opposite leads. Arm close-ups start at 33.64 s and
half speed starts at 43.12 s. [Blender playback](Movement-Blender.mp4) shows the
same studies in clay from the front, profile and rear three-quarter views. Half
speed starts at 33.64 s. The cuts between marked studies are deliberate. In
[Movement.blend](Movement.blend), scrub these ranges at 25 fps or set a preview
range for a single loop. The clay view keeps the athletes at rig scale. Workbench
applies each player's height, kit, hair and eye tracking.

| Study | Frames | What to watch |
| --- | --- | --- |
| Standing | 1–140 | The hips shift under the shoulders. Both shoes stay flat. |
| Step into position, raider | 141–230 | Load the support foot before moving the lead foot. Set the trail foot and return. |
| Step into position, defender | 231–320 | Widen one foot at a time. Keep the hands clear of the rising thighs. |
| Raider ready | 321–400 | Staggered feet, reach on the lead side, head level. |
| Defender ready | 401–480 | Weight inside the wider base, both hands available. |
| Walk | 481–507 | Opposite arm and leg, heel contact, forefoot roll and double support. |
| Run | 508–524 | Elbows drive past the ribs. Both feet clear the mat between contacts. |
| Walk from rest and stop | 525–659 | Short first step, build speed, shorten the last step and settle. |
| Run from rest and stop | 660–761 | Check the first push, recovery, braking and final plant in profile. |
| Friendly wave | 762–841 | The shoulder opens the bend plane, the palm turns out and the hand softens on return. |

## What changed and why

- Both roster rigs put the left arm along +X, with the palm down and thumb toward
  +Z in bind. Bone-local axes differ on the two sides. The shin already points
  about 6° back. Measure the links in the parent rest frames before solving.
  MHR wrist twist weights feed the lower arm on this skeleton. A separate twist
  bone is unavailable. Rotate the forearm before adding small wrist deviations.
- The reference clips use a different hip and ankle offset. At 0.10 s in the
  embedded v11 Walk_Loop, spine redistribution alone moved the left wrist
  about 66 mm forward. Isolating elbow hinge repair moved it about 5 mm sideways.
  A valid elbow angle alone says little about that path. The new curves use
  the roster's own bind pose and share the bend across pelvis and spine.
  Applying the reference clip translation fit again would change ankle height.
- In the first dressed pass the fingers could cross the shorts as the hip
  shifted away from the support side. The shoulder now opens slightly through
  transfer. The new elbow arcs come from shoulder rotation and mirrored flexion.
  The game keeps the authored bend planes unless procedural targets intervene.
  Contact IK still goes through hinge repair. Skin weights, player keys and
  corrective shapes are unchanged.
- The walking foot lands further ahead of the pelvis. The torso rises over the
  support foot before the heel lifts and the knee folds. Elbow flexion and
  finger curl lag the opposite leg. The hand follows a shorter arc, with a
  small lift and forward roll at the clavicle.
- In processed clips, the clavicle follows the reach while the upper arm keeps
  its direction in chest space. The rig bounds backward extension at 62°.
  A near-straight arm hanging at the side rotates about the shoulder-to-wrist
  line to guide the elbow forward without dragging the hand sideways. Reaches
  across the chest and overhead keep their original bend plane.
- Transfer axial wrist rotation into available forearm roll first. Playback
  caps residual twist at 6°, flexion and extension at 40°, and side deviation
  at 20°. These are animation targets. The source-file bounds are wider.
  Hands with no finger motion open during reaches and relax as they drop.
  An authored gesture takes precedence. All three joints of every finger and
  thumb have separate bounds in the mirrored rest frame.
- `raid/src/movement.js` samples absolute time. The game builds five shared
  mixer clips once on roster load. Walk and run use 60 or more samples/s,
  standing and ready use 15. Forward velocity and player height set cadence.
  Workbench uses the same curves directly and follows root travel. The two
  step studies, starts and stops, and wave are inspection sequences. Live
  play uses crossfades in response to input. The specialist sprint, shuffle,
  backpedal, chain contacts, raids and tackles still have their own paths.

## Walk and run references

I measured the shoulder, elbow, wrist and pelvic markers in the CMU Graphics Lab
[walk 35_01](https://mocap.cs.cmu.edu/search.php?subjectnumber=35) and
[run 09_01](https://mocap.cs.cmu.edu/search.php?subjectnumber=9) in the
direction of travel. The captures informed the timing and ranges. The game
generates its own curves. For the timing between pelvis, back and ribs, see
[The coordinated movement of the spine and pelvis during running](https://www.sciencedirect.com/science/article/pii/S0167945715300646).

On the roster rig, measure forward lean along the line from the midpoint
between the hips to the midpoint between the shoulders. In Run this changes
from about 8° on rebound to 12° during loading. The shoulder line banks about
5° either side of level. The elbow opens as the arm trails and folds as the
hand comes up, spanning roughly 92–120°. In Walk the shoulder bank is smaller
and the arm hangs longer. These values describe this athlete at the default
cadence. Avoid hard-coding them as universal joint limits.

## Kabaddi playback

- `raid/src/kabaddiPose.js` eases fast changes of direction on cached clip
  copies. It samples the neighbours 50 ms each side because sparse keys can
  span entire holds. The source GLBs and root travel stay unchanged.
- A loaded foot turns with the knee. The correction fades as the heel rises.
  The shoe mesh controls ground height on walking and stance takes. Airborne
  moves retain their authored lift.
- For a touch, fingers extend before contact. For a hold the fingers close
  around the target. The respect gesture lowers the hips and tips the torso
  before the wrist reaches down. For the huddle, check the gap between heads
  and the alternating arm heights from above.
- In Workbench, inspect tags and holds with Partners and Travel enabled.
  The final wrist targets follow the other player's bones after both
  players move. Their surface offsets approximate body thickness. A player
  beyond arm's reach can still miss. A custom pose edit on the reaching
  player takes precedence over this adjustment.

## Acceptance checks for the next move

These are project targets at unit scale. Sample both leads on both meshes at
60 Hz or higher. Run `node --test test/movement.test.mjs test/anatomy.test.mjs` and compare skinned
frames at normal and half speed. Check the seam and scrub backwards too.

| Measure | Target |
| --- | --- |
| Elbow plane | The signed upper-arm × forearm normal has dot product above 0.96 with the shoulder's carried hinge axis. Successive normals have dot product above 0.97. |
| Wrist and fingers | Forearm to wrist–middle knuckle angle stays below 0.39 rad (22.4°). In standing, palms face inward with dot product above 0.90 and the middle fingertip curls over 20 mm toward the palm. |
| Wave | From 1.05 to 2.20 s the palm normal has forward component above 0.80 and the wrist clears its elbow by 200 mm. |
| Weight transfer | Standing pelvis travel spans 75–110 mm laterally. Apply the full role-specific ranges in `raid/src/posture.js` at every ready sample, including gaze and support margin. |
| Contact | Lowest shoe vertex within 2 mm of the floor in non-running studies. No penetration over 2 mm. Run flight clears 10 mm. From 11% of stride through toe-off the ball joint drifts less than 1 mm in court space. |
| Walking knee | Land below 17°, accept weight below 22°, extend through support and recover to 50–65° at three quarters of the cycle. |
| Timing | Walk covers 1.26 m in 1.08 s with 62% support per foot. Run covers 2.21 m in 0.68 s with 36% support. Both start and finish the timed bouts at rest. |
| Replay | Local transforms match within 0.00001 across the seam and repeat exactly on seek. Preserve stride phase through walk/run changes. After the first 0.2 s of a mixer transition each wrist and ankle stays within 9 mm of the study in straight travel. |

The surface test samples the broad-legged build with correctives active. It flags
clusters of four or more hand vertices sharing 8.3 mm cells with thigh or torso
vertices. This is a proximity check. It can miss triangle crossings and still
needs an oblique view. Verify each new interaction with its actual IK targets.
The straight-stride contact tolerance does not cover an abrupt turn or an
interrupted blend. In the review pass the ready knee averages ranged from
62° to 64° and the run reached about 32 mm of flight clearance.

### Rebuild the review

Use Blender 4.5, Node, Chrome and FFmpeg with drawtext from the repository root. The Blender script
creates a separate study from the editable rig in Roster.blend. It writes only
the new file to the temporary directory. It transfers rest-relative rotations
and corrective and eyelid weights. The original roster GLBs supply the rig
and skins and need no rebake for a curve edit.

```sh
work=$(mktemp -d)
node art/movement.mjs "$work/movement.json"
"$BLENDER" -b art/Roster.blend --python-exit-code 1 -P art/movement.py -- "$work"
"$BLENDER" -b "$work/Movement.blend" -o "$work/blender/####" -a
for dir in raid raidlab workbench; do
  (cd "$dir" && node build.mjs && cp dist/index.html index.html)
done
node art/review_movement.mjs "$work"
python3 art/movement_reels.py "$work"
npm run check
npm run perf
```

The viewport capture writes matching 25 fps sequences for front and side,
then two shorter close-up sequences. Pair front with side and hands with
reverse. Review at 25 fps and again at 12.5 fps before replacing evidence.

---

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
Set BLENDER to the executable path when Blender is outside PATH. The `--roster` turntable
and face review run in [Baku](https://github.com/anomalyco/baku) (`ba`; set BA when it is
outside PATH). Run the following from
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
