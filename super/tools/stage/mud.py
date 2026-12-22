import sys, os
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np, bpy
from PIL import Image
from scipy.ndimage import gaussian_filter as G
from scipy.spatial import cKDTree
from place import Build, to, unit, LIT, LOOSE, SKY
from villagers_pose import still

OUT, WORK = sys.argv[1:3]
SUN = unit((-.22, .56, .80)); GOLD, BLUE = np.array([1, .70, .42]), np.array([.50, .66, 1.])
E_SUN, E_SKY, GAIN = 4.2, .34, 1.8
FLOOR = (30, 26)
b = Build(f'{WORK}/mud_cells.json', 6); r = b.r
RX, RZ = 13.2, 10.9
UP = np.array([0, 1, 0.])

# Rope on bamboo, with bunting along the ends where play looks.
stakes = [(x, s * RZ) for s in (-1, 1) for x in np.linspace(-RX, RX, 9)] + [(s * RX, z) for s in (-1, 1) for z in np.linspace(-RZ, RZ, 7)[1:-1]]
for x, z in stakes: b.tube([(x, 0, z), (x + r.normal(0, .04), 1.12, z + r.normal(0, .04))], [.035, .03], 'jute', 5)
def line(p, q, sag, w, cell='rope', n=6, drop=None):
    t = np.linspace(0, 1, n + 1)[:, None]; P = np.array(p, float) * (1 - t) + np.array(q, float) * t - UP * sag * 4 * t * (1 - t)
    if drop is None: b.tube(P, [w] * (n + 1), cell, 3, .5)
    else:
        L = np.linalg.norm(np.diff(P, axis=0), axis=1); u = np.concatenate([[0], np.cumsum(L)]) / (drop * 8); a, c, d, e = b.cells['flags']
        for i in range(n):
            k0 = u[i] % 1; k1 = min(1, k0 + u[i + 1] - u[i]); lean = r.normal(0, .3) * np.cross(unit(P[i + 1] - P[i]), UP) * drop
            b.mesh([P[i], P[i + 1], P[i + 1] - UP * drop * 1.05 + lean, P[i] - UP * drop * 1.05 + lean], [(a, e + (c - e) * k0), (a, e + (c - e) * k1), (d, e + (c - e) * k1), (d, e + (c - e) * k0)], [[0, 1, 2], [0, 2, 3]], LOOSE, r.uniform(.8, 1.1) * (E_SUN / np.pi * GOLD * .42 + E_SKY * BLUE * .8))
for s in (-1, 1):
    xs, zs = np.linspace(-RX, RX, 9), np.linspace(-RZ, RZ, 7)
    for h, d in ((1.06, None), (.62, None)):
        for p, q in zip(xs, xs[1:]): line((p, h, s * RZ), (q, h, s * RZ), .09, .014, n=4)
        for p, q in zip(zs, zs[1:]): line((s * RX, h, p), (s * RX, h, q), .10, .014, n=4)
    for p, q in zip(zs, zs[1:]): line((s * RX, 1.05, p), (s * RX, 1.05, q), .11, 0, n=3, drop=.24)
poles = {(sx, sz): (sx * 14.4, sz * 12.0) for sx in (-1, 1) for sz in (-1, 1)}; poles.update({(0, s): (0, s * 12.3) for s in (-1, 1)})
for x, z in poles.values(): b.tube([(x, 0, z), (x * 1.003, 5.3 if z < 0 or x else 3.7, z * 1.003)], [.055, .04], 'jute', 6)
for s in (-1, 1):
    line((s * 14.4, 4.7, -12), (s * 14.4, 4.7, 12), 1.0, 0, n=26, drop=.34)
    for k in (-1, 1): line((0, 5.2 if s < 0 else 3.6, s * 12.3), (k * 14.4, 5.0 if s < 0 else 3.6, s * 12), .7, 0, n=16, drop=.34)

