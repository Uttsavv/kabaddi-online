import sys, os
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G, zoom
from place import Build, LIT, GLOW

OUT, WORK = sys.argv[1:3]
GAIN, UP = 1.6, np.array([0, 1, 0.])
HX, HZ, EAVE, RIDGE, FLOOR = 21., 17.8, 9.6, 13.2, (21, 18)
DAY, TUBE = (.80, .90, 1.), (.86, 1., .93)
b = Build(f'{WORK}/hall_cells.json', 3); r = b.r
roof = lambda z: EAVE + (RIDGE - EAVE) * (1 - abs(z) / HZ)
def glow(o, eu, ev, cell, power, nu=1, nv=1): b.grid(o, eu, ev, cell, nu, nv, kind=GLOW, light=np.ones(3) * power)

# Walls: a painted dado, limewash above it, tall windows under the eaves.
for s in (-1, 1):
    X, Z = np.array([-s, 0, 0.]), np.array([0, 0, s * 1.]); o = np.array([s * HX, 0, s * HZ])
    b.wall(o, X, 2 * HX, 1.7, 'dado', 1.7, 3.4, 1.7); b.wall(o + UP * 1.7, X, 2 * HX, EAVE - 1.7, 'cream', 4, 4, 1.4)
    for i in range(9):
        x = -HX + 2.35 + i * 4.54; p = np.array([x + s * 1.55, 5.9, s * (HZ - .04)]); glow(p, X * 3.1, UP * 2.5, 'window', 1.)
        b.box((x, 5.78, s * (HZ - .10)), (3.4, .12, .24), 'white', 0, 'xXzZy'); b.box((x, 8.4, s * (HZ - .15)), (3.5, .10, .34), 'concrete', 0, 'xXzZy', 2)
        if i < 8: b.box((x + 2.27, 0, s * (HZ - .16)), (.42, EAVE, .32), 'cream', 0, 'xXzZ', 4)
    o, Z = np.array([s * HX, 0, -s * HZ]), np.array([0, 0, s * 1.])
    b.wall(o, Z, 2 * HZ, 1.7, 'dado', 1.7, 3.4, 1.7); b.wall(o + UP * 1.7, Z, 2 * HZ, EAVE - 1.7, 'cream', 4, 4, 1.4)
    t = np.linspace(-HZ, HZ, 13); q = b.cells['cream']; top = np.array([[s * HX, roof(z), z] for z in t]); low = np.array([[s * HX, EAVE, z] for z in t]); u = q[0] + (q[2] - q[0]) * (np.arange(13) % 2); b.mesh(np.concatenate([low, top]), np.concatenate([np.stack([u, np.full(13, q[1])], 1), np.stack([u, q[1] + (q[3] - q[1]) * (top[:, 1] - EAVE) / 4], 1)]), b.lattice(13, 2))
    n = -s
    for z in (-13.6, -9.4, 9.4, 13.6): glow((s * (HX - .04), 5.7, z - s * 1.4), Z * 2.8, UP * 2.5, 'window', 1.); b.box((s * (HX - .10), 5.58, z), (.24, .12, 3.1), 'white', 0, 'xXzZy')
    b.grid((s * (HX - .12), 4.5, -s * 4.4), Z * 8.8, UP * 4.1, 'board', 6, 4); b.box((s * (HX - .06), 4.4, 0), (.10, 4.3, 9.0), 'plank', 0, 'zZy', 3)
    b.grid((s * (HX - .05), 2.75, -s * 13.6), Z * 7.4, UP * .92, 'wall0', 4, 1); b.grid((s * (HX - .05), 2.75, s * 6.2), Z * 7.4, UP * .92, 'wall1', 4, 1)
    for z in (-15.6, 15.6): b.grid((s * (HX - .04), 0, z - s * .8), Z * 1.6, UP * 2.6, 'door', 2, 3)
    b.wall((-HX, EAVE, s * HZ), (1, 0, 0), 2 * HX, np.hypot(HZ, RIDGE - EAVE), 'roof', 4.6, 4.6, 2.3, up=np.array([0, RIDGE - EAVE, -s * HZ]) / np.hypot(HZ, RIDGE - EAVE))
    for x in np.linspace(-15.75, 15.75, 5): glow((x - .7, roof(9.2) - .05, s * 9.2), (1.4, 0, 0), np.array([0, RIDGE - EAVE, -s * HZ]) / HZ * 3.4, 'tube', .55)

# Rafters that follow the roof, so none hangs in front of the lens.
def bar(p, q, w): b.tube([p, q], [w, w], 'steel', 4, 2)
for x in np.linspace(-18.4, 18.4, 9):
    for s in (-1, 1):
        t = np.linspace(HZ - .2, 0, 9); hi = [np.array([x, roof(z) - .12, s * z]) for z in t]; lo = [np.array([x, roof(z) - .72, s * z]) for z in t]; bar(hi[0], hi[-1], .05); bar(lo[0], lo[-1], .05)
        for i in range(8): bar(lo[i] if i % 2 else hi[i], hi[i + 1] if i % 2 else lo[i + 1], .025)
