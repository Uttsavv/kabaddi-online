import os
LAB=os.environ['ATHLETE_LAB']; MHR=os.environ.get('MHR_DIR',LAB+'/mhr'); REPO=os.path.abspath(__file__).split('/super/')[0]
import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from geo import *; from raster import tangents; from hair import hc; import pickle,json,os; from scipy.spatial import cKDTree; from PIL import Image
O=LAB+'/out/'; OUT=REPO+'/super/assets/athletes/'; os.makedirs(OUT,exist_ok=True)
D=pickle.load(open(O+'parts.pkl','rb')); PT=D['parts']; LOD=pickle.load(open(O+'lods.pkl','rb')); HR=pickle.load(open(O+'hair.pkl','rb')); B=load_builds()
blob=bytearray(); meta=dict(version=1,bones=BN+['shoulderHL','elbowHL','hipHL','kneeHL','shoulderHR','elbowHR','hipHR','kneeHR'],expressions=D['expr'],builds=[])
def put(a):
    while len(blob)%4: blob.append(0)
    o=len(blob); blob.extend(np.ascontiguousarray(a).tobytes()); return o
STY=dict(raider=dict(lids=.06,tint=[1.10,1.24,1.32],hair=[.020,.012,.009],iris=[.36,.155,.045]),raider2=dict(lids=.15,tint=[1.45,1.74,1.96],hair=[.016,.010,.008],iris=[.20,.095,.040]),corner=dict(lids=.13,tint=[.50,.54,.58],hair=[.020,.015,.012],iris=[.10,.045,.022]),cover=dict(lids=.12,tint=[.76,.84,.92],hair=[.014,.010,.008],iris=[.13,.060,.028]),tall=dict(lids=.16,tint=[1.24,1.46,1.62],hair=[.040,.021,.011],iris=[.22,.145,.070]))
from mathutils.bvhtree import BVHTree; from mathutils import Vector
def cover(b):
    """skin vertices well under cloth, and skin positions tucked beneath it near the edges"""
    sk=PT[0]; X=sk['pos'][b].copy(); N=sk['nrm'][b]; F=sk['F'][sk['F'].max(1)>=0]; W=sk['W']; arm=W[:,[i for i,q in enumerate(meta['bones']) if ('Arm' in q or 'upperT' in q or 'foreT' in q or 'hand' in q or 'elbow' in q)]].sum(1); hit=np.full(len(X),9.); loose=np.zeros(len(X),bool); top=loose.copy(); head=X[:,1]>B[b]['J'][BI['neck'],1]+.03
    for p in PT:
        n=p['name']; pad=n.startswith(('knee','elbowp','wrist','sock','shoe','sleeve','calf'))
        if not(pad or n in('jersey','shorts')) or (p['only'] and b not in p['only']): continue
        t=BVHTree.FromPolygons([Vector(v) for v in p['pos'][b]],p['F'].tolist()); q=~head
        if pad: c=p['pos'][b]; q&=((X>c.min(0)-.01)&(X<c.max(0)+.01)).all(1)
        elif n=='jersey': q&=(arm<.42)|(np.abs(X[:,0])<np.abs(p['pos'][b][:,0]).max()-.004)
        else: q&=X[:,1]<B[b]['J'][0,1]+.15; q&=arm<.1
        lim=.022 if pad else .05; dp=.022 if pad else .05
        for i in np.where(q)[0]:
            h=t.ray_cast(Vector(X[i]-N[i]*dp),Vector(N[i]),dp+lim)
            if h[0] is not None: hit[i]=min(hit[i],h[3]-dp); loose[i]|=not pad; top[i]|=n=='jersey'
    key=np.unique(np.round(X*2e5).astype(np.int64),axis=0,return_inverse=True)[1].ravel(); n=key.max()+1; h=np.full(n,-9.); np.maximum.at(h,key,hit); cov=h<8; deep=cov.copy(); E=np.concatenate([key[F[:,[0,1]]],key[F[:,[1,2]]],key[F[:,[2,0]]]])
    ring=cov.astype(float)
    for q in range(6):
        if q==1: keep3=deep.copy()
        ring+=deep
        bad=np.zeros(n,bool); np.logical_or.at(bad,E[:,0],~deep[E[:,1]]); np.logical_or.at(bad,E[:,1],~deep[E[:,0]]); deep&=~bad
    pu=np.where(cov,np.clip(.014-h,0,.055),0); E=E[E[:,0]!=E[:,1]]; dg=np.bincount(E.ravel(),minlength=n)+1e-9
    for _ in range(24): pu=np.maximum(.5*pu+.5*(np.bincount(E[:,0],pu[E[:,1]],n)+np.bincount(E[:,1],pu[E[:,0]],n))/dg,pu*.97)
    push=pu[key]; t=np.where(top,1.,np.clip((ring[key]-1)/5,0,1))*cov[key]; WS=W.copy(); c_=[p for p in PT if p['name'] in('jersey','shorts')]; TP=np.concatenate([p['pos'][b] for p in c_]); TW=np.concatenate([p['W'] for p in c_]); pads=np.zeros(len(X),bool)
    q=np.where((t>0)&loose)[0]; d,i=cKDTree(TP).query(X[q]+N[q]*.006,k=6); w=1/(d+.002); w/=w.sum(1,keepdims=True); WS[q]=WS[q]*(1-t[q,None])+(TW[i]*w[:,:,None]).sum(1)*t[q,None]
    J_=B[b]['J'][BI['upperArmL']]; jp=c_[0]['pos'][b]; d,i=cKDTree(jp).query(X,k=6); fr=ss(-.01,.03,X[:,2]); u=ss(.050+.035*fr,.020+.01*fr,d[:,0])*ss(J_[0]+.070+.045*fr,J_[0]+.035+.01*fr,np.abs(X[:,0]))*ss(J_[1]-.005,J_[1]-.045,X[:,1])*(X[:,1]>J_[1]-.2)*~top; w=1/(d+.004); w/=w.sum(1,keepdims=True); WS=WS*(1-u[:,None])+(c_[0]['W'][i]*w[:,:,None]).sum(1)*u[:,None]; top|=u>.02
    # bare skin beside the jersey eases from the cloth's motion back to its own
    fix=np.zeros(n,bool); fix[key[top]]=True; dl=np.zeros((n,W.shape[1])); m=np.bincount(key,minlength=n)[:,None]; np.add.at(dl,key,WS-W); dl/=m; dl[~fix&~cov]=0; d0=dl.copy()
    for _ in range(14):
        a=np.stack([np.bincount(E[:,0],dl[E[:,1],j],n)+np.bincount(E[:,1],dl[E[:,0],j],n) for j in range(W.shape[1])],1)/dg[:,None]; dl=np.where((fix|cov)[:,None],d0,.965*a)
    g=~cov[key]; WS[g]=np.maximum(W[g]+dl[key[g]],0); WS/=WS.sum(1,keepdims=True)
    tuck=X-N*push[:,None]; a=np.abs(tuck[:,0]); tuck[:,0]-=np.sign(tuck[:,0])*.9*np.maximum(a-LIM[b]+.030,0)*ss(J_[1]-.045,J_[1]-.075,X[:,1])*ss(J_[0]+.13,J_[0]+.08,np.abs(X[:,0]))*(X[:,1]>J_[1]-.2)
    return tuck,(keep3[key],cov[key]),WS,N*(.011*np.clip(ring[key],0,1))[:,None]