def house(cx, cz, w, d, h, cell, face, roof=None, openings=(), porch=False):
    """`face` turns the front, which looks along +z before turning."""
    c, s = np.cos(face), np.sin(face); X, Z = np.array([c, 0, -s]), np.array([s, 0, c]); o = np.array([cx, 0, cz]); fr = o + Z * d / 2 - X * w / 2
    for q, e, l in ((fr, X, w), (fr + X * w, -Z, d), (fr + X * w - Z * d, -X, w), (fr - Z * d, Z, d)): b.wall(q, e, l, h, cell, fine=1.3)
    if roof is None:
        b.grid(o + UP * h + X * -w / 2 + Z * d / 2, X * w, -Z * d, 'mudwall', 3, 3); P = h
        for q, e, l in ((fr, X, w), (fr + X * w, -Z, d), (fr + X * w - Z * d, -X, w), (fr - Z * d, Z, d)): b.wall(q + UP * h - np.cross(e, UP) * -.06, e, l, .55, cell, fine=1.5)
    else:
        rise = d * .26; ov = .5; R = o + UP * (h + rise)
        for k in (1, -1):
            e0 = o + UP * (h - .12) + Z * k * (d / 2 + ov) - X * k * (w / 2 + ov); b.wall(e0, X * k, w + 2 * ov, np.hypot(d / 2 + ov, rise + .12), roof, 3, 3, 1.5, up=unit(R - o - UP * (h - .12) - Z * k * (d / 2 + ov)))
            g = o + X * k * w / 2; q = b.cells[cell]; b.mesh([g + UP * h + Z * k * d / 2, g + UP * h - Z * k * d / 2, g + UP * (h + rise)], [(q[0], q[1] + .06), (q[2], q[1] + .06), ((q[0] + q[2]) / 2, q[3] - .05)], [[0, 1, 2]])
    for kind, at, y, ow, oh in openings:
        p = fr + X * at + Z * .03 + UP * y; b.grid(p, X * ow, UP * oh, kind, 1, 2)
        for q, e, u, t in ((p - X * .09 + UP * oh, X * (ow + .18), UP * .12, .10),): b.grid(q + Z * t, e, u, 'mudwall'); b.grid(q + UP * .12 + Z * t, e, -Z * t, 'mudwall'); b.grid(q, e, Z * t, 'mudwall')
    if porch:
        q = fr + UP * 2.55 + Z * 2.3 - X * .3; b.wall(q, X, w + .6, 2.35, roof or 'thatch', 3, 3, 1.5, up=unit(-Z * 2.3 + UP * .5))
        for t in np.linspace(.1, w - .1, 4): b.tube([fr + X * t + Z * 2.1, fr + X * t + Z * 2.1 + UP * 2.6], [.07, .06], 'bark', 5)
        b.box(o + Z * (d / 2 + 1.15), (w, .22, 2.3), 'mudwall', face, 'xXZy', 3)

W = np.pi / 2
house(25.6, -3.2, 9.5, 6, 3.4, 'blue', -W, None, (('door', 4.2, .1, 1.25, 2.25), ('window', 1.4, 1.0, 1.1, 1.1), ('window', 6.9, 1.0, 1.1, 1.1)))
house(25.2, 7.4, 8, 5.4, 3.0, 'white', -W, 'tiles', (('door2', 3.3, .1, 1.15, 2.1), ('window', 1.0, 1.0, 1.0, 1.0), ('window', 5.7, 1.0, 1.0, 1.0)), True)
house(26, -14.5, 7, 6, 2.5, 'mudwall', -W + .2, 'thatch', (('door2', 3, .05, 1.0, 1.9),))
house(-25.4, 3.6, 9.5, 6, 3.3, 'white', W, None, (('door', 4.1, .1, 1.25, 2.2), ('window', 1.2, 1.0, 1.1, 1.1), ('window', 7, 1.0, 1.1, 1.1)))
house(-25.2, -7.2, 8, 5.6, 2.6, 'mudwall', W, 'thatch', (('door2', 3.4, .05, 1.1, 1.95), ('window', 1, .9, .8, .8)), True)
house(-26, 15, 8, 6, 3.1, 'brick', W - .15, 'tiles', (('door', 3.4, .1, 1.2, 2.1),))
house(8, -23, 9, 6, 3.3, 'brick', 0, None, (('door2', 4, .1, 1.2, 2.2), ('window', 1.3, 1, 1.1, 1.1), ('window', 6.8, 1, 1.1, 1.1)))
house(-7.5, -24, 8, 6, 3.0, 'blue', .1, 'tiles', (('door', 3.4, .1, 1.2, 2.1), ('window', 1, 1, 1, 1)), True)

