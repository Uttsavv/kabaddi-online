"""build.py [out] : captured takes -> super/assets/motion.bin"""
import csv
import json
import os
import sys
from multiprocessing import Pool
import numpy as np
from scipy.ndimage import gaussian_filter1d
import clips
import quat
import retarget as rt

I = rt.IDX
FPS = rt.FPS


def pad_smooth(x, sigma):
    n = int(sigma * 4) + 1
    k = min(4, len(x) - 1)
    a = x[0] + (x[0] - x[k]) / k * np.arange(n, 0, -1).reshape(-1, *[1] * (x.ndim - 1))
    b = x[-1] + (x[-1] - x[-1 - k]) / k * np.arange(1, n + 1).reshape(-1, *[1] * (x.ndim - 1))
    return gaussian_filter1d(np.concatenate([a, x, b]), sigma, axis=0)[n:-n]


def facing(g):
    f = quat.rot(g[:, I['hips']], [0, 0, 1.0]) + quat.rot(g[:, I['chest']], [0, 0, 1.0])
    return np.unwrap(np.arctan2(f[:, 0], f[:, 2]))


def rooted(rot, hips, theta, origin):
    """Hips expressed in the moving root frame."""
    q = quat.axis([0, 1.0, 0], -theta)
    local = hips.copy()
    local[:, [0, 2]] -= origin
    rot = rot.copy()
    rot[:, 0] = quat.mul(q, rot[:, 0])
    return rot, quat.rot(q, local)


def pack(rot, hips, origin, theta, con):
    rot = np.stack([quat.unroll(quat.norm(rot[:, j])) for j in range(rot.shape[1])], 1)
    rot = np.where(rot[..., 3:] < 0, -rot, rot)
    big = np.argmax(np.abs(rot), -1)
    sign = np.sign(np.take_along_axis(rot, big[..., None], -1))
    rot = rot * sign
    keep = np.array([[1, 2, 3], [0, 2, 3], [0, 1, 3], [0, 1, 2]])[big]
    three = np.take_along_axis(rot, keep, -1)
    q = np.round(three * np.sqrt(2) * 16383).astype(int) + 16384
    q = np.clip(q, 0, 32767)
    q[..., 0] |= (big & 1) << 15
    q[..., 1] |= (big >> 1) << 15
    out = np.zeros((len(rot), 73), np.uint16)
    out[:, :66] = q.reshape(len(rot), 66)
    out[:, 66:69] = np.round(hips * 8000).astype(np.int16).view(np.uint16)
    out[:, 69:71] = np.round((origin - origin[0]) * 1000).astype(np.int16).view(np.uint16)
    out[:, 71] = np.round(((theta + np.pi) % (2 * np.pi)) / (2 * np.pi) * 65535).astype(np.uint16)
    out[:, 72] = con[:, 0] | (con[:, 1] << 1)
    return out


def cuts(style, kind):
    with open(f'{rt.LAB}/style/x/100STYLE/Frame_Cuts.csv') as f:
        for row in csv.DictReader(f):
            if row['STYLE_NAME'] == style:
                return int(row[f'{kind}_START']) // 2, int(row[f'{kind}_STOP']) // 2
    raise KeyError(style)


def locomotion(spec):
    take, a, b, group = spec
    if group == 'cycle':
        return cycle(take)
    rot, root, con = rt.cached(take)
    rot, root, con = rot[a:b], root[a:b], con[a:b]
    if group == 'run':
        speed = np.linalg.norm(pad_smooth(np.gradient(root[:, [0, 2]], axis=0) * FPS, 3), axis=-1)
        moving = np.flatnonzero(speed > 0.35)
        s, e = max(0, moving[0] - 8), min(len(rot), moving[-1] + 12)
        rot, root, con = rot[s:e], root[s:e], con[s:e]
    g, _ = rt.fk(rot, root)
    theta = pad_smooth(facing(g), 4)
    origin = pad_smooth(root[:, [0, 2]], 4)
    r, h = rooted(rot, root, theta, origin)
    return dict(act='loco', group=group, take=take, loop=False), pack(r, h, origin, theta, con)


MIRROR = [I[n[:-1] + {'L': 'R', 'R': 'L'}[n[-1]]] if n[-1] in 'LR' and n[:-1] else i for i, n in enumerate(rt.NAMES)]


