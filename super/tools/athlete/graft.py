"""Puts the fourteen portrait heads of cc10f4e on the five sculpted bodies of 066627b. Both share one head layout, so faces move across by texture coordinate.

for r in cc10f4e 066627b; do mkdir -p "$LAB/$r" && git archive $r super/assets/athletes | tar x -C "$LAB/$r"; done
python super/tools/athlete/graft.py "$LAB"
"""
import json, os, shutil, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree

LAB = sys.argv[1]
REPO = os.path.abspath(__file__).split('/super/')[0]
OUT = REPO + '/super/assets/athletes/'
FACES, BODIES = (f'{LAB}/{r}/super/assets/athletes/' for r in ('cc10f4e', '066627b'))
SPAN, MORPH = 2.2, 0.12
# in the order of the roster, with the body each man has there
MEN = dict(arjun=0, kiran=1, dev=2, manoj=3, rohit=4, vivek=1, sanjay=3, imran=2, yash=1, omkar=3, lakshay=4, tej=3, harsh=1, aman=2)
GROW = .93  # a head is a little over a seventh of a man
ARMS = (.84, .84, .82, .77, .86)  # girth of each body's arms against the sculpt
THIN = .005
LOCKS = dict(rohit=1.2, omkar=1.25, kiran=1.2, tej=1.3, aman=1.15, manoj=1.15, yash=.7, harsh=.75, vivek=.7)  # length of the hair against the portrait's
IRIS = dict(arjun=(.17, .075, .026), kiran=(.15, .066, .026), rohit=(.13, .06, .026), imran=(.19, .095, .034), tej=(.16, .085, .036), omkar=(.12, .054, .024))
LIT = 1.25  # the portraits were painted darker than the arms
FACE_PARTS = ('lidL', 'lashL', 'lidR', 'lashR', 'mouth', 'teeth')
EYE_PARTS = ('eyeL', 'eyeR')

ease = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
unit = lambda v: v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)
man, bod = (json.load(open(d + 'athletes.json')) for d in (FACES, BODIES))
mb, bb = (open(d + 'athletes.bin', 'rb').read() for d in (FACES, BODIES))
BONE = {n: i for i, n in enumerate(bod['bones'])}
take = lambda raw, kind, count, at, width: np.frombuffer(raw, kind, count * width, at).reshape(count, width)


def unfold(f):
    f = f / 127
    x, y = f[:, 0].copy(), f[:, 1].copy()
    z = 1 - abs(x) - abs(y)
    t = np.maximum(-z, 0)
    return unit(np.stack([x + np.where(x >= 0, -t, t), y + np.where(y >= 0, -t, t), z], 1))


def fold(v):
    v = v / (np.abs(v).sum(1, keepdims=True) + 1e-12)
    x, y = v[:, 0], v[:, 1]
    low = v[:, 2] < 0
    a = np.where(low, (1 - abs(y)) * np.where(x >= 0, 1, -1), x)
    b = np.where(low, (1 - abs(x)) * np.where(y >= 0, 1, -1), y)
    return np.round(np.stack([a, b], 1) * 127).astype('i1')


class Portrait:
    def __init__(s, level):
        L = s.lod = man['lods'][level]
        n = L['vertices']
        s.uv, s.joint, s.weight, s.kind = take(mb, '<u2', n, L['uv'], 2), take(mb, 'u1', n, L['joint'], 4), take(mb, 'u1', n, L['weight'], 4), take(mb, 'u1', n, L['kind'], 4)
        s.sign, s.faces = take(mb, 'i1', n, L['sign'], 1)[:, 0], take(mb, '<u2', L['triangles'], L['index'], 3).astype(int)
        s.morph = take(mb, '<i2', L['morphVertices'] * 5, L['morph'], 3).reshape(5, -1, 3) / 32767 * MORPH
        s.part = {p['name']: s.faces[p['first']:p['first'] + p['count']] for p in L['parts']}
        s.skin = s.part['skin'][(s.kind[s.part['skin'], 1] == 0).all(1)]

    def man(s, i, level):
        o, n = man['builds'][i]['lods'][level], s.lod['vertices']
        h = o['hair']
        k = h['vertices']
        f, g = take(mb, 'i1', n, o['frame'], 4), take(mb, 'i1', k, h['frame'], 4)
        at = lambda c, p: take(mb, '<i2', c, p, 3) / 32767 * SPAN
        return dict(p=at(n, o['position']), n=unfold(f[:, :2]), t=unfold(f[:, 2:])), dict(
            p=at(k, h['position']), n=unfold(g[:, :2]), t=unfold(g[:, 2:]), uv=take(mb, '<u2', k, h['uv'], 2), source=take(mb, '<u2', k, h['source'], 1)[:, 0],
            flex=take(mb, 'u1', k, h['flex'], 1)[:, 0], faces=take(mb, '<u2', h['triangles'], h['index'], 3).astype(int))


