from bake import *
def tri_w(x): return np.abs((x%1)*2-1)
LS=np.linspace(0,1,8)[None,:,None]
def comp(names,b=REF,size=S):
    """merged rasters for a page: position, normals in the low frame, vertex fields"""
    out=dict(m=np.zeros((size,size),bool),P=np.zeros((size,size,3)),N=np.zeros((size,size,3)),ts=np.zeros((size,size,2)),ao=np.ones((size,size)),id=-np.ones((size,size),int),cv=np.zeros((size,size)),hd=np.full((size,size),9.),par=np.zeros((size,size,4)))
    V,F,off,bvh=scene_ao(b)
    for q,n in enumerate(names):
        i=[k for k,p in enumerate(PT) if p['name']==n][0]; p=PT[i]; f=p['F']; tri,bar=raster(p['uv'],f,size); m=tri>=0; X=p['pos'][b]; A=ao(b,i,V,F,off,bvh) if i in off else np.ones(len(X)); nh=nrm(interp(p['nrm'][b],f,tri,bar)); lt=raster(p['uv'],LOD[i],size); ln,ltg,lb=lowframe(p,i,b,LOD[i],*lt); mm=m&(lt[0]>=0)
        ts=np.stack([(nh*ltg).sum(2),(nh*lb).sum(2)],2); ts=fill(ts,mm); ml=lt[0]>=0; hi=lambda a,h=tri>=0:fill(a,h); P=hi(interp(X,f,tri,bar)); Pl=interp(X,LOD[i],*lt); P=np.where((ml&(np.linalg.norm(Pl-P,axis=2)<.005))[...,None],Pl,P); nh=hi(nh); m=m|ml # drawn where the near mesh puts each texel, so lines run straight over its larger triangles
        k=np.unique(np.round(X*2e5).astype(np.int64),axis=0,return_inverse=True)[1].ravel(); Q=np.zeros((k.max()+1,3)); Q[k]=X; be=bedges(k[LOD[i]]); 
        if len(be): ep=Q[be]; out['hd'][m]=cKDTree((ep[:,0,None]*(1-LS)+ep[:,1,None]*LS).reshape(-1,3)).query(P[m])[0]
        if 'par' in p: out['par'][m]=hi(interp(p['par'],f,tri,bar))[m]
        kf=k[f]; c=curv(Q,kf,1)[k]; out['cv'][m]=hi(interp(c,f,tri,bar))[m]; out['m']|=m; out['P'][m]=P[m]; out['N'][m]=nh[m]; out['ts'][m]=ts[m]; out['ao'][m]=hi(interp(A,f,tri,bar))[m]; out['id'][m]=q
    return out
def pack(o,c,rough,mask,name,bump=None,cols=None):
    m=o['m']; ts=o['ts'].copy()
    if bump is not None: gx,gy=grad_normal(fill(bump,m),fill(o['P'],m),m); ts[...,0]+=gx; ts[...,1]+=gy
    ts=ts/np.maximum(1,np.linalg.norm(ts,axis=2,keepdims=True)/.95)
    save(name+'_nrm',np.dstack([fill(ts,m)*.5+.5,fill(rough,m)])); save(name+'_aux',np.dstack([fill(o['ao'],m),fill(mask,m),0*rough]))
