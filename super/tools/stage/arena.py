import sys, numpy as np, bpy, struct
OUT = sys.argv[1]
rng = np.random.default_rng(5)
HX, HZ, RAD = 12.6, 11.4, 5.0
BX, BZ = 10.8, 9.4
LOWER, UPPER = 14, 12
quads, albedo = [], []


def ring(off, y, seg=9):
    hx, hz, r = HX + off, HZ + off, RAD + off * .8
    pts = []
    def side(a, b, n):
        for t in np.linspace(0, 1, n, endpoint=False): pts.append(np.array(a) * (1 - t) + np.array(b) * t)
    cs = [(hx - r, hz - r, 0), (-(hx - r), hz - r, 1), (-(hx - r), -(hz - r), 2), (hx - r, -(hz - r), 3)]
    ends = []
    for cx, cz, q in cs:
        a = np.linspace(q * np.pi / 2, (q + 1) * np.pi / 2, seg)
        ends.append([(cx + r * np.cos(t), cz + r * np.sin(t)) for t in a])
    for i in range(4):
        pts += [np.array(p) for p in ends[i][:-1]]
        side(ends[i][-1], ends[(i + 1) % 4][0], 14)
    p = np.array(pts)
    return np.stack([p[:, 0], np.full(len(p), y), p[:, 1]], 1)


def quad(a, b, c, d, col):
    quads.append([a, b, c, d]); albedo.append(col)


def strip(r0, r1, col, skip=None):
    n = len(r0)
    for i in range(n):
        if skip and skip(i): continue
        j = (i + 1) % n
        quad(r0[i], r0[j], r1[j], r1[i], col)


def box(c, s, col, yaw=0, parts=None):
    c, s = np.array(c, float), np.array(s) / 2
    R = np.array([[np.cos(yaw), 0, np.sin(yaw)], [0, 1, 0], [-np.sin(yaw), 0, np.cos(yaw)]])
    P = lambda x, y, z: c + R @ (np.array([x, y, z]) * s)
    for f in ([(1, -1, 1), (1, -1, -1), (1, 1, -1), (1, 1, 1)], [(-1, -1, -1), (-1, -1, 1), (-1, 1, 1), (-1, 1, -1)], [(-1, 1, 1), (1, 1, 1), (1, 1, -1), (-1, 1, -1)],
              [(-1, -1, -1), (1, -1, -1), (1, -1, 1), (-1, -1, 1)], [(-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)], [(1, -1, -1), (-1, -1, -1), (-1, 1, -1), (1, 1, -1)]):
        quad(*[P(*q) for q in f], col)


def beam(a, b, w, col):
    a, b = np.array(a, float), np.array(b, float); d = b - a; L = np.linalg.norm(d); d /= L
    u = np.cross(d, [0, 1, 0]); u = np.array([1, 0, 0]) if np.linalg.norm(u) < .1 else u / np.linalg.norm(u); v = np.cross(d, u); u, v = u * w, v * w
    for p, q in ((u + v, u - v), (u - v, -u - v), (-u - v, -u + v), (-u + v, u + v)): quad(a + p, b + p, b + q, a + q, col)


CONC, SEAT, DARK, STEEL, WALL = (.11, .11, .125), (.09, .025, .02), (.02, .02, .025), (.32, .33, .36), (.1, .1, .13)
FL, TOPS = (.055, .055, .065), ((.42, .13, .05), (.04, .26, .36))
KINDS = {CONC: 0, SEAT: 1, DARK: 2, STEEL: 3, WALL: 4, FL: 5, TOPS[0]: 6, TOPS[1]: 6}
def grid(x0, x1, z0, z1, y, n, col):
    xs, zs = np.linspace(x0, x1, n), np.linspace(z0, z1, n)
    for i in range(n - 1):
        for j in range(n - 1):
            quad([xs[i], y, zs[j + 1]], [xs[i + 1], y, zs[j + 1]], [xs[i + 1], y, zs[j]], [xs[i], y, zs[j]], col)