class Body:
    def __init__(s, i, level):
        L = bod['builds'][i]['lods'][level]
        n, at = L['vertices'], L['vertexOffset']
        for name, kind, width in (('p', '<i2', 4), ('n', 'i1', 4), ('t', 'i1', 4), ('uv', '<u2', 2), ('joint', 'u1', 4), ('weight', 'u1', 4), ('kind', 'u1', 4)):
            a = take(bb, kind, n, at, width)
            setattr(s, name, a)
            at += a.nbytes
        s.sign = np.sign(s.t[:, 3]).astype('i1')
        s.p, s.n, s.t = s.p[:, :3] / 32767 * SPAN, unit(s.n[:, :3] / 127.), unit(s.t[:, :3] / 127.)
        s.faces = take(bb, '<u2', L['triangles'], L['indexOffset'], 3).astype(int)
        s.morph = take(bb, '<i2', L['morphVertices'] * 5, L['morphOffset'], 3).reshape(5, -1, 3) / 32767 * MORPH
        k, page = s.kind[:, 0], s.kind[:, 1]
        # lids are skin on the head page too, but they are not joined to the face or the shoulders
        nose = np.argmax(np.where((k == 0) & (page == 0), s.p[:, 2], -9))
        s.head = (k == 0) & (page == 0) & (s.p[:, 1] < bod['builds'][i]['rest'][BONE['head'] * 3 + 1])
        s.head[nose] = True
        whole = s.faces[(page[s.faces] == 0).all(1) & (k[s.faces] == 0).all(1)]
        key = np.unique(np.round(s.p * 2e4).astype(int), axis=0, return_inverse=True)[1].ravel()
        while True:
            hit = s.head[whole].any(1)
            grown = s.head.copy()
            grown[whole[hit]] = True
            if (grown == s.head).all():
                break
            s.head = grown
        gear, top = s.faces[(k[s.faces] == 2).all(1)], s.p[:, 1].copy()
        while True:
            high = top.copy()
            np.maximum.at(high, gear.ravel(), np.repeat(top[gear].max(1), 3))
            if (high == top).all():
                break
            top = high
        # only the first body wears a headband, and only the first man of the roster has that body
        s.band = (k == 2) & (top > bod['builds'][i]['rest'][BONE['head'] * 3 + 1])
        s.rest = ~s.head & (((k == 0) & (page == 1)) | (k == 1) | (k == 2))
        s.key = key
        s.slim(np.array(bod['builds'][i]['rest']).reshape(-1, 3), ARMS[i])
        s.tuck()

    def slim(s, rest, arms):
        """brings the sculpt to the build of a kabaddi player: leaner arms and waist, a shirt that ends at the hip and shorts that reach mid-thigh"""
        p, hip = s.p, rest[BONE['thighL']][1]
        far = abs(p[:, 0])
        up, low, hand = (rest[BONE[b]] for b in ('upperArmL', 'foreArmL', 'handL'))
        arm = (far > up[0]) & (p[:, 1] > up[1] - .2)
        axis = np.stack([np.interp(far, [up[0], low[0], hand[0]], [q[k] for q in (up, low, hand)]) for k in (1, 2)], 1)
        girth = 1 - (1 - arms) * ease(up[0] + .02, up[0] + .1, far) * ease(hand[0] + .01, hand[0] - .09, far)
        p[arm, 1:] = (axis + (p[:, 1:] - axis) * girth[:, None])[arm]
        trunk = ~arm & ~s.head
        waist = .06 * ease(.02, .14, p[:, 1] - hip) * ease(.36, .2, p[:, 1] - hip)
        p[trunk, 0] *= (1 - waist)[trunk]
        seat = .16 * ease(.2, .06, p[:, 1] - hip) * ease(-.3, -.1, p[:, 1] - hip) * (p[:, 2] < 0)
        p[trunk, 2] *= (1 - seat)[trunk]
        calf, foot = rest[BONE['calfL']], rest[BONE['footL']]
        down = (calf[1] - p[:, 1]) / (calf[1] - foot[1])
        shin = trunk & (down > 0) & (down < 1)
        bone = calf + (foot - calf) * np.clip(down, 0, 1)[:, None]
        thin = .1 * ease(.35, .75, down) * ease(1., .92, down)
        for k in (0, 2):
            axis = bone[:, k] * (np.sign(p[:, 0]) if k == 0 else 1)
            p[shin, k] = (axis + (p[:, k] - axis) * (1 - thin))[shin]
        cloth = s.kind[:, 0] == 1
        weave, foot = s.faces[cloth[s.faces].all(1)], np.full(s.key.max() + 1, 9.)
        np.minimum.at(foot, s.key, p[:, 1])
        while True:
            low = foot.copy()
            np.minimum.at(low, s.key[weave].ravel(), np.repeat(foot[s.key[weave]].min(1), 3))
            if (low == foot).all():
                break
            foot = low
        shorts = cloth & (foot[s.key] < hip - .12)
        shirt = cloth & ~shorts
        flare = .1 * ease(hip + .16, hip - .02, p[:, 1])
        p[shirt, 0] *= (1 - flare)[shirt]
        p[shirt, 2] = (p[:, 2] * (1 - flare))[shirt]
        p[shirt, 1] += (.04 * ease(hip + .14, hip - .06, p[:, 1]))[shirt]
        drop = np.maximum(hip - .13 - p[:, 1], 0)
        p[shorts, 1] += (.05 * ease(hip - .07, hip - .02, p[:, 1]) - drop * .28)[shorts]
        # bent legs bulge more than cloth does, so the thigh is thinner where no one sees it
        hem = p[shorts, 1].min()
        thigh = rest[BONE['thighL']]
        t = np.clip((thigh[1] - p[:, 1]) / (thigh[1] - calf[1]), 0, 1)[:, None]
        bone = (thigh + (calf - thigh) * t) * np.stack([np.sign(p[:, 0]), np.ones(len(p)), np.ones(len(p))], 1)
        hidden = trunk & (s.kind[:, 0] == 0) & (p[:, 1] < hip)
        slack = .22 * ease(hem + .015, hem + .06, p[:, 1]) * ease(hip, hip - .06, p[:, 1])
        for k in (0, 2):
            p[hidden, k] = (bone[:, k] + (p[:, k] - bone[:, k]) * (1 - slack))[hidden]

    def tuck(s, gap=.009):
        """keeps skin a little way under the cloth that covers it"""
        cloth = s.faces[(s.kind[s.faces, 0] == 1).all(1)]
        tri = s.p[cloth]
        share = np.array([[a, b, 6 - a - b] for a in range(7) for b in range(7 - a)]) / 6
        at = np.einsum('kj,fjd->fkd', share, tri).reshape(-1, 3)
        out = np.repeat(unit(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])), len(share), 0)
        skin = np.nonzero(s.kind[:, 0] == 0)[0]
        near = cKDTree(at).query(s.p[skin])[1]
        d = s.p[skin] - at[near]
        out = out[near] * np.sign((out[near] * s.n[skin]).sum(1, keepdims=True))
        high = (d * out).sum(1)
        beside = np.linalg.norm(d - out * high[:, None], axis=1)
        s.p[skin] -= out * (np.clip(high + gap, 0, .02) * (beside < .006) * (high < .015))[:, None]


