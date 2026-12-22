import sys, os
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np, bpy
from people import body, dominant_joint, faces, JOINTS
from PIL import Image

OUT = sys.argv[1]
COLS, ROWS, CW, CH, PPM = 16, 10, 128, 204, 88
rng = np.random.default_rng(7)
LOD = 3
F, DJ = faces(LOD), np.array([JOINTS[i] for i in dominant_joint(LOD)])
REST, _ = body({}, np.zeros(45, np.float32), LOD)

head = np.char.startswith(DJ, 'c_head') | np.char.startswith(DJ, 'c_neck_twist') | np.isin(DJ, ['c_jaw'])
top = np.isin(DJ, ['c_spine0', 'c_spine1', 'c_spine2', 'c_spine3', 'r_clavicle', 'l_clavicle', 'c_neck']) | (np.char.find(DJ, 'uparm') >= 0)
low = np.isin(DJ, ['root', 'body_world']) | (np.char.find(DJ, 'upleg') >= 0) | (np.char.find(DJ, 'lowleg') >= 0) | (np.char.find(DJ, 'talo') >= 0)
feet = (np.char.find(DJ, 'foot') >= 0) | (np.char.find(DJ, 'ball') >= 0) | (np.char.find(DJ, 'tarsal') >= 0) | (np.char.find(DJ, 'subtalar') >= 0)
top |= low & (REST[:, 1] > 0.90)
low &= ~top
sleeve = np.char.find(DJ, 'lowarm') >= 0


def both(**k):
    o = {}
    for n, v in k.items():
        o['l_' + n] = v
        o['r_' + n] = v
    return o


SIT = both(upleg_rz=-1.45, knee_bend=1.45)
def pose(row, r):
    j = lambda s=0.12: float(r.normal(0, s))
    base = {'spine_lean0': j(0.07), 'spine_twist0': j(0.15), 'head_twist': j(0.3), 'head_bend': j(0.12), 'head_lean': j(0.1)}
    if row == 0:
        o = {**base, **SIT, **both(uparm_ry=-.72, uparm_rz=.35, elbow_bend=.95, uparm_twist=.15), 'spine_bend0': .1 + j(), 'l_elbow_bend': .95 + j(.25), 'r_elbow_bend': .95 + j(.25)}
        return o if r.random() < .6 else {**o, 'r_uparm_rz': .75, 'r_elbow_bend': 2.1, 'r_uparm_ry': -.65}
    if row == 1:
        return {**base, **SIT, **both(uparm_ry=-.7, uparm_rz=.95, elbow_bend=1.7, uparm_twist=.3), 'spine_bend0': .55 + j(), 'head_bend': -.35, 'l_elbow_bend': 1.0 + j(.3)}
    if row in (2, 3):
        k = row == 3
        return {**base, **SIT, **both(uparm_ry=-.1 + j(.06), uparm_rz=.95 if k else .55, elbow_bend=1.35, uparm_twist=.5), 'spine_bend0': .15}
    if row in (4, 5):
        k = 1 if row == 4 else -1
        return {**base, 'l_uparm_ry': 1.75 + j(.2), 'r_uparm_ry': 1.75 + j(.2), 'l_uparm_rz': .2 + j(), 'r_uparm_rz': .2 + j(), 'l_elbow_bend': .45 + .3 * k, 'r_elbow_bend': .45 - .3 * k, 'spine_lean0': .12 * k, 'spine_bend0': -.15, 'l_knee_bend': .1, 'head_bend': -.25}
    if row == 6:
        return {**base, 'r_uparm_ry': 1.55 + j(), 'r_elbow_bend': 1.0 + j(.25), 'r_uparm_rz': .4, 'l_uparm_ry': -.3 + j(), 'l_elbow_bend': 1.5, 'l_uparm_rz': .3, 'spine_lean0': .12, 'head_bend': -.15}
    if row == 7:
        return {**base, **both(uparm_ry=.75 + j(.15), uparm_rz=1.0, elbow_bend=1.1, uparm_twist=.2), 'head_bend': -.1}
    if row == 8:
        return {**base, 'r_uparm_ry': .55 + j(), 'r_uparm_rz': 1.15, 'r_elbow_bend': 1.0, 'l_uparm_ry': -.4 + j(), 'l_uparm_rz': .4, 'l_elbow_bend': 1.5 + j()}
    return {**base, **both(uparm_ry=1.95 + j(.06), uparm_rz=.35, elbow_bend=.2), 'head_bend': -.1}


