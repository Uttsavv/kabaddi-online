"""python squad.py <folder with super/assets/athletes of bbbd7a8>: brings the sculpted squad to the height and girths of fourteen kabaddi players, in the order of the roster."""
import json, os, shutil, sys
import numpy as np
from scipy.spatial import ConvexHull

SRC, OUT = sys.argv[1] + '/super/assets/athletes/', os.path.dirname(os.path.abspath(__file__)) + '/../../assets/athletes/'
SPAN = 2.2
PARTS = 'arm', 'fore', 'chest', 'waist', 'seat', 'thigh', 'calf', 'neck'
# cm: height, then girths in the order of PARTS
MEN = dict(
    arjun=(183, 36, 29.5, 107, 79, 97, 58, 38.5, 40), kiran=(169, 31, 26, 95, 72, 89, 52, 35, 36), dev=(186, 40, 31.5, 119, 95, 107, 65, 42.5, 44),
    manoj=(178, 34.5, 28.5, 104, 82, 97, 59, 39, 40), rohit=(187, 33, 28, 102, 77, 95, 55.5, 37.5, 39), vivek=(179, 36.5, 29.5, 109, 80, 97, 58.5, 38.5, 41),
    sanjay=(173, 37, 30, 111, 91, 103, 63, 41, 42), imran=(191, 42, 33, 124, 100, 111, 67, 44, 46), yash=(168, 32, 26.5, 97, 73, 90, 54, 36, 37),
    omkar=(174, 33, 27.5, 99, 75, 92, 54.5, 36.5, 38), lakshay=(192, 38, 30.5, 113, 82, 100, 61, 40.5, 42), tej=(184, 40.5, 32, 118, 91, 105, 65, 43, 45),
    harsh=(176, 37, 30, 109, 80, 98, 61, 40, 41), aman=(189, 34, 28.5, 105, 78, 97, 57, 38.5, 40))

# cm forward, cm below the shoulder, half height, and the span from breastbone to armpit: pecs set high and square over the ribs
PECS = (1.3, 2., 4.5, .1, .85), (-1.1, 14.5, 3.6, .12, .85), (1.4, 20.5, 4., .35, .8)

top = json.load(open(SRC + 'athletes.json'))
blob = bytearray(open(SRC + 'athletes.bin', 'rb').read())
BONE = {n: i for i, n in enumerate(top['bones'])}
CLASS = {'hips': 'seat', 'spine1': 'waist', 'chest': 'chest', 'neck': 'neck', 'upperArm': 'arm', 'upperTwist': 'arm', 'elbowH': 'arm', 'foreArm': 'fore', 'foreTwist': 'fore', 'thigh': 'thigh', 'thighTwist': 'thigh', 'hipH': 'thigh', 'calf': 'calf', 'kneeH': 'calf'}
kinds = [CLASS.get(n.rstrip('LR') if n[-1] in 'LR' else n, 'mid' if n == 'spine2' else '') for n in top['bones']]
beyond = [n.startswith(('upperArm', 'upperTwist', 'elbowH', 'fore', 'hand', 'thumb', 'index', 'fingers')) for n in top['bones']]


