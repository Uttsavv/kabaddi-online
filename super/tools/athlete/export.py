import os
import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from geo import *; from muscles import MUSCLES; from weights import ALLB; from raster import tangents; from roster import BY; import pickle,json,bpy; from scipy.spatial import cKDTree; from PIL import Image; from mathutils.bvhtree import BVHTree; from mathutils import Vector
O=LAB+'/out/'; OUT=REPO+'/super/assets/athletes/'; os.makedirs(OUT,exist_ok=True); TONE=np.array([.335,.158,.083]); lin=lambda c:[round(float(((v+.055)/1.055)**2.4 if v>.04 else v/12.92),4) for v in c]
D=pickle.load(open(O+'parts.pkl','rb')); PT=D['parts']; LOD=pickle.load(open(O+'lods.pkl','rb')); HR=pickle.load(open(O+'hair.pkl','rb')); B=load_builds(); NAME={p['name']:p for p in PT}
blob=bytearray(); meta=dict(version=2,bones=ALLB,expressions=D['expr'],lods=[],builds=[])
def put(a):
    while len(blob)%4: blob.append(0)
    o=len(blob); blob.extend(np.ascontiguousarray(a).tobytes()); return o
CF=np.load(O+'weights.npz')['C']; meta['muscles']=dict(size=BY[REF]['height'],wiring=[[BI[m[1]],BI[m[2]],BI[m[3]],BI[m[4]],0 if m[0][0] in 'se' else 1] for m in MUSCLES],coefficients=put(CF.astype('<f4')))
unit=lambda v:v/(np.linalg.norm(v,axis=-1,keepdims=True)+1e-12)
key=lambda P:np.unique(np.round(P*2e5).astype(np.int64),axis=0,return_inverse=True)[1].ravel()
def octa(v):
    v=unit(v); q=v[:,:2]/np.abs(v).sum(1,keepdims=True); s=np.where(q>=0,1,-1); q=np.where(v[:,2:]<0,(1-np.abs(q[:,::-1]))*s,q); return np.round(q*127).astype('i1')
i16=lambda P:np.round(P/(2.2/32767)).astype('<i2')
sk=PT[0]; FS=sk['F'][sk['F'].max(1)>=0]; KS=key(sk['pos'][REF]); nk=KS.max()+1; ES=np.concatenate([KS[FS[:,[0,1]]],KS[FS[:,[1,2]]],KS[FS[:,[2,0]]]]); ES=ES[ES[:,0]!=ES[:,1]]; DG=np.bincount(ES.ravel(),minlength=nk)+1e-9
def spread(v): return (np.bincount(ES[:,0],v[ES[:,1]],nk)+np.bincount(ES[:,1],v[ES[:,0]],nk))/DG
def erode(m,n):
    for _ in range(n): bad=np.zeros(nk,bool); np.logical_or.at(bad,ES[:,0],~m[ES[:,1]]); np.logical_or.at(bad,ES[:,1],~m[ES[:,0]]); m=m&~bad
    return m
def cover(b):
    """which skin lies under cloth, and that skin drawn in so no bend brings it out"""
    X=sk['pos'][b]; N=sk['nrm'][b]; hit=np.full(len(X),9.); allw=np.zeros(len(X),bool)
    for p in PT:
        if not p['name'].startswith(('jersey','shorts','tights','knee','elbowp','sleeve','shin','wrist','sock','shoe')) or p['only'] and b not in p['only']: continue
        c=p['pos'][b]; t=BVHTree.FromPolygons([Vector(v) for v in c],p['F'].tolist()); q=((X>c.min(0)-.01)&(X<c.max(0)+.01)).all(1); lim=dict(jersey=.03,shorts=.06).get(p['name'],.02)
        for i in np.where(q)[0]:
            h=t.ray_cast(Vector(X[i]-N[i]*.012),Vector(N[i]),.012+lim)
            if h[0] is not None: hit[i]=min(hit[i],h[3]-.012); allw[i]|=not p['only']
    h=np.full(nk,-9.); np.maximum.at(h,KS,hit); cov=h<8; a=np.zeros(nk,bool); a[KS]=allw; inner=erode(cov,1); pu=np.where(inner,np.clip(.011-h,0,.020),0)
    for _ in range(12): pu=np.where(cov,np.maximum(.5*pu+.5*spread(pu),pu*.96),0)
    return X-N*pu[KS][:,None],cov,cov&a