# a sleeveless jersey hangs from the collarbones: arm weight on it goes back to the trunk
bi={n:i for i,n in enumerate(meta['bones'])}; jj=[p for p in PT if p['name']=='jersey'][0]; WJ=jj['W'].copy(); Yj=jj['pos']['raider'][:,1]; pit=ss(B['raider']['J'][BI['upperArmL'],1]-.075,B['raider']['J'][BI['upperArmL'],1]-.01,Yj)
for S_ in 'LR':
    a=[bi[n+S_] for n in('upperArm','upperTwist','foreArm','foreTwist','hand')]+[bi['elbowH'+S_]]; m=WJ[:,a].sum(1); WJ[:,a]=0; h=bi['shoulderH'+S_]; g=WJ[:,h]+m; o_=ss(.145,.20,np.abs(jj['pos']['raider'][:,0])); a_=np.clip(.30*pit+.12*o_,0,.5); WJ[:,h]=g*a_; WJ[:,bi['clav'+S_]]+=g*(1-a_)*pit; WJ[:,bi['chest']]+=g*(1-a_)*(1-pit)
Ej=np.concatenate([jj['F'][:,[0,1]],jj['F'][:,[1,2]],jj['F'][:,[2,0]]]); key=np.unique(np.round(jj['pos']['raider']*2e5).astype(np.int64),axis=0,return_inverse=True)[1].ravel(); K_=np.zeros((key.max()+1,49)); K_[key]=WJ; Ek=key[Ej]
for _ in range(12):
    Q_=np.zeros_like(K_); c_=np.zeros(len(K_)); np.add.at(Q_,Ek[:,0],K_[Ek[:,1]]); np.add.at(Q_,Ek[:,1],K_[Ek[:,0]]); np.add.at(c_,Ek[:,0],1); np.add.at(c_,Ek[:,1],1); K_=.5*K_+.5*Q_/c_[:,None]
