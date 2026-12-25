import os
import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from kit import *; from raster import *; from photo import Photo,place,AZG,STUBBLE,C as HC
from scipy.spatial import cKDTree
import pickle, bpy; from mathutils.bvhtree import BVHTree
from PIL import Image, ImageDraw
TX=O+'tex/'; S=1024
D=pickle.load(open(O+'parts.pkl','rb')); PT=D['parts']; LOD=pickle.load(open(O+'lods.pkl','rb'))[0]; H=D['H']; skin=PT[0]; vp=skin['vpage']; SRCV=np.load(O+'t2v.npy')[skin['src']]; hc=B[REF]['J'][BI['head']]+np.array([0,.098,.012])*B[REF]['k']
nrm=lambda v:v/(np.linalg.norm(v,axis=-1,keepdims=True)+1e-20)
srgb=lambda x:np.where(x<=.0031308,x*12.92,1.055*np.clip(x,1e-9,None)**(1/2.4)-.055)
def save(name,img,q=None): Image.fromarray((np.clip(img,0,1)*255+.5).astype(np.uint8)[::-1]).save(TX+name+'.png')
def scene_ao(b):
    rp=pose(1.); V=[];F=[];n=0;off={}
    for i,p in enumerate(PT):
        if p['only'] or p['kind']==4: continue
        X=lbs(p['pos'][b],p['W'],B[b]['J'],rp); V.append(X); F.append(p['F']+n); off[i]=(n,len(X)); n+=len(X)
    V=np.concatenate(V);F=np.concatenate(F); return V,F,off,BVHTree.FromPolygons(V.tolist(),F.tolist())
rng=np.random.default_rng(0); m_=40; a_=np.arange(m_)*2.39996; r_=np.sqrt((np.arange(m_)+.5)/m_); DIR=np.stack([r_*np.cos(a_),r_*np.sin(a_),np.sqrt(1-r_**2)],1)
def ao(b,idx,V,F,off,bvh,R=.25):
    i0,n=off[idx]; X=V[i0:i0+n]; N=vnorm_w(X,PT[idx]['F']); o=np.zeros(n); t=nrm(np.cross(N,np.where(np.abs(N[:,1:2])>.9,[[1,0,0]],[[0,1,0]]))); bt=np.cross(N,t)
    for k in range(n):
        p=X[k]+N[k]*.0022; d=DIR@np.stack([t[k],bt[k],N[k]]); h=0
        for q in d:
            z=bvh.ray_cast(p,q,R)[3]
            if z is not None: h+=1-(z/R)**.5*.6
        o[k]=1-h/m_
    return o
def vnorm_w(P,F):
    k=np.unique(np.round(P*2e5).astype(np.int64),axis=0,return_inverse=True)[1].ravel(); Q=np.zeros((k.max()+1,3)); Q[k]=P; return vnorm(Q,k[F])[k]
def lowframe(p,i,b,F,tri,bar):
    N=p['nrm'][b]; T=tangents(p['pos'][b],N,p['uv'],LOD[i]); n=nrm(interp(N,F,tri,bar)); t=interp(T[:,:3],F,tri,bar); w=np.sign(interp(T[:,3:],F,tri,bar)); t=nrm(t-n*(t*n).sum(2,keepdims=True)); return n,t,np.cross(n,t)*w
def curv(X,F,it=2):
    N=vnorm_w(X,F); L_=lap(F,len(X)); d=((L_@X-X)*N).sum(1)
    for _ in range(it): d=.5*d+.5*(L_@d)
    return d
