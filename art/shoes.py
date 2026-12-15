"""Shape both court shoes in metres, using the existing closed foot topology."""
import numpy as np


def _toe_cap(mesh, triangles):
    # Flatten the connected forefoot into a disk with a fixed rim. This removes
    # the valleys between the toes without cutting new seams in the skin.
    x, h, z = mesh.T
    active = z > .040
    edges = np.vstack([triangles[:, [i, (i+1)%3]] for i in range(3)])
    adjacency = np.zeros((len(mesh),len(mesh)))
    adjacency[edges[:,0],edges[:,1]] = 1
    lap = np.diag(adjacency.sum(axis=1)) - adjacency
    rim = np.stack([(x-.105)/.059, (h-.035)/.038],axis=1)
    rim /= np.maximum(.01,np.linalg.norm(rim,axis=1,keepdims=True))
    disk = np.linalg.solve(lap[active][:,active], -lap[active][:,~active] @ rim[~active])
    radius = np.linalg.norm(disk,axis=1)
    # Spread the rim around the footbed and roll the upper over the toe.
    angle = np.minimum(1,radius)*np.pi*.5
    u,v = (disk*np.sin(angle[:,None])/np.maximum(.00001,radius[:,None])).T
    forward = np.cos(angle)
    # Superellipsoid cross-section with a broad, flat contact patch.
    uv = np.hypot(u, v)
    factor = uv / np.maximum(.001, (u**4+v**4)**.25)
    x[active] = .109 + u*.060*factor
    h[active] = np.maximum(0,.035 + v*.042*factor)
    z[active] = .040 + .094*forward


def shoes(pos, pattern, joints, weights, names, tri):
    """In-place retopo-free pass. Recalculate normals after deformation."""
    tri = np.asarray(tri).reshape(-1,3)
    for sign,side in [(1,'l'),(-1,'r')]:
        mask = (pos[:,0]*sign>0) & (pos[:,1]<.16)
        feet, inverse = np.unique(pos[mask],axis=0,return_inverse=True)
        local = np.full(len(pos),-1,dtype=int)
        local[mask] = inverse.ravel()
        triangles = local[tri]
        triangles = triangles[np.all(triangles>=0,axis=1)]
        feet[:,0] *= sign
        _toe_cap(feet,triangles)
        x,h,z = feet.copy().T
        # Align ankle, heel and ball. Flare the heel counter into the sole.
        alpha = np.clip((z+.05)/.09,0,1)
        original = np.interp(z,[-.154,-.094,-.03,.04],[.109,.112,.111,.105])
        original += .006*np.clip((h-.085)/.045,0,1)
        width = np.interp(h,[0,.036,.075,.10,.131,.16],[1.32,1.20,1.13,1.24,1.51,1.42])
        width = 1+(width-1)*(1-alpha)
        feet[:,0] = sign*np.where(z>.04,x,.113-.004*alpha+(x-original)*width)
        feet[:,1] = np.where(z>.04,h,np.interp(h,[0,.017,.04,.076,.12,.16],[0,0,.037,.085,.123,.16]))
        feet[:,2] = z - np.maximum(0,-z-.10)*.085
        final = feet[inverse.ravel()]
        pos[mask]=final
        pattern[mask] = np.stack([final[:,0],final[:,1]*.80,final[:,2]+.08],axis=1)
        # One flex point at the ball keeps the cap together when pushing off.
        fore = mask & (pos[:,2]>0)
        flex = np.clip(pos[fore,2]/.06,0,1)
        flex = flex*flex*(3-2*flex)
        weights[fore] = 0
        joints[fore] = 0
        joints[fore,:2] = [names.index('foot_'+side),names.index('ball_'+side)]
        weights[fore,0] = 1-flex
        weights[fore,1] = flex
