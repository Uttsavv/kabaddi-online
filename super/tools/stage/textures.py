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


def polar(img, turns=1, r0=0.0, r1=1.0):
    v = (rr - r0) / (r1 - r0) * (S - 1); u = ((aa / (2 * np.pi) + .5) * turns % 1) * (S - 1)
    return map_coordinates(img, [np.clip(v, 0, S - 1), u], order=1, mode='nearest')


N = tile(S, 4, 1); N2 = tile(S, 8, 2); W1, W2 = worley(S, 6, 3)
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

ang = rng.random(46) * 2 * np.pi; splat = sm(.36, .28, rr + .22 * (N - .5) - .06 * np.sin(aa * 7 + 1))
for t in ang:
    L, th = rng.uniform(.35, .92), rng.uniform(.012, .05)
    c, s = np.cos(t), np.sin(t); a, b = xx * c + yy * s, -xx * s + yy * c + .06 * np.sin(4 * rr + t)
    splat = np.maximum(splat, sm(1, .55, abs(b) / (th * (1.25 - a / L) + 1e-3)) * (a > 0) * sm(L, L - .06, a))
    d = np.hypot(a - L - rng.uniform(.0, .06), b); splat = np.maximum(splat, sm(1, .7, d / (th * rng.uniform(.6, 1.2))))
cell(splat, 1 - rr * .8 + .3 * (N2 - .5), sm(.3, 0, rr))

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

drop = np.zeros((S, S)); hl = np.zeros((S, S))
for _ in range(15):
    cx, cy, r = rng.uniform(-.75, .75), rng.uniform(-.3, .3), rng.uniform(.03, .11); ln = rng.uniform(1.5, 4)
    X, Y = (xx - cx) / (r * ln), (yy - cy) / (r * (1 + .4 * (xx - cx) / r / ln)); dd = np.hypot(X, Y)
    drop = np.maximum(drop, sm(1, .8, dd)); hl = np.maximum(hl, sm(.5, .1, np.hypot(X + .2, Y + .35)))
cell(drop, 1 - abs(xx) * .5, hl)

v = (1 - yy) / 2; wf = .45 * np.sin(np.pi * np.clip(v, 0, 1) ** .6) * (1 - v) ** .35 * 1.3
off = .22 * np.sin(v * 5.2 + .4) * v + .12 * (N - .5)
fl = sm(0, .16, wf - abs(xx + off)); fork = sm(0, .06, abs(xx + off - .05) - .5 * np.clip(v - .55, 0, 1) ** 1.2)
cell(fl * np.where(v > .55, fork, 1), (1 - v) * .8 + .2 * N2, sm(.05, .3, wf * .8 - abs(xx + off)) * (1 - v))

ring = polar(np.flipud(bristle(31, 9, 40)) * .6 + bristle(32, 5, 90) * .4, 1, .55, .98)
prof = sm(.58, .74, rr + .05 * (N - .5)) * sm(.97, .86, rr + .05 * (N2 - .5))
gap = .5 + .5 * np.sin(aa * 1.5 + 1.2)
cell(prof * sm(.2, .5, ring + .35 * prof + .15 * gap), ring * .6 + .4 * gap, sm(.8, .92, rr) * prof)

im = Image.new('L', (S * 3, S * 3)); d = ImageDraw.Draw(im); im2 = Image.new('L', (S * 3, S * 3)); d2 = ImageDraw.Draw(im2)
def crack(x, y, t, L, w, depth):
    n = 0
    while n < L:
        st = rng.uniform(22, 60); t += rng.normal(0, .42); nx, ny = x + np.cos(t) * st, y + np.sin(t) * st
        wd = max(2, w * (1 - n / L)); d.line([x, y, nx, ny], fill=255, width=int(wd)); d2.line([x, y, nx, ny], fill=255, width=max(1, int(wd * .4)))
        d.ellipse([nx - wd / 2, ny - wd / 2, nx + wd / 2, ny + wd / 2], fill=255)
        if depth and rng.random() < .33: crack(nx, ny, t + rng.choice([-1, 1]) * rng.uniform(.5, 1.1), (L - n) * .55, wd * .7, depth - 1)
        x, y = nx, ny; n += st
