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
LINES=dict(raider=[38,36,33,29,17,9],raider2=[34,37,30,25,12,4],corner=[31,30,30,30,24,16],cover=[31,33,26,20,-2,-14],tall=[30,29,27,22,-5,-18]); LAZ=[0,40,70,100,150,180]
def region(b,X,c):
    a,e,_=azel(X,c); return e-np.interp(a,LAZ,LINES[b])
THICK=dict(raider=.009,raider2=.0040,corner=.0012,cover=.013,tall=.009)
def core(b,X,N,F,c,k,mouth):
    """pushes the scalp and beard of the head out into a solid hair volume"""
    r=region(b,X,c); a,e,_=azel(X,c); t=THICK[b]*ss(-1,16 if b!='raider2' else 8,r)*(X[:,1]>mouth[1]+.03*k)
    if b in('raider','tall'): t*=.45+.55*ss(0,.06,(X[:,2]-c[2])/k+.05)+.25*ss(20,60,e)
    bm,mo=beardmask(X,None,k,None,mouth); d=(X-mouth)/k
    if b=='corner': t+=ss(.55,1.,bm)*(1-mo)*(.0016+.0085*ss(.018,-.030,d[:,1])*ss(-.080,-.015,d[:,2]))
    t+=ss(.3,.9,mo)*dict(raider=0,raider2=.0012,corner=.0022,cover=.0011,tall=.0009)[b]
    if b=='tall': t+=.0040*goateemask(X,k,mouth)*(.2+.8*ss(-.015,-.035,d[:,1]))
    D=N.copy(); D[:,1]-=.45*ss(.25,.95,bm)*(b=='corner'); Y=X+D*(t*k)[:,None]; f=F[t[F].max(1)>1e-5]
    n=np.zeros_like(X); g=np.cross(Y[f[:,1]]-Y[f[:,0]],Y[f[:,2]]-Y[f[:,0]]); key=np.unique(np.round(X*2e5).astype(np.int64),axis=0,return_inverse=True)[1].ravel(); A=np.zeros((key.max()+1,3))
    for j in range(3): np.add.at(A,key[f[:,j]],g)
    n=A[key]; l=np.linalg.norm(n,axis=1,keepdims=True); n=n/(l+1e-12); w=((l[:,0]>1e-9)&(t>1e-4))[:,None]; M=np.where(w,n,N); return Y,M/np.linalg.norm(M,axis=1,keepdims=True)
def beardmask(X,JB,k,eye,mouth):
    """0..1 growth field on the lower face; mouth centre and eye height give the frame"""
    d=(X-mouth)/k; x=np.abs(d[:,0]); y=d[:,1]; z=d[:,2]
    ear=np.interp(x,[0,.02,.032,.045,.06,.070,.09],[-.016,-.014,-.010,-.002,.014,.048,.055]) # upper cheek line
    jaw=ss(ear+.009,ear-.012,y)*ss(-.072,-.050,y+.62*np.clip(-z-.015,0,1))*ss(-.098,-.080,z)*ss(-.112,-.092,z-.35*np.clip(y,-.03,.05))
    top=np.interp(x,[0,.006,.014,.022,.030],[.0130,.0172,.0150,.0095,.0015]); bot=np.interp(x,[0,.008,.018,.026,.032],[.0055,.0045,.0010,-.0050,-.0090]); mo=ss(top+.002,top-.0045,y)*ss(bot-.0015,bot+.0025,y)*ss(.0325,.024,x)*(z>-.03)
    lipz=ss(.027,.021,x)*ss(-.017,-.0125,y)*ss(.012,.006,y) # lips stay clear
    soul=ss(.013,.008,x)*(y<-.012)
    j=jaw*(1-lipz); return np.maximum(j,mo),mo
