import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from kit import *; from holes import holes; from unwrap import unwrap
from scipy.spatial import cKDTree; from scipy.optimize import least_squares
import pickle, json, subprocess, os
from mhr import FACE_EXPRESSION_NAMES as FE
T0=L['texcoords'].astype(float); TF=L['texcoord_faces'].astype(int); t2v=np.zeros(len(T0),int); t2v[TF.ravel()]=np.asarray(L['faces']).astype(int).ravel(); np.save(O+'t2v.npy',t2v); H=holes(L)
SV=L['shape_vectors']; mir=cKDTree(L['base_shape']).query(L['base_shape']*[-1,1,1]); assert mir[0].max()<.2 and len(set(mir[1].tolist()))==N0,mir[0].max(); mir=mir[1]
KIND=dict(skin=0,cloth=1,gear=2,eye=3,hair=4,mouth=5); PAGE=dict(head=0,body=1,kit=2,gear=3,hair=4)
EXPR=dict(blink={'eyesClosed':1},
 focus={'browLowerer':.8,'lidTightener':.45,'cheekRaiser':.25,'noseWrinkler':.15,'lipPressor':.4},
 strain={'browLowerer':.7,'upperLidRaiser':.45,'lidTightener':.3,'cheekRaiser':.3,'upperLipRaiser':.75,'lipStretcher':.8,'lowerLipDepressor':1.,'noseWrinkler':.45,'nasolabialFurrow':.7,'jawDrop':.13},
 roar={'browLowerer':.75,'upperLidRaiser':.8,'noseWrinkler':.55,'upperLipRaiser':.8,'lipStretcher':.5,'nasolabialFurrow':1.,'lowerLipDepressor':.6,'cheekRaiser':.2,'jawDrop':1.15,'nostrilDilator':.8},
 shock={'upperLidRaiser':1.,'innerBrowRaiser':1.,'outerBrowRaiser':.9,'jawDrop':.38,'lipStretcher':.2})
def expr(d):
    v=np.zeros((N0,3))
    for k,a in d.items():
        for i,n in enumerate(FE):
            if n==k or n.rsplit('_',1)[0]==k: v+=a*SV[45+i]
    return v/100
MORPH=np.stack([expr(d) for d in EXPR.values()])  # 5,N0,3 metres at model scale
parts=[]
def part(name,kind,page,F,uv,pos,W,flex=None,morph=None,only=None,nrm=None):
    n=len(uv); assert all(len(p)==n for p in pos.values()),name
    parts.append(dict(name=name,kind=KIND[kind],page=PAGE[page],F=np.asarray(F,int),uv=np.asarray(uv,float),pos=pos,W=np.asarray(W),flex=np.zeros(n) if flex is None else np.asarray(flex),morph=np.zeros((5,n,3)) if morph is None else morph,only=only,nrm=nrm or {b:vnorm_uv(p,F) for b,p in pos.items()}))
def weld(P): return np.unique(np.round(P*2e5).astype(np.int64),axis=0,return_inverse=True)[1].ravel()
def vnorm_uv(P,F):
    i=weld(P); F=np.asarray(F,int); n=i.max()+1; Q=np.zeros((n,3)); Q[i]=P; return vnorm(Q,i[F])[i]
def split_uv(F,uvc,arrs):
    """per-corner uv to per-vertex; returns F, uv, source vertex"""
    k=np.concatenate([F.reshape(-1,1),np.round(uvc.reshape(-1,2)*1e6)],1); u,i,inv=np.unique(k,axis=0,return_index=True,return_inverse=True); return inv.reshape(-1,3),uvc.reshape(-1,2)[i],F.reshape(-1)[i]
def dens(x,kn,wt):
    g=np.linspace(0,1,2001); w=np.interp(g,kn,wt); c=np.concatenate([[0],np.cumsum((w[1:]+w[:-1])/2)]); return np.interp(x,g,c/c[-1])
