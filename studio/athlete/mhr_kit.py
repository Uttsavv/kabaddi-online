# Dress the MHR body in the modular kit (jersey, shorts, shoes, hair, brows, lashes) fitted to the
# MakeHuman body by build.py. Space is warped from the MakeHuman skin onto the MHR skin, so cloth
# bridging two surfaces (armpit, crotch) moves with both; each piece is then held off the skin and
# outside what it is worn over, skinned and corrected like the skin under it, and the skin it
# covers is cut away (a strip is kept inside every opening no other piece covers).
import json, sys
import numpy as np
from scipy.spatial import cKDTree

cfg = json.loads(sys.argv[1])
A = json.load(open(cfg['mhr'])); B = json.load(open(cfg['kit']))
body = A['parts'][0]; mh = next(p for p in B['parts'] if p['name'] == 'BodyRest')
JA, JB = A['joints'], B['joints']
WEAR = cfg.get('wear', ['Hair', 'Brows', 'Lashes', 'Jersey', 'Shorts', 'Shoes'])
CLOTH = cfg.get('cloth', ['Jersey', 'Shorts', 'Shoes'])
MIN_GAP = cfg.get('minGap', 0.005)

CHILD = {'pelvis': 'spine_01', 'spine_01': 'spine_02', 'spine_02': 'spine_03', 'spine_03': 'neck_01', 'neck_01': 'Head'}
for s in 'lr':
    CHILD.update({f'clavicle_{s}': f'upperarm_{s}', f'upperarm_{s}': f'lowerarm_{s}', f'lowerarm_{s}': f'hand_{s}', f'hand_{s}': f'middle_01_{s}',
                  f'thigh_{s}': f'calf_{s}', f'calf_{s}': f'foot_{s}', f'foot_{s}': f'ball_{s}'})


def carry(v, bone):  # a point near `bone` on the MakeHuman body -> the same place on the MHR body
    if bone not in JA or bone not in JB: bone = 'Head'
    k0, j0 = np.array(JA[bone]), np.array(JB[bone])
    c = CHILD.get(bone)
    if not c or c not in JA or c not in JB:
        if bone == 'Head': return EYE_A + (v - EYE_B) * HEAD_SC
        return k0 + (v - j0)
    bx, ax = np.array(JA[c]) - k0, np.array(JB[c]) - j0
    t = (v - j0) @ ax / (ax @ ax)
    return k0 + t[:, None] * bx + (v - j0 - t[:, None] * ax)


def carried(p):
    X = np.array(p['pos']); out = np.zeros_like(X)
    for k in range(4):
        names = [si[k] for si in p['si']]; w = np.array([sw[k] for sw in p['sw']])
        for n in set(names):
            m = np.array([x == n for x in names]) & (w > 0)
            if m.any(): out[m] += w[m, None] * carry(X[m], n)
    return out


def vnormals(P, T):
    fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); n = np.zeros_like(P)
    for k in range(3): np.add.at(n, T[:, k], fn)
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)


def closest(P, V, T, k=48):  # closest point on a triangle mesh: triangle, barycentric weights, distance
    tree = cKDTree(V[T].mean(1)); _, cand = tree.query(P, k)
    best = np.full(len(P), np.inf); bt = np.zeros(len(P), int); bw = np.zeros((len(P), 3))
    for j in range(k):
        t = T[cand[:, j]]; a_, b_, c_ = V[t[:, 0]], V[t[:, 1]], V[t[:, 2]]
        ab, ac, ap = b_ - a_, c_ - a_, P - a_
        d00, d01, d11 = (ab * ab).sum(1), (ab * ac).sum(1), (ac * ac).sum(1); d20, d21 = (ap * ab).sum(1), (ap * ac).sum(1)
        den = d00 * d11 - d01 * d01 + 1e-20; v_ = (d11 * d20 - d01 * d21) / den; w_ = (d00 * d21 - d01 * d20) / den
        v_ = np.clip(v_, 0, 1); w_ = np.clip(w_, 0, 1); s_ = v_ + w_; over = s_ > 1; v_[over] /= s_[over]; w_[over] /= s_[over]
        x = a_ + ab * v_[:, None] + ac * w_[:, None]; d = ((x - P) ** 2).sum(1)
        better = d < best; best[better] = d[better]; bt[better] = cand[better, j]; bw[better] = np.stack([1 - v_ - w_, v_, w_], 1)[better]
    return bt, bw


