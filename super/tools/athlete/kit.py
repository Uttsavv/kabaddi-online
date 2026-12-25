import os
LAB=os.environ['ATHLETE_LAB']; MHR=os.environ.get('MHR_DIR',LAB+'/mhr'); REPO=os.path.abspath(__file__).split('/super/')[0]
import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from geo import *; from roster import BY; from posetest import smoothW,lbs,solvepose; from weights import skinbones,flexed,roots,ALLB
O=LAB+'/out/'
L=lod(1); F0=L['faces']; N0=len(L['base_shape']); B=load_builds(); W0=np.load(O+'weights.npz')['W']; WS=W0; NB=len(ALLB)
R=B[REF]; XR=R['X']; JR=R['J']; j=lambda n:JR[BI[n]]
LP=lap(F0,N0)
def weld(P): return np.unique(np.round(P*2e5).astype(np.int64),axis=0,return_inverse=True)[1].ravel()
def vnorm_uv(P,F):
    i=weld(P); F=np.asarray(F,int); n=i.max()+1; Q=np.zeros((n,3)); Q[i]=P; return vnorm(Q,i[F])[i]
def relax(X,it):
    Y=X.copy()
    for k in range(it): Y=.5*Y+.5*(LP@Y)
    return Y
TOP,HEM,LEG=j('thighL')[1]+.080,j('thighL')[1]-.042,j('thighL')[1]-.222 # top of the shorts under the shirt, hem of the shirt, hem of the shorts
SLEEVE=.150 # from the shoulder joint along the arm
def f_jersey(X):
    """signed distance inside the jersey: crew neck, short sleeves, hanging over the shorts"""
    n=j('neck'); hem=X[:,1]-HEM
    collar=n[1]+.056-.088*ss(-.03,.125,X[:,2]); round_=(np.hypot(X[:,0]/.071,(X[:,2]-n[2]+.006)/.070)-1)*.071; neck=np.where(X[:,1]>n[1]+.105,-1,np.maximum(collar-X[:,1],round_))
    return np.minimum(np.minimum(hem,neck),j('upperArmL')[0]+SLEEVE-np.abs(X[:,0]))
def f_shorts(X):
    top=TOP-X[:,1]; hem=X[:,1]-LEG; return np.minimum(np.minimum(top,hem),.3-np.abs(X[:,0]))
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
HANG=dict(upperArmL=(0,-8,-60),upperArmR=(0,8,60),foreArmL=(0,-14,0),foreArmR=(0,14,0),thighL=(0,0,5),thighR=(0,0,-5))
def stand(X,W,b,back=False,pose=HANG):
    """points carried from the rest shape to a man standing with his arms hanging, or back"""
    R_,t_=flexed(*skinbones(*solvepose(pose,B[b]['J'])),C_,None,BY[b]['height']/BY[REF]['height']); A=np.einsum('nb,bij->nij',W,R_[0]); o=W@(t_[0]-np.einsum('bij,bj->bi',R_[0],roots(B[b]['J']))); return np.linalg.solve(A,(X-o)[...,None])[...,0] if back else np.einsum('nij,nj->ni',A,X)+o
def iron(Y,F):
    """creases left by carrying cloth back to the rest shape smoothed out, the rest untouched"""
    A=lap(F,len(Y)); a=adj(F,len(Y)); Y=Y.copy(); bd=np.zeros(len(Y),bool); bd[np.unique(bedges(F))]=True
    for _ in range(12):
        n=np.cross(Y[F[:,1]]-Y[F[:,0]],Y[F[:,2]]-Y[F[:,0]]); n/=np.linalg.norm(n,axis=1,keepdims=True)+1e-12; v=vnorm(Y,F); w=np.zeros(len(Y)); np.maximum.at(w,F.ravel(),np.repeat(ss(.9,.6,(n[:,None]*v[F]).sum(2).min(1)),3))
        for _ in range(3): w=np.maximum(w,.8*(a@w>.3))
        w[bd]=0
        for _ in range(6): Y+=(.5*w)[:,None]*(A@Y-Y)
    return Y