CV={b:cover(b) for b in BUILDN}; DEEP=erode(np.all([CV[b][2] for b in BUILDN],0),3)[KS]; COV=CV[REF][1]
def skinweights():
    """skin beneath the kit moves with the kit"""
    X=sk['pos'][REF]; c=[NAME[n] for n in('jersey','shorts','tightsL','tightsR')]; TP=np.concatenate([p['pos'][REF] for p in c]); TW=np.concatenate([p['W'] for p in c]); r=COV.astype(float)
    for _ in range(4): r=np.where(COV,.5*r+.5*spread(r),0)
    W=sk['W'].copy(); t=ss(.35,.9,r[KS]); side=lambda W:(lambda q:np.sign(q)*(np.abs(q)>.1))(sum(W[:,BI[n+'L']]-W[:,BI[n+'R']] for n in('thigh','thighTwist','calf'))); own,near=side(W),side(TW); d=np.zeros((len(X),6)); i=np.zeros((len(X),6),int)
    for sg in(-1,0,1): I,J=own==sg,np.nonzero(near*sg>=0)[0]; d[I],q=cKDTree(TP[J]).query(X[I],k=6); i[I]=J[q] # thighs that touch keep to their own leg of the cloth
    t=t*(d[:,0]<.03); w=1/(d+.002); w/=w.sum(1,keepdims=True); W=W*(1-t[:,None])+(TW[i]*w[:,:,None]).sum(1)*t[:,None]; return W/W.sum(1,keepdims=True)
WSK=skinweights()
def rim(p,f,use):
    """the edge of the cloth turned inward, so hems show thickness"""
    g=np.unique(f,return_inverse=True)[1].reshape(-1,3); k=key(p['pos'][REF][use])[g]; E=np.concatenate([k[:,[q,(q+1)%3]] for q in range(3)]); V=np.concatenate([g[:,[q,(q+1)%3]] for q in range(3)]); _,iv,ct=np.unique(np.sort(E,1),axis=0,return_inverse=True,return_counts=True); return V[ct[iv.ravel()]==1]
def rimshape(P,N,e,d):
    a,b=e.T; tg=unit(P[b]-P[a]); o=unit(np.cross(tg,(N[a]+N[b])/2)); ix=np.concatenate([a,b]); on=np.concatenate([o,o]); k=key(P[ix]); s=np.zeros((k.max()+1,3)); np.add.at(s,k,on); on=unit(s[k]); return np.concatenate([P[ix],P[ix]-N[ix]*d-on*.001]),np.tile(.8*on-.3*N[ix],(2,1)),np.tile(np.concatenate([tg,tg]),(2,1))
def tangent(p,b,f0,f1):
    P,N=p['pos'][b],p['nrm'][b]; t=tangents(P,N,p['uv'],f0); u=tangents(P,N,p['uv'],f1); v=np.c_[unit(np.cross(N,[.31,.2,.93])),np.ones(len(N))]; bad=lambda t:np.linalg.norm(t[:,:3],axis=1)<.5; t=np.where(bad(t)[:,None],u,t); return np.where(bad(t)[:,None],v,t)
