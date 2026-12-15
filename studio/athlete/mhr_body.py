# Build the MHR athlete body (Meta Momentum Human Rig, Apache-2.0) on the game's rig: posed to the
# rig's T, weights mapped onto its bones, and MHR's pose correctives baked into morph targets that
# the game drives from joint angles (raid/src/correctives.js).
import json, struct, sys
import numpy as np, torch
from mhr._model import MHR

cfg = json.loads(sys.argv[1])
torch.set_grad_enabled(False)
m = MHR.from_files(folder=cfg['assets'], lod=cfg['lod'], device='cpu')
C = m.character_torch
JN = C.skeleton.joint_names; PN = C.parameter_transform.parameter_names
JI = {n: i for i, n in enumerate(JN)}; NP = 204
IDENT = torch.tensor([cfg['identity'] + [0.0] * (45 - len(cfg['identity']))], dtype=torch.float32)
P0 = torch.zeros(1, NP)  # skeleton proportions (scale_* params); poses are fitted on top
for k, v in cfg.get('scale', {}).items(): P0[0, PN.index(k)] = v


def glb_json(path):
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; return json.loads(b[20:20 + n])


def quat_mat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def rig_rest(path):  # world positions and parents of the game rig's bones at rest
    j = glb_json(path); N = j['nodes']; par = {c: i for i, n in enumerate(N) for c in n.get('children', [])}
    def M(i):
        n = N[i]; t = np.eye(4); t[:3, :3] = quat_mat(n.get('rotation', [0, 0, 0, 1])) * np.array(n.get('scale', [1, 1, 1])); t[:3, 3] = n.get('translation', [0, 0, 0])
        return M(par[i]) @ t if i in par else t
    bones = j['skins'][0]['joints']
    return {N[i]['name']: M(i)[:3, 3] for i in bones}, {N[i]['name']: N[par[i]]['name'] for i in bones if i in par}


# game bone -> the MHR joint at the same place
AT = {'pelvis': 'root', 'spine_01': 'c_spine1', 'spine_02': 'c_spine2', 'spine_03': 'c_spine3', 'neck_01': 'c_neck', 'Head': 'c_head'}
for s in 'lr':
    AT.update({f'clavicle_{s}': f'{s}_clavicle', f'upperarm_{s}': f'{s}_uparm', f'lowerarm_{s}': f'{s}_lowarm', f'hand_{s}': f'{s}_wrist',
               f'thigh_{s}': f'{s}_upleg', f'calf_{s}': f'{s}_lowleg', f'foot_{s}': f'{s}_foot', f'ball_{s}': f'{s}_ball'})
    for f in ('index', 'middle', 'ring', 'pinky', 'thumb'):
        for k in range(1, 4): AT[f'{f}_0{k}_{s}'] = f'{s}_{f}{k}'
        AT[f'{f}_04_leaf_{s}'] = f'{s}_{f}_null'


LIMB = {'upleg': 'thigh', 'lowleg': 'calf', 'foot': 'foot', 'talocrural': 'foot', 'subtalar': 'foot', 'transversetarsal': 'foot', 'ball': 'ball',
        'clavicle': 'clavicle', 'uparm': 'upperarm', 'lowarm': 'lowerarm', 'wrist_twist': 'lowerarm', 'wrist': 'hand', 'pinky0': 'hand', 'thumb0': 'thumb_01'}
TRUNK = {'body_world': 'pelvis', 'root': 'pelvis', 'c_spine0': 'pelvis', 'c_spine1': 'spine_01', 'c_spine2': 'spine_02', 'c_spine3': 'spine_03',
         'c_neck': 'neck_01', 'c_neck_twist0_proc': 'neck_01', 'c_neck_twist1_proc': 'neck_01'}


