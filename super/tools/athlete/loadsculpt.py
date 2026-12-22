import os
LAB=os.environ['ATHLETE_LAB']; MHR=os.environ.get('MHR_DIR',LAB+'/mhr'); REPO=os.path.abspath(__file__).split('/super/')[0]
import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from clay import *; import bpy
from scipy.spatial import cKDTree
def load(p):
    reset(); bpy.ops.import_scene.gltf(filepath=LAB+f'/obja/glb/{p}.glb'); bpy.context.view_layer.update()
    V=[];F=[];n=0
    for o in bpy.context.scene.objects:
        if o.type!='MESH' or 'yes' in o.name.lower(): continue
        me=o.data; me.calc_loop_triangles(); v=np.empty(len(me.vertices)*3); me.vertices.foreach_get('co',v); M=np.array(o.matrix_world); v=v.reshape(-1,3)@M[:3,:3].T+M[:3,3]
        t=np.empty(len(me.loop_triangles)*3,int); me.loop_triangles.foreach_get('vertices',t); V.append(v);F.append(t.reshape(-1,3)+n); n+=len(v)
    V=np.concatenate(V);F=np.concatenate(F)
    V=V[:,[0,2,1]]*[1,1,-1]
    k=np.round(V/(np.ptp(V[:,1])*1e-6)).astype(np.int64); _,i,inv=np.unique(k,axis=0,return_index=True,return_inverse=True); V=V[i];F=inv.ravel()[F]; F=F[(F[:,0]!=F[:,1])&(F[:,1]!=F[:,2])&(F[:,0]!=F[:,2])]
    # biggest component
    from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
    e=np.concatenate([F[:,:2],F[:,1:]]); _,lab=connected_components(coo_matrix((np.ones(len(e)),(e[:,0],e[:,1])),shape=(len(V),)*2),directed=False)
    big=np.bincount(lab).argmax(); keep=lab==big; m=np.cumsum(keep)-1; F=m[F[keep[F[:,0]]]]; V=V[keep]
    s=1.8/np.ptp(V[:,1]); V=(V-[(V[:,0].min()+V[:,0].max())/2,V[:,1].min(),np.median(V[:,2])])*s
    n=np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]]); N=np.zeros_like(V)
    for j in range(3): np.add.at(N,F[:,j],n)
    N/=np.linalg.norm(N,axis=1,keepdims=True)+1e-12
    return V.astype(np.float32),F.astype(np.int32),N.astype(np.float32)
if __name__=='__main__':
    for p in sys.argv[1:]:
        V,F,N=load(p); c=np.median(V,0); out=(N*(V-[0,1,0])*[1,0,1]).sum(1).mean(); print(p,V.shape,F.shape,V.min(0),V.max(0),'outward',out); np.savez(LAB+f'/out/s_{p}.npz',v=V,f=F,n=N)
