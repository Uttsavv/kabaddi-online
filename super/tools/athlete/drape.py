from kit import *; import bpy, time
from sheet import mat_clay
def mesh(n,V,F):
    me=bpy.data.meshes.new(n); me.from_pydata((V[:,[0,2,1]]*[1,-1,1]).tolist(),[],F.tolist()); o=bpy.data.objects.new(n,me); bpy.context.collection.objects.link(o); return o
def keys(o,Ps,fr):
    o.shape_key_add(name='b')
    for i,P in enumerate(Ps):
        k=o.shape_key_add(name=f'k{i}'); k.data.foreach_set('co',(P[:,[0,2,1]]*[1,-1,1]).astype(np.float32).ravel())
        for q,v in((fr[i]-(fr[i]-(fr[i-1] if i else 1)),0),(fr[i],1),(fr[i+1] if i+1<len(Ps) else fr[i]+1,0 if i+1<len(Ps) else 1)): k.value=v; k.keyframe_insert('value',frame=q)
    for fc in o.data.shape_keys.animation_data.action.layers[0].strips[0].channelbags[0].fcurves:
        for kp in fc.keyframe_points: kp.interpolation='LINEAR'
def pose(t): 
    return dict(upperArmL=(0,-14*t,-66*t),upperArmR=(0,14*t,66*t),foreArmL=(0,-22*t,0),foreArmR=(0,22*t,0),thighL=(-16*t,0,9*t),thighR=(-16*t,0,-9*t),calfL=(18*t,0,0),calfR=(18*t,0,0),chest=(3*t,0,0))
def drape(name,m,off,body,pin,shr,frames=95,mass=.18,bend=.6):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene; sc.frame_end=frames; sc.frame_start=1; sc.render.fps=24
    Xs=relax(XR,10); Y=smooth_surface(m,Xs,8); N=vnorm(Y,m.F); Y=Y+N*off(Y,N)[:,None]; A=lap(m.F,len(Y)); be=np.unique(bedges(m.F)); w=ss(1.24,1.12,Y[:,1])*(name=='jersey'); w[be]=0
    for _ in range(40): Y=Y+.5*w[:,None]*(A@Y-Y)
    Y=pushout(Y,m.F,body,F0,.004)
    T=[0,.25,.5,.75,1.]; Bp=[lbs(body,WS,JR,pose(t)) for t in T[1:]]
    f_jersey(XR); import kit; ga=kit._arm[1]; b=mesh('body',body,F0[(body[F0][:,:,1]>.45).any(1)&(ga[F0]<.8).any(1)]); keys(b,Bp,[14,26,38,50])
    c=b.modifiers.new('c','COLLISION'); b.collision.thickness_outer=.0025; b.collision.cloth_friction=6
    g=mesh('cloth',Y,m.F); pv=pin(Y); vg=g.vertex_groups.new(name='pin')
    
    if name=='jersey':
        be=np.unique(bedges(m.F)); q=(Y[be,1]>j('hips')[1]+.1); A=lap(m.F,len(Y)); w=np.zeros(len(Y)); w[be[q]]=1
        for _ in range(3): w=np.maximum(w,.8*(A@w))
        w*=np.isin(np.arange(len(Y)),be)|(w>.3); pv=np.maximum(pv,.55*np.clip(w,0,1))
    for i in np.where(pv>0)[0]: vg.add([int(i)],float(pv[i]),'REPLACE')
    # goal pins follow the skinned garment
    Wg=m.C@WS; Gp=[lbs(Y,Wg,JR,pose(t)) for t in T[1:]]; keys(g,Gp,[14,26,38,50])
    cl=g.modifiers.new('cloth','CLOTH'); s=cl.settings; s.quality=8; s.mass=mass; s.tension_stiffness=s.compression_stiffness=25; s.shear_stiffness=12; s.bending_stiffness=bend; s.tension_damping=s.compression_damping=s.shear_damping=8; s.vertex_group_mass='pin'; s.pin_stiffness=1; s.shrink_min=shr; s.shrink_max=shr; s.air_damping=2
    cs=cl.collision_settings; cs.use_collision=True; cs.distance_min=.0025; cs.collision_quality=3; cs.use_self_collision=False
    t0=time.time()
    for f in range(1,frames+1): sc.frame_set(f)
    dg=bpy.context.evaluated_depsgraph_get(); e=g.evaluated_get(dg).to_mesh(); V=np.empty(len(e.vertices)*3); e.vertices.foreach_get('co',V); V=V.reshape(-1,3)[:,[0,2,1]]*[1,1,-1]
    print(name,'sim s',round(time.time()-t0,1),'moved mm',1000*np.abs(V-Gp[-1]).mean())
    np.savez(O+f'raw_{name}.npz',V=V)
    # back to the T-pose
    G,p=solvepose(pose(1.),JR); Rm,t=skinbones(G,p); JS=np.concatenate([JR,np.stack([JR[BI[h[3]]] for h in HELP])]); A=Rm[0]; bb=t[0]-np.einsum('bij,bj->bi',A,JS); Wd=np.asarray(Wg)
    M=np.einsum('nb,bij->nij',Wd,A); q=Wd@bb; V0=np.linalg.solve(M,(V-q)[...,None])[...,0]
    np.savez(O+f'd_{name}.npz',posed=V,rest=V0,F=m.F,lab=m.lab,C=sp.csr_matrix(m.C).toarray().astype(np.float32) if 0 else 0); sp.save_npz(O+f'd_{name}_C.npz',sp.csr_matrix(m.C)); return V0
if __name__=='__main__':
    body=XR.copy(); only=sys.argv[1:]
    S=pattern(f_shorts,side_s,12,2); print('shorts',S.C.shape,len(S.F))
    top=j('hips')[1]
    def offs(Y,N): t=ss(j('thighL')[1]+.03,j('thighL')[1]-.22,Y[:,1]); return .006+.028*t*(1-.7*ss(-.2,-.8,N[:,0]*np.sign(Y[:,0])))
    if not only or 'shorts' in only: drape('shorts',S,offs,body,lambda Y:ss(top+.05,top+.08,Y[:,1]),-.05,bend=.8)
    N=vnorm(relax(XR,8),F0); body2=XR+N*(.0045*ss(top+.09,top+.07,XR[:,1]))[:,None]
    J_=pattern(f_jersey,side_j,10,1); print('jersey',J_.C.shape,len(J_.F))
    drape('jersey',J_,lambda Y,N:.006+.026*ss(1.36,1.05,Y[:,1]),body2,lambda Y:.9*ss(j('neck')[1]-.06,j('neck')[1]-.02,Y[:,1]),-.012,bend=1.2,mass=.25)
