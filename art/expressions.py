"""Bake facial keys on the MHR bind mesh. Measurements are in metres."""
import numpy as np


def ramp(x,a,b):
    t = np.clip((x-a)/(b-a),0,1)
    return t*t*(3-2*t)


def bump(x,c,r):
    return np.exp(-((x-c)/r)**2)


def expressions(body,eyes,floor):
    # Keep face motion separate from corrective and identity weights. Both
    # surfaces meet on the same crease even for the widest eye opening.
    for mesh in [body,eyes]:
        pos = np.array(mesh['pos'])
        x,y,z = pos.T
        a,h = abs(x),y-floor
        eye = mesh is eyes
        count,first = (26,32) if len(body['pos'])>8000 else (16,24)
        seam = np.ones(len(x),bool) if eye else np.zeros(len(x),bool)
        if not eye:
            seam[first:first+2*count] = True
        near = ramp(z,.09,.107)*ramp(a,.011,.018)*ramp(a,.052,.045)
        tri = np.array(mesh['idx']).reshape(-1,3)

        def normals(p):
            n = np.zeros_like(p)
            u,v,w = p[tri].transpose(1,0,2)
            np.add.at(n,tri,np.cross(v-u,w-u)[:,None,:])
            return n/np.maximum(1.e-12,np.linalg.norm(n,axis=1,keepdims=True))

        original = normals(pos)
        def add(name,d):
            d[abs(d).max(axis=1)<.000008] = 0
            dn = normals(pos+d)-original if not eye else np.zeros_like(d)
            dn[abs(dn).max(axis=1)<.009] = 0
            mesh['morphs'].append(dict(name=name,pos=d.round(6).tolist(),nrm=dn.round(4).tolist()))

        for i in range(len(body['roster'])):
            key = next(k for k in mesh['morphs'] if k['name']=='Player_'+str(i))
            px,py,pz = (pos+np.array(key['pos'])).T
            d = np.zeros_like(pos)
            # Follow the aperture itself. Compressing the entire socket to
            # a line inverts the first fold and stretches the painted crease.
            for side in [-1,1]:
                ring = seam & (side*x>0)
                cx = .0318 + np.mean((px-x)[ring])*side
                u = (side*px-cx)/.014
                upper = h>1.661
                # The relaxed lid bows down in the middle. Leave a slight
                # overlap of the margins to occlude the cornea at closure.
                close = floor+1.6596+.0015*u*u-.00027*u
                depth = .1217+np.mean((pz-z)[ring])-.003*u-.0074*u*u
                d[ring,1] = (close-py-.00018*np.tanh((h-1.661)/.0005))[ring]
                d[ring,2] = (depth+.00035*np.tanh((h-1.661)/.0005)-pz)[ring]
                if eye:
                    continue
                for top in [True,False]:
                    edge = np.flatnonzero(ring & (upper==top))
                    edge = edge[np.argsort(a[edge])]
                    def along(values):
                        return np.interp(a,a[edge],values[edge])
                    # Unfold the upper lid over the globe while preserving
                    # the order and spacing of the surrounding edge loops.
                    dist = np.abs(h-along(h))
                    use = (side*x>0)&~seam&(upper==top)
                    weight = near*ramp(dist,.009 if top else .007,0)
                    shift = along(d[:,1])*weight
                    d[use,1] = shift[use]
                    radius = np.clip((py+shift-close)/.012,-1,1)
                    arc = depth+(.0011 if top else .0001)-.005*radius**2+.0015*radius
                    d[use,2] = ((arc-pz)*weight)[use]
            add('Blink_'+str(i),d)

        if eye:
            continue
        front = ramp(z,.071,.115)
        side = np.tanh(x/.013)
        brow = front*bump(a,.025,.023)*bump(h,1.681,.010)*ramp(h,1.669,1.676)
        cheek = front*bump(a,.043,.021)*bump(h,1.635,.015)*ramp(h,1.655,1.645)
        nose = front*bump(a,.014,.010)*bump(h,1.624,.009)
        corner = front*bump(a,.025,.014)*bump(h,1.596,.012)
        lip = front*bump(a,0,.028)*bump(h,1.604,.006)
        jaw = front*bump(a,0,.055)*ramp(h,1.6,1.582)*ramp(h,1.533,1.553)
        d = np.zeros_like(pos)
        d[:,0] = -.0028*side*brow-.0016*side*corner
        d[:,1] = -.0041*brow+.0014*cheek-.0012*corner
        d[:,2] = .0016*brow+.001*lip
        add('Focus',d)
        d = np.zeros_like(pos)
        d[:,0] = side*(.0038*corner+.0018*nose-.0028*brow)
        d[:,1] = -.004*brow+.004*cheek+.0028*nose+.0015*lip-.0036*jaw-.0018*corner
        d[:,2] = .002*cheek+.0014*brow+.0013*nose-.0024*jaw
        add('Strain',d)
        d = np.zeros_like(pos)
        d[:,0] = .0032*side*corner
        d[:,1] = .002*brow+.005*corner+.0015*lip+.0021*cheek
        d[:,2] = -.002*corner+.0016*cheek
        add('Relief',d)
