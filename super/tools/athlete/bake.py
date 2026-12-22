import os
LAB=os.environ['ATHLETE_LAB']; MHR=os.environ.get('MHR_DIR',LAB+'/mhr'); REPO=os.path.abspath(__file__).split('/super/')[0]
import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from kit import *; from raster import *; from drape import pose; from hair import hc,beardmask,scalp,azel,region,goateemask
from scipy.spatial import cKDTree
import pickle, bpy; from mathutils.bvhtree import BVHTree; from mathutils import Vector
from PIL import Image, ImageDraw, ImageFilter
TX=O+'tex/'; S=1024
D=pickle.load(open(O+'parts0.pkl','rb')); PT=D['parts']; LOD=pickle.load(open(O+'lods.pkl','rb'))[0]; H=D['H']; skin=PT[0]; vp=skin['vpage']; TV=skin['src']; t2v=np.load(O+'t2v.npy'); SRCV=t2v[TV]
nrm=lambda v:v/(np.linalg.norm(v,axis=-1,keepdims=True)+1e-20)
srgb=lambda x:np.where(x<=.0031308,x*12.92,1.055*np.clip(x,1e-9,None)**(1/2.4)-.055); lin=lambda x:np.where(x<=.04045,x/12.92,((x+.055)/1.055)**2.4)
SC=dict(raider='a55c995c',raider2='65836fbb',corner='c370d7b2',cover='4539cc20',tall='9311f4f8')
def save(name,img,q=None): Image.fromarray((np.clip(img,0,1)*255+.5).astype(np.uint8)[::-1]).save(TX+name+'.png')
def scene_ao(b):
    rp=pose(1.); V=[];F=[];n=0;off={}
    for i,p in enumerate(PT):
        if p['only'] and b not in p['only'] or p['kind']==4: continue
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
        e=hc(B,b); walk(e+np.array([sg*.078,-.01,.045]),np.array([0,1,.15]),11,.0045,.45,.0014,.6)
    return out
def vein_field(P,veins,scale=1.,ext=1.):
    pts=np.concatenate([np.stack([np.linspace(a,b_,3,endpoint=False) for a,b_ in zip(v[:-1],v[1:])]).reshape(-1,3) for v,_,_ in veins if len(v)>1]); rad=np.concatenate([np.full(3*(len(v)-1),r) for v,r,_ in veins if len(v)>1]); st=np.concatenate([np.repeat(np.sin(np.linspace(.35,np.pi-.35,len(v)-1))**.5*s,3) for v,_,s in veins if len(v)>1])
    d,i=cKDTree(pts).query(P,distance_upper_bound=.012); ok=np.isfinite(d); i=np.where(ok,i,0); return np.where(ok,np.exp(-(d/(rad[i]*scale))**2)*st[i],0),np.where(ok,np.exp(-(d/(rad[i]*scale*2.6*ext))**2)*st[i],0)
def grad_normal(h,P,m):
    """perturbation of the normal from a height field in metres, in uv-frame units"""
    hx=np.gradient(h,axis=1); hy=np.gradient(h,axis=0); px=np.linalg.norm(np.gradient(P,axis=1),axis=2)+1e-6; py=np.linalg.norm(np.gradient(P,axis=0),axis=2)+1e-6; return np.where(m,-hx/px,0),np.where(m,-hy/py,0)
