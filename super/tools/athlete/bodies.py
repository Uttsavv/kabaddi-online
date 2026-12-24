import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from mh import *; from bones import *; from tpose import solve; from reg import fam,vnorm; import os
from scipy.spatial import ConvexHull
from roster import P as ROSTER,girths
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
def athletic():
    """the MHR rest shape that lies on the MakeHuman athlete, and its proportions"""
    z=np.load(O+'r_mh.npz'); P=torch.tensor(z['P'])[None].float(); I=torch.tensor(z['I'])[None].float(); s=float(z['s']); a=float(z['R'])
    R0=np.array([[1,0,0],[0,np.cos(a),-np.sin(a)],[0,np.sin(a),np.cos(a)]]); x=((z['x']-z['T'])@R0)/s*100
    _,sk=m(I,P,None); R,t=lbsmats(sk); A,b=blend(R,t); c,_=corr(P); rest=np.linalg.solve(A,(x-b)[...,None])[...,0]-c
    d=rest-L['base_shape']; d*=(1-np.clip(1.6*head+1.6*hand+1.1*foot,0,1))[:,None]
    bc=L['base_shape']/100; d*=(1-np.exp(-((bc[:,0]/.05)**2+((bc[:,1]-.86)/.07)**2)**2)*(bc[:,2]>.02))[:,None]
    from scipy.spatial import cKDTree
    mir=cKDTree(L['base_shape']).query(L['base_shape']*[-1,1,1])[1]; d=.5*(d+d[mir]*[-1,1,1]); return d,P
def posed(rest,P2,lin=None):
    _,sk=m(torch.zeros(1,45),P2,None); R,t=lbsmats(sk); A,b=blend(R,t); c,_=corr(P2); X=(np.einsum('nij,nj->ni',A,rest+c)+b)/100; J=sk[0,:,:3].numpy()/100; y=X[:,1].min(); return X-[0,y,0],J-[0,y,0]
def swell(X,ax,o,lo,hi,amt,keep):
    """scales a stretch of a limb about its axis; amt(t) is the gain along it"""
    t=((X-o)@ax-lo)/(hi-lo); w=np.interp(t,*amt)*keep; r=(X-o)-((X-o)@ax)[:,None]*ax; return X+r*w[:,None]
if __name__=='__main__':
    D,P0=athletic(); cache=O+'t_mh.npy'
    if not os.path.exists(cache): np.save(cache,solve(P0,keep=[n for n in PN[6:30] if ('bend' in n or 'rz_flex' in n) and 'head' not in n])[0].numpy())
    P2=torch.tensor(np.load(cache)); pass
    import scipy.sparse as sp
    n=len(D); A=sp.coo_matrix((np.ones(2*len(E)),(np.r_[E[:,0],E[:,1]],np.r_[E[:,1],E[:,0]])),shape=(n,n)).tocsr(); LP=sp.diags(1/np.asarray(A.sum(1)).ravel())@A; skin=(1-np.clip(2*head+2*hand+2*foot,0,1))[:,None]
    for p in [q for q in ROSTER if len(sys.argv)<2 or q['id'] in sys.argv[1:]]:
        T=girths(p); T['shoulder']-=11.8; P3=P2.clone(); H=p['height'];
        for _ in range(4):
            X0,J0=posed(L['base_shape']+D+np.load(O+f"face_{p['id']}.npz")['d'],P3); g=measure(X0*H/X0[:,1].max(),J0*H/X0[:,1].max()); P3[0,PI['scale_shoulder_width']]+=1.4*(T['shoulder']-g['shoulder'])/g['shoulder']
        k=H/X0[:,1].max(); X,J=X0*k,J0*k; low=X.copy()
        for _ in range(60): low=.5*low+.5*(LP@low)
        N=vnorm(X,F); d=((X-low)*N).sum(1); wide=d.copy()
        for _ in range(160): wide=.5*wide+.5*(LP@wide)
        X=X+N*(d-wide)[:,None]*skin*(.75-.2*p['power']); j=lambda b:J[JI[SRC[b]]]
        for _ in range(40): w=np.exp(-((X[:,0]/.055)**2+((X[:,1]-j('thighL')[1]+.03)/.075)**2)**2)*(X[:,2]>.0); X=X+(.5*w)[:,None]*(LP@X-X)
        for it in range(7):
            g=measure(X,J); e=lambda a:float(np.clip(T[a]/g[a]-1,-.25,.25)); y0,y1,y2,y3=j('thighL')[1]-.05,j('hips')[1]+.15,j('upperArmL')[1]-.11,j('neck')[1]
            y=X[:,1]; tr=np.interp(y,[y0-.10,y0,y1-.05,y1+.03,y2,y2+.10,y3],[0,e('hip'),.25*e('hip')+.75*e('waist'),e('waist'),e('chest'),.6*e('chest'),0])*ss(j('upperArmL')[0]+.05,j('upperArmL')[0]-.02,np.abs(X[:,0]))
            c=np.interp(y,[y0,y1,y2],[-.01,.0,.0]); X=np.stack([X[:,0]*(1+tr),y,c+(X[:,2]-c)*(1+tr)],1)
            nk,hd=j('neck'),j('head'); o=.5*(nk+hd); X=swell(X,np.array([0,1.,0]),o,-.07,.05,([-.1,.2,.5,.8,1.1],[0,e('neck'),e('neck'),.8*e('neck'),0]),ss(.115,.07,np.hypot(X[:,0],X[:,2]-o[2])))
            for sg,S_ in((1,'L'),(-1,'R')):
                side=X[:,0]*sg>0; ex,ey=np.array([sg,0,0.]),np.array([0,-1.,0]); a,b,w=j('upperArm'+S_),j('foreArm'+S_),j('hand'+S_); la,lf=abs(b[0]-a[0]),abs(w[0]-b[0]); arm=side&(np.abs(X[:,0])>abs(a[0])*.8)
                X=swell(X,ex,a,0,la,([.05,.3,.55,.8,1.05],[0,.7*e('arm'),e('arm'),.8*e('arm'),0]),arm); X=swell(X,ex,b,0,lf,([-.12,.05,.22,.45,.8,1.],[0,.75*e('forearm'),e('forearm'),.9*e('forearm'),.35*e('forearm'),0]),arm*(1-hand))
                h,q,f=j('thigh'+S_),j('calf'+S_),j('foot'+S_); lt,lc=h[1]-q[1],q[1]-f[1]; leg=side&(X[:,1]<h[1]+.03); X=swell(X,ey,h,0,lt,([-.02,.22,.45,.75,.97],[0,e('thigh'),e('thigh'),.62*e('thigh'),0]),leg); X=swell(X,ey,q,0,lc,([-.05,.15,.32,.55,.85,1.],[0,.7*e('calf'),e('calf'),.85*e('calf'),.3*e('calf'),0]),leg*(1-foot))
        g=measure(X,J); print(p['id'],'k %.3f'%k,{a:(round(float(g[a]),1),round(float(T[a]),1)) for a in T},flush=True)
        np.savez(O+f"body_{p['id']}.npz",x=X,J=J,P2=P3.numpy(),k=k,g=np.array([g[a] for a in sorted(g)]))
