import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from mh import *; from bones import *; from tpose import solve; from reg import fam,vnorm; import os
from scipy.spatial import ConvexHull
from roster import P as ROSTER,girths,frame
O=LAB+'/out/'
L=lod(1); F=L['faces'].astype(int); W,hand,head,foot=fam(L); m=model(1,True); SV=L['shape_vectors'][:45]
E=np.unique(np.sort(np.concatenate([F[:,:2],F[:,1:],F[:,[2,0]]]),1),axis=0)
def ss(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def lbsmats(s):
    ibp=torch.tensor(rig['inverse_bind_pose']); from mhr._torch_rig import _state_multiply
    T=_state_multiply(s[0],ibp); t,q,sc=T[:,:3],T[:,3:7],T[:,7]
    x,y,z,w=q.T; R=torch.stack([1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w),2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w),2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)],1).reshape(-1,3,3)*sc[:,None,None]
    return R.double().numpy(),t.double().numpy()
def blend(R,t,sw=L['skin_weights'],si=L['skin_indices']): return np.einsum('nk,nkij->nij',sw,R[si]),np.einsum('nk,nki->ni',sw,t[si])
def corr(Q): jp=m.character_torch.model_parameters_to_joint_parameters(torch.cat([Q,torch.zeros(1,117)],1)); return m.pose_correctives_model(jp)[0].detach().numpy(),jp
def ring(X,ax,c,keep):
    """points where the surface crosses the plane X[ax]=c"""
    a,b=X[E[:,0],ax]-c,X[E[:,1],ax]-c; k=(a*b<0)&keep[E].all(1); t=(a[k]/(a[k]-b[k]))[:,None]; return np.delete(X[E[k,0]]*(1-t)+X[E[k,1]]*t,ax,1)
def hull(p): h=ConvexHull(p); q=p[h.vertices]; return 100*np.linalg.norm(q-np.roll(q,-1,0),axis=1).sum()
def measure(X,J):
    """tape measurements in cm on the T-pose"""
    j=lambda n:J[JI[SRC[n]]]; H=X[:,1].max(); arm=np.abs(X[:,0])>j('upperArmL')[0]+.03; body=~arm; g={}; left=X[:,0]>.002
    ys=lambda a,b,n=9:np.linspace(a,b,n)
    g['neck']=min(hull(ring(X,1,y,np.abs(X[:,0])<.11)) for y in ys(j('neck')[1]+.02,j('head')[1]))
    g['chest']=max(hull(ring(X,1,y,body)) for y in ys(j('upperArmL')[1]-.135,j('upperArmL')[1]-.085,5))
    g['waist']=min(hull(ring(X,1,y,body)) for y in ys(j('hips')[1]+.07,j('hips')[1]+.24)); g['hip']=max(hull(ring(X,1,y,body)) for y in ys(j('thighL')[1]-.09,j('thighL')[1]+.03))
    c=j('thighL')[1]-.10; g['thigh']=max(hull(ring(X,1,y,left&body)) for y in ys(c-.05,c-.01,4)); a,b=j('calfL')[1],j('footL')[1]; g['calf']=max(hull(ring(X,1,y,left&body)) for y in ys(a+(b-a)*.12,a+(b-a)*.5))
    a,b,c=j('upperArmL')[0],j('foreArmL')[0],j('handL')[0]; g['arm']=max(hull(ring(X,0,x,left)) for x in ys(a+(b-a)*.42,a+(b-a)*.72)); g['forearm']=max(hull(ring(X,0,x,left)) for x in ys(b+(c-b)*.08,b+(c-b)*.4)); g['shoulder']=200*j('upperArmL')[0]; return g
def scanned():
    """the rest shape of a scanned athlete on the MHR rig: identity and what identity cannot say"""
    z=np.load(O+'fit.npz'); from scipy.spatial import cKDTree
    d=z['off'].astype(float)*(1-np.clip(1.6*head+1.6*hand+1.1*foot,0,1))[:,None]; bc=L['base_shape']/100
    d*=(1-np.exp(-((bc[:,0]/.05)**2+((bc[:,1]-.86)/.07)**2)**2)*(bc[:,2]>.02))[:,None]
    mir=cKDTree(L['base_shape']).query(L['base_shape']*[-1,1,1])[1]; return .5*(d+d[mir]*[-1,1,1]),z['idn'].astype(float),torch.tensor(z['par'])[None].float()
def posed(rest,P2,lin=None):
    _,sk=m(torch.zeros(1,45),P2,None); R,t=lbsmats(sk); A,b=blend(R,t); c,_=corr(P2); X=(np.einsum('nij,nj->ni',A,rest+c)+b)/100; J=sk[0,:,:3].numpy()/100; y=X[:,1].min(); return X-[0,y,0],J-[0,y,0]
