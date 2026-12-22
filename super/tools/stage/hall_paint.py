import sys, json, os, numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter as G, map_coordinates
from paint import *

OUT, WORK = sys.argv[1:3]
A = Atlas(2048)
c3 = lambda *c: np.array(c, float)
flat = lambda h, w, c: np.ones((h, w, 1)) * c3(*c)
at = lambda n, h, w, k=1., s=0: map_coordinates(n, np.meshgrid((np.arange(h) * k + s) % (len(n) - 1), (np.arange(w) * k + s * 1.7) % (len(n) - 1), indexing='ij'), order=1)
N5, N9, N40, N120 = tile(512, 5, 1), tile(512, 9, 2), tile(512, 40, 3, 4), tile(512, 120, 4, 2)
drips = lambda h, w, seed: map_coordinates(tile(512, 36, seed, 3), np.meshgrid(np.arange(h) * .07 % 511, np.arange(w) * 1. % 511, indexing='ij'), order=1)

h = w = 512; Y, X = np.mgrid[0:h, 0:w] / 512.
c = flat(h, w, (.60, .52, .36)) * (.84 + .16 * N5 + .10 * N40)[..., None]
c = mix(c, c * c3(.62, .56, .46), sm(.52, .8, drips(h, w, 5)) * sm(1, 0, Y) * .8); damp = sm(.62, .70, N9 + .10 * (N40 - .5)); c = mix(c, c * c3(.72, .66, .56), damp * .55); c = mix(c, flat(h, w, (.68, .66, .60)), sm(.80, .84, tile(512, 7, 9, 6)) * .7)
A.put('cream', 0, 0, c)
d = flat(h, w, (.045, .165, .175)) * (.80 + .22 * N5 + .10 * N40)[..., None]; d = mix(d, flat(h, w, (.40, .36, .27)), sm(.80, .83, tile(512, 11, 12, 6) + .12 * sm(.75, 1, Y))); d = mix(d, flat(h, w, (.10, .085, .065)), sm(.78, 1.05, Y + .25 * (N9 - .5)) * .6); d = np.where((Y < .035)[..., None], c3(.42, .06, .035) * (.8 + .3 * N40)[..., None], d)
A.put('dado', 512, 0, d)
c = flat(h, w, (.30, .29, .265)) * (.70 + .30 * N5 + .22 * N40 + .10 * N120)[..., None]; c = mix(c, c * .55, sm(.60, .78, N9) * .5); crack = worley(512, 4, 8); c *= (1 - .6 * sm(.02, .0, crack[1] - crack[0] + .05 * (N40 - .5)) * sm(.5, .62, N5))[..., None]
A.put('concrete', 1024, 0, c)
u = Y * 5; k = np.floor(u).astype(int); rnd = np.random.default_rng(4).random(5)[k]; grain = map_coordinates(tile(512, 30, 21, 5), [(Y * 512 * 3.1 + rnd * 300) % 511, (X * 512 * .16 + rnd * 200) % 511], order=1)
c = mix(flat(h, w, (.27, .135, .055)), flat(h, w, (.42, .24, .11)), grain) * (.72 + .45 * rnd)[..., None]; c = mix(c, flat(h, w, (.34, .27, .19)), sm(.55, .75, N9) * .45); c *= (1 - .8 * sm(.05, .015, np.minimum(u % 1, 1 - u % 1)))[..., None]
A.put('plank', 1536, 0, c)
A.put('roof', 0, 512, flat(h, w, (.23, .25, .25)) * ((.45 + .55 * np.sin(X * np.pi * 16) ** 2) * (.75 + .3 * N5) * (1 - .5 * sm(.012, .004, abs(Y - .5))))[..., None] * 1.)
rust = mix(flat(256, 256, (.16, .19, .20)), flat(256, 256, (.17, .07, .03)), sm(.66, .78, at(tile(512, 14, 31), 256, 256))); A.put('steel', 512, 512, rust * (.8 + .3 * at(N40, 256, 256))[..., None])
A.put('white', 768, 512, flat(256, 256, (.62, .62, .58)) * (.85 + .2 * at(N9, 256, 256))[..., None])
A.put('tube', 512, 768, flat(256, 256, (.80, .97, .94)) * (.55 + .45 * np.exp(-((np.arange(256)[:, None] - 128) / 70.) ** 2))[..., None])
A.put('net', 768, 768, flat(256, 256, (.10, .10, .11)) * (.7 + .5 * at(N40, 256, 256))[..., None])

