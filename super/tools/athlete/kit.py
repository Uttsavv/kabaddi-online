import os
LAB=os.environ['ATHLETE_LAB']; MHR=os.environ.get('MHR_DIR',LAB+'/mhr'); REPO=os.path.abspath(__file__).split('/super/')[0]
import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from geo import *; from posetest import smoothW,lbs,solvepose; from weights import skinbones,HELP,SI as _SI
SI_=lambda n:_SI[n]
O=LAB+'/out/'
L=lod(1); F0=L['faces']; N0=len(L['base_shape']); B=load_builds(); W0=np.load(O+'weights.npz')['W']; WS=smoothW(W0,F0)
R=B[REF]; XR=R['X']; JR=R['J']; j=lambda n:JR[BI[n]]
LP=lap(F0,N0)
def relax(X,it):
    Y=X.copy()
    for k in range(it): Y=.5*Y+.5*(LP@Y)
    return Y
SLEEVE=.150 # from the shoulder joint along the arm
def f_jersey(X):
    """signed distance inside the jersey: crew neck, short sleeves, tucked into the waistband"""
    n=j('neck'); hem=X[:,1]-(j('hips')[1]+.066); fr=ss(-.01,.12,X[:,2])
    r=np.hypot(X[:,0]*.98,X[:,2]-(n[2]+.004)); neck=np.where(X[:,1]>n[1]-.2,np.maximum(r-(.059+.004*fr),(n[1]+.034-.050*fr-X[:,1])*.8),1); neck=np.where(X[:,1]>n[1]+.06,-1,neck)
    return np.minimum(np.minimum(hem,neck),j('upperArmL')[0]+SLEEVE-np.abs(X[:,0]))
def f_shorts(X):
    top=j('hips')[1]+.112-X[:,1]; hem=X[:,1]-(j('thighL')[1]-.175); return np.minimum(np.minimum(top,hem),.3-np.abs(X[:,0]))
def side_j(X): return X[:,2]-.03
def side_s(X): return X[:,2]+.012
def pattern(f,side,it,sub):
    Xs=relax(XR,it); m=CM.of(F0,N0)
    pre=f(Xs); m.F=m.F[(pre[m.F]>-.05).any(1)]; m=m.compact()
    for _ in range(sub): m=m.subdiv()
    Y=m.C@Xs; A=lap(m.F,len(Y))
    for _ in range(3*sub): Y=.5*Y+.5*A@Y
    q,_=m.split(f(Y)); m2=m.clip(f(Y)); 
    Y2=m2.C@Xs; A=lap(m2.F,len(Y2)); be=np.unique(bedges(m2.F)); Y3=Y2.copy()
    for _ in range(3*sub): Z=.5*Y3+.5*A@Y3; Z[be]=Y3[be]; Y3=Z
    from scipy.sparse.csgraph import connected_components
    _,cl=connected_components(adj(m2.F,len(Y3)),directed=False); big=np.bincount(cl).argmax(); m2.F=m2.F[cl[m2.F[:,0]]==big]
    m3,g=m2.split(side(Y3)); m3=m3.compact(); m3.lab=g.astype(int); return m3
def smooth_surface(m,Xs,it):
    Y=m.C@Xs; A=lap(m.F,len(Y)); E=bedges(m.F); n=len(Y); Eb=sp.coo_matrix((np.ones(len(E)),(E[:,0],E[:,1])),shape=(n,n)).tocsr(); Eb=((Eb+Eb.T)>0).astype(float); d=np.asarray(Eb.sum(1)).ravel(); bd=d>0; Lb=sp.diags(1/np.maximum(d,1))@Eb
    for _ in range(it): Y=np.where(bd[:,None],.5*Y+.5*(Lb@Y),.5*Y+.5*(A@Y))
    return Y

def pushout(Y,F,V,VF,d,it=6,avoid=None,sm=4):
    """moves garment points outside body V by d, spreading the correction smoothly"""
    m=CM.of(VF,len(V)).subdiv(); Vd=m.C@V; Nd=vnorm(Vd,m.F)
    if avoid is not None: k=(m.C@avoid)<.5; Vd,Nd=Vd[k],Nd[k]
    from scipy.spatial import cKDTree
    T=cKDTree(Vd); A=lap(F,len(Y)); Y=Y.copy(); N=vnorm(Y,F)
    for _ in range(it):
        dd,i=T.query(Y,k=8); cs=(Nd[i]*N[:,None]).sum(2); b=(dd+(cs<0)*.05).argmin(1); i=i[np.arange(len(Y)),b]
        sd=((Y-Vd[i])*Nd[i]).sum(1); c=Nd[i]*np.clip(d-sd,0,.04)[:,None]; mx=np.linalg.norm(c,axis=1)
        for _ in range(sm): c=np.where((mx>1e-6)[:,None],.7*c+.3*(A@c),.5*c+.5*(A@c))
        Y+=c
    return Y
