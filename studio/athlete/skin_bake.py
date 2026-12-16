# Bake a skin texture for the MHR body from the MakeHuman skin (CC0): every texel of the MHR body
# finds the same spot on the MakeHuman body (both on the game's T, matched bone by bone) and takes
# its colour. MHR ships no textures; this gives it real skin, face and nails.
import json, sys
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

cfg = json.loads(sys.argv[1])
A = json.load(open(cfg['mhr'])); B = json.load(open(cfg['mh']))
a = A['parts'][0]; b = next((p for p in B['parts'] if p['name'] == 'BodyRest'), B['parts'][0])  # the whole skin, if the build has a kit on it
R = cfg.get('size', 1024)
# uv as the game reads it: assemble.js flips v, so the image row from the top is 1 - v
flip = lambda u: np.stack([u[:, 0], 1 - u[:, 1]], 1)
PA, UA, IA = np.array(a['pos']), flip(np.array(a['uv'])), np.array(a['idx']).reshape(-1, 3)
PB, UB, IB = np.array(b['pos']), flip(np.array(b['uv'])), np.array(b['idx']).reshape(-1, 3)
JA, JB = A['joints'], B['joints']
CHILD = {'pelvis': 'spine_01', 'spine_01': 'spine_02', 'spine_02': 'spine_03', 'spine_03': 'neck_01', 'neck_01': 'Head'}
for s in 'lr':
    CHILD.update({f'clavicle_{s}': f'upperarm_{s}', f'upperarm_{s}': f'lowerarm_{s}', f'lowerarm_{s}': f'hand_{s}', f'hand_{s}': f'middle_01_{s}',
                  f'thigh_{s}': f'calf_{s}', f'calf_{s}': f'foot_{s}', f'foot_{s}': f'ball_{s}'})
    for f in ('thumb', 'index', 'middle', 'ring', 'pinky'): CHILD.update({f'{f}_01_{s}': f'{f}_02_{s}', f'{f}_02_{s}': f'{f}_03_{s}'})


def carry(v, bone):  # a point near bone on the MHR body -> the same place on the MakeHuman body
    if bone not in JB: bone = 'Head'
    j0, k0 = np.array(JA[bone]), np.array(JB[bone])
    c = CHILD.get(bone)
    if not c or c not in JB:
        sc = (JB['Head'][1] - JB['neck_01'][1]) / (JA['Head'][1] - JA['neck_01'][1]) if bone == 'Head' else 1.0
        return k0 + (v - j0) * sc
    ax, bx = np.array(JA[c]) - j0, np.array(JB[c]) - k0
    t = (v - j0) @ ax / (ax @ ax)
    return k0 + t[:, None] * bx + (v - j0 - t[:, None] * ax)


W = np.zeros((len(PA), 3))
for k in range(4):
    names = [si[k] for si in a['si']]; w = np.array([sw[k] for sw in a['sw']])
    for n in set(names):
        m = np.array([x == n for x in names]) & (w > 0)
        if m.any(): W[m] += w[m, None] * carry(PA[m], n)
# the face comes from MakeHuman; the rest of the body is one even skin tone (the MakeHuman body
# texture is a patchwork of tones that only reads under clothes)
HEADW = np.zeros(len(PA))
for k in range(4): HEADW += np.array([sw[k] if si[k] == 'Head' else 0 for si, sw in zip(a['si'], a['sw'])])
Q = W


def closest(P, V, T, k=12):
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
    return bt, bw, np.sqrt(best)


# rasterize the MHR body in its UV space: each texel's carried point
tex_pt = np.zeros((R, R, 3)); tex_on = np.zeros((R, R), bool); tex_h = np.zeros((R, R)); tex_n = np.zeros((R, R, 3))
UVp = UA * (R - 1)  # (column, row from the top)
for f in IA:
    u = UVp[f]; lo = np.floor(u.min(0)).astype(int); hi = np.ceil(u.max(0)).astype(int)
    xs, ys = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1)); pts = np.stack([xs.ravel(), ys.ravel()], 1).astype(float)
    m = np.array([[u[1, 0] - u[0, 0], u[2, 0] - u[0, 0]], [u[1, 1] - u[0, 1], u[2, 1] - u[0, 1]]])
    if abs(np.linalg.det(m)) < 1e-12: continue
    l = np.linalg.solve(m, (pts - u[0]).T).T; bc = np.stack([1 - l.sum(1), l[:, 0], l[:, 1]], 1)
    ok = (bc > -0.02).all(1) & (pts[:, 0] >= 0) & (pts[:, 0] < R) & (pts[:, 1] >= 0) & (pts[:, 1] < R)
    px = pts[ok].astype(int); tex_pt[px[:, 1], px[:, 0]] = bc[ok] @ Q[f]; tex_on[px[:, 1], px[:, 0]] = True; tex_h[px[:, 1], px[:, 0]] = bc[ok] @ HEADW[f]; tex_n[px[:, 1], px[:, 0]] = bc[ok] @ PA[f]