def signed(P, V, T, N, over=0.0):  # signed distance along the surface normal, and where
    bt, bw = closest(P, V, T); tri = T[bt]
    q = (V[tri] * bw[:, :, None]).sum(1); n = (N[tri] * bw[:, :, None]).sum(1); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
    s = ((P - q) * n).sum(1)
    if over:  # only where the point lies right over or under the surface, not off past its edge (a waistband)
        s = np.where(np.abs(s) > over * np.linalg.norm(P - q, axis=1), s, np.inf)
    return s, n, tri, bw


PB, TB = np.array(mh['pos']), np.array(mh['idx']).reshape(-1, 3); NB = vnormals(PB, TB)
PA, TA = np.array(body['pos']), np.array(body['idx']).reshape(-1, 3); NA = np.array(body['nrm']) if 'nrm' in body else vnormals(PA, TA)
# the head is matched on the eyes and the skull above them (the head joints of the two rigs sit differently)
EYE_A = (np.array(A['eyes']['l']) + A['eyes']['r']) / 2
EYE_B = np.array(next(p for p in B['parts'] if p['name'] == 'Eyes')['pos']).mean(0)
skull = lambda P, e: np.ptp(P[P[:, 1] > e[1]], 0) * [1, 0, 1] + [0, P[:, 1].max() - e[1], 0]
HEAD_SC = skull(PA, EYE_A) / skull(PB, EYE_B)
MORPH = [np.array(m['pos']) for m in body.get('morphs', [])]
BONES = sorted({b for r in body['si'] for b in r}); BI = {b: i for i, b in enumerate(BONES)}
WB = np.zeros((len(PA), len(BONES)))
for v, (r, w) in enumerate(zip(body['si'], body['sw'])):
    for b, x in zip(r, w): WB[v, BI[b]] += x

# where every MakeHuman skin vertex lands on the MHR skin: carried bone by bone, put on the surface,
# and the correction smoothed over the mesh so neighbouring cloth can't fold over itself
nb = [[] for _ in PB]
for a, b, c in TB:
    nb[a] += [b, c]; nb[b] += [a, c]; nb[c] += [a, b]
nb = [np.unique(x) for x in nb]
def relax(F, n):
    for _ in range(n): F = 0.5 * F + 0.5 * np.array([F[x].mean(0) for x in nb])
    return F
MOVE = carried(mh) - PB
for n in cfg.get('smooth', [60, 20, 10]):  # smooth the move (a joint between bones leaves a kink), back onto the skin, again
    CB = PB + relax(MOVE, n); _, _, ct, cw = signed(CB, PA, TA, NA); MOVE = (PA[ct] * cw[:, :, None]).sum(1) - PB
SKIN_TREE = cKDTree(PB)

OVER = cfg.get('over', {'Shorts': ['Jersey']})  # a piece and the pieces it is worn over (the shirt is tucked in)
LAYER_GAP = cfg.get('layerGap', 0.008)
def boundary(q):  # vertices on the openings of a piece (edges with one face; UV seams are not openings)
    P = np.array(q['pos']); _, wv = np.unique(P.round(5), axis=0, return_inverse=True); wv = wv.reshape(-1)
    E = np.sort(wv[np.array(q['idx']).reshape(-1, 3)][:, [0, 1, 1, 2, 2, 0]].reshape(-1, 2), 1); E, ne = np.unique(E, axis=0, return_counts=True)
    return np.isin(wv, E[ne == 1])


def compact(q, keep):  # keep these faces, and only the vertices they use
    T = np.array(q['idx']).reshape(-1, 3); used = np.unique(T[keep]); remap = np.full(len(q['pos']), -1); remap[used] = np.arange(len(used))
    per = lambda a: [a[i] for i in used]
    return {**q, 'idx': remap[T[keep]].reshape(-1).tolist(), **{k: per(q[k]) for k in ('pos', 'uv', 'si', 'sw', 'nrm') if k in q},
            **({'morphs': [{**m, 'pos': per(m['pos']), 'nrm': per(m['nrm'])} for m in q['morphs']]} if 'morphs' in q else {})}