for x0, x1, z0, z1, n in ((-17, -8.5, -16, 16, 14), (8.5, 17, -16, 16, 14), (-8.5, 8.5, -16, -7, 12), (-8.5, 8.5, 7, 16, 12)): grid(x0, x1, z0, z1, -.02, n, FL)

seats = []
def rows(n, off0, y0, dep, rise):
    r = ring(off0, y0)
    for k in range(n):
        o, y = off0 + k * dep, y0 + k * rise
        a, b, c = ring(o, y), ring(o + dep, y), ring(o + dep, y + rise)
        strip(a, b, CONC); strip(b, c, CONC)
        s0, s1 = ring(o + dep * .62, y + .38), ring(o + dep * .70, y + .8)
        strip(ring(o + dep * .62, y + .05), s0, SEAT); strip(s0, s1, SEAT)
        p = ring(o + dep * .52, y); q = np.roll(p, -1, 0); L = np.linalg.norm(q - p, axis=1); cum = np.concatenate([[0], np.cumsum(L)]); s = .3 + rng.uniform(0, .3)
        while s < cum[-1] - .3:
            i = np.searchsorted(cum, s, side='right') - 1; t = (s - cum[i]) / L[i]; pt = p[i] * (1 - t) + q[i] * t
            ang = np.arctan2(pt[2] * 1.05, pt[0]); aisle = abs((ang / (np.pi / 9)) % 1 - .5) * np.hypot(pt[0], pt[2]) * np.pi / 9 > (np.hypot(pt[0], pt[2]) * np.pi / 18 - .62)
            if not aisle and rng.random() < .95: seats.append([*(pt + [rng.normal(0, .04), 0, rng.normal(0, .04)]), 0 if n == LOWER else 1])
            s += .50 * rng.uniform(.94, 1.07)


strip(ring(0, -.02), ring(0, 1.05), WALL)
rows(LOWER, .02, 1.05, .84, .43)
o1, y1 = LOWER * .84, 1.05 + LOWER * .43
strip(ring(o1, y1), ring(o1 + 2.2, y1), CONC); strip(ring(o1 + 2.2, y1), ring(o1 + 2.2, y1 + 2.3), WALL)
strip(ring(o1 + .1, y1 + 2.3), ring(o1 + 2.2, y1 + 2.3), DARK)
strip(ring(o1 + .1, y1 + 2.2), ring(o1 + .1, y1 + 3.3), WALL)
rows(UPPER, o1 + .2, y1 + 3.3, .8, .56)
o2, y2 = o1 + .2 + UPPER * .8, y1 + 3.3 + UPPER * .56
strip(ring(o2, y2), ring(o2, y2 + 5), DARK)
a = ring(o2, y2 + 5); b = ring(4, y2 + 7); strip(b, a, DARK); strip(ring(-6, y2 + 7.5), b, DARK)
for k in range(0, 88, 4):
    p = ring(o1 + 2.15, y1)[k]; box(p + [0, 1.1, 0], (.35, 2.2, .35), WALL)
for y, o in ((1.05 + .42, 0), (y1 + 3.3 + .42, o1 + .2)):
    r = ring(o, y); n = len(r)
    for i in range(n):
        beam(r[i], r[(i + 1) % n], .018, STEEL)
        if i % 2 == 0: beam(r[i] - [0, .42, 0], r[i], .014, STEEL)

for s in (-1, 1):
    box((s * (BX + .16), .42, 0), (.18, .92, 2 * BZ), DARK); box((0, .42, s * (BZ + .16)), (2 * BX, .92, .18), DARK)
for sx in (-1, 1):
    box((sx * 4.9, .77, -10.2), (4.6, .07, .42), TOPS[sx > 0]); box((sx * 4.9, .17, -10.2), (5, .34, 1.1), DARK)
