import sys, os, numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from scipy.ndimage import gaussian_filter as G, map_coordinates, distance_transform_edt as EDT, zoom

OUT = sys.argv[1]
FONT = '/home/user/kabaddi-online/node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-italic.woff2'
rng = np.random.default_rng(11)
S = 512
yy, xx = np.mgrid[0:S, 0:S] / (S - 1) * 2 - 1
rr, aa = np.hypot(xx, yy), np.arctan2(yy, xx)
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def tile(n, f, seed, oct=5, gain=.5):
    r = np.random.default_rng(seed); o = np.zeros((n, n)); amp = 1; tot = 0
    for _ in range(oct):
        if f >= n: break
        g = r.random((f, f)); g = np.pad(g, 3, mode='wrap')
        c = np.arange(n) / n * f + 3
        o += amp * map_coordinates(g, np.meshgrid(c, c, indexing='ij'), order=3); tot += amp
        amp *= gain; f *= 2
    o /= tot
    return (o - o.min()) / np.ptp(o)


def worley(n, f, seed):
    r = np.random.default_rng(seed); p = (np.stack(np.meshgrid(np.arange(f), np.arange(f), indexing='ij'), -1) + r.random((f, f, 2))) / f
    p = p.reshape(-1, 2); p = np.concatenate([p + [i, j] for i in (-1, 0, 1) for j in (-1, 0, 1)])
    from scipy.spatial import cKDTree
    c = (np.arange(n) + .5) / n
    d, _ = cKDTree(p).query(np.stack(np.meshgrid(c, c, indexing='ij'), -1).reshape(-1, 2), k=2)
    return d[:, 0].reshape(n, n) * f, d[:, 1].reshape(n, n) * f


def bristle(seed, along, across, n=S):
    r = np.random.default_rng(seed)
    g = r.random((across, along)); g = np.pad(g, 3, mode='wrap')
    return map_coordinates(g, np.meshgrid(np.linspace(3, across + 2, n), np.linspace(3, along + 3, n), indexing='ij'), order=1)


N = tile(S, 4, 1); N2 = tile(S, 8, 2)
cells = []
def cell(shape, dissolve, heat=None):
    edge = sm(1, .93, np.maximum(abs(xx), abs(yy)))
    heat = shape if heat is None else heat
    d = np.clip(dissolve, 0, 1)
    cells.append(np.dstack([np.clip(shape, 0, 1) * edge, d, np.clip(heat, 0, 1)]))


u, br = (xx + 1) / 2, bristle(5, 5, 64) * .55 + bristle(6, 3, 150) * .45
wob = .1 * (N - .5) + .05 * np.sin(u * 5)
w = .62 * sm(0, .10, u) * (1 - .75 * u ** 1.6)
body_ = sm(0, .09, w - abs(yy + wob))
dry = sm(.25 + .55 * u, .45 + .62 * u, br + .55 * (1 - abs(yy) / .7) * (1 - u))
cell(body_ * (.25 * (1 - u) + dry) * sm(1, .86, u + .1 * N), 1 - u * .7 - .3 * br, body_ * dry)

star = np.zeros((S, S)); core = np.zeros((S, S))
for k in range(26):
    t = k / 26 * 2 * np.pi + rng.uniform(-.1, .1); L = rng.uniform(.4, .98) if k % 3 else rng.uniform(.8, .99); th = rng.uniform(.03, .1)
    c, s = np.cos(t), np.sin(t); a, b = xx * c + yy * s, -xx * s + yy * c
    sp = sm(1, .8, abs(b) / (th * np.clip(1 - a / L, 0, 1) ** 1.2 + 1e-4)) * (a > 0)
    star = np.maximum(star, sp); core = np.maximum(core, sm(1, .4, abs(b) / (.55 * th * np.clip(1 - a / (L * .8), 0, 1) + 1e-4)) * (a > 0))
star = np.maximum(star, sm(.27, .24, rr)); core = np.maximum(core, sm(.24, .1, rr))
cell(star, rr * .8 + .2 * N, core)

cell(sm(1, .1, abs(yy) / (.12 * np.clip(1 - abs(xx * .9 - .2) ** 1.7, 0, 1) + 1e-3)) * (abs(xx) < .98), 1 - u, sm(.06, 0, abs(yy)) * sm(1, .2, abs(xx)))

for sd in (21, 22):
    a1, _ = worley(S, 5, sd); a2, _ = worley(S, 11, sd + 5); n3 = tile(S, 3, sd + 9)
    puff = np.clip(1 - a1 * .8, 0, 1) * .65 + np.clip(1 - a2 * .8, 0, 1) * .35
    m = sm(.95, .15, rr + .5 * (n3 - .5) + .35 * (1 - puff) - .1)
    gy, gx = np.gradient(G(puff * m, 3)); lit = np.clip(.5 + (-gy * 1.0 - gx * .5) * 26, 0, 1)
    cell(m * (.55 + .45 * puff), .7 * puff + .3 * n3 + .2 * (1 - rr), lit)