# A low wall to sit on at each end.
def lowwall(x, z0, z1, s, cell):
    n = 1 if s < 0 else -1
    for q, e in (((x - s * .2, 0, z0 if s > 0 else z1), (0, 0, s)), ((x + s * .2, 0, z1 if s > 0 else z0), (0, 0, -s))): b.wall(q, np.array(e, float), z1 - z0, .72, cell, 3, 3, .8)
    b.grid((x - .2, .72, z1), (0, 0, z0 - z1), (.4, 0, 0), 'mudwall', 8, 1); 
    for z, k in ((z0, -1), (z1, 1)): b.grid((x - .2 * k, 0, z), (.4 * k, 0, 0), (0, .72, 0), 'mudwall')
lowwall(17.3, -9.8, .6, 1, 'stone'); lowwall(-17.3, -2.2, 9.6, -1, 'brick')

# Tractor and trolley.
def tractor(x, z, yaw):
    c, s = np.cos(yaw), np.sin(yaw); at = lambda q: (x + c * q[0] + s * q[2], q[1], z - s * q[0] + c * q[2]); ax = np.array([s, 0, c])
    def bx(p, size, cell, sides='xXzZy'): b.box(at(p), size, cell, yaw, sides, 1)
    def wheel(p, R, w):
        o = np.array(at(p)); b.tube([o - ax * w / 2, o + ax * w / 2], [R, R], 'wheel', 14, 1, (.5, .02, .52, .05))
        for k in (-1, 1): b.disc(o + ax * k * w / 2, ax * k, R, 'wheel', 14)
    bx((0, .55, 0), (4.0, .16, 1.9), 'iron'); 
    for k in (1, -1): b.grid(np.array(at((-2.0 * k, .72, .95 * k))), np.array([c, 0, -s]) * 4.0 * k, (0, .78, 0), 'trolley', 6, 2)
    for k in (1, -1): b.grid(np.array(at((2.0 * k, .72, .95 * k))), -ax * 1.9 * k, (0, .78, 0), 'trolley', 3, 1, (.0, 0, .5, 1))
    b.box(at((0, .72, 0)), (3.9, .42, 1.8), 'hay', yaw, 'y')
    for p in ((-.5, .42, .8), (-.5, .42, -.8), (.55, .42, .8), (.55, .42, -.8)): wheel(p, .42, .22)
    bx((3.0, .5, 0), (2.0, .12, .12), 'iron')
    bx((5.3, .75, 0), (1.5, .62, .62), 'red'); bx((5.3, .5, 0), (1.9, .3, .4), 'iron'); bx((6.06, .8, 0), (.04, .5, .5), 'iron'); bx((4.1, .85, 0), (.7, .1, .6), 'iron'); bx((3.85, .95, 0), (.12, .5, .5), 'iron')
    for k in (-1, 1): wheel((4.0, .72, k * .75), .72, .36); wheel((5.75, .40, k * .62), .40, .2); bx((4.0, 1.42, k * .75), (.95, .07, .42), 'red')
    b.tube([at((4.55, 1.35, 0)), at((4.3, 1.62, 0))], [.02, .02], 'iron', 4); b.disc(at((4.3, 1.62, 0)), (-.7, .7, 0), .2, 'iron', 10); b.tube([at((5.6, 1.3, .2)), at((5.6, 2.1, .2))], [.035, .035], 'iron', 5)
    for k in (-1.3, -.2, 1.0): b.seats.append((*np.array(at((k, .98, .25 * np.sign(k)))), 2))
