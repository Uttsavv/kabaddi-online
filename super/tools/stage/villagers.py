import sys, os
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np, bpy
from people import body, dominant_joint, faces, JOINTS
from villagers_pose import CROSS, SIT, both
from PIL import Image
from scipy.ndimage import distance_transform_edt

OUT, WORK = sys.argv[1:3]
COLS, ROWS, CW, CH, PPM, LOD = 16, 10, 128, 204, 88, 3
rng = np.random.default_rng(17)
F, DJ = faces(LOD), np.array([JOINTS[i] for i in dominant_joint(LOD)])
REST, _ = body({}, np.zeros(45, np.float32), LOD)
has = lambda *k: np.any([np.char.find(DJ, q) >= 0 for q in k], 0)
head = has('c_head', 'c_neck_twist', 'c_jaw')
feet = has('foot', 'ball', 'tarsal', 'subtalar', 'talo')
legs = has('upleg', 'lowleg') | np.isin(DJ, ['root', 'body_world'])
trunk = has('c_spine', 'clavicle') | (DJ == 'c_neck') | (legs & (REST[:, 1] > .92))
upper, fore = has('uparm'), has('lowarm')
legs &= ~trunk
SHIRT, SKIN, DARK, CLOTH = np.array([0, 1, 0.]), np.array([0, 0, 1.]), np.zeros(3), np.array([0, 1, 1.])




def pose(row, r):
    j = lambda s=.12: float(r.normal(0, s))
    b = {'spine_lean0': j(.07), 'spine_twist0': j(.15), 'head_twist': j(.3), 'head_bend': j(.1), 'head_lean': j(.1)}
    if row == 0: return {**b, **CROSS, **both(uparm_ry=-.75, uparm_rz=.5, elbow_bend=.75), 'spine_bend0': .28 + j(), 'head_bend': -.2}
    if row == 1:
        o = {**b, **CROSS, **both(uparm_ry=-.3, uparm_rz=.7, elbow_bend=1.4, uparm_twist=.5), 'spine_bend0': .1}
        return o if r.random() < .45 else {**o, 'r_uparm_ry': 1.4 + j(.2), 'r_elbow_bend': .5, 'r_uparm_rz': .2}
    if row == 2: return {**b, **SIT, **both(uparm_ry=-.72, uparm_rz=.4, elbow_bend=1.0), 'spine_bend0': .2 + j(), 'head_bend': -.1}
    if row == 3: return {**b, **SIT, 'r_uparm_ry': 1.5 + j(.2), 'r_elbow_bend': .5, 'l_uparm_ry': -.65, 'l_uparm_rz': .4, 'l_elbow_bend': 1.0, 'head_bend': -.15}
    if row == 4:
        o = {**b, **both(uparm_ry=-.98, uparm_rz=.1, elbow_bend=.25), 'spine_lean0': j(.05), 'l_knee_bend': .12}
        k = r.random()
        if k < .4: return {**o, **both(uparm_ry=-.8, uparm_rz=.55, elbow_bend=1.75, uparm_twist=.9)}
        return o if k < .7 else {**o, **both(uparm_ry=-.95, uparm_rz=-.35, elbow_bend=.7)}
    if row == 5: return {**b, 'r_uparm_ry': -.55, 'r_uparm_rz': -.1, 'r_elbow_bend': 1.55, 'r_uparm_twist': -.5, 'l_uparm_ry': -.95, 'l_elbow_bend': .3, 'spine_lean0': .06 + j(.05), 'l_knee_bend': .2} if r.random() < .5 else {**b, 'r_uparm_ry': .1, 'r_uparm_rz': .8, 'r_elbow_bend': 2.0, 'l_uparm_ry': -.95, 'l_elbow_bend': .3}
    if row in (6, 7):
        k = row == 7
        return {**b, **both(uparm_ry=-.1 + j(.06), uparm_rz=.95 if k else .5, elbow_bend=1.35, uparm_twist=.5), 'head_bend': -.05}
    k = 1 if row == 8 else -1
    return {**b, 'l_uparm_ry': 1.45 + j(.25) + .2 * k, 'r_uparm_ry': 1.45 + j(.25) - .2 * k, 'l_uparm_rz': .2 + j(), 'r_uparm_rz': .2 + j(), 'l_elbow_bend': .5 + .3 * k, 'r_elbow_bend': .5 - .3 * k, 'spine_lean0': .1 * k, 'spine_bend0': -.1, 'l_knee_bend': .15, 'head_bend': -.15}


