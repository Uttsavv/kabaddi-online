"""python repertoire.py <folder of CMU .bvh takes> <out folder>: whole takes for the body workbench, on the game's capture skeleton at 30 Hz."""
import json
import sys
import numpy as np
import quat
from retarget import NAMES, load

TAKES = [
    ('Indian dance', '94_02', 0, 28), ('Indian dance 2', '94_08', 0, 23), ('Salsa', '60_01', 0, 18), ('Charleston', '93_03', 0, 4), ('Whirl', '55_01', 0, 15),
    ('Ballet', '05_10', 0, 7), ('Breakdance', '85_12', 0, 26), ('Break flips', '85_14', 0, 20), ('Party moves', '15_04', 40, 75), ('Cartwheel', '49_06', 0, 9), ('Handspring', '90_02', 0, 9),
    ('Run', '16_35', 0, 9), ('Jumping jacks', '13_29', 0, 30), ('Boxing', '14_02', 0, 25), ('Defend', '78_24', 0, 12), ('Range of motion', '93_02', 0, 40), ('Wave', '141_16', 0, 8), ('Stop and start', '131_01', 0, 8),
]


def main(source, out):
    clips, chunks, at = [], [], 0
    for name, take, a, b in TAKES:
        rot, root, _ = load(f'{source}/{take}.bvh')
        rot, root = rot[a * 30:b * 30], root[a * 30:b * 30].copy()
        root[:, [0, 2]] -= root[:, [0, 2]].mean(0)
        q = np.round(quat.norm(rot).reshape(len(rot), -1) * 32767).astype('<i2')
        p = np.round(root * 4000).clip(-32767, 32767).astype('<i2')
        chunks.append(np.concatenate([p, q], 1).tobytes())
        clips.append(dict(name=name, take=take, frames=len(rot), at=at))
        at += len(chunks[-1])
        print(name, take, len(rot))
    open(f'{out}/moves.bin', 'wb').write(b''.join(chunks))
    json.dump(dict(fps=30, joints=NAMES, clips=clips), open(f'{out}/moves.json', 'w'))


main(*sys.argv[1:])
