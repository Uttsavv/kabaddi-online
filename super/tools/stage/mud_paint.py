import sys, numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter as G, map_coordinates
from paint import *

A = Atlas(2048)
rng = np.random.default_rng(4)
c3 = lambda *c: np.array(c, float)
flat = lambda h, w, c: np.ones((h, w, 1)) * c3(*c)
at = lambda n, h, w, k=1.: map_coordinates(n, np.meshgrid(np.arange(h) * k % (len(n) - 1), np.arange(w) * k % (len(n) - 1), indexing='ij'), order=1)
N4, N8, N30, N90 = tile(512, 4, 1), tile(512, 8, 2), tile(512, 30, 3, 4), tile(512, 90, 4, 2)


def grime(c, seed, foot=.35, streaks=.25):
    h, w = c.shape[:2]; y = np.linspace(0, 1, h)[:, None]; n = tile(512, 5, seed); m = at(n, h, w)
    s = map_coordinates(tile(512, 40, seed + 1, 3), np.meshgrid(np.arange(h) * .08 % 511, np.arange(w) * 1. % 511, indexing='ij'), order=1)
    c = c * (1 - streaks * sm(.55, .9, s) * sm(1, .1, y + .3 * m))[..., None]
    return mix(c, c3(.23, .115, .055) * (0.7 + .5 * at(N30, h, w))[..., None], np.clip(sm(.74, 1.02, y + .22 * (m - .5)) * foot * 1.6, 0, .9))


def plaster(colour, seed, chips=.5, brick=None):
    h = w = 512; n = tile(512, 6, seed); f = tile(512, 60, seed + 3, 3)
    c = flat(h, w, colour) * (.80 + .28 * n + .12 * f)[..., None]
    c = mix(c, c * 0.62 + .03, sm(.60, .75, tile(512, 9, seed + 5)) * .5)
    if brick is not None:
        e = tile(512, 5, seed + 7, 6); y = np.linspace(0, 1, h)[:, None]; k = sm(.72, .745, e + chips * .22 * y)
        edge = np.clip(G(k, 2) - k, 0, 1); c = mix(c, brick, k); c *= (1 - .9 * edge)[..., None]
    return c


def bricks(seed):
    h = w = 512; Y, X = np.mgrid[0:h, 0:w] / 512.; r = np.random.default_rng(seed); rows = 20; row = np.floor(Y * rows).astype(int); u = X * 8 + .5 * (row % 2) + .02 * at(N8, h, w); col = np.floor(u).astype(int) % 8
    t = r.random((rows, 8, 3)); k = t[row, col]; ed = np.minimum(np.minimum(u % 1, 1 - u % 1) * 2.4, np.minimum(Y * rows % 1, 1 - Y * rows % 1)); ed += (at(N90, h, w) - .5) * .12
    b = mix(flat(h, w, (.30, .095, .045)), flat(h, w, (.40, .17, .085)), k[..., 0]) * (.65 + .6 * k[..., 1])[..., None] * (.75 + .5 * at(N30, h, w))[..., None]
    return mix(flat(h, w, (.27, .22, .165)) * (.7 + .5 * at(N90, h, w))[..., None], b, sm(.06, .16, ed))


BR = bricks(8)
A.put('blue', 0, 0, grime(plaster((.22, .44, .52), 21, .55, BR), 31))
A.put('white', 512, 0, grime(plaster((.66, .60, .49), 22, .6, BR), 32))
A.put('brick', 1024, 0, grime(BR, 33))
Y, X = np.mgrid[0:512, 0:512] / 512.
mud = flat(512, 512, (.40, .235, .125)) * (.72 + .35 * N8 + .2 * N30)[..., None]
w1, w2, _ = worley(512, 9, 5); mud *= (1 - .45 * sm(.05, .0, w2 - w1) * sm(.4, .7, N4))[..., None]
A.put('mudwall', 1536, 0, grime(mud, 34, .2, .15))