EDGE = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
def smooth(v, m, it):
    for _ in range(it):
        s, c = np.zeros_like(v), np.zeros(len(v))
        for a, b in ((0, 1), (1, 0)): np.add.at(s, EDGE[:, a], v[EDGE[:, b]]); np.add.at(c, EDGE[:, a], 1)
        v = np.where(m[:, None], v * .4 + .6 * s / np.maximum(c, 1)[:, None], v)
    return v


def normals(v):
    n = np.zeros_like(v); f = np.cross(v[F[:, 1]] - v[F[:, 0]], v[F[:, 2]] - v[F[:, 0]])
    for k in range(3): np.add.at(n, F[:, k], f)
    return n / (np.linalg.norm(n, axis=1)[:, None] + 1e-9)


verts, tris, cols, base = [], [], [], 0
def add(v, f, c):
    global base
    verts.append(v); tris.append(np.asarray(f) + base); cols.append(np.broadcast_to(c, (len(v), 3))); base += len(v)


def loft(rings, colour):
    n = len(rings[0]); v = np.concatenate(rings); f = []
    for i in range(len(rings) - 1):
        for j in range(n): a, b = i * n + j, i * n + (j + 1) % n; f += [[a, b, a + n], [b, b + n, a + n]]
    add(v, f, colour)


def blob(c, s, col, wrap=0.):
    a, b = np.meshgrid(np.linspace(0, np.pi, 13), np.linspace(0, 2 * np.pi, 25)[:-1], indexing='ij'); d = np.stack([np.sin(a) * np.cos(b), np.cos(a), np.sin(a) * np.sin(b)], -1).reshape(-1, 3)
    d *= 1 + wrap * np.sin(d[:, 1:2] * 22 + d[:, :1] * 9 + d[:, 2:] * 5)
    f = [[i * 24 + j, (i + 1) * 24 + j, i * 24 + (j + 1) % 24] for i in range(12) for j in range(24)] + [[(i + 1) * 24 + j, (i + 1) * 24 + (j + 1) % 24, i * 24 + (j + 1) % 24] for i in range(12) for j in range(24)]
    add(d * s + c, f, col)


def drape(v, part, y0, y1, flare, colour, phase, steps=9):
    """Cloth hung round whatever of the body is between two heights."""
    rings, t = [], np.linspace(0, 2 * np.pi, 41)[:-1]; d = np.stack([np.cos(t), np.sin(t)], 1); far = None
    for i, y in enumerate(np.linspace(y0, y1, steps)):
        w = v[part & (abs(v[:, 1] - y) < .05)]
        if len(w) < 4:
            if far is None: continue
            r = far
        else: r = np.maximum((w[:, [0, 2]] @ d.T).max(0) + .02, .05); mid = 0
        far = r if far is None else np.maximum(r, far * .985); k = i / (steps - 1)
        q = d * (far * (1 + flare * k) * (1 + (.02 + .07 * k) * np.sin(t * 9 + phase + y * 3)))[:, None]; rings.append(np.stack([q[:, 0], np.full(len(q), y), q[:, 1]], 1))
    loft(rings, colour)


WEAR = ['shirt'] * 5 + ['lungi'] * 3 + ['kurta'] * 3 + ['saree'] * 3 + ['boy'] * 2
people = []
for w in WEAR:
    who = rng.normal(0, .7, 45).astype(np.float32); people.append((w, who, rng.random(4), rng.uniform(-.4, .4)))