def smooth(v, m, it):
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    for _ in range(it):
        s, c = np.zeros_like(v), np.zeros(len(v))
        for a, b in ((0, 1), (1, 0)):
            np.add.at(s, e[:, a], v[e[:, b]]); np.add.at(c, e[:, a], 1)
        v = np.where(m[:, None], v * .4 + .6 * s / np.maximum(c, 1)[:, None], v)
    return v


def normals(v):
    n = np.zeros_like(v); f = np.cross(v[F[:, 1]] - v[F[:, 0]], v[F[:, 2]] - v[F[:, 0]])
    for k in range(3):
        np.add.at(n, F[:, k], f)
    return n / (np.linalg.norm(n, axis=1)[:, None] + 1e-9)


verts, tris, cols, base = [], [], [], 0
def add(v, f, c):
    global base
    verts.append(v); tris.append(f + base); cols.append(c); base += len(v)


def box(c, s, col, axis=None):
    q = np.array([[x, y, z] for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)], float) * np.array(s) / 2 + np.array(c)
    f = np.array([[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]])
    add(q, f, np.tile(col, (8, 1)))


def blob(c, s, col):
    a, b = np.meshgrid(np.linspace(0, np.pi, 9), np.linspace(0, 2 * np.pi, 13)[:-1], indexing='ij')
    v = np.stack([np.sin(a) * np.cos(b), np.cos(a), np.sin(a) * np.sin(b)], -1).reshape(-1, 3) * s + c
    f = [[i * 12 + j, (i + 1) * 12 + j, i * 12 + (j + 1) % 12] for i in range(8) for j in range(12)] + [[(i + 1) * 12 + j, (i + 1) * 12 + (j + 1) % 12, i * 12 + (j + 1) % 12] for i in range(8) for j in range(12)]
    add(v, np.array(f), np.tile(col, (len(v), 1)))


TOP, SKIN, DARK, PROP = np.array([0, 1, 0.]), np.array([0, 0, 1.]), np.array([0, 0, 0.]), np.array([0, 1, 1.])
def girth(i):
    v, _ = body({}, i, LOD)
    w = v[top & (np.abs(REST[:, 0]) < .3) & (np.abs(REST[:, 1] - 1.05) < .08)]
    return np.ptp(w[:, 0]) * np.ptp(w[:, 2]) / np.ptp(v[:, 1])


pool = sorted((rng.normal(0, .75, 45).astype(np.float32) for _ in range(90)), key=girth)[:52]
people = [(pool[i], rng.random(4), rng.uniform(-.45, .45)) for i in rng.permutation(52)[:COLS]]
hands = {s: np.array([d.startswith(s + '_') and any(k in d for k in ('wrist', 'middle1', 'index1')) for d in DJ]) for s in 'lr'}
for row in range(ROWS):
    for col, (ident, k, turn) in enumerate(people):
        v, _ = body(pose(row, rng), ident, LOD)
        n = normals(v)
        phase = rng.uniform(0, 9)
        fold = .017 * np.sin(v[:, 1] * 38 + v[:, 0] * 21 + phase) + .008 * np.sin(v[:, 0] * 55 - v[:, 1] * 17)
        clothed = top | low | (sleeve & (k[2] > .6))
        v = np.where((top)[:, None], v + n * (.022 + fold[:, None]), v)
        v = np.where((low)[:, None], v + n * (.016 + .7 * fold[:, None]), v)
        v = smooth(v, clothed & ~sleeve, 2)
        hairline = REST[:, 1] > 1.615 + .5 * np.clip(REST[:, 2] - .02, 0, .1) + (REST[:, 2] > .07) * .035
        hair = head & (hairline | ((REST[:, 2] < -.02) & (REST[:, 1] > 1.5))) & (k[0] > .06)
        v = np.where(hair[:, None], v + n * (.018 + .02 * k[1]), v)
        c = np.where(clothed[:, None] & (top | sleeve)[:, None], TOP, np.where((low | feet | hair)[:, None], DARK, SKIN))
        v[:, 1] -= v[:, 1].min()
        ct, st = np.cos(turn), np.sin(turn)
        R = np.array([[ct, 0, st], [0, 1, 0], [-st, 0, ct]])
        mid = v[head].mean(0)
        v = (v - [mid[0] * .5, 0, 0]) @ R.T
        o = np.array([(col + .5) * CW / PPM, -(row + 1) * CH / PPM + 3 / PPM, 0])
        add(v + o, F, c)
        hc = v[head].mean(0) + o
        if k[3] > .62:
            blob(hc + R @ [0, -.12, -.11], [.1, .22, .06], DARK)
            blob(hc + R @ [0, .055, -.045], [.095, .1, .1], DARK)
        if row == 8:
            h = v[hands['r']].mean(0) + o
            box(h + [0, .06, .03], [.08, .155, .012], PROP)
        if row == 9:
            a, b = v[hands['r']].mean(0) + o, v[hands['l']].mean(0) + o
            xs = np.linspace(0, 1, 15)
            t = np.array([a + (b - a) * x + [0, -.07 * np.sin(np.pi * x) + dy, .05 + .03 * np.sin(x * 17 + dy * 9)] for dy in (.05, -.2) for x in xs])
            f = np.array([[i, i + 15, i + 1] for i in range(14)] + [[i + 1, i + 15, i + 16] for i in range(14)])
            add(t, np.concatenate([f, f[:, ::-1]]), np.tile(TOP, (30, 1)))

