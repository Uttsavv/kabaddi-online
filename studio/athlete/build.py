# Build a MakeHuman (CC0, via ara3d-data) athlete, T-posed to the Quaternius rig, weights mapped to UE bone names.
import sys, json, numpy as np, os
sys.path.insert(0, os.path.dirname(__file__)); import pack
D = os.environ.get('MH_DATA', os.path.expanduser('~/.cache/kabaddi/ara3d-data/assets')).rstrip('/') + '/'
cfg = json.loads(sys.argv[1]) if len(sys.argv) > 1 else {}
OUT = cfg.get('out', '/root/wb/mh/out/athlete')
m, A = pack.load(D + 'base.pack'); P0 = A['positions'].reshape(-1, 3).astype(np.float64)
tm, TA = pack.load(D + 'targets.pack'); TT = tm['targets']
if tm.get('format') == 2:
    n = len(TA['xlo']); out = {}
    for ax in 'xyz':
        lo = TA[ax + 'lo'].astype(np.int64); hi = TA[ax + 'hi'].astype(np.int64); raw = (lo | (hi << 8)); d = np.zeros(n, np.int64)
        for name, (st, cnt, sc) in TT.items():
            c = np.cumsum(raw[st:st+cnt]) & 0xffff; d[st:st+cnt] = np.where(c >= 32768, c - 65536, c)
        out['d' + ax] = d.astype(np.int16)
    ix = TA['idx'].astype(np.int64); idx = np.zeros_like(ix)
    for name, (st, cnt, sc) in TT.items(): idx[st:st+cnt] = np.cumsum(ix[st:st+cnt])
    TA = {'idx': idx, **out}
WEB = json.load(open(D + 'web/index.json'))['targets']
def webtarget(name):
    wm, WA = pack.load(D + 'web/targets/' + WEB[name]); wt = wm['targets']
    if name not in wt: return None
    st, cnt, sc = wt[name]
    res = {}
    for ax in 'xyz':
        raw = WA[ax + 'lo'].astype(np.int64)[st:st+cnt] | (WA[ax + 'hi'].astype(np.int64)[st:st+cnt] << 8); c = np.cumsum(raw) & 0xffff; res[ax] = np.where(c >= 32768, c - 65536, c)
    return np.cumsum(WA['idx'].astype(np.int64)[st:st+cnt]), np.stack([res['x'], res['y'], res['z']], 1) * sc
def apply(P, name, w):
    if abs(w) < 1e-4 or name not in TT: return 0
    s, n, sc = TT[name]
    if n == 0:
        r = webtarget(name)
        if r is None: return 0
        idx, d = r
    else:
        idx = TA['idx'][s:s+n].astype(np.int64)
        d = np.stack([TA['dx'][s:s+n], TA['dy'][s:s+n], TA['dz'][s:s+n]], 1).astype(np.float64) * sc
    np.add.at(P, idx, d * w); return 1
# ---- macro modifiers (MakeHuman semantics)
g = cfg.get('gender', 1.0); age = cfg.get('age', 0.5); mus = cfg.get('muscle', 0.72); wt = cfg.get('weight', 0.42); hgt = cfg.get('height', 0.55); prop = cfg.get('proportions', 0.8)
eth = cfg.get('ethnic', {'african': 0.3, 'asian': 0.3, 'caucasian': 0.4})
G = {'female': 1 - g, 'male': g}
Ag = {'child': 0, 'young': 1, 'old': 0} if abs(age - 0.5) < 1e-6 else ({'child': max(0, (0.5 - age) * 2), 'young': 1 - max(0, (0.5 - age) * 2), 'old': 0} if age < 0.5 else {'child': 0, 'young': 1 - (age - 0.5) * 2, 'old': (age - 0.5) * 2})
def tri(v, lo, mid, hi):
    return {lo: max(0, (0.5 - v) * 2), mid: 1 - abs(v - 0.5) * 2, hi: max(0, (v - 0.5) * 2)}
M = tri(mus, 'minmuscle', 'averagemuscle', 'maxmuscle'); W = tri(wt, 'minweight', 'averageweight', 'maxweight')
H = {'minheight': max(0, (0.5 - hgt) * 2), 'maxheight': max(0, (hgt - 0.5) * 2)}
PR = {'uncommonproportions': max(0, (0.5 - prop) * 2), 'idealproportions': max(0, (prop - 0.5) * 2)}
P = P0.copy(); used = 0
for gk, gw in G.items():
    for ak, aw in Ag.items():
        for e, ew in eth.items(): used += apply(P, f'macrodetails/{e}-{gk}-{ak}', gw * aw * ew)
        for mk, mw in M.items():
            for wk, ww in W.items():
                base = gw * aw * mw * ww
                used += apply(P, f'macrodetails/universal-{gk}-{ak}-{mk}-{wk}', base)
                for hk, hw in H.items(): used += apply(P, f'macrodetails/height/{gk}-{ak}-{mk}-{wk}-{hk}', base * hw)
                for pk, pw in PR.items(): used += apply(P, f'macrodetails/proportions/{gk}-{ak}-{mk}-{wk}-{pk}', base * pw)
