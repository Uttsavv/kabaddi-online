import json
import os
import numpy as np
from scipy.ndimage import gaussian_filter1d, binary_closing, binary_opening
import bvh
import quat

HERE = os.path.dirname(os.path.abspath(__file__))
LAB = os.environ.get('MOTION_LAB', '/home/user/lab')
FPS = 30
_s = json.load(open(os.path.join(HERE, 'skeleton.json')))
NAMES = [j[0] for j in _s['joints']]
IDX = {n: i for i, n in enumerate(NAMES)}
PARENT = [-1 if j[1] is None else IDX[j[1]] for j in _s['joints']]
REST = np.array([j[2] for j in _s['joints']])
OFFSET = np.array([REST[i] - (REST[p] if p >= 0 else 0) for i, p in enumerate(PARENT)])
LEG = np.linalg.norm(OFFSET[IDX['calfL']]) + np.linalg.norm(OFFSET[IDX['footL']])

_SIDE = {'L': 'Left', 'R': 'Right'}
CMU = {'hips': 'Hips', 'spine1': 'LowerBack', 'spine2': 'Spine', 'chest': 'Spine1', 'neck': 'Neck1', 'head': 'Head'}
STYLE = {'hips': 'Hips', 'spine1': 'Chest', 'spine2': 'Chest2', 'chest': 'Chest4', 'neck': 'Neck', 'head': 'Head'}
ACCAD = {'hips': 'Hips', 'spine1': 'ToSpine', 'spine2': 'Spine', 'chest': 'Spine1', 'neck': 'Neck', 'head': 'Head'}
for s, w in _SIDE.items():
    ACCAD |= {f'clav{s}': f'{w}Shoulder', f'upperArm{s}': f'{w}Arm', f'foreArm{s}': f'{w}ForeArm', f'hand{s}': f'{w}Hand',
              f'thigh{s}': f'{w}UpLeg', f'calf{s}': f'{w}Leg', f'foot{s}': f'{w}Foot', f'toe{s}': f'{w}ToeBase'}
    CMU |= {f'clav{s}': f'{w}Shoulder', f'upperArm{s}': f'{w}Arm', f'foreArm{s}': f'{w}ForeArm', f'hand{s}': f'{w}Hand',
            f'thigh{s}': f'{w}UpLeg', f'calf{s}': f'{w}Leg', f'foot{s}': f'{w}Foot', f'toe{s}': f'{w}ToeBase'}
    STYLE |= {f'clav{s}': f'{w}Collar', f'upperArm{s}': f'{w}Shoulder', f'foreArm{s}': f'{w}Elbow', f'hand{s}': f'{w}Wrist',
              f'thigh{s}': f'{w}Hip', f'calf{s}': f'{w}Knee', f'foot{s}': f'{w}Ankle', f'toe{s}': f'{w}Toe'}


def fk(rot, root):
    return bvh.fk(PARENT, OFFSET, rot, root)


def to_local(g):
    out = g.copy()
    for j, p in enumerate(PARENT):
        if p >= 0:
            out[:, j] = quat.mul(quat.inv(g[:, p]), g[:, j])
    return out