def limb_veins(b,hi=True):
    """polylines on the arms, neck and calves; returns points with radius and strength"""
    X=B[b]['X']; Jb=B[b]['J']; N=vnorm(X,F0); T=cKDTree(X); r=np.random.default_rng(7); out=[]
    def walk(p,d,n,step,wob,rad,st,branch=0):
        pts=[]; d=nrm(d); 
        for k in range(n):
            i=T.query(p)[1]; nn=N[i]; p=X[T.query(p,k=3)[1]].mean(0)*0+p-nn*((p-X[i])@nn); pts.append(p.copy()); d=nrm(d-nn*(d@nn)+np.cross(nn,d)*wob*np.sin(k*.9+r.random()*6)+r.normal(0,wob*.35,3)); p=p+d*step
            if branch and r.random()<.09 and k>4: walk(p.copy(),nrm(d+np.cross(nn,d)*r.choice([-1,1])*.8),n-k if n-k<16 else 16,step,wob,rad*.75,st*.8,0)
        out.append((np.array(pts),rad,st))
    for S_,sg in(('L',1),('R',-1)):
        el,ha,sh=Jb[BI['foreArm'+S_]],Jb[BI['hand'+S_]],Jb[BI['upperArm'+S_]]; R_=.05
        for ang,st in((60,1),(20,.8),(100,.9),(-20,.7),(150,.55),(200,.5)):
            a=np.radians(ang); walk(ha+np.array([-sg*.02,np.sin(a)*.03,np.cos(a)*.03]),np.array([-sg,0,0]),46,.0052,.24,.0021,st,1)
        for ang,st in((35,1.),(75,.6),(-10,.5)):
            a=np.radians(ang); walk(el+np.array([sg*.0,np.sin(a)*.05,np.cos(a)*.05]),np.array([-sg,.05,.1]),44,.0052,.16,.0024,st,1)
        for dx,dz in((.0,.03),(.012,.005),(-.012,.02)): walk(ha+np.array([sg*.03,.02,dx]),np.array([sg,0,dx*4]),9,.005,.25,.0016,.8)
        nk=Jb[BI['neck']]; hd=Jb[BI['head']]; walk(hd+np.array([sg*.055,-.01,.03]),np.array([-sg*.18,-1,.12]),22,.0052,.12,.0026,.8)
        c,f=Jb[BI['calf'+S_]],Jb[BI['foot'+S_]]; walk(f+np.array([-sg*.03,.1,.0]),np.array([0,1,-.1]),60,.0055,.2,.0022,.55,1); walk(f+np.array([sg*.03,.1,.02]),np.array([0,1,-.15]),50,.0055,.25,.002,.4,1)
        e=hc; walk(e+np.array([sg*.078,-.01,.045]),np.array([0,1,.15]),11,.0045,.45,.0014,.6)
    return out
def vein_field(P,veins,scale=1.,ext=1.):
    pts=np.concatenate([np.stack([np.linspace(a,b_,3,endpoint=False) for a,b_ in zip(v[:-1],v[1:])]).reshape(-1,3) for v,_,_ in veins if len(v)>1]); rad=np.concatenate([np.full(3*(len(v)-1),r) for v,r,_ in veins if len(v)>1]); st=np.concatenate([np.repeat(np.sin(np.linspace(.35,np.pi-.35,len(v)-1))**.5*s,3) for v,_,s in veins if len(v)>1])
    d,i=cKDTree(pts).query(P,distance_upper_bound=.012); ok=np.isfinite(d); i=np.where(ok,i,0); return np.where(ok,np.exp(-(d/(rad[i]*scale))**2)*st[i],0),np.where(ok,np.exp(-(d/(rad[i]*scale*2.6*ext))**2)*st[i],0)
def grad_normal(h,P,m):
    """perturbation of the normal from a height field in metres, in uv-frame units"""
    hx=np.gradient(h,axis=1); hy=np.gradient(h,axis=0); px=np.linalg.norm(np.gradient(P,axis=1),axis=2)+1e-6; py=np.linalg.norm(np.gradient(P,axis=0),axis=2)+1e-6; return np.where(m,-hx/px,0),np.where(m,-hy/py,0)
TONE=np.array([.335,.158,.083]) # canonical skin in linear light; the runtime tints it per athlete
def skinbase(P,N,ao_,cv,red):
    b1=fbm(P,14,4,1); b2=fbm(P,60,3,5); b3=fbm(P,260,2,9)
    c=TONE*np.exp(.085*b1+.06*b2+.05*b3)[...,None]*np.array([1,1,1.]); hue=fbm(P,22,3,12); c=c*np.exp(np.stack([.05*hue,-.03*hue,-.06*hue],-1)); c=c*np.exp(red[...,None]*np.array([.16,-.10,-.10]))
    c=c*(1-(1-np.clip(ao_,0,1))[...,None]*np.array([.25,.42,.48])); return c*np.exp(np.clip(cv,-1,1)*.16)[...,None]

