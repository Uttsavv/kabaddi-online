#!/bin/bash
# ATHLETE_LAB is a scratch folder: dl/shoe.glb is Shopify's Materials Variants Shoe, dl/scan.npz holds the realistic male of Blender Studio's Human Base Meshes, MHR_DIR the Momentum Human Rig assets. Python needs bpy, mhr, torch, scipy, pillow and fonttools, lod.mjs needs meshoptimizer.
# FACES=1 redoes tools/athlete/faces from art/Portraits.png as well; that needs mediapipe, dl/esrgan.pth and dl/face_landmarker.task.
set -e
S="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$ATHLETE_LAB/out/tex" "$ATHLETE_LAB/out/lod"
cd "$ATHLETE_LAB"
[ -z "$FACES" ] || python "$S/portraits.py"
python "$S/scan.py"
node "$S/acts.ts" poses.json
for s in heads bodies weights sculpt; do python "$S/$s.py"; done
for p in stand crunch reach turn; do python "$S/cloth.py" $p & done; wait
python "$S/assemble.py"
rm out/cloth_*.pc2
cp out/parts.pkl out/parts0.pkl
for s in hair lodgen hairtex bake bakekit export; do python "$S/$s.py"; done
