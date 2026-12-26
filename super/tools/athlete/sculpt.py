"""python sculpt.py: writes the finished bodies. What an athlete has that the fitted body lacks: a head carried over the shoulders, a trapezius that climbs the neck, collar bones, the notch between them, the cords of the neck and a flat belly."""
import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
import numpy as np
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation as Rt
from bones import *
BACK=8. # degrees the neck comes back while the eyes stay level
def upright(X,J,W):
    a,b=BI['neck'],BI['head']; r=Rt.from_euler('x',-BACK,degrees=True); up=W[:,a]+W[:,b]+W[:,BI['jaw']]; high=W[:,b]+W[:,BI['jaw']]; shift=r.apply(J[b]-J[a])+J[a]-J[b]
    turned=r.apply(X-J[a])+J[a]; Y=X+(up-high)[:,None]*(turned-X)+high[:,None]*shift; K=J.copy(); K[b]+=shift; K[BI['jaw']]+=shift; return Y,K
def line(P,path,steps=80):
    """distance of each point from a line through `path`, and how far along it the nearest place is"""
    path=np.asarray(path,float); s=np.concatenate([[0],np.cumsum(np.linalg.norm(np.diff(path,axis=0),axis=1))]); t=np.linspace(0,s[-1],steps); d,i=cKDTree(np.stack([np.interp(t,s,path[:,k]) for k in range(3)],1)).query(P); return d,t[i]/s[-1]
def onto(X,N,guide,ahead=True):
    """guide points moved to the skin they stand in front of"""
    ok=(N[:,2]>.1) if ahead else np.ones(len(X),bool); T=cKDTree(X[ok][:,:2]); return np.stack([X[ok][T.query(g,k=3)[1]].mean(0) for g in guide])
def muscled(X,N,q):
    """metres each point of the standing reference man moves; q: his joints"""
    g=lambda v,s:np.exp(-(v/s)**2); P=X*[1,1,1]; P[:,0]=np.abs(P[:,0]); M=N.copy(); M[:,0]*=np.sign(X[:,0]+1e-9); neck,arm,clav=q['neck'],q['upperArmL'],q['clavL']; D=np.zeros_like(X); fade=lambda t,a=.12,b=.12:np.clip(t/a,0,1)*np.clip((1-t)/b,0,1)
    xs=np.arange(.045,.225,.006); top=[]
    for x in xs: m=(np.abs(P[:,0]-x)<.007)&(P[:,1]>arm[1]-.02)&(P[:,1]<neck[1]+.16)&(M[:,1]>.35); i=np.flatnonzero(m)[np.argsort(-P[m,1])[:4]]; top.append(P[i].mean(0))
    top=np.array(top); want=np.interp(xs,[.045,.062,.080,.100,.125,.150,.175,.200,.225],neck[1]+np.array([.150,.104,.0875,.0725,.0585,.046,.034,.021,.004])); lift=np.clip(want-top[:,1],0,.03); lift[xs<.066]=0
    for _ in range(3): lift=np.convolve(np.pad(lift,1,'edge'),[.25,.5,.25],'valid')
    z=np.interp(P[:,0],xs,top[:,2]); y=np.interp(P[:,0],xs,top[:,1]); up=np.interp(P[:,0],xs,lift,left=0,right=0); D[:,1]+=up*g(np.minimum(P[:,2]-z,0),.075)*g(np.maximum(P[:,2]-z,0),.045)*g(np.minimum(P[:,1]-y,0),.07)*(P[:,1]>arm[1]-.06)
    side=np.clip(1-(P[:,1]-neck[1]-.075)/.085,0,1)**2*(P[:,1]>neck[1]+.060)*np.clip((P[:,1]-neck[1]-.060)/.02,0,1); D[:,0]+=np.sign(X[:,0])*.013*side*np.clip(M[:,0],0,1)*g(P[:,2]-neck[2]+.022,.040)*(P[:,0]<.085)
    bone=onto(P,M,[(.020,clav[1]+.004),(.055,clav[1]+.013),(.095,clav[1]+.028),(.135,clav[1]+.046)]); d,t=line(P,bone); f=fade(t,.05,.25)*(M[:,2]>0); D+=M*(.0062*g(d,.0095)*f)[:,None]
    over=onto(P,M,[(.050,clav[1]+.040),(.085,clav[1]+.052)]); d,t=line(P,over); D-=M*(.0065*g(d,.016)*(P[:,2]>.0))[:,None]
    under=onto(P,M,[(.060,clav[1]-.014),(.120,clav[1]+.008)]); d,_=line(P,under); D-=M*(.0028*g(d,.013)*(M[:,2]>0))[:,None]
    notch=onto(P,M,[(.0,clav[1]+.012)])[0]; D-=M*(.0075*g(np.linalg.norm(P-notch,axis=1),.013))[:,None]
    head=q['head']; cord=np.array([[.020,clav[1]+.012,notch[2]+.004],[.036,neck[1]+.045,notch[2]-.026],[.055,neck[1]+.095,neck[2]+.040],[.066,head[1]+.010,head[2]-.012]]); d,t=line(P,cord); D+=M*(.0042*g(d,.011)*fade(t,.08,.3))[:,None]
    low=q['spine1'][1]; front=np.clip(M[:,2]*1.6,0,1)
    D[:,2]-=.010*front*g(P[:,0],.12)*np.clip((P[:,1]-low+.13)/.09,0,1)*np.clip((low+.20-P[:,1])/.12,0,1)
    return D