def frames(pg,b):
    f=skin['F'][vp[skin['F'][:,0]]==pg]; g=LOD[0][vp[LOD[0][:,0]]==pg]; hi,lo=R_[pg]; m=hi[0]>=0; X=skin['pos'][b]; P=interp(X,f,*hi); n=nrm(interp(skin['nrm'][b],f,*hi)); T=tangents(X,skin['nrm'][b],skin['uv'],f); t=interp(T[:,:3],f,*hi); t=nrm(t-n*(t*n).sum(2,keepdims=True)); bt=np.cross(n,t)*np.sign(interp(T[:,3:],f,*hi)); return f,g,m,P,n,t,bt
def finish(pg,b,N,m,g,rough):
    N=nrm(np.where(m[...,None],N,[0,0,1.])); mm=m&(R_[pg][1][0]>=0); _,lt,lb=lowframe(skin,0,b,g,*R_[pg][1]); ts=fill(np.stack([(N*lt).sum(2),(N*lb).sum(2)],2),mm); ts/=np.maximum(1,np.linalg.norm(ts,axis=2,keepdims=True)/.95); return np.dstack([ts*.5+.5,fill(rough,m)])
def handform(P,nhi,hw,J_,W_,X):
    """height in metres of what the mesh leaves out on a hand: tendons fanning to the knuckles, knuckle mounds and the lines of the palm"""
    h=np.zeros(P.shape[:2]); up=ss(.15,.7,nhi[...,1])*ss(.4,.9,hw); down=ss(.15,.7,-nhi[...,1])*ss(.4,.9,hw)
    for s,sg in(('L',1),('R',-1)):
        x=P[...,0]*sg; z=P[...,2]; on=x>0; J=lambda n:J_[BI[n+s]]*[sg,1,1]; w,i1,i2,f1,f2=[J(n) for n in('hand','index1','index2','fingers1','fingers2')]; v=X[W_[:,BI['fingers2'+s]]>.6]; row=[(i1[0],i1[2],i2[0],i2[2])]+[(f1[0]+d,(f1[2]*.0+z0),f2[0]+d*1.5,z0) for z0,d in zip(np.quantile(v[:,2],[.88,.5,.12]),(.003,.0,-.007))]
        t=np.clip((x-w[0])/(f1[0]-w[0]),0,1.4)
        for k,(kx,kz,px,pz) in enumerate(row):
            line=w[2]+.006+(kz-w[2]-.006)*np.clip(t,0,1)**.8; h+=on*up*.00085*np.exp(-((z-line)/.0021)**2)*ss(.12,.35,t)*ss(1.02,.88,(x-w[0])/(kx-w[0])); h+=on*up*(.0011*np.exp(-((x-kx)/.0075)**2-((z-kz)/.0065)**2)+.0006*np.exp(-((x-px)/.006)**2-((z-pz)/.006)**2))
            for cx in(kx+.017,px,px+.022): h-=on*down*.0007*np.exp(-((x-cx)/.0009)**2)*np.exp(-((z-pz)/.010)**4)
            if k<3: h-=on*up*.0007*np.exp(-((z-(kz+row[k+1][1])/2)/.0045)**2)*np.exp(-((x-kx)/.011)**2)
        mid=(row[1][1]+row[2][1])/2; wide=row[0][1]-row[3][1]; q=(z-row[3][1])/wide; long=f1[0]-w[0]
        for c in(.80-.10*q+.09*np.sin(q*2.4),.60+.16*q**2,.12+.62*np.clip(q,0,1.2)**1.7): h-=on*down*.0010*np.exp(-(((x-w[0])/long-c)*long/.0013)**2)*ss(-.12,.10,q)*ss(1.12,.92,q)
    return h