jj['W']=K_[key]
def iron(p,b,mask,it,near=None):
    P=p['pos'][b]; F=p['F']; k=np.unique(np.round(P*2e5).astype(np.int64),axis=0,return_inverse=True)[1].ravel(); n=k.max()+1; Q=np.zeros((n,3)); Q[k]=P; w=np.zeros(n); w[k]=mask; E=k[np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]])]
    for _ in range(it):
        a=np.zeros((n,3)); c=np.zeros(n); np.add.at(a,E[:,0],Q[E[:,1]]); np.add.at(a,E[:,1],Q[E[:,0]]); np.add.at(c,E[:,0],1); np.add.at(c,E[:,1],1); Q+=.6*w[:,None]*(a/c[:,None]-Q)
    f=k[F]; g=np.cross(Q[f[:,1]]-Q[f[:,0]],Q[f[:,2]]-Q[f[:,0]]); N=np.zeros((n,3)); [np.add.at(N,f[:,i],g) for i in range(3)]
    for _ in range(4):
        a=N.copy(); np.add.at(a,E[:,0],N[E[:,1]]); np.add.at(a,E[:,1],N[E[:,0]]); N=a/(np.linalg.norm(a,axis=1,keepdims=True)+1e-12)
    m=(mask if near is None else near)[:,None]; q=p['nrm'][b]*(1-m)+N[k]*m; p['nrm'][b]=q/np.linalg.norm(q,axis=1,keepdims=True); p['pos'][b]=Q[k]
sh=[p for p in PT if p['name']=='shorts'][0]
LIM={}
for b in BUILDN:
    P=sh['pos'][b]; yT=B[b]['J'][BI['thighL'],1]; iron(sh,b,ss(.085,.05,np.abs(P[:,0]))*ss(yT+.06,yT+.03,P[:,1]),60)
    P=jj['pos'][b]; J_=B[b]['J']; ax=np.abs(P[:,0]); sx=J_[BI['upperArmL'],0]; dy=P[:,1]-J_[BI['upperArmL'],1]; lim=ax[np.abs(dy+.155)<.012].max()+.004; LIM[b]=lim; over=np.maximum(ax-lim,0)*ss(-.15,-.11,dy); P[:,0]-=np.sign(P[:,0])*.92*over; ax=ax-.92*over; iron(jj,b,ss(sx-.045,sx-.01,ax)*ss(J_[BI['upperArmL'],1]-.005,J_[BI['upperArmL'],1]-.03,P[:,1])*ss(J_[BI['upperArmL'],1]-.22,J_[BI['upperArmL'],1]-.14,P[:,1]),45,ss(sx-.10,sx-.03,ax)*ss(.02,-.02,dy)*ss(-.26,-.18,dy))