def locate(uv, faces, at):
    """triangle and weights of each point in a layout, or of the nearest edge just outside it"""
    tri = uv[faces]
    a, e, f = tri[:, 0], tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]
    det = e[:, 0] * f[:, 1] - e[:, 1] * f[:, 0]
    ok = abs(det) > 1e-12
    det = np.where(ok, det, 1)
    where, share = np.zeros(len(at), int), np.zeros((len(at), 3))
    for i, q in enumerate(at):
        d = q - a
        v = (d[:, 0] * f[:, 1] - d[:, 1] * f[:, 0]) / det
        w = (e[:, 0] * d[:, 1] - e[:, 1] * d[:, 0]) / det
        low = np.where(ok, np.minimum(np.minimum(v, w), 1 - v - w), -9e9)
        near = low * np.sqrt(abs(det))
        k = where[i] = np.argmax(np.where(low >= -1e-6, 1, near))
        b = np.clip([1 - v[k] - w[k], v[k], w[k]], 0, 1)
        share[i] = b / b.sum()
    return where, share


def fit(a, b, w):
    """similarity taking a to b"""
    w = w / w.sum()
    ca, cb = w @ a, w @ b
    u, d, vt = np.linalg.svd(((b - cb) * w[:, None]).T @ (a - ca))
    r = u @ np.diag([1, 1, np.linalg.det(u @ vt)]) @ vt
    k = (d * [1, 1, np.linalg.det(u @ vt)]).sum() / (w @ ((a - ca) ** 2).sum(1))
    return k, r, cb - k * r @ ca


