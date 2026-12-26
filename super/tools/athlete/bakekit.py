from bake import *
from shoes import TILE
def tri_w(x): return np.abs((x%1)*2-1)
LS=np.linspace(0,1,8)[None,:,None]
def comp(names,b=REF,size=S):
    """merged rasters for a page: position, normals in the low frame, vertex fields"""
    out=dict(m=np.zeros((size,size),bool),P=np.zeros((size,size,3)),N=np.zeros((size,size,3)),ts=np.zeros((size,size,2)),ao=np.ones((size,size)),id=-np.ones((size,size),int),cv=np.zeros((size,size)),hd=np.full((size,size),9.),par=np.zeros((size,size,4)))
    V,F,off,bvh=scene_ao(b)
    for q,n in enumerate(names):
        i=[k for k,p in enumerate(PT) if p['name']==n][0]; p=PT[i]; f=p['F']; tri,bar=raster(p['uv'],f,size); m=tri>=0; X=p['pos'][b]; A=ao(b,i,V,F,off,bvh) if i in off else np.ones(len(X)); nh=nrm(interp(p['nrm'][b],f,tri,bar)); lt=raster(p['uv'],LOD[i],size); ln,ltg,lb=lowframe(p,i,b,LOD[i],*lt); mm=m&(lt[0]>=0)
        ts=np.stack([(nh*ltg).sum(2),(nh*lb).sum(2)],2); ts=fill(ts,mm); ml=lt[0]>=0; hi=lambda a,h=tri>=0:fill(a,h); P=hi(interp(X,f,tri,bar)); Pl=interp(X,LOD[i],*lt); P=np.where((ml&(np.linalg.norm(Pl-P,axis=2)<.015))[...,None],Pl,P); nh=hi(nh); m=m|ml # drawn where the near mesh puts each texel, so lines run straight over its larger triangles
        k=np.unique(np.round(X*2e5).astype(np.int64),axis=0,return_inverse=True)[1].ravel(); Q=np.zeros((k.max()+1,3)); Q[k]=X; be=bedges(k[LOD[i]]); 
        if len(be): ep=Q[be]; out['hd'][m]=cKDTree((ep[:,0,None]*(1-LS)+ep[:,1,None]*LS).reshape(-1,3)).query(P[m])[0]; out['hd'][m]=np.where(~ml[m]&(out['hd'][m]<.02),0,out['hd'][m]) # past the near mesh's edge is still the edge
        if 'par' in p: out['par'][m]=hi(interp(p['par'],f,tri,bar))[m]
        kf=k[f]; c=curv(Q,kf,1)[k]; out['cv'][m]=hi(interp(c,f,tri,bar))[m]; out['m']|=m; out['P'][m]=P[m]; out['N'][m]=nh[m]; out['ts'][m]=ts[m]; out['ao'][m]=hi(interp(A,f,tri,bar))[m]; out['id'][m]=q
    return out
def pack(o,c,rough,mask,name,bump=None,cols=None):
    m=o['m']; ts=o['ts'].copy()
    if bump is not None: gx,gy=grad_normal(fill(bump,m),fill(o['P'],m),m); ts[...,0]+=gx; ts[...,1]+=gy
    ts=ts/np.maximum(1,np.linalg.norm(ts,axis=2,keepdims=True)/.95)
    save(name+'_nrm',np.dstack([fill(ts,m)*.5+.5,fill(rough,m)])); save(name+'_aux',np.dstack([fill(o['ao'],m),fill(mask,m),0*rough]))