for z in (-14, -10.5, -7, -3.5, 3.5, 7, 10.5, 14): b.box((0, roof(z) - .14, z), (2 * HX, .10, .08), 'steel', 0, 'zZ', 40)
lamps = []
for z in (-10.2, -4.3, 4.3, 10.2):
    y = roof(z) - 1.25
    for x in np.linspace(-17.6, 17.6, 9):
        lamps.append((x, y, z)); b.box((x, y + .06, z), (1.5, .07, .30), 'white', 0, 'xXzZy')
        for k in (-.08, .08): b.tube([(x - .68, y + .015, z + k), (x + .68, y + .015, z + k)], [.024, .024], 'tube', 4); b.kind[-1][:] = GLOW; b.given[-1] = np.ones((len(b.v[-1]), 3)) * 1.6
        for k in (-.6, .6): b.tube([(x + k, y + .1, z), (x + k, roof(z) - .1, z)], [.008, .008], 'steel', 3)
for x, z in ((-11, 0), (0, 0), (11, 0)): 
    b.tube([(x, roof(0) - .3, z), (x, 11.6, z)], [.03, .03], 'steel', 4); b.tube([(x, 11.65, z), (x, 11.5, z)], [.12, .14], 'white', 8)
    for k in range(3): a = k * 2.094 + x; b.box((x + .75 * np.cos(a), 11.55, z + .75 * np.sin(a)), (1.2, .02, .16), 'white', -a, 'zZyxX')

# Concrete steps with plank seats on all four sides, and a rail hung with cloth.
RISE, DEEP = .42, .86
def seat(x, y, z, k=0): b.seats.append((x, y, z, k))
def steps(o, along, back, length, rows, gaps):
    o, along, back = np.array(o, float), np.array(along, float), np.array(back, float)
    for k in range(rows):
        p = o + back * k * DEEP + UP * k * RISE; h = RISE
        b.wall(p, along, length, h, 'concrete', 3, 3, 1.2); b.wall(p + UP * h, along, length, DEEP, 'concrete', 3, 3, 1.2, up=back)
        b.wall(p + UP * (h + .045) + back * .10, along, length, .34, 'plank', 1.7, 3, 1.5, up=back); b.wall(p + UP * h + back * .10, along, length, .045, 'plank', 1.7, 3, 1.5)
        t = .5
        while t < length - .4:
            if not any(abs(t - g) < .62 for g in gaps) and r.random() < .80 - .07 * k + .12 * np.sin(t * .8 + k): q = p + along * t + back * r.normal(-.13, .03); seat(q[0], q[1] + .03 if k else 0, q[2])
            t += .54 * r.uniform(.95, 1.15)
    for g in gaps:
        for k in range(rows): q = o + back * (k * DEEP - .28) + UP * k * RISE + along * (g - .5); b.wall(q, along, 1., RISE / 2, 'concrete', 3, 3, 1); b.wall(q + UP * RISE / 2, along, 1., .28, 'concrete', 3, 3, 1, up=back)
    for t, e in ((0, back), (length, -back)):
        q = o + along * t + (back * 0 if t == 0 else back * rows * DEEP)
        for k in range(rows): w = (rows - k) * DEEP; v = o + along * t + UP * k * RISE + back * (rows * DEEP if t else k * DEEP); b.wall(v, e, w, RISE, 'concrete', 3, 3, 1.5)
EX, SZ = 15.0, 12.7
for s in (-1, 1):
    steps((s * EX, 0, -s * 10.4), (0, 0, s), (s, 0, 0), 20.8, 5, (5.4, 15.4)); steps((s * 13.2, 0, s * SZ), (-s, 0, 0), (0, 0, s), 26.4, 5, (4.6, 13.2, 21.8))
def rail(p, q, cloths):
    p, q = np.array(p, float), np.array(q, float); L = np.linalg.norm(q - p); e = (q - p) / L; n = round(L / 2.6)
    for h in (.98, .52): bar(p + UP * h, q + UP * h, .024)
    for i in range(n + 1): bar(p + e * L * i / n, p + e * L * i / n + UP * .98, .024)
    side = np.cross(UP, e) * -.04
    for at, k in cloths: b.grid(p + e * at + UP * .12 - side, e * 6.2, UP * .78, f'cloth{k}', 9, 2)
for s in (-1, 1):
    rail((s * 14.1, 0, -s * 10.2), (s * 14.1, 0, s * 10.2), ((.35, (1 if s > 0 else 3)), (7.1, 0), (13.85, (2 if s > 0 else 1)))); rail((s * 12.9, 0, s * 11.75), (-s * 12.9, 0, s * 11.75), ((1.2, 3 if s > 0 else 2), (9.8, 0), (18.4, 1)))