# per athlete: brow start, end, height, rise to the peak, drop at the tail, half thickness, strand count, darkness, slope at the inner end; then scan detail, stubble on the jaw, moustache shadow
BROW=dict(raider=(.0130,.0530,1.6385,.0072,-.0030,.0037,860,1.0,.0010),raider2=(.0120,.0500,1.6420,.0050,-.0050,.0034,800,.86,.0),corner=(.0105,.0530,1.6400,.0030,-.0040,.0046,1100,1.0,.0004),cover=(.0140,.0480,1.6425,.0046,-.0030,.0031,680,.80,-.0006),tall=(.0128,.0560,1.6410,.0078,-.0060,.0027,680,.90,-.0002))
LOOK=dict(raider=(.55,.16,.18),raider2=(.70,.40,.60),corner=(.95,.85,1.),cover=(.60,.30,.70),tall=(.90,.48,.75))
def browfield(b,mp):
    x0,x1,y0,rise,drop,h,_,_,tilt=BROW[b]; ax=np.abs(mp[...,0]); t=(ax-x0)/(x1-x0); u=np.clip(t,0,1); y=y0+rise*np.sin(np.clip(u/.68,0,1)*np.pi/2)+(drop-0)*np.clip((u-.68)/.32,0,1)**1.4+tilt*(1-u); th=h*(.80+.55*np.clip(u/.3,0,1)-.95*np.clip((u-.45)/.55,0,1)**1.3); d=(mp[...,1]-y)/th
    f=np.exp(-np.abs(d)**2.6)*ss(-.05,.12,t)*ss(1.04,.93,t)*(mp[...,2]>.03)*np.clip(.62+.5*u/.3,0,1)
    if b=='raider': f=f*(1-np.exp(-(((ax-.0415)+.35*(mp[...,1]-1.645))/.0009)**2)*(mp[...,0]>0))
    return f,u
TONE=np.array([.335,.158,.083]) # canonical skin in linear light; the runtime tints it per athlete
def skinbase(P,N,ao_,cv,red):
    b1=fbm(P,14,4,1); b2=fbm(P,60,3,5); b3=fbm(P,260,2,9)
    c=TONE*np.exp(.085*b1+.06*b2+.05*b3)[...,None]*np.array([1,1,1.]); hue=fbm(P,22,3,12); c=c*np.exp(np.stack([.05*hue,-.03*hue,-.06*hue],-1)); c=c*np.exp(red[...,None]*np.array([.16,-.10,-.10]))
    c=c*(1-(1-np.clip(ao_,0,1))[...,None]*np.array([.25,.42,.48])); return c*np.exp(np.clip(cv,-1,1)*.16)[...,None]
def freckles(P,dens,seed,size=.0012):
    r=np.random.default_rng(seed); k=r.choice(len(P),dens,replace=False); return P[k],r.uniform(.6,1.7,dens)*size
def strokes(size,segs,width,blur=0):
    im=Image.new('L',(size,size),0); d=ImageDraw.Draw(im)
    for (x0,y0,x1,y1,a) in segs: d.line([(x0,y0),(x1,y1)],fill=int(a),width=width)
    return im
# ------------------------------------------------------------------ lps transfer
zl=np.load(O+'lps.npz'); LV,LF,LUV,LY=zl['v'],zl['f'],zl['uv'].astype(float).copy(),zl['y']; LUV[...,1]=1-LUV[...,1]
imc=lambda f:np.asarray(Image.open(LAB+'/dl/lps/'+f).convert('RGB')).astype(np.float32)/255
LC,LS,LN=lin(imc('Map-COL.jpg')),imc('Map-SPEC.jpg')[...,0],imc('Infinite-Level_02_Tangent_SmoothUV.jpg')*2-1
def bil(im,uv):
    h,w=im.shape[:2]; x=np.clip(uv[:,0]*w-.5,0,w-1.001); y=np.clip((1-uv[:,1])*h-.5,0,h-1.001); i=x.astype(int); j_=y.astype(int); fx=(x-i); fy=(y-j_); s=(lambda q:q) if im.ndim==2 else (lambda q:q[:,None]); return (im[j_,i]*s((1-fx)*(1-fy))+im[j_,i+1]*s(fx*(1-fy))+im[j_+1,i]*s((1-fx)*fy)+im[j_+1,i+1]*s(fx*fy))