def body(b):
    f,low,m,P,nhi,th,bh=frames(1,b); J_=B[b]['J']; X=skin['pos'][b]; W_=skin['W']; V,F,off,bvh=scene_ao(b); A=ao(b,0,V,F,off,bvh); ao_=interp(A,f,*R_[1][0]); tri,bar=R_[1][0]
    cv=np.clip(curv(B[b]['X'],F0)[SRCV]/2.2e-4,-1.6,1.6); cv_=interp(cv,f,tri,bar); vh,vw=np.zeros((S,S)),np.zeros((S,S)); ve=limb_veins(b); vh[m],vw[m]=vein_field(P[m],ve)
    creased=sum(np.exp(-((np.abs(P[...,0])-J_[BI[n]][0])/.0075)**2)*np.cos((np.abs(P[...,0])-J_[BI[n]][0])*2*np.pi/.0048)*ss(.2,.7,nhi[...,1]) for n in('index1L','index2L','fingers1L','fingers2L'))*m
    hw=interp(W_[:,[BI[n+s] for s in 'LR' for n in('hand','thumb1','thumb2','index1','index2','fingers1','fingers2')]].sum(1),f,tri,bar); form=handform(P,nhi,hw,J_,W_,X)*m
    gx,gy=grad_normal(gaussian_filter(fill(vh*.00045+.0001*creased+form+fbm(P,420,2,31)*.00007,m),.7),fill(P,m),m); N=nhi+th*gx[...,None]+bh*gy[...,None]; red=np.zeros((S,S)); rough=.59+.05*fbm(P,40,3,40)
    palm=ss(.25,.75,-nhi[...,1])*ss(.4,.9,hw); kn=np.zeros((S,S))
    for n in('foreArmL','foreArmR'): kn+=np.exp(-(np.linalg.norm(P-(J_[BI[n]]+[0,0,-.045]),axis=2)/.03)**2)
    for n in('index1L','index1R','fingers1L','fingers1R','index2L','index2R','fingers2L','fingers2R'): kn+=.7*np.exp(-(np.abs(P[...,0]-J_[BI[n]][0])/.008)**2)*ss(.2,.7,nhi[...,1])*ss(.4,.9,hw)
    red+=kn*.08; c=skinbase(P,nhi,np.where(hw>.4,ao_,1),cv_*1.25,red); c=c*(1-.06*np.clip(kn,0,1))[...,None]; c=c*(1-palm[...,None])+palm[...,None]*np.array([.52,.27,.18])*np.exp(.1*fbm(P,120,2,3))[...,None]
    c=c*(1-vw[...,None]*np.array([.16,.10,.04])*.4)*np.exp(np.clip(form/.0008,-1.2,.7)*.16)[...,None]
    # body hair, drawn along the limbs
    r=np.random.default_rng(3); im=Image.new('L',(2*S,2*S),0); dr=ImageDraw.Draw(im); rr,cc=np.where(m); sel=r.choice(len(rr),15000); gxP=np.gradient(P,axis=1); gyP=np.gradient(P,axis=0)
    for s_ in sel:
        y,x=rr[s_],cc[s_]; p_=P[y,x]
        if hw[y,x]>.35: continue
        leg=p_[1]<1.; ax=np.array([0,-1.,0]) if leg else np.array([np.sign(p_[0]),-.35,-.2]); arm=(abs(p_[0])-J_[BI['foreArmL']][0]); 
        if not leg and arm<-.02 and r.random()<.8: continue
        if leg and nhi[y,x,2]<-.2 and r.random()<.5: continue
        ax=ax+r.normal(0,.3,3); g1,g2=gxP[y,x],gyP[y,x]; a11,a12,a22=g1@g1,g1@g2,g2@g2; det=a11*a22-a12*a12+1e-16; b1,b2=g1@ax,g2@ax; du,dv=(a22*b1-a12*b2)/det,(a11*b2-a12*b1)/det; L_=r.uniform(.006,.011); du,dv=du*L_,dv*L_
        if abs(du)+abs(dv)>40: continue
        dr.line([(2*x,2*y),(2*(x+du*.5)+r.normal(0,1),2*(y+dv*.5)+r.normal(0,1)),(2*(x+du),2*(y+dv))],fill=int(r.uniform(90,210)),width=1)
    hr=np.asarray(im.resize((S,S),Image.BOX)).astype(float)/255; c=c*(1-hr[...,None]*.62); rough-=.05*palm
    nl=np.zeros((S,S))
    for s in 'LR':
        tips=[(skin['W'][:,BI[n+s]]>.6) for n in('thumb2','index2')]
        fw2=W_[:,BI['fingers2'+s]]>.6; Q=X; ff=[np.where(t)[0] for t in tips]
        zfin=np.where(fw2)[0]; cz=np.sort(Q[zfin,2]); km=np.quantile(cz,[.12,.5,.88]); 
        for z0 in km: ff.append(zfin[np.abs(Q[zfin,2]-z0)<.008])
        for g in ff:
            if len(g)<5: continue
            up=np.array([0,1.,0]) if g is not ff[0] else nrm(np.array([0,.8,.6])); sg=1 if s=='L' else -1; far=np.argmax(Q[g]@np.array([sg,0,.15])); c0=Q[g][far]-np.array([sg*.0075,0,0]); d=P-c0; e_=np.sqrt((d[...,0]/.0072)**2+(d[...,2]/.0056)**2); nl=np.maximum(nl,ss(1.05,.88,e_)*ss(.35,.6,nhi@up)*(np.abs(d[...,1])<.014))
    c=c*(1-nl[...,None])+nl[...,None]*np.array([.56,.30,.22]); rough=rough*(1-nl)+nl*.28;
    save('body_col',srgb(fill(c,m))); save('body_nrm',finish(1,b,N,m,low,rough)); save('body_aux',np.dstack([fill(ao_,m)]*3)); return A,ve