tractor(18.9, 5.2, W + .06)

def cot(x, z, yaw=0.):
    c, s = np.cos(yaw), np.sin(yaw); b.box((x, .40, z), (1.85, .06, .85), 'jute', yaw)
    for i in (-1, 1):
        for k in (-1, 1): q = (x + c * i * .9 + s * k * .4, z - s * i * .9 + c * k * .4); b.tube([(q[0], 0, q[1]), (q[0], .5, q[1])], [.035, .035], 'door2', 4, 1, (.4, .4, .5, .5))
for x in (-6.4, -4.2, 4.2, 6.4): cot(x, -9.75)
cot(-18.6, -6.5, 1.4); cot(19, -13, .3)
b.box((0, .70, 9.75), (1.9, .05, .7), 'door2', 0, 'xXzZy', 2); [b.tube([(x, 0, z), (x, .7, z)], [.03, .03], 'bark', 4) for x in (-.85, .85) for z in (9.5, 10.)]

def stack(x, z, R, h):
    t = np.linspace(0, 1, 6); b.tube([(x, 0, z), (x, h * .3, z), (x, h * .55, z), (x, h * .8, z), (x, h * .97, z), (x, h, z)], [R * .92, R, R * .86, R * .5, R * .12, .02], 'hay', 12, 1.3)
stack(-20.6, -13.2, 1.9, 3.2); stack(20.8, 12.6, 1.7, 2.9); stack(-22.4, -11.6, 1.5, 2.6); stack(3, -19, 1.6, 2.7)
for x, z, R in ((-21.6, -4.2, .26), (-21.4, -4.8, .22), (-21.9, -4.9, .2), (21.8, 3.4, .25), (21.9, 2.8, .2), (21.7, -7.6, .24)): b.tube([(x, 0, z), (x, R * .7, z), (x, R * 1.4, z), (x, R * 1.75, z), (x, R * 2.0, z)], [R * .5, R, R * .8, R * .42, R * .55], 'tiles', 10, 1, (0, .1, .1, .12))
b.tube([(-19.6, 0, 12.0), (-19.6, 1.0, 12.0)], [.07, .06], 'iron', 6); b.tube([(-19.6, .85, 12), (-19.25, .8, 12)], [.03, .03], 'iron', 5); b.tube([(-19.6, 1.05, 12), (-20.3, .75, 12)], [.025, .02], 'iron', 4); b.box((-19.3, 0, 12), (1.4, .1, 1.4), 'mudwall', 0, 'xXzZy', 3)
hx, hz = poles[(0, 1)]; b.tube([(hx, 3.4, hz), (hx - .15, 3.35, hz - .35), (hx - .3, 3.3, hz - .7)], [.05, .10, .30], 'tin', 10)
for k, (p, e) in enumerate((((13.45, .12, -4.2), (0, 0, 1)), ((-13.45, .12, 4.2), (0, 0, -1)), ((2.4, .1, -11.1), (-1, 0, 0)), ((-2.4, .1, 11.1), (1, 0, 0)), ((8.6, .1, -11.1), (-1, 0, 0)), ((-8.6, .1, 11.1), (1, 0, 0)))): b.grid(np.array(p, float) - np.array(e) * 0, np.array(e, float) * 4.4, (0, .55, 0), f'cloth{k % 3}', 6, 1)

