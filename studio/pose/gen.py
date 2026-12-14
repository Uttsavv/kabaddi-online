# Hand-authored kabaddi poses as joint positions (cm, y up, facing +z), written in the same packed format as the CMU data,
# so they go through the same retargeter onto the athlete. Angles follow the reference descriptions.
import numpy as np, base64, json, sys, math
K = 'hips chest neck head larm lfore lhand rarm rfore rhand lup lleg lfoot ltoe rup rleg rfoot rtoe'.split()
TH, SH, ANK, TORSO, NECK, HEAD, UA, FA, FOOT, HIPW, SHW = 44, 44, 8, 30, 20, 12, 29, 27, 14, 10, 18
def rot_x(v, deg):  # pitch about x (positive = tip forward toward +z)
    a = math.radians(deg); y, z = v[1], v[2]; return np.array([v[0], y*math.cos(a) - z*math.sin(a)*-1 if False else y*math.cos(a) - (-z)*0, 0])
def dirv(fwd_deg, side=0.0):  # unit vector pointing UP, tipped forward by fwd_deg, plus sideways tilt
    a = math.radians(fwd_deg); v = np.array([side, math.cos(a), math.sin(a)]); return v / np.linalg.norm(v)
def pose(p):
    J = {}
    for s, sx in (('l', 1), ('r', -1)):
        ax = sx * p['footX']; az = p['footZ'] * sx
        J[s + 'foot'] = np.array([ax, ANK, az]); J[s + 'toe'] = J[s + 'foot'] + np.array([sx * p.get('toeOut', 3), -ANK + 2, FOOT])
        J[s + 'leg'] = J[s + 'foot'] + dirv(p['shin'], -sx * p.get('kneeIn', 0)) * SH          # knee forward of ankle
        J[s + 'up'] = J[s + 'leg'] + dirv(-p['thigh'], 0) * TH * 1.0                       # hip behind/above knee
    # hips: centre of the two hip joints; make hip joints symmetric about it with width HIPW
    c = (J['lup'] + J['rup']) / 2; c[1] += p.get('hipDy', 0); c[0] += p.get('shift', 0)
    J['lup'] = c + np.array([HIPW, 0, 0]); J['rup'] = c - np.array([HIPW, 0, 0]); J['hips'] = c + np.array([0, 4, 0])
    # re-solve knees so thigh/shin lengths hold (2-bone, knee pushed forward)
    for s in 'lr':
        h, a = J[s + 'up'], J[s + 'foot']; d = a - h; L = min(np.linalg.norm(d), TH + SH - 0.1); d = d / np.linalg.norm(d)
        x = (TH*TH - SH*SH + L*L) / (2*L); hh = math.sqrt(max(0, TH*TH - x*x)); pole = np.array([0, 0, 1.0]) - d * d[2]; pole /= np.linalg.norm(pole)
        J[s + 'leg'] = h + d * x + pole * hh; J[s + 'foot'] = h + d * L
    J['chest'] = J['hips'] + dirv(p['torso'], 0) * TORSO
    J['neck'] = J['chest'] + dirv(p['torso'] + p.get('upperBack', 0), 0) * NECK
    J['head'] = J['neck'] + dirv(p['head'], 0) * HEAD
    for s, sx in (('l', 1), ('r', -1)):
        sh = J['neck'] + np.array([sx * SHW, -5, -2])
        ua = np.array(p['ua']) * [sx, 1, 1]; ua = ua / np.linalg.norm(ua); fa = np.array(p['fa']) * [sx, 1, 1]; fa = fa / np.linalg.norm(fa)
        J[s + 'arm'] = sh; J[s + 'fore'] = sh + ua * UA; J[s + 'hand'] = J[s + 'fore'] + fa * FA
    return J
def pack_frames(frames, fps):
    a = np.array([[frames[f][k] for k in K] for f in range(len(frames))]) * 10
    return ' '.join(K) + '|' + str(fps) + '|' + base64.b64encode(np.round(a).astype('<i2').tobytes()).decode()
POSES = {
 # raider ready: knees bent, hips low, chest forward but back straight, head up, both hands out front at waist height, palms open
 'raider_ready': dict(footX=24, footZ=4, shin=22, thigh=58, torso=38, upperBack=-6, head=-8, ua=[0.12, -0.55, 0.83], fa=[0.05, -0.1, 1.0], kneeIn=0.1),
 # defender ready: wider, lower, upper body leaning in, neck up, arms forward and lower, hands apart
 'def_ready': dict(footX=32, footZ=8, shin=25, thigh=66, torso=46, upperBack=-10, head=-14, ua=[0.25, -0.62, 0.74], fa=[0.12, -0.35, 0.93], kneeIn=0.1),
}
if __name__ == '__main__':
    out = sys.argv[1]
    for name, p in POSES.items():
        fps = 15; frames = []
        for i in range(31):  # 2 s loop: weight shift side to side every ~0.5 s, breathing
            t = i / fps; q = dict(p)
            q['shift'] = 2.2 * math.sin(2 * math.pi * t / 1.0); q['hipDy'] = -1.0 * abs(math.sin(2 * math.pi * t / 1.0))
            q['torso'] = p['torso'] + 1.2 * math.sin(2 * math.pi * t / 2.0)
            frames.append(pose(q))
        open(f'{out}/{name}.txt', 'w').write(pack_frames(frames, fps))
        J = frames[0]; print(name, 'hip y', round(J['hips'][1], 1), 'knee angle', round(math.degrees(math.acos(np.dot((J['lup']-J['lleg'])/TH, (J['lfoot']-J['lleg'])/SH))), 0), 'hand y', round(J['lhand'][1], 1), 'hand z', round(J['lhand'][2], 1))