poly = Image.new('L', (S * 2, S * 2)); d = ImageDraw.Draw(poly)
P = [(250, 520), (420, 300), (700, 260), (830, 430), (760, 700), (480, 760)]
d.polygon(P, fill=150); d.polygon([P[0], P[1], (560, 480), P[5]], fill=255); d.polygon([P[1], P[2], P[3], (560, 480)], fill=200); d.polygon([P[3], P[4], P[5], (560, 480)], fill=70)
q = np.array(poly.resize((S, S), Image.LANCZOS)) / 255; cell(sm(.05, .2, q), np.ones((S, S)), q)

b2 = bristle(41, 4, 110) * .6 + bristle(42, 7, 46) * .4
cell(sm(.32, .62, b2 + .1 * N) * sm(.75, .4, abs(yy + .06 * np.sin(xx * 3))) * sm(0, .06, u) * sm(1, .55, u + .15 * N), 1 - u * .5 - .4 * b2, b2)

e = sm(.5, .3, rr + .5 * (N2 - .5)); cell(np.maximum(e, .35 * np.clip(1 - rr, 0, 1) ** 2), np.ones((S, S)), sm(.35, .1, rr))

assert len(cells) == 8
atlas = np.concatenate([np.concatenate(cells[i:i + 4], 1) for i in (0, 4)], 0)
Image.fromarray((np.clip(atlas, 0, 1) * 255).astype(np.uint8)).resize((1024, 512), Image.LANCZOS).save(f'{OUT}/fx.webp', quality=88, method=6)

n = 256
w1, w2 = worley(n, 8, 71)
noise = np.dstack([tile(n, 4, 72, 5), np.clip(1 - w1, 0, 1), 1 - abs(tile(n, 4, 73, 5) * 2 - 1), np.random.default_rng(3).random((n, n))])
Image.fromarray((noise * 255).astype(np.uint8), 'RGBA').save(f'{OUT}/noise.webp', lossless=True, exact=True)

n = 1024
c = (np.arange(n) + .5) / n * 2
Y, X = np.meshgrid(c, c, indexing='ij')
def jig(p, q):
    k = q * 12; tooth = np.sign(np.sin(np.pi * k)) * .021
    tri = abs((k % 1) - .5)
    tooth *= sm(.5, .40, tri)
    d = np.abs((p - tooth + .5) % 1 - .5)
    return d
sx, sy = jig(X, Y), jig(Y, X)
near = np.minimum(sx, sy)
seam = sm(.0055, .0015, near); lip = sm(.022, .004, near)
g1, g2 = worley(n, 170, 81); emb = sm(.02, .4, g2 - g1)
h = -seam * 1.6 - lip * .5 + emb * .2 + tile(n, 64, 82, 4) * .35 + tile(n, 3, 83, 3) * 1.4
dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * .9; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * .9
cav = np.clip(1 - seam * .8 - lip * .16 - (1 - emb) * .10, 0, 1)
Image.fromarray((np.dstack([np.clip(.5 + dx * .5, 0, 1), np.clip(.5 + dy * .5, 0, 1), cav]) * 255).astype(np.uint8)).save(f'{OUT}/mat.webp', quality=90, method=6)

n = 1024
wear = tile(n, 5, 91, 6) * .5 + tile(n, 14, 92, 4) * .2
im = Image.new('L', (n * 2, n * 2)); d = ImageDraw.Draw(im)
for _ in range(1500):
    x, y = rng.normal(n, n * .42, 2); t = rng.uniform(0, np.pi * 2); L = rng.exponential(38) + 6; k = rng.uniform(-.02, .02); g = int(rng.uniform(25, 130)); pts = []
    for s in np.linspace(0, L, 8): pts += [x, y]; x += np.cos(t) * L / 8; y += np.sin(t) * L / 8; t += k * L / 8
    d.line(pts, fill=g, width=int(rng.choice([1, 1, 2, 3, 7])))
sc = np.array(im.filter(ImageFilter.GaussianBlur(1)).resize((n, n), Image.LANCZOS)) / 255
foot = np.zeros((n, n))
for _ in range(420):
    x, y = (rng.normal(.5, .2, 2) * n).astype(int); r = 9
    if 20 < x < n - 20 and 20 < y < n - 20:
        yy2, xx2 = np.mgrid[-r:r + 1, -r:r + 1]; t = rng.uniform(0, 7); a, b = xx2 * np.cos(t) + yy2 * np.sin(t), -xx2 * np.sin(t) + yy2 * np.cos(t)
        foot[y - r:y + r + 1, x - r:x + r + 1] = np.maximum(foot[y - r:y + r + 1, x - r:x + r + 1], rng.uniform(.2, .6) * sm(1, .5, np.hypot(a / 7.5, b / 3)))
Image.fromarray((np.dstack([np.clip(wear, 0, 1), np.clip(sc, 0, 1), foot]) * 255).astype(np.uint8)).save(f'{OUT}/wear.webp', quality=82, method=6)

