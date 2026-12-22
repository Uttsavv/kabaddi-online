from bake import *
def tri_w(x): return np.abs((x%1)*2-1)
LS=np.linspace(0,1,8)[None,:,None]
def comp(names,b=REF,size=S):
    """merged rasters for a page: position, normals in the low frame, vertex fields"""
    out=dict(m=np.zeros((size,size),bool),P=np.zeros((size,size,3)),N=np.zeros((size,size,3)),ts=np.zeros((size,size,2)),ao=np.ones((size,size)),id=-np.ones((size,size),int),cv=np.zeros((size,size)),hd=np.full((size,size),9.))
    V,F,off,bvh=scene_ao(b)
    for q,n in enumerate(names):
        i=[k for k,p in enumerate(PT) if p['name']==n][0]; p=PT[i]; f=p['F']; tri,bar=raster(p['uv'],f,size); m=tri>=0; X=p['pos'][b]; A=ao(b,i,V,F,off,bvh) if i in off else np.ones(len(X)); nh=nrm(interp(p['nrm'][b],f,tri,bar)); lt=raster(p['uv'],LOD[i],size); ln,ltg,lb=lowframe(p,i,b,LOD[i],*lt); mm=m&(lt[0]>=0)
        ts=np.stack([(nh*ltg).sum(2),(nh*lb).sum(2)],2); ts=fill(ts,mm); P=interp(X,f,tri,bar)
        k=np.unique(np.round(X*2e5).astype(np.int64),axis=0,return_inverse=True)[1].ravel(); Q=np.zeros((k.max()+1,3)); Q[k]=X; be=bedges(k[f]); 
        if len(be): ep=Q[be]; out['hd'][m]=cKDTree((ep[:,0,None]*(1-LS)+ep[:,1,None]*LS).reshape(-1,3)).query(P[m])[0]
        cv=curv(X,f) if 0 else np.zeros(len(X)); kf=k[f]; c=curv(Q,kf,1)[k]; out['cv'][m]=interp(c,f,tri,bar)[m]; out['m']|=m; out['P'][m]=P[m]; out['N'][m]=nh[m]; out['ts'][m]=ts[m]; out['ao'][m]=interp(A,f,tri,bar)[m]; out['id'][m]=q
    return out
def pack(o,c,rough,mask,name,bump=None,cols=None):
    m=o['m']; ts=o['ts'].copy()
    if bump is not None: gx,gy=grad_normal(fill(bump,m),fill(o['P'],m),m); ts[...,0]+=gx; ts[...,1]+=gy
    ts=ts/np.maximum(1,np.linalg.norm(ts,axis=2,keepdims=True)/.95)
    save(name+'_nrm',np.dstack([fill(ts,m)*.5+.5,fill(rough,m)])); save(name+'_aux',np.dstack([fill(o['ao'],m),fill(mask,m),0*rough]))