C_=np.load(O+'weights.npz')['C']
TRUNK=np.abs(XR[:,0])<j('upperArmL')[0]*1.02; TURN=np.linspace(-np.pi,np.pi,73)
def drape(Y,clouds,lo,hi,zc,hang,fall):
    """cloth round the trunk hangs from its widest places: slices of the body closed over their hollows, then hung down from one another"""
    from scipy.spatial import ConvexHull; from scipy.ndimage import gaussian_filter
    ys=np.arange(lo,hi+.008,.008); P=np.concatenate(clouds); R_=np.zeros((len(ys),len(TURN)-1)); mid=TURN[:-1]; u=np.stack([np.sin(mid),np.cos(mid)],1)
    for i,y in enumerate(ys):
        q=P[np.abs(P[:,1]-y)<.009][:,[0,2]]-[0,zc]; h=ConvexHull(q).equations; d=u@h[:,:2].T; R_[i]=np.where(d>1e-6,-h[:,2]/np.where(d>1e-6,d,1),9).min(1)
    if hang:
        full=R_.copy()
        for k in range(len(mid)):
            e=ConvexHull(np.concatenate([np.stack([ys,R_[:,k]],1),[[ys[0],0],[ys[-1],0]]])); v=e.vertices; v=v[R_[np.clip(v,0,len(ys)-1),k]>0]; v=np.sort(v[v<len(ys)]); full[:,k]=np.interp(ys,ys[v],R_[v,k])
        R_=R_+(full-R_)*(hang+(1-hang)*ss(.12,.0,ys-lo))[:,None]
    for i in range(len(ys)-2,-1,-1): R_[i]=np.maximum(R_[i],R_[i+1]-fall)
    R_=gaussian_filter(R_,(1.5,1.2),mode=('nearest','wrap')); a=np.arctan2(Y[:,0],Y[:,2]-zc); fi=(a+np.pi)/(2*np.pi)*(len(mid)); i0=np.floor(fi).astype(int)%len(mid); f=fi-np.floor(fi); g=np.clip((Y[:,1]-lo)/.008,0,len(ys)-1.001); g0=g.astype(int); g=g-g0
    at=lambda i,k:R_[i,k]; r=(1-g)*((1-f)*at(g0,i0)+f*at(g0,(i0+1)%len(mid)))+g*((1-f)*at(g0+1,i0)+f*at(g0+1,(i0+1)%len(mid))); return np.stack([np.sin(a)*r,Y[:,1],np.cos(a)*r+zc],1)
def garment(name,m,b,over=None):
    """cloth on a standing man: the smoothed body moved out by the ease of each zone"""
    X=stand(B[b]['X'],WS,b); Jb=B[b]['J']; g=lambda n:Jb[BI[n]]; Y=smooth_surface(m,relax(X,16),10); A=lap(m.F,len(Y)); bd=np.zeros(len(Y),bool); bd[np.unique(bedges(m.F))]=True; x,y,z=(m.C@relax(XR,16)).T
    if name=='jersey':
        w=(~bd)*ss(.19,.15,np.abs(x))*(1-.5*ss(1.30,1.18,y)*ss(1.04,1.12,y)) # bridges the chest, follows the waist, falls straight from there
        for _ in range(6):
            for _ in range(30): Y=Y+(.5*w)[:,None]*(A@Y-Y)
            Y=pushout(Y,m.F,X,F0,.002)
        o=.0055+.0055*ss(.20,.31,np.abs(x))+.0040*ss(1.30,1.10,y); d=.0030
    else:
        t=ss(j('thighL')[1]+.03,LEG,y); w=(~bd)*1.
        for _ in range(6): # hangs straight across the hollows of the hips and between the legs
            for _ in range(30): Y=Y+(.5*w)[:,None]*(A@Y-Y)
            Y=pushout(Y,m.F,X,F0,.004)
        o=.0035+.0210*t; d=.0050
    zc=g('hips')[2]-.01; crotch=g('thighL')[1]-.075; trunk=X[TRUNK]
    if name=='jersey': top=g('chest')[1]-.03; k=ss(top,top-.09,Y[:,1])*(np.abs(Y[:,0])<.24); Y=Y+(drape(Y,[trunk,over[0]],Y[:,1].min(),top,zc,.45,.0026)-Y)*k[:,None]
    else: n=vnorm(Y,m.F); u=Y-[0,0,zc]; out=(n[:,[0,2]]*u[:,[0,2]]).sum(1)/np.hypot(u[:,0],u[:,2]); k=np.maximum(ss(crotch-.055,crotch-.005,Y[:,1]),ss(.25,.7,out)*ss(.015,.05,np.abs(Y[:,0]))); Y=Y+(drape(Y,[trunk],Y[:,1].min(),Y[:,1].max(),zc,0,.0055)-Y)*k[:,None]
    turn=np.arctan2(Y[:,0],Y[:,2]-zc)
    if name=='jersey': o=o+.0042*np.sin(6*turn+1.7*np.sin(turn)+9*(y-HEM))*ss(g('chest')[1]-.06,HEM,y)*(np.abs(x)<.2)+.0042*ss(g('chest')[1]-.06,HEM,y)*(np.abs(x)<.2)
    Y=Y+vnorm(Y,m.F)*o[:,None]; Y=pushout(Y,m.F,X,F0,d)
    if over: # the shirt lies on the shorts
        low=ss(TOP+.04,TOP,y)[:,None]; Y=Y+(pushout(Y,m.F,*over,.0045)-Y)*low
    Y=smooth_rim(Y,m.F,10)
    if over:
        for _ in range(4): Y=Y+(pushout(Y,m.F,*over,.0055,sm=1)-Y)*low; Y=Y+(.4*low)*(A@Y-Y)*(~bd)[:,None]
        Y=Y+(pushout(Y,m.F,*over,.0045,sm=1)-Y)*low
    end=HEM if name=='jersey' else LEG; e=ss(end+.040,end+.010,y); Y[:,1]+=e*(g('thighL')[1]+(y-j('thighL')[1])*B[b]['k']/R['k']+(name=='jersey')*(.0045*np.sin(2*turn+1)+.003*np.sin(5*turn))-Y[:,1]); return Y
