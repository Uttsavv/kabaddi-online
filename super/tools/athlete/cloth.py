import os,sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from kit import *; import struct,time
"""Shorts, then the shirt over them, falling on the reference man as he stands, crunches, reaches up and turns."""
import bpy; from scipy.spatial import cKDTree
ARMS=dict(upperArmL=(0,-8,-60),upperArmR=(0,8,60),foreArmL=(0,-14,0),foreArmR=(0,14,0))
MOVES=dict(stand=HANG,
 crunch=dict(ARMS,thighL=(-70,0,8),thighR=(-70,0,-8),calfL=(75,0,0),calfR=(75,0,0),spine1=(12,0,0),spine2=(12,0,0),chest=(10,0,0)),
 reach=dict(HANG,clavL=(0,0,14),clavR=(0,0,-14),upperArmL=(0,-14,32),upperArmR=(0,14,-32)),
 turn=dict(HANG,spine1=(0,12,0),spine2=(0,12,0),chest=(0,12,0)))
SETTLE,MOVE,HOLD=45,30,25; STIFF=(10,5,60),(8,4,80)
def carried(X,W,pose): return stand(X,W,REF,pose=pose)
def between(a,b,t): return {k:tuple(np.array(a.get(k,(0,0,0)))*(1-t)+np.array(b.get(k,(0,0,0)))*t) for k in {*a,*b}}
def cache(path,frames):
    """a point cache Blender's Mesh Cache modifier plays back"""
    with open(path,'wb') as f: f.write(b'POINTCACHE2\0'+struct.pack('<iiffi',1,len(frames[0]),0,1,len(frames))); [f.write(np.asarray(q,np.float32).tobytes()) for q in frames]
def add(name,X,F,frames=None):
    me=bpy.data.meshes.new(name); me.from_pydata(X.tolist(),[],[list(map(int,f)) for f in F]); o=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(o)
    if frames is not None: p=O+'cloth_'+name+str(os.getpid())+'.pc2'; cache(p,frames); m=o.modifiers.new('cache','MESH_CACHE'); m.cache_format='PC2'; m.filepath=p; m.frame_start=1
    return o
def simulate(name,Y,F,wide,W,pin,body,stiff,pose):
    """Y falls from the stand into the pose over the moving bodies; `wide` is the shape it was cut to"""
    bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene; sc.gravity=(0,-9.81,0); sc.frame_start=1; end=SETTLE+(MOVE+HOLD if pose!='stand' else 0); sc.frame_end=end
    ease_=lambda f:float(ss(SETTLE,SETTLE+MOVE,f)); path=[between(MOVES['stand'],MOVES[pose],ease_(f)) for f in range(1,end+1)]
    for n,(Z,G,fr) in body(path).items():
        o=add(n,Z,G,fr); o.modifiers.new('hit','COLLISION'); o.collision.thickness_outer=.0022; o.collision.thickness_inner=.004; o.collision.cloth_friction=6; o.collision.damping=.2; o.collision.use_culling=True
    rest=stand(Y,W,REF,True); o=add(name,Y,F,[carried(rest,W,p) for p in path]); o.shape_key_add(name='worn'); k=o.shape_key_add(name='cut'); k.data.foreach_set('co',wide.ravel()); g=o.vertex_groups.new(name='pin')
    for i in np.nonzero(pin>0)[0]: g.add([int(i)],float(pin[i]),'REPLACE')
    m=o.modifiers.new('cloth','CLOTH'); s=m.settings; s.quality=10; s.mass=.16/len(Y)*2200*.12; s.tension_stiffness=s.compression_stiffness=stiff[0]; s.shear_stiffness=stiff[1]; s.compression_stiffness=stiff[0]*.6; s.bending_stiffness=stiff[2]; s.air_damping=1.5; s.tension_damping=s.compression_damping=s.shear_damping=6; s.bending_damping=.5; s.vertex_group_mass='pin'; s.pin_stiffness=1; s.rest_shape_key=k
    c=m.collision_settings; c.use_collision=True; c.distance_min=.0025; c.collision_quality=4; c.friction=6; c.use_self_collision=True; c.self_distance_min=.003; m.point_cache.frame_start=1; m.point_cache.frame_end=end
    for f in range(1,end+1): sc.frame_set(f); out=o.evaluated_get(bpy.context.evaluated_depsgraph_get()) if f==end else None
    q=np.empty(len(Y)*3,np.float32); me=out.data; me.vertices.foreach_get('co',q); return q.reshape(-1,3).astype(float)
def cut(Y,F,loose):
    """the shape the cloth was sewn to: the worn shape without its small hollows, wider all round and no longer"""
    n=len(Y); A=lap(F,n); bd=np.zeros(n,bool); bd[np.unique(bedges(F))]=True; Q=Y.copy()
    for _ in range(80): Q=np.where(bd[:,None],Q,.5*Q+.5*(A@Q))
    N=vnorm(Q,F); 
    for _ in range(20): N=.5*N+.5*(A@N)
    N[:,1]*=ss(1.32,1.40,Q[:,1]); return Q+N/np.maximum(np.linalg.norm(N,axis=1,keepdims=True),.3)*loose[:,None]
def even_(Y,F,quads):
    """the same surface in quads of one size, so that no line of it is stiffer than another"""
    bpy.ops.wm.read_factory_settings(use_empty=True); o=add('even',Y,F); bpy.context.view_layer.objects.active=o; o.select_set(True); bpy.ops.object.quadriflow_remesh(mode='FACES',target_faces=quads,use_preserve_boundary=True,seed=1); me=o.data; V=np.array([v.co for v in me.vertices]); return V,[tuple(p.vertices) for p in me.polygons]