for k, v in cfg.get('extra', {}).items(): used += apply(P, k, v)
print('targets applied', used, P.min(0).round(2), P.max(0).round(2))
# ---- skeleton
J = m['joints']; bones = m['bones']; BI = {b['name']: i for i, b in enumerate(bones)}
jp = lambda n: P[J[n]].mean(0)
head = np.array([jp(b['head']) for b in bones]); tail = np.array([jp(b['tail']) for b in bones])
# ---- pose to Quaternius T: target world dirs per MH bone
def norm(v): return v / (np.linalg.norm(v) + 1e-12)
def swing(a, b):
    a = norm(a); b = norm(b); v = np.cross(a, b); c = np.dot(a, b); s = np.linalg.norm(v)
    if s < 1e-9: return np.eye(3)
    k = v / s; K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]]); ang = np.arctan2(s, c)
    return np.eye(3) + np.sin(ang) * K + (1 - np.cos(ang)) * K @ K
tgt = {}
for s, sx in (('L', 1), ('R', -1)):
    for b in ('upperarm01', 'upperarm02', 'lowerarm01', 'lowerarm02'): tgt[f'{b}.{s}'] = np.array([sx, 0, 0.0])
    tgt[f'shoulder01.{s}'] = np.array([sx, -0.12, -0.05])
    for b in ('upperleg01', 'upperleg02', 'lowerleg01', 'lowerleg02'): tgt[f'{b}.{s}'] = np.array([0, -1, 0.0])
    tgt[f'wrist.{s}'] = np.array([sx, 0, 0.0])
order = []; seen = set()
def visit(n):
    if n in seen: return
    p = bones[BI[n]]['parent']
    if p: visit(p)
    seen.add(n); order.append(n)
for b in bones: visit(b['name'])
R = {}; Hn = {}
for n in order:
    i = BI[n]; p = bones[i]['parent']
    Rp = R[p] if p else np.eye(3)
    hn = (Rp @ (head[i] - head[BI[p]]) + Hn[p]) if p else head[i]
    Rb = Rp.copy()
    if n in tgt: Rb = swing(Rp @ (tail[i] - head[i]), tgt[n]) @ Rp
    R[n] = Rb; Hn[n] = hn
# ---- skin (base): CSR -> dense per vertex top weights
off, wb, wv = A['wOff'], A['wBone'], A['wVal']
def lbs(X, vw):
    out = np.zeros_like(X)
    for v in range(len(X)):
        acc = np.zeros(3); tw = 0
        for bi, w in vw[v]:
            n = bones[bi]['name']; acc += w * (R[n] @ (X[v] - head[bi]) + Hn[n]); tw += w
        out[v] = acc / tw if tw > 0 else X[v]
    return out
base_w = [[(int(wb[k]), float(wv[k])) for k in range(off[v], off[v + 1])] for v in range(len(P))]
# ---- UE mapping
def ue(n):
    s = n.split('.')[-1] if '.' in n else ''; side = {'L': '_l', 'R': '_r'}.get(s, ''); b = n.split('.')[0]
    if b in ('root',) or b == 'pelvis': return 'pelvis'
    if b in ('spine05', 'spine04'): return 'spine_01'
    if b == 'spine03': return 'spine_02'
    if b in ('spine02', 'spine01', 'breast'): return 'spine_03'
    if b.startswith('neck'): return 'neck_01'
    if b == 'clavicle': return 'clavicle' + side
    if b in ('shoulder01', 'upperarm01', 'upperarm02'): return 'upperarm' + side
    if b.startswith('lowerarm'): return 'lowerarm' + side
    if b in ('wrist',) or b.startswith('metacarpal'): return 'hand' + side
    if b.startswith('finger'):
        f, seg = b[6], b.split('-')[1]; nm = {'1': 'thumb', '2': 'index', '3': 'middle', '4': 'ring', '5': 'pinky'}[f]
        return f'{nm}_0{seg}' + side
    if b.startswith('upperleg'): return 'thigh' + side
    if b.startswith('lowerleg'): return 'calf' + side
    if b == 'foot': return 'foot' + side
    if b.startswith('toe'): return 'ball' + side
    return 'Head'
