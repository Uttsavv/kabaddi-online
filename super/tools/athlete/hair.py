import os
LAB=os.environ['ATHLETE_LAB']; MHR=os.environ.get('MHR_DIR',LAB+'/mhr'); REPO=os.path.abspath(__file__).split('/super/')[0]
import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from geo import *; import pickle, bpy; from mathutils.bvhtree import BVHTree; from mathutils import Vector
from scipy.spatial import cKDTree
O=LAB+'/out/'
def hc(B,b): J=B[b]['J']; return J[BI['head']]+np.array([0,.098,.012])*B[b]['k']*B[b]['hs']/1.05
AZ=[0,18,38,52,64,72,82,100,118,135,150,180]; EL=[47,46,43,36,27,8,6,10,2,-20,-31,-34]
def azel(X,c): d=X-c; r=np.linalg.norm(d,axis=1); return np.degrees(np.arctan2(np.abs(d[:,0]),d[:,2])),np.degrees(np.arcsin(np.clip(d[:,1]/r,-1,1))),r
def scalp(X,c,shift=0):
    """signed degrees inside the hairline"""
    a,e,_=azel(X,c); return e-np.interp(a,AZ,EL)-shift
LINES=dict(raider=[38,36,34,34,31,28],raider2=[29,28,25,25,14,8],corner=[30,30,32,38,34,28],cover=[29,28,22,20,0,-10],tall=[28,27,26,22,-5,-16]); LAZ=[0,40,70,100,150,180]
def region(b,X,c):
    a,e,_=azel(X,c); return e-np.interp(a,LAZ,LINES[b])
THICK=dict(raider=.010,raider2=.0045,corner=.006,cover=.017,tall=.011)
def core(b,X,N,F,c,k,mouth):
    """pushes the scalp and beard of the head out into a solid hair volume"""
    r=region(b,X,c); a,e,_=azel(X,c); t=THICK[b]*ss(-1,16 if b!='raider2' else 8,r)*(X[:,1]>mouth[1]+.03*k)
    if b in('raider','tall'): t*=.45+.55*ss(0,.06,(X[:,2]-c[2])/k+.05)+.25*ss(20,60,e)
    bm,mo=beardmask(X,None,k,None,mouth); d=(X-mouth)/k
    if b=='corner': t+=ss(.25,.95,bm)*(1-mo)*ss(-.075,-.050,d[:,1]+.5*np.clip(-d[:,2]-.015,0,1))*(.0015+.0105*ss(.0,-.035,d[:,1])*ss(-.085,-.02,d[:,2]))
    t+=ss(.3,.9,mo)*dict(raider=.0006,raider2=.0022,corner=.0034,cover=.0040,tall=.0006)[b]
    D=N.copy(); D[:,1]-=.45*ss(.25,.95,bm)*(b=='corner'); Y=X+D*(t*k)[:,None]; f=F[t[F].max(1)>1e-5]
    n=np.zeros_like(X); g=np.cross(Y[f[:,1]]-Y[f[:,0]],Y[f[:,2]]-Y[f[:,0]]); key=np.unique(np.round(X*2e5).astype(np.int64),axis=0,return_inverse=True)[1].ravel(); A=np.zeros((key.max()+1,3))
    for j in range(3): np.add.at(A,key[f[:,j]],g)
    n=A[key]; l=np.linalg.norm(n,axis=1,keepdims=True); n=n/(l+1e-12); w=((l[:,0]>1e-9)&(t>1e-4))[:,None]; M=np.where(w,n,N); return Y,M/np.linalg.norm(M,axis=1,keepdims=True)
def beardmask(X,JB,k,eye,mouth):
    """0..1 growth field on the lower face; mouth centre and eye height give the frame"""
    d=(X-mouth)/k; x=np.abs(d[:,0]); y=d[:,1]; z=d[:,2]
    ear=np.interp(x,[0,.02,.032,.045,.06,.070,.09],[-.016,-.014,-.010,-.002,.014,.048,.055]) # upper cheek line
    jaw=ss(ear+.006,ear-.008,y)*ss(-.072,-.050,y+.62*np.clip(-z-.015,0,1))*ss(-.098,-.080,z)*ss(-.112,-.092,z-.35*np.clip(y,-.03,.05))
    mo=ss(.030,.024,x)*ss(.0035,.007,y)*ss(.0235,.018,y+x*.12)*(z>-.03)
    lipz=ss(.027,.021,x)*ss(-.017,-.0125,y)*ss(.012,.006,y) # lips stay clear
    soul=ss(.013,.008,x)*(y<-.012)
    j=jaw*(1-lipz); return np.maximum(j,mo),mo