h, w = 512, 512; Y, X = np.mgrid[0:h, 0:w]; sky = mix(flat(h, w, (.66, .78, .95)), flat(h, w, (.95, .93, .84)), Y / h) * (.88 + .2 * at(N5, h, w))[..., None]; tree = sm(.44, .52, at(tile(512, 9, 41, 6), h, w) * .55 + .75 * (Y / h) - .12); sky = mix(sky, flat(h, w, (.22, .32, .13)) * (.6 + .9 * at(N40, h, w))[..., None], tree * .85)
r = np.random.default_rng(6); px, py = X * 6 // w, Y * 4 // h; pane = r.random((4, 6)); dirt = pane[py, px]; sky *= (.62 + .38 * dirt)[..., None]; sky = np.where((dirt < .10)[..., None], c3(.42, .34, .20) * (.8 + .3 * at(N40, h, w))[..., None], sky); sky = np.where((dirt > .955)[..., None], np.minimum(sky * 1.5, 1), sky)
bar = np.minimum(np.minimum(X % (w / 6), w / 6 - X % (w / 6)), np.minimum(Y % (h / 4), h / 4 - Y % (h / 4))); edge = np.minimum(np.minimum(X, w - 1 - X), np.minimum(Y, h - 1 - Y)); sky *= sm(3, 7, bar)[..., None] * .97 + .03; sky = np.where((edge < 16)[..., None], c3(.05, .06, .055), sky)
A.put('window', 1024, 512, sky)
h, w = 512, 256; Y, X = np.mgrid[0:h, 0:w]; c = flat(h, w, (.05, .15, .20)) * (.75 + .35 * at(N9, h, w))[..., None]
for x in (0, 126, 252): c *= (1 - .8 * sm(4, 1, abs(X - x - 1)))[..., None]
for x0 in (20, 146):
    for y0, y1 in ((26, 190), (300, 486)): i = (X > x0) & (X < x0 + 88) & (Y > y0) & (Y < y1); e = np.minimum(np.minimum(X - x0, x0 + 88 - X), np.minimum(Y - y0, y1 - Y)); c *= np.where(i, .7 + .3 * sm(0, 8, e), 1)[..., None]
A.put('door', 1536, 512, mix(c, flat(h, w, (.30, .27, .2)), sm(.70, .78, at(tile(512, 15, 51, 5), h, w)) * .8))

h, w = 512, 1024; b = flat(h, w, (.020, .062, .048)) * (.75 + .4 * at(N9, h, w))[..., None]; Y, X = np.mgrid[0:h, 0:w]; edge = np.minimum(np.minimum(X, w - 1 - X), np.minimum(Y, h - 1 - Y)); smear = at(tile(512, 7, 61), h, w) * at(N40, h, w, .4)
b = mix(b, flat(h, w, (.40, .42, .38)), sm(.25, .8, smear) * .16)
def word(b, t, x, y, bw, bh, px, col, seed, wt=700): b[y:y + bh, x:x + bw] = mix(b[y:y + bh, x:x + bw], c3(*col), lettering(bw, bh, t, px, seed, 88, wt) * .9); return b
b = word(b, 'DHANPURA ZILLA SPORTS HALL', 40, 26, 944, 84, 66, (.78, .74, .60), 1); b = word(b, 'KABADDI', 392, 110, 240, 60, 50, (.72, .46, .06), 2)
b = word(b, 'HOME', 70, 168, 330, 70, 60, (.76, .30, .05), 3); b = word(b, 'GUEST', 624, 168, 330, 70, 60, (.16, .42, .72), 4); b = word(b, 'HALF', 412, 196, 200, 50, 40, (.72, .70, .6), 5)
for x0, y0, ww, hh in ((90, 246, 140, 200), (240, 246, 140, 200), (644, 246, 140, 200), (794, 246, 140, 200), (462, 256, 100, 140)):
    i = (X >= x0) & (X < x0 + ww) & (Y >= y0) & (Y < y0 + hh); e = np.minimum(np.minimum(X - x0, x0 + ww - X), np.minimum(Y - y0, y0 + hh - Y)); b = np.where((i & (e < 7))[..., None], c3(.62, .58, .46), np.where(i[..., None], c3(.012, .014, .014) * (.8 + .9 * at(N9, h, w))[..., None], b)); b = np.where(((np.hypot(X - x0 - ww / 2, Y - y0 - 20) < 6))[..., None], c3(.5, .48, .42), b)