for k in range(9):
    t = k / 9 * 2 * np.pi + rng.uniform(-.25, .25); crack(S * 1.5 + 30 * np.cos(t), S * 1.5 + 30 * np.sin(t), t, rng.uniform(420, 720), rng.uniform(17, 28), 2)
c1 = np.array(im.resize((S, S), Image.LANCZOS)) / 255; c2 = np.array(im2.resize((S, S), Image.LANCZOS)) / 255
glow = G(c1, 9) * 1.6; cell(np.clip(c1 + .55 * glow, 0, 1), 1 - rr, np.clip(c2 * 1.4, 0, 1))

b2 = bristle(41, 4, 110) * .6 + bristle(42, 7, 46) * .4
cell(sm(.32, .62, b2 + .1 * N) * sm(.75, .4, abs(yy + .06 * np.sin(xx * 3))) * sm(0, .06, u) * sm(1, .55, u + .15 * N), 1 - u * .5 - .4 * b2, b2)

cell(np.clip(1 - rr, 0, 1) ** 2.4, np.ones((S, S)), np.clip(1 - rr * 1.8, 0, 1) ** 2)

cr = np.hypot(xx + .18, yy); th = np.clip(.30 * np.cos(aa * .62), 0, 1) ** 1.3 * 1.25
arc = polar(bristle(51, 8, 60), 1, .4, .95); m = sm(0, .05, th - abs(rr - .74 + .12 * (1 - np.cos(aa)) * 0)) * (abs(aa) < 2.4)
cell(m * sm(.18, .5, arc + 1.1 * sm(.62, .84, rr)), .5 + .5 * np.cos(aa) * .8 - .2 * arc, sm(.7, .93, rr) * m)

e = sm(.5, .3, rr + .5 * (N2 - .5)); cell(np.maximum(e, .35 * np.clip(1 - rr, 0, 1) ** 2), np.ones((S, S)), sm(.35, .1, rr))

ln = sm(.10 + .55 * abs(N - .5), 0, abs(yy)); sp = np.maximum(ln, sm(.55, .75, bristle(61, 90, 5) * (1 - abs(yy))) * sm(.9, .0, abs(yy)) * .7)
cell(sp * sm(1, .8, abs(xx)), 1 - abs(xx), ln)