class Gen:
    def __init__(s,b,B,skin,seed=1):
        s.b=b; s.c=hc(B,b); s.k=B[b]['k']*B[b]['hs']/1.05; s.P=skin['pos'][b]; s.F=skin['F'][skin['F'].max(1)>=0]; f=(s.P[s.F][:,:,1]>B[b]['J'][BI['neck'],1]-.02).all(1); s.Fh=s.F[f]; s.skin=skin
        s.bvh=BVHTree.FromPolygons([Vector(p) for p in s.P],s.Fh.tolist()); s.N=skin['nrm'][b]; s.rng=np.random.default_rng(seed); s.J=B[b]['J']; s.V=[];s.Fc=[];s.U=[];s.Nn=[];s.Tn=[];s.Fl=[];s.W=[];s.M=[]; s.n=0
    def sample(s,mask,n,mind):
        t=s.P[s.Fh]; a=np.linalg.norm(np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0]),axis=1); m=mask(t.mean(1)); a=a*np.clip(m,0,1); i=s.rng.choice(len(a),n*14,p=a/a.sum()); u=s.rng.random((n*14,2)); u=np.where(u.sum(1,keepdims=True)>1,1-u,u); w=np.stack([1-u.sum(1),u[:,0],u[:,1]],1); P=(t[i]*w[:,:,None]).sum(1); N=(s.N[s.Fh[i]]*w[:,:,None]).sum(1); keep=[]
        for q in range(len(P)):
            if all(np.linalg.norm(P[q]-P[r])>mind for r in keep): keep.append(q)
            if len(keep)>=n: break
        keep=np.array(keep); return P[keep],N[keep]/np.linalg.norm(N[keep],axis=1,keepdims=True),s.Fh[i[keep]],w[keep]
    def out(s,p,d):
        loc,no,_,dist=s.bvh.find_nearest(Vector(p)); 
        if loc is None: return p
        l,nv=np.array(loc),np.array(no); sd=(p-l)@nv; return p+nv*(d-sd) if sd<d else p
    def card(s,p,n,fi,w,dirf,length,width,seg,tile,lift,grav=0,layer=.003,wave=0,flex=1.,roll=0,morph=True,vr=(.03,.99),taper=.45,sideb=None):
        L_=length/seg; q=p-n*.0055*s.k; path=[q]; d=dirf(p,n,0); d=d-n*(d@n); d/=np.linalg.norm(d)+1e-9; d=d*np.cos(lift)+n*np.sin(lift); ph=s.rng.random()*6.28
        for k in range(seg):
            t=(k+1)/seg; f=dirf(q,n,t); d=d*.62+f*.38+np.array([0,-grav,0])*t; d/=np.linalg.norm(d)
            side0=np.cross(d,q-s.c); side0/=np.linalg.norm(side0)+1e-9
            q=q+d*L_+side0*wave*np.sin(ph+t*9)*L_; q=s.out(q,layer*(1 if k else .6)+.001); path.append(q)
        path=np.array(path); T=np.gradient(path,axis=0); T/=np.linalg.norm(T,axis=1,keepdims=True); R_=path-s.c; R_/=np.linalg.norm(R_,axis=1,keepdims=True)
        S=np.cross(T,R_); S/=np.linalg.norm(S,axis=1,keepdims=True)+1e-9; cr,sr=np.cos(roll),np.sin(roll); U=np.cross(S,T); S=S*cr+U*sr; t=np.linspace(0,1,seg+1); ww=width*(1-taper*t**2)[:,None]
        a=path-S*ww/2; c_=path+S*ww/2; nn=np.cross(S,T)*np.sign((np.cross(S,T)*R_).sum(1,keepdims=True)+1e-9); nn=.45*nn+.75*R_; bow=nn/np.linalg.norm(nn,axis=1,keepdims=True)
        nl=bow-S*.45; nr=bow+S*.45; v=vr[0]+(vr[1]-vr[0])*t; u0,u1=tile
        i=s.n; m=seg+1; s.V+=[a,c_]; s.Nn+=[nl/np.linalg.norm(nl,axis=1,keepdims=True),nr/np.linalg.norm(nr,axis=1,keepdims=True)]; s.Tn+=[T,T]; s.U+=[np.stack([np.full(m,u0),v],1),np.stack([np.full(m,u1),v],1)]; s.Fl+=[flex*t**1.6]*2
        k=np.arange(seg); s.Fc+=[np.stack([i+k,i+m+k,i+k+1],1),np.stack([i+m+k,i+m+k+1,i+k+1],1)]; s.n+=2*m
        W=(s.skin['W'][fi]*w[:,None]).sum(0); M=(s.skin['morph'][:,fi]*w[None,:,None]).sum(1) if morph else np.zeros((5,3)); s.W+=[np.tile(W,(2*m,1))]; s.M+=[np.tile(M[:,None],(1,2*m,1))]
    def strip(s,A,Bp,uv0,uv1,N,flex,W):
        m=len(A); i=s.n; s.V+=[A,Bp]; s.Nn+=[N,N]; T=np.gradient(A,axis=0); T/=np.linalg.norm(T,axis=1,keepdims=True)+1e-9; s.Tn+=[T,T]; s.U+=[uv0,uv1]; s.Fl+=[flex,flex]; k=np.arange(m-1); s.Fc+=[np.stack([i+k,i+m+k,i+k+1],1),np.stack([i+m+k,i+m+k+1,i+k+1],1)]; s.n+=2*m; s.W+=[np.tile(W,(2*m,1))]; s.M+=[np.zeros((5,2*m,3))]
    def done(s): return dict(V=np.concatenate(s.V),F=np.concatenate(s.Fc),uv=np.concatenate(s.U),n=np.concatenate(s.Nn),t=np.concatenate(s.Tn),flex=np.concatenate(s.Fl),W=np.concatenate(s.W),morph=np.concatenate(s.M,1))