class Gen:
    def __init__(s,b,B,skin,seed=1):
        s.b=b; s.c=hc(B,b); s.k=B[b]['k']*B[b]['hs']/1.05; s.P=skin['pos'][b]; s.F=skin['F'][skin['F'].max(1)>=0]; f=(s.P[s.F][:,:,1]>B[b]['J'][BI['neck'],1]-.02).all(1); s.Fh=s.F[f]; s.skin=skin
        s.ridged=True; s.bvh=BVHTree.FromPolygons([Vector(p) for p in s.P],s.Fh.tolist()); s.N=skin['nrm'][b]; s.rng=np.random.default_rng(seed); s.J=B[b]['J']; s.V=[];s.Fc=[];s.U=[];s.Nn=[];s.Tn=[];s.Fl=[];s.W=[];s.M=[]; s.n=0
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
    def card(s,p,n,fi,w,dirf,length,width,seg,tile,lift,grav=0,layer=.003,wave=0,flex=1.,roll=0,morph=True,vr=(.075,.985),taper=.35,ridge=.16,coil=0,turns=1.,root=.0055,hug=1.,mass=0.):
        """a lock grown from the scalp: a ribbon with a raised spine, bent by a direction field"""
        L_=length/seg; q=p-n*root*s.k; path=[q]; d=dirf(p,n,0); d=d-n*(d@n); d/=np.linalg.norm(d)+1e-9; d=d*np.cos(lift)+n*np.sin(lift); ph=s.rng.random()*6.28; hand=s.rng.choice([-1,1])
        for k in range(seg):
            t=(k+1)/seg; f=dirf(q,n,t); d=d*.62+f*.38+np.array([0,-grav,0])*t; d/=np.linalg.norm(d)
            side0=np.cross(d,q-s.c); side0/=np.linalg.norm(side0)+1e-9
            q=q+d*L_+side0*wave*np.sin(ph+t*9)*L_; q=s.out(q,layer*(1 if k else .6)+.001) if hug else q; path.append(q)
        path=np.array(path); t=np.linspace(0,1,seg+1); T=np.gradient(path,axis=0); T/=np.linalg.norm(T,axis=1,keepdims=True); R_=path-s.c; R_/=np.linalg.norm(R_,axis=1,keepdims=True)
        S=np.cross(T,R_); S/=np.linalg.norm(S,axis=1,keepdims=True)+1e-9; U=np.cross(S,T)
        if coil:
            an=(ph+hand*turns*6.283*t)[:,None]; path=path+(S*np.cos(an)+U*np.sin(an))*coil*(ss(0,.3,t)*(1-.25*t))[:,None]; T=np.gradient(path,axis=0); T/=np.linalg.norm(T,axis=1,keepdims=True); S=np.cross(T,S*np.cos(an)+U*np.sin(an)+.25*R_); S/=np.linalg.norm(S,axis=1,keepdims=True)+1e-9; U=np.cross(S,T)
        cr,sr=np.cos(roll),np.sin(roll); S,U=S*cr+U*sr,U*cr-S*sr; ww=width*(1-taper*t**2)[:,None]; nn=np.cross(S,T); sg=np.sign((nn*R_).sum(1,keepdims=True)+1e-9); nn=nn*sg; bow=(.42*nn+.75*R_ if coil else (.55-.45*mass)*nn+.7*R_); bow/=np.linalg.norm(bow,axis=1,keepdims=True)
        cols=[(-.5,0.,0.),(0.,.5,ridge),(.5,1.,0.)] if s.ridged else [(-.5,0.,0.),(.5,1.,0.)]
        v=vr[0]+(vr[1]-vr[0])*t; i=s.n; m=seg+1; nc=len(cols)
        for x,uf,h in cols:
            nv=bow+S*x*(1.5-1.1*mass-(.6 if coil else 0)); s.V.append(path+S*ww*x+nn*ww*h); s.Nn.append(nv/np.linalg.norm(nv,axis=1,keepdims=True)); s.Tn.append(T); s.U.append(np.stack([np.full(m,tile[0]+(tile[1]-tile[0])*uf),v],1)); s.Fl.append(flex*t**1.6)
        k=np.arange(seg)
        for c in range(nc-1): o=i+c*m; s.Fc+=[np.stack([o+k,o+m+k,o+k+1],1),np.stack([o+m+k,o+m+k+1,o+k+1],1)]
        s.n+=nc*m; W=(s.skin['W'][fi]*w[:,None]).sum(0); M=(s.skin['morph'][:,fi]*w[None,:,None]).sum(1) if morph else np.zeros((5,3)); s.W+=[np.tile(W,(nc*m,1))]; s.M+=[np.tile(M[:,None],(1,nc*m,1))]
    def strip(s,A,Bp,uv0,uv1,N,flex,W):
        m=len(A); i=s.n; s.V+=[A,Bp]; s.Nn+=[N,N]; T=np.gradient(A,axis=0); T/=np.linalg.norm(T,axis=1,keepdims=True)+1e-9; s.Tn+=[T,T]; s.U+=[uv0,uv1]; s.Fl+=[flex,flex]; k=np.arange(m-1); s.Fc+=[np.stack([i+k,i+m+k,i+k+1],1),np.stack([i+m+k,i+m+k+1,i+k+1],1)]; s.n+=2*m; s.W+=[np.tile(W,(2*m,1))]; s.M+=[np.zeros((5,2*m,3))]
    def done(s): return dict(V=np.concatenate(s.V),F=np.concatenate(s.Fc),uv=np.concatenate(s.U),n=np.concatenate(s.Nn),t=np.concatenate(s.Tn),flex=np.concatenate(s.Fl),W=np.concatenate(s.W),morph=np.concatenate(s.M,1))