row = Y * 14; col = X * 22; k = (row % 1); t = np.random.default_rng(3).random((14, 22)); tt = t[np.floor(row).astype(int), np.floor(col).astype(int)]
arc = np.sqrt(np.clip(1 - ((col % 1) * 2 - 1) ** 2, 0, 1)); shade = (.35 + .65 * arc) * (.45 + .6 * sm(0, .5, 1 - k + .2 * arc))
A.put('tiles', 0, 512, flat(512, 512, (.36, .13, .07)) * (shade * (.6 + .7 * tt) * (.7 + .5 * N8))[..., None])
r = np.random.default_rng(9)
pic = Image.new('RGB', (1024, 1024), (70, 52, 30)); d = ImageDraw.Draw(pic)
for i in range(9000):
    y = i / 9000 * 1150 - 60; x = r.uniform(0, 1024); L = r.uniform(40, 130); a = r.normal(0, .16); v = r.uniform(.45, 1.25); d.line([x, y, x + np.sin(a) * L, y + np.cos(a) * L], fill=tuple(int(q * v) for q in (170, 132, 80)), width=int(r.choice([2, 3, 4])))
A.put('thatch', 512, 512, (np.array(pic.resize((512, 512), Image.LANCZOS)) / 255.) ** 2 * .9)

stone = worley(512, 7, 12); s = np.random.default_rng(6).random(49)[stone[2]]
c = mix(flat(512, 512, (.20, .17, .14)), flat(512, 512, (.42, .33, .24)), s) * (.65 + .55 * N30)[..., None]
A.put('stone', 1024, 512, grime(c * (.28 + .72 * sm(.02, .16, stone[1] - stone[0]))[..., None], 35, .45, .1))

def leaves(kind, seed, n=1024):
    r = np.random.default_rng(seed); im = Image.new('RGBA', (n, n)); d = ImageDraw.Draw(im); cx = cy = n / 2
    def leaf(x, y, a, L, wd, v):
        base = {'neem': (74, 104, 34), 'peepal': (92, 128, 46)}[kind]; w = r.uniform(-14, 16); col = tuple(int(np.clip((q + w * (1.3 if i == 0 else .6)) * v, 0, 255)) for i, q in enumerate(base)); pts = []
        t = np.linspace(0, 1, 7); prof = np.sin(np.pi * t ** (.8 if kind == 'neem' else .55)) * (1 if kind == 'neem' else np.where(t > .82, .5, 1))
        bend = r.normal(0, .25)
        for s in (1, -1):
            for q in (range(7) if s > 0 else range(6, -1, -1)):
                an = a + bend * t[q]; pts.append((x + np.cos(an) * L * t[q] - np.sin(an) * wd * prof[q] * s, y + np.sin(an) * L * t[q] + np.cos(an) * wd * prof[q] * s))
        d.polygon(pts, fill=col + (255,)); d.line([(x, y), (x + np.cos(a + bend) * L * .9, y + np.sin(a + bend) * L * .9)], fill=tuple(int(q * 1.25) for q in col) + (255,), width=2)
    twigs = 15 if kind == 'neem' else 24
    for depth in range(3):
        for i in range(twigs):
            a = r.uniform(0, 6.28); L = n * r.uniform(.22, .44); x0, y0 = cx + r.normal(0, n * .05), cy + r.normal(0, n * .05); v = (.45, .72, 1.05)[depth] * r.uniform(.85, 1.12)
            pts = [(x0 + np.cos(a + .5 * q) * L * q, y0 + np.sin(a + .5 * q) * L * q + 40 * q * q) for q in np.linspace(0, 1, 9)]; d.line(pts, fill=(70, 52, 34, 255), width=4)
            for j, (x, y) in enumerate(pts[1:]):
                for s in (-1, 1): leaf(x, y, a + .5 * j / 8 + s * r.uniform(.7, 1.25), n * (.10 if kind == 'neem' else .085) * r.uniform(.7, 1.1), n * (.013 if kind == 'neem' else .034), v)
            leaf(*pts[-1], a + .5, n * .09, n * (.013 if kind == 'neem' else .034), v)
    o = np.array(im.resize((512, 512), Image.LANCZOS)) / 255.; return o[..., :3] ** 2, o[..., 3]
for k, (kind, seed) in enumerate((('neem', 1), ('neem', 2), ('peepal', 3))):
    c, a = leaves(kind, seed); A.put(f'leaf{k}', *((1536, 512), (0, 1024), (512, 1024))[k], c, a, 6)