def strands(D_,az,f1=1150,f2=330): q=np.stack([az*.085,D_[...,2]*.05+D_[...,1]*.03,0*az],2); return .75*fbm(q,f1,2,5)+.6*fbm(q,f2,2,6)
def head(b,A,ve):
    p=Photo(b); k=binary_erosion(p.fg,iterations=9).astype(np.float32); p.smooth=gaussian_filter(p.im*k[...,None],(16,16,0))/(gaussian_filter(k,16)[...,None]+1e-3); f,g,m,P,nhi,th,bh=frames(0,b); z=np.load(O+f'shell_{b}.npz'); hi=R_[0][0]; Q=interp(z['Y'][SRCV],f,*hi); Q0=interp(p.rest[SRCV],f,*hi); grown=interp(z['t'][SRCV],f,*hi); nq=nhi@z['R']; ao_=interp(A,f,*hi)
    Q=np.where(m[...,None],Q,[0,1.6,.1]); Q0=np.where(m[...,None],Q0,[0,1.6,.1]); d=Q-HC; az=np.degrees(np.arctan2(d[...,0],d[...,2])); aa=np.abs(az); rg=p.region(Q0); face=ss(1.655,1.64,Q0[...,1]); uv,_=project(Q.reshape(-1,3),p.cam)
    # what the camera saw, and beyond its limb the last good column stretched round toward the ear
    axis=.02; az2=np.degrees(np.arctan2(Q[...,0],Q[...,2]-axis)); lim=limb(p,z['Y'],Q,axis); a2=np.minimum(np.abs(az2),lim+(np.abs(az2)-lim)*.10); r_y=column(z['Y'],a2,Q[...,1],np.sign(Q[...,0]),axis); far=ss(lim-8,lim,np.abs(az2))[...,None]; Qs=Q*(1-far)+r_y*far
    ph=p.look(Q); soft=p.look(Qs,p.smooth); fz=fbm(Q0*[1,.5,1],800,3,21); soft=soft*np.exp(.42*fz*ss(.50,.20,soft[...,1]/p.skin[1])+.04*fz)[...,None]; q_=far*(Q0[...,1]<1.69)[...,None]; ps=ph*(1-q_)+soft*q_; fg=p.look(Q,gaussian_filter(binary_erosion(p.fg,iterations=7).astype(np.float32),2)); view=nrm(np.array([0,1.62,1.3])-Q); fc=(nq*view).sum(2)
    lum=lambda c:c@np.array([.2126,.7152,.0722])/(p.skin@np.array([.2126,.7152,.0722]))
    hair=ss(-1.5,2.5,rg+1.3*strands(d,np.radians(az))+1.6*fbm(Q0,600,2,6))*(p.p['cut']!='shaved'); earz=np.interp(Q0[...,1],[1.50,1.545,1.60,1.66,1.70],[.030,.008,.012,.026,.026]); wp=ss(.22,.50,fc)*fg; near=ss(earz-.006,earz+.010,Q0[...,2]+.004*fbm(Q0,160,2,3)); ear=ss(.0735,.0775,np.abs(Q0[...,0]))*ss(.092,.070,Q0[...,2])*ss(1.640,1.632,Q0[...,1])*(Q0[...,1]>1.55)
    # even out the studio light on skin
    sk=m&(rg<-4)&(fc>.45)&(fg>.9)&(Q0[...,1]>1.50)&(Q0[...,1]<1.71); l=np.log(np.clip(lum(ph),1e-3,None)); sk&=(np.abs(l)<.55); basis=lambda n:np.stack([np.ones(n.shape[:-1]),n[...,0],n[...,1],n[...,2],n[...,0]*n[...,1],n[...,1]*n[...,2],n[...,0]*n[...,2],n[...,2]**2,n[...,0]**2-n[...,1]**2],-1); G=basis(nq[sk]); co=np.linalg.solve(G.T@G+np.eye(9)*len(G)*3e-3,G.T@l[sk]); fit=basis(nq)@co; fit=np.clip(fit-np.median(fit[sk]),-.5,.5)
    med=np.median(ph[sk],0); isskin=ss(.22,.5,lum(ps)); c=ps/med*TONE*np.exp(-.8*fit*isskin*(wp+far[...,0]*(1-wp)))[...,None]; L=c@np.array([.2126,.7152,.0722])/(TONE@np.array([.2126,.7152,.0722])); low=gaussian_filter(np.where(m,L,1),5); c=c/(1+.55*np.clip(low-1.12,0,1))[...,None]
    base=skinbase(Q0,nq,np.ones_like(ao_),np.zeros_like(ao_),.5*ear); shirt=(ph[...,2]>.75*ph[...,0])&(Q0[...,1]<1.490); shirt=gaussian_filter(np.where(m,shirt,1).astype(float),5); neck=ss(1.500,1.520,Q0[...,1]+.25*np.clip(Q0[...,2]-.06,0,.05))*(1-ss(.02,.2,shirt))
    # hair past the picture: strands along the comb, thinning to skin at a clipped nape
    sn=strands(d,np.radians(az)); faded=p.p['cut'] in('buzz','fade','crop','brush','flat','ridge','spikes'); thick=ss(-1,30 if faded else 20,rg-(5 if faded else 3))*np.where(aa>58,1,0)+np.where(aa>58,0,1); thick=gaussian_filter(np.where(m,thick,1),6)
    cov=hair*np.clip(thick*1.5+.55*fbm(Q0,900,2,4)*np.clip(1-thick,0,1)*(thick>.02),0,1); hcol=np.array([.0215,.0158,.0124])*np.exp(.85*sn)[...,None]; base=base*(1-cov[...,None])+hcol*cov[...,None]
    w=(1-ear)*(1-cov*ss(44,52,aa))*np.maximum(wp*(np.abs(az2)<lim+4),near*ss(1.69,1.665,Q0[...,1]))*neck*np.where((nq[...,1]<-.55)&(Q0[...,1]<1.535),.0+1.*(lum(ps)<.5),1); w=gaussian_filter(np.where(m,w,0),1.5); c=c*w[...,None]+base*(1-w)[...,None]
    H_=np.maximum(np.where(aa<62,ss(-1,1,rg)*ss(.5,.25,lum(c/TONE*p.skin)),0),(1-w)*cov)*(p.p['cut']!='shaved'); lh=np.clip(c@np.array([.2126,.7152,.0722]),1e-4,None); c=np.where((H_>.3)[...,None],c*(np.minimum(lh,.012+.35*np.clip(lh-.012,0,1))/lh)[...,None],c); c=c*(1-(1-ao_)*(1-H_)*.35)[...,None]
    # growth on the face: how dark the picture is says how much of the skin it covers, and the hair itself is brown-black, never a black hole
    may=p.allowed(Q0); by=ss(1.608,1.592,Q0[...,1])*may; shade=(1-may)*ss(1.60,1.57,Q0[...,1])*(1-ear); shade=np.maximum(shade,.8*ss(34,43,aa)*ss(1.672,1.655,Q0[...,1])*ss(1.585,1.60,Q0[...,1])*(1-ear)); lc=c@np.array([.2126,.7152,.0722])/(TONE@np.array([.2126,.7152,.0722])); warmth=(c[...,0]/(c[...,2]+1e-4))/(TONE[0]/TONE[2]); cool=ss(.80,.45,warmth)*ss(.95,.6,lc); cf=np.clip(np.maximum(ss(.62,.12,lc),.75*cool),0,1)*by*(1-ss(1.02,1.2,(c[...,0]/(c[...,1]+1e-4))/(TONE[0]/TONE[1]))*(np.abs(Q0[...,1]-1.553)<.012)*(np.abs(Q0[...,0])<.028)); cf=np.where(m,cf,0)
    lift=np.clip(.70/np.clip(gaussian_filter(np.where(m,lc,1),3),.02,None),1,9)[...,None]; c=c*(1-shade[...,None])+shade[...,None]*(.55*np.minimum(c*lift,TONE*1.1)+.45*TONE*.80)
    tem=(ss(-13,-4,rg)*ss(28,42,aa)*ss(60,50,aa)*(1-H_)*(Q0[...,1]>1.60))[...,None]*.6; c=c*(1-tem)+base*tem; edge=(ss(-12,2,rg)**1.3*ss(24,40,aa)*(1-ear)*(Q0[...,1]>1.60)*(p.p['cut']!='shaved'))[...,None]*.8*np.clip(1+.3*fbm(Q0,900,2,4),0,1.6)[...,None]; edge=np.clip(edge,0,.85); c=c*(1-edge)+hcol*edge # clipped stubble leading into the hair
    joins=p.p['beard'] in('boxed','full','round','short','taper','chinstrap'); low=1.545 if joins else 1.606; narrow=.010*ss(1.665,low+.012,Q0[...,1]); grain=fbm(Q0*[1,.22,1],900,2,35); burn=ss(.072,.060,Q0[...,2]+narrow+.004*grain)*ss(1.676,1.660,Q0[...,1])*ss(low,low+(.015 if joins else .034),Q0[...,1]+.005*grain)*ss(.038,.045,Q0[...,2])*(1-ear)*(p.p['cut']!='shaved'); cf=np.maximum(gaussian_filter(np.where(m,cf,0),2.4),.86*burn*np.clip(1+.35*grain,0,1.1)) # the beard meets the hair in front of the ear
    lips=ss(1.02,1.16,(c[...,0]/(c[...,1]+1e-4))/(TONE[0]/TONE[1]))*(np.abs(Q0[...,1]-1.553)<.013)*(np.abs(Q0[...,0])<.030); stub=STUBBLE.get(p.p['beard'],0)*np.maximum(*p.razor(Q0))*ss(1.606,1.580,Q0[...,1]-.25*np.clip(.075-Q0[...,2],0,.06))*(1-ear)*(1-gaussian_filter(np.where(m,lips,0),1.5))*np.clip(1+.55*fbm(Q0,900,3,41)+.25*fbm(Q0,60,2,7),.3,1.5); cf=np.maximum(cf,gaussian_filter(np.where(m,stub,0),.8))
    fine=np.exp(.45*fbm(Q0*[1.6,.55,1.6],900,3,33)); under=np.clip(gaussian_filter(np.where(m,lc,1),6),.55,1.)[...,None]*TONE*.88; c=c*(1-cf[...,None])+cf[...,None]*(under*(1-.88*cf[...,None])+.88*cf[...,None]*np.array([.0270,.0200,.0158])*fine[...,None])
    # the upper lid rolls into view when the eye shuts, so it cannot stay as dark as the shade it sits in
    el=np.exp(-(((np.abs(Q0[...,0])-.032)/.019)**4+((Q0[...,1]-1.6300)/.0052)**6))*(Q0[...,2]>.07)*(Q0[...,1]>1.6215); lc=np.clip(gaussian_filter(np.where(m,c@np.array([.2126,.7152,.0722]),.2),2.5),.004,None)/(TONE@np.array([.2126,.7152,.0722])); lift=np.clip(.62/lc,1,8); c=c*(1-el[...,None])+el[...,None]*(.45*c*lift[...,None]+.55*TONE*.62)
    bd=np.zeros((S,S)); lc=c@np.array([.2126,.7152,.0722])/(TONE@np.array([.2126,.7152,.0722])); furry=ss(.42,.16,lc); lip=np.where(m,ss(1.10,1.30,(c[...,0]/(c[...,1]+1e-4))/(TONE[0]/TONE[1]))*(np.abs(Q0[...,1]-1.553)<.016)*(np.abs(Q0[...,0])<.032)*(Q0[...,2]>.1),0)
    ld=np.log(np.clip(fill(lc,m),.02,None)); hf=ld-gaussian_filter(ld,3.5); h=np.clip(hf,-.6,.6)*(.00005+.00022*furry)*(1-.85*np.where(m,ss(-26,-14,rg)*ss(2,-2,rg)*(Q0[...,1]>1.655),0))+fbm(Q0,900,2,77)*.00003+.00022*cov*sn; gx,gy=grad_normal(gaussian_filter(h,.6),fill(P,m),m); N=nhi+th*gx[...,None]+bh*gy[...,None]
    vh,vw=np.zeros((S,S)),np.zeros((S,S)); vh[m],vw[m]=vein_field(P[m],ve); rough=.57+.04*fbm(Q0,60,3,40); rough=rough*(1-lip)+lip*.36; rough=np.maximum(rough,.74*furry)
    save(f'head_{b}_col',srgb(fill(c,m))); save(f'head_{b}_nrm',finish(0,b,N,m,g,rough))
    if b==REF: save('head_aux',np.dstack([fill(ao_*.7+.3,m)]*3))
    print(b,'skin rms before',np.std(l[sk]).round(3),'after',np.std((l-fit)[sk]).round(3),flush=True)
