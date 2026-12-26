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
    a,b,c=j('upperArmL')[0],j('foreArmL')[0],j('handL')[0]; g['arm']=max(hull(ring(X,0,x,left)) for x in ys(a+(b-a)*.42,a+(b-a)*.72)); g['forearm']=max(hull(ring(X,0,x,left)) for x in ys(b+(c-b)*.08,b+(c-b)*.4)); g['ankle']=min(hull(ring(X,1,y,left&body)) for y in ys(j('calfL')[1]+(j('footL')[1]-j('calfL')[1])*.78,j('footL')[1]+.03,6)); g['wrist']=min(hull(ring(X,0,x,left)) for x in ys(c-.05,c+.005,6)); span=lambda q,a:100*np.ptp(q[:,a])
    seat=[ring(X,1,y,body) for y in ys(j('thighL')[1]-.10,j('thighL')[1]+.02)]; g['seatwide']=max(span(q,0) for q in seat); g['seatdeep']=max(span(q,1) for q in seat); g['chestdeep']=max(span(ring(X,1,y,body),1) for y in ys(j('upperArmL')[1]-.13,j('upperArmL')[1]-.09,4)); return g
def scanned():
    """the rest shape of a scanned athlete on the MHR rig: identity and what identity cannot say"""
    z=np.load(O+'fit.npz'); from scipy.spatial import cKDTree
    d=z['off'].astype(float)*(1-np.clip(1.6*head+1.6*hand+1.1*foot,0,1))[:,None]; bc=L['base_shape']/100
    d*=(1-np.exp(-((bc[:,0]/.05)**2+((bc[:,1]-.86)/.07)**2)**2)*(bc[:,2]>.02))[:,None]
    mir=cKDTree(L['base_shape']).query(L['base_shape']*[-1,1,1])[1]; return .5*(d+d[mir]*[-1,1,1]),z['idn'].astype(float),torch.tensor(z['par'])[None].float()
def posed(rest,P2,lin=None):
    _,sk=m(torch.zeros(1,45),P2,None); R,t=lbsmats(sk); A,b=blend(R,t); c,_=corr(P2); X=(np.einsum('nij,nj->ni',A,rest+c)+b)/100; J=sk[0,:,:3].numpy()/100; y=X[:,1].min(); return X-[0,y,0],J-[0,y,0]
BONE_SCALES=dict(neck='scale_neck_length',shoulder='scale_shoulder_width',uparm='scale_uparms',forearm='scale_lowarms',hips='scale_hip_width',thigh='scale_uplegs',shank='scale_lowlegs',spine='scale_spine_length',hand=('scale_l_hands','scale_r_hands'),foot='scale_foot_length')
def bones(X,J):
    """joint spacings as hundredths of the height"""
    j=lambda n:J[JI[SRC[n]]]; d=lambda a,b:np.linalg.norm(j(a)-j(b)); k=100/X[:,1].max()
    return dict(neck=k*d('neck','head'),shoulder=200*j('upperArmL')[0]/X[:,1].max(),uparm=k*d('upperArmL','foreArmL'),forearm=k*d('foreArmL','handL'),hips=200*j('thighL')[0]/X[:,1].max(),thigh=k*d('thighL','calfL'),shank=k*d('calfL','footL'),spine=k*(j('upperArmL')[1]-j('thighL')[1]),hand=k*(X[:,0].max()-j('handL')[0]),foot=k*np.ptp(X[(X[:,1]<.05)&(X[:,0]>0),2]))