BONE_SCALES=dict(shoulder='scale_shoulder_width',uparm='scale_uparms',forearm='scale_lowarms',hips='scale_hip_width',thigh='scale_uplegs',shank='scale_lowlegs',spine='scale_spine_length')
def bones(X,J):
    """joint spacings as hundredths of the height"""
    j=lambda n:J[JI[SRC[n]]]; d=lambda a,b:np.linalg.norm(j(a)-j(b)); k=100/X[:,1].max()
    return dict(shoulder=200*j('upperArmL')[0]/X[:,1].max(),uparm=k*d('upperArmL','foreArmL'),forearm=k*d('foreArmL','handL'),hips=200*j('thighL')[0]/X[:,1].max(),thigh=k*d('thighL','calfL'),shank=k*d('calfL','footL'),spine=k*(j('upperArmL')[1]-j('thighL')[1]))
RIDGE=4.
TAPE=('neck','chest','waist','hip','arm','forearm','thigh','calf')
if __name__=='__main__':
    D,I0,P0=scanned(); cache=O+'t_scan.npy'
    if not os.path.exists(cache): np.save(cache,solve(P0)[0].numpy())
    P2=torch.tensor(np.load(cache)); basis=SV[:20].transpose(1,2,0); soft=(1-np.clip(1.6*head+1.6*hand+1.6*foot,0,1))[:,None]
    neck=L['skin_weights']*np.isin(L['skin_indices'],[i for i,n in enumerate(JN) if 'neck' in n]); neck=ss(.05,.75,neck.sum(1)); a_,b_=(m(torch.zeros(1,45),torch.zeros_like(P2),None)[1][0,JI[n],:3].double().numpy() for n in('c_neck','c_head')); up=(b_-a_)/np.linalg.norm(b_-a_)
    slim={}
    def shape(p,c):
        """identity, what identity cannot say, the face, and a neck drawn in to its tape"""
        S=L['base_shape']+(basis@c)*soft+D+np.load(O+f"face_{p['id']}.npz")['d']; r=S-a_; r=r-(r@up)[:,None]*up; return S-r*(slim.get(p['id'],0)*neck)[:,None]
    def man(p,c,s):
        P3=P2.clone()
        for i,n in enumerate(BONE_SCALES.values()): P3[0,PI[n]]=float(s[i])
        X,J=posed(shape(p,c),P3); k=p['height']/X[:,1].max(); return X*k,J*k,P3,k
    for p in [q for q in ROSTER if len(sys.argv)<2 or q['id'] in sys.argv[1:]]:
        T,B_=girths(p),frame(p); c=I0[:20].copy(); s=np.array([float(P2[0,PI[n]]) for n in BONE_SCALES.values()])
        read=lambda c,s:(lambda X,J,*_:(np.array([bones(X,J)[n] for n in BONE_SCALES]),(lambda g:np.array([g[a] for a in TAPE]))(measure(X,J))))(*man(p,c,s))
        want,tape=np.array([B_[n] for n in BONE_SCALES]),np.array([T[a] for a in TAPE])
        for it in range(6):
            b0,g0=read(c,s); Js=np.stack([(read(c,s+.05*e)[0]-b0)/.05 for e in np.eye(len(s))],1); s=s+np.linalg.solve(Js.T@Js+.02*np.eye(len(s)),Js.T@(want-b0))
            b0,g0=read(c,s); Jc=np.stack([(read(c+.1*e,s)[1]-g0)/.1 for e in np.eye(20)],1)/tape[:,None]*100; e=100*(tape-g0)/tape; Wt=np.diag([.3,1,1,1,1,1,1.5,1.5]); A=Jc.T@Wt@Jc+RIDGE*np.eye(20); c=c+.9*np.linalg.solve(A,Jc.T@Wt@e-RIDGE*(c-I0[:20]))
        for _ in range(4): slim[p['id']]=slim.get(p['id'],0)+.9*(1-tape[0]/read(c,s)[1][0])
        b0,g0=read(c,s); X,J,P3,k=man(p,c,s)
        print(p['id'],'k %.3f'%k,'bones',dict(zip(BONE_SCALES,zip(b0.round(1),want.round(1)))),'tape',dict(zip(TAPE,zip(g0.round(1),tape.round(1)))),'coef',c.round(1),'scales',s.round(2),flush=True)
        np.savez(O+f"body_{p['id']}.npz",x=X,J=J,P2=P3.numpy(),k=k,c=c,shape=shape(p,c))