V, T, C = np.concatenate(verts), np.concatenate(tris), np.concatenate(cols)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
me = bpy.data.meshes.new('crowd')
me.from_pydata(np.stack([V[:, 0], -V[:, 2], V[:, 1]], 1), [], T.tolist())
me.polygons.foreach_set('use_smooth', np.ones(len(T), bool))
at = me.color_attributes.new('mask', 'FLOAT_COLOR', 'POINT')
at.data.foreach_set('color', np.concatenate([C, np.ones((len(C), 1))], 1).astype(np.float32).ravel())
ob = bpy.data.objects.new('crowd', me); sc.collection.objects.link(ob)


def material(name, lit):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    if lit:
        s = nt.nodes.new('ShaderNodeBsdfPrincipled'); s.inputs['Base Color'].default_value = (.75, .75, .75, 1); s.inputs['Roughness'].default_value = .6
        nt.links.new(s.outputs[0], out.inputs[0])
    else:
        a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'mask'; e = nt.nodes.new('ShaderNodeEmission')
        nt.links.new(a.outputs[0], e.inputs[0]); nt.links.new(e.outputs[0], out.inputs[0])
    return m


W, H = COLS * CW, ROWS * CH
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = max(W, H) / PPM
cam.location = (W / PPM / 2, -20, -H / PPM / 2); cam.rotation_euler = (np.pi / 2, 0, 0)
def sun(rot, e, ang):
    l = bpy.data.lights.new('s', 'SUN'); l.energy = e; l.angle = ang; o = bpy.data.objects.new('s', l); o.rotation_euler = rot; sc.collection.objects.link(o)
sun((np.radians(48), 0, np.radians(42)), 2.3, .12)
sun((np.radians(-38), np.radians(-14), 0), 5.0, .2)
sun((np.radians(105), 0, np.radians(-50)), .35, .8)
sc.world = bpy.data.worlds.new('w'); sc.world.use_nodes = True
sc.world.node_tree.nodes['Background'].inputs[0].default_value = (.05, .05, .05, 1)
r = sc.render; r.engine = 'CYCLES'; r.film_transparent = True; r.resolution_x, r.resolution_y = W, H
r.image_settings.file_format = 'PNG'; r.image_settings.color_mode = 'RGBA'
sc.view_settings.view_transform = 'Standard'
sc.cycles.use_denoising = True
imgs = {}
for name, spp in (('lit', 48), ('mask', 16)):
    ob.data.materials.clear(); ob.data.materials.append(material(name, name == 'lit'))
    sc.cycles.samples = spp; sc.cycles.use_denoising = name == 'lit'
    sc.view_settings.view_transform = 'Standard' if name == 'lit' else 'Raw'
    r.filepath = f'/home/user/lab/stage/crowd_{name}.png'
    bpy.ops.render.render(write_still=True)
    imgs[name] = np.array(Image.open(r.filepath).convert('RGBA'))
lit, mask = imgs['lit'], imgs['mask']
o = np.dstack([lit[..., 1], mask[..., 1], mask[..., 2], lit[..., 3]])
solid = o[..., 3] > 0
from scipy.ndimage import distance_transform_edt
i = distance_transform_edt(~solid, return_distances=False, return_indices=True)
near = distance_transform_edt(~solid) < 6
rgb = o[i[0], i[1], :3]; o[..., :3] = np.where(near[..., None], rgb, 0)
Image.fromarray(o).save(OUT, lossless=True, exact=True, method=6)
print(os.path.getsize(OUT))
