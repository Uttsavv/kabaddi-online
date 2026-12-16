"""Bake the runtime dye, complexion and head tile into Blender preview materials."""
from PIL import Image
import json,sys
from pathlib import Path
import numpy as np
work = Path(sys.argv[-1])
def load(i):
    return np.array(Image.open(work/f'image{i}').convert('RGB'),dtype=np.float32)/255
def linear(rgb):
    return np.where(rgb<.04045,rgb/12.92,((rgb+.055)/1.055)**2.4)
def dye(c):
    return linear(np.array(list(bytes.fromhex(c[1:])))/255)
base,mask,atlas = load(0),load(1),load(2)
red,green = mask[:,:,0:1],mask[:,:,1:2]
for p in json.loads((work/'lineup.json').read_text())['players']:
    i = p['id']
    r,c = divmod(i,4)
    rgb = base.copy()
    # Keep the base neckline, which shares the bottom of this UV quadrant.
    rgb[:412,:512] = atlas[r*512:r*512+412,c*512:(c+1)*512]
    rgb = linear(rgb)
    k = np.clip((rgb[:,:,0:1]-rgb[:,:,2:3]-.02)/.13,0,1)
    k = k*k*(3-2*k)
    shirt = dye(p['team'])*np.clip(rgb[:,:,0:1]/.855,.65,1.18)
    shorts = dye(p['shorts'])*np.clip(rgb[:,:,2:3]/.056,.68,1.03)
    rgb = (1-red-green)*rgb*(1-k+k*p['skin'])+red*shirt+green*shorts
    srgb = np.maximum(0,1.055*rgb.clip(0,1)**(1/2.4)-.055)
    Image.fromarray((255*srgb).astype(np.uint8)).save(work/f'kit{i}.jpg',quality=96,subsampling=0)