def limb(p,Y,Q,axis):
    """largest azimuth the portrait shows at each height and side, a little inside the outline"""
    fg=gaussian_filter(binary_erosion(p.fg,iterations=14).astype(np.float32),2); ys=np.linspace(1.45,1.80,71); as_=np.arange(20,64,1.); o=[]
    for sg in(-1,1):
        a,y=np.meshgrid(as_,ys); k=(p.look(column(Y,a,y,sg,axis),fg)>.9); m=np.array([as_[np.argmin(q)]-1 if not q.all() else as_[-1] for q in k]); m=np.clip(minimum_filter1d(m,5),24,52); o.append(gaussian_filter1d(m,2.))
    return np.where(Q[...,0]<0,np.interp(Q[...,1],ys,o[0]),np.interp(Q[...,1],ys,o[1]))
def column(Y,a,y,sg,axis):
    """point of the head surface at an azimuth and height, off a small smooth table"""
    k=Y[:,1]>1.44; q=np.degrees(np.arctan2(np.abs(Y[k,0]),Y[k,2]-axis)); r=np.hypot(Y[k,0],Y[k,2]-axis); ys=np.linspace(1.45,1.86,60); as_=np.linspace(0,90,31); T=cKDTree(np.stack([q*.0016,Y[k,1]],1)); G=np.stack(np.meshgrid(as_*.0016,ys,indexing='ij'),2); d,i=T.query(G.reshape(-1,2),k=6); w=1/(d+.002); t=gaussian_filter(((r[i]*w).sum(1)/w.sum(1)).reshape(31,60),1); rr=map_coordinates(t,[a/3,(y-1.45)/.41*59],order=1,mode='nearest'); an=np.radians(a); return np.stack([sg*rr*np.sin(an),y,axis+rr*np.cos(an)],-1)
from heads import project; from scipy.ndimage import binary_erosion,map_coordinates,minimum_filter1d,gaussian_filter1d
R_=[[raster(skin['uv'],F_[vp[F_[:,0]]==pg],S) for F_ in(skin['F'],LOD[0])] for pg in(0,1)] if __name__=='__main__' else None
if __name__=='__main__':
    only=sys.argv[1:]; c=O+'bodyao.pkl'
    if only and 'body' not in only and os.path.exists(c): A,ve=pickle.load(open(c,'rb'))
    else: A,ve=body(REF); pickle.dump((A,ve),open(c,'wb'))
    for b in [q for q in only if q!='body'] or ([] if only else BUILDN): head(b,A,ve)