b = np.where((edge < 15)[..., None], c3(.30, .17, .075) * (.8 + .4 * at(N40, h, w))[..., None], b); A.put('board', 0, 1024, b)

def cloth(text, bg, fg, edgec, seed, h=128, w=1024):
    Y, X = np.mgrid[0:h, 0:w]; c = np.where((np.minimum(Y, h - 1 - Y) < 8)[..., None], c3(*edgec), flat(h, w, bg)); c = mix(c, c3(*fg), np.pad(lettering(w - 60, h, text, int(h * .60), seed, 98, dry=.12), ((0, 0), (30, 30)))); fold = map_coordinates(tile(512, 11, seed), np.meshgrid(np.arange(h) * .12, np.arange(w) * .5, indexing='ij'), order=1); return c * (.66 + .5 * fold)[..., None]
SAY = [('DHANPURA ZILLA CUP', (.62, .58, .48), (.36, .03, .02), (.03, .10, .30)), ('TIRANGO CYCLES', (.03, .12, .34), (.72, .66, .50), (.62, .36, .04)), ('BHOJANKA SWEETS', (.60, .36, .04), (.34, .02, .03), (.34, .02, .03)), ('NAVDEEP ELECTRICALS', (.04, .20, .12), (.72, .68, .54), (.62, .56, .44))]
for i, (t, p, q, e) in enumerate(SAY): A.put(f'cloth{i}', 1024, 1024 + 128 * i, cloth(t, p, q, e, 70 + i))
for i, (t, col) in enumerate((('PLAY FAIR', (.36, .05, .035)), ('STRENGTH, SPEED, BREATH', (.04, .15, .26)))): A.put(f'wall{i}', 0, 1536 + 128 * i, mix(flat(128, 1024, (.60, .52, .36)) * (.86 + .22 * at(N5, 128, 1024))[..., None], c3(*col), lettering(1024, 128, t, 88, 90 + i, 92) * .9))
labels = np.concatenate([lettering(512, 128, t, 92, 80 + i, 118, 800, 1.2, .3) for i, t in enumerate(('BAULK LINE', 'BONUS LINE'))], 1); A.put('labels', 1024, 1536, labels[..., None] * np.ones(3), None, 0)
A.put('strip', 1024, 1664, flat(128, 512, (.40, .055, .03)) * (.75 + .4 * at(N9, 128, 512))[..., None])

# The mats: vinyl with a leather grain, joined every metre, corners that have started to lift.
n = 1024; c = (np.arange(n) + .5) / n * 2; Y, X = np.meshgrid(c, c, indexing='ij'); near = np.minimum(abs((X + .5) % 1 - .5), abs((Y + .5) % 1 - .5)); corner = np.maximum(abs((X + .5) % 1 - .5), abs((Y + .5) % 1 - .5)); g1, g2, _ = worley(n, 150, 81); grain = sm(.02, .4, g2 - g1); low, mid = tile(n, 4, 82, 4), tile(n, 30, 83, 4)
gap = sm(.011, .005, near + .003 * (mid - .5)); lip = np.exp(-near / .028); lift = np.exp(-(corner / .16) ** 2) * sm(.45, .7, low); H = -gap * 5 + lip * 2.2 * (.5 + low) + lift * 4 + grain * .25 + low * 5 + mid * .7
dx, dy = [(np.roll(H, -1, a) - np.roll(H, 1, a)) * .5 for a in (1, 0)]; cav = np.clip(.86 - gap * .8 - .20 * sm(.05, .01, near) + .12 * (grain - .6) + .10 * (low - .5) + .1 * lift, 0, 1)
Image.fromarray((np.dstack([np.clip(.5 + dx, 0, 1), np.clip(.5 + dy, 0, 1), cav]) * 255).astype(np.uint8)).save(f'{OUT}/floor.webp', quality=68, method=6); print('floor', os.path.getsize(f'{OUT}/floor.webp'))
A.save(f'{OUT}/atlas.webp', 88); json.dump(A.cells, open(f'{WORK}/hall_cells.json', 'w')); Image.fromarray((np.clip(A.rgb, 0, 1) ** .45 * 255).astype(np.uint8)).resize((1400, 1400)).save(f'{WORK}/hall_atlas.jpg')