h, w = 512, 192; ridg = map_coordinates(tile(512, 14, 40, 5), np.meshgrid(np.arange(h) * .35, np.arange(w) * 2.2 % 511, indexing='ij'), order=1)
A.put('bark', 1024, 1024, flat(h, w, (.17, .115, .075)) * (.25 + 1.1 * sm(.25, .8, ridg) + .2 * at(N30, h, w))[..., None])

def door(colour, seed):
    h, w = 512, 256; Y, X = np.mgrid[0:h, 0:w]; c = flat(h, w, colour) * (.7 + .4 * map_coordinates(N30, [Y * .1, X * 1.7 % 511], order=1))[..., None]
    f = np.ones((h, w))
    for x in (0, 126, 250): f *= 1 - .8 * sm(4, 1, abs(X - x - 2))
    for px in (22, 146):
        for y0, y1 in ((30, 160), (184, 320), (344, 484)):
            inside = (X > px) & (X < px + 86) & (Y > y0) & (Y < y1); edge = np.minimum(np.minimum(X - px, px + 86 - X), np.minimum(Y - y0, y1 - Y)); f *= np.where(inside, .72 + .28 * sm(0, 9, edge), 1); f = np.where(inside & (edge < 4) & (Y - y0 < 5), 1.25, f)
    c *= f[..., None]; worn = sm(.62, .8, at(tile(512, 12, seed), h, w)); c = mix(c, flat(h, w, (.20, .13, .08)), worn * .7); return grime(c, seed + 1, .5, .3)
A.put('door', 1216, 1024, door((.05, .20, .24), 50)); A.put('door2', 1472, 1024, door((.26, .10, .05), 53))
h, w = 256, 256; Y, X = np.mgrid[0:h, 0:w]; bars = np.maximum(sm(6, 3, abs(X % 42 - 21)), sm(5, 2, abs(Y % 84 - 42))); fr = np.minimum(np.minimum(X, w - X), np.minimum(Y, h - Y)) < 22
A.put('window', 1728, 1024, np.where(fr[..., None], c3(.07, .22, .22) * (.8 + .4 * at(N30, h, w))[..., None], mix(flat(h, w, (.012, .011, .010)), flat(h, w, (.10, .09, .07)), bars)))

def metal(colour, seed, h=256, w=256):
    n = at(tile(512, 7, seed), h, w); c = flat(h, w, colour) * (.8 + .3 * n)[..., None]; c = mix(c, flat(h, w, (.10, .045, .02)), sm(.68, .8, at(tile(512, 16, seed + 1), h, w)) * .8); Y = np.linspace(0, 1, h)[:, None]
    return mix(c, flat(h, w, (.30, .17, .09)), .2 + .4 * sm(.4, 1, Y + .3 * n))
A.put('red', 1728, 1280, metal((.42, .035, .02), 60, 128, 128)); A.put('iron', 1856, 1280, metal((.05, .05, .055), 62, 128, 128))