box((0, .38, 9.95), (3.6, .76, .6), DARK); box((0, .77, 9.95), (3.8, .04, .7), WALL)
for i in range(5): box((-1.3 + i * .65, .93, 9.98), (.42, .28, .03), DARK)

TY = 9.2
def truss(a, b):
    a, b = np.array(a, float), np.array(b, float); d = b - a; L = np.linalg.norm(d); d /= L; s = np.cross([0, 1, 0], d) * .24; up = np.array([0, .24, 0])
    for e in (s + up, s - up, -s + up, -s - up): beam(a + e, b + e, .028, STEEL)
    n = int(L / .6)
    for i in range(n):
        p, q = a + d * L * i / n, a + d * L * (i + 1) / n; f = 1 if i % 2 else -1
        beam(p + s + up * f, q + s - up * f, .014, STEEL); beam(p - s + up * f, q - s - up * f, .014, STEEL); beam(p + s * f - up, q - s * f - up, .014, STEEL)


for z in (-7.4, 7.4): truss((-10, TY, z), (10, TY, z))
for x in (-10, 10): truss((x, TY, -7.4), (x, TY, 7.4))
for z in (-2.6, 2.6): truss((-10, TY + .6, z), (10, TY + .6, z))
heads = []
for z in (-7.4, 7.4):
    for x in np.linspace(-9, 9, 8): heads.append((x, TY - .55, z))
for x in (-10, 10):
    for z in np.linspace(-5, 5, 4): heads.append((x, TY - .55, z))
for h in heads:
    box(np.array(h) + [0, .22, 0], (.3, .12, .3), DARK); box(h, (.26, .34, .26), DARK, rng.uniform(0, 1))
for sx in (-1, 1):
    for sz in (-1, 1):
        for k in range(6): box((sx * (8.2 + .05 * k), TY + 1.6 - k * .33, sz * 5.6), (.9, .3, .55), DARK, -sx * .5)
    x = sx * (HX + o1 + .1); y = y1 + 4.9
    box((x + sx * .2, y, 0), (.3, 5.3, 13.6), DARK)
    for z in (-6, 6): beam((x + sx * .2, y + 2.5, z), (x + sx * .2, y2 + 6, z), .03, STEEL)