def cycle(take):
    """One stride of a straight run, evened out left to right and repeated without a seam."""
    rot, root, con = rt.cached(take)
    g, p = rt.fk(rot, root)
    origin = pad_smooth(root[:, [0, 2]], 4)
    d = origin[-1] - origin[0]
    theta = np.full(len(rot), np.arctan2(d[0], d[1]))
    rot, hips = rooted(rot, root, theta, origin)
    speed = np.linalg.norm(np.gradient(origin, axis=0), axis=-1) * FPS
    flip = rot[:, MIRROR] * [1, -1, -1, 1]
    best = (1e9, 0, 0)
    for a in range(1, len(rot) - 9):
        if speed[a] < 0.88 * speed.max():
            continue
        for b in range(a + 5, min(len(rot) - 1, a + 21)):
            e = np.linalg.norm(quat.log(quat.mul(rot[b], quat.inv(flip[a]))), axis=-1)
            v = np.linalg.norm(quat.log(quat.mul(rot[b], quat.inv(rot[b - 1]))) - quat.log(quat.mul(flip[a + 1], quat.inv(flip[a]))), axis=-1)
            c = e.sum() + v.sum() * 2 - speed[a:b].mean() * 0.3
            if c < best[0]:
                best = (c, a, b)
    _, a, b = best
    n = b - a
    ease = np.arange(n)[:, None, None] / n
    gap = quat.log(quat.mul(flip[a], quat.inv(rot[b])))
    seg = quat.mul(quat.exp(gap[None] * ease), rot[a:b])
    lift = (hips[a] * [-1, 1, 1] - hips[b])[None] * ease[:, 0] + hips[a:b]
    cs = con[a:b]
    parts = [(seg, lift, cs) if i % 2 == 0 else (seg[:, MIRROR] * [1, -1, -1, 1], lift * [-1, 1, 1], cs[:, ::-1]) for i in range(8)]
    rot, hips, con = (np.concatenate(x) for x in zip(*parts))
    pace = speed[a:b].mean() / FPS
    origin = np.stack([np.zeros(len(rot)), pace * np.arange(len(rot))], 1)
    return dict(act='loco', group='run', take=take, loop=True), pack(rot, hips, origin, np.zeros(len(rot)), con)


def stride(take, way, pace):
    """One whole stride, left foot landing to left foot landing, that ends as it began. Forward and backward ones are evened out left to right."""
    rot, root, con = rt.cached(take)
    if '_' in take and take.split('_')[1] in ('FW', 'BW', 'SW', 'FR', 'BR', 'SR'):
        a, b = cuts(*take.split('_'))
        rot, root, con = rot[a:b], root[a:b], con[a:b]
    if way == 'side':
        g, _ = rt.fk(rot, root)
        th, v = facing(g), np.gradient(pad_smooth(root[:, [0, 2]], 6), axis=0)
        if way == 'side' and np.median(v[:, 0] * np.cos(th) - v[:, 1] * np.sin(th)) < 0:
            rot, root, con = rot[:, MIRROR] * [1, -1, -1, 1], root * [-1, 1, 1], con[:, ::-1]
    g, _ = rt.fk(rot, root)
    theta, origin = pad_smooth(facing(g), 6), pad_smooth(root[:, [0, 2]], 5)
    want = np.array({'fwd': [0, 1], 'side': [1, 0], 'back': [0, -1]}[way]) * pace
    lands = [np.flatnonzero(np.diff(con[:, k].astype(int)) == 1) + 1 for k in (0, 1)]
    best = None
    for a, b in zip(lands[0][:-1], lands[0][1:]):
        mid = lands[1][(lands[1] > a) & (lands[1] < b)]
        if not 11 <= b - a <= 48 or len(mid) == 0 or a < 2 or b + 2 >= len(rot) or (way != 'side' and not 0.38 < (mid[0] - a) / (b - a) < 0.62):
            continue
        d, m = (origin[b] - origin[a]) / (b - a) * FPS, theta[a:b].mean()
        v = np.array([d[0] * np.cos(m) - d[1] * np.sin(m), d[0] * np.sin(m) + d[1] * np.cos(m)])
        seam = np.linalg.norm(quat.log(quat.mul(rot[b, 1:], quat.inv(rot[a, 1:]))), axis=-1).sum()
        cost = seam + 5 * np.linalg.norm(v - want) + 4 * np.abs(theta[a:b] - m).max()
        if best is None or cost < best[0]:
            best = (cost, a, b, mid[0], np.linalg.norm(v), m)
    _, a, b, mid, pace, m = best
    n = b - a
    r, h = rooted(rot, root, np.full(len(rot), np.arctan2(*(origin[b] - origin[a])) - np.arctan2(*want)), origin)
    r, h, cs = close(r[a:b + 1]), h[a:b + 1] - (h[b] - h[a]) * (np.arange(n + 1)[:, None] / n), con[a:b]
    if way != 'side':
        r, h, cs, mid = even(r, h, cs, mid - a)
    else:
        mid -= a
    drift = want / np.linalg.norm(want) * pace / FPS
    head = dict(act='gait', style=way, take=take, loop=True, hit=int(mid), axis=round(float(pace), 3))
    return head, pack(r, h, drift * np.arange(n + 1)[:, None], np.zeros(n + 1), np.r_[cs, cs[:1]])