def cast(p, faces, origin, way):
    """how far each ray from one point travels to the outermost surface"""
    a = p[faces[:, 0]] - origin
    e, f = p[faces[:, 1]] - origin - a, p[faces[:, 2]] - origin - a
    n = np.cross(e, f)
    far = np.zeros(len(way))
    for i, d in enumerate(way):
        det = n @ d
        det = np.where(abs(det) < 1e-12, 1e-12, det)
        t = (a * n).sum(1) / det
        q = d * t[:, None] - a
        g = (n * n).sum(1) + 1e-20
        v, w = (np.cross(q, f) * n).sum(1) / g, (np.cross(e, q) * n).sum(1) / g
        hit = (v > -.01) & (w > -.01) & (v + w < 1.01) & (t > 0)
        far[i] = t[hit].max(initial=0)
    return far


def frames(p, uv, faces, key):
    """normals welded across seams, tangents along the layout"""
    a, b, c = p[faces[:, 0]], p[faces[:, 1]], p[faces[:, 2]]
    area = np.cross(b - a, c - a)
    n = np.zeros((key.max() + 1, 3))
    t = np.zeros_like(p)
    d, e = uv[faces[:, 1]] - uv[faces[:, 0]], uv[faces[:, 2]] - uv[faces[:, 0]]
    det = d[:, 0] * e[:, 1] - d[:, 1] * e[:, 0]
    along = ((b - a) * e[:, 1:] - (c - a) * d[:, 1:]) * np.sign(det)[:, None]
    for k in range(3):
        np.add.at(n, key[faces[:, k]], area)
        np.add.at(t, faces[:, k], along)
    n = unit(n[key])
    return n, unit(t - n * (t * n).sum(1, keepdims=True))


blob = bytearray()


def put(a, kind):
    blob.extend(b'\0' * (-len(blob) % 4))
    at = len(blob)
    blob.extend(np.ascontiguousarray(a).astype(kind).tobytes())
    return at


near = lambda p: np.round(p / SPAN * 32767)
portraits = [Portrait(0), Portrait(1)]
bodies = [[Body(i, l) for l in (0, 1)] for i in range(5)]
layout = [[locate(portraits[0].uv / 65535, portraits[0].skin, b.uv[b.head] / 65535) for b in pair] for pair in bodies]


def face_of(who, body):
    """the portrait's head in the space of the body: skin as a function of a level, the loose parts and the hair"""
    i = [b['name'] for b in man['builds']].index(who)
    info, base = man['builds'][i], bod['builds'][body]
    rest = np.array(base['rest']).reshape(-1, 3)
    fine, _ = portraits[0].man(i, 0)
    here = bodies[body][0]
    tri, share = layout[body][0]
    old = (fine['p'][portraits[0].skin[tri]] * share[..., None]).sum(1)
    new = here.p[here.head]
    neck, head = rest[BONE['neck']], rest[BONE['head']]
    hold = ease(neck[1], neck[1] + .05, new[:, 1]) * ease(.10, .02, new[:, 2] - head[2])
    k, r, t = fit(old, new, hold)
    grow = lambda p: head + (k * p @ r.T + t - head) * GROW
    return i, info, neck, k * GROW, r, grow