# ---------------------------------------------------------------- skin
fj=f_jersey(relax(XR,10)); fs_=f_shorts(relax(XR,12))
sockY=j('footL')[1]+.150
hide=(fj>.030)|(fs_>.030)|((XR[:,1]<j('thighL')[1]-.12)&(XR[:,1]>j('thighL')[1]-.258)&(np.abs(XR[:,0])<.3))|(XR[:,1]<sockY-.02)
fill=np.zeros(len(TF),bool)
for k in H: fill[H[k][0]]=True
keep=~fill&~hide[F0].all(1); keep&=~((XR[F0][:,:,1]<sockY-.02).all(1))
Fk=TF[keep]
from scipy.sparse.csgraph import connected_components
_,cl=connected_components(adj(TF,len(T0)),directed=False)
uv=np.zeros_like(T0); page=np.zeros(len(T0),int)
c0=cl==cl[np.argmin(np.abs(T0-[.25,.2]).sum(1))]
uu=(T0[c0,0]-.003)/.496; vv=(T0[c0,1]-.003)/.93
uv[c0]=np.stack([.008+.984*dens(uu,[0,.2,.33,.67,.8,1],[.8,.9,1.7,1.7,.9,.8]),.008+.984*dens(vv,[0,.05,.09,.40,.46,.56,.62,1],[.7,.8,1.9,1.9,1.2,.8,.45,.40])],1)
rect={}
for c in np.unique(cl):
    m=cl==c
    if m[c0].any(): continue
    m2=np.zeros(len(T0),bool); m2[np.unique(Fk)]=True; m2&=m
    if m2.sum()<50: continue
    q=XR[t2v[m2]].mean(0); L_=q[0]>0; r=[0,0.,.5,.31] if abs(q[0])>.24 and abs(q[0])<.65 else ([0,.31,.5,.30] if abs(q[0])>.65 else [0,.61,.5,.39])
    if L_: r[0]=.5
    lo,hi=T0[m2].min(0),T0[m2].max(0); uv[m]=[r[0]+.006,r[1]+.006]+(np.array([r[2],r[3]])-.012)*(T0[m]-lo)/(hi-lo); page[m]=1; rect[c]=r; print('chart',c,'at',r,q.round(2),'uv size',(hi-lo).round(3),'xyz',np.ptp(XR[t2v[m2]],0).round(2))
