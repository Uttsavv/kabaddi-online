"""Replace the two flat MHR eye fills with corneal surfaces sharing the lid rims."""
import numpy as np


def corneas(body, rest, floor, faces, src):
    # LOD 2 and LOD 3 use different ordered vertex blocks for the eye fills.
    first, count, steps = (32,26,5) if len(rest)>8000 else (24,16,3)
    ids = np.arange(first, first+2*count)
    pos = rest[ids]
    if not (np.all(abs(abs(pos[:,0])-.032)<.016) and
            np.all(abs(pos[:,1]-floor-1.662)<.005)):
        raise ValueError('MHR eyelid topology changed')
    inside = np.isin(faces,ids).all(1)
    triangles = faces[inside]
    # Winding of the old cap determines the directed boundary of each opening.
    edges = {(a,b) for t in triangles for a,b in zip(t,np.roll(t,-1))}
    rim = {a:b for a,b in edges if (b,a) not in edges}
    if len(rim)!=len(ids):
        raise ValueError('Expected two closed eye rims')
    idx, uv, rings = [], [], []
    for eye in range(2):
        loop = [int(ids[eye*count])]
        for _ in range(count-1):
            loop.append(int(rim[loop[-1]]))
        if rim[loop[-1]]!=loop[0] or len(set(loop))!=count:
            raise ValueError('Invalid lid contour')
        rings.append(loop)
        center = len(uv)
        sign = np.sign(rest[loop[0],0])
        # UV axes in millimetres. Both eyes reflect the same overhead light.
        uv.append([.5,.5])
        for j in range(steps):
            r = (j+1)/steps
            start = len(uv)
            for k,v in enumerate(loop):
                x,y,_ = rest[v]
                uv.append([.5+r*(x-sign*.0318)/.036,.5+r*(y-floor-1.66255)/.018])
                a,b = start+k,start+(k+1)%count
                if j==0:
                    idx.extend([center,a,b])
                else:
                    idx.extend([a-count,a,b,b,b-count,a-count])

    def surface(xyz):
        points = []
        for loop in rings:
            lid = xyz[loop]
            # Preserve the shifted orbital centre and natural tilt. The
            # cornea rises just under 1 mm beyond the middle of the upper lid.
            delta = (lid-rest[loop]).mean(axis=0)
            center = np.array([np.sign(lid[0,0])*.0318,floor+1.66255,.12226])+delta
            points.append(center)
            for j in range(steps):
                r = (j+1)/steps
                ring = center + r*(lid-center)
                ring[:,2] += r*(1-r)*(center[2]-lid[:,2])
                points.extend(ring)
        p = np.array(points)
        t = np.array(idx).reshape(-1,3)
        a,b,c = p[t].transpose(1,0,2)
        n = np.zeros_like(p)
        np.add.at(n,t,np.cross(b-a,c-a)[:,None,:])
        n /= np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1.e-12)
        return p,n

    xyz = np.array(body['pos'])
    base,nrm = surface(xyz)
    keys = []
    for key in body['morphs']:
        if not key['name'].startswith('Player_'):
            continue
        p,n = surface(xyz+np.array(key['pos']))
        keys.append(dict(name=key['name'],pos=(p-base).round(6).tolist(),nrm=(n-nrm).round(5).tolist()))
    body['idx'] = faces[~inside].ravel().tolist()
    return dict(name='Eyes',pos=base.tolist(),nrm=nrm.tolist(),uv=uv,idx=idx,
                si=[['Head']]*len(uv),sw=[[1]]*len(uv),morphs=keys,
                mat=dict(map=src+'-eyes.png',color='#ffffff'))