LVN=vnorm_w(LV,LF); LT=None
def lps_lookup(P):
    bv=BVHTree.FromPolygons(LV.tolist(),LF.tolist()); n=len(P); tri=np.zeros(n,int); bc=np.zeros((n,3)); dist=np.zeros(n)
    A,Bb,Cc=LV[LF[:,0]],LV[LF[:,1]],LV[LF[:,2]]
    for k in range(n): q=bv.find_nearest(P[k]); tri[k]=q[2]; bc[k]=q[0]; dist[k]=q[3]
    a,b,c=A[tri],Bb[tri],Cc[tri]; v0,v1,v2=b-a,c-a,bc-a; d00,d01,d11,d20,d21=[(x*y).sum(1) for x,y in((v0,v0),(v0,v1),(v1,v1),(v2,v0),(v2,v1))]; dn=d00*d11-d01**2+1e-20; w1=(d11*d20-d01*d21)/dn; w2=(d00*d21-d01*d20)/dn; w=np.clip(np.stack([1-w1-w2,w1,w2],1),0,1); w/=w.sum(1,keepdims=True); uv=(LUV[tri]*w[:,:,None]).sum(1)
    e1,e2=b-a,c-a; u=LUV[tri]; d1,d2=u[:,1]-u[:,0],u[:,2]-u[:,0]; r=d1[:,0]*d2[:,1]-d2[:,0]*d1[:,1]; r=np.where(np.abs(r)<1e-12,1e-12,r); t=(e1*d2[:,1:]-e2*d1[:,1:])/r[:,None]; N=nrm((LVN[LF[tri]]*w[:,:,None]).sum(1)); t=nrm(t-N*(t*N).sum(1,keepdims=True)); bt=(e2*d1[:,:1]-e1*d2[:,:1])/r[:,None]; bt=nrm(bt-N*(bt*N).sum(1,keepdims=True)-t*(bt*t).sum(1,keepdims=True)); tn=bil(LN,uv); return uv,dist,N,nrm(t*tn[:,:1]+bt*tn[:,1:2]+N*np.maximum(tn[:,2:],.2))
