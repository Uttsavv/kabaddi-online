"""Extend UV islands for filtered Cycles previews of the runtime kit."""
from pathlib import Path
import sys
from PIL import Image
import numpy as np
from scipy.ndimage import distance_transform_edt

work = Path(sys.argv[-1])
mask = np.array(Image.open(work/'strip0.png'))[:,:,3]==0
assert mask.mean()<.8
iy,ix = distance_transform_edt(mask,return_distances=False,return_indices=True)
for i in range(14):
    pixels = np.asarray(Image.open(work/f'strip{i}.png'))[iy,ix,:3]
    Image.fromarray(pixels).save(work/f'kit{i}.jpg',quality=94,subsampling=0)
height = np.asarray(Image.open(work/'relief.png'))[iy,ix,0]
Image.fromarray(height).save(work/'height.png')