iy, ix = np.nonzero(tex_on)
tri, bw, dist = closest(tex_pt[iy, ix], PB, IB)
uv = (UB[IB[tri]] * bw[:, :, None]).sum(1)
img = np.asarray(Image.open(b['mat']['map']).convert('RGB')).astype(np.float32)
H, Wd = img.shape[:2]
x = np.clip(uv[:, 0] * (Wd - 1), 0, Wd - 1); y = np.clip(uv[:, 1] * (H - 1), 0, H - 1)
x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int); x1, y1 = np.minimum(x0 + 1, Wd - 1), np.minimum(y0 + 1, H - 1); fx, fy = (x - x0)[:, None], (y - y0)[:, None]
col = (img[y0, x0] * (1 - fx) * (1 - fy) + img[y0, x1] * fx * (1 - fy) + img[y1, x0] * (1 - fx) * fy + img[y1, x1] * fx * fy)
face = np.clip((tex_h[iy, ix] - 0.5) / 0.4, 0, 1)
fronty = tex_n[iy, ix]; front = np.clip((fronty[:, 2] - np.array(JA['Head'])[2] + 0.01) / 0.05, 0, 1)  # the face, not the scalp or the back of the head
k = (face * front)[:, None]
base = np.median(col[(k[:, 0] > 0.95) & (col.sum(1) > 300)], 0)  # cheek tone
rng = np.random.default_rng(7); grain = 1 + 0.035 * rng.standard_normal((len(iy), 1))
eye_y = np.mean([e[1] for e in A['eyes'].values()]); P3 = tex_n[iy, ix]
k = k * np.clip((eye_y + 0.04 - P3[:, 1:2]) / 0.02, 0, 1)  # up to the hairline: the scalp stays plain skin under the hair
# brows, eyes, nose and lips only: the carried cheeks and jaw land on MakeHuman's seams and stubble
ell = np.hypot(P3[:, 0:1] / 0.05, (P3[:, 1:2] - eye_y + 0.025) / 0.06)
k = k * np.clip((1.15 - ell) / 0.3, 0, 1)
# keep the face's features (brows, lips, lids) and drop its blotches: high-pass it onto the even tone
from PIL import ImageFilter
F = np.tile(base, (R, R, 1)).astype(np.float32); F[iy, ix] = k * col + (1 - k) * base
blur = np.asarray(Image.fromarray(np.clip(F, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(R / 48))).astype(np.float32)
col = base * grain + k * np.clip(F[iy, ix] - blur[iy, ix], -40, 25)  # features, not hard lines
# eyes: MHR's eye openings are closed surfaces; paint the open eye on them (almond, iris, pupil, lash line)
for c in A['eyes'].values():
    d = P3 - np.array(c); front = (d[:, 2] > 0.008) & (np.linalg.norm(d, axis=1) < 0.02)
    ex, ey = d[:, 0] / 0.0125, d[:, 1] / 0.0055 + 0.15
    alm = ex ** 2 + ey ** 2  # inside the aperture < 1
    ir = np.hypot(d[:, 0], d[:, 1] + 0.0008)
    eye = front & (alm < 1)
    col[eye] = np.where(ir[eye, None] < 0.0022, [14, 11, 10], np.where(ir[eye, None] < 0.0056, [82, 55, 36], [226, 218, 208]))
    lash = front & (alm >= 1) & (alm < 1.35) & (d[:, 1] > -0.002)
    col[lash] = col[lash] * 0.45
if cfg.get('surface'):
    np.savez(cfg['surface'], points=P3, color=col, row=iy, column=ix, size=R)
    sys.exit()
out = np.zeros((R, R, 3), np.float32); out[iy, ix] = col
print('skin bake: texels', len(iy), 'mean carry distance (mm)', round(float(dist.mean() * 1000), 1), 'p95', round(float(np.percentile(dist, 95) * 1000), 1))
# fill the gutters between UV islands so mipmaps don't bleed black into the seams
filled = tex_on.copy()
for _ in range(R // 32):
    acc = np.zeros_like(out); cnt = np.zeros((R, R))
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        sh = np.roll(np.roll(filled, dy, 0), dx, 1); acc += np.roll(np.roll(out, dy, 0), dx, 1) * sh[..., None]; cnt += sh
    grow = ~filled & (cnt > 0); out[grow] = acc[grow] / cnt[grow][:, None]; filled |= grow
Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).save(cfg['out'], quality=92)
