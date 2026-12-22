import numpy as np, torch
from mhr import MHR

ASSETS = '/home/user/lab/mhr/assets'
_rig = np.load(f'{ASSETS}/rig.npz')
NAMES = [n for n, _ in zip(_rig['parameter_names'], range(204))]
JOINTS = list(_rig['joint_names'])
IDX = {n: i for i, n in enumerate(NAMES)}
_models = {}


def model(lod=3):
    if lod not in _models:
        _models[lod] = MHR.from_files(folder=ASSETS, device='cpu', lod=lod)
    return _models[lod]


def body(pose, identity, lod=3):
    m = model(lod)
    p = np.zeros((1, 204), np.float32)
    for k, v in pose.items():
        p[0, IDX[k]] = v
    with torch.no_grad():
        v, s = m(torch.tensor(identity[None], dtype=torch.float32), torch.tensor(p), None)
    return v[0].numpy() / 100, s[0].numpy()


def dominant_joint(lod=3):
    d = np.load(f'{ASSETS}/lod{lod}.npz')
    k = d['skin_weights'].argmax(1)
    return d['skin_indices'][np.arange(len(k)), k]


def faces(lod=3):
    return np.load(f'{ASSETS}/lod{lod}.npz')['faces']