def hold_off(X, gap, name):  # off the skin by `gap`, and outside what it is worn over
    d1, n1, _, _ = signed(X, PA, TA, NA); X = X + n1 * np.maximum(gap - d1, 0)[:, None]
    for q in parts:
        if q['name'] not in OVER.get(name, []): continue
        QP, QT = np.array(q['pos']), np.array(q['idx']).reshape(-1, 3)
        dq, nq, _, _ = signed(X, QP, QT, vnormals(QP, QT), over=0.9); m = np.abs(dq) < 0.03
        X[m] += nq[m] * np.maximum(LAYER_GAP - dq[m], 0)[:, None]
    return X


order = sorted((p for p in B['parts'] if p['name'] in WEAR), key=lambda p: p['name'] in OVER)  # inner layers first
parts = []
for p in order:
    # a smooth warp of space, from how the skin moved: cloth bridging two surfaces (armpit, crotch) moves with both
    P0 = np.array(p['pos']); d0 = signed(P0, PB, TB, NB)[0]; dk, ik = SKIN_TREE.query(P0, cfg.get('warpK', 32))
    w = 1 / (dk + cfg.get('warpSoft', 0.01)) ** 4; w /= w.sum(1, keepdims=True)
    X = P0 + (MOVE[ik] * w[:, :, None]).sum(1)
    if p['name'] in CLOTH:  # no nearer the skin than it was; pushed out and relaxed in turns, so a push leaves no ledge
        _, wv = np.unique(P0.round(5), axis=0, return_inverse=True); wv = wv.reshape(-1); T = wv[np.array(p['idx']).reshape(-1, 3)]
        nbp = [[] for _ in range(wv.max() + 1)]
        for a, b, c in T: nbp[a] += [b, c]; nbp[b] += [a, c]; nbp[c] += [a, b]
        nbp = [np.unique(x) if x else np.array([i]) for i, x in enumerate(nbp)]
        E = np.sort(T[:, [0, 1, 1, 2, 2, 0]].reshape(-1, 2), 1); E, ne = np.unique(E, axis=0, return_counts=True)
        free = np.ones(len(nbp), bool); free[E[ne == 1].reshape(-1)] = False
        G = np.zeros(len(nbp)); np.add.at(G, wv, d0); G /= np.bincount(wv)
        for _ in range(cfg.get('gapSmooth', 10)): G = 0.5 * G + 0.5 * np.array([G[x].mean() for x in nbp])
        gap = np.maximum(G[wv], MIN_GAP)  # the cloth's own folds are not the skin's: an even gap, so it drapes
        for it in range(cfg.get('relax', 12)):
            X = hold_off(X, gap, p['name'])
            if it == cfg.get('relax', 12) - 1: break
            U = np.zeros((len(nbp), 3)); np.add.at(U, wv, X - P0); U /= np.bincount(wv)[:, None]
            for _ in range(4): U[free] = 0.5 * U[free] + 0.5 * np.array([U[x].mean(0) for x in nbp])[free]
            X = P0 + U[wv]
    if p['name'] in CLOTH:  # drape: relax the shape itself, held off the skin (bumps under a lumpy push go)
        for _ in range(cfg.get('drape', 4)):
            V = np.zeros((len(nbp), 3)); np.add.at(V, wv, X); V /= np.bincount(wv)[:, None]
            V[free] = 0.5 * V[free] + 0.5 * np.array([V[x].mean(0) for x in nbp])[free]; X = V[wv]
            X = hold_off(X, gap, p['name'])
    d1, n1, tri, bw = signed(X, PA, TA, NA)
    # skinned and corrected like the skin beneath it; on cloth, evened out over the piece, since the nearest
    # skin can change bone from one vertex to the next (chest, armpit) and a bend would crumple it
    W = (WB[tri] * bw[:, :, None]).sum(1); D = [(M[tri] * bw[:, :, None]).sum(1) for M in MORPH]
    if p['name'] in CLOTH:
        def even(F):
            G = np.zeros((len(nbp), F.shape[1])); np.add.at(G, wv, F); G /= np.bincount(wv)[:, None]
            for _ in range(cfg.get('weightSmooth', 8)): G = 0.5 * G + 0.5 * np.array([G[x].mean(0) for x in nbp])
            return G[wv]
        W = even(W); D = [even(d) for d in D]
    top = np.argsort(-W, 1)[:, :4]; tw = np.take_along_axis(W, top, 1); tw /= tw.sum(1, keepdims=True)
    q = {**p, 'pos': X.round(5).tolist(), 'si': [[BONES[i] for i in r] for r in top], 'sw': tw.round(5).tolist()}
    if MORPH:
        q['morphs'] = []
        for m, d in zip(body['morphs'], D):
            d[np.linalg.norm(d, axis=1) < 2e-4] = 0
            q['morphs'].append({'name': m['name'], 'pos': d.round(5).tolist(), 'nrm': np.zeros_like(d).tolist()})
        q['drivers'] = body['drivers']
    parts.append(q)

