"""Shared brushes for the hand-made pictures of the two smaller grounds."""
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from scipy.ndimage import map_coordinates, gaussian_filter as G

FONT = '/home/user/kabaddi-online/node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-%s.woff2'
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
mix = lambda a, b, t: np.asarray(a) * (1 - np.asarray(t)[..., None]) + np.asarray(b) * np.asarray(t)[..., None]


def tile(n, f, seed, oct=5, gain=.5, m=None):
    m = m or n; r = np.random.default_rng(seed); o = np.zeros((n, m)); amp = 1
    for _ in range(oct):
        if f >= n: break
        g = np.pad(r.random((f, f)), 3, mode='wrap')
        o += amp * map_coordinates(g, np.meshgrid(np.arange(n) / n * f + 3, np.arange(m) / m * f + 3, indexing='ij'), order=3); amp *= gain; f *= 2
    return (o - o.min()) / np.ptp(o)


def worley(n, f, seed):
    from scipy.spatial import cKDTree
    r = np.random.default_rng(seed); p = (np.stack(np.meshgrid(np.arange(f), np.arange(f), indexing='ij'), -1) + r.random((f, f, 2))) / f
    p = p.reshape(-1, 2); k = len(p); p = np.concatenate([p + [i, j] for i in (-1, 0, 1) for j in (-1, 0, 1)]); c = (np.arange(n) + .5) / n
    d, i = cKDTree(p).query(np.stack(np.meshgrid(c, c, indexing='ij'), -1).reshape(-1, 2), k=2)
    return d[:, 0].reshape(n, n) * f, d[:, 1].reshape(n, n) * f, (i[:, 0] % k).reshape(n, n)


def font(px, wd=100, wt=900, slant='normal'):
    f = ImageFont.truetype(FONT % slant, px); f.set_variation_by_axes([wt if 'eight' in str(a.get('name')) else wd for a in f.get_variation_axes()]); return f


def lettering(w, h, text, px, seed, wd=90, wt=800, wobble=2.2, dry=.35, tracking=0):
    """Coverage of words painted by hand: letters that wander, with a drying brush."""
    r = np.random.default_rng(seed); im = Image.new('L', (w, h)); d = ImageDraw.Draw(im); f = font(px, wd, wt)
    L = sum(d.textlength(c, font=f) + tracking for c in text)
    if L > w * .94: return lettering(w, h, text, int(px * w * .94 / L), seed, wd, wt, wobble, dry, tracking)
    x = (w - L) / 2
    for c in text:
        g = Image.new('L', (w, h)); ImageDraw.Draw(g).text((x, h / 2 + r.normal(0, px * .012)), c, font=f, fill=255, anchor='lm')
        im = Image.fromarray(np.maximum(np.array(im), np.array(g.rotate(r.normal(0, .8), center=(x, h / 2), resample=Image.BICUBIC)))); x += d.textlength(c, font=f) + tracking
    a = np.array(im) / 255.; Y, X = np.mgrid[0:h, 0:w].astype(float); n = tile(256, 6, seed); big = map_coordinates(n, [Y * .9 % 255, X * .9 % 255], order=1) - .5; big2 = map_coordinates(n, [(Y * .8 + 91) % 255, (X * .8 + 40) % 255], order=1) - .5
    a = map_coordinates(a, [Y + big * wobble * 2, X + big2 * wobble * 2], order=1)
    streak = map_coordinates(tile(256, 40, seed + 1, 2), [Y * 1.3 % 255, X * .12 % 255], order=1)
    return a * (1 - dry * sm(.55, .85, streak))


class Atlas:
    """Named rectangles of one picture. Colour is linear while painting and stored as its square root."""
    def __init__(self, size): self.size, self.rgb, self.a, self.cells = size, np.zeros((size, size, 3)), np.ones((size, size)), {}
    def put(self, name, x, y, rgb, a=None, inset=3):
        rgb = np.asarray(rgb); h, w = rgb.shape[:2]; assert x + w <= self.size and y + h <= self.size, name
        self.rgb[y:y + h, x:x + w] = rgb
        if a is not None: self.a[y:y + h, x:x + w] = a
        s = self.size; self.cells[name] = ((x + inset) / s, 1 - (y + h - inset) / s, (x + w - inset) / s, 1 - (y + inset) / s)
    def save(self, path, quality=84):
        from scipy.ndimage import distance_transform_edt
        import os
        hole = self.a < .4; i = distance_transform_edt(hole, return_distances=False, return_indices=True); rgb = np.where(hole[..., None], self.rgb[i[0], i[1]], self.rgb)
        o = np.dstack([np.sqrt(np.clip(rgb, 0, 1)), self.a]); Image.fromarray((np.clip(o, 0, 1) * 255 + .5).astype(np.uint8)).save(path, quality=quality, alpha_quality=70, method=6, exact=True); print(path, os.path.getsize(path))