def owner(j):  # the game bone that carries MHR joint j's skin weights
    if j[:2] not in ('l_', 'r_'): return TRUNK.get(j, 'Head')
    side, base = j[0], j[2:]
    if base.endswith('_proc'): base = base.split('_twist')[0]  # twist helpers ride with their limb bone
    if base in LIMB: return f'{LIMB[base]}_{side}'
    if base.startswith('eye'): return 'Head'
    f = base.rstrip('0123456789_nul')
    k = base[len(f):]
    if f == 'thumb': return f"thumb_0{min(3, int(k))}_{side}" if k != '_null' else f'thumb_03_{side}'
    return f"{f}_0{3 if k == '_null' else int(k)}_{side}"


def forward(p, corr=True):
    pad = torch.zeros(1, 117)
    jp = C.model_parameters_to_joint_parameters(torch.cat([p, pad], 1))
    sk = C.joint_parameters_to_skeleton_state(jp)
    rest = C.blend_shape.forward(torch.cat([IDENT, torch.zeros(1, 72)], 1))
    cv = m.pose_correctives_model.forward(joint_parameters=jp) if corr else torch.zeros_like(rest)
    v = C.skin_points(skel_state=sk, rest_vertex_positions=rest + cv)
    return v[0], sk[0], cv[0]


# ---- pose MHR into the rig's T: match every bone's direction
REST, PARENT = rig_rest(cfg['rig'])
# only the limbs: a clip's rotation means the same thing only if the limb lies along the rig's bone. The
# trunk keeps MHR's own posture (the rig moves trunk bones to MHR's joints, whatever their direction).
LIMBS = ('lowerarm', 'hand', 'index', 'middle', 'ring', 'pinky', 'thumb', 'calf', 'foot')  # not 'ball': the foot keeps its own flat sole
pairs = [(PARENT[b], b) for b in AT if b.startswith(LIMBS) and PARENT.get(b) in AT]
WEIGHT = lambda b: 3.0 if b.split('_')[0] in ('calf', 'foot', 'lowerarm', 'hand', 'upperarm', 'spine', 'neck', 'Head') else 1.0
free = [i for i in range(NP) if PN[i][:2] in ('l_', 'r_')]
free = [i for i in free if i < PN.index('spine_length_flexible')]
x = torch.zeros(len(free), requires_grad=True)
REG = torch.tensor([0.5 if 'clavicle' in PN[i] else 0.01 for i in free])  # raise the arm at the shoulder, not by shrugging
with torch.enable_grad():
    opt = torch.optim.Adam([x], lr=0.03)
    tgt = {(a, b): torch.tensor((REST[b] - REST[a]) / np.linalg.norm(REST[b] - REST[a]), dtype=torch.float32) for a, b in pairs}
    for it in range(cfg.get('fitIters', 600)):
        opt.zero_grad()
        p = P0.index_put((torch.zeros(len(free), dtype=torch.long), torch.tensor(free)), x)
        jp = C.model_parameters_to_joint_parameters(torch.cat([p, torch.zeros(1, 117)], 1))
        s = C.joint_parameters_to_skeleton_state(jp)[0, :, :3]
        L = (REG * x ** 2).sum()  # the smallest change that reaches the T: no big rotations cancelling out
        for (a, b), t in tgt.items():
            v = s[JI[AT[b]]] - s[JI[AT[a]]]; L = L + WEIGHT(b) * (1 - (v / v.norm() * t).sum())
        L.backward(); opt.step()
P_T = P0.index_put((torch.zeros(len(free), dtype=torch.long), torch.tensor(free)), x.detach())
_s = C.joint_parameters_to_skeleton_state(C.model_parameters_to_joint_parameters(torch.cat([P_T, torch.zeros(1, 117)], 1)))[0, :, :3].numpy()
off = sorted(((float(np.degrees(np.arccos(np.clip((_s[JI[AT[b]]] - _s[JI[AT[a]]]) @ t.numpy() / np.linalg.norm(_s[JI[AT[b]]] - _s[JI[AT[a]]]), -1, 1)))), b) for (a, b), t in tgt.items()), reverse=True)
print('T fit: worst bones (deg)', [(b, round(e)) for e, b in off[:6]])