used=np.unique(Fk); rm=-np.ones(len(T0),int); rm[used]=np.arange(len(used)); sv=t2v[used]
hs={b:B[b]['k']*B[b]['hs'] for b in BUILDN}
skN={b:vnorm(B[b]['X'],F0) for b in BUILDN}
tuck=.007*ss(j('thighL')[1]-.282,j('thighL')[1]-.262,XR[:,1])*(XR[:,1]<j('thighL')[1])*(np.abs(XR[:,0])<.3) # the compression layer presses the thigh in, so the thigh stays under it in a deep crouch
part('skin','skin','head',rm[Fk],uv[used],{b:(B[b]['X']-skN[b]*tuck[:,None])[sv] for b in BUILDN},WS[sv],morph=MORPH[:,sv],nrm={b:skN[b][sv] for b in BUILDN})
parts[-1]['vpage']=page[used]; parts[-1]['src']=used
# ---------------------------------------------------------------- eyes, lids, mouth
eyeC={b:{} for b in BUILDN}
gear_rect=dict(eye=(.0,.80,.2,.2),mouth=(.2,.80,.2,.2),teeth=(.4,.80,.3,.1))
for sd in 'LR':
    lp=H['eye'+sd][1]; lpuv=np.array([np.where(t2v==v)[0][0] for v in lp]); pos={};lid={};lash={}
    nu,nv=20,8; th=np.linspace(0,1,nv+1)*1.22; ph=np.arange(nu)/nu*2*np.pi
    G=np.array([[0,0,1.]]+[[np.sin(t)*np.cos(p),np.sin(t)*np.sin(p),np.cos(t)] for t in th[1:] for p in ph]); Fe=[[0,1+k,1+(k+1)%nu] for k in range(nu)]+[q for r in range(nv-1) for k in range(nu) for q in([1+r*nu+k,1+(r+1)*nu+k,1+r*nu+(k+1)%nu],[1+r*nu+(k+1)%nu,1+(r+1)*nu+k,1+(r+1)*nu+(k+1)%nu])]
    for b in BUILDN:
        P=B[b]['X'][lp]; r=.0128*hs[b]/1.05; mid=np.abs(P[:,0]-P[:,0].mean())<.0075; c0_=P.mean(0)-[0,0,r*.9]
        s=least_squares(lambda c:np.concatenate([np.linalg.norm(P[mid]-c,axis=1)-r-.0002,.12*(c-c0_)[:1]]),c0_).x; eyeC[b][sd]=(s,r)
        pos[b]=s+G*r*np.array([1,1,1.0]); d=P-s; dn=np.linalg.norm(d,axis=1,keepdims=True); lid[b]=np.concatenate([P,s+d/dn*np.minimum(dn-.0004,r*1.0)])
        print(b,sd,'eye',s.round(4),round(r,4),'gap',(dn.min()-r).round(4),(dn.max()-r).round(4))
        up=P[:,1]-np.interp(P[:,0],*(np.sort(P[[P[:,0].argmin(),P[:,0].argmax()],0]),P[[P[:,0].argmin(),P[:,0].argmax()],1]))
        if b==REF:
            o=np.argsort(P[:,0]); ul=[i for i in o if up[i]>.0006]; ll=[i for i in o if up[i]<-.0006]
        e=[]
        for sgn,ids,ln in((1,ul,.0062),(-1,ll,.0028)):
            q=P[ids]; t=np.linspace(0,1,len(ids)); outw=(q-s)/np.linalg.norm(q-s,axis=1,keepdims=True); f=(.45+.55*np.sin(np.pi*np.clip(t if sd=='L' else 1-t,0,1)**.8))[:,None]
            tip=q+f*ln*(outw*.75+np.array([0,sgn*.62,.12])+np.stack([(t-.5)*.7,0*t,0*t],1)); e+=[q+outw*.0002,tip]
        lash[b]=np.concatenate(e)
    R_=gear_rect['eye']; part('eye'+sd,'eye','gear',Fe,np.stack([R_[0]+R_[2]*(.5+.46*G[:,0]*(1 if sd=='L' else -1)),R_[1]+R_[3]*(.5+.46*G[:,1])],1),pos,np.eye(49)[[BI['head']]*len(G)],nrm={b:G.copy() for b in BUILDN})
    n=len(lp); k=np.arange(n); k2=(k+1)%n; Fl=np.concatenate([np.stack([k,k2,k+n],1),np.stack([k2,k2+n,k+n],1)])
    nn=np.cross(lid[REF][Fl[:,1]]-lid[REF][Fl[:,0]],lid[REF][Fl[:,2]]-lid[REF][Fl[:,0]]).mean(0)
    a=lid[REF]; ce=a[:n].mean(0); fn=np.cross(a[Fl[:,1]]-a[Fl[:,0]],a[Fl[:,2]]-a[Fl[:,0]]); 
    if ((ce-a[Fl].mean(1))*fn).sum()<0: Fl=Fl[:,::-1]
    mo=np.concatenate([MORPH[:,lp],MORPH[:,lp]*.96],1); luv=uv[lpuv]; part('lid'+sd,'skin','head',Fl,np.concatenate([luv,luv+(luv.mean(0)-luv)*.18]),lid,WS[np.concatenate([lp,lp])],morph=mo)
    nl,ml=len(ul),len(ll); a=np.arange(nl-1); f1=np.concatenate([np.stack([a,a+1,a+nl],1),np.stack([a+1,a+nl+1,a+nl],1)]); a=np.arange(ml-1)+2*nl; f2=np.concatenate([np.stack([a,a+ml,a+1],1),np.stack([a+1,a+ml,a+ml+1],1)])
    luv=np.concatenate([np.stack([np.linspace(.02,.48,nl),np.full(nl,.012)],1),np.stack([np.linspace(.02,.48,nl),np.full(nl,.055)],1),np.stack([np.linspace(.52,.98,ml),np.full(ml,.012)],1),np.stack([np.linspace(.52,.98,ml),np.full(ml,.055)],1)])
    li=np.concatenate([lp[ul],lp[ul],lp[ll],lp[ll]]); part('lash'+sd,'hair','hair',np.concatenate([f1,f2]),luv,lash,WS[li],morph=MORPH[:,li])
lp=H['mouth'][1]; n=len(lp); PR=XR[lp]; k=np.arange(n); k2=(k+1)%n
isup=np.zeros(n); ym=np.interp(PR[:,0],PR[np.argsort(PR[:,0]),0],PR[np.argsort(PR[:,0]),1]); 
o=np.argsort(PR[:,0]); mv=MORPH[3][lp][:,1]; isup=(mv>np.median(mv)).astype(float)
mp={};tp={};R1=gear_rect['mouth']; R2=gear_rect['teeth']
def arch(b):
    P=B[b]['X'][lp]; k_=hs[b]/1.05; c=np.array([0,P[:,1].mean(),P[:,2].max()]); t=np.linspace(-1,1,15); 
    x=.0265*k_*np.sin(t*1.25)/np.sin(1.25); z=c[2]-.0075*k_-.030*k_*(1-np.cos(t*1.25))/(1-np.cos(1.25)); up=np.stack([x,0*x+c[1]+.0035*k_,z],1); out=[]
    for y0,y1 in((.0060,-.0050),(-.0045,-.0145)): out+=[up+[0,y0*k_,-.001],up+[0,y1*k_,0]]
    lip=up*[.95,1,.93/1]; return np.concatenate(out)
