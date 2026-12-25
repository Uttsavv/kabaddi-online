import os,sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from geo import *
"""The shoe of Shopify's Materials Variants Shoe, LAB/dl/shoe.glb, drawn over each player's own foot."""
I=np.interp; TILE=(.437,.005,.558) # the shoe keeps its own unwrapping in one square of the gear page
PIECES=dict(sole=(400,95),upper=(820,150),tongue=(210,40),pull=(120,0),heel=(60,15),loop=(70,0),lace=(74,0)) # triangles near and far, a lace being one of seven
def pieces(V,F):
    """the name of every face's piece; eyelets and the maker's side strips are None"""
    from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
    n=len(V); l=connected_components(coo_matrix((np.ones(len(F)*2),(np.r_[F[:,0],F[:,1]],np.r_[F[:,1],F[:,2]])),(n,n)),False)[1]; out=np.full(len(F),'',dtype='U8'); laces=0
    for q in np.unique(l[F[:,0]]):
        f=l[F[:,0]]==q; a,b=V[F[f]].reshape(-1,3).min(0),V[F[f]].reshape(-1,3).max(0); w=b-a
        name='sole' if a[1]<.005 else 'upper' if w[2]>.2 else 'tongue' if w[2]>.09 else 'pull' if w[2]>.07 else ('heel' if w[0]>.03 else 'loop') if b[2]<.06 else 'lace' if w[0]>.04 else ''
        if name=='lace': name+=str(laces); laces+=1
        out[f]=name
    return out
def seen(V,F):
    """faces that some direction outside can see, and their neighbours"""
    from mathutils.bvhtree import BVHTree
    t=BVHTree.FromPolygons(V.tolist(),F.tolist()); c=V[F].mean(1); N=np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]]); N/=np.linalg.norm(N,axis=1,keepdims=True)+1e-20; r=np.random.default_rng(1).normal(size=(64,3)); r/=np.linalg.norm(r,axis=1,keepdims=True); o=c+N*2e-4
    v=np.array([any(d@N[i]>.1 and t.ray_cast(o[i].tolist(),d.tolist())[0] is None for d in r) for i in range(len(F))]); near=np.zeros(len(V),bool); near[F[v]]=True; return near[F].any(1)
def model():
    """welded vertices of a left shoe with the toe toward +z, faces, and the model's uv for every corner; its pictures go to LAB/out"""
    cache=LAB+'/out/shoe.npz'
    if not os.path.exists(cache):
        import bpy
        bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=LAB+'/dl/shoe.glb'); o=next(o for o in bpy.data.objects if o.type=='MESH'); me=o.data; me.calc_loop_triangles(); uv=np.empty(len(me.loops)*2,np.float32); me.uv_layers[0].data.foreach_get('uv',uv)
        V=np.array([o.matrix_world@v.co for v in me.vertices])[:,[1,2,0]]; F=np.array([t.vertices for t in me.loop_triangles]); u=uv.reshape(-1,2)[[list(t.loops) for t in me.loop_triangles]]; pic={}
        for i in bpy.data.images: a=np.empty(len(i.pixels),np.float32); i.pixels.foreach_get(a); pic[i.name.split('.')[0]]=(a.reshape(i.size[1],i.size[0],-1)[...,:3]*255+.5).astype(np.uint8)
        k,first,to=np.unique(np.round(V*1e5).astype(int),axis=0,return_index=True,return_inverse=True); V=V[first]; F=to.ravel()[F]; keep=(F[:,0]!=F[:,1])&(F[:,1]!=F[:,2])&(F[:,2]!=F[:,0]); F,u=F[keep],u[keep]; name=pieces(V-[0,V[:,1].min(),V[:,2].min()],F); keep=(name!='')&seen(V,F); F,u,name=F[keep],u[keep],name[keep]
        if V[V[:,2]>V[:,2].max()-.03,0].mean()>V[:,0].mean(): V=V*[-1,1,1]; F=F[:,::-1]; u=u[:,::-1]
        np.savez(cache,V=V-[0,V[:,1].min(),V[:,2].min()],F=F,uv=u,piece=name,**pic)
    return np.load(cache)
def shoe(m,X,J,sd):
    """the model's vertices moved so that its sole follows this foot and its collar this ankle"""
    sg=1 if sd=='L' else -1; ft=J[BI['foot'+sd]]; k=ft[1]/.091; P=X[(X[:,1]<.135*k)&(X[:,0]*sg>0)]*[sg,1,1]; low=P[P[:,1]<.05*k]; z0,z1=low[:,2].min()-.010,low[:,2].max()+.013; V=m['V']; long=V[:,2].max(); s=(z1-z0)/long; t=np.linspace(.02,.98,33)
    def slices(Q,y0,y1,at,wide):
        a=np.array([(lambda q:(q.min(),q.max()) if len(q)>3 else (np.nan,np.nan))(Q[(np.abs(Q[:,2]-z)<wide)&(Q[:,1]>y0)&(Q[:,1]<y1),0]) for z in at]); g=~np.isnan(a[:,0]); return np.stack([I(at,at[g],a[g,c]) for c in(0,1)],1)
    even=lambda a:np.convolve(np.pad(a,3,'edge'),np.ones(7)/7,'valid')
    own=slices(V,.02,.06,t*long,.012); foot=slices(P,-1,.05*k,z0+t*(z1-z0),.012); mid=even(foot.mean(1)); half=np.maximum(even(np.diff(own,axis=1)[:,0]/2*s),even(np.diff(foot,axis=1)[:,0]/2+.0035)*ss(1.0,.9,t)); was=even(own.mean(1)); had=even(np.diff(own,axis=1)[:,0]/2)
    u=V[:,2]/long; x=I(u,t,mid)+(V[:,0]-I(u,t,was))*I(u,t,half)/I(u,t,had); y=V[:,1]*s; z=z0+V[:,2]*s
    y=np.where(y<.045*s,y*.72,y-.045*s*.28)
    # the collar goes round the ankle, and the tongue lies on the instep
    up=ss(.045,.085,y)*ss(.62,.45,u); rim=V[(V[:,1]>.085)&(u<.42)]; ring=P[(P[:,1]>.070*k)&(P[:,1]<.095*k)]; c0=(rim[:,0].min()+rim[:,0].max())/2; c1=(ring[:,0].min()+ring[:,0].max())/2; x=x*(1-up)+up*(c1+(V[:,0]-c0)*max((np.ptp(ring[:,0])/2+.009)/(np.ptp(rim[:,0])/2),s*.94))
    t=m['F'][m['piece']=='tongue']; q=np.unique(t); q=q[np.abs(V[q,0])<.012]; hs=np.linspace(y[q].min(),y[q].max(),17); line=np.array([z[q][np.abs(y[q]-h)<.006].min() for h in hs]); G=X[(X[:,0]*sg>0)&(X[:,1]<.2)]; front=np.array([(lambda w:w[:,2].max())(G[(np.abs(G[:,1]-h)<.006)&(np.abs(np.abs(G[:,0])-c1)<.03)]) for h in hs])+.006
    d=even(np.minimum(front-line,0)); hl=z0+.05; z=z+I(y,hs,d)*ss(.045,.065,y)*np.clip((z-hl)/(I(y,hs,line)-hl),0,1)
    return np.stack([x*sg,y-.003,z],1)