UEB = [ue(b['name']) for b in bones]
# The game rig has one neck bone; MakeHuman's three neck bones share it with the head so the
# neck curves along its length instead of hinging at its base (a hinge reads as a craned neck).
SPLIT = {n: s for n, s in cfg.get('neckSplit', {}).items()}
def to4(vw):
    acc = {}
    for bi, w in vw:
        nm = bones[bi]['name']
        for ub, f in (((UEB[bi], 1.0),) if nm not in SPLIT else (('neck_01', 1 - SPLIT[nm]), ('Head', SPLIT[nm]))): acc[ub] = acc.get(ub, 0) + w * f
    it = sorted(acc.items(), key=lambda x: -x[1])[:4]; t = sum(w for _, w in it) or 1
    return [(k, w / t) for k, w in it]
# ---- parts
SC = 0.1  # dm -> m
def faces_tris(fv, fu, sizes=None, keep=None):
    tris = []; k = 0
    n = len(fv) // 4 if sizes is None else len(sizes)
    for f in range(n):
        c = 4 if sizes is None else int(sizes[f]); vs = fv[k:k+c]; us = fu[k:k+c]; k += c
        if keep is not None and not keep[f]: continue
        for j in range(1, c - 1): tris.append([(vs[0], us[0]), (vs[j], us[j]), (vs[j+1], us[j+1])])
    return tris
def emit(name, X, vw, uvs, tris, mat):
    key = {}; pos = []; uv = []; si = []; sw = []; idx = []
    for t in tris:
        for v, u in t:
            kk = (int(v), int(u))
            if kk not in key:
                key[kk] = len(pos); pos.append((X[v] * SC).tolist()); uv.append([float(uvs[2*u]), float(uvs[2*u+1])])
                w4 = to4(vw[v]) + [('pelvis', 0)] * 4; si.append([b for b, _ in w4[:4]]); sw.append([w for _, w in w4[:4]])
            idx.append(key[kk])
    return {'name': name, 'pos': pos, 'uv': uv, 'si': si, 'sw': sw, 'idx': idx, 'mat': mat}
parts = []
reg = A['regions']; fv = A['faceVerts']; fu = A['faceUVs']
cat = json.load(open(D + 'catalog.json'))
TEX = cfg.get('texSize', {})
def tex(name, kind):
    # shrink small parts' textures (eyes, brows, hair) so a phone build stays light
    size = TEX.get(kind)
    if not size: return 'textures/' + name
    from PIL import Image
    os.makedirs(OUT + '_tex', exist_ok=True); dst = f'{OUT}_tex/{name}'
    im = Image.open(D + 'textures/' + name); im.resize((min(size, im.width), min(size, im.height)), Image.LANCZOS).save(dst, quality=88) if name.endswith('.jpg') else im.resize((min(size, im.width), min(size, im.height)), Image.LANCZOS).save(dst, optimize=True)
    return os.path.abspath(dst)