if __name__=='__main__':
    hem=j('hips')[1]+WAIST-.046; top=j('hips')[1]+WAIST; neck,arm,thigh=j('neck'),j('upperArmL'),j('thighL')
    # -------------------------------------------------- kit
    o=comp(['jersey','shorts']); P,N,hd,idd=o['P'],o['N'],o['hd'],o['id']; x,y,z=P[...,0],P[...,1],P[...,2]; jer=idd==0; fr=N[...,2]>0; ax=np.abs(x); aa=lambda d,w=.0009:np.clip(.5+d/(2*w),0,1); mix=lambda c,k,q:c*(1-k[...,None])+np.asarray(q)*k[...,None]
    crease_=np.clip((~jer)*ss(.060,.030,ax)*ss(thigh[1]+.02,thigh[1]-.02,y)+jer*ss(.07,.03,np.linalg.norm(np.stack([ax-.185,(y-arm[1]+.075),z*.5],2),axis=2)),0,1); o['ao']=np.maximum(o['ao'],.45*crease_+.55*jer+.86*(~jer)); o['ts']*=(1-.8*crease_)[...,None]; o['cv']*=(1-crease_)*np.where(jer,1,.4)
    fold=np.exp(np.clip(o['cv']/2.5e-4,-1.5,1.5)*.08)*(.70+.30*o['ao']); bias=fbm(P,9,3,3); seam=np.where(jer,np.abs(z-.03)+(ax<.1)*9,np.abs(z+.012)+(ax<.05)*9)
    def shield(cx,cy,h):
        """crest: a shield with a pale rim and two chevrons"""
        u,v=(x-cx)/h,(y-cy)/h; w=.40*np.clip(1-np.clip(-v-.12,0,1)**1.5*3.2,0,1); d=np.minimum(w-np.abs(u),np.minimum(.5-v+.10*np.abs(u),v+.52))*h; k=(z>0); ch=np.zeros_like(x)
        for q in(.10,-.14): ch=np.maximum(ch,aa((.055-np.abs(v-q-.28*np.abs(u)+.03))*h)*aa((.27-np.abs(u))*h))
        return aa(d)*k,aa(d-.0032)*k,ch*k
    def slashes(cx,cy,h,sg=1): u,v=(x-cx)*sg,(y-cy); return np.maximum(*[aa(.0021-np.abs(u-q-.35*v))*aa(h/2-np.abs(v)) for q in(-.0042,.0042)])
    yt,yb=neck[1]+.004,arm[1]-.085; t=np.clip((yt-y)/(yt-yb),0,1); rag=aa(.0015-np.abs(ax-(.072+.086*t**.75))*.85)*(y>yb)*(y<yt-.004)*jer
    INK=np.array([.016,.018,.026]); PALE=np.array([.76,.75,.72])
    for team,(main,trim,sh,line,ac) in dict(ember=((.86,.215,.030),INK,INK*1.15,INK,(.90,.22,.03)),volt=((.040,.19,.66),PALE,PALE,PALE,(.05,.21,.70))).items():
        main,ac=np.array(main),np.array(ac); ember=team=='ember'
        tone=.028*np.sign(np.sin((y+.55*ax)*2*np.pi/.030))*ss(arm[1]-.02,arm[1]-.12,y)*ss(hem,hem+.05,y); col=main*np.exp(tone)[...,None]*np.ones((S,S,1))
        panel=ss(.0,.03,.055+.10*(y-1.1)-np.abs(z-.03))*ss(.10,.13,ax)*ss(arm[1]-.07,arm[1]-.10,y); col=mix(col,panel*.55,main*.50)
        col=mix(col,rag,line)
        for q in(.082,.104): col=mix(col,aa(.0056-np.abs(ax-arm[0]-q))*jer,trim)
        cuff=(ax>arm[0]+.05)*jer; col=mix(col,cuff*aa(.0125-hd),trim); col=mix(col,cuff*aa(.0016-np.abs(hd-.0090)),PALE if ember else main); collar=(ax<.12)*(y>arm[1]-.07)*jer; col=mix(col,collar*aa(.0130-hd),trim); col=mix(col,collar*aa(.0016-np.abs(hd-.0095)),PALE if ember else main)
        cy=arm[1]-.032; r_,i_,c_=shield(.078,cy,.052); col=mix(col,r_*jer,PALE); col=mix(col,i_*jer,INK); col=mix(col,i_*c_*jer,ac*1.05); col=mix(col,slashes(-.078,cy,.022)*jer*fr,INK if ember else PALE)
        # shorts
        cs=np.asarray(sh)*np.ones((S,S,1)); zz=z+.012
        for q in(-.0085,.0085): cs=mix(cs,aa(.0040-np.abs(zz-q))*(ax>.10)*(y<top-.047),ac)
        cs=mix(cs,aa(.0020-np.abs(hd-.0085))*(y<thigh[1]),ac); wb=aa(y-(top-.050)); cs=mix(cs,wb,INK)
        for q,c,h in((-.0475,PALE,.0025),(-.0385,ac,.0032),(-.0295,ac,.0032)): cs=mix(cs,aa(h-np.abs(y-top-q)),c)
        for q in(-.085,.085): cs=mix(cs,slashes(q,top-.0125,.015)*1.,PALE)
        r_,i_,c_=shield(.112,thigh[1]-.105,.044); cs=mix(cs,r_,PALE if ember else INK); cs=mix(cs,i_,INK); cs=mix(cs,i_*c_,ac*1.05)
        col=np.where(jer[...,None],col,cs)*np.exp(.04*bias)[...,None]*fold[...,None]; save('kit_'+team+'_col',srgb(fill(col,o['m'])))
    # -------------------------------------------------- pose folds: crunch and reach in one picture, the two twists in the other
    ang=np.arctan2(x,z-.0); R_=.16; ridge=lambda ph,sharp=1.6:(1-np.abs(np.sin(ph)))**sharp; wob=fbm(P,7,3,41)*1.1+fbm(P,19,2,42)*.45; brk=lambda sd,lo=-.55,hi=.45:ss(lo,hi,fbm(P,11,2,sd)); arcx=ang*R_
    hipY=j('hips')[1]; pitP=np.stack([np.sign(x)*.165,np.full_like(x,j('upperArmL')[1]-.09),np.full_like(x,.02)],2); dp=P-pitP; rp=np.linalg.norm(dp,axis=2); th_=np.arctan2(dp[...,1],np.abs(x)-.165)
    belly=ss(hem+.02,hem+.10,y)*ss(1.36,1.22,y); front=ss(-.35,.55,N[...,2])
    fA=.0062*ridge(np.pi*(y+.10*np.abs(x)**1.0+.35*x*x*10*.1)/.047+wob*1.3)*belly*(.30+.70*front)*brk(43)+.0035*ridge(np.pi*(y-.6*np.abs(x))/.032+wob,2.)*belly*brk(44)*front
    fB=.0026*ridge(th_*3.6+wob*1.9+rp*6)*ss(.045,.12,rp)*ss(.36,.16,rp)*brk(45,-.35,.6)+.0030*ridge(np.pi*arcx/.040+wob*.8,2.)*ss(1.34,1.15,y)*brk(46)
    fT=lambda sg,sd:.0058*ridge(np.pi*(y*.78+sg*arcx*.62)/.043+wob*1.2)*ss(hem,hem+.06,y)*ss(1.42,1.30,y)*brk(sd)+.0028*ridge(np.pi*(y*.7+sg*arcx*.75)/.026+wob,2.)*ss(1.38,1.2,y)*brk(sd+1)
    hx_,hy_=np.abs(x)-.085,y-(j('thighL')[1]+.03); tc=np.arctan2(hy_,hx_*np.sign(1.)); crease=.0050*ridge(np.pi*(y+.55*(np.abs(x)-.09))/.036+wob*1.1)*brk(51)*(.35+.65*front); fall=.0042*ridge(np.pi*arcx*1.0/.030+wob,1.6)*brk(52)
    fA=np.where(jer,fA,.22*crease); fB=np.where(jer,fB,fall*.45); f1=np.where(jer,fT(1,47),.18*crease+.18*fall); f2=np.where(jer,fT(-1,49),.4*fall+.18*crease)
    # how the shirt lies on a standing man: pulled from the armpits, bloused over the waistband, slack at the small of the back
    pull=.0030*ridge(th_*4.2+wob*1.2+rp*5,2.2)*ss(.03,.08,rp)*ss(.26,.11,rp)*brk(61,-.5,.4); blouse=.0040*ridge(np.pi*arcx/.034+wob*1.4+(y-hem)*24*np.sign(x),2.)*ss(hem,hem+.012,y)*ss(hem+.13,hem+.03,y)*brk(62,-.6,.3)+.0030*ridge(np.pi*(y+.22*ax*np.sign(brk(64)-.5))/.034+wob*1.6,1.8)*ss(hem+.01,hem+.03,y)*ss(hem+.16,hem+.06,y)*brk(63); arms=.0026*ridge(np.pi*(ax*.8+.5*np.abs(z))/.030+wob*1.2,2.)*(ax>arm[0]-.01)*ss(arm[0]+.12,arm[0]+.04,ax)*brk(65)
    hang=.0022*ridge(np.pi*arcx/.045+wob*.8,1.8)*ss(top-.05,top-.09,y)*brk(66,-.4,.5)
    drape=np.where(jer,pull+blouse+arms,hang)
    bump=-.0008*np.exp(-(seam/.0016)**2)-.0006*np.exp(-((hd-.0125)/.0012)**2)+.0006*(hd<.012)+.00007*fbm(P,240,2,6)+.0007*(~jer)*(y>top-.048)+gaussian_filter(np.where(o['m'],drape,0),2)
    pack(o,None,.80+.05*fbm(P,30,2,2),0*bump,'kit',bump)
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
    k=idd==3; sk=j('footL')[1]+.150; bump=np.where(k,knit(np.arctan2(x-j('footL')[0],z)*.035)*2.0+.0009*(y>sk-.022),bump); ring=aa(.0085-np.abs(y-sk+.010))+aa(.004-np.abs(y-sk+.033)); col=np.where(k[...,None],INK*1.3+ring[...,None]*.70,col)
    mask=np.where(k,ring,mask); rough=np.where(k,.86,rough)
    k=idd==4; t,u,piece,sd=[o['par'][...,q] for q in range(4)]; ab=lambda d,w=.012:np.clip(.5+d/(2*w),0,1); is_=lambda q:np.abs(piece-q)<.5; sole,wall,upper,tongue,lace,lining=[is_(q) for q in range(6)]; GUM,WHITE,DARK=np.array([.50,.23,.075]),np.array([.70,.70,.68]),np.array([.022,.024,.032])
    cap=ab(t-.880+.12*u)*ab(.70-u); guard=ab(.11-u)*ab(t-.40); vamp=ab(t-.66-.05*u)*(1-cap); stay=ab(u-.80)*ab(t-.40)*ab(.80-t); counter=ab(.050-t+.03*u); rimc=ab(u-.90)*ab(.42-t); v_=t-.10*(u-.5); mark=lambda w:np.maximum(*[ab(w-np.abs(v_-q)) for q in(.300,.375)])*ab(u-.22)*ab(.74-u); over=np.clip(cap+guard+stay+counter+rimc,0,1)
    c=np.array([.62,.62,.61])*np.ones((S,S,1)); c=mix(c,vamp,np.array([.40,.40,.40])); c=mix(c,stay,np.array([.40,.41,.43])); c=mix(c,np.maximum(np.maximum(cap,guard),np.maximum(counter,rimc)),DARK); c=mix(c,mark(.030),DARK); c=mix(c,mark(.019),WHITE); tint=(1-over)*(1-mark(.030)); mesh_=np.sin(o['P'][...,2]*2600)*np.sin(o['P'][...,1]*2600+x*1800)
    tread=(tri_w(z*62+np.abs(x-j('footL')[0])*30)<.22)
    c=np.where(sole[...,None],GUM*(1-.55*tread)[...,None],c); w_=mix(np.ones((S,S,3))*WHITE,ab(.23-u),GUM); w_=mix(w_,ab(t-.93)*ab(u-.20)*ab(.86-u),DARK); line=ab(.055-np.abs(u-.40),.03)*(t<.93); c=np.where(wall[...,None],w_,c); c=np.where(tongue[...,None],np.where((np.abs(t)>.80)|(u>.94),1,0)[...,None]*DARK+np.where((np.abs(t)>.80)|(u>.94),0,1)[...,None]*np.array([.10,.105,.12]),c); c=np.where(lace[...,None],np.array([.78,.78,.77]),c); c=np.where(lining[...,None],DARK,c)
    col=np.where(k[...,None],c,col); mask=np.where(k,np.where(upper,tint,np.where(wall,line,0)),mask); rough=np.where(k,np.where(upper,.76-.10*over,np.where(wall,.60,np.where(sole,.5,.8))),rough)
    bump=np.where(k,np.where(upper,.00016*mesh_*(1-over)+.0009*over+.0006*mark(.030),np.where(wall,-.0012*np.exp(-((u-.24)/.03)**2)-.0006*np.exp(-((u-.70)/.03)**2),np.where(sole,-.0012*tread,np.where(lace,.0004*np.sin(t*60),0)))),bump)
    k=idd==5; col=np.where(k[...,None],INK*1.1,col); mask=np.where(k,0,mask); rough=np.where(k,.58,rough); bump=np.where(k,.00018*np.sin(y*2*np.pi/.0032)-.0006*np.exp(-((hd-.008)/.001)**2),bump)
    col=col*(.55+.45*np.where(idd==3,np.maximum(o['ao'],.85),o['ao']))[...,None]*np.exp(.05*fbm(P,40,3,4))[...,None]
    yy,xx=np.mgrid[0:S,0:S]/S; R=D['rects']
    m=np.zeros((S,S),bool)
    r=R['mouth']; m2=(xx>=r[0])&(xx<r[0]+r[2])&(yy>=r[1]); rd=np.hypot((xx-r[0]-r[2]/2)/(r[2]*.5),(yy-r[1]-r[3]/2)/(r[3]*.5)); e=np.array([.20,.045,.04])*(ss(.1,1.,rd)**1.2)[...,None]+.002; col=np.where(m2[...,None],e,col); rough=np.where(m2,.3,rough)
    r=R['teeth']; m3=(xx>=r[0])&(xx<r[0]+r[2])&(yy>=r[1])&(yy<r[1]+r[3]); u=(xx-r[0])/r[2]; v=(yy-r[1])/r[3]; wv=np.cumsum([1.0,1.0,.85,.72,.85,.8,.95]); wv=np.concatenate([[0],wv])/wv[-1]; a=np.abs(u-.5)*2; bi=np.clip(np.searchsorted(wv,a)-1,0,6); w0,w1=wv[bi],wv[np.minimum(bi+1,7)]; q=np.abs((a-w0)/(w1-w0)*2-1); up=v>.5; h=np.where(up,(1-v)*2,v*2); edge=ss(1.,.80,q+.35*np.maximum(h-.72,0)*2); gum=ss(.16,.10,h+.10*(1-q**2)); e=np.array([.62,.55,.43])*(edge*.85+.10)[...,None]*np.exp(-.5*a**2)[...,None]; e=e*(1-gum[...,None])+np.array([.30,.09,.08])*gum[...,None]; col=np.where(m3[...,None],e,col); rough=np.where(m3,.18,rough); bump=np.where(m3,0,bump)
    ex_=m|m2|m3; o['m']|=ex_; o['ao'][ex_]=1; o['ts'][ex_]=0; bump[ex_]=0; o['ao'][idd==4]=np.maximum(o['ao'][idd==4],.35)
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