POS={b:[] for b in BUILDN}
for l in(0,1):
    out={k:[] for k in('uv','W','kind','sign','F','morph')}; geo={b:[[],[],[]] for b in BUILDN}; parts=[]; hung=[]; first=None; n=0; tri=0; moves=[np.abs(p['morph']).max()>0 for p in PT]
    for i in sorted(range(len(PT)),key=lambda i:not moves[i]):
        p=PT[i]; f=LOD[l].get(i)
        if f is None: continue
        if i==0: f=f[~DEEP[f].all(1)]
        use,inv=np.unique(f,return_inverse=True); f2=inv.reshape(-1,3); cloth=p['name'] in('jersey','shorts'); e=rim(p,f,use) if cloth else None; m=0 if e is None else len(e); ix=None if e is None else np.tile(np.concatenate([e[:,0],e[:,1]]),2); ex=lambda a:a if ix is None else np.concatenate([a,a[ix]])
        W=(WSK if i==0 else p['W'])[use]; page=p['vpage'][use] if 'vpage' in p else np.full(len(use),p['page']); lips=np.full(len(use),255) if p['kind']==4 else 255*np.maximum(p['under'][use],ss(.0065,.0015,np.linalg.norm(p['pos'][REF][use][:,None]-B[REF]['X'][D['H']['mouth']][None],axis=2).min(1))) if i==0 else 255*p['under'][use] if 'under' in p else np.zeros(len(use))
        for b in BUILDN:
            P=(CV[b][0] if i==0 else p['pos'][b])[use]; N=unit(p['nrm'][b][use]); T=tangent(p,b,LOD[0][i],LOD[1][i])[use]
            if b==REF: sg=T[:,3]
            T=T[:,:3]
            if m: r=rimshape(P,N,e,.0042); P,N,T=[np.concatenate(q) for q in zip((P,N,T),r)]
            for q,v in zip(geo[b],(P,N,T)): q.append(v)
        if m: q=np.arange(m)+len(use); f2=np.concatenate([f2,np.stack([q,q+2*m,q+m],1),np.stack([q+m,q+2*m,q+3*m],1)])
        out['uv'].append(ex(p['uv'][use])); out['W'].append(ex(W)); out['kind'].append(ex(np.c_[np.full(len(use),p['kind']),page,np.clip(np.round(p['flex'][use]*100),0,255),lips])); out['sign'].append(np.concatenate([sg,np.ones(4*m)])); out['F'].append(f2+n)
        if moves[i]: out['morph'].append(p['morph'][:,use]); nm=n+len(use)
        if cloth: first=n if first is None else first; assert n==first+sum(h.shape[1] for h in hung); hung.append(ex(p['drape'][:,use].transpose(1,0,2)).transpose(1,0,2))
        parts.append(dict(name=p['name'],first=tri,count=len(f2),**({'wear':[BUILDN.index(b) for b in p['only']]} if p['only'] else {}))); tri+=len(f2); n+=len(use)+4*m
    W=np.concatenate(out['W']); ix=np.argsort(-W,1)[:,:4]; w=np.take_along_axis(W,ix,1); w/=w.sum(1,keepdims=True); q=np.floor(w*255+.5).astype(int); q[:,0]+=255-q.sum(1); assert (q>=0).all(); ix=np.where(q>0,ix,0); assert n<60000
    G={b:[np.concatenate(v) for v in geo[b]] for b in BUILDN}; M=np.concatenate(out['morph'],1)
    meta['lods'].append(dict(vertices=n,triangles=tri,morphVertices=nm,parts=parts,uv=put(np.round(np.clip(np.concatenate(out['uv']),0,1)*65535).astype('<u2')),joint=put(ix.astype('u1')),weight=put(q.astype('u1')),kind=put(np.concatenate(out['kind']).astype('u1')),sign=put(np.concatenate(out['sign']).astype('i1')),index=put(np.concatenate(out['F']).astype('<u2')),morph=put(np.round(np.clip(M,-.12,.12)/(.12/32767)).astype('<i2')),drape=dict(first=first,count=sum(h.shape[1] for h in hung),offset=put(np.round(np.clip(np.concatenate(hung,1),-.12,.12)/(.12/32767)).astype('<i2'))))); print('lod',l,'verts',n,'tris',tri,'moving',nm)
    for b in BUILDN:
        P,N,T=G[b]; h=HR[b,l]; nh=len(h['V']); src=cKDTree(P[:nm]).query(h['V'])[1] if nh else np.zeros(0,int)
        POS[b].append(dict(position=put(i16(P)),frame=put(np.c_[octa(N),octa(T)]),hair=dict(vertices=nh,triangles=len(h['F']),position=put(i16(h['V'])),frame=put(np.c_[octa(h['n']),octa(h['t'])] if nh else np.zeros((0,4),'i1')),uv=put(np.round(h['uv']*65535).astype('<u2')),source=put(src.astype('<u2')),flex=put(np.round(h['flex']*100).astype('u1')),cut=put(np.round(np.clip(h['thr'],0,1)*250).astype('u1')),index=put(h['F'].astype('<u2')))))
