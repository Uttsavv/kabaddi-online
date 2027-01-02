"""surfaces.py <unpacked ambientCG 1K-JPG folders> <out>: one row a material, left normal xy and roughness, right colour against its own mean."""
import sys, numpy as np
from PIL import Image

SRC, OUT = sys.argv[1:3]
LAYERS = ('Concrete031', 'Plastic010', 'Metal009', 'Rubber004')
N = 512


def load(name, kind):
    im = Image.open(f'{SRC}/{name}/{name}_1K-JPG_{kind}.jpg').convert('RGB')
    w, h = im.size
    return np.asarray(im.crop((0, 0, min(w, h), min(w, h))).resize((N, N), Image.LANCZOS), np.float32)


rows = []
for name in LAYERS:
    normal, rough, colour = load(name, 'NormalGL'), load(name, 'Roughness')[..., :1], load(name, 'Color').mean(-1, keepdims=True)
    rows.append(np.concatenate([np.concatenate([normal[..., :2], rough], -1), np.repeat(np.clip(colour / colour.mean() * 128, 0, 255), 3, -1)], 1))
Image.fromarray(np.concatenate(rows).round().clip(0, 255).astype(np.uint8)).save(f'{OUT}/surface.webp', quality=88, method=6)