# Trees: a trunk, limbs, and leaf cards crowded round each limb's end.
def tree(x, z, h, spread, leaf, cards, size, seed):
    q = np.random.default_rng(seed); fork = h * q.uniform(.24, .32); lean = q.normal(0, .3, 2); top = np.array([x + lean[0], fork, z + lean[1]]); g = .055 * h * (.7 if leaf < 2 else 1.)
    b.tube([(x, -.1, z), (x + .3 * lean[0], fork * .4, z + .3 * lean[1]), top], [g * 1.35, g, g * .85], 'bark', 8, 2.4); blobs = []
    for i in range(6):
        a = i * 1.047 + q.uniform(-.3, .3); R = spread * q.uniform(.45, .72) if i else 0; y = h * (q.uniform(.55, .82) if i else .86); end = np.array([x + R * np.cos(a), y, z + R * np.sin(a)]); mid = (top + end) / 2 + [0, -.05 * h, 0]; b.tube([top - UP * .1, mid, end], [g * .55, g * .34, .05], 'bark', 5, 2.4); blobs.append((end, spread * q.uniform(.40, .56) * np.array([1, .72, 1])))
    share = np.array([s[0] * s[2] for _, s in blobs]); P, Nn = [], []
    for (c, s), n in zip(blobs, np.round(share / share.sum() * cards).astype(int)):
        d = q.normal(size=(n, 3)); d /= np.linalg.norm(d, axis=1)[:, None]; k = q.uniform(.45, 1, (n, 1)) ** .5; P.append(c + d * s * k); Nn.append(d)
    leaf_cards(np.concatenate(P), np.concatenate(Nn), size, leaf, q, np.array([x, h * .6, z]))
def leaf_cards(P, N, size, leaf, q, heart):
    n = len(P); N = N * .75 + unit_rows(P - heart) * .5; N = unit_rows(N); F = unit_rows(N + q.normal(0, .55, (n, 3))); S = unit_rows(np.cross(F, q.normal(size=(n, 3)))); T = np.cross(F, S); k = size * q.uniform(.75, 1.25, (n, 1)) / 2; C = np.stack([P - S * k - T * k, P + S * k - T * k, P + S * k + T * k, P - S * k + T * k], 1)
    e1 = unit(np.cross(SUN, UP)); e2 = np.cross(SUN, e1); near = lambda pts, a, c: np.array([np.sum((P[i] - p) @ a > .25) for p, i in zip(pts, cKDTree(np.stack([P @ c[0], P @ c[1]], 1)).query_ball_point(np.stack([pts @ c[0], pts @ c[1]], 1), size * .5))])
    V = C.reshape(-1, 3); shade = np.exp(-.52 * near(V, SUN, (e1, e2))); over = np.exp(-.24 * near(V, UP, (np.array([1, 0, 0.]), np.array([0, 0, 1.])))); M = unit_rows(np.repeat(N, 4, 0) * .7 + unit_rows(V - heart) * .5)
    lit = np.clip(M @ SUN * .65 + .35, 0, 1); glow = np.array([1., 1.05, .55]); L = shade[:, None] * E_SUN / np.pi * GOLD * (lit[:, None] + .30 * glow) + E_SKY * BLUE * (.25 + .75 * over)[:, None] * (.6 + .4 * M[:, 1:2]) + .06 * np.array([1, .6, .35]); L *= np.repeat(q.uniform(.78, 1.15, (n, 1)), 4, 0)
    cells = [f'leaf{leaf}'] if leaf == 2 else ['leaf0', 'leaf1']
    for i in range(n): a, c, d, e = b.cells[cells[i % len(cells)]]; b.mesh(C[i], [(a, c), (d, c), (d, e), (a, e)], [[0, 1, 2], [0, 2, 3]], LOOSE, L[i * 4:i * 4 + 4])