for x in (-6.2, -3.9, 3.9, 6.2): b.box((x, .40, -9.75), (2.0, .06, .36), 'plank', 0, 'xXzZy', 2); [b.box((x + k, 0, -9.75), (.05, .4, .3), 'steel') for k in (-.85, .85)]
b.box((0, .70, 9.85), (3.4, .05, .75), 'plank', 0, 'xXzZy', 3.4); b.grid((1.7, .1, 9.47), (-3.4, 0, 0), (0, .6, 0), 'strip', 4, 1); [b.box((x, 0, 9.95), (.05, .7, .5), 'steel') for x in (-1.6, 1.6)]
# A small board on legs stands where play can see it.
for s in (-1, 1): p = np.array([s * 13.5, .55, -s * 11.5]); e = np.array([-s * .2, 0, s * .98]); b.grid(p, e * 2.3, UP * 1.12, 'board', 4, 2); b.grid(p + e * 2.3 + np.array([s * .03, 0, 0]), -e * 2.3, UP * 1.12, 'plank', 3, 2); [b.tube([p + e * k + [s * .04, -.55, 0], p + e * k + [s * .04, 1.15, 0]], [.03, .03], 'plank', 4) for k in (.25, 2.05)]
for i in range(5): seat(-6.9 + i * .95 if i < 3 else 3.4 + (i - 3) * .9, 0, -9.70, 2)
for i in range(4): seat(-1.2 + i * .8, 0, 10.2, 2)

b.scene(f'{OUT}/atlas.webp'); b.world((1, 1, 1), .10)
for s in (-1, 1):
    for i in range(9): x = -HX + 2.35 + i * 4.54; b.panel((x, 7.15, s * (HZ - .08)), (1.45, 0, 0), (0, 1.15, 0), 3.4, DAY)
    for z in (-13.6, -9.4, 9.4, 13.6): b.panel((s * (HX - .08), 6.95, z), (0, 0, 1.3), (0, 1.15, 0), 3.4, DAY)
    for x in np.linspace(-15.75, 15.75, 5): b.panel((x, roof(7.5) - .12, s * 7.5), (.7, 0, 0), (0, .33, -s * 1.65), 3.0, DAY)
for x, y, z in lamps: b.panel((x, y - .03, z), (.68, 0, 0), (0, 0, .09), 13, TUBE)
S = 1024; ob, (light,) = b.floor(FLOOR, 256, ((lambda: None, {'DIRECT', 'INDIRECT'}, 200),)); m = zoom(G(light.mean(2), .8), 4, order=1); xx, zz = np.meshgrid((np.arange(S) + .5) / S * 42 - 21, (np.arange(S) + .5) / S * 36 - 18); court = m[(abs(xx) < 8) & (abs(zz) < 6.2)]; print('floor light', np.percentile(court, [1, 50, 99]))
# A low sun comes through the windows of one long wall and lands on the boards and steps across the hall, over the heads of the men.
LOW = np.array([.10, .2235, 1.])
def patch(x, y, z, soft):
    t = HZ - z; wx, wy = x + LOW[0] * t, y + LOW[1] * t; u = (wx + HX - 2.35 + 1.55) % 4.54; e = lambda v, a, c: np.clip((v - a) / soft + .5, 0, 1) * np.clip((c - v) / soft + .5, 0, 1)
    bars = np.clip(np.minimum(u % .517, .517 - u % .517) / .10, .35, 1) if soft < .2 else .85
    return e(u, 0, 3.1) * e(wy, 5.9, 8.4) * bars * (z < -8.1)
k = np.clip((m + .34 * patch(xx, 0, zz, .16)) / np.percentile(court, 60), 0, 2.) / 2.; q = np.random.default_rng(8); wear = np.zeros((S, S)); from_ = Image.new('L', (2 * S, 2 * S))
from PIL import ImageDraw, ImageFilter
d = ImageDraw.Draw(from_)
for _ in range(1300):
    x, y = q.normal(S, S * .36), q.normal(S, S * .30); a = q.uniform(0, 6.283); L = q.exponential(26) + 5; c = q.uniform(-.03, .03); P = []
    for _ in range(8): P.append((x, y)); x += np.cos(a) * L / 8; y += np.sin(a) * L / 8; a += c * L / 8
    d.line(P, fill=int(q.uniform(30, 150)), width=int(q.choice([1, 2, 2, 3, 6])))
wear = np.array(from_.filter(ImageFilter.GaussianBlur(1)).resize((S, S), Image.LANCZOS)) / 255.
Image.fromarray((np.clip(np.dstack([k, k, wear]), 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/ground.webp', quality=84, method=6); print('ground', os.path.getsize(f'{OUT}/ground.webp'))
L = b.light(int(sys.argv[3]) if len(sys.argv) > 3 else 128); V = b.V; L += .40 * np.array([1, .80, .52]) * (patch(V[:, 0], V[:, 1], V[:, 2], .9) * (V[:, 1] < 4.5) * (V[:, 2] < -11))[:, None]; b.write(f'{OUT}/place.bin', L, GAIN)