Q = np.array(quads); n = len(Q); V = Q.reshape(-1, 3); T = np.arange(n * 4).reshape(-1, 4)
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
to = lambda v: np.stack([v[..., 0], -v[..., 2], v[..., 1]], -1)
me = bpy.data.meshes.new('shell'); me.from_pydata(to(V), [], T.tolist())
for nm in ('bake', 'alb'): me.color_attributes.new(nm, 'FLOAT_COLOR', 'CORNER')
me.color_attributes['alb'].data.foreach_set('color', np.repeat(np.concatenate([np.array(albedo), np.ones((n, 1))], 1), 4, 0).astype(np.float32).ravel())
me.color_attributes.active_color = me.color_attributes['bake']
ob = bpy.data.objects.new('shell', me); sc.collection.objects.link(ob)
m = bpy.data.materials.new('m'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'alb'; d = nt.nodes.new('ShaderNodeBsdfDiffuse'); o = nt.nodes.new('ShaderNodeOutputMaterial')
nt.links.new(a.outputs[0], d.inputs[0]); nt.links.new(d.outputs[0], o.inputs[0]); me.materials.append(m)


def emitter(pts, e, col, name):
    q = bpy.data.meshes.new(name); q.from_pydata(to(np.array(pts, float)), [], [[0, 1, 2, 3]]); ob2 = bpy.data.objects.new(name, q); sc.collection.objects.link(ob2)
    mm = bpy.data.materials.new(name); mm.use_nodes = True; t = mm.node_tree; t.nodes.clear(); em = t.nodes.new('ShaderNodeEmission'); oo = t.nodes.new('ShaderNodeOutputMaterial')
    em.inputs[0].default_value = (*col, 1); em.inputs[1].default_value = e; t.links.new(em.outputs[0], oo.inputs[0]); q.materials.append(mm); return ob2


court = [emitter([(-8.4, .01, 7), (8.4, .01, 7), (8.4, .01, -7), (-8.4, .01, -7)], 1.7, (1, .93, .85), 'mat')]
for x in np.linspace(-9, 9, 6):
    for z in (-7.4, 7.4):
        l = bpy.data.lights.new('k', 'SPOT'); l.energy = 260; l.spot_size = 2.4; l.spot_blend = 1; l.color = (1, .94, .86); lo = bpy.data.objects.new('k', l); lo.location = (x, -z * .4, 9); sc.collection.objects.link(lo); court.append(lo)
for t in np.linspace(0, 2 * np.pi, 13)[:-1]:
    l = bpy.data.lights.new('h', 'POINT'); l.energy = 220; l.shadow_soft_size = 1; l.color = (.8, .88, 1); lo = bpy.data.objects.new('h', l); lo.location = (23 * np.cos(t), 22 * np.sin(t), 17.5); sc.collection.objects.link(lo); court.append(lo)
led = []
for s in (-1, 1):
    x, z = s * (BX + .03), s * (BZ + .03)
    led.append(emitter([(x, .02, -BZ), (x, .02, BZ), (x, .86, BZ), (x, .86, -BZ)], 6, (1, 1, 1), 'l')); led.append(emitter([(-BX, .02, z), (BX, .02, z), (BX, .86, z), (-BX, .86, z)], 6, (1, 1, 1), 'l'))
    X = s * (HX + o1 - .02); led.append(emitter([(X, y1 + 2.4, -6.5), (X, y1 + 2.4, 6.5), (X, y1 + 7.2, 6.5), (X, y1 + 7.2, -6.5)], 5, (1, 1, 1), 'l'))
r = ring(o1 + .02, y1 + 2.3)
for i in range(0, len(r)):
    a, b = r[i], r[(i + 1) % len(r)]; led.append(emitter([a, b, b + [0, .8, 0], a + [0, .8, 0]], 5, (1, 1, 1), 'l'))
sc.render.engine = 'CYCLES'; sc.world = bpy.data.worlds.new('w')
sc.cycles.samples = 320; sc.cycles.max_bounces = 4
bpy.context.view_layer.objects.active = ob; ob.select_set(True)
res = []
for on, off in ((court, led), (led, court)):
    for q in on: q.hide_render = False
    for q in off: q.hide_render = True
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT', 'COLOR'}, target='VERTEX_COLORS')
    c = np.zeros(n * 16, np.float32); me.color_attributes['bake'].data.foreach_get('color', c); res.append(c.reshape(-1, 4)[:, :3].copy())
A, B = res
print('bake', np.percentile(A, [50, 95, 99.9]), np.percentile(B, [50, 95, 99.9]))
enc = lambda c, k: np.clip(np.sqrt(np.clip(c / k, 0, 1)) * 255 + .5, 0, 255).astype(np.uint8)
idx = np.concatenate([T[:, [0, 1, 2]], T[:, [0, 2, 3]]]).astype(np.uint32)
S = np.array(seats); print(n, len(V), len(S))
lum = B.mean(1, keepdims=True)
with open(f'{OUT}/arena.bin', 'wb') as f:
    f.write(struct.pack('<4I', len(V), len(idx) * 3, len(S), len(heads)))
    f.write(np.concatenate([np.round(V * 500), np.repeat([KINDS[c] for c in albedo], 4)[:, None]], 1).astype(np.int16).tobytes())
    f.write(np.concatenate([enc(A, .25), enc(lum, .35)], 1).tobytes())
    f.write(idx.tobytes())
    f.write(np.round(S * [500, 500, 500, 1]).astype(np.int16).tobytes())
    f.write(np.array(heads, np.float32).tobytes())
