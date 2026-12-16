"""Cut raised kit borders into the skinned surface without adding a second shell."""
import numpy as np


def smooth(x,a,b):
    t = np.clip((x-a)/(b-a),0,1)
    return t*t*(3-2*t)


def relax(pos,rest,floor,tri):
    # Smooth through duplicate UV vertices as a single piece of fabric.
    # Keep the vertical landmarks and the contours of the joints intact.
    x,y,z = rest.T
    h,a = y-floor,abs(x)
    torso = smooth(h,.94,1.055)*smooth(h,1.365,1.205)*smooth(a,.225,.172)
    shorts = smooth(h,.704,.803)*smooth(h,1.018,.94)
    neck = smooth(h,1.45,1.50)*smooth(h,1.567,1.53)*smooth(a,.154,.082)
    neck *= smooth(z,.105,.077)
    amount = np.maximum.reduce([.59*torso,.54*shorts,.34*neck])
    _,ids,rev = np.unique(rest,axis=0,return_index=True,return_inverse=True)
    faces = rev.ravel()[tri]
    i,j = faces.ravel(),np.roll(faces,1,axis=1).ravel()
    q = pos[ids].copy()
    count = np.maximum(np.bincount(i,minlength=len(q)),1)
    # Tangential smoothing alone would still trace the navel through the jersey.
    for _ in range(5):
        mean = np.stack([np.bincount(i,weights=v[j],minlength=len(q))/count for v in q.T],1)
        change = (mean-q)*amount[ids,None]
        # Round the central gusset where both leg openings meet.
        change[:,1] *= smooth(a[ids],.062,.012)*smooth(h[ids],.91,.85)*smooth(h[ids],.747,.79)
        q += change
    active = amount>0
    pos[active] = q[rev.ravel()[active]]

    # Cut the shorts as a shared front panel above the leg openings. Blend
    # to two independent thighs below it, leaving the inseam free to flex.
    front = smooth(pos[:,2],.024,.095)*smooth(a,.165,.090)
    bridge = smooth(h,.811,.913)*smooth(h,1.018,.953)
    panel = .136-.017*((h-.903)/.13)**2-.021*(a/.14)**3
    pos[:,2] += front*bridge*(panel-pos[:,2])
    room = smooth(h,.705,.751)*smooth(h,.988,.911)
    pos[:,0] += .006*room*smooth(a,.087,.155)*np.sign(x)
    # Drop and round the gusset so the front turns underneath in a smooth arc.
    gusset = smooth(a,.075,0)*smooth(h,.769,.844)*smooth(h,.931,.868)
    pos[:,1] -= .016*gusset
    q = pos[ids].copy()
    for _ in range(4):
        mean = np.stack([np.bincount(i,weights=v[j],minlength=len(q))/count for v in q.T],1)
        q += (mean-q)*(.64*gusset[ids,None])
    pos[:] = q[rev.ravel()]