for b in BUILDN:
    P=B[b]['X'][lp]; k_=hs[b]/1.05; c=P.mean(0); c[0]=0; r1=P+np.array([0,0,-.006*k_])+(np.where(isup>0,1,-1)*.003)[:,None]*[0,1,0]; ang=(P[:,0]-c[0])/np.abs(P[:,0]).max(); r2=c+np.stack([ang*.027*k_,np.where(isup>0,.010,-.016)*np.sqrt(np.clip(1-ang**2,.04,1))*k_,np.full(n,-.030*k_)],1); r3=np.repeat((c+[0,-.004,-.052*k_])[None],1,0)
    mp[b]=np.concatenate([P,r1,r2,r3]); tp[b]=arch(b)
Fm=np.concatenate([np.stack([k,k2,k+n],1),np.stack([k2,k2+n,k+n],1),np.stack([k+n,k2+n,k+2*n],1),np.stack([k2+n,k2+2*n,k+2*n],1),np.stack([k+2*n,k2+2*n,np.full(n,3*n)],1)])
a=mp[REF]; fn=np.cross(a[Fm[:,1]]-a[Fm[:,0]],a[Fm[:,2]]-a[Fm[:,0]]); ce=a.mean(0)
if ((ce-a[Fm].mean(1))*fn)[2*n:].sum()<0: Fm=Fm[:,::-1]
jd=MORPH[:,lp][:,isup<.5].mean(1); ju=MORPH[:,lp][:,isup>.5].mean(1)
chin=np.argmin(np.linalg.norm(XR-(PR.mean(0)+[0,-.035,.0]),axis=1)); jd=MORPH[:,chin]
w1=WS[lp]; hd=np.eye(49)[BI['head']]; jw=np.eye(49)[BI['jaw']]; jaw_w=WS[chin]; low=(isup<.5)[:,None]
mm=np.concatenate([MORPH[:,lp],MORPH[:,lp]*.9,np.where(low[None],jd[:,None],0)*.8,jd[:,None]*.4],1)
an=np.arctan2(PR[:,1]-PR[:,1].mean(),PR[:,0]) ; cuv=lambda r:np.stack([R1[0]+R1[2]*(.5+r*np.cos(k/n*2*np.pi)),R1[1]+R1[3]*(.5+r*np.sin(k/n*2*np.pi))],1)
part('mouth','mouth','gear',Fm,np.concatenate([cuv(.47),cuv(.40),cuv(.2),[[R1[0]+R1[2]*.5,R1[1]+R1[3]*.5]]]),mp,np.concatenate([w1,w1,np.where(low,jaw_w,hd),[jaw_w*.5+hd*.5]]),morph=mm)
a=np.arange(14); q=lambda o:np.concatenate([np.stack([a+o,a+15+o,a+1+o],1),np.stack([a+1+o,a+15+o,a+16+o],1)])
tu=np.linspace(0,1,15); tuv=np.concatenate([np.stack([R2[0]+R2[2]*(.01+.98*tu),np.full(15,R2[1]+R2[3]*v)],1) for v in(.98,.52,.48,.02)])
part('teeth','mouth','gear',np.concatenate([q(0),q(30)]),tuv,tp,np.concatenate([np.tile(hd,(30,1)),np.tile(jaw_w,(30,1))]),morph=np.concatenate([np.zeros((5,30,3)),np.repeat(jd[:,None],30,1)],1))
# ---------------------------------------------------------------- kit
leg=lambda q:WS[:,[BI[n+q] for n in('thigh','calf','foot')]].sum(1)
own=np.where(leg('L')+leg('R')>.02,leg('L')-leg('R'),XR[:,0]) # touching thighs overlap at the middle, so a side is told by the bones
src=[]
def under(Q,ok):
    """weights of the body right under each point, since smoothing a rim slides it along the limb"""
    from scipy.spatial import cKDTree
    I=np.nonzero(ok)[0]; d,i=cKDTree(B[REF]['X'][I]).query(Q,k=4); w=1/(d+1e-4)**2; w/=w.sum(1,keepdims=True); return (WS[I[i]]*w[...,None]).sum(1)
