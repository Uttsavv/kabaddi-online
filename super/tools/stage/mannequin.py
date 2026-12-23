import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np
from people import body, faces, JOINTS, ASSETS, dominant_joint
OUT = sys.argv[1]
BONES = 'hips spine1 spine2 chest neck head jaw clavL upperArmL upperTwistL foreArmL foreTwistL handL thumb1L thumb2L index1L index2L fingers1L fingers2L clavR upperArmR upperTwistR foreArmR foreTwistR handR thumb1R thumb2R index1R index2R fingers1R fingers2R thighL thighTwistL calfL footL toeL thighR thighTwistR calfR footR toeR'.split()
SRC = {'hips': 'root', 'spine1': 'c_spine0', 'spine2': 'c_spine1', 'chest': 'c_spine3', 'neck': 'c_neck', 'head': 'c_head', 'jaw': 'c_jaw'}
for S, s in (('L', 'l'), ('R', 'r')):
    SRC |= {'clav' + S: s + '_clavicle', 'upperArm' + S: s + '_uparm', 'upperTwist' + S: s + '_uparm_twist2_proc', 'foreArm' + S: s + '_lowarm', 'foreTwist' + S: s + '_lowarm_twist2_proc', 'hand' + S: s + '_wrist',
            'thumb1' + S: s + '_thumb1', 'thumb2' + S: s + '_thumb2', 'index1' + S: s + '_index1', 'index2' + S: s + '_index2', 'fingers1' + S: s + '_middle1', 'fingers2' + S: s + '_middle2',
            'thigh' + S: s + '_upleg', 'thighTwist' + S: s + '_upleg_twist2_proc', 'calf' + S: s + '_lowleg', 'foot' + S: s + '_foot', 'toe' + S: s + '_ball'}
rng = np.random.default_rng(3)
best = min((rng.normal(0, .7, 45).astype(np.float32) for _ in range(60)), key=lambda i: np.ptp(body({}, i)[0][:, 2]))
v, sk = body({'l_uparm_ry': .78, 'r_uparm_ry': .78}, best)
print(sk.shape, sk[:3])
pos = sk[:, :3] / 100
rest = np.array([pos[JOINTS.index(SRC[b])] for b in BONES])
lo = v[:, 1].min(); v[:, 1] -= lo; rest[:, 1] -= lo
parent = np.load(f'{ASSETS}/rig.npz')['joint_parents']; inv = {JOINTS.index(s): i for i, s in enumerate(SRC[b] for b in BONES)}
def mapj(j):
    while j not in inv: j = parent[j] if parent[j] >= 0 else JOINTS.index('root')
    return inv[j]
m = np.array([mapj(j) for j in range(len(JOINTS))])
d = np.load(f'{ASSETS}/lod3.npz'); W = np.zeros((len(v), len(BONES)))
for k in range(8): np.add.at(W, (np.arange(len(v)), m[d['skin_indices'][:, k]]), d['skin_weights'][:, k])
top4 = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, top4, 1); w /= w.sum(1, keepdims=True)
dj = np.array([JOINTS[i] for i in dominant_joint()])
reg = np.zeros(len(v)); spine = np.array([x.startswith('c_spine') or 'clav' in x for x in dj]); up = np.array(['uparm' in x for x in dj]) & (abs(v[:, 0]) < abs(rest[8, 0]) + .15)
reg[(spine | up) | (np.isin(dj, ['root', 'body_world']) & (v[:, 1] > .95))] = 1
reg[(np.array(['upleg' in x for x in dj]) & (v[:, 1] > .60)) | (np.isin(dj, ['root', 'body_world']) & (v[:, 1] <= .95))] = 2
reg[(np.array([x.startswith('c_head') for x in dj])) & (v[:, 1] > v[:, 1].max() - .085)] = 3
reg[(v[:, 1] < .12)] = 4
json.dump({'rest': np.round(rest, 4).ravel().tolist(), 'pos': np.round(v, 4).ravel().tolist(), 'idx': faces().ravel().tolist(), 'si': top4.ravel().tolist(), 'sw': np.round(w, 3).ravel().tolist(), 'reg': reg.astype(int).tolist()}, open(OUT, 'w'))
print(dict(zip(BONES, np.round(rest, 2).tolist())))
