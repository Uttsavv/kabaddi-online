from bake import *
def tri_w(x): return np.abs((x%1)*2-1)
LS=np.linspace(0,1,8)[None,:,None]
def comp(names,b='raider',size=S):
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
    hem=j('hips')[1]-.055
    # -------------------------------------------------- kit
    o=comp(['jersey','shorts']); P,N,hd,idd=o['P'],o['N'],o['hd'],o['id']; x,y,z=P[...,0],P[...,1],P[...,2]; jer=idd==0; fr=N[...,2]>0; ax=np.abs(x)
    cr=(~jer)*ss(.075,.045,ax)*ss(j('thighL')[1]+.05,j('thighL')[1]+.02,y)+jer*ss(.030,.012,hd)*(ax>.13)*(y<j('upperArmL')[1]-.03); cr=np.clip(cr,0,1); o['ts']*=(1-cr)[...,None]; o['cv']*=1-cr
    pit_=o['m']*(o['id']==0)*ss(.13,.06,np.linalg.norm(np.stack([np.abs(o['P'][...,0])-.21,(o['P'][...,1]-1.375)*.9,o['P'][...,2]*.62],2),axis=2)); o['ao']=np.maximum(o['ao'],np.where(o['id']==0,.42,0)+.2*pit_); o['ts']*=(1-.85*pit_)[...,None]; o['cv']*=1-pit_
    fold=np.exp(np.clip(o['cv']/2.5e-4,-1.5,1.5)*.13)*(.62+.38*o['ao']); side=np.abs(z-.03)/np.maximum(np.abs(x),.05)
    sidep=ss(.40,.34,side+.6*np.maximum(y-1.32,0))*(ax>.1); bias=fbm(P,9,3,3)
    seam=np.minimum(np.abs(z-.03)+(1-jer)*9,np.abs(z+.012)+jer*9)
    for team,(c1,c2,c3) in dict(ember=((.86,.135,.012),(.026,.022,.024),(1.,.50,.05)),volt=((.0,.50,.70),(.010,.026,.105),(.80,.95,1.))).items():
        c1,c2,c3=map(np.array,(c1,c2,c3)); aa=lambda d,w=.0011:np.clip(.5+d/(2*w),0,1)
        if team=='ember': # flames climb from the hem
            u=x*8.5+.13*np.sin(y*21); e=hem+.055+.105*tri_w(u)**1.6+.06*tri_w(u*2+.3)+.10*np.clip(ax/.17,0,1)**2; k=aa(e-y); l=aa(.0045-np.abs(y-e-.007)); e2=hem+.02+.075*tri_w(u*1.0+.5)**1.6; k2=aa(e2-y); yoke=aa(y-(1.405+.05*(ax/.12)))*0
            grad=np.clip((y-1.05)/.4,0,1)[...,None]; base=c1*(1-.35*(1-grad))+np.array([.10,.10,.0])*grad*.8; col=base*(1-k[...,None])+c2*k[...,None]; col=col*(1-l[...,None])+c3*l[...,None]; tg=np.maximum(l,.0)
            col=col*(1-k2[...,None]*.0)
        else: # a bolt splits the chest
            q=y-1.315-.045*np.sign(x)*0; zg=.030*(tri_w(x*9+.25)*2-1); e=1.165+zg+.10*np.clip(ax/.17,0,1)**2; k=1-aa(y-e); l=aa(.0055-np.abs(y-e+.013)); l2=aa(.0025-np.abs(y-e+.028)); low=aa(.004-np.abs(y-(hem+.085+.028*(tri_w(x*9+.75)*2-1))))*(1-aa(y-e)); grad=np.clip((y-1.0)/.3,0,1)[...,None]; base=c1*(.55+.45*grad); col=base*(1-k[...,None])+c2*k[...,None]; tg=np.maximum(l,l2*.7); col=col*(1-tg[...,None])+c3*tg[...,None]; col=col*(1-low[...,None])+c1*low[...,None]; tg=np.maximum(tg,low*.8)
        sp_=aa((.36-side-.9*np.maximum(y-1.30,0))*.12,.0015)*(ax>.1)*ss(1.40,1.385,y); col=col*(1-sp_[...,None])+c2*1.3*sp_[...,None]; pip=np.maximum(aa(.0022-np.abs(.36-side-.9*np.maximum(y-1.30,0))*.12)*ss(1.402,1.385,y),aa(.0022-np.abs(y-1.393))*(side+.9*np.maximum(y-1.30,0)<.36))*(ax>.1); col=col*(1-pip[...,None])+c3*pip[...,None]; tg=np.maximum(tg,pip)*jer
        # shorts
        st=np.abs(z+.012)/np.maximum(ax,.05); w=.42+.30*tri_w(y*11+(0 if team=='ember' else .25)); sw=aa((w-st)*.10,.0014)*(ax>.09); sl=aa(.0026-np.abs(w-st)*.10)*(ax>.09); cs=c2*1.5*(1-sw[...,None])+c1*sw[...,None]; cs=cs*(1-sl[...,None])+c3*sl[...,None]; col=np.where(jer[...,None],col,cs); tg=np.where(jer,tg,sl)
        trim=aa(.0105-hd); col=col*(1-trim[...,None])+(c2*1.5 if team=='ember' else c2*1.4)*trim[...,None]*jer[...,None]+(c1*trim[...,None])*(~jer)[...,None]; tl=aa(.0012-np.abs(hd-.0118)); col=col*(1-tl[...,None])+c3*tl[...,None]
        # chest emblem, left breast; three claw strokes or a bolt
        ex,ey=(x-.062)/.021,(y-1.372)/.021; em=np.zeros_like(x)
        if team=='ember':
            for s_ in(-.62,0,.62): em=np.maximum(em,aa((.17*(1-np.abs(ey)**2.0)-np.abs(ex-s_-.28*ey-.12*ey**2))*.02)*(np.abs(ey)<1))
        else: em=np.maximum(aa((.30*(1-ey)-np.abs(ex-.30*ey+.1))*.02)*(ey>-.08)*(ey<1),aa((.30*(1+ey)-np.abs(ex-.30*ey-.1))*.02)*(ey<.08)*(ey>-1))
        em=em*jer*fr; col=col*(1-em[...,None])+(np.array([.015,.012,.012]) if team=='ember' else np.array([.9,.97,1.]))*em[...,None]
        col=col*np.exp(.05*bias)[...,None]*fold[...,None]; save('kit_'+team+'_col',srgb(fill(col,o['m'])))
    stitch=lambda d,al:np.exp(-(d/.0009)**2)
    bump=-.0009*np.exp(-(seam/.0016)**2)-.0007*np.exp(-((hd-.0118)/.0012)**2)+.0007*(hd<.0115)+.00009*fbm(P,240,2,6)
    rough=.60+.06*fbm(P,30,2,2)-.0*jer; pack(o,None,rough,np.clip(tl*0+np.where(jer,0,0)+0*tl,0,1)+np.clip(tl,0,1)*.7+pip*.8*jer,'kit',bump)
    # -------------------------------------------------- pose folds: crunch and reach in one picture, the two twists in the other
    ang=np.arctan2(x,z-.0); R_=.16; ridge=lambda ph,sharp=1.6:(1-np.abs(np.sin(ph)))**sharp; wob=fbm(P,7,3,41)*1.1+fbm(P,19,2,42)*.45; brk=lambda sd,lo=-.55,hi=.45:ss(lo,hi,fbm(P,11,2,sd)); arcx=ang*R_
    hipY=j('hips')[1]; pitP=np.stack([np.sign(x)*.165,np.full_like(x,j('upperArmL')[1]-.09),np.full_like(x,.02)],2); dp=P-pitP; rp=np.linalg.norm(dp,axis=2); th_=np.arctan2(dp[...,1],np.abs(x)-.165)
    belly=ss(hem+.02,hem+.10,y)*ss(1.36,1.22,y); front=ss(-.35,.55,N[...,2])
    fA=.0062*ridge(np.pi*(y+.10*np.abs(x)**1.0+.35*x*x*10*.1)/.047+wob*1.3)*belly*(.30+.70*front)*brk(43)+.0035*ridge(np.pi*(y-.6*np.abs(x))/.032+wob,2.)*belly*brk(44)*front
    fB=.0026*ridge(th_*3.6+wob*1.9+rp*6)*ss(.045,.12,rp)*ss(.36,.16,rp)*brk(45,-.35,.6)+.0030*ridge(np.pi*arcx/.040+wob*.8,2.)*ss(1.34,1.15,y)*brk(46)
    fT=lambda sg,sd:.0058*ridge(np.pi*(y*.78+sg*arcx*.62)/.043+wob*1.2)*ss(hem,hem+.06,y)*ss(1.42,1.30,y)*brk(sd)+.0028*ridge(np.pi*(y*.7+sg*arcx*.75)/.026+wob,2.)*ss(1.38,1.2,y)*brk(sd+1)
    hx_,hy_=np.abs(x)-.085,y-(j('thighL')[1]+.03); tc=np.arctan2(hy_,hx_*np.sign(1.)); crease=.0050*ridge(np.pi*(y+.55*(np.abs(x)-.09))/.036+wob*1.1)*brk(51)*(.35+.65*front); fall=.0042*ridge(np.pi*arcx*1.0/.030+wob,1.6)*brk(52)
    fA=np.where(jer,fA,crease); fB=np.where(jer,fB,fall*.8); f1=np.where(jer,fT(1,47),.7*crease+.3*fall); f2=np.where(jer,fT(-1,49),.7*fall+.3*crease)
    rimq=ss(.006,.024,hd)
    for nm,(a_,b_) in dict(a=(fA,fB),b=(f1,f2)).items():
        ch=[]
        for h_ in(a_,b_): gx,gy=grad_normal(gaussian_filter(fill(h_*rimq,o['m']),1.6),fill(P,o['m']),o['m']); ch+=[np.clip(fill(np.clip(g_,-.9,.9),o['m'])*.5+.5,0,1) for g_ in(gx,gy)]
        save('folds_'+nm,np.dstack(ch[:3])); save('folds_'+nm+'m',np.dstack([ch[3]]*3))
    # -------------------------------------------------- gear
    names=['kneepadL','elbowpadL','wristL','sockL','shoeL','sleeveL','calfL']; o=comp(names); P,N,hd,idd=o['P'],o['N'],o['hd'],o['id']; x,y,z=P[...,0],P[...,1],P[...,2]; col=np.full((S,S,3),.02); mask=np.zeros((S,S)); rough=np.full((S,S),.7); bump=np.zeros((S,S)); aa=lambda d,w=.0008:np.clip(.5+d/(2*w),0,1)
    knit=lambda t:.00016*np.sin(t*2*np.pi/.0021)
    k=idd==0; f=ss(.05,.5,N[...,2])*ss(.066,.052,np.abs(y-kn_y)) if (kn_y:=j('calfL')[1]+.002) else 0; q=np.abs(((y-kn_y)/.026+.5)%1-.5); tubes=.0032*np.sqrt(np.clip(1-(q*2)**2.5,0,1))*f; bump=np.where(k,tubes+knit(y)*(1-f)*1.4,bump); col=np.where(k[...,None],np.array([.022,.023,.027])*(1-.0*f[...,None])+np.array([.012,.012,.015])*f[...,None],col); str_=aa(.0055-np.abs(np.abs(y-kn_y)-.069)); mask=np.where(k,np.maximum(str_,aa((.0045-np.abs(q-.5)*.026))*f*0),mask); rough=np.where(k,.74-.16*f,rough)
    k=idd==1; ex=j('foreArmL')[0]; f=ss(.05,.5,-N[...,2])*ss(.056,.044,np.abs(x-ex)); q=np.abs(((x-ex)/.024+.5)%1-.5); bump=np.where(k,.0026*np.sqrt(np.clip(1-(q*2)**2.5,0,1))*f+knit(x)*(1-f)*1.4,bump); col=np.where(k[...,None],np.array([.022,.023,.027])+np.array([.012,.012,.015])*f[...,None],col); mask=np.where(k,aa(.005-np.abs(np.abs(x-ex)-.060)),mask); rough=np.where(k,.72-.14*f,rough)
    k=idd==2; wx=j('handL')[0]-.045; tp=fbm(P*np.array([1,3,3]),60,3,5); w=((x-wx)+.004*np.sin(np.arctan2(y-j('handL')[1],z)*1+1))/.011; bump=np.where(k,.0009*(w%1)+.00012*tp,bump); col=np.where(k[...,None],np.array([.60,.57,.52])*np.exp(.10*tp-.25*((w%1)<.08))[...,None],col); rough=np.where(k,.82,rough)
    k=idd==3; bump=np.where(k,knit(np.arctan2(x-j('footL')[0],z)*.035)*2.2+.0010*(hd<.016)*(y>.12),bump); s1=aa(.0045-np.abs(y-(sockY_:=j('footL')[1]+.085)+.026))+aa(.0045-np.abs(y-sockY_+.040)); col=np.where(k[...,None],np.array([.52,.52,.54])[None,None],col); mask=np.where(k,s1,mask); rough=np.where(k,.85,rough); ny_=j('footL')[1]+.040; nb=k*aa(ny_-y); col=col*(1-nb[...,None])+np.array([.03,.031,.036])*nb[...,None]; mask=np.maximum(mask*(1-nb),k*aa(.0030-np.abs(y-ny_+.004))); rough=rough*(1-nb)+.6*nb; bump=bump+nb*.0016
    k=idd==4; L0,L1=P[k][:,2].min(),P[k][:,2].max(); t=(z-L0)/(L1-L0); xc=np.interp(t,[0,.35,.7,1],[P[k&(np.abs(t-a)<.05)][:,0].mean() if (k&(np.abs(t-a)<.05)).any() else j('footL')[0] for a in(.03,.35,.7,.97)]); sole=aa(np.interp(t,[0,.15,.45,.75,.93,1.],[.036,.031,.0222,.0225,.028,.036])-y); up_=1-sole
    tongue=aa((.017-.004*t-np.abs(x-xc))*1.)*ss(.30,.34,t)*ss(.70,.66,t)*(N[...,1]>.35); lace=tongue*(tri_w(t*20+np.abs(x-xc)*22)>.50); slash=np.zeros_like(t)
    for q_ in range(3): slash=np.maximum(slash,aa(.0042-np.abs((t-.40-.075*q_)*.28-.55*(y-.045))-.0012*q_)*ss(.024,.030,y)*ss(.082-.012*q_,.074-.012*q_,y))
    swoosh=slash*(N[...,1]<.75)*up_*(1-tongue); toe=ss(.80,.815,t)*up_; heel=ss(.13,.12,t)*up_; collar=aa(y-.0835)*ss(.42,.38,t); mesh_=.00022*np.sin(z*2200)*np.sin(y*2200+x*900)
    c=np.array([.035,.036,.042])*np.ones((S,S,1)); c=c*(1-(toe+heel)[...,None]*.45); c=c*(1-sole[...,None])+np.array([.72,.72,.70])*sole[...,None]; c=c*(1-lace[...,None])+np.array([.75,.75,.75])*lace[...,None]; grv=(tri_w(z*70)<.25)*(y<.009); c=c*(1-.6*grv*sole)[...,None]; line=aa(.0016-np.abs(y-.0125))*sole; col=np.where(k[...,None],c,col); mask=np.where(k,np.clip(swoosh+line+collar*.0,0,1)*(1-lace),mask); rough=np.where(k,.62-.12*sole-.15*toe,rough); bump=np.where(k,mesh_*up_*(1-toe)*(1-swoosh)+.0011*lace+.0009*swoosh+.0008*toe+.0008*heel+.0012*collar-.0014*np.exp(-((y-.0215)/.0012)**2)-.0009*tongue*(1-lace)-.0012*grv,bump)
    rib=lambda v:.00020*np.sin(v*2*np.pi/.0032)
    for k,v,lo,hi in((idd==5,x,j('foreArmL')[0]-.105,j('handL')[0]-.035),(idd==6,y,j('footL')[1]+.095,j('calfL')[1]-.082)):
        cuff=aa(.011-np.minimum(np.abs(v-lo),np.abs(v-hi))); ring=aa(.0022-np.abs(np.minimum(np.abs(v-lo),np.abs(v-hi))-.0145)); w_=np.arctan2(y-(j('foreArmL')[1] if v is x else 0),z-j('foreArmL')[2]) if v is x else np.arctan2(x-j('calfL')[0],z-j('calfL')[2]); mark=np.zeros_like(x); mid=(lo+hi)/2-(.05 if v is x else 0)
        for q_ in(-1,0,1): mark=np.maximum(mark,aa(.0034-np.abs(w_*.045+(v-mid)*.35-q_*.011-(.03 if v is x else 0)))*ss(.045,.035,np.abs(v-mid)))
        col=np.where(k[...,None],np.array([.020,.021,.025])*(1+.5*cuff[...,None]),col); mask=np.where(k,np.maximum(ring,mark),mask); rough=np.where(k,.66,rough); bump=np.where(k,rib(v)*(1+cuff)+.0008*cuff,bump)
    col=col*(.55+.45*o['ao'])[...,None]*np.exp(.05*fbm(P,40,3,4))[...,None]
    yy,xx=np.mgrid[0:S,0:S]/S; R=D['rects']
    m=np.zeros((S,S),bool)
    r=R['mouth']; m2=(xx>=r[0])&(xx<r[0]+r[2])&(yy>=r[1]); rd=np.hypot((xx-r[0]-r[2]/2)/(r[2]*.5),(yy-r[1]-r[3]/2)/(r[3]*.5)); e=np.array([.20,.045,.04])*(ss(.1,1.,rd)**1.2)[...,None]+.002; col=np.where(m2[...,None],e,col); rough=np.where(m2,.3,rough)
    r=R['teeth']; m3=(xx>=r[0])&(xx<r[0]+r[2])&(yy>=r[1])&(yy<r[1]+r[3]); u=(xx-r[0])/r[2]; v=(yy-r[1])/r[3]; wv=np.cumsum([1.0,1.0,.85,.72,.85,.8,.95]); wv=np.concatenate([[0],wv])/wv[-1]; a=np.abs(u-.5)*2; bi=np.clip(np.searchsorted(wv,a)-1,0,6); w0,w1=wv[bi],wv[np.minimum(bi+1,7)]; q=np.abs((a-w0)/(w1-w0)*2-1); up=v>.5; h=np.where(up,(1-v)*2,v*2); edge=ss(1.,.80,q+.35*np.maximum(h-.72,0)*2); gum=ss(.16,.10,h+.10*(1-q**2)); e=np.array([.62,.55,.43])*(edge*.85+.10)[...,None]*np.exp(-.5*a**2)[...,None]; e=e*(1-gum[...,None])+np.array([.30,.09,.08])*gum[...,None]; col=np.where(m3[...,None],e,col); rough=np.where(m3,.18,rough); bump=np.where(m3,0,bump)
    from hair import BAND
    r=BAND; m4=(xx>=r[0])&(xx<r[0]+r[2])&(yy>=r[1])&(yy<r[1]+r[3]); u=(xx-r[0])/r[2]; v=(yy-r[1])/r[3]; wv=fbm(np.stack([u*40,v*9,0*u],2),1,3,9); e=np.array([.30,.30,.30])*np.exp(.12*wv)[...,None]; brd=(np.abs(v-.5)>.34); e=np.where(brd[...,None],.03,e); col=np.where(m4[...,None],e,col); mask=np.where(m4,np.where(brd,0,1.),mask); rough=np.where(m4,.7,rough)
    ex_=m|m2|m3|m4; o['m']|=ex_; o['ao'][ex_]=1; o['ts'][ex_]=0; bump[ex_]=np.where(m4,.0,0)[ex_]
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