TL=lambda i:(.006+.25*i,.244+.25*i)
nz=lambda v:v/(np.linalg.norm(v)+1e-9)
def style(b,B,skin,mouth,lod):
    g=Gen(b,B,skin,3); k=g.k; r=g.rng; q=1 if lod==0 else .55; ww=1 if lod==0 else 1.35; head=np.eye(49)[BI['head']]; g.ridged=lod==0 and b!='cover'
    grown=lambda a,c:(lambda X:np.clip((region(b,X,g.c)-a)/c,0,1)); seg=lambda a:a if lod==0 else max(2,(a+1)//2); pick=lambda *t:TL(t[int(r.integers(0,len(t)))])
    if b=='raider':
        # a short layer that hides the scalp, then blades of hair swept up and back
        P,N,fi,w=g.sample(grown(1,8),int(92*q),.0095*k/q**.5)
        for p,n,f,u in zip(P,N,fi,w):
            x=(p[0]-g.c[0])/.07/k; g.card(p,n,f,u,lambda q_,n_,t:nz(np.array([x*.5,.25-.3*t,-1.])),(.042+.014*r.random())*k,.020*k*ww,seg(3),pick(0,1),.30+.2*r.random(),layer=.0028*k,flex=.35,roll=r.normal(0,.2))
        P,N,fi,w=g.sample(grown(3,9),int(62*(1 if lod==0 else .72)),.0145*k)
        for p,n,f,u in zip(P,N,fi,w):
            a,e,_=azel(p[None],g.c); fr=np.clip(1-a[0]/80,0,1); x=(p[0]-g.c[0])/.07/k; bk=np.clip((a[0]-90)/70,0,1); big=.75+.5*r.random()
            fl=lambda q_,n_,t:nz(np.array([x*(.55-.45*t+.80*bk)+.16*np.sin(p[2]*90+p[0]*50),(1.05-1.35*t)*(.40+.60*fr)+(.62-.15*t)*bk,-.80-.55*t+.45*fr*(1-t)]))
            g.card(p,n,f,u,fl,(.056+.040*fr+.012*bk)*big*k,(.021+.007*r.random())*k*ww,seg(6),TL(0),.62+.45*fr+.25*bk,grav=.05,layer=.004*k,flex=.8,roll=r.normal(0,.35),wave=.05,ridge=.24,taper=.3)
        for j,(x,L_,dn) in enumerate(((-.018,.056,.62),(-.004,.066,.50),(.013,.046,.75))): # forelocks over the band
            d=nz(np.array([x*3.2,.93,.62])); h=g.bvh.ray_cast(Vector(g.c+d*.3),Vector(-d)); p,n=np.array(h[0]),np.array(h[1]); f=g.Fh[h[2]]; u=np.full(3,1/3)
            g.card(p,n,f,u,lambda q_,n_,t:nz(np.array([x*14+.25*t,.95-2.5*t*dn-.2,.75-.15*t])),L_*k,.019*k*ww,seg(6),TL(0),1.05,layer=.012*k,flex=.9,roll=.2*(j-1),ridge=.22,morph=False)
        band(g,k,seg)
    if b=='raider2':
        kn=g.c+np.array([0,.099,-.043])*k
        for lay,(cnt,md,wd,h0) in enumerate(((66,.0100,.021,.0020),(44,.0120,.017,.0045))):
            P,N,fi,w=g.sample(grown(3.5 if lay==0 else 6,6),int(cnt*q),md*k/q**.5)
            for p,n,f,u in zip(P,N,fi,w):
                ln=np.linalg.norm(kn-p); g.card(p,n,f,u,lambda q_,n_,t:nz(kn-q_+np.array([0,.012,0])*(1-t)),ln*1.10,wd*k*ww,seg(4),pick(1,0) if lay==0 else pick(1,2),.10,layer=(h0+.002*r.random())*k,flex=0,roll=r.normal(0,.10),taper=.45,vr=(.075,.80),ridge=.10)
        P,N,fi,w=g.sample(lambda X:np.clip(1-np.abs(region(b,X,g.c)-1.2)/1.6,0,1)*(azel(X,g.c)[0]<115),int(54*q),.0045*k) # loose hairs that break the hairline
        for p,n,f,u in zip(P,N,fi,w): g.card(p,n,f,u,lambda q_,n_,t:nz(kn-q_+np.array([0,.012,0])),(.022+.014*r.random())*k,.011*k,seg(3),TL(2),.05,layer=.0012*k,flex=.1,roll=0,vr=(.075,.34),ridge=.03)
        for j in range(18 if lod==0 else 9): # the knot: locks wound round a ball, then loose ends
            a=j*2.399; up=nz(np.array([0,.90,-.43])); e1=np.array([1.,0,0]); e2=np.cross(up,e1); R0=.0205*k*(.82+.25*r.random()); t=np.linspace(0,1,seg(6)+1); th=a+t*2.9; hgt=.85*np.sin(a*1.7)*np.cos(2.2*(t-.5)); pts=kn+up*.017*k+(np.cos(th)[:,None]*e1+np.sin(th)[:,None]*e2)*R0*np.sqrt(np.clip(1-.7*hgt**2,.1,1))[:,None]+up*(hgt*.019*k)[:,None]
            nn=pts-(kn+up*.017*k); nn/=np.linalg.norm(nn,axis=1,keepdims=True); T=np.gradient(pts,axis=0); T/=np.linalg.norm(T,axis=1,keepdims=True); S=np.cross(T,nn)*.0088*k*ww**.5; tl=TL(j%2); v=.10+.62*t; g.strip(pts-S,pts+S,np.stack([np.full(len(t),tl[0]+.03),v],1),np.stack([np.full(len(t),tl[1]-.03),v],1),nn,np.full(len(t),.12),head)
        for j in range(11 if lod==0 else 6):
            a=j*2.399; d0=nz(np.array([np.cos(a)*.8,.75+.3*r.random(),np.sin(a)*.8-.5])); p=kn+np.array([0,.026,-.010])*k; d=nz(np.array([d0[0],0.01,d0[2]])); g.card(p,nz(np.array([0,1.,-.4])),skin['F'][0],np.array([1.,0,0]),lambda q_,n_,t:nz(d0+np.array([0,-1.5*t,0])),(.034+.022*r.random())*k,.013*k*ww,seg(4),pick(0,1),1.0,layer=0,hug=0,flex=.7,roll=r.normal(0,.5),morph=False); g.W[-1][:]=head
        handlebar(g,mouth,k,seg,ww)
    if b=='corner': beard(g,mouth,k,lod,ww)
    if b=='cover':
        P,N,fi,w=g.sample(grown(.5,6),int(80*q),.0095*k/q**.5)
        for p,n,f,u in zip(P,N,fi,w): h=r.random()*6.28; g.card(p,n,f,u,lambda q_,n_,t:nz(np.array([np.cos(h),.3,np.sin(h)])+n*(.4-.9*t)),.026*k,.020*k*ww,2,TL(3),.7,layer=.003*k,flex=.12,roll=r.normal(0,.3),ridge=.2)
        P,N,fi,w=g.sample(grown(2.5,8),int(150*(1 if lod==0 else .55)),.0080*k/(1 if lod==0 else .8))
        for p,n,f,u in zip(P,N,fi,w):
            a,e,_=azel(p[None],g.c); tp=np.clip((e[0]-5)/45,.10,1); fr=np.clip(1-a[0]/60,0,1); h=r.random()*6.28; dd=nz(np.array([np.cos(h)*.7,.35,np.sin(h)*.5+.55*fr])); fl=lambda q_,n_,t:nz(dd*(.5+.6*t)+n*(1.35-1.5*t)-np.array([0,.55*fr*t,0]))
            g.card(p,n,f,u,fl,(.022+.026*tp+.008*r.random())*k,(.0100+.003*r.random())*k*ww,8 if lod==0 else 3,TL(3),1.15,layer=.004*k,flex=.40,roll=r.normal(0,.4),taper=.45,coil=(.0058+.0022*r.random())*k*(.6+.4*tp),turns=1.35+.5*r.random(),ridge=.12,vr=(.075,.93))
    if b=='tall':
        for lay,(cnt,md,wd,h0) in enumerate(((84,.0105,.022,.003),(52,.0140,.019,.008))):
            P,N,fi,w=g.sample(grown(1+2*lay,6),int(cnt*q),md*k/q**.5)
            for p,n,f,u in zip(P,N,fi,w):
                a,e,_=azel(p[None],g.c); fr=np.clip(1-a[0]/62,0,1); x=(p[0]-g.c[0])/.07/k; bk=np.clip((.02*k-(p[2]-g.c[2]))/.08/k,0,1)
                fl=lambda q_,n_,t:nz(np.array([x*(.75-.95*t)+.10*np.sin(p[0]*160),(.95 if lay else .6)*(1-t)**2*fr-.10-1.05*t*(1-.35*fr),-1.+.55*t+.1*x]))
                g.card(p,n,f,u,fl,(.110+.050*(1-bk)+.034*r.random())*k*(1 if lay else .82),wd*k*ww,seg(7),pick(0,1,1) if not lay else pick(0,1,2),.25+.75*fr,grav=.30,layer=(h0+.004*r.random())*k,flex=1.,roll=r.normal(0,.22),wave=.16,ridge=.18)
        P,N,fi,w=g.sample(lambda X:np.clip(1-np.abs(region(b,X,g.c)-1.2)/1.8,0,1)*(azel(X,g.c)[0]<100),int(24*q),.007*k)
        for p,n,f,u in zip(P,N,fi,w): g.card(p,n,f,u,lambda q_,n_,t:nz(np.array([(p[0]-g.c[0])*9,.35-.5*t,-1.])),.036*k,.011*k,seg(3),TL(2),.30,layer=.002*k,flex=.4,roll=r.normal(0,.3))
        goatee(g,mouth,k,int(16*q),ww)
    return g.done()
def handlebar(g,mouth,k,seg,ww):
    """combed out from the philtrum, waxed ends turned up"""
    r=g.rng; W=(g.skin['W'][g.Fh[0]]*0).sum(0); 
    for s in(-1,1):
        for j in range(9 if g.ridged else 5):
            y0=.0165-.0022*(j%4); x0=.0020+.0032*(j//3)+.001*r.random(); d=nz(np.array([s*x0*7,.0,1.])); h=g.bvh.ray_cast(Vector(mouth+np.array([s*x0,y0,.0])*k+np.array([0,0,.1])),Vector((0,0,-1))); p,n=np.array(h[0]),np.array(h[1]); f=g.Fh[h[2]]
            g.card(p,n,f,np.full(3,1/3),lambda q_,n_,t:nz(np.array([s*(1.-.35*t),-.70+2.5*max(t-.40,0)*1.8-.10*(j%3),.10-.35*t])),(.044+.006*r.random()-.004*(j//3))*k,.0072*k*ww,seg(7),TL(0),.12,layer=.0014*k,flex=0,roll=r.normal(0,.15),taper=.5,root=.001,ridge=.22)
def beard(g,mouth,k,lod,ww):
    r=g.rng; q=1 if lod==0 else .5; field=lambda X:beardmask(X,None,k,None,mouth)[0]*(1-beardmask(X,None,k,None,mouth)[1])
    for lay in(0,1):
        P,N,fi,w=g.sample(lambda X:np.clip(field(X)*1.8-.55-.35*lay,0,1)*ss(-.008,-.024,(X[:,1]-mouth[1])/k)*ss(.040,.026,(X[:,1]-mouth[1])/k)*ss(-.052,-.040,(X[:,1]-mouth[1])/k),int((84 if lay==0 else 60)*q),(.0058 if lay==0 else .0082)*k/q**.5)
        for p,nn,f,u in zip(P,N,fi,w):
            y=(p[1]-mouth[1])/k; x=(p[0]-mouth[0])/k; z=(p[2]-mouth[2])/k; low=np.clip((.006-y)/.045,0,1)*np.clip((z+.075)/.06,0,1); L_=(.012+.024*low*(1.1 if lay else .85)+.004*r.random())*k*(1-.35*np.clip((y-.015)/.03,0,1))
            fl=lambda q_,n_,t:nz(np.array([x*(2.2-5.*t*low),-1.,.55*low*(1-t)-.12+.25*z])); g.card(p,nn,f,u,fl,L_,(.0135+.004*r.random())*k*ww,3 if lod==0 else 2,TL(int(r.choice([1,2,2]))),.10+.26*low*(1-.5*lay),layer=(.0010+.003*lay*low)*k,flex=.16*low,roll=r.normal(0,.10),taper=.4,wave=.18,root=.002,ridge=.06,mass=1)
def goatee(g,mouth,k,n,ww):
    r=g.rng; P,N,fi,w=g.sample(lambda X:goateemask(X,k,mouth)*ss(-.022,-.032,(X[:,1]-mouth[1])/k),n,.0042*k)
    for p,nn,f,u in zip(P,N,fi,w):
        x=(p[0]-mouth[0])/k; y=(p[1]-mouth[1])/k; low=np.clip((-.012-y)/.03,0,1); g.card(p,nn,f,u,lambda q_,n_,t:nz(np.array([-x*8.*t,-1.,.35*low])),(.008+.012*low)*k,.0092*k*ww,3,TL(int(r.choice([1,2,2]))),.12+.2*low,layer=.001*k,flex=.05,roll=r.normal(0,.10),taper=.45,root=.0012,ridge=.05,mass=1)
def goateemask(X,k,mouth):
    d=(X-mouth)/k; x=np.abs(d[:,0]); y=d[:,1]; w=np.interp(-y,[.012,.018,.029,.045],[.005,.009,.021,.017]); return ss(w+.006,w-.003,x)*ss(-.0115,-.0165,y)*ss(-.055,-.042,y)*(d[:,2]>-.045)
BAND=(.70,.80,.30,.10)
def band(g,k,seg):
    n=28 if seg(4)==4 else 16; az=np.linspace(-np.pi,np.pi,n+1); A=[];B_=[]
    for a in az:
        e=np.radians(np.interp(abs(np.degrees(a)),[0,45,90,135,180],[33,30,20,8,2]))
        for tgt,off in((A,-.0115),(B_,.0125)):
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
