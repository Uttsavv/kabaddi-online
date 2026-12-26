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
    fold=np.exp(np.clip(o['cv']/2.5e-4,-1.5,1.5)*np.where(jer,.13,.10))*np.where(jer,1,.70+.30*o['ao']); bias=fbm(P,9,3,3); seam=np.where(jer,np.abs(z-.03)+(ax<.1)*9,np.abs(z+.012)+(ax<.05)*9)
    def shield(cx,cy,h):
        """crest: a shield with a pale rim and two chevrons"""
        u,v=(x-cx)/h,(y-cy)/h; w=.40*np.clip(1-np.clip(-v-.12,0,1)**1.5*3.2,0,1); d=np.minimum(w-np.abs(u),np.minimum(.5-v+.10*np.abs(u),v+.52))*h; k=(z>0); ch=np.zeros_like(x)
        for q in(.10,-.14): ch=np.maximum(ch,aa((.055-np.abs(v-q-.28*np.abs(u)+.03))*h)*aa((.27-np.abs(u))*h))
        return aa(d)*k,aa(d-.0032)*k,ch*k
    yt,yb=neck[1]+.004,arm[1]-.085; t=np.clip((yt-y)/(yt-yb),0,1); rag=aa(.0015-np.abs(ax-(.072+.086*t**.75))*.85)*(y>yb)*(y<yt-.004)*jer
    INK=np.array([.016,.018,.026]); PALE=np.array([.76,.75,.72])
    SPONSOR=dict(ember='VAYUKA',volt='DHRUVA'); SLEEVE=dict(ember=np.array([.020,.019,.024]),volt=np.array([.012,.030,.115]))
    def words(text,cx,cy,cap,sleeve_=False):
        """printed lettering, `cap` metres tall, across the chest or round the outside of the sleeves"""
        from fontTools.ttLib import TTFont; from PIL import ImageDraw,ImageFont
        ft=TTFont(REPO+'/node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2'); ft.flavor=None; ft.save(O+'archivo.ttf'); face=ImageFont.truetype(O+'archivo.ttf',256); face.set_variation_by_axes([850,112])
        l,t_,r_,b_=face.getbbox(text,anchor='ls'); im=Image.new('L',(r_-l+16,b_-t_+16)); ImageDraw.Draw(im).text((8-l,8-t_),text,font=face,fill=255,anchor='ls'); a=np.asarray(im)/255.; k=(b_-t_)/cap
        u,v=((z-.0)*np.sign(-x),y-arm[1]-.045) if sleeve_ else (x-cx,y-cy); near=(np.abs(ax-cx)<.03) if sleeve_ else True
        if sleeve_: u,v=(z-j('foreArmL')[2])*-np.sign(x),(cx-ax)
        from scipy.ndimage import map_coordinates
        return map_coordinates(gaussian_filter(a,2),[a.shape[0]/2-v*k,a.shape[1]/2+u*k],order=1,cval=0)*near*(1 if not sleeve_ else (N[...,1]>-.2))
    for team,(main,trim,sh,line,ac) in dict(ember=((.86,.215,.030),INK,INK*1.15,INK,(.90,.22,.03)),volt=((.040,.19,.66),PALE,PALE,PALE,(.05,.21,.70))).items():
        main,ac=np.array(main),np.array(ac); ember=team=='ember'
        tone=.028*np.sign(np.sin((y+.55*ax)*2*np.pi/.030))*ss(arm[1]-.02,arm[1]-.12,y)*ss(hem,hem+.05,y); col=main*np.exp(tone)[...,None]*np.ones((S,S,1))
        panel=ss(.0,.03,.055+.10*(y-1.1)-np.abs(z-.03))*ss(.10,.13,ax)*ss(arm[1]-.07,arm[1]-.10,y); col=mix(col,panel*.55,main*.50)
        shard=np.zeros_like(x) # the printed pattern: blades that climb from the hem and thin out toward the chest
        for q,(sl,st,w_) in enumerate(((.62,.071,.020),(-.55,.083,.017),(1.3,.109,.013))): shard=np.maximum(shard,aa(w_*np.clip((arm[1]-.10-y)/(arm[1]-.10-hem),0,1)-np.abs((x+sl*y+.017*q)%st-st/2),.0012)*(.55+.2*q))
        col=mix(col,shard*.14*(1-panel),main*.42)
        sleeve=aa(ax-(.072+.086*t**.75),.0012)*(y>yb-.03)*jer; sleeve=np.maximum(sleeve,(ax>arm[0]+.01)*jer); col=mix(col,sleeve,SLEEVE[team]); col=mix(col,rag,PALE if not ember else np.array([.95,.45,.05]))
        for q,w_ in((.088,.0045),(.100,.0020)): col=mix(col,aa(w_-np.abs(ax-arm[0]-q))*jer,np.array([.95,.40,.04]) if ember else PALE)
        col=mix(col,words(SPONSOR[team],0,arm[1]-.232,.032)*jer*fr,PALE); col=mix(col,words(SPONSOR[team],arm[0]+.055,0,.011,sleeve_=True)*jer,PALE)
        cuff=(ax>arm[0]+.05)*jer; col=mix(col,cuff*aa(.0125-hd),trim); col=mix(col,cuff*aa(.0016-np.abs(hd-.0090)),PALE if ember else main); col=mix(col,(ax<arm[0]+.02)*(y<hem+.08)*jer*aa(.0012-np.abs(hd-.016)),main*.55); collar=(ax<.12)*(y>arm[1]-.07)*jer; col=mix(col,collar*aa(.0130-hd),trim); col=mix(col,collar*aa(.0016-np.abs(hd-.0095)),PALE if ember else main)
        cy=arm[1]-.032; r_,i_,c_=shield(.078,cy,.052); col=mix(col,r_*jer,PALE); col=mix(col,i_*jer,INK); col=mix(col,i_*c_*jer,ac*1.05)
        # shorts
        cs=np.asarray(sh)*np.ones((S,S,1)); zz=z+.012
        for q in(-.0085,.0085): cs=mix(cs,aa(.0040-np.abs(zz-q))*(ax>.10),ac)
        cs=mix(cs,aa(.0095-hd,.0020)*(y<thigh[1]),ac);
        r_,i_,c_=shield(.112,thigh[1]-.125,.044); cs=mix(cs,r_,PALE if ember else INK); cs=mix(cs,i_,INK); cs=mix(cs,i_*c_,ac*1.05)
        col=np.where(jer[...,None],col,cs)*np.exp(.012*bias)[...,None]*fold[...,None]; save('kit_'+team+'_col',srgb(fill(col,o['m'])))
    bump=-.0008*np.exp(-(seam/.0016)**2)-.0006*np.exp(-((hd-.0125)/.0012)**2)+.0006*(hd<.012)+.00007*fbm(P,240,2,6)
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
    names=['kneepadL','elbowpadL','wristL','sockL','shoeL','tightsL']; o=comp(names); P,N,hd,idd=o['P'],o['N'],o['hd'],o['id']; x,y,z=P[...,0],P[...,1],P[...,2]; col=np.full((S,S,3),.02); mask=np.zeros((S,S)); rough=np.full((S,S),.7); bump=np.zeros((S,S)); aa=lambda d,w=.0008:np.clip(.5+d/(2*w),0,1)
    knit=lambda t:.00016*np.sin(t*2*np.pi/.0021)
    SLATE=np.array([.066,.074,.098]); heather=np.exp(.16*fbm(P*[1,.25,1],260,2,12))[...,None]
    k=idd==0; at_=y-j('calfL')[1]; f=ss(.0,.55,N[...,2])*ss(.062,.048,np.abs(at_)); ring=np.exp(-((f-.5)/.16)**2); bump=np.where(k,.0011*f-.0007*ring,bump); col=np.where(k[...,None],SLATE*heather**.5*(1+.08*f-.26*ring)[...,None],col); rib=aa(.010-hd); col=np.where(k[...,None],col*(1-.25*rib)[...,None],col); mask=np.where(k,aa(.0014-np.abs(hd-.0125)),mask); rough=np.where(k,.86,rough)
    k=idd==1; f=ss(.0,.55,-N[...,2])*ss(.058,.044,np.abs(x-j('foreArmL')[0])); ring=np.exp(-((f-.5)/.16)**2); bump=np.where(k,.0010*f-.0006*ring+knit(x)*1.5,bump); col=np.where(k[...,None],SLATE*heather*(1-.20*f-.18*ring)[...,None],col); mask=np.where(k,aa(.0014-np.abs(hd-.0125)),mask); rough=np.where(k,.86,rough)
    k=idd==2; w=(x-(j('handL')[0]-.052)); bump=np.where(k,knit(w)*2.4,bump); col=np.where(k[...,None],np.array([.66,.66,.64]),col); col=mix(col,k*aa(.0030-np.abs(w-.014)),INK); rough=np.where(k,.85,rough)
    k=idd==3; sk=j('footL')[1]+.150; bump=np.where(k,knit(np.arctan2(x-j('footL')[0],z)*.035)*2.0+.0009*(y>sk-.022),bump); ring=aa(.0085-np.abs(y-sk+.010))+aa(.004-np.abs(y-sk+.033)); col=np.where(k[...,None],np.array([.66,.66,.65]),col)
    mask=np.where(k,0*ring,mask); rough=np.where(k,.86,rough)
    k=idd==4; shoe_=np.load(O+'shoe.npz'); at=lambda n:shoe_[n][np.clip(((yy_-TILE[1])/TILE[2]*2048).astype(int),0,2047),np.clip(((xx_-TILE[0])/TILE[2]*2048).astype(int),0,2047)]/255.; yy_,xx_=(np.mgrid[0:S,0:S]+.5)/S; beach,street,orm=at('diffuseBeach')**2.2,at('diffuseStreet')**2.2,at('occlusionRougnessMetalness')
    pink=ss(.03,.09,beach[...,0]-beach[...,2]); dark_=ss(.30,.12,street.mean(2)); red_=ss(.12,.3,street[...,0]-street[...,1]); knit_=np.maximum(np.clip(pink*dark_*(1-red_),0,1),ss(.4,.6,o['par'][...,2])); black=np.clip(dark_*(1-pink)*(1-red_),0,1)*(1-knit_); black=np.maximum(black,ss(.4,.6,o['par'][...,3])); red_=red_*(1-knit_)*(1-black); grain=np.clip(beach[...,0]/.42,.5,1.4)
    c=np.array([.70,.70,.68])*np.clip(street.mean(2)/.75,.4,1.05)[...,None]; c=mix(c,knit_,np.array([.55,.55,.55])*grain[...,None]); c=mix(c,black,np.array([.030,.031,.036])); c=mix(c,red_,np.array([.62,.62,.60]))
    c=mix(c,ss(.4,.6,o['par'][...,1]),np.array([.72,.72,.70]))
    col=np.where(k[...,None],c*(.35+.65*orm[...,:1]),col); mask=np.where(k,knit_,mask); rough=np.where(k,np.clip(orm[...,1],.35,.95),rough); bump=np.where(k,0,bump); lie=(at('normal')[...,:2]*2-1)*(1-ss(.4,.6,o['par'][...,:1])); o['ts']=np.where(k[...,None],np.clip(o['ts']+lie,-.9,.9),o['ts'])
    k=idd==5; col=np.where(k[...,None],INK*1.1,col); mask=np.where(k,0,mask); rough=np.where(k,.58,rough); bump=np.where(k,.00018*np.sin(y*2*np.pi/.0032)-.0006*np.exp(-((hd-.008)/.001)**2),bump)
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