def close(r):
    ease = (np.arange(len(r)) / (len(r) - 1))[:, None, None]
    return quat.mul(quat.exp(quat.log(quat.mul(r[:1], quat.inv(r[-1:]))) * ease), r)


def even(r, h, cs, mid):
    """Averages a stride with its own mirror image half a stride later."""
    n = len(r) - 1
    here = np.interp(np.arange(n + 1), [0, n / 2, n], [0, mid, n])
    there = (np.interp((np.arange(n + 1) + n / 2) % n, [0, n / 2, n], [0, mid, n]))

    def at(x, t):
        i = np.minimum(t.astype(int), n - 1)
        u = (t - i).reshape(-1, *[1] * (x.ndim - 1))
        return x[i] * (1 - u) + x[i + 1] * u
    steady = np.stack([quat.unroll(r[:, j]) for j in range(r.shape[1])], 1)
    p, q = quat.norm(at(steady, here)), quat.norm(at(steady, there))[:, MIRROR] * [1, -1, -1, 1]
    c = np.r_[cs, cs[:1]]
    near = lambda t: c[np.round(t).astype(int) % n]
    con = near(here) & near(there)[:, ::-1] | (near(here) | near(there)[:, ::-1]) & near(np.minimum(here + 1, n))
    return quat.slerp(p, q, np.full((n + 1, p.shape[1]), 0.5)), (at(h, here) + at(h, there) * [-1, 1, 1]) / 2, con[:n], n // 2


def borrowed(old, take):
    """A stride out of a run that was already evened out."""
    head, data = old
    c = next(c for c in head['clips'] if c.get('group') == 'run' and c.get('loop') and c['take'] == take)
    rows, half = data[c['at']:c['at'] + c['n']], c['n'] // 8
    a = int(np.flatnonzero(np.diff((rows[:, 72] & 1).astype(int)) == 1)[0]) + 1
    along = rows[:, 70].astype(np.int16) / 1000
    pace = (along[-1] - along[0]) / (len(rows) - 1) * FPS
    return dict(act='gait', style='fwd', take=take, loop=True, hit=half, axis=round(float(pace), 3)), rows[a:a + 2 * half + 1].copy()


def unpack(rows):
    """Joint rotations, hips and contacts of packed frames, about the clip's own root."""
    q = rows[:, :66].reshape(len(rows), 22, 3).astype(int)
    big = (q[..., 0] >> 15) | ((q[..., 1] >> 15) << 1)
    three = ((q & 32767) - 16384) / 16383 / np.sqrt(2)
    rot = np.zeros((len(rows), 22, 4))
    np.put_along_axis(rot, np.array([[1, 2, 3], [0, 2, 3], [0, 1, 3], [0, 1, 2]])[big], three, -1)
    np.put_along_axis(rot, big[..., None], np.sqrt(np.maximum(0, 1 - (three ** 2).sum(-1)))[..., None], -1)
    hips = rows[:, 66:69].copy().view(np.int16) / 8000
    hips[:, [0, 2]] += rows[:, 69:71].copy().view(np.int16) / 1000
    return rot, hips, np.stack([rows[:, 72] & 1, rows[:, 72] >> 1 & 1], 1).astype(bool)


def lies(g, p):
    """Which way a man points: along his spine when he is laid out, where he faces when he is up."""
    d = p[0, I['head']] - p[0, 0]
    return np.arctan2(d[0], d[2]) if d[1] < 0.5 * np.linalg.norm(d) else facing(g)[0]