def ease(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def view(offset, kind, count, width):
    return np.frombuffer(blob, kind, count * width, offset).reshape(count, width)


class Level:
    def __init__(s, k):
        l = s.l = top['lods'][k]
        faces = view(l['index'], '<u2', l['triangles'], 3).astype(int)
        s.part = {q['name']: faces[q['first']:q['first'] + q['count']] for q in l['parts']}
        s.joint, s.weight = view(l['joint'], 'u1', l['vertices'], 4).astype(int), view(l['weight'], 'u1', l['vertices'], 4) / 255.


def shaped(level, p, rest, by):
    """vertices drawn to or from the bones that carry them, and the shoulders carried out with the chest"""
    by = {**by, '': 1., 'mid': (by['chest'] + by['waist']) / 2}
    r, out = np.array(rest).reshape(-1, 3), p.copy()
    r = np.concatenate([r, r[[BONE[b + s] for s in 'LR' for b in ('upperArm', 'foreArm', 'thigh', 'calf')]]])
    wide = 1 + .25 * (by['chest'] - 1)
    for k in range(4):
        j, w = level.joint[:, k], level.weight[:, k]
        gain = np.array([by[q] for q in kinds])[j] - 1
        at = r[j]
        low = np.isin(j, [i for i, q in enumerate(kinds) if q in ('fore', 'calf')])
        for side in 'LR':
            m = side == 'L'
            hers = low & ((p[:, 0] > 0) == m)
            e, h, c, f = (r[BONE[n + side]] for n in ('foreArm', 'hand', 'calf', 'foot'))
            arm = abs(p[:, 0]) > abs(r[BONE['upperArmL']][0])
            t = np.where(arm, (p[:, 0] - e[0]) / (h[0] - e[0]), (c[1] - p[:, 1]) / (c[1] - f[1]))
            gain = np.where(hers, gain * (1 - .8 * ease((t - .35) / .5)), gain)
        arm = np.array(beyond)[j]
        axis = np.where(arm, 1, 0)
        n = np.arange(len(p))
        out[n, axis] += w * gain * (p[n, axis] - at[n, axis])
        out[:, 2] += w * gain * (p[:, 2] - at[:, 2])
        out[:, 0] += w * arm * (wide - 1) * np.sign(p[:, 0]) * abs(r[BONE['upperArmL']][0])
    sx, sy = r[BONE['upperArmL']][:2]
    size, u, down = sy / 1.474, abs(p[:, 0]) / sx, (sy - p[:, 1]) / sy * 147.4
    trunk = (level.weight * np.isin(level.joint, [BONE[n] for n in ('spine1', 'spine2', 'chest')])).sum(1) * ease(p[:, 2] / (.06 * size))
    for cm, at, tall, inner, outer in PECS:
        out[:, 2] += size * cm / 100 * trunk * np.exp(-((down - at) / tall) ** 2) * ease((u - inner) / .2 + .5) * ease((outer - u) / .2 + .5)
    moved = np.array(rest).reshape(-1, 3)
    for i in range(len(moved)):
        if beyond[i]:
            moved[i, 0] += np.sign(moved[i, 0]) * (wide - 1) * abs(np.array(rest)[BONE['upperArmL'] * 3])
    return out, moved


def hung(level, p, rest):
    """the shirt let out below the ribs, to hang over the waistband"""
    size, out, v = rest[BONE['upperArmL'] * 3 + 1] / 1.474, p.copy(), np.unique(level.part['jersey'])
    q, way = p[v], p[v][:, [0, 2]] - [0, .02 * size]
    out[v[:, None], [0, 2]] += .019 * size * (ease((1.29 * size - q[:, 1]) / (.17 * size)) / np.linalg.norm(way, axis=1))[:, None] * way
    return out


def loop(p, faces, axis, at, keep=lambda q: q[:, 0] < 9):
    t = p[faces]
    d, cut = t[..., axis] - at, []
    for a, b in ((0, 1), (1, 2), (2, 0)):
        m = d[:, a] * d[:, b] < 0
        cut.append(t[m, a] + (t[m, b] - t[m, a]) * (d[m, a] / (d[m, a] - d[m, b]))[:, None])
    q = np.concatenate(cut)
    return ConvexHull(q[keep(q)][:, [k for k in range(3) if k != axis]]).area * 100


def girths(level, p, rest):
    r = np.array(rest).reshape(-1, 3)
    at, part, left = lambda n: r[BONE[n]], level.part, lambda q: q[:, 0] > .01
    u, e, h, t, c, f = (at(n + 'L') for n in ('upperArm', 'foreArm', 'hand', 'thigh', 'calf', 'foot'))
    return dict(
        arm=loop(p, part['skin'], 0, u[0] + .62 * (e[0] - u[0])), fore=loop(p, part['skin'], 0, e[0] + .22 * (h[0] - e[0])),
        chest=loop(p, part['jersey'], 1, u[1] - .115, lambda q: abs(q[:, 0]) < u[0] + .02), waist=min(loop(p, part['jersey'], 1, y) for y in np.linspace(at('spine1')[1], at('spine2')[1] + .05, 8)),
        seat=loop(p, part['shorts'], 1, t[1] - .02), thigh=loop(p, part['tightsL'], 1, t[1] - .42 * (t[1] - c[1]), left), calf=loop(p, part['skin'], 1, c[1] + .3 * (f[1] - c[1]), left),
        neck=loop(p, part['skin'], 1, at('neck')[1] + .45 * (at('head')[1] - at('neck')[1])))


levels, old = [Level(0), Level(1)], [b['name'] for b in top['builds']]
for name, (height, *want) in MEN.items():
    man = top['builds'][old.index(name)]
    k, by = height / 100 / man['height'], dict.fromkeys(PARTS, 1.)
    rest = np.array(man['rest']) * k
    spots = [view(o['position'], '<i2', v.l['vertices'], 3) / 32767 * SPAN * k for v, o in zip(levels, man['lods'])]
    for _ in range(12):
        body, bones = shaped(levels[0], spots[0], rest, by)
        now = girths(levels[0], body, bones.ravel())
        by = {q: by[q] * (1 + .9 * (w / now[q] - 1)) for q, w in zip(PARTS, want)}
        by['neck'] = np.clip(by['neck'], .88, 1.15)
    print(name.ljust(8), ' '.join(f'{q} {now[q]:.1f} x{by[q]:.2f}' for q in PARTS))
    man.update(height=height / 100, scale=round(man['scale'] * k, 5), rest=[round(v, 5) + 0. for v in bones.ravel()], label=[round(v * k, 4) for v in man['label']], shorts=[round(v * k, 4) for v in man['shorts']], eyes=[[round(v * k, 5) for v in e] for e in man['eyes']])
    for level, own, p in zip(levels, man['lods'], spots):
        body, _ = shaped(level, p, rest, by)
        body = hung(level, body, rest)
        hair = own['hair']
        root, locks = view(hair['source'], '<u2', hair['vertices'], 1)[:, 0], view(hair['position'], '<i2', hair['vertices'], 3) / 32767 * SPAN * k
        if level is levels[0]:
            behind = body[root][(body[root][:, 2] < bones[BONE['head']][2] - .06 * k) & (abs(body[root][:, 0]) < .05)]
            man['nape'] = round(float(behind[:, 1].min()), 4) if len(behind) else 0
        for offset, q in ((hair['position'], locks + (body - p)[root]), (own['position'], body)):
            raw = np.round(np.clip(q / SPAN, -1, 1) * 32767).astype('<i2').tobytes()
            blob[offset:offset + len(raw)] = raw
order = list(MEN)
top['builds'] = [top['builds'][old.index(n)] for n in order]
for l in top['lods']:
    for q in l['parts']:
        if 'wear' in q:
            q['wear'] = sorted(order.index(old[i]) for i in q['wear'])
for f in os.listdir(SRC):
    shutil.copy(SRC + f, OUT + f)
json.dump(top, open(OUT + 'athletes.json', 'w'), separators=(',', ':'))
open(OUT + 'athletes.bin', 'wb').write(blob)