def rewrap(body, level, who, wider=.009):
    """moves the headband from the head it was made for to another"""
    _, _, neck, _, _, grow = face_of(who, body)
    b, P = bodies[body][level], portraits[0]
    fine, _ = P.man([m['name'] for m in man['builds']].index(who), 0)
    centre = np.array(bod['builds'][body]['rest']).reshape(-1, 3)[BONE['head']] + [0, .1, .01]
    band = np.nonzero(b.band)[0]
    way = b.p[band] - centre
    size = np.linalg.norm(way, axis=1)
    loop = (way[:, 1] > .0) & (size < .16)
    far = cast(grow(fine['p']), P.skin, centre, way[loop] / size[loop, None])
    p = b.p.copy()
    p[band[loop]] = centre + way[loop] / size[loop, None] * (far + wider)[:, None]
    knot = cKDTree(b.p[band[loop]]).query(b.p[band[~loop]], k=6)[1]
    p[band[~loop]] += (p[band[loop]] - b.p[band[loop]])[knot].mean(1)
    b.p = p


def blend(p, neck):
    """0 on the body, 1 on the head; raised shoulders reach neck height but stand further out"""
    return ease(neck[1] - .012, neck[1] + .045, p[:, 1]) * ease(0, .02, .085 + .5 * np.maximum(p[:, 1] - neck[1] - .03, 0) - abs(p[:, 0]))


for level in (0, 1):
    rewrap(0, level, 'arjun')


def napeless(uv):
    """1 below the hairline at the back of the head"""
    side = np.minimum(uv[..., 0], 1 - uv[..., 0])
    return ease(.33, .42, uv[..., 1] + .6 * side) * ease(.52, .49, uv[..., 1]) * (side < .13)


def tone(tint):
    """spreads the men a little further apart, from wheat to deep brown"""
    middle = np.mean([b['tint'] for b in man['builds']], 0)
    out = np.maximum(middle * (np.array(tint) / middle) ** 1.3 / 1.1, .84)
    # under the winners' light the fairest men went pale
    return np.round(out * min(1, 1.3 / (out @ (.3, .55, .15))) ** .6, 4).tolist()


bods, men = [], []
for i, pair in enumerate(bodies):
    lods = []
    for l, b in enumerate(pair):
        P = portraits[l]
        skin, cloth = np.nonzero(b.head)[0], np.nonzero(b.rest)[0]
        loose = [np.unique(np.concatenate([P.part[q] for q in names])) for names in (FACE_PARTS, EYE_PARTS)]
        order = np.full(len(b.p), -1)
        order[skin] = np.arange(len(skin))
        off = [len(skin), len(skin) + len(loose[0]), len(skin) + len(loose[0]) + len(loose[1])]
        order[cloth] = off[2] + np.arange(len(cloth))
        there = np.full(len(P.uv), -1)
        there[loose[0]], there[loose[1]] = off[0] + np.arange(len(loose[0])), off[1] + np.arange(len(loose[1]))
        f = order[b.faces]
        faces = np.concatenate([f[(f >= 0).all(1)]] + [there[P.part[q]] for q in FACE_PARTS + EYE_PARTS])
        pick = lambda q: np.concatenate([getattr(b, q)[skin], getattr(P, q)[loose[0]], getattr(P, q)[loose[1]], getattr(b, q)[cloth]])
        tri, share = layout[i][l]
        morph = np.concatenate([(portraits[0].morph[:, portraits[0].skin[tri]] * share[None, ..., None]).sum(2), P.morph[:, loose[0]]], 1)
        b.pieces = dict(skin=skin, cloth=cloth, loose=loose, morph=morph)
        lods.append(dict(vertices=off[2] + len(cloth), own=off[2], moving=off[1], triangles=len(faces), uv=put(pick('uv'), '<u2'), joint=put(pick('joint'), 'u1'), weight=put(pick('weight'), 'u1'), kind=put(pick('kind'), 'u1'),
                         sign=put(pick('sign'), 'i1'), index=put(faces, '<u2'), morph=put(np.round(morph / MORPH * 32767), '<i2'), position=put(near(b.p[cloth]), '<i2'), frame=put(np.concatenate([fold(b.n[cloth]), fold(b.t[cloth])], 1), 'i1')))
    base = bod['builds'][i]
    bods.append(dict(name=base['name'], height=base['height'], rest=base['rest'], label=[*base['label'][:2], round(base['label'][2] + .01, 4), round(base['label'][3] * 1.2, 4)], lods=lods))