HAIR=dict(kiran=[.085,.055,.040],rohit=[.072,.050,.040],lakshay=[.060,.046,.042],aman=[.078,.052,.038],tej=[.046,.041,.046]); EYE=dict(kiran=[.072,.036,.020],rohit=[.075,.038,.021],harsh=[.066,.034,.020])
for b in BUILDN:
    J=B[b]['J'].copy(); r=BY[b]
    for S in 'LR':
        for t,a,c in(('upperTwist','upperArm','foreArm'),('foreTwist','foreArm','hand'),('thighTwist','thigh','calf')): J[BI[t+S]]=(J[BI[a+S]]+J[BI[c+S]])/2
    lp=D['H']['eyeL']; P=B[b]['X'][lp]; mv=D['parts'][[p['name'] for p in PT].index('lidL')]['morph'][0][:len(lp)]*B[b]['k']; mid=np.abs(P[:,0]-P[:,0].mean())<.006; up=P[:,1]>P[:,1].mean(); gap=P[mid&up,1].mean()-P[mid&~up,1].mean(); close=mv[mid&~up,1].mean()-mv[mid&up,1].mean()
    g=lambda n:float(J[BI[n],1]); T=g('neck')-g('hips'); s=r['height']/1.83
    h=HR[b,0]['V']; Z=B[b]['J'][BI['head'],2]-.06*r['height']/1.83; h=h[(h[:,2]<Z)&(np.abs(h[:,0])<.05)] if len(h) else h
    meta['builds'].append(dict(name=b,nape=round(float(h[:,1].min()),4) if len(h) else 0,height=r['height'],scale=round(float(B[b]['k']),5),blink=round(float(np.clip(gap/close*1.16,.7,1.7)),3),rest=[round(float(x),5) for x in J.ravel()],label=[round(v,4) for v in(g('hips')+T*.622,.400*s,g('upperArmL')-.098*s,.190*s)],shorts=[round(v,4) for v in(-.112*s,g('thighL')-.103*s,.087*s)],curl=float(r['cut'] in('curls','wave')),eyes=[[round(float(v),5) for v in D['eyeC'][b][q][0]] for q in 'LR'],tint=[round(float(v),4) for v in np.array(r['tone'])/TONE],hair=HAIR.get(b,[.054,.045,.047]),band=lin(r["band"]),iris=EYE.get(b,[.050,.026,.016]),shoe=lin(r['shoe']),lids=.04,lods=POS[b])); print(b,'blink',meta['builds'][-1]['blink'],'gap mm',round(1000*gap,1),'close',round(1000*close,1))
from fontTools.ttLib import TTFont; from PIL import ImageDraw,ImageFont
FT=O+'archivo.ttf'; f=TTFont(REPO+'/node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2'); f.flavor=None; f.save(FT)
CH='ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-. '; cw,ch=96,112; ft=ImageFont.truetype(FT,104); ft.set_variation_by_axes([850,88] if ft.get_variation_axes()[0]['name'] in(b'Weight','Weight') else [88,850])
at=Image.new('L',(cw*8,ch*5)); dr=ImageDraw.Draw(at); adv=[]
for i,c in enumerate(CH): dr.text((i%8*cw+cw/2,i//8*ch+ch*.88),c,font=ft,fill=255,anchor='ms'); adv.append(round(ft.getlength(c)/cw,3))
fl=np.asarray(at).astype(float)/255
Image.fromarray((fl*255).astype(np.uint8)).save(OUT+'glyphs.webp',lossless=True)
meta['glyphs']=dict(chars=CH,advance=adv,columns=8,cell=[cw,ch])
open(OUT+'athletes.bin','wb').write(blob); json.dump(meta,open(OUT+'athletes.json','w'),separators=(',',':')); print('mesh MB',len(blob)/1e6)
if '--geo' not in sys.argv:
    for f in os.listdir(OUT):
        if f.endswith('.webp') and f!='glyphs.webp': os.remove(OUT+f)
    tex=lambda n:Image.open(O+'tex/'+n+'.png').convert('RGB'); sv=lambda im,n,q,s=None:(im.resize((s,s),Image.LANCZOS) if s else im).save(OUT+n+'.webp',quality=q,method=6)
    for b in BUILDN: sv(tex(f'head_{b}_col'),f'head_{b}_c',84); sv(tex(f'head_{b}_nrm'),f'head_{b}_n',82,512)
    for n in('body','kit_ember','kit_volt','gear'): sv(tex(n+'_col'),n+'_c',84)
    for n in('body','kit','gear','detail'): sv(tex(n+'_nrm'),n+'_n',84)
    for n in('head','body','kit','gear'): sv(tex(n+'_aux'),n+'_m',86,512)
    h=np.asarray(Image.open(O+'tex/hair.png')); Image.fromarray(np.vstack([np.hstack([h[...,0],h[...,1]]),np.hstack([h[...,2],h[...,3]])])).save(OUT+'hair.webp',quality=80,method=6); sv(tex('eye'),'eye',90)
    for n in('folds_a','folds_am','folds_b','folds_bm'): sv(tex(n),n,86,512)
    sv(tex('detail_aux'),'detail_m',90)
print('total MB',sum(os.path.getsize(OUT+f) for f in os.listdir(OUT))/1e6)