if __name__=='__main__':
    hem=j('hips')[1]+.066; top=j('hips')[1]+.104; neck,arm,thigh=j('neck'),j('upperArmL'),j('thighL')
    # -------------------------------------------------- kit
    o=comp(['jersey','shorts']); P,N,hd,idd=o['P'],o['N'],o['hd'],o['id']; x,y,z=P[...,0],P[...,1],P[...,2]; jer=idd==0; fr=N[...,2]>0; ax=np.abs(x); aa=lambda d,w=.0009:np.clip(.5+d/(2*w),0,1); mix=lambda c,k,q:c*(1-k[...,None])+np.asarray(q)*k[...,None]
    crease_=np.clip((~jer)*ss(.060,.030,ax)*ss(thigh[1]+.02,thigh[1]-.02,y)+jer*ss(.07,.03,np.linalg.norm(np.stack([ax-.185,(y-arm[1]+.075),z*.5],2),axis=2)),0,1); o['ao']=np.maximum(o['ao'],.45*crease_+.42*jer+.72*(~jer)); o['ts']*=(1-.8*crease_)[...,None]; o['cv']*=(1-crease_)*np.where(jer,1,.4)
    fold=np.exp(np.clip(o['cv']/2.5e-4,-1.5,1.5)*.08)*(.70+.30*o['ao']); bias=fbm(P,9,3,3); seam=np.where(jer,np.abs(z-.03)+(ax<.1)*9,np.abs(z+.012)+(ax<.05)*9)
    def shield(cx,cy,h):
        """crest: a shield with a pale rim and two chevrons"""
        u,v=(x-cx)/h,(y-cy)/h; w=.40*np.clip(1-np.clip(-v-.12,0,1)**1.5*3.2,0,1); d=np.minimum(w-np.abs(u),np.minimum(.5-v+.10*np.abs(u),v+.52))*h; k=(z>0); ch=np.zeros_like(x)
        for q in(.10,-.14): ch=np.maximum(ch,aa((.055-np.abs(v-q-.28*np.abs(u)+.03))*h)*aa((.27-np.abs(u))*h))
        return aa(d)*k,aa(d-.0032)*k,ch*k
    def slashes(cx,cy,h,sg=1): u,v=(x-cx)*sg,(y-cy); return np.maximum(*[aa(.0021-np.abs(u-q-.35*v))*aa(h/2-np.abs(v)) for q in(-.0042,.0042)])
    yt,yb=neck[1]+.004,arm[1]-.085; t=np.clip((yt-y)/(yt-yb),0,1); rag=aa(.0016-np.abs(ax-(.078+.082*t**.75))*.85)*(y>yb)*(y<yt-.004)*jer
    INK=np.array([.016,.018,.026]); PALE=np.array([.76,.75,.72])
    for team,(main,trim,sh,line,ac) in dict(ember=((.86,.215,.030),INK,INK*1.15,INK,(.90,.22,.03)),volt=((.040,.19,.66),PALE,PALE,PALE,(.05,.21,.70))).items():
        main,ac=np.array(main),np.array(ac); ember=team=='ember'
        tone=.045*np.sign(np.sin((y+.55*ax)*2*np.pi/.030))*ss(arm[1]-.02,arm[1]-.12,y)*ss(hem,hem+.05,y); col=main*np.exp(tone)[...,None]*np.ones((S,S,1)); tg=np.zeros((S,S))
        panel=ss(.0,.03,.055+.10*(y-1.1)-np.abs(z-.03))*ss(.10,.13,ax)*ss(arm[1]-.07,arm[1]-.10,y); col=mix(col,panel*.35,main*.55)
        col=mix(col,rag,line)
        for q in(.062,.084): col=mix(col,aa((.0052*ss(-.75,.35,N[...,1])-np.abs(ax-arm[0]-q-.006*z/.05)))*jer*(ax>arm[0]+.02),trim)
        cuff=(ax>arm[0]+.05)*jer; col=mix(col,cuff*aa(.0125-hd),trim); col=mix(col,cuff*aa(.0016-np.abs(hd-.0090)),PALE if ember else main); collar=(ax<.12)*(y>arm[1]-.07)*jer; col=mix(col,collar*aa(.0130-hd),trim); col=mix(col,collar*aa(.0016-np.abs(hd-.0095)),PALE if ember else main)
        cy=arm[1]-.062; r_,i_,c_=shield(.082,cy,.058); col=mix(col,r_*jer,PALE); col=mix(col,i_*jer,INK); col=mix(col,i_*c_*jer,ac*1.05); col=mix(col,slashes(-.078,cy,.018)*jer*fr,INK if ember else PALE); tg=np.maximum(tg,c_*i_*jer)
        # shorts
        cs=np.asarray(sh)*np.ones((S,S,1)); zz=z+.012
        for q in(-.0085,.0085): cs=mix(cs,aa(.0040-np.abs(zz-q))*(ax>.10)*(y<top-.035),ac)
        cs=mix(cs,aa(.0020-np.abs(hd-.0085))*(y<thigh[1]),ac); wb=aa(y-(top-.040)); cs=mix(cs,wb,INK)
        for q,c in((-.0355,PALE),(-.0290,ac),(-.0215,ac)): cs=mix(cs,aa(.0020-np.abs(y-top-q)),c)
        for q in(-.085,.085): cs=mix(cs,slashes(q,top-.0095,.011)*1.,PALE)
        r_,i_,c_=shield(.112,thigh[1]-.105,.044); cs=mix(cs,r_,PALE if ember else INK); cs=mix(cs,i_,INK); cs=mix(cs,i_*c_,ac*1.05); tl=np.maximum(aa(.0020-np.abs(hd-.0085))*(y<thigh[1]),sum(aa(.0020-np.abs(y-top-q)) for q in(-.0290,-.0215))); tg=np.where(jer,np.maximum(tg,rag*.8),np.clip(tl,0,1))
        col=np.where(jer[...,None],col,cs)*np.exp(.04*bias)[...,None]*fold[...,None]; save('kit_'+team+'_col',srgb(fill(col,o['m'])))
    # -------------------------------------------------- pose folds: crunch and reach in one picture, the two twists in the other
    ang=np.arctan2(x,z-.0); R_=.16; ridge=lambda ph,sharp=1.6:(1-np.abs(np.sin(ph)))**sharp; wob=fbm(P,7,3,41)*1.1+fbm(P,19,2,42)*.45; brk=lambda sd,lo=-.55,hi=.45:ss(lo,hi,fbm(P,11,2,sd)); arcx=ang*R_
    hipY=j('hips')[1]; pitP=np.stack([np.sign(x)*.165,np.full_like(x,j('upperArmL')[1]-.09),np.full_like(x,.02)],2); dp=P-pitP; rp=np.linalg.norm(dp,axis=2); th_=np.arctan2(dp[...,1],np.abs(x)-.165)
    belly=ss(hem+.02,hem+.10,y)*ss(1.36,1.22,y); front=ss(-.35,.55,N[...,2])
    fA=.0062*ridge(np.pi*(y+.10*np.abs(x)**1.0+.35*x*x*10*.1)/.047+wob*1.3)*belly*(.30+.70*front)*brk(43)+.0035*ridge(np.pi*(y-.6*np.abs(x))/.032+wob,2.)*belly*brk(44)*front
    fB=.0026*ridge(th_*3.6+wob*1.9+rp*6)*ss(.045,.12,rp)*ss(.36,.16,rp)*brk(45,-.35,.6)+.0030*ridge(np.pi*arcx/.040+wob*.8,2.)*ss(1.34,1.15,y)*brk(46)
    fT=lambda sg,sd:.0058*ridge(np.pi*(y*.78+sg*arcx*.62)/.043+wob*1.2)*ss(hem,hem+.06,y)*ss(1.42,1.30,y)*brk(sd)+.0028*ridge(np.pi*(y*.7+sg*arcx*.75)/.026+wob,2.)*ss(1.38,1.2,y)*brk(sd+1)
    hx_,hy_=np.abs(x)-.085,y-(j('thighL')[1]+.03); tc=np.arctan2(hy_,hx_*np.sign(1.)); crease=.0050*ridge(np.pi*(y+.55*(np.abs(x)-.09))/.036+wob*1.1)*brk(51)*(.35+.65*front); fall=.0042*ridge(np.pi*arcx*1.0/.030+wob,1.6)*brk(52)
    fA=np.where(jer,fA,.4*crease); fB=np.where(jer,fB,fall*.8); f1=np.where(jer,fT(1,47),.3*crease+.3*fall); f2=np.where(jer,fT(-1,49),.7*fall+.3*crease)
    bump=-.0008*np.exp(-(seam/.0016)**2)-.0006*np.exp(-((hd-.0125)/.0012)**2)+.0006*(hd<.012)+.0006*rag+.00007*fbm(P,240,2,6)+.0004*(~jer)*(y>top-.038)+gaussian_filter(np.where(o['m'],.16*fA+.12*fB,0),2)
    pack(o,None,.62+.06*fbm(P,30,2,2),tg,'kit',bump)
    rimq=ss(.006,.024,hd)
    for nm,(a_,b_) in dict(a=(fA,fB),b=(f1,f2)).items():
        ch=[]
        for h_ in(a_,b_): gx,gy=grad_normal(gaussian_filter(fill(h_*rimq,o['m']),1.6),fill(P,o['m']),o['m']); ch+=[np.clip(fill(np.clip(g_,-.9,.9),o['m'])*.5+.5,0,1) for g_ in(gx,gy)]
        save('folds_'+nm,np.dstack(ch[:3])); save('folds_'+nm+'m',np.dstack([ch[3]]*3))
    # -------------------------------------------------- gear
    names=['kneepadL','elbowpadL','wristL','sockL','shoeL','tightsL']; o=comp(names); P,N,hd,idd=o['P'],o['N'],o['hd'],o['id']; x,y,z=P[...,0],P[...,1],P[...,2]; col=np.full((S,S,3),.02); mask=np.zeros((S,S)); rough=np.full((S,S),.7); bump=np.zeros((S,S)); aa=lambda d,w=.0008:np.clip(.5+d/(2*w),0,1)
    knit=lambda t:.00016*np.sin(t*2*np.pi/.0021)
    k=idd==0; f=ss(.05,.5,N[...,2])*ss(.066,.052,np.abs(y-kn_y)) if (kn_y:=j('calfL')[1]+.002) else 0; q=np.abs(((y-kn_y)/.026+.5)%1-.5); tubes=.0032*np.sqrt(np.clip(1-(q*2)**2.5,0,1))*f; bump=np.where(k,tubes+knit(y)*(1-f)*1.4,bump); col=np.where(k[...,None],np.array([.022,.023,.027])*(1-.0*f[...,None])+np.array([.012,.012,.015])*f[...,None],col); str_=aa(.0055-np.abs(np.abs(y-kn_y)-.069)); mask=np.where(k,np.maximum(str_,aa((.0045-np.abs(q-.5)*.026))*f*0),mask); rough=np.where(k,.74-.16*f,rough)
    k=idd==1; ex=j('foreArmL')[0]; f=ss(.05,.5,-N[...,2])*ss(.056,.044,np.abs(x-ex)); q=np.abs(((x-ex)/.024+.5)%1-.5); bump=np.where(k,.0026*np.sqrt(np.clip(1-(q*2)**2.5,0,1))*f+knit(x)*(1-f)*1.4,bump); col=np.where(k[...,None],np.array([.022,.023,.027])+np.array([.012,.012,.015])*f[...,None],col); mask=np.where(k,aa(.005-np.abs(np.abs(x-ex)-.060)),mask); rough=np.where(k,.72-.14*f,rough)
    k=idd==2; w=(x-(j('handL')[0]-.052)); bump=np.where(k,knit(w)*2.4,bump); col=np.where(k[...,None],np.array([.66,.66,.64]),col); col=mix(col,k*aa(.0030-np.abs(w-.014)),INK); rough=np.where(k,.85,rough)
    k=idd==3; sk=j('footL')[1]+.150; bump=np.where(k,knit(np.arctan2(x-j('footL')[0],z)*.035)*2.0+.0009*(y>sk-.022),bump); col=np.where(k[...,None],np.array([.68,.68,.67]),col)
    for q_ in(-.016,-.028): col=mix(col,k*aa(.0028-np.abs(y-sk-q_)),INK)
    mask=np.where(k,0,mask); rough=np.where(k,.86,rough)
    k=idd==4; L0,L1=P[k][:,2].min(),P[k][:,2].max(); t=(z-L0)/(L1-L0); xc=np.interp(t,[0,.35,.7,1],[P[k&(np.abs(t-a)<.05)][:,0].mean() if (k&(np.abs(t-a)<.05)).any() else j('footL')[0] for a in(.03,.35,.7,.97)]); sole=aa(np.interp(t,[0,.15,.45,.75,.93,1.],[.036,.031,.0222,.0225,.028,.036])-y); up_=1-sole
    tongue=aa((.017-.004*t-np.abs(x-xc))*1.)*ss(.30,.34,t)*ss(.70,.66,t)*(N[...,1]>.35); lace=tongue*(tri_w(t*20+np.abs(x-xc)*22)>.50); slash=np.zeros_like(t)
    for q_ in range(3): slash=np.maximum(slash,aa(.0042-np.abs((t-.40-.075*q_)*.28-.55*(y-.045))-.0012*q_)*ss(.024,.030,y)*ss(.082-.012*q_,.074-.012*q_,y))
    swoosh=slash*(N[...,1]<.75)*up_*(1-tongue); toe=ss(.80,.815,t)*up_; heel=ss(.13,.12,t)*up_; collar=aa(y-.0835)*ss(.42,.38,t); mesh_=.00022*np.sin(z*2200)*np.sin(y*2200+x*900)
    c=np.array([.62,.62,.61])*np.ones((S,S,1)); c=mix(c,toe*.92,INK*1.4); c=mix(c,up_*(1-toe)*ss(.030,.034,y)*ss(.72,.70,t)*(1-tongue)*.95,np.array([.24,.24,.24])); c=c*(1-sole[...,None])+np.where((y<.012)[...,None],.03,np.array([.74,.74,.72]))*sole[...,None]; c=c*(1-lace[...,None])+np.array([.75,.75,.75])*lace[...,None]; grv=(tri_w(z*70)<.25)*(y<.009); c=c*(1-.6*grv*sole)[...,None]; line=aa(.0016-np.abs(y-.0125))*sole; col=np.where(k[...,None],c,col); mask=np.where(k,np.clip(up_*(1-toe)*ss(.030,.034,y)*ss(.72,.70,t)*(1-tongue)*(1-swoosh)+line,0,1)*(1-lace),mask); rough=np.where(k,.62-.12*sole-.15*toe,rough); bump=np.where(k,mesh_*up_*(1-toe)*(1-swoosh)+.0011*lace+.0009*swoosh+.0008*toe+.0008*heel+.0012*collar-.0014*np.exp(-((y-.0215)/.0012)**2)-.0009*tongue*(1-lace)-.0012*grv,bump)
    k=idd==5; col=np.where(k[...,None],INK*1.1,col); mask=np.where(k,0,mask); rough=np.where(k,.58,rough); bump=np.where(k,.00018*np.sin(y*2*np.pi/.0032)-.0006*np.exp(-((hd-.008)/.001)**2),bump)
    col=col*(.55+.45*np.where(idd==3,np.maximum(o['ao'],.85),o['ao']))[...,None]*np.exp(.05*fbm(P,40,3,4))[...,None]
    yy,xx=np.mgrid[0:S,0:S]/S; R=D['rects']
    m=np.zeros((S,S),bool)
    r=R['mouth']; m2=(xx>=r[0])&(xx<r[0]+r[2])&(yy>=r[1]); rd=np.hypot((xx-r[0]-r[2]/2)/(r[2]*.5),(yy-r[1]-r[3]/2)/(r[3]*.5)); e=np.array([.20,.045,.04])*(ss(.1,1.,rd)**1.2)[...,None]+.002; col=np.where(m2[...,None],e,col); rough=np.where(m2,.3,rough)
    r=R['teeth']; m3=(xx>=r[0])&(xx<r[0]+r[2])&(yy>=r[1])&(yy<r[1]+r[3]); u=(xx-r[0])/r[2]; v=(yy-r[1])/r[3]; wv=np.cumsum([1.0,1.0,.85,.72,.85,.8,.95]); wv=np.concatenate([[0],wv])/wv[-1]; a=np.abs(u-.5)*2; bi=np.clip(np.searchsorted(wv,a)-1,0,6); w0,w1=wv[bi],wv[np.minimum(bi+1,7)]; q=np.abs((a-w0)/(w1-w0)*2-1); up=v>.5; h=np.where(up,(1-v)*2,v*2); edge=ss(1.,.80,q+.35*np.maximum(h-.72,0)*2); gum=ss(.16,.10,h+.10*(1-q**2)); e=np.array([.62,.55,.43])*(edge*.85+.10)[...,None]*np.exp(-.5*a**2)[...,None]; e=e*(1-gum[...,None])+np.array([.30,.09,.08])*gum[...,None]; col=np.where(m3[...,None],e,col); rough=np.where(m3,.18,rough); bump=np.where(m3,0,bump)
    ex_=m|m2|m3; o['m']|=ex_; o['ao'][ex_]=1; o['ts'][ex_]=0; bump[ex_]=0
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