def font(px, wd=100, wt=900):
    f = ImageFont.truetype(FONT, px)
    ax = f.get_variation_axes(); names = [str(a.get('name')) for a in ax]
    f.set_variation_by_axes([wt if 'eight' in k else wd for k in names]); return f


def slab(dr, x, y, w, h, skew, fill): dr.polygon([(x + skew, y), (x + w + skew, y), (x + w, y + h), (x, y + h)], fill=fill)


BRANDS = [('VAYUKA', 'RUN THE WIND', (12, 14, 22), (255, 106, 26), (255, 235, 214)), ('DHRUVON', 'HOLD YOUR GROUND', (6, 40, 62), (62, 224, 255), (235, 252, 255)),
          ('MITTIVO', 'EARTH MADE', (120, 26, 14), (255, 190, 70), (255, 240, 220)), ('OJASRA', 'ONE MORE BREATH', (16, 12, 40), (170, 110, 255), (240, 232, 255)),
          ('KABADDI ONLINE', 'RAID. TOUCH. RUN.', (8, 8, 12), (255, 84, 20), (255, 255, 255)), ('ZORANTI', 'STEEL FOR LIFE', (222, 226, 232), (14, 40, 120), (12, 20, 40))]
sg = Image.new('RGB', (2048, 2048)); d = ImageDraw.Draw(sg)
for i, (nm, tag, bg, ac, fg) in enumerate(BRANDS):
    y = i * 128; d.rectangle([0, y, 2048, y + 128], fill=bg); x = 0; F1, F2 = font(104, 112), font(40, 100, 700)
    reps = 2 if len(nm) > 9 else 3; step = 2048 / reps
    room = step - 190 - (d.textlength(tag, font=font(34, 100, 700)) + 26 if reps == 2 else 0); F1 = font(int(104 * min(1, room / d.textlength(nm, font=F1))), 112); F2 = font(34, 100, 700)
    for r in range(reps):
        x = int(r * step) + 34
        for k in range(3): slab(d, x + k * 26, y + 26, 15, 76, 22, ac)
        x += 116; d.text((x, y + 64), nm, font=F1, fill=fg, anchor='lm'); x += d.textlength(nm, font=F1) + 26
        if reps == 2: d.text((x, y + 68), tag, font=F2, fill=ac, anchor='lm')
d.rectangle([0, 768, 2048, 1024], fill=(0, 0, 0))
for x, y, w, t, wd in ((512, 832, 1024, 'BAULK LINE', 125), (1536, 832, 1024, 'BONUS LINE', 125), (1024, 960, 2048, 'KABADDI ONLINE', 112)): d.text((x, y), t, font=font(92 if w == 1024 else 118, wd), fill=(255, 255, 255), anchor='mm')
atl = (np.clip(atlas, 0, 1) * 255).astype(np.uint8)
def stamp(idx, size, pos, colour, rot=0):
    r, c = divmod(idx, 4); m = Image.fromarray(atl[r * S:(r + 1) * S, c * S:(c + 1) * S, 0]).resize(size, Image.LANCZOS).rotate(rot, expand=True)
    sg.paste(Image.new('RGB', m.size, colour), pos, m)
for i, (bg, ac, big, small) in enumerate([((20, 5, 2), (255, 92, 20), 'RAID', 'CROSS THE LINE'), ((2, 14, 26), (40, 210, 255), 'HOLD', 'SEVEN AS ONE'), ((14, 4, 30), (150, 80, 255), 'BREATHE', 'KABADDI KABADDI'), ((28, 16, 0), (255, 190, 60), 'TOUCH', 'EVERY POINT IS EARNED')]):
    x, y = (i % 2) * 1024, 1024 + (i // 2) * 512; d.rectangle([x, y, x + 1024, y + 512], fill=bg)
    g = np.zeros((512, 1024, 3)); Yg, Xg = np.mgrid[0:512, 0:1024]; g += np.array(bg) + (np.array(ac) - bg) * (.45 * np.exp(-((Xg - 512) ** 2 / 9e4 + (Yg - 280) ** 2 / 2.4e4)))[..., None]
    sg.paste(Image.fromarray(np.clip(g, 0, 255).astype(np.uint8)), (x, y)); stamp(0, (1000, 420), (x + 10, y + 50), tuple(int(v * .75) for v in ac))
    f = font(230, 112); L = d.textlength(big, font=f); f = font(int(230 * min(1.25, 860 / L)), 112); d.text((x + 512, y + 236), big, font=f, fill=(255, 250, 240), anchor='mm')
    d.text((x + 512, y + 420), small, font=font(58, 110, 700), fill=ac, anchor='mm')
sg.save(f'{OUT}/signs.webp', quality=88, method=6)
for f in ('fx', 'noise', 'mat', 'wear', 'signs'): print(f, os.path.getsize(f'{OUT}/{f}.webp'))