# what is worn under another piece (the shirt tail in the shorts) lies on the skin, and the piece over it clears it
for q in parts:
    for inner in [o for o in parts if o['name'] in OVER.get(q['name'], [])]:
        QP, QT = np.array(q['pos']), np.array(q['idx']).reshape(-1, 3); X = np.array(inner['pos'])
        dq, _, qt, qw = signed(X, QP, QT, vnormals(QP, QT), over=cfg.get('tuckOver', 0.7)); m = (dq < cfg.get('tuckAbove', 0.0)) & (dq > -0.04)
        # sits right under the piece over it and moves exactly with it: each vertex behind the nearest vertex
        # of the piece, with its weights and correctives (blended weights, cut to four bones, could fold through)
        NQ = vnormals(QP, QT); j = qt[m][np.arange(m.sum()), qw[m].argmax(1)]
        X[m] = QP[j] - NQ[j] * cfg.get('tailGap', 0.008); inner['pos'] = X.round(5).tolist()
        for k, i in enumerate(np.where(m)[0]): inner['si'][i] = list(q['si'][j[k]]); inner['sw'][i] = list(q['sw'][j[k]])
        for mi, mo in zip(inner.get('morphs', []), q.get('morphs', [])):
            for k, i in enumerate(np.where(m)[0]): mi['pos'][i] = list(mo['pos'][j[k]])
        # a long tail folds through the piece over it where the hip creases: what lies deeper than
        # tuckDepth below the opening is gathered onto the shallow tail (hidden, and no hole at the hem)
        rd = cKDTree(QP[boundary(q)]).query(X)[0]; deep = m & (rd > cfg.get('tuckDepth', 0.018)); shallow = np.where(m & ~deep)[0]
        if deep.any() and len(shallow):
            src = shallow[cKDTree(X[shallow]).query(X[deep])[1]]
            for i, k in zip(np.where(deep)[0], src):
                inner['pos'][i] = inner['pos'][k]; inner['si'][i] = inner['si'][k]; inner['sw'][i] = inner['sw'][k]
                for mi in inner.get('morphs', []): mi['pos'][i] = mi['pos'][k]

# cut away the skin under the cloth, keeping a strip inside every opening (hems, collar, cuffs)
cloth = [q for q in parts if q['name'] in CLOTH]
CP = np.concatenate([np.array(q['pos']) for q in cloth])
rims = []
for q in cloth:
    r = np.array(q['pos'])[boundary(q)]
    other = [np.array(o['pos']) for o in cloth if o is not q]
    if other and len(r): r = r[cKDTree(np.concatenate(other)).query(r)[0] > cfg.get('layerRim', 0.03)]  # an opening another piece covers (the waist) needs no skin inside
    if len(r): rims.append(r)
rim = cKDTree(np.concatenate(rims)) if rims else None
tree = cKDTree(CP)
near = tree.query_ball_point(PA, cfg.get('under', 0.04))
covered = np.array([any((CP[j] - PA[v]) @ NA[v] > -0.002 for j in js) for v, js in enumerate(near)])
inside = covered & (rim.query(PA)[0] <= cfg.get('rimKeep', 0.04)) if rim is not None else np.zeros(len(PA), bool)
keep = ~(covered & ~inside)[TA].all(1)
# skin left under cloth (inside an opening, the edge of what is cut) sits a little deeper, so a bend can't push it through
PT = PA - NA * (np.where(inside, cfg.get('rimTuck', 0.008), cfg.get('tuck', 0.015)) * covered)[:, None]  # less where an opening shows it
body = compact({**body, 'pos': PT.round(5).tolist()}, keep)  # the skin nobody sees goes
print('kit on MHR:', [(q['name'], len(q['pos'])) for q in parts], 'skin faces hidden', int((~keep).sum()), 'of', len(TA))
json.dump({'parts': [body] + parts, 'joints': JA, 'eyes': A.get('eyes')}, open(cfg['out'], 'w'))
