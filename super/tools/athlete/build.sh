#!/bin/bash
# ATHLETE_LAB is a scratch folder holding dl/lps and obja/glb, MHR_DIR the Momentum Human Rig assets. Python needs bpy, mhr, torch, scipy, pillow and fonttools, lod.mjs needs meshoptimizer.
set -e
S="$(cd "$(dirname "$0")" && pwd)"
SCULPTS="a55c995c 65836fbb c370d7b2 4539cc20 9311f4f8"
mkdir -p "$ATHLETE_LAB/out/tex" "$ATHLETE_LAB/out/lod"
cd "$ATHLETE_LAB"
python "$S/ids2.py"
python "$S/loadsculpt.py" $SCULPTS
python "$S/reg.py" $SCULPTS
for s in bodies weights drape lps assemble; do python "$S/$s.py"; done
cp out/parts.pkl out/parts0.pkl
python "$S/lodgen.py"
rm -f out/lpslk.npz
for s in hair hairtex bake bakekit export; do python "$S/$s.py"; done