# ---- worn items: separate meshes fitted to this body (MakeHuman proxy binding: each
# garment vertex is a weighted sum of three body vertices plus a scaled offset).
wear = cfg.get('wear', [])
def item(kind, idd): return [x for x in cat[kind] if x['id'] == idd][0]
# body vertex normals (rest), for keeping clothes a set distance off the skin
PN = np.zeros_like(P)
for f in range(len(A['faceVerts']) // 4):
    q = A['faceVerts'][4*f:4*f+4]
    if all(A['regions'][q] != 255): PN[q] += np.cross(P[q[2]] - P[q[0]], P[q[3]] - P[q[1]])
PN /= np.maximum(np.linalg.norm(PN, axis=1, keepdims=True), 1e-12); MIN_GAP = 0.04
SKIN = np.unique(np.array([A['faceVerts'][4*f:4*f+4] for f in range(len(A['faceVerts']) // 4) if all(A['regions'][A['faceVerts'][4*f+j]] != 255 for j in range(4))]).ravel()).astype(np.int64)  # not MakeHuman's helper meshes
def closest_on(X, V, T, k=8):
    """Closest point of each X on the triangles T (rows of 3 indices into V): triangle and barycentrics.
    Candidates are the triangles round the k nearest vertices."""
    adj = [[] for _ in V]
    for t, tri in enumerate(T):
        for v in tri: adj[v].append(t)
    out_t = np.zeros(len(X), np.int64); out_b = np.zeros((len(X), 3)); used = np.unique(T)
    for s0 in range(0, len(X), 256):
        xs = X[s0:s0 + 256]; nn = used[np.argpartition(((V[used][None] - xs[:, None]) ** 2).sum(2), k, 1)[:, :k]]
        for r, x in enumerate(xs):
            cand = np.array(sorted({t for v in nn[r] for t in adj[v]}), np.int64); A, B, C = V[T[cand, 0]], V[T[cand, 1]], V[T[cand, 2]]
            e0, e1, d = B - A, C - A, A - x
            a, b, c, dd, e = (e0 * e0).sum(1), (e0 * e1).sum(1), (e1 * e1).sum(1), (e0 * d).sum(1), (e1 * d).sum(1)
            det = np.maximum(a * c - b * b, 1e-18); u = np.clip((b * e - c * dd) / det, 0, 1); v = np.clip((b * dd - a * e) / det, 0, 1)
            over = u + v > 1; u[over], v[over] = u[over] / (u + v)[over], v[over] / (u + v)[over]
            for _ in range(2):  # settle on the clamped edge
                u = np.clip(-(dd + b * v) / np.maximum(a, 1e-18), 0, 1 - v); v = np.clip(-(e + b * u) / np.maximum(c, 1e-18), 0, 1 - u)
            q = A + e0 * u[:, None] + e1 * v[:, None]; i = ((q - x) ** 2).sum(1).argmin()
            out_t[s0 + r] = cand[i]; out_b[s0 + r] = (1 - u[i] - v[i], u[i], v[i])
    return out_t, out_b
_q = np.array(A['faceVerts'], np.int64).reshape(-1, 4); _q = _q[(np.array(A['regions'])[_q] != 255).all(1)]
SKIN_T = np.concatenate([_q[:, [0, 1, 2]], _q[:, [0, 2, 3]]])
def skin_bind(X):
    """Skinning refs of points on or over the skin: the skin triangle under each point, by barycentrics."""
    t, b = closest_on(X, P, SKIN_T); return SKIN_T[t], b
def onskin(X, lo, hi):  # signed distance along the nearest skin normal, clamped to [lo, hi]
    near = SKIN[np.concatenate([np.argmin(((P[SKIN][None, :, :] - X[i:i + 256, None, :]) ** 2).sum(2), 1) for i in range(0, len(X), 256)])]
    d = ((X - P[near]) * PN[near]).sum(1)
    return X + PN[near] * (np.clip(d, lo, hi) - d)[:, None]
def subdivide(PA, *arrs):
    """Split every face into quads at its edge midpoints and centre (a finer cage hugs a curved limb)."""
    fvv, fuv, sizes = PA['faceVerts'].astype(np.int64), PA['faceUVs'].astype(np.int64), PA['faceSizes'].astype(np.int64)
    arrs = [list(a) for a in arrs]; uvs = list(PA['uvs']); mv, mu = {}, {}; nf, nu, ns = [], [], []
    def mid(ids, uids):
        kv, ku = tuple(sorted(ids)), tuple(sorted(uids))
        if kv not in mv: mv[kv] = len(arrs[0]); [a.append(np.mean([a[i] for i in ids], 0)) for a in arrs]
        if ku not in mu: mu[ku] = len(uvs) // 2; uvs.extend([np.mean([uvs[2 * i] for i in uids]), np.mean([uvs[2 * i + 1] for i in uids])])
        return mv[kv], mu[ku]
    st = 0
    for c in sizes:
        f, u = list(fvv[st:st + c]), list(fuv[st:st + c]); st += c
        cv, cu = mid(f, u); e = [mid([f[i], f[(i + 1) % c]], [u[i], u[(i + 1) % c]]) for i in range(c)]
        for i in range(c):
            nf += [f[i], e[i][0], cv, e[i - 1][0]]; nu += [u[i], e[i][1], cu, e[i - 1][1]]; ns.append(4)
    out = dict(PA); out.update(faceVerts=np.array(nf), faceUVs=np.array(nu), faceSizes=np.array(ns), uvs=np.array(uvs))
    return (out, *[np.array(a) for a in arrs])
def fitted(file, w=None):
    w = w or {}; maxgap, mingap, bridge = w.get('maxGap'), w.get('minGap', MIN_GAP * 100), w.get('bridge', 0)
    pm, PA = pack.load(D + file); refs = PA['refs'].reshape(-1, 3); ws = PA['weights'].reshape(-1, 3); of = PA['offsets'].reshape(-1, 3)
    scl = np.array([abs(P[a][ax] - P[b][ax]) / s for ax, (a, b, s) in enumerate(pm['scale'])])
    base = (P[refs] * ws[..., None]).sum(1); X = base + of * scl * w.get('snug', 1.0)
    for _ in range(w.get('subdiv', 0)): PA, X, base = subdivide(PA, X, base); refs = ws = None  # weights then come from the skin
    if maxgap: X = onskin(X, mingap / 100, maxgap / 100)  # sportswear hugs the body
    if bridge:  # fabric spans hollows (the cleft between the glutes) instead of sinking into them
        fvv, sizes = PA['faceVerts'].astype(np.int64), PA['faceSizes'].astype(np.int64); st = 0; nb = [set() for _ in X]
        for c in sizes:
            f = fvv[st:st + c]; st += c
            for i in range(c): nb[f[i]].add(f[(i + 1) % c]); nb[f[(i + 1) % c]].add(f[i])
        nb = [np.array(sorted(n)) for n in nb]
        for _ in range(bridge):
            avg = np.array([X[n].mean(0) if len(n) else X[i] for i, n in enumerate(nb)])
            out = np.linalg.norm(avg - base, axis=1) > np.linalg.norm(X - base, axis=1)
            X[out] = avg[out]
        X = onskin(X, mingap / 100, np.inf)
    if maxgap and w.get('rimFit'):  # cuffs, collar and hems close on the skin: no gap to see into
        e = {}; fvv, sizes = PA['faceVerts'].astype(np.int64), PA['faceSizes'].astype(np.int64); st = 0
        for c in sizes:
            f = fvv[st:st + c]; st += c
            for i in range(c): k = (min(f[i], f[(i + 1) % c]), max(f[i], f[(i + 1) % c])); e[k] = e.get(k, 0) + 1
        rv = [v for v in sorted({v for k, n in e.items() if n == 1 for v in k}) if band(w, X[v, 1])]  # not an edge the cut removes
        dr = np.array([np.sqrt(((X[rv] - x) ** 2).sum(1)).min() for x in X]); t = np.clip(dr / w['rimFit'], 0, 1)[:, None]
        X = X * t + onskin(X, MIN_GAP / 2, MIN_GAP) * (1 - t)
    if maxgap and w.get('tuckIn'):  # tucked into the garment below: hug the skin under its waistband
        t = np.clip((X[:, 1] - edge(w, 'min', 0)) / w['tuckIn'], 0, 1)[:, None]
        X = X * t + onskin(X, MIN_GAP / 2, MIN_GAP * 0.75) * (1 - t)
    return pm, PA, X, refs, ws
def edge(w, k, inf): return head[BI[w[k][0]]][1] + w[k][1] if k in w else inf
def band(w, y, margin=0.0, extend=0.0):
    lo = edge(w, 'min', -1e9) - extend; hi = edge(w, 'max', 1e9)
    return (y >= lo + (margin if 'min' in w else 0)) & (y < hi - (margin if 'max' in w else 0))
def keep_faces(w, PA, X, clip=False):
    """Faces of a worn item to keep: one island of a multi-piece outfit ('upper' or 'lower'),
    then the 'min'/'max' band, minus slivers a cut leaves behind."""
    fvv, sizes = PA['faceVerts'], PA['faceSizes']; starts = np.concatenate([[0], np.cumsum(sizes)[:-1]]).astype(np.int64)
    if not w or not ({'min', 'max', 'island'} & set(w)): return None
    def islands(mask):
        par = list(range(len(X)))
        def root(a):
            while par[a] != a: par[a] = par[par[a]]; a = par[a]
            return a
        for st, c, k in zip(starts, sizes, mask):
            if k:
                for v in fvv[st + 1:st + int(c)]: par[root(int(v))] = root(int(fvv[st]))
        return np.array([root(int(fvv[st])) for st in starts])
    cy = np.array([X[fvv[st:st + int(c)], 1].mean() for st, c in zip(starts, sizes)])
    keepf = np.ones(len(sizes), bool)
    if 'island' in w:
        comp = islands(keepf); ids = np.unique(comp); mean = {c: cy[comp == c].mean() for c in ids}
        big = [c for c in ids if (comp == c).sum() > 0.1 * len(sizes)]
        keepf = comp == (max if w['island'] == 'upper' else min)(big, key=lambda c: mean[c])
    if clip:  # faces crossing a cut are kept and clipped to it later (a clean hem, not a staircase)
        keepf &= np.array([band(w, X[fvv[st:st + int(c)], 1], extend=w.get('overlap', 0)).any() for st, c in zip(starts, sizes)])
    else: keepf &= band(w, cy)
    comp = islands(keepf); cnt = {}
    for cpt, k in zip(comp, keepf):
        if k: cnt[cpt] = cnt.get(cpt, 0) + 1
    big = max(cnt.values()); keepf &= np.array([cnt.get(cpt, 0) >= 0.05 * big for cpt in comp])
    return keepf
body_nb = [set() for _ in range(len(P))]
for f in range(len(fv) // 4):
    q = fv[4*f:4*f+4]
    for j in range(4): body_nb[q[j]].add(int(q[(j + 1) % 4])); body_nb[q[(j + 1) % 4]].add(int(q[j]))
# hide skin under the kit:
# wherever a kept piece of kit lies over it
covers = []
for w in wear:
    pm, PA, X, refs, _ = fitted(item(w['kind'], w['id'])['file'], w)
    kept = np.zeros(len(X), bool); kf = keep_faces(w, PA, X); edges = {}
    fvv, sizes = PA['faceVerts'], PA['faceSizes']; starts = np.concatenate([[0], np.cumsum(sizes)[:-1]]).astype(np.int64)
    for f, (st, c) in enumerate(zip(starts, sizes)):
        if kf is not None and not kf[f]: continue
        q = [int(v) for v in fvv[st:st + int(c)]]; kept[q] = True
        for i in range(len(q)): e = tuple(sorted((q[i], q[(i + 1) % len(q)]))); edges[e] = edges.get(e, 0) + 1
    rim = X[sorted({v for e, n in edges.items() if n == 1 for v in e})]  # the openings: hems, collar, cuffs
    rim = rim[[(np.linalg.norm(rim - r, axis=1) < 1e-4).sum() == 1 for r in rim]]  # not a seam (two pieces meet)
    covers.append((w, X[kept & band(w, X[:, 1], extend=w.get('overlap', 0))], rim))
# an opening under another garment (the shorts' waistband under the shirt) needs no skin inside it
covers = [(w, cover, rim[[all(np.sqrt(((o - r) ** 2).sum(1).min()) > 0.2 for ow, o, _ in covers if ow is not w) for r in rim]] if len(rim) else rim)
          for w, cover, rim in covers]
hidden, tucked = set(), set()
for w, cover, rim in covers:  # skin is hidden only inside the band the garment is cut to
    ext = w.get('overlap', 0)
    under = set()
    c = SKIN[band(w, P[SKIN, 1], extend=ext) & ((P[SKIN] >= cover.min(0) - 0.2) & (P[SKIN] <= cover.max(0) + 0.2)).all(1)]
    reach = w.get('underDist', cfg.get('underDist', 0.2))
    for v in c:
        off = cover - P[v]; d = np.linalg.norm(off, axis=1); m = d < reach
        if m.any() and (off[d.argmin()] @ PN[v] > 0 or ((off[m] @ PN[v]) / d[m]).max() > 0.5): under.add(int(v))  # cloth over it
    # skin stays just inside an opening, so a look into a sleeve or collar finds an arm or neck
    hidden.update(v for v in under if band(w, P[v, 1]) and np.sqrt(((rim - P[v]) ** 2).sum(1).min()) > w.get('rimKeep', cfg.get('rimKeep', 0.3)))
    tucked |= under
# a face with any corner under cloth goes (the cloth runs past it: overlap, rimKeep)
keep = np.array([all(reg[fv[4*f+j]] != 255 for j in range(4)) and not any(fv[4*f+j] in hidden for j in range(4)) for f in range(len(fv) // 4)])
# skin left under cloth (inside an opening) sits a little deeper, so a bend can't push it out
sink = np.zeros(len(P)); sink[sorted(tucked - hidden)] = cfg.get('tuck', 0.06)
Xb = lbs(P - PN * sink[:, None], base_w)
btris = faces_tris(fv, fu, None, keep)
skin = cfg.get('skin', 'young_asian_male'); sk = [s for s in cat['skins'] if s['id'] == skin][0]
bodyp = emit(cfg.get('bodyName', 'SuperHero_Body'), Xb, base_w, A['uvs'], btris, {'map': tex(sk['material']['diffuse'], 'skin'), 'color': sk['material']['color']})
if not wear:
    # kit regions: 0 skin, 1 jersey (sleeveless vest), 2 shorts
    wy = Hn['spine04'][1] - 0.15; nb = Hn['neck01'][1]; kneeY = Hn['lowerleg01.L'][1]; hipY = Hn['upperleg01.L'][1]
    shortY = kneeY + 0.55 * (hipY - kneeY); shX = abs(Hn['upperarm01.L'][0]) - 0.18
    armset = {BI[n] for n in BI if n.split('.')[0] in ('shoulder01','upperarm01','upperarm02','lowerarm01','lowerarm02','wrist') or n.startswith(('finger','metacarpal'))}
    headset = {BI[n] for n in BI if n.split('.')[0] in ('neck02','neck03','head') or BI[n] > 0 and n.split('.')[0] not in [b['name'].split('.')[0] for b in bones if b['name'].startswith(('spine','root','pelvis','upperleg','lowerleg','foot','toe','clavicle','breast','neck01'))] and n not in [x for x in BI if x.split('.')[0] in ('shoulder01','upperarm01','upperarm02','lowerarm01','lowerarm02','wrist')] and not n.startswith(('finger','metacarpal'))}
    vreg = np.zeros(len(P), np.uint8)
    for v in range(len(P)):
        x, y, z = Xb[v]
        wa = sum(w for bi, w in base_w[v] if bi in armset); wh = sum(w for bi, w in base_w[v] if bi in headset)
        if wa > 0.3 or wh > 0.3: continue
        if wy <= y <= nb - 0.05:
            if abs(x) > shX and y > nb - 1.2: continue  # armhole
            if z > 0 and abs(x) < 0.55 and y > nb - 0.55: continue  # scoop neck front
            if z <= 0 and abs(x) < 0.6 and y > nb - 0.3: continue  # back neck
            vreg[v] = 1
        elif shortY <= y < wy: vreg[v] = 2
    # carry through emitted vertex map
    key = {}; reg = []
    for t in btris:
        for v, u in t:
            kk = (int(v), int(u))
            if kk not in key: key[kk] = 1; reg.append(int(vreg[v]))
    bodyp['reg'] = reg
    # ---- kit mask in UV space (R = jersey, G = shorts), classified per texel from interpolated rest position
    from PIL import Image
    MS = cfg.get('maskSize', 1024)
    vpos = Xb; varm = np.array([sum(w for bi, w in base_w[v] if bi in armset) for v in range(len(P))]); vhead = np.array([sum(w for bi, w in base_w[v] if bi in headset) for v in range(len(P))])
    def classify(x, y, z, wa, wh):
        j = (wa < 0.3) & (wh < 0.3) & (y >= wy) & (y <= nb - 0.05)
        j &= ~((np.abs(x) > shX) & (y > nb - 1.2))
        j &= ~((z > 0) & (np.abs(x) < 0.55) & (y > nb - 0.55))
        j &= ~((z <= 0) & (np.abs(x) < 0.6) & (y > nb - 0.3))
        sh = (wa < 0.3) & (wh < 0.3) & (y >= shortY) & (y < wy)
        return j, sh
    mask = np.zeros((MS, MS, 3), np.uint8)
    uvs = A['uvs']
    for t in btris:
        vs = [v for v, u in t]; us = np.array([[uvs[2*u] * MS, (1 - uvs[2*u+1]) * MS] for v, u in t])
        x0, y0 = np.floor(us.min(0)).astype(int); x1, y1 = np.ceil(us.max(0)).astype(int)
        x0 = max(x0 - 1, 0); y0 = max(y0 - 1, 0); x1 = min(x1 + 1, MS - 1); y1 = min(y1 + 1, MS - 1)
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        (ax, ay), (bx, by), (cx, cy) = us
        den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(den) < 1e-12: continue
        l1 = ((by - cy) * (gx - cx) + (cx - bx) * (gy - cy)) / den; l2 = ((cy - ay) * (gx - cx) + (ax - cx) * (gy - cy)) / den; l3 = 1 - l1 - l2
        ins = (l1 >= -0.02) & (l2 >= -0.02) & (l3 >= -0.02)
        if not ins.any(): continue
        L = np.stack([l1[ins], l2[ins], l3[ins]], 1)
        X = L @ vpos[vs]; wa = L @ varm[vs]; wh = L @ vhead[vs]
        j, sh = classify(X[:, 0], X[:, 1], X[:, 2], wa, wh)
        yy = (gy[ins] - 0.5).astype(int); xx = (gx[ins] - 0.5).astype(int)
        mask[yy, xx, 0] = np.maximum(mask[yy, xx, 0], j * 255); mask[yy, xx, 1] = np.maximum(mask[yy, xx, 1], sh * 255)
    Image.fromarray(mask).save(OUT + '_kitmask.png')
    bodyp['mat']['kitmask'] = OUT + '_kitmask.png'
parts.append(bodyp)
if cfg.get('restBody'):  # the whole skin as fitted, for carrying the kit onto another body
    parts.append(emit('BodyRest', lbs(P, base_w), base_w, A['uvs'], faces_tris(fv, fu, None, [all(reg[fv[4*f+j]] != 255 for j in range(4)) for f in range(len(fv) // 4)]), {k: v for k, v in bodyp['mat'].items() if k != 'kitmask'}))
def proxy(file, name, mat, w=None):
    pm, PA, X, refs, ws = fitted(file, w)
    if (w or {}).get('maxGap') or (w or {}).get('kind') == 'shoes':  # skin-tight: move exactly with the skin beneath, not with MakeHuman's helper mesh
        refs, ws = skin_bind(X)
    vw = []
    for r, ww3 in zip(refs, ws):
        acc = {}
        for rr, ww in zip(r, ww3):
            for bi, bw in base_w[int(rr)]: acc[bi] = acc.get(bi, 0) + bw * ww
        vw.append([(k, v) for k, v in acc.items() if v > 1e-4])
    fvv, fuv, sizes = PA['faceVerts'], PA['faceUVs'], PA['faceSizes']; keepf = keep_faces(w, PA, X, clip=True)
    if keepf is None:
        return emit(name, lbs(X, vw), vw, PA['uvs'], faces_tris(fvv, fuv, sizes), mat)
    # clip kept faces to the cut heights; new vertices interpolate position, weights and UV
    n0 = len(X); X = list(X); uvs = list(PA['uvs']); made = {}
    def cut(a, b, y0):
        (va, ua), (vb, ub) = a, b; t = (y0 - X[va][1]) / (X[vb][1] - X[va][1])
        kv = ('v', min(va, vb), max(va, vb), y0)
        if kv not in made:
            made[kv] = len(X); X.append(X[va] + (X[vb] - X[va]) * t)
            wa, wb = dict(vw[va]), dict(vw[vb]); vw.append([(k, wa.get(k, 0) * (1 - t) + wb.get(k, 0) * t) for k in set(wa) | set(wb)])
        ku = ('u', ua, ub, y0)
        if ku not in made:
            made[ku] = len(uvs) // 2; uvs.extend([uvs[2*ua] * (1 - t) + uvs[2*ub] * t, uvs[2*ua+1] * (1 - t) + uvs[2*ub+1] * t])
        return (made[kv], made[ku])
    def clip_poly(poly, y0, above):
        out = []
        for i in range(len(poly)):
            a, b = poly[i], poly[(i + 1) % len(poly)]
            ina, inb = (X[a[0]][1] >= y0) == above, (X[b[0]][1] >= y0) == above
            if ina: out.append(a)
            if ina != inb: out.append(cut(a, b, y0))
        return out
    lo, hi = edge(w, 'min', None), edge(w, 'max', None); tris = []; k = 0
    if lo is not None: lo -= w.get('overlap', 0)  # the hem runs past the last hidden row of skin
    for f, c in enumerate(sizes):
        c = int(c); poly = [(int(fvv[k + j]), int(fuv[k + j])) for j in range(c)]; k += c
        if not keepf[f]: continue
        if lo is not None: poly = clip_poly(poly, lo, True)
        if hi is not None and len(poly) >= 3: poly = clip_poly(poly, hi, False)
        for j in range(1, len(poly) - 1): tris.append([poly[0], poly[j], poly[j + 1]])
    X = np.array(X)
    if w.get('maxGap') and len(X) > n0: X[n0:] = onskin(X[n0:], w.get('minGap', MIN_GAP * 100) / 100, np.inf)  # a cut edge spans the curve of the limb: lift it off the skin
    return emit(name, lbs(X, vw), vw, np.array(uvs), tris, mat)
def pmat(item, kind=None): mm = item['material']; return {'map': tex(mm['diffuse'], kind), 'color': mm['color'], 'alpha': mm['alpha'], 'double': mm['doubleSided']}
eyes = [e for e in cat['eyes'] if e['id'] == cfg.get('eyes', 'brown')][0]
parts.append(proxy(cat['eyeMesh'].replace('high-poly', 'low-poly'), 'Eyes', pmat(eyes, 'eyes')))
for kind, idd, nm in (('eyebrows', cfg.get('brows', 'eyebrow001'), 'Brows'), ('eyelashes', 'eyelashes01', 'Lashes'), ('hair', cfg.get('hair', 'short02'), 'Hair')):
    if not idd: continue
    it = [x for x in cat[kind] if x['id'] == idd][0]; parts.append(proxy(it['file'], nm, pmat(it, kind)))
for w in wear:
    it = item(w['kind'], w['id']); mt = pmat(it, w['kind'])
    if 'tint' in w: mt['tint'] = w['tint']; mt['map'] = tex(it['material']['dye'], w['kind'])  # shading only: the game colours it
    parts.append(proxy(it['file'], w['name'], mt, w))
# UE joint world positions (posed, meters)
def H2(n): return (Hn[n] * SC).tolist()
def T2(n): i = BI[n]; return ((R[n] @ (tail[i] - head[i]) + Hn[n]) * SC).tolist()
J = {'pelvis': H2('spine05'), 'spine_01': H2('spine04'), 'spine_02': H2('spine03'), 'spine_03': H2('spine02'), 'neck_01': (np.array(H2('neck01')) * (1 - cfg.get('neckDrop', 0)) + np.array(H2('spine01')) * cfg.get('neckDrop', 0)).tolist(), 'Head': H2('head')}
for s, sd in (('L', '_l'), ('R', '_r')):
    J['clavicle' + sd] = H2(f'clavicle.{s}'); J['upperarm' + sd] = H2(f'upperarm01.{s}'); J['lowerarm' + sd] = H2(f'lowerarm01.{s}'); J['hand' + sd] = H2(f'wrist.{s}')
    J['thigh' + sd] = H2(f'upperleg01.{s}'); J['calf' + sd] = H2(f'lowerleg01.{s}'); J['foot' + sd] = H2(f'foot.{s}')
    J['ball' + sd] = np.mean([Hn[f'toe{k}-1.{s}'] for k in range(1, 6)], 0).__mul__(SC).tolist()
    for f, nm in zip('12345', ('thumb', 'index', 'middle', 'ring', 'pinky')):
        for seg in '123': J[f'{nm}_0{seg}{sd}'] = H2(f'finger{f}-{seg}.{s}')
json.dump({'parts': parts, 'joints': J}, open(OUT + '.json', 'w'), default=lambda o: o.item())
print('parts', [(p['name'], len(p['pos']), len(p['idx']) // 3) for p in parts]); print('pelvis', J['pelvis'], 'head', J['Head'], 'hand', J['hand_l'], 'foot', J['foot_l'])