V_T, S_T, CV_T = forward(P_T)
JPOS = S_T[:, :3].numpy() / 100


# ---- what the game measures: joint angles from bone positions (same code in raid/src/correctives.js)
def unit(v): return v / (np.linalg.norm(v) + 1e-12)


def frames(J):  # J: game bone -> position
    lat = unit(J['thigh_l'] - J['thigh_r']); up = J['spine_01'] - J['pelvis']; up = unit(up - lat * (up @ lat)); hip = (lat, up, np.cross(lat, up))
    lat2 = unit(J['clavicle_l'] - J['clavicle_r']); up2 = J['neck_01'] - J['spine_03']; up2 = unit(up2 - lat2 * (up2 @ lat2)); chest = (lat2, up2, np.cross(lat2, up2))
    return hip, chest


def angle(a, b): return float(np.degrees(np.arccos(np.clip(unit(a) @ unit(b), -1, 1))))


def features(J):
    hip, chest = frames(J); f = {}
    for s, sg in (('l', 1), ('r', -1)):
        f['knee_' + s] = angle(J['calf_' + s] - J['thigh_' + s], J['foot_' + s] - J['calf_' + s])
        f['elbow_' + s] = angle(J['lowerarm_' + s] - J['upperarm_' + s], J['hand_' + s] - J['lowerarm_' + s])
        d = unit(J['calf_' + s] - J['thigh_' + s]); lat, up, fw = hip
        f['hipflex_' + s] = float(np.degrees(np.arctan2(d @ fw, -(d @ up))))
        f['hipabd_' + s] = float(np.degrees(np.arctan2(sg * (d @ lat), -(d @ up))))
        d = unit(J['lowerarm_' + s] - J['upperarm_' + s]); lat, up, fw = chest
        f['armdown_' + s] = float(np.degrees(np.arctan2(-(d @ up), sg * (d @ lat))))  # 0 at T, 90 arm by the side
        f['armfwd_' + s] = float(np.degrees(np.arctan2(d @ fw, sg * (d @ lat))))      # 0 at T, 90 arm straight ahead
    return f


# the pelvis bone sits where the clips expect it: on the hip axis, offset as on the rig they were authored on
PELVIS_OFF = REST['pelvis'] - (REST['thigh_l'] + REST['thigh_r']) / 2


def with_pelvis(J):
    J['pelvis'] = (np.asarray(J['thigh_l']) + np.asarray(J['thigh_r'])) / 2 + PELVIS_OFF; return J


def game_joints(S): return with_pelvis({b: S[JI[j], :3].numpy() / 100 for b, j in AT.items()})


F_T = features(game_joints(S_T))

# ---- skin weights onto the game's bones
lod = np.load(f"{cfg['assets']}/lod{cfg['lod']}.npz")
SI, SW = lod['skin_indices'], lod['skin_weights']
NV = SI.shape[0]
bonew = []
for v in range(NV):
    acc = {}
    for j, w in zip(SI[v], SW[v]):
        if w > 0: b = owner(JN[j]); acc[b] = acc.get(b, 0) + float(w)
    top = sorted(acc.items(), key=lambda t: -t[1])[:4]; tot = sum(w for _, w in top)
    bonew.append([(b, w / tot) for b, w in top] + [('pelvis', 0.0)] * (4 - len(top)))

# ---- correctives: each driver pose's corrective offsets, carried from MHR's rest into the bind pose
q = S_T[:, 3:7].numpy()  # joint world rotations (x, y, z, w) at the bind pose
_, S0, _ = forward(P0, corr=False); q0 = S0[:, 3:7].numpy()
Rj = np.stack([quat_mat(a) @ quat_mat(b).T for a, b in zip(q, q0)])
Rv = np.einsum('vk,vkij->vij', SW, Rj[SI])  # blended per vertex


FACES = np.asarray(m.faces)


def normals(X):
    fn = np.cross(X[FACES[:, 1]] - X[FACES[:, 0]], X[FACES[:, 2]] - X[FACES[:, 0]]); n = np.zeros_like(X)
    for k in range(3): np.add.at(n, FACES[:, k], fn)
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)


