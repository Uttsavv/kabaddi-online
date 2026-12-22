import os,sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
"""Lean athlete from the MakeHuman base mesh and targets (CC0), as a dense surface for reg.py."""
from sheet import *; from reg import vnorm
LAB=os.environ['ATHLETE_LAB']; D=LAB+'/dl/mh/'
V=[];Q=[];g=''
for l in open(D+'base.obj'):
    p=l.split()
    if not p: continue
    if p[0]=='v': V.append([float(x) for x in p[1:4]])
    if p[0]=='g': g=p[1]
    if p[0]=='f' and g=='body': Q.append([int(x.split('/')[0])-1 for x in p[1:5]])
V=np.array(V)/10; Q=np.array(Q)
def tg(n):
    d=np.zeros_like(V)
    for l in open(D+n+'.target'):
        if l[0]=='#' or not l.strip(): continue
        a=l.split(); d[int(a[0])]=[float(x)/10 for x in a[1:4]]
    return d
X=V+tg('caucasian-male-young')+tg('universal-male-young-maxmuscle-averageweight'); u,i=np.unique(Q,return_inverse=True); X=X[u]; q=i.reshape(Q.shape)
X=X-[0,X[:,1].min(),0]; X*=1.8/X[:,1].max()
reset(); ob=add(X,q,mat_clay()); s=ob.modifiers.new('s','SUBSURF'); s.levels=2
dg=bpy.context.evaluated_depsgraph_get(); me=ob.evaluated_get(dg).to_mesh(); v=np.empty(len(me.vertices)*3); me.vertices.foreach_get('co',v); v=v.reshape(-1,3)[:,[0,2,1]]*[1,1,-1]
me.calc_loop_triangles(); f=np.empty(len(me.loop_triangles)*3,np.int32); me.loop_triangles.foreach_get('vertices',f); f=f.reshape(-1,3)
n=vnorm(v,f); np.savez(LAB+'/out/s_mh.npz',v=v.astype(np.float32),f=f,n=n.astype(np.float32)); print(v.shape,f.shape)
