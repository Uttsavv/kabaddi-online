"""python scan.py: poses the MHR body on the scanned athlete and pulls its surface onto the scan. Reads LAB/dl/scan.npz (v, f in metres, z up), the realistic male of Blender Studio's Human Base Meshes."""
import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from mh import *
from scipy.spatial import cKDTree
def normals(v,f):
    n=torch.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]],dim=1); o=torch.zeros_like(v)
    for k in range(3): o=o.index_add(0,f[:,k],n)
    return torch.nn.functional.normalize(o,dim=1)
def main():
    torch.manual_seed(0); M=model(1); C=M.character_torch; F=M.faces.long(); L=lod(1); N=len(L['base_shape']); t=np.load(LAB+'/dl/scan.npz')
    T=np.stack([t['v'][:,0],t['v'][:,2],-t['v'][:,1]],1)*100; T[:,1]-=T[:,1].min(); Tt=torch.tensor(T,dtype=torch.float32); TN=normals(Tt,torch.tensor(t['f']).long()); tree=cKDTree(T); sub=np.random.default_rng(0).choice(len(T),25000,replace=False)
    e=torch.cat([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]); e=torch.unique(torch.sort(e,1).values,dim=0); one=torch.ones(len(e)); deg=torch.zeros(N).index_add(0,e[:,0],one).index_add(0,e[:,1],one)
    lap=lambda x:x-torch.zeros_like(x).index_add(0,e[:,0],x[e[:,1]]).index_add(0,e[:,1],x[e[:,0]])/deg[:,None]
    DIGITS=('pinky','ring','middle','index','thumb'); owned=lambda keys,skip='~':torch.tensor(sum(((L['skin_indices']==i)*L['skin_weights']).sum(1) for i,n in enumerate(JN) if any(k in n for k in keys) and skip not in n),dtype=torch.float32)
    hand=owned(('wrist',)+DIGITS,'twist'); head=owned(('head','jaw','teeth','tongue','eye')); names=PN[:204]; flex=[i for i,n in enumerate(names) if n.endswith('_flexible')]; digits=[i for i,n in enumerate(names) if any(k in n for k in DIGITS)]
    li=torch.tensor(rig['limit_parameter_index']).long(); la=torch.tensor(rig['limit_min']).float(); lb=torch.tensor(rig['limit_max']).float()
    idn=torch.zeros(45); idn[0]=-.5; idn[1]=-1.6; par=torch.zeros(204); off=torch.zeros(N,3); par[[PI['l_uparm_ry'],PI['r_uparm_ry']]]=-.45
    def body():
        jp=C.model_parameters_to_joint_parameters(torch.cat([par,torch.zeros(117)])[None]); sk=C.joint_parameters_to_skeleton_state(jp)
        return C.skin_points(skel_state=sk,rest_vertex_positions=C.blend_shape.forward(torch.cat([idn,torch.zeros(72)])[None])+M.pose_correctives_model(jp)+off[None])[0]
    for stage,(n,lr,loose,stiff) in enumerate(((60,.03,False,0),(160,.015,False,0),(80,.05,True,30.),(140,.03,True,6.))):
        idn.requires_grad_(True); par.requires_grad_(True); off.requires_grad_(loose)
        opt=torch.optim.Adam([dict(params=[idn],lr=1e-3 if loose else lr*2),dict(params=[par],lr=1e-3 if loose else lr)]+([dict(params=[off],lr=lr)] if loose else []))
        for it in range(n):
            v=body()
            if it%2==0:
                w=v.detach(); vn=normals(w,F); d,i=tree.query(w.numpy(),workers=-1); i=torch.tensor(i); ok=((vn*TN[i]).sum(1)>.4)&(torch.tensor(d)<(12,5,3,3)[stage]); wt=ok.float()*(1-(.3 if stage else .9)*hand)
                d2,b=cKDTree(w.numpy()).query(T[sub],workers=-1); b=torch.tensor(b); back=((vn[b]*TN[sub]).sum(1)>.4)&(torch.tensor(d2)<5)
            x=par[li]; loss=(wt*(((v-Tt[i])*TN[i]).sum(1)**2+.1*((v-Tt[i])**2).sum(1))).mean()+.5*(back.float()*((v[b]-Tt[sub])*vn[b]).sum(1)**2).mean()
            loss=loss+20*(torch.relu(la-x)**2+torch.relu(x-lb)**2).sum()+.003*(idn[:20]**2).sum()+.03*(idn[20:]**2).sum()+10*(par[flex]**2).sum()+.3*(par[digits]**2).sum()
            if loose: loss=loss+stiff*((lap(off)**2).sum(1)*(1+8*hand+2*head)).mean()*10+.02*((off**2).sum(1)*(1+30*hand)).mean()
            opt.zero_grad(); loss.backward(); opt.step()
        print(stage,'median mm %.2f'%(10*np.median(d)),flush=True)
    np.savez(LAB+'/out/fit.npz',idn=idn.detach(),par=par.detach(),off=off.detach())
if __name__=='__main__': main()