def morph(P):
    _, S, cv = forward(P)
    return np.einsum('vij,vj->vi', Rv, (cv - CV_T).numpy()) / 100, features(game_joints(S))


def param(P, **kw):
    P = P.clone()
    for k, v in kw.items(): P[0, PN.index(k)] += v
    return P


def aim(P, s, drv, deg):  # pose one upper arm to a direction in the chest frame (driver armdown / armfwd)
    sg = 1 if s == 'l' else -1; t = np.radians(deg)
    _, chest = frames(game_joints(forward(P, corr=False)[1])); lat, up, fw = (torch.tensor(v, dtype=torch.float32) for v in chest)
    want = sg * lat * np.cos(t) + (-up if drv == 'armdown' else fw) * np.sin(t)
    ix = [PN.index(f'{s}_uparm_ry'), PN.index(f'{s}_uparm_rz')]
    y = torch.zeros(2, requires_grad=True)
    with torch.enable_grad():
        o = torch.optim.Adam([y], lr=0.05)
        for _ in range(150):
            o.zero_grad(); Q = P.clone(); Q[0, ix] = Q[0, ix] + y
            jp = C.model_parameters_to_joint_parameters(torch.cat([Q, torch.zeros(1, 117)], 1)); sk = C.joint_parameters_to_skeleton_state(jp)[0, :, :3]
            d = sk[JI[f'{s}_lowarm']] - sk[JI[f'{s}_uparm']]; L = 1 - (d / d.norm() * want).sum(); L.backward(); o.step()
    Q = P.clone(); Q[0, ix] = Q[0, ix] + y.detach(); return Q


morphs = []  # (name, driver, key angle, deltas)
for s in 'lr':
    for d, how, sign, keys in cfg['drivers']:
        drv = f'{d}_{s}'
        for k in keys:
            P = aim(P_T, s, d, k) if how == 'aim' else param(P_T, **{f'{s}_{how}': sign * k})
            D, F = morph(P)
            morphs.append((f'{drv}_{len([x for x in morphs if x[1] == drv])}', drv, F[drv] - F_T[drv], D))
            print('morph', morphs[-1][0], round(morphs[-1][2], 1), 'max', round(float(np.abs(D).max()), 4))


# ---- refine the morphs on the poses the game plays: fit MHR to sampled clip frames (bone rotations),
# take MHR's correctives there, and solve for the morphs that, mixed by the game's driver weights,
# reproduce them best. Single-joint shapes stack badly where joints act together (a crouch bends hip
# and knee at once); this solves for the stack.
def key_weights(keys, x):  # same as keyWeights() in raid/src/correctives.js
    out = {n: 0.0 for n, _ in keys}
    side = sorted([(n, k) for n, k in keys if k != 0 and np.sign(k) == np.sign(x)], key=lambda t: abs(t[1])); ax = abs(x)
    for i, (n, k) in enumerate(side):
        k = abs(k); prev = abs(side[i - 1][1]) if i else 0.0
        if ax <= k: out[n] = (ax - prev) / (k - prev); out.update({side[i - 1][0]: 1 - out[n]} if i else {}); break
        if i + 1 == len(side): out[n] = 1.0
    return out


DRIVERS = {}
for n, drv, a, _ in morphs: DRIVERS.setdefault(drv, []).append((n, round(a, 2)))
MI = {n: i for i, (n, *_) in enumerate(morphs)}


def weights(F):
    w = np.zeros(len(morphs))
    for drv, keys in DRIVERS.items():
        for n, x in key_weights(keys, F[drv] - F_T[drv]).items(): w[MI[n]] = x
    return w


ROT = {**{b: AT[b] for b in ('pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head')},
       **{f'{b}_{s}': f'{s}_{j}' for s in 'lr' for b, j in (('clavicle', 'clavicle'), ('upperarm', 'uparm'), ('lowerarm', 'lowarm'), ('hand', 'wrist'),
                                                              ('thigh', 'upleg'), ('calf', 'lowleg'), ('foot', 'transversetarsal'), ('ball', 'ball'))}}