def splice(a, b, n):
    ra, pa, ca = a
    rb, pb, cb = b
    turn = quat.axis([0, 1.0, 0], np.array(lies(*rt.fk(ra[-1:], pa[-1:])) - lies(*rt.fk(rb[:1], pb[:1]))))
    rb = rb.copy()
    rb[:, 0] = quat.mul(turn, rb[:, 0])
    pb = quat.rot(turn, pb - pb[0] * [1, 0, 1]) + pa[-1] * [1, 0, 1]
    v = (pa[-1] - pa[-4]) / 3 * [1, 0, 1]
    w = rt.smooth01(np.arange(1, n + 1) / (n + 1), 0, 1)
    k = len(ra)
    ext = np.concatenate([ra, np.repeat(ra[-1:], n, 0)])
    pext = np.concatenate([pa, pa[-1] + v * np.arange(1, n + 1)[:, None] * 0.5])
    rot = np.concatenate([ext, rb[n:]])
    pos = np.concatenate([pext, pb[n:]])
    rot[k:k + n] = quat.slerp(ext[k:], rb[:n], w[:, None].repeat(rot.shape[1], 1))
    pos[k:k + n] = pext[k:] * (1 - w[:, None]) + pb[:n] * w[:, None]
    return rot, pos, np.concatenate([ca, np.zeros((n, 2), bool), cb[n:]])