def tailor(body,rest,floor):
    x,y,z = rest.T
    a,h = abs(x),y-floor
    # Signed distances on the undressed bind pose in metres. The front
    # opening dips below the clavicle. A shallower arc sits on the nape.
    back = smooth(z,.067,-.036)
    curve = (6.8-3.6*back)
    collar = (1.477+.041*back+curve*a*a-h)/np.sqrt(1+(2*curve*a)**2)
    cuff = .327+.10*(h-1.46)-a
    hem = h-.727-.015*smooth(a,.136,.186)
    edge = np.where(h>1.15,np.minimum(collar,cuff),hem)
    # End the signed field away from all four cut lines.
    edge = np.where((h>1.15)&(a>.445),-.1,edge)
    pattern = np.stack([x,h,z,edge],axis=1).tolist()
    faces = np.asarray(body['idx']).reshape(-1,3).tolist()
    splits = []

    def cut(channel,level):
        nonlocal faces
        shared,output = {},[]
        def intersection(i,j):
            if i>j:
                i,j = j,i
            if (i,j) not in shared:
                u,v = np.array(pattern[i]),np.array(pattern[j])
                t = (level-u[channel])/(v[channel]-u[channel])
                shared[i,j] = len(pattern)
                p = u+t*(v-u)
                p[channel] = level
                pattern.append(p.tolist())
                splits.append((i,j,t))
            return shared[i,j]
        for tri in faces:
            values = [pattern[k][channel]-level for k in tri]
            if min(values)>=0 or max(values)<=0:
                output.append(tri)
                continue
            # Preserve winding and share intersections across adjacent triangles.
            for side in (1,-1):
                poly = []
                for k,i in enumerate(tri):
                    if values[k-1]*values[k]<0:
                        poly.append(intersection(tri[k-1],i))
                    if side*values[k]>=0:
                        poly.append(i)
                for k in range(1,len(poly)-1):
                    output.append([poly[0],poly[k],poly[k+1]])
        faces = output

    for t in (-.0015,.002,.016):
        cut(3,t)
    for t in (.985,.991,1.019,1.028,1.033):
        cut(1,t)
    # Every added stitch inherits the original bind weights and all
    # corrective and identity deltas. Preserve the original eye indices.
    for i,j,t in splits:
        weights = {}
        for k,w in ((i,1-t),(j,t)):
            for bone,value in zip(body['si'][k],body['sw'][k]):
                weights[bone] = weights.get(bone,0)+value*w
        names = sorted(weights,key=weights.get,reverse=True)[:4]
        total = sum(weights[n] for n in names)
        body['si'].append(names)
        body['sw'].append([weights[n]/total for n in names])
    def interpolate(values):
        out = np.empty((len(pattern),len(values[0])))
        out[:len(values)] = values
        for k,(i,j,t) in enumerate(splits,len(values)):
            out[k] = out[i]+t*(out[j]-out[i])
        return out
    for key in body['morphs']:
        for attr in ('pos','nrm'):
            key[attr] = interpolate(key[attr]).round(6).tolist()
    body['uv'] = interpolate(body['uv']).round(7).tolist()
    pos = interpolate(body['pos'])
    norm = interpolate(body['nrm'])
    pattern = np.array(pattern)
    x,h,z,edge = pattern.T
    trim = smooth(edge,-.0015,.002)*(1-smooth(edge,.002,.023))
    elastic = smooth(h,.985,.991)*(1-smooth(h,1.019,1.028))
    waist = smooth(h,1.019,1.028)*(1-smooth(h,1.028,1.033))
    # Fabric turns back on itself above the elastic and at bound hems.
    lift = trim*np.where(h<1,.0055,.004)+.003*elastic+.005*waist
    pos += lift[:,None]*norm
    body['pattern'] = pattern.round(6).tolist()
    body['idx'] = np.array(faces).ravel().tolist()
    body['pos'] = pos.round(6).tolist()
    # Recompute the normals along the rolled edges, welding across UV islands.
    tri = np.array(faces)
    _,rev = np.unique(pos.round(5),axis=0,return_inverse=True)
    rev = rev.ravel()
    p,q,r = pos[tri].transpose(1,0,2)
    n = np.cross(q-p,r-p)
    n /= np.maximum(1e-12,np.linalg.norm(n,axis=1,keepdims=True))
    acc = np.zeros_like(pos)
    np.add.at(acc,rev[tri],n[:,None,:])
    n = acc[rev]
    n /= np.maximum(1e-12,np.linalg.norm(n,axis=1,keepdims=True))
    w = np.maximum(smooth(abs(edge),.029,.016),smooth(abs(h-1.009),.038,.025))
    norm += w[:,None]*(n-norm)
    norm /= np.maximum(1e-12,np.linalg.norm(norm,axis=1,keepdims=True))

    # The MHR normals capture the skin crease where each leg meets the
    # pelvis. Fabric spans it. Shade the shared panel as a rounded surface
    # that turns under the seat and splits into two legs at the inseam.
    a = abs(x)
    apron = smooth(h,.752,.838)*smooth(h,.985,.93)*smooth(a,.15,.069)*smooth(z,-.042,.032)
    split = smooth(h,.912,.788)
    fabric = np.stack([(x-.087*np.tanh(x/.04)*split)/.21,
                       -.82*smooth(h,.89,.817),np.ones_like(h)],1)
    n = norm+apron[:,None]*(fabric-norm)
    n /= np.maximum(1e-12,np.linalg.norm(n,axis=1,keepdims=True))
    body['nrm'] = n.round(5).tolist()
    for key in body['morphs']:
        if key['name'].startswith(('hip','knee')):
            key['nrm'] = (np.array(key['nrm'])*(1-apron[:,None])).round(6).tolist()