for b in BUILDN:
    XS,DEEP,WSK,SINK=cover(b); LM=B[b]['X'][D['H']['mouth']]
    J_=B[b]['J'].copy()
    for S in 'LR':
        for t,a,c in(('upperTwist','upperArm','foreArm'),('foreTwist','foreArm','hand'),('thighTwist','thigh','calf')): J_[BI[t+S]]=(J_[BI[a+S]]+J_[BI[c+S]])/2
    X0=B[b]['X']; bm=dict(name=b,height=float(X0[:,1].max()),rest=[round(float(x),5) for x in J_.ravel()],lods=[],**STY[b])
    jn=PT[[i for i,p in enumerate(PT) if p['name']=='jersey'][0]]; PJ=jn['pos'][b]; yN=B[b]['J'][BI['neck'],1]; yH=B[b]['J'][0,1]; Tn=yN-yH
    bm['label']=[round(float(yH+Tn*.66),4),round(float(Tn*.44),4),round(float(yH+Tn*.60),4),round(float(Tn*.27),4)]  # back centre, back size, chest centre, chest size
    bm['eyes']=[[round(float(v),5) for v in D['eyeC'][b][s][0]] for s in 'LR']
    for l in(0,1):
        P=[];N=[];T=[];U=[];W=[];M=[];F=[];K=[];G=[];fx=[];LP=[]; n=0
        order=[i for i,p in enumerate(PT) if np.abs(p['morph']).max()>0]+[-1]+[i for i,p in enumerate(PT) if not np.abs(p['morph']).max()>0]
        for i in order:
            if i==-1:
                h=HR[b,l]; f=h['F']; use,inv=np.unique(f,return_inverse=True); pos=h['V'][use]; nn=h['n'][use]; tt=np.concatenate([h['t'][use],np.ones((len(use),1))],1); uv=h['uv'][use]; w=h['W'][use]; mo=h['morph'][:,use]; fl=h['flex'][use]
                kind=np.full(len(use),4); page=np.full(len(use),4);
                if b=='raider':
                    s0=len(h['V'])-0; # band strips were appended last
                    nb=[29,29,9,9,9,9] if l==0 else [17,17,5,5,5,5]; st=len(h['V'])-sum(nb); bn=use>=st; kind[bn]=2; page[bn]=3
            else:
                p=PT[i]
                if p['only'] and b not in p['only']: continue
                if i not in LOD[l]: continue
                f=LOD[l][i]; f=f[~DEEP[l][f].all(1)] if i==0 else f; use,inv=np.unique(f,return_inverse=True); pos=((XS-SINK if l else XS) if i==0 else p['pos'][b])[use]; nn=p['nrm'][b][use]; ff=LOD[0][i]; tt=tangents(p['pos'][b],p['nrm'][b],p['uv'],ff); t1=tangents(p['pos'][b],p['nrm'][b],p['uv'],LOD[1][i]); t2=np.cross(p['nrm'][b],[.31,.2,.93]); t2/=np.linalg.norm(t2,axis=1,keepdims=True)+1e-9; bad=lambda t:np.linalg.norm(t[:,:3],axis=1)<.5; tt=np.where(bad(tt)[:,None],t1,tt); tt=np.where(bad(tt)[:,None],np.c_[t2,np.ones(len(t2))],tt)[use]; uv=p['uv'][use]; w=(WSK if i==0 else p['W'])[use]; mo=p['morph'][:,use]; fl=p['flex'][use]; kind=np.full(len(use),p['kind']); page=p['vpage'][use] if 'vpage' in p else np.full(len(use),p['page'])
            P.append(pos);N.append(nn);T.append(tt);U.append(uv);W.append(w);M.append(mo*B[b]['k']*B[b]['hs']);F.append(inv.reshape(-1,3)+n);LP.append(255*ss(.0065,.0015,np.linalg.norm(pos[:,None]-LM[None],axis=2).min(1)) if i==0 else np.zeros(len(use))); K.append(kind);G.append(page);fx.append(fl); n+=len(use)
            if i>=0 and PT[i]['name'] in('jersey','shorts'): # the edge of the cloth turned inward, so hems and armholes show thickness
                g=inv.reshape(-1,3); key=np.unique(np.round(pos*2e5).astype(np.int64),axis=0,return_inverse=True)[1].ravel(); kf=key[g]; E_=np.concatenate([np.stack([kf[:,q],kf[:,(q+1)%3]],1) for q in range(3)]); V_=np.concatenate([np.stack([g[:,q],g[:,(q+1)%3]],1) for q in range(3)]); u_,iv,ct=np.unique(np.sort(E_,1),axis=0,return_inverse=True,return_counts=True); e=V_[ct[iv.ravel()]==1]; m_=len(e); a_,b_=e[:,0],e[:,1]; tg=pos[b_]-pos[a_]; tg/=np.linalg.norm(tg,axis=1,keepdims=True)+1e-9; out_=np.cross(tg,(nn[a_]+nn[b_])/2); out_/=np.linalg.norm(out_,axis=1,keepdims=True)+1e-9; ix_=np.concatenate([a_,b_]); on=np.concatenate([out_,out_]); d=.0048 if l==0 else .006
                P.append(np.concatenate([pos[ix_]+on*.0006,pos[ix_]-nn[ix_]*d-on*.001])); N.append(np.tile(.8*on-.3*nn[ix_],(2,1))); T.append(np.tile(np.c_[np.concatenate([tg,tg]),np.ones(2*m_)],(2,1))); U.append(np.tile(uv[ix_],(2,1))); W.append(np.tile(w[ix_],(2,1))); M.append(np.zeros((5,4*m_,3))); q=np.arange(m_); F.append(np.concatenate([np.stack([q,q+2*m_,q+m_],1),np.stack([q+m_,q+2*m_,q+3*m_],1)])+n); LP.append(np.zeros(4*m_)); K.append(np.full(4*m_,1)); G.append(np.full(4*m_,2)); fx.append(np.tile(fl[ix_],2)); n+=4*m_
            if i==-1: nm=n
        P,N,T,U,W,K,G,fx,LP=[np.concatenate(a) for a in(P,N,T,U,W,K,G,fx,LP)]; M=np.concatenate(M,1)[:,:nm]; F=np.concatenate(F)
        ix=np.argsort(-W,1)[:,:4]; ww=np.take_along_axis(W,ix,1); ww/=ww.sum(1,keepdims=True); wq=np.floor(ww*255+.5).astype(int); wq[:,0]+=255-wq.sum(1); assert (wq>=0).all() and (wq.sum(1)==255).all(); ix=np.where(wq>0,ix,0)
        ps=2.2/32767; assert np.abs(P).max()<2.2
        q=N/(np.linalg.norm(N,axis=1,keepdims=True)+1e-9); z=np.zeros((n,1)); i8=lambda a:np.round(np.clip(a,-1,1)*127).astype('i1')
        vo=put(np.round(np.c_[P/ps,z]).astype('<i2'))
        for a in(i8(np.c_[q,z]),i8(T),np.round(np.clip(U,0,1)*65535).astype('<u2'),ix.astype('u1'),wq.astype('u1'),np.c_[K,G,np.clip(np.round(fx/2.55*255),0,255),LP].astype('u1')): put(a)
        ms=.12/32767; mq=np.round(np.clip(M,-.12,.12)/ms).astype('<i2')
        bm['lods'].append(dict(vertices=int(n),triangles=int(len(F)),morphVertices=int(nm),vertexOffset=vo,indexOffset=put(F.astype('<u2')),morphOffset=put(mq))); assert n<65536
        print(b,l,'verts',n,'tris',len(F),'morph verts',nm)
    meta['builds'].append(bm)