def action(spec):
    spec = dict(spec)
    late = spec.pop('hit2', None)
    take, s, h, e = spec['take'], spec['start'], spec['hit'], spec['end']
    part = spec.pop('shipped', None)
    rot, root, con = rt.cached(take) if part is None else unpack(part)
    if part is not None:
        s, h, e = 0, h - s, e - s
    auto = spec.pop('auto', None)
    if auto == 'air':
        h = int(np.argmax(root[:, 1]))
        s, e = max(0, h - 11), min(len(rot), h + 15)
    elif auto == 'stop':
        v = np.linalg.norm(pad_smooth(np.gradient(root[:, [0, 2]], axis=0) * FPS, 2), axis=-1)
        h = int(np.flatnonzero(v > 1.2)[-1])
        s, e = max(0, h - 16), min(len(rot), h + 14)
    elif auto == 'all':
        s, h, e = 0, len(rot) // 3, len(rot)
    if e < s:
        rot, root, con = rot[e:s][::-1], root[e:s][::-1], con[e:s][::-1]
        h = s - h
    else:
        e = min(e, len(rot))
        rot, root, con = rot[s:e], root[s:e], con[s:e]
        h -= s
    if 'then' in spec:
        t, a, b = spec.pop('then')
        r2, p2, c2 = rt.cached(t)
        rot, root, con = splice((rot, root, con), (r2[a:b], p2[a:b], c2[a:b]), 6)
    g, p = rt.fk(rot, root)
    face = facing(g)
    aim, limb = spec['aim'], ''
    if aim[:4] in ('hand', 'foot'):
        best = None
        for side in ([aim[4:]] if len(aim) > 4 else 'LR'):
            j = I[aim[:4] + side]
            d = np.linalg.norm((p[:, j] - p[:, 0])[:, [0, 2]], axis=-1)
            lo, hi = max(1, h - 4), min(len(d), h + 5)
            i = lo + int(np.argmax(d[lo:hi]))
            if best is None or d[i] > best[0]:
                best = (d[i], i, side, j)
        _, h, side, j = best
        limb = aim[:4] + side
        v = p[h, j] - p[h, 0]
        theta0, direction = np.arctan2(v[0], v[2]), 0.0
    elif aim == 'travel':
        d = root[min(len(root) - 1, h + 4)] - root[0]
        t = np.arctan2(d[0], d[2])
        theta0 = face[: max(2, h // 3)].mean()
        direction = (t - theta0 + np.pi) % (2 * np.pi) - np.pi
        if spec['act'] in ('tackle', 'leap', 'struggle', 'slide', 'whiff'):
            theta0, direction = t, 0.0
    elif aim == 'reach':
        v = p[h, I['head']] - p[h, 0]
        theta0, direction = np.arctan2(v[0], v[2]), 0.0
    else:
        theta0, direction = face[h], 0.0
    if spec.get('lie') and spec['act'] != 'blown':
        theta0 = face[-1] if spec['act'] == 'rise' else theta0
    direction = spec.get('dir', direction)
    theta = np.full(len(rot), theta0)
    origin = pad_smooth(root[:, [0, 2]], 4)
    r, hp = rooted(rot, root, theta, origin)
    v = p[-1 if spec['act'] == 'blown' else 0, I['head']] - p[-1 if spec['act'] == 'blown' else 0, 0]
    h = h if late is None else late
    head = dict(act=spec['act'], style=spec.get('style', ''), take=take, loop=spec.get('loop', False), lie=spec.get('lie', ''),
                hit=int(h), limb=limb, dir=round(float(direction), 4), axis=round(float(np.arctan2(v[0], v[2]) - theta0), 4))
    if limb:
        j = I[limb]
        head['reach'] = [round(float(x), 3) for x in quat.rot(quat.axis([0, 1.0, 0], np.array(-theta0)), p[h, j] - [origin[h, 0], 0, origin[h, 1]])]
    return head, pack(r, hp, origin, theta, con)


def specs():
    out = [(t, 0, None, 'run') for t in clips.RUNS] + [(t, 0, None, 'cycle') for t in clips.CYCLES] + [(t, 0, None, 'court') for t in clips.COURT] + [(t, 0, None, 'guard') for t in clips.GUARD]
    out += [(t, a, b, 'stance') for t, a, b in clips.STANCE]
    out += [(t, a, b, 'prowl') for t, a, b in clips.PROWL] + [(t, a, b, 'spar') for t, a, b in clips.SPAR] + [(t, a, b, 'sad') for t, a, b in clips.MOPE]
    for take, kind, n in clips.SAD:
        a, b = cuts(take.split('_')[0], kind)
        out.append((take, a, min(b, a + n), 'sad'))
    for style, kinds in clips.STYLES.items():
        for kind, n in kinds.items():
            a, b = cuts(style, kind)
            out.append((f'{style}_{kind}', a, min(b, a + n), style))
    return out


def shipped():
    with open(f'{rt.HERE}/../../assets/motion.bin', 'rb') as f:
        data = f.read()
    n = int.from_bytes(data[4:8], 'little')
    return json.loads(data[8:8 + n]), np.frombuffer(data, np.uint16, offset=8 + n).reshape(-1, 73)


def main():
    """Clips whose capture is not on this machine are carried over from the shipped file."""
    old = shipped()
    on_disk = lambda take: os.path.exists(rt.path_of(take))
    moves = [s for s in clips.ACTIONS if on_disk(s['take'])]
    for s in clips.ACTIONS:
        if s not in moves and 'then' in s and on_disk(s['then'][0]):
            c = next(c for c in old[0]['clips'] if (c['act'], c['take'], c.get('hit')) == (s['act'], s['take'], s['hit'] - s['start']))
            moves.append(s | {'shipped': old[1][c['at']:c['at'] + s['end'] - s['start']]})
    ways = [s for s in specs() if on_disk(s[0])]
    still = {(s['act'], s['take'], s.get('style', '')) for s in clips.ACTIONS if not any(m['take'] == s['take'] and m['start'] == s['start'] and m['act'] == s['act'] for m in moves)}
    kept = [c for c in old[0]['clips'] if c['act'] != 'gait' and (not on_disk(c['take']) if c['act'] == 'loco' else (c['act'], c['take'], c['style']) in still)]
    remade = {(m['act'], m['take'], m['hit'] - m['start']) for m in moves if 'shipped' in m}
    parts = [({k: v for k, v in c.items() if k not in ('at', 'n')}, old[1][c['at']:c['at'] + c['n']]) for c in kept if (c['act'], c['take'], c.get('hit')) not in remade]
    with Pool(3) as pool:
        parts += pool.map(locomotion, ways, 4) + pool.map(action, moves, 4)
    parts += [borrowed(old, take) if way == 'run' else stride(take, way, pace) for take, way, pace in clips.GAITS]
    at, heads = 0, []
    for h, f in parts:
        heads.append(h | {'at': at, 'n': len(f)})
        at += len(f)
    head = json.dumps({'version': 1, 'fps': FPS, 'joints': rt.NAMES, 'rest': rt.REST.round(4).tolist(), 'frames': at, 'clips': heads}, separators=(',', ':')).encode()
    head += b' ' * (-len(head) % 4)
    out = sys.argv[1] if len(sys.argv) > 1 else f'{rt.HERE}/../../assets/motion.bin'
    with open(out, 'wb') as f:
        f.write(b'MOT1' + len(head).to_bytes(4, 'little') + head + np.concatenate([p for _, p in parts]).tobytes())
    by = {}
    for h in heads:
        k = h['group'] if h['act'] == 'loco' else h['act']
        by[k] = by.get(k, 0) + h['n']
    print(at, 'frames', round((len(head) + at * 146) / 1e6, 2), 'MB', by)


if __name__ == '__main__':
    main()