for who, body in MEN.items():
    i, info, neck, scale, r, grow = face_of(who, body)
    lods = []
    for l, b in enumerate(bodies[body]):
        P, piece = portraits[l], b.pieces
        own, hair = P.man(i, l)
        fine, _ = portraits[0].man(i, 0)
        tri, share = layout[body][l]
        old, new = grow((fine['p'][portraits[0].skin[tri]] * share[..., None]).sum(1)), b.p[piece['skin']]
        w = blend(new, neck)[:, None]
        # the scalp was sculpted as thick as the hair and hid all but the tips of the locks, so it steps back under them
        locks, eyes = grow(hair['p']), grow(own['p'][piece['loose'][1]])
        close = cKDTree(locks[locks[:, 1] > eyes[:, 1].mean() - .02]).query(old, k=6)[0].mean(1) if (locks[:, 1] > eyes[:, 1].mean() + .03).sum() > 50 else np.full(len(old), 1.)
        old = old - unit(old - (neck * [1, 0, 1] + [0, eyes[:, 1].mean(), 0])) * (THIN * ease(.016, .006, close))[:, None]
        p = b.p.copy()
        p[piece['skin']] = new + (old - new) * w
        skin_faces = b.faces[(b.kind[b.faces, 0] == 0).all(1)]
        n, t = frames(p, b.uv / 65535, skin_faces, b.key)
        w3 = ease(0, .2, w)
        n = unit(b.n[piece['skin']] * (1 - w3) + n[piece['skin']] * w3)
        t = unit(b.t[piece['skin']] * (1 - w3) + t[piece['skin']] * w3)
        q = np.concatenate(piece['loose'])
        turn = lambda v: v @ r.T
        at, nn, tt = np.concatenate([p[piece['skin']], grow(own['p'][q])]), np.concatenate([n, turn(own['n'][q])]), np.concatenate([t, turn(own['t'][q])])
        # locks take most of their light from the shape of the skull, or every tip glints on its own
        out = grow(hair['p']) - (neck * [1, 0, 1] + [0, grow(own['p'][q])[:, 1].mean(), 0])
        # the hair at the back ends in a soft line, not in a point
        low = napeless(P.uv[hair['source']] / 65535)[hair['faces']].max(1) > .5
        hair['faces'] = hair['faces'][~low]
        hair['n'] = unit(turn(hair['n']) * .15 + unit(out))
        moving = len(piece['skin']) + len(piece['loose'][0])
        root = cKDTree(at[:moving]).query(grow(own['p'][hair['source']]))[1]
        crown = ease(0, .03, locks[:, 1] - eyes[:, 1].mean() - .03)[:, None]
        locks = locks + (locks - at[root]) * (LOCKS.get(who, 1) - 1) * crown
        lods.append(dict(position=put(near(at), '<i2'), frame=put(np.concatenate([fold(nn), fold(tt)], 1), 'i1'), hair=dict(
            vertices=len(hair['p']), triangles=len(hair['faces']), position=put(near(locks), '<i2'), frame=put(np.concatenate([fold(hair['n']), fold(turn(hair['t']))], 1), 'i1'),
            uv=put(hair['uv'], '<u2'), source=put(root, '<u2'), flex=put(hair['flex'], 'u1'), index=put(hair['faces'], '<u2'))))
    men.append(dict(name=who, body=body, scale=round(scale, 5), blink=info['blink'], tint=tone(info['tint']), hair=[.0115, .0085, .0070], iris=list(IRIS.get(who, (.10, .046, .022))), lids=info['lids'], lods=lods))
    print(who, bods[body]['name'], 'scale', round(scale, 3))

# ---------------------------------------------------------------- pictures
S = 1024