assert len(cells) == 16
atlas = np.concatenate([np.concatenate(cells[i:i + 4], 1) for i in range(0, 16, 4)], 0)
Image.fromarray((np.clip(atlas, 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/fx.webp', quality=88, method=6)

n = 256
w1, w2 = worley(n, 8, 71)
noise = np.dstack([tile(n, 4, 72, 5), np.clip(1 - w1, 0, 1), 1 - abs(tile(n, 4, 73, 5) * 2 - 1), np.random.default_rng(3).random((n, n))])
Image.fromarray((noise * 255).astype(np.uint8), 'RGBA').save(f'{OUT}/noise.webp', lossless=True, exact=True)

n = 1024
c = (np.arange(n) + .5) / n * 2
Y, X = np.meshgrid(c, c, indexing='ij')
def edge(p): return np.abs((p + .5) % 1 - .5)
near = np.minimum(edge(X), edge(Y))
seam = sm(.004, .001, near)
RIBS = 80
rib = .5 + .5 * np.cos(np.pi * RIBS * Y)
rib = sm(.12, .62, rib)
h = rib * 1.5 - seam * .5 + tile(n, 128, 82, 3) * .25
dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * .5; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * .5
cav = np.clip(.74 + .26 * rib - .09 * seam, 0, 1)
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


BRANDS = [('VAYUKA', 'RUN THE WIND', (244, 245, 248), (228, 40, 52), (24, 32, 92)), ('DHRUVON', 'HOLD YOUR GROUND', (20, 74, 176), (255, 206, 40), (255, 255, 255)),
          ('MITTIVO', 'EARTH MADE', (214, 26, 44), (255, 214, 70), (255, 255, 255)), ('OJASRA', 'ONE MORE BREATH', (250, 214, 22), (16, 122, 62), (18, 24, 30)),
          ('KABADDI ONLINE', 'RAID. TOUCH. RUN.', (58, 22, 120), (255, 132, 30), (255, 255, 255)), ('ZORANTI', 'STEEL FOR LIFE', (14, 16, 24), (90, 190, 255), (255, 255, 255))]
sg = Image.new('RGB', (2048, 2048)); d = ImageDraw.Draw(sg)
for i, (nm, tag, bg, ac, fg) in enumerate(BRANDS):
    y = i * 128; d.rectangle([0, y, 2048, y + 128], fill=bg); x = 0; F1 = font(104, 112)
    F1 = font(int(104 * min(1, 520 / d.textlength(nm, font=F1))), 112)
    def logo(x, name, mark):
        for k in range(3): slab(d, x + 34 + k * 26, y + 26, 15, 76, 22, mark)
        d.text((x + 150, y + 64), nm, font=F1, fill=name, anchor='lm')
    logo(0, fg, ac)
    # The rest of the row is one long advert: the slogan across a swoosh, then the name again on the brand's second colour.
    d.polygon([(860, y + 128), (980, y), (1500, y), (1380, y + 128)], fill=ac)
    for k in range(4): d.polygon([(770 + k * 26, y + 128), (890 + k * 26, y), (900 + k * 26, y), (780 + k * 26, y + 128)], fill=ac)
    F3 = font(int(64 * min(1, 370 / d.textlength(tag, font=font(64, 100, 700)))), 100, 700)
    d.text((1180, y + 64), tag, font=F3, fill=bg, anchor='mm')
    d.ellipse([1520, y + 22, 1604, y + 106], outline=ac, width=14); d.ellipse([1550, y + 52, 1574, y + 76], fill=ac)
    F4 = font(int(74 * min(1, 370 / d.textlength(nm, font=font(74, 112)))), 112); d.text((1640, y + 64), nm, font=F4, fill=fg, anchor='lm')
for i, (t, bg, fg) in enumerate([('KABADDI  KABADDI  KABADDI  KABADDI', (30, 6, 0), (255, 120, 30)), ('RAID   ///   HOLD   ///   RAID   ///   HOLD   ///', (0, 14, 24), (70, 225, 255))]):
    y = (6 + i) * 128; d.rectangle([0, y, 2048, y + 128], fill=bg); f = font(112, 110); L = d.textlength(t, font=f); f = font(int(112 * 2000 / L), 110); d.text((1024, y + 64), t, font=f, fill=fg, anchor='mm')
atl = (np.clip(atlas, 0, 1) * 255).astype(np.uint8)
def stamp(idx, size, pos, colour, rot=0):
    r, c = divmod(idx, 4); m = Image.fromarray(atl[r * S:(r + 1) * S, c * S:(c + 1) * S, 0]).resize(size, Image.LANCZOS).rotate(rot, expand=True)
    sg.paste(Image.new('RGB', m.size, colour), pos, m)
for i, (bg, ac, big, small) in enumerate([((20, 5, 2), (255, 92, 20), 'RAID', 'CROSS THE LINE'), ((2, 14, 26), (40, 210, 255), 'HOLD', 'SEVEN AS ONE'), ((16, 18, 24), (196, 206, 224), 'DODGE', 'FIND THE GAP'), ((28, 16, 0), (255, 190, 60), 'TOUCH', 'EVERY POINT IS EARNED')]):
    x, y = (i % 2) * 1024, 1024 + (i // 2) * 512; d.rectangle([x, y, x + 1024, y + 512], fill=bg)
    g = np.zeros((512, 1024, 3)); Yg, Xg = np.mgrid[0:512, 0:1024]; g += np.array(bg) + (np.array(ac) - bg) * (.45 * np.exp(-((Xg - 512) ** 2 / 9e4 + (Yg - 280) ** 2 / 2.4e4)))[..., None]
    sg.paste(Image.fromarray(np.clip(g, 0, 255).astype(np.uint8)), (x, y)); stamp(0, (1000, 420), (x + 10, y + 50), tuple(int(v * .75) for v in ac))
    f = font(230, 112); L = d.textlength(big, font=f); f = font(int(230 * min(1.25, 860 / L)), 112); d.text((x + 512, y + 236), big, font=f, fill=(255, 250, 240), anchor='mm')
    d.text((x + 512, y + 420), small, font=font(58, 110, 700), fill=ac, anchor='mm')
sg.save(f'{OUT}/signs.webp', quality=88, method=6)
for f in ('fx', 'noise', 'mat', 'wear', 'signs'): print(f, os.path.getsize(f'{OUT}/{f}.webp'))