for nme,f_,side,it,sub in(('jersey',f_jersey,side_j,10,1),('shorts',f_shorts,side_s,12,1)):
    m=pattern(f_,side,it,sub); A=lap(m.F,m.C.shape[0]); Wg=np.asarray(m.C@WS)
    free=.5*(1 if nme=='jersey' else ss(j('thighL')[1]-.150,j('thighL')[1]-.090,(m.C@XR)[:,1])[:,None])
    ge={b:garment(nme,m,b) for b in BUILDN}
    if nme=='shorts':
        x=(m.C@XR)[:,0]
        for sg in(1,-1): h=x*sg>0; t=(1-2*free[h])*ss(.030,.055,np.abs(x[h]))[:,None]; Wg[h]=under(ge[REF][h],own*sg>0)*t+Wg[h]*(1-t)
    for _ in range(8): Wg=(1-free)*Wg+free*(A@Wg)
    ix=np.argsort(-Wg,1)[:,4:]; np.put_along_axis(Wg,ix,0,1); Wg/=Wg.sum(1,keepdims=True); src.append((nme,m.F,ge,Wg,m.lab))
Fa=np.concatenate([src[0][1],src[1][1]+len(src[0][3])]); Xa=np.concatenate([q[2][REF] for q in src]); la=np.concatenate([src[0][4],src[1][4]+2])
uvc=unwrap(Xa,Fa,la); np.save(O+'uvkit.npy',uvc)
nj=len(src[0][1])
for (nme,F,pos,Wg,lab),u in zip(src,(uvc[:nj],uvc[nj:])):
    Fs,U,s=split_uv(F,u,None); y=pos[REF][:,1]; hem=j('hips')[1]+.066
    fl=.35*ss(hem+.045,hem+.11,y)*ss(j('neck')[1]-.12,hem+.14,y) if nme=='jersey' else .3*ss(j('thighL')[1]-.02,j('thighL')[1]-.18,y)
    part(nme,'cloth','kit',Fs,U,{b:p[s] for b,p in pos.items()},Wg[s],flex=fl[s])
# ---------------------------------------------------------------- pads, socks, shoes, bands (left built, right mirrored)
gF=[];gU=[]
def band(f,it,sub,off,cut):
    """clip a tube from the left limb; returns CM"""
    Xs=relax(XR,it); pre=f(Xs); m=CM.of(F0[(pre[F0]>-.02).any(1)],N0).compact()
    for _ in range(sub): m=m.subdiv()
    Y=m.C@Xs; m=m.clip(f(Y)); Y=m.C@Xs; _,cl=connected_components(adj(m.F,len(Y)),directed=False); m.F=m.F[cl[m.F[:,0]]==np.bincount(cl).argmax()]; m,g=m.split(cut(Y)); m=m.compact(); Y=m.C@Xs; ang=g.astype(int); m.lab=ang; return m
kn,el,wr,an_=j('calfL'),j('foreArmL'),j('handL'),j('footL')
lim=lambda X:np.minimum(X[:,0]-.0,.25-X[:,0]); 
def seam2(axis,c):
    return (lambda X:X[:,2]-c)
def foff(name,X,N):
    if name=='kneepad': f=ss(-.1,.75,N[:,2]); q=np.abs(X[:,1]-kn[1])/.075; return .006+.0070*f*ss(1.02,.72,q)*(1-.35*np.exp(-((X[:,1]-kn[1])/.018)**2*0))
    if name=='elbowpad': f=ss(-.1,-.75,N[:,2]); q=np.abs(X[:,0]-el[0])/.068; return .0035+.006*f*ss(1.02,.7,q)
    if name=='wrist': return .0035+0*X[:,0]
    if name=='sock': return .0028+0*X[:,0]
    if name=='tights': return .0010+.0036*ss(hipY-.155,hipY-.182,X[:,1])