unit_rows = lambda v: v / (np.linalg.norm(v, axis=1)[:, None] + 1e-9)
for i, (x, z, h, s, leaf, n, size) in enumerate(((21.4, -9.4, 9.0, 4.4, 0, 620, 1.35), (-21.6, 9.6, 10.5, 5.4, 2, 760, 1.5), (20.6, 15.8, 8.6, 4.2, 2, 480, 1.5), (-20.5, -16.4, 8.8, 4.4, 0, 480, 1.45), (13.2, -19.5, 9.4, 4.8, 0, 560, 1.45), (-2.2, -18.6, 8.6, 4.3, 2, 480, 1.45), (-15, 19.6, 9.5, 4.6, 0, 480, 1.45), (-1, 25.6, 9.6, 5.2, 2, 520, 1.6), (12, 22.5, 8.6, 4.4, 0, 440, 1.5))): tree(x, z, h, s, leaf, n, size, 40 + i)
q = np.random.default_rng(77); P, N = [], []
for i in range(330):
    a = q.uniform(0, 6.283); R = q.uniform(43, 60); P.append((R * np.cos(a), q.uniform(.5, 5.2) * (.6 + .4 * np.sin(a * 5) + .3 * np.sin(a * 13)), R * np.sin(a))); N.append((np.cos(a + 3.14), .5, np.sin(a + 3.14)))
leaf_cards(np.array(P), np.array(N), 6.4, 2, q, np.array([0, -20, 0.]))

def tuft(x, z, s):
    for a in (r.uniform(0, 3.14),) * 1 + (r.uniform(0, 3.14),): d = np.array([np.cos(a), 0, np.sin(a)]) * s; v = r.uniform(.7, 1.1); lo = v * np.array([.30, .24, .19]); hi = v * (E_SUN / np.pi * GOLD * .6 + E_SKY * BLUE * .7); c = b.cells['grass']; b.mesh([(x, 0, z) - d, (x, 0, z) + d, (x, s * .85, z) + d, (x, s * .85, z) - d], [(c[0], c[1]), (c[2], c[1]), (c[2], c[3]), (c[0], c[3])], [[0, 1, 2], [0, 2, 3]], LIT, np.stack([lo, lo, hi, hi]))
for _ in range(330):
    a = r.uniform(0, 6.283); k = r.uniform(1.0, 1.9); x, z = 16.6 * k * np.cos(a), 14.2 * k * np.sin(a)
    if abs(x) > 14.6 or abs(z) > 12.6: tuft(x, z, r.uniform(.16, .42))
for z in np.linspace(-9.6, .4, 26): tuft(17.55 + r.normal(0, .06), z, r.uniform(.15, .3)); tuft(-17.05 + r.normal(0, .06), -z, r.uniform(.12, .24))

# People. Kind 0 sits on the ground, 1 on something the height of a wall, 2 stands.
def free(x, z, d=.42): return all(abs(x - p[0]) > d or abs(z - p[2]) > d * .8 for p in b.seats)
def add(x, y, z, k, d=.42):
    if free(x, z, d): b.seats.append((x, y, z, k))
wall_y = .72 - .45
for z in np.arange(-9.4, .4, .62):
    if r.random() < .72: add(17.1, wall_y, z + r.normal(0, .08), 1); 
for z in np.arange(-1.8, 9.4, .62):
    if r.random() < .72: add(-17.1, wall_y, z + r.normal(0, .08), 1)
for x in (-6.9, -5.9, -4.6, -3.7, 3.8, 4.7, 6.0, 6.9): add(x, 0., -9.72, 1)
for x in (-.5, .45): add(x, .02, 10.35, 1)
crowded = lambda t: .5 + .5 * np.sin(t * .9 + 1.2) * np.sin(t * .37 + .4)
for depth, k, gap, share in ((.75, 0, .66, .80), (1.45, 0, .62, .66), (2.25, 2, .60, .62), (2.95, 2, .58, .50), (3.6, 2, .7, .26)):
    X, Z = RX + depth, RZ + depth; path = [((X, z), 0) for z in np.arange(-Z, Z, gap)] + [((-X, z), 1) for z in np.arange(-Z, Z, gap)] + [((x, Z), 2) for x in np.arange(-X, X, gap)] + [((x, -Z), 3) for x in np.arange(-X, X, gap)]
    for i, ((x, z), side) in enumerate(path):
        if r.random() > share * (.55 + .6 * crowded(i * gap + side * 5)): continue
        x, z = x + r.normal(0, .10), z + r.normal(0, .10)
        if k == 2 and ((x > 16.2 and (-10.2 < z < 10)) or (x < -16.2 and -2.6 < z < 10)): continue
        if any(np.hypot(x - p[0], z - p[1]) < .4 for p in poles.values()): continue
        add(x, 0, z, k)