h, w = 256, 1024; Y, X = np.mgrid[0:h, 0:w]; c = metal((.02, .15, .30), 64, h, w); 
band = (abs(Y - 26) < 14) | (abs(Y - h + 26) < 14); chev = ((X + abs(Y % 52 - 26)) // 26 % 2 == 0); c = np.where((band & chev)[..., None], c3(.62, .36, .04) * (.8 + .3 * at(N30, h, w))[..., None], c)
c = np.where((band & ~chev)[..., None], c3(.50, .05, .03) * (.8 + .3 * at(N30, h, w))[..., None], c)
c = mix(c, c3(.72, .66, .50), lettering(w, h, 'JAI KISAN', 150, 5, 100) * .92)
for x in (70, w - 70):
    for k in range(8):
        a = k * np.pi / 4; c = np.where((np.hypot(X - x - 24 * np.cos(a), (Y - 128 - 24 * np.sin(a))) < 13)[..., None], c3(.60, .10, .16) if k % 2 else c3(.66, .60, .5), c)
    c = np.where((np.hypot(X - x, Y - 128) < 13)[..., None], c3(.70, .42, .03), c)
A.put('trolley', 0, 1536, mix(c, c3(.28, .16, .09), .18 + .3 * sm(150, 256, Y + 40 * at(N8, h, w))))
def cloth(text, bg, fg, edge, seed, h=128, w=1024):
    Y, X = np.mgrid[0:h, 0:w]; c = flat(h, w, bg); c = np.where((np.minimum(Y, h - 1 - Y) < 9)[..., None], c3(*edge), c); c = mix(c, c3(*fg), lettering(w, h, text, int(h * .62), seed, 96)); fold = map_coordinates(tile(512, 9, seed), np.meshgrid(np.arange(h) * .15, np.arange(w) * .5, indexing='ij'), order=1); return c * (.62 + .55 * fold)[..., None]
SAY = [('GRAM KABADDI MELA', (.62, .54, .40), (.42, .03, .02), (.42, .03, .02)), ('DHANPURA AKHARA', (.60, .30, .03), (.03, .04, .14), (.03, .04, .14)), ('KHETWALI SEED STORE', (.03, .20, .13), (.68, .60, .40), (.60, .34, .03))]
for i, (t, a, b, e) in enumerate(SAY): A.put(f'cloth{i}', 1024, 1536 + 128 * i, cloth(t, a, b, e, 70 + i))

r = np.random.default_rng(12); pic = Image.new('RGB', (512, 512), (120, 92, 48)); d = ImageDraw.Draw(pic)
for i in range(5000): x, y = r.uniform(-20, 532, 2); a = r.uniform(-.9, .9) + (np.pi if r.random() < .5 else 0); L = r.uniform(20, 70); v = r.uniform(.45, 1.2); d.line([x, y, x + np.cos(a) * L, y + np.sin(a) * L], fill=tuple(int(q * v) for q in (205, 165, 92)), width=int(r.choice([1, 2, 3])))
A.put('hay', 0, 1792, (np.array(pic.resize((256, 256), Image.LANCZOS)) / 255.) ** 2)
h = w = 256; Y, X = np.mgrid[0:h, 0:w]; wv = np.where(((X // 16 + Y // 16) % 2 == 0), .5 + .5 * abs(np.sin(X * np.pi / 8)), .5 + .5 * abs(np.sin(Y * np.pi / 8))); A.put('jute', 256, 1792, flat(h, w, (.46, .34, .19)) * (wv * (.7 + .4 * at(N30, h, w)))[..., None])
im = Image.new('RGBA', (1024, 512)); d = ImageDraw.Draw(im)
for i in range(420):
    x = 512 + r.normal(0, 190); a = r.normal(0, .4) + (x - 512) / 900; L = r.uniform(120, 460); v = r.uniform(.6, 1.2); g = r.random(); col = tuple(int((p * (1 - g) + q * g) * v) for p, q in zip((104, 122, 48), (176, 146, 78))); b = r.uniform(3, 8); tip = (x + np.sin(a) * L + np.sign(a) * L * .12, 512 - np.cos(a) * L)
    m = (x + np.sin(a) * L * .55, 512 - np.cos(a) * L * .62); d.polygon([(x - b, 512), (m[0] - b * .7, m[1]), tip, (m[0] + b * .7, m[1]), (x + b, 512)], fill=col + (255,))
o = np.array(im.resize((512, 256), Image.LANCZOS)) / 255.; A.put('grass', 512, 1792, o[..., :3] ** 2, o[..., 3], 4)

labels = np.concatenate([lettering(512, 128, t, 92, 80 + i, 118, 800, 3, .5) for i, t in enumerate(('BAULK LINE', 'BONUS LINE'))], 1); A.put('labels', 1024, 1920, labels[..., None] * np.ones(3), None, 0)
h, w = 64, 512; Y, X = np.mgrid[0:h, 0:w]; FL = np.array([(.55, .05, .03), (.64, .40, .03), (.05, .26, .10), (.64, .58, .45), (.03, .15, .36), (.60, .20, .02), (.42, .04, .20), (.10, .34, .38)])
u = X % 64 / 64.; tri = (Y > 5) & (abs(u - .5) < .46 * (1 - (Y - 5) / 57.)); c = np.where((Y <= 6)[..., None], c3(.30, .24, .16), FL[X // 64] * (.75 + .5 * abs(np.sin(u * 7 + X // 64)))[..., None])
A.put('flags', 1984, 1024, c.transpose(1, 0, 2), (tri | (Y <= 6)).T.astype(float), 1)
A.put('tin', 1728, 1408, metal((.36, .33, .29), 66, 64, 128) * (.55 + .45 * np.sin(np.arange(128) * np.pi / 8) ** 2)[None, :, None])
h = w = 128; Y, X = np.mgrid[0:h, 0:w]; R = np.hypot(X - 63.5, Y - 63.5); th = np.arctan2(Y - 63.5, X - 63.5); c = flat(h, w, (.022, .021, .022)) * (.8 + .7 * (np.sin(th * 40) > 0) * (R > 50))[..., None]
c = np.where((R < 34)[..., None], c3(.50, .34, .05) * (.7 + .4 * (R / 34))[..., None], c); c = np.where((R < 11)[..., None], c3(.10, .05, .03), c)
A.put('wheel', 1856, 1408, mix(c, flat(h, w, (.26, .15, .08)), .25 + .2 * at(N8, h, w)), (R < 63).astype(float), 1)
h, w = 64, 128; Y, X = np.mgrid[0:h, 0:w]; A.put('rope', 1728, 1472, flat(h, w, (.55, .43, .27)) * (.4 + .6 * (.5 + .5 * np.sin((X + Y * .8) * np.pi / 8)))[..., None])

E3 = 1024; f1, f2, f3 = tile(E3, 5, 101, 7, .58), tile(E3, 40, 102, 5), tile(E3, 150, 103, 3)
w1, w2, wi = worley(E3, 46, 104); peb = sm(.30, .10, w1) * (np.random.default_rng(2).random(46 * 46)[wi] > .80); p1, _, pi = worley(E3, 120, 105); peb2 = sm(.36, .12, p1) * (np.random.default_rng(3).random(120 * 120)[pi] > .72)
c1, c2, _ = worley(E3, 9, 106); warp = map_coordinates(c2 - c1, np.array(np.mgrid[0:E3, 0:E3], float) + (np.stack([f2, f1]) - .5) * 60, order=1, mode='wrap'); crack = sm(.035, .0, warp) * sm(.45, .6, f1)
r = np.random.default_rng(7); feet = np.zeros((E3, E3))
for _ in range(90):
    x, y = r.integers(0, E3, 2); t = r.uniform(0, 6.28); yy, xx = np.mgrid[-34:35, -34:35]; a, b = xx * np.cos(t) + yy * np.sin(t), -xx * np.sin(t) + yy * np.cos(t); m = np.maximum(sm(1, .75, np.hypot((a + 9) / 13, b / 9.)), sm(1, .75, np.hypot((a - 14) / 9, b / 8.))) * r.uniform(.3, .9); ix = np.ix_((np.arange(-34, 35) + y) % E3, (np.arange(-34, 35) + x) % E3); feet[ix] = np.maximum(feet[ix], m)
H = f1 * 5 + f2 * 1.6 + f3 * .5 + peb * 1.6 + peb2 * .8 - crack * 2.4 - feet * 1.1
dx, dy = [(np.roll(H, -1, a) - np.roll(H, 1, a)) * .55 for a in (1, 0)]
cav = np.clip(.45 + (H - G(H, 9, mode='wrap')) * .34 + (f1 - .5) * .35 + peb * .12, 0, 1)
Image.fromarray((np.dstack([np.clip(.5 + dx, 0, 1), np.clip(.5 + dy, 0, 1), cav]) * 255).astype(np.uint8)).save(f'{sys.argv[1]}/floor.webp', quality=45, method=6)
A.save(f'{sys.argv[1]}/atlas.webp', 62)
import json, os
json.dump(A.cells, open(f'{sys.argv[2]}/mud_cells.json', 'w')); print('earth', os.path.getsize(f'{sys.argv[1]}/floor.webp'))
Image.fromarray((np.clip(A.rgb * A.a[..., None], 0, 1) ** .45 * 255).astype(np.uint8)).resize((1400, 1400)).save(f'{sys.argv[2]}/mud_atlas.jpg')