def tris(Q): return np.array([(q[0],q[i],q[i+1]) for q in Q for i in range(1,len(q)-1)])
def from_near(Q,X,A):
    d,i=cKDTree(X).query(Q,k=4); w=1/(d+1e-4)**2; w/=w.sum(1,keepdims=True); return (A[i]*w.reshape(w.shape+(1,)*(A.ndim-1))).sum(1)
def tailored(kind,over=None,quads=9000):
    """the garment as it hangs on the reference man, in even quads, with the weights of the skin beneath and its height on the rest body"""
    f,side,it=dict(shorts=(f_shorts,side_s,12),jersey=(f_jersey,side_j,10))[kind]; m=pattern(f,side,it,1); Y=garment(kind,m,REF,over); V,Q=even_(Y,m.F,quads); return m,Y,V,Q,from_near(V,Y,np.asarray(m.C@WS)),from_near(V,Y,m.C@XR)
def follow(S,S1,W,pose):
    """the shorts through the whole move, from where they hung to where they end, as the shirt feels them"""
    a,b=stand(S,W,REF,True),stand(S1,W,REF,True,MOVES[pose]); n=SETTLE+(MOVE+HOLD if pose!='stand' else 0); return [carried(a*(1-t)+b*t,W,between(MOVES['stand'],MOVES[pose],t)) for t in(float(ss(SETTLE,SETTLE+MOVE,f)) if pose!='stand' else min(1,f/12) for f in range(1,n+1))]
def fallen(kind,Y,W):
    """how far the cloth fell from Y standing, and its shapes in the four poses on the rest body, given the weights that carry it"""
    d={p:np.load(O+f'cloth_{p}.npz') for p in MOVES}; at=dict(shorts='S',jersey='J')[kind]; Q=d['stand'][at]; w=from_near(Q,Y,W); hung=d['stand'][kind]; rest=stand(hung,w,REF,True); near=lambda a:from_near(Y,Q,a)
    side=cKDTree(rest).query(rest*[-1,1,1])[1]; shape=[stand(d[p][kind],w,REF,True,MOVES[p])-rest for p in('crunch','reach','turn')]; shape.append(shape[2][side]*[-1,1,1]); shape[0]=shape[0]*(.5 if kind=='shorts' else .75); shape[1]=lifted(shape[1],rest,d['stand'][dict(shorts='Fs',jersey='Fj')[kind]]); 
    F=d['stand'][dict(shorts='Fs',jersey='Fj')[kind]]; return near(hung-Q),np.stack([near(pushout(rest+calm(q,F),F,XR,F0,.006)-rest) for q in shape])
def lifted(q,rest,F):
    """the shirt drawn up by raised arms: the fall gives how far, and the arms carry the shoulders and sleeves, where it bunched"""
    A=lap(F,len(q)); arm,x,y=j('upperArmL'),np.abs(rest[:,0]),rest[:,1]; low=ss(arm[1]-.06,arm[1]-.44,y)*ss(.24,.18,x); mean=np.median(q[y<HEM+.06],0)*[0,1,0]; q=q*.55+mean*.45
    for _ in range(40): q=.5*q+.5*(A@q)
    return q*low[:,None]
def calm(q,F):
    """a shape without single points that jumped"""
    A=lap(F,len(q)); q=np.clip(q,-.1,.1); bd=np.zeros(len(q),bool); bd[np.unique(bedges(F))]=True
    for k in range(30): q=np.where((bd|(k<3))[:,None],.5*q+.5*(A@q),q)
    return q
if __name__=='__main__':
    pose=sys.argv[1]; t0=time.time(); X=XR; ms,S0,S,Qs,Ws,rs=tailored('shorts',quads=4500); mj,J0,J,Qj,Wj,rj=tailored('jersey',(S0,ms.F)); Fs,Fj=tris(Qs),tris(Qj); print('verts',len(S),len(J),flush=True)
    keep=X[:,1]<j('head')[1]-.02; Fb=F0[keep[F0].all(1)&(np.abs(X[F0,0]).max(1)<j('handL')[0])]; u,i=np.unique(Fb,return_inverse=True); Fb=i.reshape(-1,3); Xb,Wb=X[u],WS[u]
    man=lambda path:dict(man=(carried(Xb,Wb,path[0]),Fb,[carried(Xb,Wb,p) for p in path]))
    S1=simulate('shorts',S,Qs,cut(S,Fs,.004+.024*ss(TOP-.05,LEG,rs[:,1])*ss(.0,.05,np.abs(rs[:,0]))),Ws,1.*(rs[:,1]>TOP-.022),man,STIFF[0],pose); print('shorts',time.time()-t0,flush=True)
    shown=follow(S,S1,Ws,pose); both=lambda path:dict(man(path),shorts=(shown[0],Fs,shown))
    ax=np.abs(rj[:,0]); loose=.002+(.012*ss(j('upperArmL')[1]-.05,j('upperArmL')[1]-.16,rj[:,1])+.007*ss(j('chest')[1],HEM,rj[:,1]))*ss(.24,.16,ax)+.010*ss(.21,.29,ax)
    J1=simulate('jersey',J,Qj,cut(J,Fj,loose),Wj,.12*ss(.19,.24,ax)*(pose=='reach'),both,STIFF[1],pose); print('jersey',time.time()-t0,flush=True)
    np.savez(O+f"cloth_{pose}{os.environ.get('TAG','')}.npz",shorts=S1,jersey=J1,Fs=Fs,Fj=Fj,S=S,J=J,Xb=carried(Xb,Wb,MOVES[pose]),Fb=Fb)