ALL=tuple(BUILDN); hipY=j('thighL')[1]; pick=lambda t:tuple(t.split())
# name, field, smoothing, subdivision, seam, wearers on the left and on the right
GEAR=[('kneepad',lambda X:np.minimum(.078-np.abs(X[:,1]-kn[1]-.004),lim(X)+.02),12,1,seam2(0,kn[2]-.005),pick('arjun dev sanjay manoj vivek aman imran tej lakshay harsh'),pick('dev sanjay rohit vivek yash imran tej omkar harsh')),
 ('elbowpad',lambda X:.070-np.abs(X[:,0]-el[0]),10,1,seam2(0,el[2]),pick('dev imran'),pick('tej')),
 ('wrist',lambda X:.034-np.abs(X[:,0]-(wr[0]-.052)),8,1,seam2(0,wr[2]),ALL,ALL),
 ('sock',lambda X:np.minimum(np.minimum(sockY-X[:,1],X[:,1]-(an_[1]-.035)),lim(X)+.02),10,1,seam2(0,an_[2]-.01),ALL,ALL),
 ('tights',lambda X:np.minimum(np.minimum(X[:,1]-(hipY-.268),hipY-.150-X[:,1]),lim(X)+.02),10,1,seam2(0,kn[2]-.01),ALL,ALL)]
glist=[]
for name,f,it,sub,cut,onL,onR in GEAR:
    m=band(f,it,sub,None,cut); pos={}
    for sd in 'LR':
        C=m.C if sd=='L' else m.C[:,mir]
        for b in BUILDN:
            Xb=B[b]['X']; Xs=relax(Xb,it); Q=C@Xs; 
            if sd=='R': Q=Q*[-1,1,1]
            be=np.unique(bedges(m.F)); Q=smooth_rim(Q,m.F,40,2); N=vnorm(Q,m.F); refY=m.C@relax(XR,it); Q=Q+N*foff(name,refY,N)[:,None]
            Xq=Xb if sd=='L' else Xb*[-1,1,1]; Fq=F0 if sd=='L' else F0[:,::-1]
            Q=smooth_rim(pushout(Q,m.F,Xq,Fq,.0034 if name=='tights' else .0026,it=5),m.F,8,1); N=vnorm(Q,m.F)
            q=Q.copy(); bb=np.zeros(len(Q),bool); bb[be]=True; Q=np.where(bb[:,None],Q-N*.0014,Q)
            pos[sd,b]=Q if sd=='L' else Q*[-1,1,1]
    glist.append((name,m,pos,dict(L=onL,R=onR)))
# shoes: a loft along the foot
def shoe(b,sd):
    X=B[b]['X']; Jb=B[b]['J']; ft=Jb[BI['foot'+sd]]; sg=1 if sd=='L' else -1; m=(X[:,1]<ft[1]*1.02)&(X[:,0]*sg>0); P=X[m]; z0,z1=P[:,2].min()-.007,P[:,2].max()+.012; Ln=z1-z0
    s=np.array([0,.012,.045,.10,.17,.25,.33,.42,.52,.62,.71,.79,.86,.92,.965,.99,1.]); nA=18
    hw=np.interp(s,[0,.012,.05,.12,.3,.45,.62,.74,.85,.94,.98,1.],[.012,.021,.031,.0345,.034,.036,.0445,.0485,.0455,.033,.018,.006])*Ln/.285
    cx=np.interp(s,[0,.3,.6,.8,1.],[0,.0,.002,-.001,-.006]); mid=np.array([P[(P[:,2]-z0)/Ln>q][:,0].mean()*sg for q in(.0,)])
    top=np.interp(s,[0,.02,.08,.18,.30,.42,.55,.68,.80,.90,.97,1.],[.060,.082,.094,.098,.099,.089,.072,.057,.050,.044,.032,.016])*ft[1]/.091
    bot=np.interp(s,[0,.05,.6,.8,1.],[.010,.001,.0,.002,.014])
    lat=np.array([np.interp(q,(np.sort(P[:,2])-z0)/Ln,np.zeros(len(P))) for q in s])
    xc=np.array([ (lambda w:(P[w,0].min()+P[w,0].max())/2*sg if w.sum()>4 else np.nan)(np.abs((P[:,2]-z0)/Ln-q)<.05) for q in s]); xc=np.interp(s,s[~np.isnan(xc)],xc[~np.isnan(xc)]); xc=np.convolve(np.pad(xc,2,'edge'),np.ones(5)/5,'valid')
    V=[]
    for i,q in enumerate(s):
        h=top[i]-bot[i]; sh=min(np.interp(q,[0,.15,.45,.75,.93,1.],[.030,.029,.022,.021,.024,.026]),h*.62); up=h-sh; end=ss(0,.05,q)*ss(1.,.95,q)
        pr=[(0,0),(.86,0),(1.03+.02*end,.006),(1.05+.03*end,sh-.003),(1.02,sh),(.965,sh+.004)]+[(np.interp(t_,[0,.3,.6,.85,1.],[.98,.92,.76,.46,0.] if q>.40 else [.98,.90,.80,.66,0.]),sh+up*t_) for t_ in(.30,.62,.88)]+[(0,h)]
        prof=np.array(pr+[(-x_,y_) for x_,y_ in pr[-2:0:-1]]); V.append(np.stack([sg*(xc[i]+prof[:,0]*hw[i]),bot[i]+prof[:,1],np.full(nA,z0+q*Ln)],1))
    ce=lambda i:V[i].mean(0,keepdims=True); return np.concatenate([ce(0)]+V+[ce(-1)]),nA,len(s)