DOWN=np.r_[.2,np.arange(.3,1.85,.1),1.95] # how far down the leg: 1 is the knee and 2 the ankle
LIMB=dict(front=[None,124,118,112,104,94,84,76,68,52,44,43,41,39,36,33,31,None],back=[None,-72,-74,-75,-74,-70,-65,-62,-64,-74,-84,-87,-84,-76,-66,-57,-51,None],outer=[None,82,92,97,96,89,78,70,64,66,71,73,70,62,52,44,37,None],inner=[None,-96,-94,-89,-82,-76,-71,-66,-52,-49,-54,-58,-56,-49,-40,-33,-28,None]) # millimetres from the line through the joints on the reference man
def down(X,q): h,k,a=q['thighL'][1],q['calfL'][1],q['footL'][1]; return np.where(X[:,1]>k,(h-X[:,1])/(h-k),1+(k-X[:,1])/(k-a))
def extents(X,F,q,mine):
    """how far a leg reaches to the front, back, outside and inside at each height"""
    E=np.unique(np.sort(np.concatenate([F[:,:2],F[:,1:],F[:,[2,0]]]),1),axis=0); E=E[mine[E].all(1)]; t=down(X,q); out=[]
    for u in DOWN: a,b=t[E[:,0]]-u,t[E[:,1]]-u; m=a*b<0; s=(a[m]/(a[m]-b[m]))[:,None]; p=X[E[m,0]]*(1-s)+X[E[m,1]]*s-q['calfL']; out.append((p[:,2].max(),p[:,2].min(),p[:,0].max(),p[:,0].min()))
    return 1000*np.array(out)
def straightened(ex):
    """for each height the stretch and the shift that put a leg on the line of its joints, front to back and side to side"""
    want=np.array([[h if w is None else w for w,h in zip(LIMB[n],ex[:,i])] for i,n in enumerate(LIMB)]).T; fit=[]
    for i in(0,2): a=(want[:,i]-want[:,i+1])/(ex[:,i]-ex[:,i+1]); fit+=[a,(want[:,i]-a*ex[:,i])/1000]
    return np.array(fit)
