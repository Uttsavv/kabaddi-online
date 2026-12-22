"""Plain bodies in the poses people watch in, for the shadows they throw."""
import numpy as np
from people import body, faces


both = lambda **k: {f'{s}_{n}': v for n, v in k.items() for s in 'lr'}
CROSS = both(upleg_rz=-1.42, upleg_ry=-.9, upleg_twist=-1.75, knee_bend=2.25)
SIT = both(upleg_rz=-1.45, knee_bend=1.45)
STAND = [{**both(uparm_ry=-.95, elbow_bend=.3)}, {**both(uparm_ry=-.8, uparm_rz=.5, elbow_bend=1.7)}, {'r_uparm_ry': 1.3, 'l_uparm_ry': -.95, 'r_elbow_bend': .5}]


def still(kind):
    out = []
    for i, p in enumerate({0: [CROSS], 1: [SIT], 2: STAND}[kind]):
        v, _ = body({**both(uparm_ry=-.8, uparm_rz=.5, elbow_bend=.8), **p}, np.random.default_rng(i).normal(0, .6, 45).astype(np.float32)); v = v * [1.12, 1, 1.15]; v[:, 1] -= v[:, 1].min(); out.append((v, faces()))
    return out
