import os
LAB=os.environ['ATHLETE_LAB']; MHR=os.environ.get('MHR_DIR',LAB+'/mhr'); REPO=os.path.abspath(__file__).split('/super/')[0]
from sheet import *; from reg import vnorm; from scipy.spatial import cKDTree; import scipy.sparse as sp, scipy.sparse.linalg as sl
from geo import adj
O=LAB+'/out/'
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=LAB+'/dl/lps/LeePerrySmith.glb'); bpy.context.view_layer.update()
o=max([q for q in bpy.context.scene.objects if q.type=='MESH'],key=lambda q:len(q.data.vertices)); me=o.data; me.calc_loop_triangles(); M=np.array(o.matrix_world)
V=np.array([v.co for v in me.vertices])@M[:3,:3].T+M[:3,3]; V=V[:,[0,2,1]]*[1,1,-1]; F=np.array([t.vertices for t in me.loop_triangles]); lt=np.array([t.loops for t in me.loop_triangles]); uv=np.array([u.uv for u in me.uv_layers[0].data])[lt]
print(V.shape,F.shape,V.min(0),V.max(0))
if __name__=='__main__':
    L=lod(1); S=L['shape_vectors']/100; X0=L['base_shape']/100; F0=L['faces']
    # crude alignment: crown height and nose tip
    top=V[:,1].max(); fr=V[np.argmax(V[:,2]-(abs(V[:,0])>.3*abs(V[:,0]).max())*99)]; print('nose',fr)
    m=X0[:,1]>1.5; Xh=X0; nose=Xh[np.argmax(Xh[:,2]*(Xh[:,1]>1.55))]; s=(Xh[:,1].max()-nose[1])/(top-fr[1]); Vs=(V-fr)*s+nose; print('scale',s,'nose',nose)
    N=vnorm(Vs,F); tree=cKDTree(Vs)
    from mhr import FACE_EXPRESSION_NAMES as FE
    hv=np.where((X0[:,1]>1.47))[0]; Sb=np.concatenate([S[20:40],S[[45+FE.index(n) for n in('eyesClosed_L','eyesClosed_R')]]*1.])
    sc=torch.zeros(1,requires_grad=True); R=torch.zeros(3,requires_grad=True); T=torch.zeros(3,requires_grad=True); C=torch.zeros(22,requires_grad=True)
    Xt=torch.tensor(X0[hv]).float(); St=torch.tensor(Sb[:,hv]).float(); piv=torch.tensor(nose-[0,0,.09]).float()
    opt=torch.optim.Adam([{'params':[C],'lr':.05},{'params':[sc,T],'lr':.001},{'params':[R],'lr':.004}])
    Fh=F0
    def cur():
        x=Xt+torch.einsum('k,kni->ni',C,St); K=torch.zeros(3,3); K=torch.stack([torch.stack([torch.zeros(()),-R[2],R[1]]),torch.stack([R[2],torch.zeros(()),-R[0]]),torch.stack([-R[1],R[0],torch.zeros(())])]); return (x-piv)@torch.matrix_exp(K).T*torch.exp(sc)+piv+T
    face=torch.tensor((1+3*((X0[hv][:,2]>.06)&(X0[hv][:,1]>1.55)))*(X0[hv][:,1]>1.5)).float()
    for it in range(500):
        x=cur(); xn=x.detach().numpy().astype(float); full=X0.copy(); full[hv]=xn; n=vnorm(full,F0)[hv]; d,i=tree.query(xn,k=6); cs=(N[i]*n[:,None]).sum(2); b=(d+(cs<.3)*.05).argmin(1); i=i[np.arange(len(xn)),b]; d=d[np.arange(len(xn)),b]
        r=x-torch.tensor(Vs[i]).float(); nn=torch.tensor(N[i]).float(); e=(r*nn).sum(1)**2+.05*(r**2).sum(1); w=face*torch.tensor(d<.03).float(); l=(w*e/(e.detach()+.004**2)).sum()/w.sum()+.004*(C[:20]**2).sum()/20+.02*((C[20:]-.8)**2).sum()
        opt.zero_grad(); l.backward(); opt.step()
        if it%100==0 or it==499: print(it,float(l),'med mm',np.median(d)*1000,C[20:].detach().numpy())
    x=cur().detach().numpy().astype(float); full=X0.copy(); full[hv]=x
    keep=np.ones(len(X0)); keep[hv]=0; keep=np.maximum(keep,(X0[:,1]<1.5)*1.)
    A=adj(F0,len(X0)); Lp=sp.diags(1/np.asarray(A.sum(1)).ravel())@A-sp.eye(len(X0)); LL=Lp.T@Lp; v0=full.copy(); y=v0.copy()
    for al,dm in((100,.02),(40,.02),(10,.015),(3,.01),(1,.008),(.3,.006),(.1,.006)):
        n=vnorm(y,F0); d,i=tree.query(y,k=10); cs=(N[i]*n[:,None]).sum(2); q=(d+(cs<.5)*1.).argmin(1); ii=i[np.arange(len(y)),q]; ok=(cs[np.arange(len(y)),q]>.5)&(d[np.arange(len(y)),q]<dm); off=((Vs[ii]-y)*N[ii]).sum(1,keepdims=True)*N[ii]; w=ok*(1-keep); K=sp.diags(w)+al*LL+sp.diags(keep*50+1e-6); y=v0+sl.splu(K.tocsc()).solve(w[:,None]*(y+off-v0)); print(al,'ok',ok[hv].mean(),1000*np.abs(off[w>0]).mean())
    np.savez(O+'lps.npz',y=y,v=Vs,f=F,uv=uv)
    from PIL import Image
    reset(); lights(); im=bpy.data.images.load(LAB+'/dl/lps/Map-COL.jpg'); mt=mat_clay(); nt=mt.node_tree; tx=nt.nodes.new('ShaderNodeTexImage'); tx.image=im; nt.links.new(tx.outputs[0],nt.nodes['Principled BSDF'].inputs['Base Color'])
    def tex(off,rot,m):
        a=add((Vs-nose)*4,F,m,off,rot); u=a.data.uv_layers.new(); u.data.foreach_set('uv',uv.ravel())
    tex((0,0,0),0,mt); tex((1.1,0,0),.8,mt); c=mat_clay(); fh=F0[(y[F0][:,:,1]>1.48).all(1)]
    tex((2.2,0,0),0,c); add((y-nose)*4,fh,c,(3.3,0,0)); add((y-nose)*4,fh,c,(4.4,0,0),.8)
    render(O+'lps.png',2000,560,(2.2,0),5.6,16)