import subprocess
from fontTools.ttLib import TTFont; from PIL import ImageDraw,ImageFont
FT=O+'archivo.ttf'; f=TTFont(REPO+'/node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2'); f.flavor=None; f.save(FT)
CH='ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-. '; cw,ch=96,112; ft=ImageFont.truetype(FT,104); ft.set_variation_by_axes([850,88] if ft.get_variation_axes()[0]['name'] in(b'Weight','Weight') else [88,850])
at=Image.new('L',(cw*8,ch*5)); dr=ImageDraw.Draw(at); adv=[]
for i,c in enumerate(CH): dr.text((i%8*cw+cw/2,i//8*ch+ch*.88),c,font=ft,fill=255,anchor='ms'); adv.append(round(ft.getlength(c)/cw,3))
from scipy.ndimage import distance_transform_edt,gaussian_filter
fl=np.asarray(at).astype(float)/255; dd=gaussian_filter(distance_transform_edt(fl>.5),1.); gy,gx=np.gradient(gaussian_filter(dd,2.)); yy,xx=np.mgrid[0:fl.shape[0],0:fl.shape[1]]; ln=np.hypot(gx,gy)+1e-6; along=(xx*-gy+yy*gx)/ln; st=np.exp(-((dd-5.)/1.1)**2)*(np.sin(along*2*np.pi/7.)>-.35)
Image.fromarray(np.dstack([fl*255,np.clip(st,0,1)*255,0*fl]).astype(np.uint8)).save(OUT+'glyphs.webp',lossless=True)
meta['glyphs']=dict(chars=CH,advance=adv,columns=8,cell=[cw,ch])
open(OUT+'athletes.bin','wb').write(blob); json.dump(meta,open(OUT+'athletes.json','w'),separators=(',',':'))
TX=O+'tex/'
col=[f'head_{b}' for b in BUILDN]+['body','kit_ember','kit_volt','gear']; nrm=[f'head_{b}' for b in BUILDN]+[f'body_{b}' for b in BUILDN]+['kit','gear','detail']
aux={'kit_ember':'kit','kit_volt':'kit'}
if '--geo' not in sys.argv:
    for c in col: Image.open(TX+c+'_col.png').convert('RGB').save(OUT+c+'_c.webp',quality=86 if c.startswith('head') else 80,method=6)
    for c in nrm: Image.open(TX+c+'_nrm.png').convert('RGB').save(OUT+c+'_n.webp',quality=88 if c.startswith('head') else 84,method=6)
    # occlusion (or hair coverage) and glow mask share one half-size picture
    for c in [f'head_{b}' for b in BUILDN]+[f'body_{b}' for b in BUILDN]+['kit','gear']:
        im=Image.open(TX+c+'_aux.png'); im=im.resize((512,512),Image.BOX); im.save(OUT+c+'_m.webp',quality=86,method=6)
    h=np.asarray(Image.open(TX+'hair.png')); Image.fromarray(np.hstack([h[...,0],h[...,1]])).save(OUT+'hair.webp',quality=80,method=6); Image.open(TX+'eye.png').save(OUT+'eye.webp',quality=90,method=6)
    for c in('folds_a','folds_am','folds_b','folds_bm'): Image.open(TX+c+'.png').convert('RGB').resize((512,512),Image.LANCZOS).save(OUT+c+'.webp',quality=86,method=6)
    for c in('hair_c','hair_m'): os.path.exists(OUT+c+'.webp') and os.remove(OUT+c+'.webp')
    Image.open(TX+'detail_aux.png').convert('RGB').save(OUT+'detail_m.webp',quality=90)
print('total MB',sum(os.path.getsize(OUT+f) for f in os.listdir(OUT))/1e6)