TL=lambda i:(.01+.25*i,.24+.25*i)
nz=lambda v:v/(np.linalg.norm(v)+1e-9)
def style(b,B,skin,mouth,lod):
    g=Gen(b,B,skin,3); k=g.k; r=g.rng; q=1 if lod==0 else .75; ww=1 if lod==0 else 1.4; head=np.eye(49)[BI['head']]
    def reg(shift,amax=180): return lambda X:np.clip(scalp(X,g.c,shift)/6,0,1)*(azel(X,g.c)[0]<=amax)
    seg=lambda a:a if lod==0 else max(2,a//2)
    if b=='raider':
        P,N,fi,w=g.sample(lambda X:np.clip((region(b,X,g.c)-2)/8,0,1),int(118*q),.0085*k/ q**.5)
        for p,n,f,u in zip(P,N,fi,w):
            a,e,_=azel(p[None],g.c); fr=np.clip(1-a[0]/75,0,1); x=(p[0]-g.c[0])/.07/k; top=np.clip((e[0]-35)/45,0,1)
            fl=lambda q_,n_,t:nz(np.array([x*.35+.12*np.sin(p[2]*90),.62*(1-t)*(.35+.65*fr)-.25*t,-1.]))
            g.card(p,n,f,u,fl,(.062+.052*fr+.012*r.random())*k,(.0145+.004*r.random())*k*ww,seg(5),TL(r.integers(0,3)),.95*(.35+.65*fr)+.25*r.random(),grav=.10,layer=(.003+.007*r.random())*k,flex=.8,roll=r.normal(0,.35),wave=.12)
        band(g,k,seg)
    if b=='raider2':
        kn=g.c+np.array([0,.098,-.045])*k
        P,N,fi,w=g.sample(lambda X:np.clip((region(b,X,g.c)-2)/7,0,1),int(92*q),.010*k/q**.5)
        for p,n,f,u in zip(P,N,fi,w):
            fl=lambda q_,n_,t:nz(kn-q_+1e-6); L_=np.linalg.norm(kn-p)*1.12; g.card(p,n,f,u,fl,L_,.016*k*ww,seg(4),TL(r.integers(0,3)),.12,layer=(.0022+.0035*r.random())*k,flex=0,roll=r.normal(0,.15),taper=.55,vr=(.03,.62))
        for j in range(int(26*(1 if lod==0 else .5))): # knot
            a=j*2.4; ax=nz(np.array([np.cos(a),.35*np.sin(j*1.7),np.sin(a)])); up=np.array([0,.92,-.38]); R0=.021*k; t=np.linspace(0,1,seg(5)+1); s1=nz(np.cross(up,ax)); th=t*3.6+a; pts=kn+up*.014*k+(np.stack([np.cos(th)*np.cos(.5*np.sin(j)),np.sin(j*2.1)*.75+.35*np.sin(th*2+j),np.sin(th)],1))*R0*(1+.12*r.random()); nn=pts-(kn+up*.014*k); nn/=np.linalg.norm(nn,axis=1,keepdims=True); T=np.gradient(pts,axis=0); T/=np.linalg.norm(T,axis=1,keepdims=True); S=np.cross(T,nn)*.0075*k*ww**.5; tl=TL(j%3); v=.05+.5*t
            g.strip(pts-S,pts+S,np.stack([np.full(len(t),tl[0]),v],1),np.stack([np.full(len(t),tl[1]),v],1),nn,np.full(len(t),.15),head)
        mou(g,mouth,k,int(34*q),ww,.0105,0.35)
    if b=='corner':
        P,N,fi,w=g.sample(lambda X:np.clip((region(b,X,g.c)-2)/8,0,1),int(105*q),.0085*k/q**.5)
        for p,n,f,u in zip(P,N,fi,w):
            fl=lambda q_,n_,t:nz(np.array([.25*np.sign(p[0]-g.c[0]+.02),.75,.42])); g.card(p,n,f,u,fl,(.017+.006*r.random())*k,.015*k*ww,2,TL(r.integers(0,3)),1.15,layer=.002*k,flex=.1,roll=r.normal(0,.9),taper=.2,vr=(.05,.8))
        beard(g,mouth,k,int(130*q),ww,(.010,.021)); mou(g,mouth,k,int(36*q),ww,.0125,.5)
    if b=='cover':
        P,N,fi,w=g.sample(lambda X:np.clip((region(b,X,g.c)-2)/8,0,1),int(215*q),.0074*k/q**.5)
        for p,n,f,u in zip(P,N,fi,w):
            a,e,_=azel(p[None],g.c); tp=np.clip((e[0]-5)/50,.15,1); h=r.random()*6.28; dd=np.array([np.cos(h),.3,np.sin(h)*.6+.25]); fl=lambda q_,n_,t:nz(dd*(1-t*.3)+n*(1.1-2.0*t)); g.card(p,n,f,u,fl,(.026+.022*tp+.008*r.random())*k,.0125*k*ww,3 if lod==0 else 2,TL(3),1.0,layer=.003*k,wave=.75,flex=.35,roll=r.normal(0,.7),taper=.15)
        mou(g,mouth,k,int(44*q),ww,.0145,.62)
    if b=='tall':
        P,N,fi,w=g.sample(lambda X:np.clip((region(b,X,g.c)-2)/7,0,1),int(125*q),.0088*k/q**.5)
        for p,n,f,u in zip(P,N,fi,w):
            a,e,_=azel(p[None],g.c); fr=np.clip(1-a[0]/60,0,1); x=(p[0]-g.c[0])/.07/k; bk=np.clip((.02*k-(p[2]-g.c[2]))/.08/k,0,1)
            fl=lambda q_,n_,t:nz(np.array([x*(.55-.75*t),.45*(1-t)**2*fr-.12-.95*t*(1-.45*fr),-1.+.55*t+.1*x])); g.card(p,n,f,u,fl,(.105+.045*(1-bk)+.03*r.random())*k,.016*k*ww,seg(6),TL(r.integers(0,3)),.2+.65*fr,grav=.32,layer=(.003+.006*r.random())*k,flex=1.,roll=r.normal(0,.25),wave=.18)
    return g.done()
def mou(g,mouth,k,n,ww,L_,droop):
    if n<4: return
    r=g.rng
    P,N,fi,w=g.sample(lambda X:beardmask(X,None,k,None,mouth)[1],n,.0036*k)
    for p,nn,f,u in zip(P,N,fi,w):
        x=(p[0]-mouth[0])/k; s=np.sign(x+1e-6*r.normal()); a=min(abs(x)/.025,1.2); fl=lambda q_,n_,t:nz(np.array([s*(.35+.9*a),-.95+.25*a-droop*t*0,.25])); g.card(p,nn,f,u,fl,L_*(.62+.42*a)*k,.0058*k*ww,2,TL(r.integers(0,3)),.12,layer=.0009*k,flex=0,roll=r.normal(0,.3),taper=.6,vr=(.1,.98),grav=.0)
def beard(g,mouth,k,n,ww,Lr):
    r=g.rng; P,N,fi,w=g.sample(lambda X:np.clip(beardmask(X,None,k,None,mouth)[0]*1.6-.35,0,1)*(1-beardmask(X,None,k,None,mouth)[1]),n,.0068*k); K_=(P[:,1]-mouth[1])/k<-.012; P,N,fi,w=P[K_],N[K_],fi[K_],w[K_]
    for p,nn,f,u in zip(P,N,fi,w):
        y=(p[1]-mouth[1])/k; low=np.clip((.02-y)/.06,0,1); x=(p[0]-mouth[0])/k; fl=lambda q_,n_,t:nz(np.array([x*3.,-1.,.42*low-.1])); g.card(p,nn,f,u,fl,(Lr[0]+(Lr[1]-Lr[0])*low+.006*r.random())*k,.0105*k*ww,2,TL(3 if r.random()<.45 else r.integers(0,3)),.12+.25*low,layer=.0010*k,flex=.12,roll=r.normal(0,.35),taper=.55,wave=.3)
BAND=(.70,.80,.30,.10)
def band(g,k,seg):
    n=28 if seg(4)==4 else 16; az=np.linspace(-np.pi,np.pi,n+1); A=[];B_=[]
    for a in az:
        e=np.radians(np.interp(abs(np.degrees(a)),[0,45,90,135,180],[32,29,19,8,2]))
        for tgt,off in((A,-.0165),(B_,.0165)):
            d=np.array([np.sin(a)*np.cos(e),np.sin(e),np.cos(a)*np.cos(e)]); o=g.c+np.array([0,off,0])*k; h=g.bvh.ray_cast(Vector(o+d*.3),Vector(-d)); p=np.array(h[0]); tgt.append(p+d*.0052*k)
    A,B_=np.array(A),np.array(B_)
    for q in(A,B_): q[:]=.5*q+.25*np.roll(q[:],1,0)+.25*np.roll(q,-1,0) if 0 else q
    N=(A+B_)/2-g.c; N/=np.linalg.norm(N,axis=1,keepdims=True); u=np.linspace(0,1,n+1); x,y,w,h=BAND; f=lambda v:np.stack([x+w*(.02+.6*u),np.full(n+1,y+h*v)],1); head=np.eye(49)[BI['head']]
    g.bandstart=g.n; g.fb=len(g.Fc); g.strip(A,B_,f(.08),f(.92),N,np.zeros(n+1),head)
    kn=(A[0]+B_[0])/2+np.array([0,0,-.004])
    for s,ln,ph in((1,.25,0),(-1,.31,1.3)):
        m=seg(8)+1; t=np.linspace(0,1,m); c=kn+np.stack([s*(.012+.05*t+.012*np.sin(t*5+ph)),-.02*t-ln*.80*t**1.2,-.006-.10*np.sin(t*1.7)-.012*np.sin(t*7+ph)],1)*k; S=np.stack([.55*np.ones(m),.12*np.ones(m)*s,.5*np.cos(t*3+ph)],1); S/=np.linalg.norm(S,axis=1,keepdims=True); S*=(.013*k*(.55+.55*t))[:,None]; T=np.gradient(c,axis=0); nn=np.cross(T,S); nn/=np.linalg.norm(nn,axis=1,keepdims=True)+1e-9; nn*=np.sign((nn@np.array([0,0,-1.]))[:,None]+1e-6)
        fv=lambda v:np.stack([x+w*(.64+.34*t),np.full(m,y+h*v)],1); g.strip(c-S,c+S,fv(.08),fv(.92),nn,.35+1.9*t,head)
if __name__=='__main__':
    D=pickle.load(open(O+'parts0.pkl','rb')); B=load_builds(); skin=D['parts'][0]; H=D['H']; out={}
    for b in BUILDN:
        mouth=B[b]['X'][H['mouth']].mean(0); mouth[0]=0; F_=skin['F'][skin['F'].max(1)>=0]; skin['pos'][b],skin['nrm'][b]=core(b,skin['pos'][b],skin['nrm'][b],F_,hc(B,b),B[b]['k']*B[b]['hs']/1.05,mouth)
        for l in(0,1): out[b,l]=style(b,B,skin,mouth,l); print(b,l,'tris',len(out[b,l]['F']))
    pickle.dump(out,open(O+'hair.pkl','wb')); pickle.dump(D,open(O+'parts.pkl','wb'))