for x, z in ((23, 11), (-22.7, -11.5), (6, -19.6), (-6, -20)): add(x, 0, z, 2)

b.v.append(np.zeros((0, 3))); b.uv.append(np.zeros((0, 2))); b.f.append(np.zeros((0, 3), int)); b.kind.append(np.zeros(0, int)); b.given.append(np.zeros((0, 3)))
el, az = np.meshgrid(np.concatenate([[-.02], np.linspace(.03, 1, 7) ** 1.5 * np.pi / 2]), np.linspace(0, 2 * np.pi, 25), indexing='ij'); D = np.stack([np.cos(el) * np.cos(az), np.sin(el), np.cos(el) * np.sin(az)], -1).reshape(-1, 3) * 79; b.mesh(D, np.zeros((len(D), 2)), b.lattice(25, 8), SKY, np.zeros(3))

sc = b.scene(f'{OUT}/atlas.webp'); b.world(BLUE, E_SKY); sun = b.sun(SUN, E_SUN, GOLD, .014)
shapes = {k: still(k) for k in (0, 1, 2)}; meshes = {}
for k, vs in shapes.items():
    for i, (v, f) in enumerate(vs): m = bpy.data.meshes.new('p'); m.from_pydata(to(v), [], f.tolist()); meshes[k, i] = m
folk = []
for i, (x, y, z, k) in enumerate(b.seats): o = bpy.data.objects.new('p', meshes[int(k), i % len(shapes[int(k)])]); o.location = to(np.array([x, y, z])); o.rotation_euler = (0, 0, np.arctan2(-x, -z)); bpy.context.collection.objects.link(o); folk.append(o)
no_sun, only_sun = (lambda: (setattr(sun, 'hide_render', True), b.world(BLUE, 1.))), (lambda: (setattr(sun, 'hide_render', False), b.world(BLUE, 0.)))
S = 1024; ground, (sunny, sky) = b.floor(FLOOR, S, ((only_sun, {'DIRECT'}, 64), (no_sun, {'DIRECT', 'INDIRECT'}, 128)))
b.world(BLUE, E_SKY); sun.hide_render = False; full = E_SUN / np.pi * SUN[1]
a = np.clip(sunny[..., 0] / full, 0, 1); c = np.clip(G(sky.mean(2) / BLUE.mean(), 1.2), 0, 1)
xx, zz = np.meshgrid((np.arange(S) + .5) / S * 60 - 30, (np.arange(S) + .5) / S * 52 - 26)
play = np.exp(-(np.maximum(abs(xx) - 6.5, 0) / 2.4) ** 2 - (np.maximum(abs(zz) - 4.6, 0) / 2.0) ** 2)
trod = np.zeros((S, S))
for x, y, z, k in b.seats: trod += np.exp(-((xx - x * .985) ** 2 + (zz - z * .985) ** 2) / .6) if abs(x) < 24 and abs(z) < 22 else 0
wild = np.clip(np.maximum(abs(xx) / 17.5, abs(zz) / 15.5) ** 6 * .5, 0, 1) * np.clip(1 - trod, 0, 1)
court = a[(abs(xx) < 8.1) & (abs(zz) < 6.3)]; print('sun', a.mean(), 'court', court.min()); assert court.min() > .85, 'a shadow falls on the court'
Image.fromarray((np.clip(np.dstack([a, c, .5 + .5 * (np.clip(play + .5 * trod, 0, 1) - wild)]), 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/ground.webp', quality=76, method=6); print('ground', os.path.getsize(f'{OUT}/ground.webp'))
b.world(BLUE * .7 + GOLD * .3, E_SKY * 1.9); L = b.light(int(sys.argv[3]) if len(sys.argv) > 3 else 128); b.write(f'{OUT}/place.bin', L, GAIN)