def raster(uv, faces, value):
    out, hit = np.zeros((S, S)), np.zeros((S, S), bool)
    for f in faces:
        q = uv[f] * S - .5
        lo, hi = np.maximum(np.floor(q.min(0)).astype(int), 0), np.minimum(np.ceil(q.max(0)).astype(int) + 1, S)
        x, y = np.meshgrid(np.arange(lo[0], hi[0]), np.arange(lo[1], hi[1]))
        d, e = q[1] - q[0], q[2] - q[0]
        det = d[0] * e[1] - d[1] * e[0]
        if abs(det) < 1e-9:
            continue
        v = ((x - q[0, 0]) * e[1] - (y - q[0, 1]) * e[0]) / det
        w = (d[0] * (y - q[0, 1]) - d[1] * (x - q[0, 0])) / det
        m = (v > -.02) & (w > -.02) & (v + w < 1.02)
        out[y[m], x[m]] = ((1 - v - w) * value[f[0]] + v * value[f[1]] + w * value[f[2]])[m]
        hit[y[m], x[m]] = True
    return out, hit


def spread(a, m):
    """fills the gaps of a picture from around them"""
    from scipy.ndimage import distance_transform_edt
    i = distance_transform_edt(~m, return_distances=False, return_indices=True)
    return a[tuple(i)]


read = lambda d, name, size=S: np.asarray(Image.open(f'{d}{name}.webp').convert('RGB').resize((size, size), Image.LANCZOS))[::-1] / 255
write = lambda name, a, quality: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype('u1')[::-1]).save(f'{OUT}{name}.webp', quality=quality, method=6)

for f in os.listdir(OUT):
    if f.startswith('head_'):
        os.remove(OUT + f)
masks = []
for i, pair in enumerate(bodies):
    b, neck = pair[0], np.array(bod['builds'][i]['rest']).reshape(-1, 3)[BONE['neck']]
    share, hit = raster(b.uv / 65535, b.faces[b.head[b.faces].all(1)], blend(b.p, neck))
    w = gaussian_filter(spread(share, hit), 6)[..., None]
    masks.append(w)
    name = bod['builds'][i]['name']
    half = lambda a: a.reshape(S // 2, 2, S // 2, 2, -1).mean((1, 3))
    write(f'head_{name}_m', half(read(BODIES, f'head_{name}_m') * (1 - w) + read(FACES, 'head_m') * w), 80)
u, v = np.meshgrid((np.arange(S) + .5) / S, (np.arange(S) + .5) / S)
grain = np.random.default_rng(4).random((S, S))
grain = gaussian_filter(grain, (2.2, .8), mode='wrap')
grain = (grain - grain.mean()) / grain.std()
bare = napeless(np.stack([u, v], -1))
bare = gaussian_filter(ease(.25, .75, bare + .16 * grain * (bare > 0) * (bare < 1)), .6)[..., None]
# the bald man lends the skin under the hair taken off the nape, and the clean-shaven one the skin by the ears
ear = ease(.04, .06, np.minimum(u, 1 - u))[..., None]
nape = {q: read(FACES, f'head_imran_{q}') * (1 - ear) + read(FACES, f'head_kiran_{q}') * ear for q in 'cn'}
# a few centimetres of stubble under the hairline
side = np.minimum(u, 1 - u)
rank = grain.ravel().argsort().argsort().reshape(S, S) / S ** 2
stubble = ease(-.12, .12, ease(.50, .32, v + .25 * side) * ease(.115, .06, side) - .13 - .8 * rank)
stubble = gaussian_filter(stubble, .7)[..., None]
for who, body in MEN.items():
    w, name = masks[body], bod['builds'][body]['name']
    face, slope = (read(FACES, f'head_{who}_{q}') * (1 - bare) + nape[q] * bare for q in 'cn')
    if who != 'imran':
        face = face * (1 - stubble) + np.array([.10, .085, .08]) * stubble
    write(f'head_{who}_c', read(BODIES, f'head_{name}_c') * (1 - w) + face * LIT ** (1 / 2.2) * w, 84)
    write(f'head_{who}_n', half(read(BODIES, f'head_{name}_n') * (1 - w) + slope * w), 80)
shutil.copy(FACES + 'hair.webp', OUT + 'hair.webp')
json.dump(dict(version=2, bones=bod['bones'], expressions=bod['expressions'], glyphs=bod['glyphs'], bodies=bods, men=men), open(OUT + 'athletes.json', 'w'), separators=(',', ':'))
open(OUT + 'athletes.bin', 'wb').write(blob)
print(len(blob), 'bytes')
