import os
LAB=os.environ['ATHLETE_LAB']; MHR=os.environ.get('MHR_DIR',LAB+'/mhr'); REPO=os.path.abspath(__file__).split('/super/')[0]
import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from geo import *; from posetest import smoothW,lbs,solvepose; from weights import skinbones,HELP,SI as _SI
SI_=lambda n:_SI[n]
O=LAB+'/out/'
L=lod(1); F0=L['faces']; N0=len(L['base_shape']); B=load_builds(); W0=np.load(O+'weights.npz')['W']; WS=smoothW(W0,F0)
R=B['raider']; XR=R['X']; JR=R['J']; j=lambda n:JR[BI[n]]
LP=lap(F0,N0)
def relax(X,it):
    Y=X.copy()
    for k in range(it): Y=.5*Y+.5*(LP@Y)
    return Y
def f_jersey(X):
    n=j('neck'); hem=X[:,1]-(j('hips')[1]-.055)
    r=np.hypot(X[:,0]*.96,X[:,2]-.03); fr=ss(.0,.13,X[:,2]); neck=np.where(X[:,1]>n[1]-.2,np.maximum(r-(.090+.012*fr),(n[1]-.012-.100*fr-X[:,1])*.8),1); neck=np.where(X[:,1]>n[1]+.045,-1,neck)
    from scipy.spatial import cKDTree
    global _arm
    if '_arm' not in globals():
        g=sum(W0[:,SI_(n+S)]*k for S in 'LR' for n,k in(('upperArm',1),('upperTwist',1),('foreArm',1),('foreTwist',1),('hand',1),('shoulderH',.62),('elbowH',1),('thumb1',1),('thumb2',1),('index1',1),('index2',1),('fingers1',1),('fingers2',1)))
        mir=cKDTree(XR).query(XR*[-1,1,1])[1]; g=np.minimum(g,g[mir])
        for _ in range(25): g=.5*g+.5*(LP@g)
        _arm=(cKDTree(relax(XR,10)),g)
    d,i=_arm[0].query(X,k=6); w=1/(d+1e-4); g=(w*_arm[1][i]).sum(1)/w.sum(1)
    arm=np.maximum(np.where(X[:,1]>j('upperArmL')[1]+.0,.148-np.abs(X[:,0]),-.05),(.36+.56*ss(j('upperArmL')[1]-.02,j('upperArmL')[1]-.075,X[:,1])-g)*.22)
    return np.minimum(np.minimum(hem,neck),arm)
def f_shorts(X):
    top=j('hips')[1]+.085-X[:,1]; hem=X[:,1]-(j('thighL')[1]-.215); return np.minimum(np.minimum(top,hem),.3-np.abs(X[:,0]))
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