for row in range(ROWS):
    for col, (wear, who, k, turn) in enumerate(people):
        v, _ = body(pose(row, rng), who, LOD); n = normals(v); ph = rng.uniform(0, 9); stands = row > 3
        wave = np.sin(v[:, 1] * 38 + v[:, 0] * 21 + ph) + .5 * np.sin(v[:, 0] * 55 - v[:, 1] * 17)
        sleeve = upper | (fore & (wear in ('kurta',) or k[2] > .7))
        if wear == 'saree': sleeve = upper & (np.abs(REST[:, 0]) < .34)
        top, shin = trunk | sleeve, legs & (REST[:, 1] < .48)
        low = legs & ~(shin if wear == 'boy' else np.zeros(len(v), bool))
        loose = {'lungi': .035, 'kurta': .032, 'saree': .035}.get(wear, .016)
        v = np.where(top[:, None], v + n * (.024 + .013 * wave)[:, None], v); v = np.where(low[:, None], v + n * (loose + .012 * wave)[:, None], v)
        v = smooth(v, (trunk | low), 6 if loose > .02 else 2)
        line = REST[:, 1] > 1.615 + .5 * np.clip(REST[:, 2] - .02, 0, .1) + (REST[:, 2] > .07) * .035
        hair = head & (line | ((REST[:, 2] < -.02) & (REST[:, 1] > 1.5))); v = np.where(hair[:, None], v + n * (.018 + .015 * k[1]), v)
        lowc = {'shirt': DARK, 'boy': DARK, 'lungi': CLOTH, 'kurta': CLOTH, 'saree': SHIRT}[wear]
        c = np.where(top[:, None], CLOTH if wear == 'saree' else SHIRT, np.where(low[:, None], lowc, np.where(hair[:, None], DARK, SKIN)))
        hands = v[has('wrist', 'middle', 'index')]
        v[:, 1] -= v[:, 1].min(); mid = v[head].mean(0); v -= [mid[0] * .5, 0, 0]
        size = .74 if wear == 'boy' else .93 if wear == 'saree' else 1.
        ct, st = np.cos(turn), np.sin(turn); R = np.array([[ct, 0, st], [0, 1, 0], [-st, 0, ct]]); o = np.array([(col + .5) * CW / PPM, -(row + 1) * CH / PPM + 3 / PPM, 0])
        start = len(verts)
        add(v, F, c); hc = v[head].mean(0); up = v[head][:, 1].max()
        if stands:
            hip = v[legs | trunk]; lower = legs | feet
            if wear == 'saree': drape(v, legs | trunk, .98, .05, .10, SHIRT, ph)
            if wear == 'lungi': drape(v, legs | trunk, .98, .16, .05, CLOTH, ph)
            if wear == 'kurta': drape(v, legs | trunk, 1.02, .52, .12, SHIRT, ph)
        if wear == 'saree':
            blob(hc + [0, .045, -.075], [.115, .145, .115], SHIRT, .015); blob(hc + [0, -.2, -.09], [.17, .22, .10], SHIRT, .03)
            s = np.array([v[trunk & (REST[:, 0] < -.1) & (REST[:, 1] > 1.4)].mean(0), v[trunk & (abs(REST[:, 0]) < .08) & (abs(REST[:, 1] - 1.2) < .05) & (REST[:, 2] > 0)].mean(0) + [0, 0, .035], v[trunk & (REST[:, 0] > .1) & (abs(REST[:, 1] - 1.0) < .06)].mean(0)]) + [0, 0, .02]
            t = np.linspace(0, 1, 12)[:, None]; line_ = s[0] * (1 - t) ** 2 + 2 * s[1] * t * (1 - t) + s[2] * t ** 2; loft([np.stack([p + [dx * .8, dx, dz] for dx, dz in ((.1, 0), (.1, .03), (-.1, .03), (-.1, 0))]) for p in line_], SHIRT)
        turban = wear == 'kurta' or (wear == 'lungi' and k[0] > .45)
        if turban: blob(np.array([hc[0], up - .055, hc[2] - .01]), [.135, .085, .145], CLOTH if k[3] > .45 else SHIRT, .06)
        if wear == 'lungi' and not turban:
            a = v[trunk & (REST[:, 1] > 1.42)]; blob(a.mean(0) + [-.09, .015, .02], [.06, .05, .13], CLOTH, .05)
        for i in range(start, len(verts)): verts[i] = verts[i] @ R.T * size + o