S0,nA,nS=shoe(REF,'L'); Fz=[[0,1+(k+1)%nA,1+k] for k in range(nA)]+[q for i in range(nS-1) for k in range(nA) for q in([1+i*nA+k,1+i*nA+(k+1)%nA,1+(i+1)*nA+k],[1+i*nA+(k+1)%nA,1+(i+1)*nA+(k+1)%nA,1+(i+1)*nA+k])]+[[1+nS*nA,1+(nS-1)*nA+k,1+(nS-1)*nA+(k+1)%nA] for k in range(nA)]
Fz=np.array(Fz); cn=S0[Fz].mean(1); fn=np.cross(S0[Fz[:,1]]-S0[Fz[:,0]],S0[Fz[:,2]]-S0[Fz[:,0]])
if ((cn-S0.mean(0))*fn).sum()<0: Fz=Fz[:,::-1]
ringk=lambda v:(v-1)%nA; labz=np.zeros(len(Fz),int)
for i,t in enumerate(Fz):
    ks=[ringk(v) for v in t if 0<v<=nS*nA]; mk=np.mean([k if not(max(ks)-min(ks)>nA/2 and k<nA/2) else k+nA for k in ks])%nA; labz[i]=0 if (mk<1.2 or mk>nA-1.2) else (1 if mk<nA/2 else 2)
spos={(sd,b):shoe(b,sd)[0] for sd in 'LR' for b in BUILDN}
class M_: pass
ms=M_(); ms.F=Fz; ms.lab=labz; ms.C=None; glist.append(('shoe',ms,spos,dict(L=ALL,R=ALL)))
off=0;Fg=[];Xg=[];lg=[]
for i,(name,m,pos,only) in enumerate(glist): Fg.append(m.F+off); Xg.append(pos['L',REF]*(1.25 if name=='shoe' else 1)); lg.append(m.lab+10*i); off+=len(Xg[-1])
ug=unwrap(np.concatenate(Xg),np.concatenate(Fg),np.concatenate(lg)); ug=ug/ug.reshape(-1,2).max(0)*[.99,.785]+[.005,.004]; o=0
for (name,m,pos,only) in glist:
    u=ug[o:o+len(m.F)]; o+=len(m.F); Fs,U,s=split_uv(m.F,u,None)
    for sd in 'LR':
        if not only[sd]: continue
        Pb={b:pos[sd,b][s] for b in BUILDN}
        if name=='shoe':
            zz=pos['L',REF][:,2]; t=ss(.095,.135,zz); w=np.zeros((len(zz),49)); w[:,BI['foot'+sd]]=1-t; w[:,BI['toe'+sd]]=t; W_=w[s]
        else: W_=under(pos[sd,REF],own*(1 if sd=='L' else -1)>0); ix=np.argsort(-W_,1)[:,4:]; np.put_along_axis(W_,ix,0,1); W_=(W_/W_.sum(1,keepdims=True))[s]
        part(name+sd,'gear','gear',Fs if sd=='L' else Fs[:,::-1],U,Pb,W_,only=only[sd] if only[sd]!=ALL else None)
pickle.dump(dict(parts=parts,eyeC=eyeC,rects=gear_rect,H={k:v[1] for k,v in H.items()},expr=list(EXPR)),open(O+'parts.pkl','wb'))
for p in parts: print(p['name'],'tris',len(p['F']),'verts',len(p['uv']))