def smooth01(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def hinges(rot):
    """Knees and elbows become pure hinges, with the leftover twist moved to the bones that own it anatomically."""
    X, Y = np.array([1.0, 0, 0]), np.array([0, 1.0, 0])
    for s, m in (('L', 1), ('R', -1)):
        u, f, h = IDX[f'upperArm{s}'], IDX[f'foreArm{s}'], IDX[f'hand{s}']
        v = quat.rot(rot[:, f], X * m)
        flex = np.arctan2(np.hypot(v[:, 1], v[:, 2]), v[:, 0] * m)
        phi = np.unwrap(np.arctan2(-v[:, 1], v[:, 2]))
        phi -= np.round(np.median(phi) / (2 * np.pi)) * 2 * np.pi
        w = smooth01(flex, np.radians(12), np.radians(40))
        q = quat.axis(X, np.clip(phi, -2.6, 2.6) * w)
        rot[:, u] = quat.mul(rot[:, u], q)
        fore = quat.mul(quat.inv(q), rot[:, f])
        hinge = quat.axis(Y, -m * np.clip(flex, 0.03, 2.6))
        rest = quat.twist(quat.mul(quat.inv(hinge), fore), X)
        rot[:, f] = hinge
        hand = quat.mul(rest, rot[:, h])
        tw = quat.twist(hand, X)
        swing = quat.mul(hand, quat.inv(tw))
        a = quat.log(tw)[:, 0]
        sv = quat.log(swing)
        a = np.clip(a, -1.45, 1.45)
        n = np.linalg.norm(sv, axis=-1, keepdims=True)
        sv = sv * np.minimum(1, 1.1 / np.maximum(n, 1e-6))
        rot[:, h] = quat.mul(quat.exp(sv), quat.axis(X, a))

        t, c, a_ = IDX[f'thigh{s}'], IDX[f'calf{s}'], IDX[f'foot{s}']
        v = quat.rot(rot[:, c], -Y)
        flex = np.arctan2(np.hypot(v[:, 0], v[:, 2]), -v[:, 1])
        phi = np.arctan2(v[:, 0], -v[:, 2])
        w = smooth01(flex, np.radians(12), np.radians(35))
        q = quat.axis(Y, np.clip(-phi, -1.2, 1.2) * w)
        rot[:, t] = quat.mul(rot[:, t], q)
        calf = quat.mul(quat.inv(q), rot[:, c])
        hinge = quat.axis(X, np.clip(flex, 0.03, 2.6))
        rest = quat.twist(quat.mul(quat.inv(hinge), calf), Y)
        rot[:, c] = hinge
        rot[:, a_] = quat.mul(rest, rot[:, a_])
    return rot


def leg_ik(g, p, side, ankle, foot_g):
    """Two-bone solve on globals, keeping the captured knee plane."""
    t, c, f = IDX[f'thigh{side}'], IDX[f'calf{side}'], IDX[f'foot{side}']
    l1, l2 = np.linalg.norm(OFFSET[c]), np.linalg.norm(OFFSET[f])
    hip = p[:, t]
    d = ankle - hip
    dist = np.linalg.norm(d, axis=-1, keepdims=True)
    reach = np.clip(dist, 0.3, (l1 + l2) * 0.9985)
    dirn = d / np.maximum(dist, 1e-6)
    pole = quat.rot(g[:, t], np.array([0, 0, 1.0]))
    pole = pole - dirn * np.sum(pole * dirn, -1, keepdims=True)
    pole /= np.maximum(np.linalg.norm(pole, axis=-1, keepdims=True), 1e-6)
    ca = np.clip((l1 * l1 + reach ** 2 - l2 * l2) / (2 * l1 * reach), -1, 1)
    knee = hip + dirn * l1 * ca + pole * l1 * np.sqrt(1 - ca ** 2)
    end = hip + dirn * reach
    for j, a, b, k in ((t, hip, knee, c), (c, knee, end, f)):
        cur = quat.rot(g[:, j], OFFSET[k])
        g[:, j] = quat.mul(quat.between(cur, b - a), g[:, j])
    g[:, f] = foot_g
    return g


def contacts(p, floor=0.0):
    out = np.zeros((len(p), 2), bool)
    pace = np.linalg.norm(gaussian_filter1d(np.gradient(p[:, 0], axis=0), 2, axis=0)[:, [0, 2]], axis=-1) * FPS
    for k, s in enumerate('LR'):
        near = np.zeros(len(p), bool)
        for n in ('toe', 'foot'):
            j = IDX[n + s]
            v = np.linalg.norm(np.gradient(p[:, j], axis=0) * FPS, axis=-1)
            near |= (p[:, j, 1] - floor < REST[j, 1] + 0.055) & (v < np.maximum(0.55, 0.3 * pace))
        near = binary_closing(near, np.ones(3))
        out[:, k] = binary_opening(near, np.ones(2))
    return out


def clean_feet(rot, root, con):
    g, p = fk(rot, root)
    for k, s in enumerate('LR'):
        toe, foot = IDX['toe' + s], IDX['foot' + s]
        tgt = p[:, toe].copy()
        corr = np.zeros_like(tgt)
        known = np.zeros(len(tgt))
        edges = np.flatnonzero(np.diff(np.r_[0, con[:, k].astype(int), 0]))
        for a, b in edges.reshape(-1, 2):
            mid = tgt[a:b].copy()
            w = np.exp(-((np.arange(b - a) - (b - a) / 2) / max(2, (b - a) / 4)) ** 2)[:, None]
            lock = (mid * w).sum(0) / w.sum()
            lock[1] = max(REST[toe, 1], min(lock[1], REST[toe, 1] + 0.01))
            corr[a:b] = lock - mid
            known[a:b] = 1
        ks = np.flatnonzero(known)
        if len(ks):
            t = np.arange(len(tgt))
            left = np.maximum.accumulate(np.where(known > 0, t, -10**6))
            right = np.minimum.accumulate(np.where(known > 0, t, 10**6)[::-1])[::-1]
            for i in np.flatnonzero(known == 0):
                wl, wr = np.clip(1 - (i - left[i]) / 6, 0, 1), np.clip(1 - (right[i] - i) / 6, 0, 1)
                wl, wr = wl * wl * (3 - 2 * wl), wr * wr * (3 - 2 * wr)
                c = np.zeros(3)
                if wl > 0:
                    c += corr[left[i]] * wl
                if wr > 0:
                    c += corr[right[i]] * wr
                corr[i] = c / max(1, wl + wr)
        tgt = tgt + corr
        tgt[:, 1] = np.maximum(tgt[:, 1], REST[toe, 1])
        fg = g[:, foot]
        ankle = tgt - quat.rot(fg, OFFSET[toe])
        low = np.maximum(0, REST[foot, 1] - 0.012 - ankle[:, 1])
        if low.max() > 0:
            v = quat.rot(fg, OFFSET[toe])
            v2 = v.copy()
            v2[:, 1] -= low
            fg = quat.mul(quat.between(v, v2), fg)
            ankle = tgt - quat.rot(fg, OFFSET[toe])
        g = leg_ik(g, p, s, ankle, fg)
        toe_local = quat.log(rot[:, toe])
        toe_local[:, 1:] *= 0.2
        toe_local[:, 0] = np.clip(toe_local[:, 0], -0.9, 0.5)
        g[:, toe] = quat.mul(g[:, foot], quat.exp(toe_local))
    return to_local(g)


def standing(path, parents, off, names):
    """The same man standing still, turned to face +Z: the pose his joints are measured from."""
    folder, take = os.path.split(path)
    _, _, _, rot, _, _ = bvh.load(f'{folder}/{take.split("_")[0]}_A1_Stand.bvh')
    rot = rot[len(rot) // 2:][:1]
    _, p = bvh.fk(parents, off, rot, np.zeros((1, 3)))
    across = p[0, names.index('LeftUpLeg')] - p[0, names.index('RightUpLeg')]
    rot[:, 0] = quat.mul(quat.axis([0, 1.0, 0], np.arctan2(across[2], across[0])), rot[:, 0])
    return rot


def load(path):
    names, parents, off, rot, root, fps = bvh.load(path)
    cmu, accad = 'LHipJoint' in names, 'ToSpine' in names
    table = CMU if cmu else ACCAD if accad else STYLE
    src = [names.index(table[n]) for n in NAMES]
    if cmu:
        t_rot, rot, root = rot[:1], rot[1:], root[1:]
    elif accad:
        t_rot = standing(path, parents, off, names)
    else:
        t_rot = np.zeros((1, len(names), 4))
        t_rot[..., 3] = 1
    g0, p0 = bvh.fk(parents, off, t_rot, np.zeros((1, 3)))
    step = max(1, round(fps / FPS))
    if fps > 40:
        rot = np.stack([quat.unroll(rot[:, j]) for j in range(rot.shape[1])], 1)
        rot = quat.norm(gaussian_filter1d(rot, fps / 60 * 0.6, axis=0))
        root = gaussian_filter1d(root, fps / 60 * 0.6, axis=0)
    rot, root = rot[::step], root[::step]
    g, _ = bvh.fk(parents, off, rot, root)
    out = np.zeros((len(g), len(NAMES), 4))
    chain = {'thigh': 'calf', 'calf': 'foot', 'upperArm': 'foreArm', 'foreArm': 'hand'}
    for i, n in enumerate(NAMES):
        d = quat.mul(g[:, src[i]], quat.inv(g0[:, src[i]]))
        if n[:-1] in chain:
            k = IDX[chain[n[:-1]] + n[-1]]
            d = quat.mul(d, quat.between(OFFSET[k], p0[0, src[k]] - p0[0, src[i]]))
        elif accad and n[:-1] == 'hand':
            d = quat.mul(d, quat.between(OFFSET[i], p0[0, src[i]] - p0[0, src[PARENT[i]]]))
        out[:, i] = d
    def seg(a, b):
        return np.linalg.norm(p0[0, src[IDX[a]]] - p0[0, src[IDX[b]]])
    leg = np.mean([seg('thigh' + s, 'calf' + s) + seg('calf' + s, 'foot' + s) for s in 'LR'])
    root = root * LEG / leg
    hip_src = (p0[0, src[IDX['thighL']]] + p0[0, src[IDX['thighR']]])[1] / 2 * LEG / leg
    root = root + quat.rot(g[:, src[0]], np.array([0, hip_src - OFFSET[IDX['thighL']][1], 0]))
    rot = hinges(to_local(out))
    _, p = fk(rot, root)
    lows = np.concatenate([np.minimum(p[:, IDX['toe' + s], 1] - REST[IDX['toe' + s], 1], p[:, IDX['foot' + s], 1] - REST[IDX['foot' + s], 1]) for s in 'LR'])
    v = np.concatenate([np.linalg.norm(np.gradient(p[:, IDX['toe' + s]], axis=0), axis=-1) * FPS for s in 'LR'])
    still = lows[v < 0.5]
    floor = np.percentile(still if len(still) > 10 else lows, 15)
    root[:, 1] -= floor
    _, p = fk(rot, root)
    con = contacts(p)
    rot = clean_feet(rot, root, con)
    rot = np.stack([quat.unroll(rot[:, j]) for j in range(rot.shape[1])], 1)
    return rot, root, con


def path_of(take):
    if take[0].isdigit():
        return f'{LAB}/cmu/bvh/{take}.bvh'
    if take.startswith(('Male', 'Female')):
        return f'{LAB}/accad/{take}.bvh'
    return f'{LAB}/style/x/100STYLE/{take.rsplit("_", 1)[0]}/{take}.bvh'


def cached(take):
    os.makedirs(f'{LAB}/motion/cache', exist_ok=True)
    f = f'{LAB}/motion/cache/{take}.npz'
    if os.path.exists(f) and os.path.getmtime(f) > os.path.getmtime(os.path.abspath(__file__)):
        d = np.load(f)
        return d['rot'].astype(float), d['root'].astype(float), d['con']
    rot, root, con = load(path_of(take))
    np.savez(f, rot=rot.astype(np.float32), root=root.astype(np.float32), con=con)
    return rot, root, con
