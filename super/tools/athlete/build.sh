#!/bin/bash
# ATHLETE_LAB is a scratch folder: dl/mh holds the MakeHuman base.obj and its caucasian-male-young and universal-male-young-maxmuscle-averageweight targets, MHR_DIR the Momentum Human Rig assets. Python needs bpy, mhr, torch, scipy, pillow and fonttools, lod.mjs needs meshoptimizer.
# FACES=1 redoes tools/athlete/faces from art/Portraits.png as well; that needs mediapipe, dl/esrgan.pth and dl/face_landmarker.task.
set -e
S="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$ATHLETE_LAB/out/tex" "$ATHLETE_LAB/out/lod"
cd "$ATHLETE_LAB"
[ -z "$FACES" ] || python "$S/portraits.py"
python "$S/anatomy.py"
python "$S/reg.py" mh
for s in heads bodies weights assemble; do python "$S/$s.py"; done
cp out/parts.pkl out/parts0.pkl
for s in hair lodgen hairtex bake bakekit export; do python "$S/$s.py"; done
raw="$(mktemp -d)" && mkdir -p "$raw/super/assets" && cp -r "$S/../../assets/athletes" "$raw/super/assets/" && python "$S/squad.py" "$raw"