def qmul(a, b):
    ax, ay, az, aw = a.unbind(-1); bx, by, bz, bw = b.unbind(-1)
    return torch.stack([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz], -1)


def fit_poses(Qg, names):
    S = Qg.shape[0]; jix = torch.tensor([JI[ROT[n]] for n in names])
    qTi = S_T[jix, 3:7] * torch.tensor([-1.0, -1.0, -1.0, 1.0])
    pose = [i for i in range(PN.index('spine_length_flexible')) if not PN[i].startswith('root_t') and not any(f in PN[i] for f in ('thumb', 'index', 'middle', 'ring', 'pinky'))]
    y = torch.zeros(S, len(pose), requires_grad=True)
    def full(y): return P_T.expand(S, -1).index_put((torch.arange(S)[:, None].expand(-1, len(pose)), torch.tensor(pose)[None].expand(S, -1)), P_T[0, pose] + y)
    with torch.enable_grad():
        o = torch.optim.Adam([y], lr=0.05)
        for it in range(cfg.get('poseIters', 300)):
            o.zero_grad(); jp = C.model_parameters_to_joint_parameters(torch.cat([full(y), torch.zeros(S, 117)], 1))
            q = C.joint_parameters_to_skeleton_state(jp)[:, jix, 3:7]
            dq = qmul(q, qTi.expand(S, -1, -1)); L = (1 - (dq * Qg).sum(-1).abs()).sum() + 1e-3 * (y ** 2).sum(); L.backward(); o.step()
    print('pose fit: mean rotation error (deg)', round(float(np.degrees(2 * np.arccos(np.clip((dq * Qg).sum(-1).abs().detach().numpy(), 0, 1))).mean()), 1))
    return full(y.detach())


if cfg.get('poses'):
    PS = json.load(open(cfg['poses'])); Qg = torch.tensor([s['q'] for s in PS['samples']], dtype=torch.float32)
    PP = fit_poses(Qg, PS['names'])
    Y, Wt = [], []
    for i in range(0, PP.shape[0], 32):
        for P in PP[i:i + 32]:
            D, F = morph(P[None]); Y.append(D); Wt.append(weights(F))
    for n, _, _, D in morphs: Y.append(D); Wt.append(np.eye(len(morphs))[MI[n]])  # the single-joint shapes stay exact
    Y = np.stack(Y).reshape(len(Y), -1); Wt = np.stack(Wt); M0 = np.stack([D for *_, D in morphs]).reshape(len(morphs), -1)
    # a morph only moves the skin its joint's bones carry
    REGION = {'knee': ('thigh', 'calf', 'foot'), 'elbow': ('upperarm', 'lowerarm', 'hand'), 'hipflex': ('thigh', 'calf', '@pelvis', '@spine_01', '@spine_02'),
              'hipabd': ('thigh', '@pelvis', '@spine_01'), 'armdown': ('clavicle', 'upperarm', 'lowerarm', '@spine_02', '@spine_03', '@neck_01'),
              'armfwd': ('clavicle', 'upperarm', 'lowerarm', '@spine_02', '@spine_03', '@neck_01')}
    def bones_of(drv): d, s = drv.rsplit('_', 1); return {b[1:] if b[0] == '@' else f'{b}_{s}' for b in REGION[d]}
    allow = np.array([[any(w > 0.01 and b in bones_of(drv) for b, w in bonew[v]) for (_, drv, _, _) in morphs] for v in range(NV)])
    lam = cfg.get('ridge', 2.0); M = np.zeros_like(M0)
    Yv = Y.reshape(len(Y), NV, 3); M0v = M0.reshape(len(morphs), NV, 3); Mv = M.reshape(len(morphs), NV, 3)
    groups = {}
    for v in range(NV): groups.setdefault(allow[v].tobytes(), []).append(v)
    for g, vs in groups.items():
        k = np.frombuffer(g, dtype=bool)
        if not k.any(): continue
        W = Wt[:, k]; A = W.T @ W + lam * np.eye(k.sum()); B = W.T @ Yv[:, vs].reshape(len(Y), -1) + lam * M0v[k][:, vs].reshape(k.sum(), -1)
        Mv[np.ix_(k, vs)] = np.linalg.solve(A, B).reshape(k.sum(), len(vs), 3)
    def err(Mx): return float(np.abs(Wt @ Mx.reshape(len(morphs), -1) - Y).reshape(len(Y), NV, 3).max(-1).mean() * 1000)
    print(f'correctives on {len(Y)} poses, mean error (mm): none {err(np.zeros_like(M0)):.2f}, single-joint {err(M0):.2f}, solved {err(M):.2f}')
    morphs = [(n, drv, a, Mv[i]) for i, (n, drv, a, _) in enumerate(morphs)]