def smooth_rim(Y,F,it=30,band=4):
    E=bedges(F); n=len(Y); Eb=sp.coo_matrix((np.ones(len(E)),(E[:,0],E[:,1])),shape=(n,n)).tocsr(); Eb=((Eb+Eb.T)>0).astype(float); d=np.asarray(Eb.sum(1)).ravel(); bd=d>0; Lb=sp.diags(1/np.maximum(d,1))@Eb; A=lap(F,n)
    w=bd.astype(float)
    for _ in range(band): w=np.maximum(w,.75*(A@w)*1.3); w=np.clip(w,0,1)
    w=np.where(bd,1,w*.5); Y=Y.copy()
    for _ in range(it): Y=np.where(bd[:,None],.5*Y+.5*(Lb@Y),Y+(.5*w)[:,None]*(A@Y-Y))
    return Y
def pose(t):
    """arms hanging, legs a little apart and bent: where cloth and occlusion are judged"""
    return dict(upperArmL=(0,-14*t,-66*t),upperArmR=(0,14*t,66*t),foreArmL=(0,-22*t,0),foreArmR=(0,22*t,0),thighL=(-16*t,0,9*t),thighR=(-16*t,0,-9*t),calfL=(18*t,0,0),calfR=(18*t,0,0),chest=(3*t,0,0))
def garment(name,m,b):
    """fitted cloth: the smoothed body moved out by the ease of each zone"""
    X=B[b]['X']; Jb=B[b]['J']; g=lambda n:Jb[BI[n]]; Y=smooth_surface(m,relax(X,16),10); A=lap(m.F,len(Y)); bd=np.zeros(len(Y),bool); bd[np.unique(bedges(m.F))]=True; x,y,z=XR_[name].T if name in XR_ else (m.C@relax(XR,16)).T
    if name=='jersey':
        w=(~bd)*ss(.19,.15,np.abs(x))
        for _ in range(4):
            for _ in range(24): Y=Y+(.5*w)[:,None]*(A@Y-Y)
            Y=pushout(Y,m.F,X,F0,.002)
        o=.0055-.0020*ss(1.34,1.18,y)*ss(.19,.15,np.abs(x))+.0015*ss(.22,.29,np.abs(x)); k=ss(j('hips')[1]+.135,j('hips')[1]+.105,y); o=o*(1-k)+.0010*k; d=.0030*(1-k)+.0008*k
    else:
        t=ss(j('thighL')[1]+.03,j('thighL')[1]-.17,y); w=(~bd)*1.
        for _ in range(6): # hangs straight across the hollows of the hips and between the legs
            for _ in range(30): Y=Y+(.5*w)[:,None]*(A@Y-Y)
            Y=pushout(Y,m.F,X,F0,.004)
        o=.0045+.0100*t; d=.0066
    Y=Y+vnorm(Y,m.F)*o[:,None]; Y=pushout(Y,m.F,X,F0,d); Y=smooth_rim(Y,m.F,10); up=lambda v:g('hips')[1]+(v-j('hips')[1])*(g('neck')[1]-g('hips')[1])/(j('neck')[1]-j('hips')[1]); e=ss(j('hips')[1]+.050,j('hips')[1]+.085,y)+ss(j('thighL')[1]-.135,j('thighL')[1]-.165,y) if name=='shorts' else 0*y; Y[:,1]+=e*(np.where(y>j('hips')[1],up(y),g('thighL')[1]+(y-j('thighL')[1])*B[b]['k']/R['k'])-Y[:,1]); Y+=vnorm(Y,m.F)*(.0022*ss(j('hips')[1]+.055,j('hips')[1]+.068,y)*(name=='shorts'))[:,None]; k=np.exp(-((Y[:,1]-g('hips')[1]-.130*B[b]['k'])/.045)**2); Y[:,0]-=np.sign(Y[:,0])*.013*k*ss(.04,.12,np.abs(Y[:,0])); return Y # drawn in at the waistband
XR_={}