if __name__=='__main__':
    only=sys.argv[1:]
    Fs=[skin['F'][vp[skin['F'][:,0]]==k] for k in(0,1)]; Fl=[LOD[0][vp[LOD[0][:,0]]==k] for k in(0,1)]
    hiR=[raster(skin['uv'],f,S) for f in Fs]; loR=[raster(skin['uv'],f,S) for f in Fl]; M=[h[0]>=0 for h in hiR]
    # shared lookup of the scan on the mean head
    m=M[0]; yp=interp(LY[SRCV],Fs[0],*hiR[0]); face=m&(yp[...,1]>1.44); cache=O+'lpslk.npz'
    import os
    if not os.path.exists(cache): r=lps_lookup(yp[face].astype(float)); np.savez(cache,*r)
    z=np.load(cache); luv,ldist,lN,lNd=[z[k] for k in z.files]
    base_shape=L['base_shape']/100; mp=interp(base_shape[SRCV],Fs[0],*hiR[0])
    lc=np.zeros((S,S,3)); lc[face]=bil(LC,luv); ls=np.zeros((S,S)); ls[face]=bil(LS,luv); dN=np.zeros((S,S,3)); dN[face]=lNd-lN
    okm=np.zeros((S,S)); okm[face]=(ldist<.006)*1.; okm=gaussian_filter(okm,2)
    zf=ss(-.0,.03,mp[...,2])*ss(1.72,1.69,mp[...,1])*ss(1.475,1.50,mp[...,1]); fw=okm*zf  # face weight, away from the scan's crown seams
    lum=lc.mean(2)
    ref=np.array([np.median(lc[face&(fw>.9)&(ls>.35)][:,k]) for k in range(3)]); print('scan ref',ref)
    browM=np.zeros((S,S)); by=mp[...,1]; browM=fw*ss(.62,.40,lum/ref.mean())*ss(1.625,1.632,by)*ss(1.668,1.655,by)*(np.abs(mp[...,0])<.062); browM=gaussian_filter(browM,1.5)
    eyeline=1.625
    for b in (only if only and only[0]!='kit' else BUILDN) if not(only and only[0]=='kit') else []:
        J_=B[b]['J']; k_=B[b]['k']*B[b]['hs']/1.05
        V,F,off,bvh=scene_ao(b); A=ao(b,0,V,F,off,bvh); X=skin['pos'][b]; cv=curv(B[b]['X'],F0)[SRCV]; cv=np.clip(-cv/2.2e-4,-1.6,1.6)*-1*-1
        ve=limb_veins(b); zz=np.load(O+f'r_{SC[b]}.npz'); xr=zz['x'][SRCV]; sculpt=np.load(O+f's_{SC[b]}.npz'); tree=cKDTree(sculpt['v']); SN=sculpt['n']; handw=fam_(b) if 0 else None
        W_=skin['W']; kp=W_[:,[BI['head'],BI['jaw']]].sum(1)+W_[:,[i for i in range(41) if any(BN[i].startswith(q) for q in('hand','thumb','index','fingers','foot','toe'))]].sum(1); kp=np.clip(kp*1.3,0,1)
        Nreg=vnorm(zz['x'],F0)[SRCV]
        for pg in(0,1):
            f=Fs[pg]; tri,bar=hiR[pg]; m=M[pg]; P=interp(X,f,tri,bar); ao_=interp(A,f,tri,bar); cv_=interp(cv,f,tri,bar)
            nhi=nrm(interp(skin['nrm'][b],f,tri,bar)); T=tangents(X,skin['nrm'][b],skin['uv'],f); th=interp(T[:,:3],f,tri,bar); th=nrm(th-nhi*(th*nhi).sum(2,keepdims=True)); w=np.sign(interp(T[:,3:],f,tri,bar)); bh=np.cross(nhi,th)*w
            # sculpt detail in the registered pose
            pr=interp(xr,f,tri,bar); nr=nrm(interp(Nreg,f,tri,bar)); Tr=tangents(xr,Nreg,skin['uv'],f); tr=interp(Tr[:,:3],f,tri,bar); tr=nrm(tr-nr*(tr*nr).sum(2,keepdims=True)); br=np.cross(nr,tr)*w; kpt=interp(kp,f,tri,bar)
            q=pr[m]; d,i=tree.query(q,k=6); wgt=1/(d+4e-4); cs=(SN[i]*nr[m][:,None]).sum(2)>.2; wgt=wgt*cs+1e-9; sn=nrm((SN[i]*wgt[...,None]).sum(1)); good=((d[:,0]<.006)&cs.any(1))*(1-kpt[m]); loc=np.stack([(sn*tr[m]).sum(1),(sn*br[m]).sum(1),(sn*nr[m]).sum(1)],1); dx=np.zeros((S,S,2)); dx[m]=loc[:,:2]/np.maximum(loc[:,2:],.35)*good[:,None]*1.25; dx=np.stack([gaussian_filter(dx[...,k],.8) for k in(0,1)],2)
            vh,vw=np.zeros((S,S)),np.zeros((S,S)); vh[m],vw[m]=vein_field(P[m],ve); hgt=vh*.0016*(1.0 if pg else .6)
            fill_=lambda im:fill(im,m)
            if pg==1: hgt=hgt+fbm(P*np.array([1,1,1]),420,2,31)*.00007
            gx,gy=grad_normal(gaussian_filter(fill_(hgt),.7),fill_(P),m); dx[...,0]+=gx; dx[...,1]+=gy*1.0
            N=nhi+th*dx[...,:1]+bh*dx[...,1:]*1.0
            # note: v grows with rows, bitangent follows +v
            red=np.zeros((S,S)); rough=.50+.05*fbm(P,40,3,40)
            if pg==1:
                hw=interp(W_[:,[BI[n+s] for s in 'LR' for n in('hand','thumb1','thumb2','index1','index2','fingers1','fingers2')]].sum(1),f,tri,bar); palm=ss(.25,.75,-nhi[...,1])*ss(.4,.9,hw); kn=np.zeros((S,S))
                for n in('foreArmL','foreArmR'): kn+=np.exp(-(np.linalg.norm(P-(J_[BI[n]]+[0,0,-.045]),axis=2)/.03)**2)
                for n in('index1L','index1R','fingers1L','fingers1R','index2L','index2R','fingers2L','fingers2R'): kn+=.7*np.exp(-(np.abs(P[...,0]-J_[BI[n]][0])/.008)**2)*ss(.2,.7,nhi[...,1])*ss(.4,.9,hw)
                red+=kn*.5; c=skinbase(P,nhi,np.where(hw>.4,ao_,1),cv_*1.25,red); c=c*(1-.28*np.clip(kn,0,1))[...,None]; c=c*(1-palm[...,None])+palm[...,None]*np.array([.52,.27,.18])*np.exp(.1*fbm(P,120,2,3))[...,None]
                c=c*(1-vw[...,None]*np.array([.16,.10,.04])*.8)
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
                c=c*(1-nl[...,None])+nl[...,None]*np.array([.56,.30,.22]); rough=rough*(1-nl)+nl*.28; glow=vw
            else:
                ey=np.array([D['eyeC'][b][s][0] for s in 'LR']); mouth=B[b]['X'][H['mouth']].mean(0); mouth[0]=0; c0=hc(B,b); PF=P[m]
                sf=np.zeros((S,S)); sf[m]=scalp(PF,c0); bm=np.zeros((S,S)); mo=np.zeros((S,S)); bm[m],mo[m]=beardmask(PF,None,k_,None,mouth); gt=np.zeros((S,S)); gt[m]=goateemask(PF,k_,mouth)
                red=.5*np.exp(-(np.linalg.norm((P-(mouth+np.array([0,.04,.02])*k_))/np.array([.02,.02,.03])/k_,axis=2))**2)+.35*sum(np.exp(-(np.linalg.norm(P-(mouth+np.array([s*.042,.035,-.01])*k_),axis=2)/(.022*k_))**2) for s in(1,-1))
                ear=ss(.066,.076,np.abs(P[...,0])/k_)*ss(.08,.05,np.abs(P[...,1]-ey[0,1])/k_); c=skinbase(P,nhi,ao_,cv_*.45,red+ear*.7)
                rel=np.log(np.clip(lc,1e-3,None)/ref); rel=np.clip(rel,-1.2,.5); keepw=fw*(1-np.clip(gaussian_filter(browM*3.,5)*2.2,0,1)); rel=np.stack([np.where(keepw>.02,rel[...,k],0)*1. for k in range(3)],2); soft=np.stack([gaussian_filter(rel[...,k]*keepw,9)/(gaussian_filter(keepw,9)+1e-3) for k in range(3)],2); g_=(keepw/np.maximum(fw,1e-3))[...,None]; rel=rel*g_+soft*(1-g_); lowf=np.stack([gaussian_filter(rel[...,k]*fw,14)/(gaussian_filter(fw,14)+1e-3) for k in range(3)],2); rel=rel-lowf*np.array([.55,.35,.3])-(lowf.mean(2,keepdims=True))*.1; c=c*np.exp(np.clip(rel,-.55,.4)*fw[...,None]*np.array([.85,.8,.75])*LOOK[b][0])
                lip=ss(.45,.8,np.clip((lc[...,0]/(lc[...,1]+1e-3)-ref[0]/ref[1])/(ref[0]/ref[1])*2.2,0,1))*(np.abs(mp[...,1]-1.548)<.022)*(np.abs(mp[...,0])<.034)*fw; lip=gaussian_filter(lip,1.2); lipc=np.array([.30,.105,.085]); c=c*(1-lip[...,None]*.62)+lipc*lip[...,None]*.62*np.exp(.12*fbm(P*np.array([3,1,1]),300,2,8))[...,None]
                sock_=sum(np.exp(-(np.linalg.norm((P-(e-np.array([0,.013,-.012])*k_))/np.array([.018,.007,.02])/k_,axis=2))**2) for e in ey); c=c*np.exp(-sock_[...,None]*np.array([.18,.26,.26])); lidc=sum(np.exp(-(np.linalg.norm((P-(e+np.array([0,.009,.010])*k_))/np.array([.018,.006,.02])/k_,axis=2))**2) for e in ey); c=c*np.exp(-lidc[...,None]*np.array([.12,.2,.2]))
                # brows: strokes that follow the scan's own brow shape
                r=np.random.default_rng(11+len(b)); K=2; im=Image.new('L',(K*S,K*S),0); dr=ImageDraw.Draw(im); gxP=np.gradient(P,axis=1); gyP=np.gradient(P,axis=0)
                def stroke(y,x,ax,L_,al,wd=1,bend=.0):
                    g1,g2=gxP[y,x],gyP[y,x]; a11,a12,a22=g1@g1,g1@g2,g2@g2; det=a11*a22-a12*a12+1e-16; b1,b2=g1@ax,g2@ax; du,dv=(a22*b1-a12*b2)/det*L_,(a11*b2-a12*b1)/det*L_
                    if abs(du)+abs(dv)>70: return
                    dr.line([(K*x,K*y),(K*(x+du*.5-dv*bend),K*(y+dv*.5+du*bend)),(K*(x+du),K*(y+dv))],fill=int(al),width=wd)
                bmx,bu=browfield(b,mp); bmx=bmx*m; rr,cc=np.where(bmx>.10); pr_=bmx[rr,cc]; bw=BROW[b]; mid=browfield(b,mp+np.array([0,.0012,0]))[0]-browfield(b,mp-np.array([0,.0012,0]))[0]
                for s_ in r.choice(len(rr),bw[6],p=pr_/pr_.sum()):
                    y,x=rr[s_],cc[s_]; sg=np.sign(P[y,x][0]); u_=bu[y,x]; lo=np.clip(mid[y,x]*1.2,-.8,.8); ax=np.array([sg*(.30+.95*min(1,u_*1.6)),.95-1.25*min(1,u_*1.5)+.35*lo,-.15*u_])+r.normal(0,.13,3); stroke(y,x,ax,r.uniform(.0045,.0080)*k_,r.uniform(110,230),1 if r.random()<.8 else 2,.10*sg)
                bp=bmx
                br_=np.asarray(im.resize((S,S),Image.BOX)).astype(float)/255; br_=np.clip(br_*1.15,0,1)*bw[7]; under=gaussian_filter(bp,1.6)*.42*bw[7]; c=c*(1-under[...,None]*np.array([.62,.66,.68])); c=c*(1-br_[...,None])+br_[...,None]*np.array([.020,.012,.008])
                # stubble and beard base
                gd,mg=LOOK[b][1:]; bm=np.maximum(bm,0); grow=np.maximum(np.maximum(bm*(1-mo)*gd,mo*mg),(np.where(m,gt,0)*.95 if b=='tall' else 0))*ss(-.080,-.060,(P[...,1]-mouth[1])/k_+.62*np.clip(-(P[...,2]-mouth[2])/k_-.015,0,1))*ss(-.9,.4,fbm(P,120,2,70)+1.1*bm); im=Image.new('L',(K*S,K*S),0); dr=ImageDraw.Draw(im); rr,cc=np.where((grow>.06)&m); pr_=grow[rr,cc]
                for s_ in r.choice(len(rr),int(26000*np.clip(pr_.mean()*2,.5,1.4)),p=pr_/pr_.sum()):
                    y,x=rr[s_],cc[s_]; p_=P[y,x]; ax=np.array([(p_[0])*5,-1,.1])+r.normal(0,.35,3); stroke(y,x,ax,r.uniform(.0010,.0026 if b!='corner' else .006)*k_,r.uniform(110,235),1)
                st=np.asarray(im.resize((S,S),Image.BOX)).astype(float)/255; c=c*(1-gaussian_filter(grow,2.)[...,None]*np.array([.46,.42,.36])); c=c*(1-np.clip(st*1.15,0,1)[...,None]*.80)
                # hair and heavy beards: strands painted along the way the hair lies
                rg=np.full((S,S),-90.); rg[m]=region(b,PF,c0); d=P-c0; hc_=np.array([.0165,.0112,.0082])
                if b=='raider2': kn=nrm(np.array([0,.098,-.045])); e1=np.array([1.,0,0]); e2=np.cross(kn,e1); a_=np.arctan2(d@e2,d@e1)*.075; l_=d@kn
                else: a_=np.arctan2(d[...,0],np.maximum(d[...,1],-.02)+.03)*.085; l_=d[...,2]+.35*d[...,1]
                if b=='corner': sn=fbm(P,950,2,5)+.5*fbm(P,260,2,6)
                elif b=='cover': Wp=np.stack([fbm(P,110,2,q) for q in(1,2,3)],2)*.012; sn=1.3*fbm(P+Wp,330,3,5)
                else: Qs=np.stack([a_*1.0,l_*.05,0*a_],2); sn=.75*fbm(Qs,1150,2,5)+.6*fbm(Qs,330,2,6)
                hm=ss(-5.0,6.5,rg+3.4*sn+2.2*fbm(P,70,2,9)+1.6*fbm(P,420,2,19)); below=ss(12,-14 if b in('raider','raider2','corner') else -3,-rg-10)
                side=(1-hm)*ss(0,6,sf+13)*(sf>-13)*ss(-34,0,rg)*(np.abs(d[...,0])/k_>.045)*(P[...,1]>mouth[1]+.045*k_); fuzz=side*np.clip(.70+.60*fbm(P,900,2,8),0,1)*.80*ss(-40,-4,rg)**1.3
                cov=np.maximum(hm,fuzz); hs_=hm*np.clip(.5+.6*sn,0,1); dens_=cov
                xm=np.abs(P[...,0])/k_; Qb=np.stack([P[...,0]+np.sign(P[...,0])*(P[...,1]-mouth[1])*np.clip(xm/.03,0,1)*.55*(mo>.1),P[...,1]*.10,P[...,2]*.5],2); bn=.8*fbm(Qb,620,2,12)+.5*fbm(Qb,230,2,13)
                heavy=(b=='corner')*ss(.30,.80,bm+.20*bn+.10*fbm(P,420,2,3)-.12); heavy=np.maximum(heavy,ss(.25,.85,mo+.26*bn*ss(.05,.5,mo)-.05)*dict(raider=.0,raider2=.90,corner=1.,cover=.80,tall=.78)[b]); heavy=np.maximum(heavy,.95*ss(.25,.85,gt+.24*bn*ss(.05,.5,gt)-.05)*(b=='tall'))
                hcol=hc_*np.exp(.75*sn)[...,None]; c=c*(1-cov[...,None]*np.array([.97,.96,.95]))+hcol*cov[...,None]; c=c*(1-heavy[...,None]*.95)+1.25*hc_*np.exp(.85*bn)[...,None]*heavy[...,None]*.95; hs_=np.maximum(hs_,heavy*np.clip(.5+.6*bn,0,1))*2.2*(.5 if b=='corner' else 1)*np.clip(cov+heavy,0,1); dens_=np.maximum(cov,heavy)
                rough=.55-.10*fw*np.clip((ls-.35)*2,-.3,1)+.05*fbm(P,60,3,40); rough=rough*(1-lip)+lip*.33; rough=np.maximum(rough,.72*np.clip(br_*1.6+dens_*.95,0,1)); rough+=.06*bm*gd
                lf=nrm(nhi+dN*(fw*g_[...,0])[...,None]*1.45*(.45+.55*LOOK[b][0])); N=N+(lf-nhi)
                hh=gaussian_filter(br_,.8)*.00016+gaussian_filter(st,.6)*.00025*gd+hs_*.0002+fbm(P,900,2,77)*.000045; gx,gy=grad_normal(hh,fill_(P),m); N=N+th*gx[...,None]+bh*gy[...,None]
                c=c*(1-vw[...,None]*np.array([.12,.07,.03])*.6*(1-dens_[...,None])); glow=vw
            N=nrm(np.where(m[...,None],N,[0,0,1.]))
            lm=loR[pg][0]>=0; ln,lt,lb=lowframe(skin,0,b,Fl[pg],*loR[pg]); ts=np.stack([(N*lt).sum(2),(N*lb).sum(2)],2); mm=lm&m; ts=fill(ts,mm); ts=ts/np.maximum(1,np.linalg.norm(ts,axis=2,keepdims=True)/.95)
            c=fill(c,m); rough=fill(rough,m); ao2=fill(ao_,m); glow=fill(np.where(m,glow,0),m)
            nm=['head','body'][pg]
            if pg==0 or b=='raider': save(f'{nm}_{b}_col' if pg==0 else 'body_col',srgb(c))
            save(f'{nm}_{b}_nrm',np.dstack([ts*.5+.5,rough])); save(f'{nm}_{b}_aux',np.dstack([ao2,glow,0*ao2]))
            print(b,nm,'done',flush=True)