RIDGE=4.
TAPE=('neck','chest','waist','hip','arm','forearm','thigh','calf')
SKULL=np.array([-.02,.03,.06]) # the scan's head is small against the survey, most of all front to back
HEADED=.55 # heads vary far less than statures
CUT_=.55 # how much deeper than the scan the lines between the muscles run on a trained man
LOCAL=('neck','wrist','ankle','arm','thigh','calf','seatwide','seatdeep','chestdeep') # what the identity space cannot reach alone, each drawn in or out where it is measured
if __name__=='__main__':
    D,I0,P0=scanned(); cache=O+'t_scan.npy'
    if not os.path.exists(cache): np.save(cache,solve(P0)[0].numpy())
    P2=torch.tensor(np.load(cache)); basis=SV[:20].transpose(1,2,0); soft=(1-np.clip(1.6*head+1.6*hand+1.6*foot,0,1))[:,None]
    J0_=m(torch.zeros(1,45),torch.zeros_like(P2),None)[1][0,:,:3].double().numpy(); at=lambda n:J0_[JI[SRC[n]]]; BS=L['base_shape']; bone=lambda *n:ss(.05,.75,(L['skin_weights']*np.isin(L['skin_indices'],[i for i,q in enumerate(JN) if any(k in q for k in n)])).sum(1))
    trunk=np.abs(BS[:,0])<at('upperArmL')[0]*1.25; band=lambda y,lo0,lo1,hi1,hi0:ss(y+lo0,y+lo1,BS[:,1])*ss(y+hi0,y+hi1,BS[:,1])*trunk; seat=band(at('thighL')[1],-30,-7,1,27); ribs=band(at('upperArmL')[1],-50,-14,-6,9)
    along=lambda a,b:(b-a)/np.linalg.norm(b-a); neck=(bone('neck'),J0_[JI['c_neck']],along(J0_[JI['c_neck']],J0_[JI['c_head']])); wrists=[(np.exp(-(((BS-at('hand'+q))@along(at('foreArm'+q),at('hand'+q))+1.)/4.)**4)*(np.linalg.norm(BS-at('hand'+q),axis=1)<12),at('hand'+q),along(at('foreArm'+q),at('hand'+q))) for q in 'LR']
    def limb(a,b,lo,hi,reach):
        o,u=at(a),along(at(a),at(b)); n=np.linalg.norm(at(b)-at(a)); t=(BS-o)@u/n; q=BS-o-((BS-o)@u)[:,None]*u; return ss(lo-.22,lo,t)*ss(hi+.2,hi,t)*ss(reach+5,reach,np.linalg.norm(q,axis=1))*ss(0,2.5,BS[:,0]*np.sign(o[0])),o,u
    skull=ss(.3,1.,head) if np.ndim(head) else bone('head'); limbs=[('arm',limb('upperArm'+q,'foreArm'+q,.42,.8,11)) for q in 'LR']+[('thigh',limb('thigh'+q,'calf'+q,.34,.66,15)) for q in 'LR']+[('calf',limb('calf'+q,'foot'+q,.18,.5,11)) for q in 'LR']+[('ankle',limb('calf'+q,'foot'+q,.80,.98,9)) for q in 'LR']
    from geo import lap
    SMOOTH=lap(F,len(BS))
    def even(q,n):
        for _ in range(n): q=SMOOTH@q
        return q
    nipple=at('upperArmL')[1]-15.5; blob=lambda x,y,a,b:np.exp(-((np.abs(BS[:,0])-x)/a)**2-((BS[:,1]-y)/b)**2)*(BS[:,2]>2); fold=even(np.clip(1.7*blob(7,nipple-1.5,9.5,7),0,1),5)[:,None]; cheek=blob(5.6,155.2,2.6,2.2)*(BS[:,2]<11.5)*ss(150.5,152.5,BS[:,1]); cheek=even(cheek,2)[:,None]
    lines=even((soft[:,0]>.98).astype(float)*(1-seat*.7)*ss(at('head')[1]-1,at('head')[1]-5,BS[:,1])*(1-.6*trunk*ss(at('upperArmL')[1]-4,at('upperArmL')[1]-9,BS[:,1]))*ss(2.5,6,np.linalg.norm(BS[:,:2]*[1,.5]-[0,.5*(at('thighL')[1]-9)],axis=1)),6)[:,None]*(1-fold)
    local={}
    def shape(p,c):
        """identity, what identity cannot say, the face, and the parts drawn to their measure"""
        S=BS+(basis@c)*soft+D+np.load(O+f"face_{p['id']}.npz")['d']; k=local.setdefault(p['id'],dict.fromkeys(LOCAL,0.)); out=S.copy()
        for name,(w,o,up) in [('neck',neck)]+[('wrist',q) for q in wrists]+limbs: r=S-o; r=r-(r@up)[:,None]*up; out+=r*(k[name]*w)[:,None]
        out=S+even(out-S,12); out=out+CUT_*lines*(out-even(out,10)); out=out+.8*fold*(even(out,45)-out); out=out-cheek*np.sign(BS[:,:1])*[1,0,0]*p.get('gaunt',.45)-cheek*[0,0,.5]*p.get('gaunt',.45); z0=at('thighL')[2]; out[:,0]+=S[:,0]*k['seatwide']*seat; out[:,2]+=(S[:,2]-z0)*k['seatdeep']*seat*np.where(S[:,2]<z0,1,.35); z1=at('spine2')[2]; out[:,2]+=(S[:,2]-z1)*k['chestdeep']*ribs; o=J0_[JI['c_head']]; return out+(S-o)*((1+SKULL)*(1.80/p['height'])**HEADED-1)*skull[:,None]
    def man(p,c,s):
        P3=P2.clone()
        for i,n in enumerate(BONE_SCALES.values()):
            for q in (n if isinstance(n,tuple) else (n,)): P3[0,PI[q]]=float(s[i])
        X,J=posed(shape(p,c),P3); k=p['height']/X[:,1].max(); return X*k,J*k,P3,k
    for p in [q for q in ROSTER if len(sys.argv)<2 or q['id'] in sys.argv[1:]]:
        T,B_=girths(p),frame(p); c=I0[:20].copy(); s=np.array([float(P2[0,PI[n[0] if isinstance(n,tuple) else n]]) for n in BONE_SCALES.values()])
        read=lambda c,s:(lambda X,J,*_:(np.array([bones(X,J)[n] for n in BONE_SCALES]),(lambda g:np.array([g[a] for a in TAPE]))(measure(X,J))))(*man(p,c,s))
        want,tape=np.array([B_[n] for n in BONE_SCALES]),np.array([T[a] for a in TAPE])
        def fix():
            for _ in range(2):
                X,J,*_q=man(p,c,s); g=measure(X,J); k=local[p['id']]
                for q in LOCAL: k[q]+=.7*(T[q]/g[q]-1)
        for it in range(7):
            b0,g0=read(c,s); Js=np.stack([(read(c,s+.05*e)[0]-b0)/.05 for e in np.eye(len(s))],1); s=s+np.linalg.solve(Js.T@Js+.02*np.eye(len(s)),Js.T@(want-b0)); fix()
            b0,g0=read(c,s); Jc=np.stack([(read(c+.1*e,s)[1]-g0)/.1 for e in np.eye(20)],1)/tape[:,None]*100; e=100*(tape-g0)/tape; Wt=np.diag([.05,2.5,1,1,1,1,1.5,1]); A=Jc.T@Wt@Jc+RIDGE*np.eye(20); c=c+.9*np.linalg.solve(A,Jc.T@Wt@e-RIDGE*(c-I0[:20])); fix()
        b0,g0=read(c,s); X,J,P3,k=man(p,c,s)
        print(p['id'],'k %.3f'%k,'bones',dict(zip(BONE_SCALES,zip(b0.round(1),want.round(1)))),'tape',dict(zip(TAPE,zip(g0.round(1),tape.round(1)))),'local',{q:round(v,2) for q,v in local[p['id']].items()},'got',{q:round(measure(X,J)[q],1) for q in LOCAL},'coef',c.round(1),'scales',s.round(2),flush=True)
        np.savez(O+f"body_{p['id']}.npz",x=X,J=J,P2=P3.numpy(),k=k,c=c,shape=shape(p,c))
