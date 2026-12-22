import re
import numpy as np
import quat


def load(path):
    with open(path) as f:
        text = f.read()
    head, motion = text.split('MOTION', 1)
    names, parents, offsets, orders, stack = [], [], [], [], []
    end = False
    for line in head.splitlines():
        w = line.split()
        if not w:
            continue
        if w[0] in ('ROOT', 'JOINT'):
            parents.append(stack[-1] if stack else -1)
            names.append(w[1])
            stack.append(len(names) - 1)
            end = False
        elif w[0] == 'End':
            stack.append(-2)
            end = True
        elif w[0] == '}':
            stack.pop()
            end = False
        elif w[0] == 'OFFSET' and not end:
            offsets.append([float(x) for x in w[1:4]])
        elif w[0] == 'CHANNELS':
            orders.append(w[2:])
    lines = motion.strip().split('\n')
    n = int(re.search(r'\d+', lines[0])[0])
    dt = float(lines[1].split(':')[1])
    data = np.fromstring(' '.join(lines[2:2 + n]), sep=' ')
    data = data.reshape(-1, sum(len(o) for o in orders))
    rot = np.zeros((len(data), len(names), 4))
    root, c = None, 0
    for j, order in enumerate(orders):
        q = np.broadcast_to(np.array([0, 0, 0, 1.0]), (len(data), 4))
        for ch in order:
            if ch.endswith('position'):
                root = np.zeros((len(data), 3)) if root is None else root
                root[:, 'XYZ'.index(ch[0])] = data[:, c]
            else:
                q = quat.mul(q, quat.axis(np.eye(3)['XYZ'.index(ch[0])], np.radians(data[:, c])))
            c += 1
        rot[:, j] = q
    return names, parents, np.array(offsets), rot, root, round(1 / dt)


def fk(parents, offsets, rot, root):
    g, p = np.zeros_like(rot), np.zeros(rot.shape[:2] + (3,))
    for j, par in enumerate(parents):
        if par < 0:
            g[:, j], p[:, j] = rot[:, j], root
        else:
            g[:, j] = quat.mul(g[:, par], rot[:, j])
            p[:, j] = p[:, par] + quat.rot(g[:, par], offsets[j])
    return g, p