# ---- body part (vertices split where the UVs have seams)
def small(D, eps): return np.where(np.abs(D).max(1, keepdims=True) < eps, 0, D)  # exact zeros store sparse


faces = lod['faces']; tf = lod['texcoord_faces']; tc = lod['texcoords']
key = {}; idx = []
for f in range(len(faces)):
    for c in range(3):
        kk = (int(faces[f, c]), int(tf[f, c]))
        if kk not in key: key[kk] = len(key)
        idx.append(key[kk])
src = np.array([k[0] for k in key]); uvi = np.array([k[1] for k in key])
pos0 = V_T.numpy() / 100; N_T = normals(pos0); pos = pos0[src]
part = {'name': cfg.get('bodyName', 'Body'), 'pos': pos.round(5).tolist(), 'uv': [[float(tc[u, 0]), float(1 - tc[u, 1])] for u in uvi],
        'si': [[b for b, _ in bonew[v]] for v in src], 'sw': [[round(w, 5) for _, w in bonew[v]] for v in src], 'idx': idx,
        'mat': {'map': cfg.get('skinMap', ''), 'color': cfg.get('skinColor', '#c99a78')},
        'nrm': N_T[src].round(4).tolist(),
        'morphs': [{'name': n, 'pos': small(D, 2e-4)[src].round(5).tolist(), 'nrm': small(normals(pos0 + D) - N_T, 0.01)[src].round(4).tolist()} for n, _, _, D in morphs],
        'drivers': {}}
for n, drv, a, _ in morphs: part['drivers'].setdefault(drv, []).append([n, round(a, 2)])
J = with_pelvis({b: JPOS[JI[j]].copy() for b, j in AT.items()})
# the T fit leaves arms and legs a degree or two off the rig's bones; put each joint exactly along them
# (MHR's own lengths), so a clip's elbow or knee bend stays in the plane it was authored in
def below(b): return [c for c in J if PARENT.get(c) == b] + [d for c in J if PARENT.get(c) == b for d in below(c)]
snap = 0.0
for s in 'lr':
    for a, b in ((f'upperarm_{s}', f'lowerarm_{s}'), (f'lowerarm_{s}', f'hand_{s}'), (f'thigh_{s}', f'calf_{s}'), (f'calf_{s}', f'foot_{s}')):
        d = REST[b] - REST[a]; new = J[a] + np.linalg.norm(J[b] - J[a]) * d / np.linalg.norm(d); mv = new - J[b]
        for c in [b] + below(b): J[c] = J[c] + mv
        snap = max(snap, float(np.linalg.norm(mv)))
print('limb joints snapped onto the rig (max mm)', round(snap * 1000, 1))
J = {b: np.asarray(v).tolist() for b, v in J.items()}
EYES = {s: JPOS[JI[f'{s}_eye']].tolist() for s in 'lr'}
json.dump({'parts': [part], 'joints': J, 'eyes': EYES}, open(cfg['out'] + '.json', 'w'))
print('verts', len(pos), 'tris', len(idx) // 3, 'morphs', len(morphs))