V, T, C = np.concatenate(verts), np.concatenate(tris), np.concatenate(cols)
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
me = bpy.data.meshes.new('crowd'); me.from_pydata(np.stack([V[:, 0], -V[:, 2], V[:, 1]], 1), [], T.tolist()); me.polygons.foreach_set('use_smooth', np.ones(len(T), bool))
me.color_attributes.new('mask', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', np.concatenate([C, np.ones((len(C), 1))], 1).astype(np.float32).ravel())
ob = bpy.data.objects.new('crowd', me); sc.collection.objects.link(ob)


def material(name):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); out = nt.nodes.new('ShaderNodeOutputMaterial')
    if name == 'lit': s = nt.nodes.new('ShaderNodeBsdfDiffuse'); s.inputs[0].default_value = (.75, .75, .75, 1)
    else: a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'mask'; s = nt.nodes.new('ShaderNodeEmission'); nt.links.new(a.outputs[0], s.inputs[0])
    nt.links.new(s.outputs[0], out.inputs[0]); return m


W, H = COLS * CW, ROWS * CH
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = max(W, H) / PPM; cam.location = (W / PPM / 2, -20, -H / PPM / 2); cam.rotation_euler = (np.pi / 2, 0, 0)
# The sun is on the right of every picture. The game mirrors them so that it stays on the side it really is.
from mathutils import Vector
for d, e, a in ((Vector((.86, -.28, .5)), 3.6, .03), (Vector((-.2, -.5, .9)), .5, .9)):
    l = bpy.data.lights.new('s', 'SUN'); l.energy = e; l.angle = a; o = bpy.data.objects.new('s', l); o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = d.to_track_quat('Z', 'Y'); sc.collection.objects.link(o)
sc.world = bpy.data.worlds.new('w'); sc.world.use_nodes = True; sc.world.node_tree.nodes['Background'].inputs[0].default_value = (.20, .20, .20, 1)
r = sc.render; r.engine = 'CYCLES'; r.film_transparent = True; r.resolution_x, r.resolution_y = W, H; r.image_settings.file_format = 'PNG'; r.image_settings.color_mode = 'RGBA'
imgs = []
for name, spp in (('lit', 40), ('mask', 16)):
    ob.data.materials.clear(); ob.data.materials.append(material(name)); sc.cycles.samples = spp; sc.cycles.use_denoising = name == 'lit'; sc.view_settings.view_transform = 'Standard' if name == 'lit' else 'Raw'
    r.filepath = f'{WORK}/villagers_{name}.png'; bpy.ops.render.render(write_still=True); imgs.append(np.array(Image.open(r.filepath).convert('RGBA')))
lit, mask = imgs
o = np.dstack([lit[..., 1], mask[..., 1], mask[..., 2], lit[..., 3]]); solid = o[..., 3] > 0; far, i = distance_transform_edt(~solid, return_indices=True)
o[..., :3] = np.where((far < 6)[..., None], o[i[0], i[1], :3], 0)
Image.fromarray(o).save(OUT, quality=44, alpha_quality=50, exact=True, method=6); print(os.path.getsize(OUT))
k = np.dstack([lit[..., 1]] * 3) / 255. ; m = mask[..., :3] / 255.; prop = np.minimum(m[..., 1], m[..., 2])[..., None]
alb = np.array([.9, .35, .2]) * m[..., 1:2] * (1 - prop) + np.array([.5, .28, .18]) * m[..., 2:3] * (1 - prop) + prop * .95 + .06 * (1 - np.maximum(m[..., 1:2], m[..., 2:3]))
Image.fromarray((np.where(solid[..., None], k * alb ** .6, .35) * 255).astype(np.uint8)).save(f'{WORK}/villagers.jpg')