def limbed(X,N,q,fit,size):
    """the legs of a runner: straight from the side, slim from front to back, swept outside, a teardrop over a clear kneecap and a calf in two heads"""
    from scipy.interpolate import PchipInterpolator
    t=down(X,q); own=(t>DOWN[0])&(t<DOWN[-1])&(np.abs(X[:,0])<.3); sg=np.sign(X[:,0]+1e-9); k=q['calfL']; x,z=np.abs(X[:,0])-k[0],X[:,2]-k[2]; y=(X[:,1]-k[1])/size
    ad,bd,aw,bw=[PchipInterpolator(DOWN,v)(np.clip(t,DOWN[0],DOWN[-1])) for v in fit]; x,z=aw*x+bw*size,ad*z+bd*size; Y=X.copy(); Y[own]=np.column_stack([sg*(x+k[0]),X[:,1],z+k[2]])[own]; x,z=x/size,z/size
    ahead,behind,out=np.clip(N[:,2]*1.5,0,1),np.clip(-N[:,2]*1.5,0,1),np.clip(N[:,0]*sg*1.5,0,1); g=lambda v,s:np.exp(-(v/s)**2); r=np.hypot(x-.006,(y-.006)/1.15)
    d=ahead*(.0042*g(r,.022)-.0022*g(r-.036,.012)+.0030*g(np.hypot(x-.005,y+.058),.014)+.0065*g(x+.036,.022)*g(y-.058,.034)+.0045*g(x-.044,.020)*g(y-.105,.055)-.0034*g(x-.004,.015)*g(y-.058,.024))
    d+=behind*(.0050*g(x+.024,.020)*g(t-1.30,.13)+.0042*g(x-.030,.020)*g(t-1.24,.12)-.0030*g(x-.003,.010)*g(t-1.28,.16)-.0028*g(t-1.52,.045)-.0036*g(x,.017)*g(t-.98,.08))
    d-=out*.0030*g(z+.012,.011)*np.clip((t-.3)/.15,0,1)*np.clip((.92-t)/.12,0,1); return Y,(d*own*size)[:,None]*N
if __name__=='__main__':
    from geo import *; from posetest import solvepose; from weights import skinbones,flexed,roots
    O=LAB+'/out/'; Z=np.load(O+'weights.npz'); W,C=Z['W'],Z['C']; F=lod(1)['faces']; A=lap(F,len(W)); POSE=dict(upperArmL=(0,-8,-76),upperArmR=(0,8,76),foreArmL=(0,-14,0),foreArmR=(0,14,0),thighL=(0,0,5),thighR=(0,0,-5)); raw={b:dict(np.load(O+f'body_{b}.npz')) for b in BUILDN}; made={b:upright(z['worn'],z['J'][[JI[SRC[k]] for k in BN]],W) for b,z in raw.items()}
    X,J=made[REF]; G=solvepose(POSE,J); R,t=flexed(*skinbones(*G),C,None,1.); T=np.einsum('nb,bij->nij',W,R[0]); Y=np.einsum('nij,nj->ni',T,X)+W@(t[0]-np.einsum('bij,bj->bi',R[0],roots(J))); D=muscled(Y,vnorm(Y,F),{k:v[0] for k,v in G[1].items()})
    for _ in range(2): D=.6*D+.4*(A@D)
    D=np.linalg.solve(T,D[...,None])[...,0]
    body={b:made[b][0]+D*float(z['k'])/float(raw[REF]['k'])*(.85+.35*BY[b]['power']) for b,z in raw.items()}; joints={b:{k:J[BI[k]] for k in('thighL','calfL','footL')} for b,(_,J) in made.items()}; fit=straightened(extents(body[REF],F,joints[REF],W[:,[BI[n] for n in('thighL','thighTwistL','calfL','footL')]].sum(1)>.3))
    for b,z in raw.items():
        J=made[b][1]; X,M=limbed(body[b],vnorm(body[b],F),joints[b],fit,BY[b]['height']/BY[REF]['height'])
        for _ in range(2): M=.7*M+.3*(A@M)
        z.update(made=X+M,joints=J); np.savez(O+f'body_{b}.npz',**z)
