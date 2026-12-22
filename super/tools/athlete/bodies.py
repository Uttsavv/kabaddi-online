import os
import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from mh import *; from bones import *; from tpose import solve; from reg import fam,vnorm; import faces
C2=np.load('out/ids2.npy')
# name, sculpt, height, head scale
BUILDS=[('raider','a55c995c',1.80,.97),('raider2','65836fbb',1.79,1.0),('corner','c370d7b2',1.93,.97),('cover','4539cc20',1.72,.98),('tall','9311f4f8',1.95,.96)]
FAT={'raider':(.10,.12,-.05),'raider2':(.12,.12,-.01),'corner':(.08,.14,.05),'cover':(.06,.12,.01),'tall':(.12,.14,-.01)}
L=lod(1); F=L['faces']; W,hand,head,foot=fam(L); m=model(1,True)
from mhr import FACE_EXPRESSION_NAMES as FE
def lbsmats(s):
    ibp=torch.tensor(rig['inverse_bind_pose']); from mhr._torch_rig import _state_multiply
    T=_state_multiply(s[0],ibp); t,q,sc=T[:,:3],T[:,3:7],T[:,7]
    x,y,z,w=q.T; R=torch.stack([1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w),2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w),2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)],1).reshape(-1,3,3)*sc[:,None,None]
    return R.double().numpy(),t.double().numpy()
def blend(R,t,sw=L['skin_weights'],si=L['skin_indices']): 
    return np.einsum('nk,nkij->nij',sw,R[si]),np.einsum('nk,nki->ni',sw,t[si])
def corr(P):
    q=torch.cat([P,torch.zeros(1,117)],1); jp=m.character_torch.model_parameters_to_joint_parameters(q); return m.pose_correctives_model(jp)[0].detach().numpy(),jp
if __name__=='__main__':
    S=L['shape_vectors'][:45]
    # check inverse LBS assumption
    for name,sc,H,hs in BUILDS:
        z=np.load(f'out/r_{sc}.npz'); P=torch.tensor(z['P'])[None].float(); I=torch.tensor(z['I'])[None].float(); s=float(z['s']); Rr=float(z['R'])
        R0=np.array([[1,0,0],[0,np.cos(Rr),-np.sin(Rr)],[0,np.sin(Rr),np.cos(Rr)]])
        x=((z['x']-z['T'])@R0)/s*100
        v,sk=m(I,P,None); R,t=lbsmats(sk); A,b=blend(R,t); c,_=corr(P)
        rest=np.linalg.solve(A,(x-b)[...,None])[...,0]-c
        b0=L['base_shape']+np.tensordot(I[0].numpy(),S,1)
        # genital region back to the smooth model surface
        d=rest-b0; bc=b0/100
        cr=np.exp(-((bc[:,0]/.05)**2+((bc[:,1]-.86)/.07)**2)**2)*(bc[:,2]>.02); d*=(1-cr)[:,None]
        hc=faces.coeffs(name,C2)
        rest=b0+d+np.tensordot(hc,S,1)+100*faces.delta(name,L['base_shape']/100)
        cache=f'out/t_{sc}.npy'
        if not os.path.exists(cache): np.save(cache,solve(P)[0].numpy())
        P2=torch.tensor(np.load(cache))
        _,sk=m(I,P2,None); R,t=lbsmats(sk); A,b=blend(R,t); c,_=corr(P2)
        X=(np.einsum('nij,nj->ni',A,rest+c)+b)/100; J=sk[0,:,:3].numpy()/100
        k=H/(X[:,1].max()-X[:,1].min())*1.0
        X[:,1]-=X[:,1].min()*1; J=J.copy(); y0=(np.einsum('nij,nj->ni',A,rest+c)+b)[:,1].min()/100; J[:,1]-=y0
        X*=k;J=J*k
        # head scale about head joint
        w=np.clip(W[:,[i for i,n in enumerate(JN) if n in('c_head','c_jaw','c_teeth','r_eye','l_eye') or 'tongue' in n]].sum(1)+.5*W[:,JI['c_neck_twist1_proc']],0,1)[:,None]
        o=J[JI['c_head']].copy(); X=X+(hs-1)*w*(X-o); 
        for jn in('c_jaw','r_eye','l_eye'): J[JI[jn]]=o+hs*(J[JI[jn]]-o)
        ff=FAT[name]
        def swell(X,ax,o,lo,hi,amt):
            t=(X@ax-lo)/(hi-lo); win=np.clip(np.minimum(t,1-t)*4,0,1); win=win*win*(3-2*win); r=(X-o)-((X-o)@ax)[:,None]*ax; return X+r*(win*amt)[:,None]*(1-hand[:,None])
        ex=np.array([1.,0,0]); ey=np.array([0,1.,0])
        for sg,sd in((1,'l_'),(-1,'r_')):
            a,b,c=[J[JI[sd+n]] for n in('uparm','lowarm','wrist')]; M=(sg*X[:,0]>abs(a[0]))
            Y=swell(X,ex*sg,a,abs(a[0])*.96,abs(b[0])*1.02,ff[0]); Y=swell(Y,ex*sg,b,abs(b[0])*.95,abs(c[0])*.98,ff[1]); X=np.where(M[:,None],Y,X)
        nk=J[JI['c_neck']]; hd=J[JI['c_head']]; Y=swell(X,ey,(nk+hd)/2,nk[1]-.03,hd[1]+.05,ff[2]); g=np.clip((.15-np.linalg.norm((X-(nk+hd)/2)[:,[0,2]],axis=1))/.08,0,1)[:,None]; X=X+(Y-X)*g*g*(3-2*g)
        print(name,'tot scale %.3f h %.3f headH %.3f shoulders %.3f'%(k,np.ptp(X[:,1]),X[:,1].max()-X[head>.9][:,1].min(),J[JI['l_uparm'],0]*2),flush=True)
        np.savez(f'out/b_{name}.npz',x=X,J=J,I=I.numpy()[0],hc=hc,P2=P2.numpy(),k=k,hs=hs)