if __name__=='__main__':
    hem,top=HEM,TOP; neck,arm,thigh=j('neck'),j('upperArmL'),j('thighL')
    # -------------------------------------------------- kit
    o=comp(['jersey','shorts']); P,N,hd,idd=o['P'],o['N'],o['hd'],o['id']; x,y,z=P[...,0],P[...,1],P[...,2]; jer=idd==0; fr=N[...,2]>0; ax=np.abs(x); aa=lambda d,w=.0009:np.clip(.5+d/(2*w),0,1); mix=lambda c,k,q:c*(1-k[...,None])+np.asarray(q)*k[...,None]
    crease_=np.clip((~jer)*ss(.060,.030,ax)*ss(thigh[1]+.02,thigh[1]-.02,y)+jer*ss(.07,.03,np.linalg.norm(np.stack([ax-.185,(y-arm[1]+.075),z*.5],2),axis=2)),0,1); o['ao']=np.maximum(o['ao'],.45*crease_+.55*jer+.86*(~jer)); o['ts']*=(1-.8*crease_)[...,None]; o['cv']*=(1-crease_)*np.where(jer,1,.4)
    fold=np.exp(np.clip(o['cv']/2.5e-4,-1.5,1.5)*np.where(jer,.17,.14))*np.where(jer,1,.70+.30*o['ao']); bias=fbm(P,9,3,3); seam=np.where(jer,np.abs(z-.03)+(ax<.1)*9,np.abs(z+.012)+(ax<.05)*9)
    INK=np.array([.016,.018,.026]); PALE=np.array([.76,.75,.72]); TAU=2*np.pi
    round_=np.arctan2(x,z-.01)/TAU+.5; rough_=fbm(P,130,3,8)
    def teeth(n,seed,least=.35,lean=.0):
        """a ragged saw round the trunk: `n` teeth, each of its own height, 0 at the notches and 1 at the tallest tip"""
        t=round_*n+lean*(y-hem)/.1; i=np.floor(t).astype(int)%n; f=t-np.floor(t); tall=least+(1-least)*np.random.default_rng(seed).random(n); knee=.35+.3*np.random.default_rng(seed+1).random(n); k=knee[i]
        return np.where(f<k,f/k,(1-f)/(1-k))*tall[i]
    slash=np.zeros_like(x) # three claw marks on the heart
    for q in range(3): u,v=x-.070-.0145*q-.30*(y-arm[1]+.075),y-arm[1]+.075; slash=np.maximum(slash,aa(.0046*np.sqrt(np.clip(1-(v/.019)**2,0,1))-np.abs(u))*(np.abs(v)<.019)*(z>0))
    WORN=np.clip(.5+.5*fbm(P,55,4,11)+.35*fbm(P,260,2,5),0,1) # where the print has rubbed off
    for team in('ember','volt'):
        ember=team=='ember'; main,deep,dark,line,ac=(np.array(c) for c in(((.80,.175,.018),(.50,.055,.008),(.014,.013,.017),(.92,.50,.045),(.86,.17,.018)) if ember else ((.020,.40,.60),(.012,.17,.42),(.010,.020,.085),(.62,.78,.82),(.02,.50,.72))))
        fall_=ss(arm[1]-.05,hem+.05,y)[...,None]; col=(main*(1-.62*fall_)+deep*.62*fall_)*np.ones((S,S,1))
        if ember: edge=hem+.095+.215*teeth(9,3,.35,.10); second=hem+.030+.120*teeth(17,8,.25,-.12)
        else: edge=hem+.185+.115*teeth(8,5,.55); second=hem+.055+.045*teeth(12,9,.85)
        edge=edge-.040*ss(.02,-.05,z); d=edge-y+.0025*rough_; col=mix(col,aa(d+.0052,.0010),line); col=mix(col,aa(d,.0010),dark)
        if ember: col=mix(col,aa(second-y,.0010)*.85,deep*.32)
        else: col=mix(col,aa(.0032-np.abs(second-y),.0009),ac); col=mix(col,aa(.0022-np.abs(edge-.024-y),.0009),line)
        flank=aa(.040+.034*ss(arm[1]-.10,hem+.12,y)-np.abs(z-.01),.0012)*(ax>.09)*(y<arm[1]-.075); rim_=aa(.046+.034*ss(arm[1]-.10,hem+.12,y)-np.abs(z-.01),.0012)*(ax>.09)*(y<arm[1]-.075); col=mix(col,rim_,line); col=mix(col,flank,dark)
        col=mix(col,slash*(.80+.20*ss(.20,.35,WORN)),dark if ember else PALE)
        open_=jer*(y>arm[1]-.16); col=mix(col,open_*aa(.0150-hd),line); col=mix(col,open_*aa(.0118-hd),dark); col=mix(col,(1-open_)*jer*aa(.0016-np.abs(hd-.013)),line)
        # shorts
        cs=dark*np.ones((S,S,1)); round_leg=np.abs(np.arctan2(z+.012,ax-thigh[0]-.004)); saw=np.abs(((y-LEG)*13+.25)%1*2-1); blade=(.62+.34*np.clip((LEG+.16-y)/.26,0,1)+.36*saw-round_leg)*.085; cs=mix(cs,aa(blade+.0048,.0010),line); cs=mix(cs,aa(blade,.0010),main*.92)
        low=(y<LEG-.030)*ss(.020,.034,ax); cs=mix(cs,aa(.0125-hd)*low,line); cs=mix(cs,aa(.0092-hd)*low,ac*.8)
        col=np.where(jer[...,None],col,cs); grey=(col*[.3,.55,.15]).sum(2,keepdims=True); fade=.16*np.clip(np.clip(o['cv']/2.5e-4,0,1.5)+.8*ss(.55,.8,WORN),0,1.4)[...,None]; col=col*(1-fade)+(.55*col+.45*grey+.10*line)*fade
        col=col*np.exp(.05*bias+.05*rough_)[...,None]*fold[...,None]; save('kit_'+team+'_col',srgb(fill(col,o['m'])))
    bump=-.0008*np.exp(-(seam/.0016)**2)-.0006*np.exp(-((hd-.0125)/.0012)**2)+.0006*(hd<.012)+.00007*fbm(P,240,2,6)
    Q=P@np.array([[.94,.34,0],[-.34,.94,0],[0,0,1]])+.018*np.stack([fbm(P,16,2,q) for q in(61,62,63)],-1); ridge=lambda f,seed,s:(1-np.minimum(1,np.abs(fbm(Q*s,f,2,seed))*2.6))**1.6 # crumples: sharp crests that wander, longer across than up
    lax=np.where(jer,.35+.65*ss(arm[1]-.08,hem+.10,y),.9); bump=bump+lax*(.0085*ridge(8,71,np.array([.7,1.8,.7]))+.0044*ridge(17,72,np.array([.8,1.5,.8]))+.0010*ridge(38,73,np.ones(3)))
    pack(o,None,.80+.05*fbm(P,30,2,2),0*bump,'kit',bump)
    # -------------------------------------------------- how the slopes change in each pose, two poses to a picture
    ch=[np.full((S,S),.5) for _ in range(8)]
    for n in('jersey','shorts'):
        i=[p['name'] for p in PT].index(n); p=PT[i]; f=p['F']; tri,bar=raster(p['uv'],f,S); lt=raster(p['uv'],LOD[i],S); _,ltg,lb=lowframe(p,i,REF,LOD[i],*lt); mm=(tri>=0)&(lt[0]>=0); hung=nrm(interp(p['nrm'][REF],f,tri,bar))
        for q,d in enumerate(p['drape']):
            dn=nrm(interp(vnorm_uv(p['pos'][REF]+d,f),f,tri,bar))-hung
            for a,t in enumerate((ltg,lb)): ch[2*q+a]=np.where(mm,np.clip((dn*t).sum(2),-1,1)*.5+.5,ch[2*q+a])
    ch=[fill(c,o['m']) for c in ch]
    for q,nm in enumerate('ab'): save('folds_'+nm,np.dstack(ch[4*q:4*q+3])); save('folds_'+nm+'m',np.dstack([ch[4*q+3]]*3))
    # -------------------------------------------------- gear
    names=['kneepadL','elbowpadL','wristL','sockL','shoeL','tightsL','sleeveL','shinL']; o=comp(names); P,N,hd,idd=o['P'],o['N'],o['hd'],o['id']; x,y,z=P[...,0],P[...,1],P[...,2]; col=np.full((S,S,3),.02); mask=np.zeros((S,S)); rough=np.full((S,S),.7); bump=np.zeros((S,S)); aa=lambda d,w=.0008:np.clip(.5+d/(2*w),0,1)
    knit=lambda t:.00016*np.sin(t*2*np.pi/.0021)
    SLATE=np.array([.026,.027,.034]); heather=np.exp(.16*fbm(P*[1,.25,1],260,2,12))[...,None]
    k=idd==0; at_=y-j('calfL')[1]; f=ss(.0,.55,N[...,2])*ss(.062,.048,np.abs(at_)); ring=np.exp(-((f-.5)/.16)**2); quilt=np.abs(np.sin(at_*np.pi/.017))**.5*ss(.02,.3,f); bump=np.where(k,.0011*f-.0007*ring+.0022*quilt,bump); col=np.where(k[...,None],SLATE*heather**.5*((1+.08*f-.26*ring)*(1-.5*f*(1-quilt)))[...,None],col); rib=aa(.010-hd); col=np.where(k[...,None],col*(1-.25*rib)[...,None],col); mask=np.where(k,aa(.0014-np.abs(hd-.0125)),mask); rough=np.where(k,.86,rough)
    k=idd==1; f=ss(.0,.55,-N[...,2])*ss(.058,.044,np.abs(x-j('foreArmL')[0])); ring=np.exp(-((f-.5)/.16)**2); quilt=np.abs(np.sin((x-j('foreArmL')[0])*np.pi/.017))**.5*ss(.02,.3,f); bump=np.where(k,.0010*f-.0006*ring+knit(x)*1.5+.0022*quilt,bump); col=np.where(k[...,None],SLATE*heather*((1-.20*f-.18*ring)*(1-.5*f*(1-quilt)))[...,None],col); mask=np.where(k,aa(.0014-np.abs(hd-.0125)),mask); rough=np.where(k,.86,rough)
    k=idd==2; w=(x-(j('handL')[0]-.052)); bump=np.where(k,knit(w)*2.4,bump); col=np.where(k[...,None],np.array([.66,.66,.64]),col); col=mix(col,k*aa(.0030-np.abs(w-.014)),INK); rough=np.where(k,.85,rough)
    k=idd==3; sk=j('footL')[1]+.150; bump=np.where(k,knit(np.arctan2(x-j('footL')[0],z)*.035)*2.0+.0009*(y>sk-.022),bump); ring=aa(.0085-np.abs(y-sk+.010))+aa(.004-np.abs(y-sk+.033)); col=np.where(k[...,None],np.array([.66,.66,.65]),col)
    mask=np.where(k,0*ring,mask); rough=np.where(k,.86,rough)
    k=idd==4; shoe_=np.load(O+'shoe.npz'); at=lambda n:shoe_[n][np.clip(((yy_-TILE[1])/TILE[2]*2048).astype(int),0,2047),np.clip(((xx_-TILE[0])/TILE[2]*2048).astype(int),0,2047)]/255.; yy_,xx_=(np.mgrid[0:S,0:S]+.5)/S; beach,street,orm=at('diffuseBeach')**2.2,at('diffuseStreet')**2.2,at('occlusionRougnessMetalness')
    pink=ss(.03,.09,beach[...,0]-beach[...,2]); dark_=ss(.30,.12,street.mean(2)); red_=ss(.12,.3,street[...,0]-street[...,1]); knit_=np.maximum(np.clip(pink*dark_*(1-red_),0,1),ss(.4,.6,o['par'][...,2])); black=np.clip(dark_*(1-pink)*(1-red_),0,1)*(1-knit_); black=np.maximum(black,ss(.4,.6,o['par'][...,3])); red_=red_*(1-knit_)*(1-black); grain=np.clip(beach[...,0]/.42,.5,1.4)
    c=np.array([.70,.70,.68])*np.clip(street.mean(2)/.75,.4,1.05)[...,None]; c=mix(c,knit_,np.array([.55,.55,.55])*grain[...,None]); c=mix(c,black,np.array([.030,.031,.036])); c=mix(c,red_,np.array([.62,.62,.60]))
    c=mix(c,ss(.4,.6,o['par'][...,1]),np.array([.72,.72,.70]))
    col=np.where(k[...,None],c*(.35+.65*orm[...,:1]),col); mask=np.where(k,knit_,mask); rough=np.where(k,np.clip(orm[...,1],.35,.95),rough); bump=np.where(k,0,bump); lie=(at('normal')[...,:2]*2-1)*(1-ss(.4,.6,o['par'][...,:1])); o['ts']=np.where(k[...,None],np.clip(o['ts']+lie,-.9,.9),o['ts'])
    k=idd==5; col=np.where(k[...,None],INK*1.1,col); mask=np.where(k,0,mask); rough=np.where(k,.58,rough); bump=np.where(k,.00018*np.sin(y*2*np.pi/.0032)-.0006*np.exp(-((hd-.008)/.001)**2),bump)
    for q,(u,v,hub) in {6:(x-j('foreArmL')[0],z-j('foreArmL')[2],.095),7:(y-j('calfL')[1]+.20,x-j('calfL')[0],0.)}.items():
        k=idd==q; claws=np.zeros_like(x)
        for n_ in range(3): s_=v-(n_-1)*.0125-.25*(u-hub); claws=np.maximum(claws,aa(.0034*np.sqrt(np.clip(1-((u-hub)/.034)**2,0,1))-np.abs(s_))*(np.abs(u-hub)<.034)*((N[...,1] if q==6 else N[...,2])>.1))
        col=np.where(k[...,None],SLATE*heather,col); bump=np.where(k,knit(u)*1.6+.0009*(hd<.012),bump); mask=np.where(k,np.maximum(aa(.0016-np.abs(hd-.0135)),claws),mask); rough=np.where(k,.80,rough)
    col=col*(.55+.45*np.where(idd==3,np.maximum(o['ao'],.85),o['ao']))[...,None]*np.exp(.05*fbm(P,40,3,4))[...,None]
    yy,xx=np.mgrid[0:S,0:S]/S; R=D['rects']
    m=np.zeros((S,S),bool)
    r=R['mouth']; m2=(xx>=r[0])&(xx<r[0]+r[2])&(yy>=r[1]); rd=np.hypot((xx-r[0]-r[2]/2)/(r[2]*.5),(yy-r[1]-r[3]/2)/(r[3]*.5)); e=np.array([.20,.045,.04])*(ss(.1,1.,rd)**1.2)[...,None]+.002; tongue=np.clip(1-np.hypot((xx-r[0]-r[2]/2)/(r[2]*.34),(yy-r[1]-r[3]*.27)/(r[3]*.24)),0,1)**.5; e=e+np.array([.42,.13,.12])*tongue[...,None]; col=np.where(m2[...,None],e,col); rough=np.where(m2,.3,rough)
    r=R['teeth']; m3=(xx>=r[0])&(xx<r[0]+r[2])&(yy>=r[1])&(yy<r[1]+r[3]); u=(xx-r[0])/r[2]; v=(yy-r[1])/r[3]; wv=np.cumsum([1.0,1.0,.85,.72,.85,.8,.95]); wv=np.concatenate([[0],wv])/wv[-1]; a=np.abs(u-.5)*2; bi=np.clip(np.searchsorted(wv,a)-1,0,6); w0,w1=wv[bi],wv[np.minimum(bi+1,7)]; q=np.abs((a-w0)/(w1-w0)*2-1); up=v>.5; h=np.where(up,(1-v)*2,v*2); edge=ss(1.,.80,q+.35*np.maximum(h-.72,0)*2); gum=ss(.16,.10,h+.10*(1-q**2)); e=np.array([.62,.55,.43])*(edge*.85+.10)[...,None]*np.exp(-.5*a**2)[...,None]; e=e*(1-gum[...,None])+np.array([.30,.09,.08])*gum[...,None]; col=np.where(m3[...,None],e,col); rough=np.where(m3,.18,rough); bump=np.where(m3,0,bump)
    ex_=m|m2|m3; o['m']|=ex_; o['ao'][ex_]=1; o['ts'][ex_]=0; bump[ex_]=0; o['ao'][idd==4]=np.maximum(o['ao'][idd==4],.45)
    save('gear_col',srgb(fill(col,o['m']))); m0=o['m'].copy(); pack(o,None,rough,mask,'gear',None)
    g=np.array(Image.open(TX+'gear_nrm.png')).astype(float)[::-1]/255; core=idd>=0; gx,gy=grad_normal(fill(bump,core),fill(P,core),core); g[...,0]=np.clip(g[...,0]+gx*.5,0,1); g[...,1]=np.clip(g[...,1]+gy*.5,0,1); save('gear_nrm',g)
    # -------------------------------------------------- tiling detail: pores and mesh weave
    q=512; r=np.random.default_rng(2); pts=[]; g=34; 
    for a in range(g):
        for b_ in range(g): pts.append(((a+r.uniform(.05,.95))/g,(b_+r.uniform(.05,.95))/g))
    pts=np.array(pts); tl=np.concatenate([pts+[a,b_] for a in(-1,0,1) for b_ in(-1,0,1)]); yy,xx=np.mgrid[0:q,0:q]/q; d,_=cKDTree(tl).query(np.stack([xx,yy],2).reshape(-1,2),k=2); d1,d2=d[:,0].reshape(q,q)*g,d[:,1].reshape(q,q)*g
    h=.9*np.clip(d2-d1,0,.55)-.75*np.exp(-(d1/.20)**2); h=gaussian_filter(h,1.1,mode='wrap'); gx,gy=[(np.roll(h,-1,a)-np.roll(h,1,a))*q/g*.055 for a in(1,0)]
    c=16; u,v=xx*c,yy*c*1.; off=(np.floor(v)%2)*.5; hh=np.hypot(((u+off)%1-.5),(v%1-.5)); w=-ss(.30,.20,hh)+.25*np.sin(xx*c*8*np.pi)*np.sin(yy*c*8*np.pi)*ss(.28,.36,hh); w=gaussian_filter(w,1.,mode='wrap'); wx,wy=[(np.roll(w,-1,a)-np.roll(w,1,a))*q/c*.055*.5 for a in(1,0)]
    save('detail_nrm',np.dstack([gx*.5+.5,gy*.5+.5,wx*.5+.5])); save('detail_aux',np.dstack([wy*.5+.5]*3)); print('kit done')
