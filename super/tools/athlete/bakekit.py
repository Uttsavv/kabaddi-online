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
    fold=np.exp(np.clip(o['cv']/2.5e-4,-1.5,1.5)*.13)*(.62+.38*o['ao']); side=np.abs(z-.03)/np.maximum(np.abs(x),.05)
    sidep=ss(.40,.34,side+.6*np.maximum(y-1.32,0))*(ax>.1); bias=fbm(P,9,3,3)
    seam=np.minimum(np.abs(z-.03)+(1-jer)*9,np.abs(z+.012)+jer*9)
    for team,(c1,c2,c3) in dict(ember=((.86,.135,.012),(.012,.010,.011),(1.,.50,.05)),volt=((.0,.50,.70),(.006,.016,.075),(.80,.95,1.))).items():
        c1,c2,c3=map(np.array,(c1,c2,c3)); aa=lambda d,w=.0011:np.clip(.5+d/(2*w),0,1)
        if team=='ember': # flames climb from the hem
            u=x*8.5+.13*np.sin(y*21); e=hem+.055+.105*tri_w(u)**1.6+.06*tri_w(u*2+.3)+.10*np.clip(ax/.17,0,1)**2; k=aa(e-y); l=aa(.0045-np.abs(y-e-.007)); e2=hem+.02+.075*tri_w(u*1.0+.5)**1.6; k2=aa(e2-y); yoke=aa(y-(1.405+.05*(ax/.12)))*0
            grad=np.clip((y-1.05)/.4,0,1)[...,None]; base=c1*(1-.35*(1-grad))+np.array([.10,.10,.0])*grad*.8; col=base*(1-k[...,None])+c2*k[...,None]; col=col*(1-l[...,None])+c3*l[...,None]; tg=np.maximum(l,.0)
            col=col*(1-k2[...,None]*.0)
        else: # a bolt splits the chest
            q=y-1.315-.045*np.sign(x)*0; zg=.030*(tri_w(x*9+.25)*2-1); e=1.165+zg+.10*np.clip(ax/.17,0,1)**2; k=1-aa(y-e); l=aa(.0055-np.abs(y-e+.013)); l2=aa(.0025-np.abs(y-e+.028)); low=aa(.004-np.abs(y-(hem+.085+.028*(tri_w(x*9+.75)*2-1))))*(1-aa(y-e)); grad=np.clip((y-1.0)/.3,0,1)[...,None]; base=c1*(.55+.45*grad); col=base*(1-k[...,None])+c2*k[...,None]; tg=np.maximum(l,l2*.7); col=col*(1-tg[...,None])+c3*tg[...,None]; col=col*(1-low[...,None])+c1*low[...,None]; tg=np.maximum(tg,low*.8)
        sp_=aa((.36-side-.9*np.maximum(y-1.30,0))*.12,.0015)*(ax>.1); col=col*(1-sp_[...,None])+c2*1.3*sp_[...,None]; pip=aa(.0022-np.abs(.36-side-.9*np.maximum(y-1.30,0))*.12)*(ax>.1); col=col*(1-pip[...,None])+c3*pip[...,None]; tg=np.maximum(tg,pip)*jer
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
    # -------------------------------------------------- gear
    names=['kneepadL','elbowpadL','wristL','sockL','shoeL']; o=comp(names); P,N,hd,idd=o['P'],o['N'],o['hd'],o['id']; x,y,z=P[...,0],P[...,1],P[...,2]; col=np.full((S,S,3),.02); mask=np.zeros((S,S)); rough=np.full((S,S),.7); bump=np.zeros((S,S)); aa=lambda d,w=.0008:np.clip(.5+d/(2*w),0,1)
    knit=lambda t:.00016*np.sin(t*2*np.pi/.0021)
    k=idd==0; f=ss(.05,.5,N[...,2])*ss(.066,.052,np.abs(y-kn_y)) if (kn_y:=j('calfL')[1]+.002) else 0; q=np.abs(((y-kn_y)/.026+.5)%1-.5); tubes=.0032*np.sqrt(np.clip(1-(q*2)**2.5,0,1))*f; bump=np.where(k,tubes+knit(y)*(1-f)*1.4,bump); col=np.where(k[...,None],np.array([.022,.023,.027])*(1-.0*f[...,None])+np.array([.012,.012,.015])*f[...,None],col); str_=aa(.0055-np.abs(np.abs(y-kn_y)-.069)); mask=np.where(k,np.maximum(str_,aa((.0045-np.abs(q-.5)*.026))*f*0),mask); rough=np.where(k,.74-.16*f,rough)
    k=idd==1; ex=j('foreArmL')[0]; f=ss(.05,.5,-N[...,2])*ss(.056,.044,np.abs(x-ex)); q=np.abs(((x-ex)/.024+.5)%1-.5); bump=np.where(k,.0026*np.sqrt(np.clip(1-(q*2)**2.5,0,1))*f+knit(x)*(1-f)*1.4,bump); col=np.where(k[...,None],np.array([.022,.023,.027])+np.array([.012,.012,.015])*f[...,None],col); mask=np.where(k,aa(.005-np.abs(np.abs(x-ex)-.060)),mask); rough=np.where(k,.72-.14*f,rough)
    k=idd==2; wx=j('handL')[0]-.045; tp=fbm(P*np.array([1,3,3]),60,3,5); w=((x-wx)+.004*np.sin(np.arctan2(y-j('handL')[1],z)*1+1))/.011; bump=np.where(k,.0009*(w%1)+.00012*tp,bump); col=np.where(k[...,None],np.array([.60,.57,.52])*np.exp(.10*tp-.25*((w%1)<.08))[...,None],col); rough=np.where(k,.82,rough)
    k=idd==3; bump=np.where(k,knit(np.arctan2(x-j('footL')[0],z)*.035)*2.2+.0010*(hd<.016)*(y>.12),bump); s1=aa(.0045-np.abs(y-(sockY_:=j('footL')[1]+.085)+.026))+aa(.0045-np.abs(y-sockY_+.040)); col=np.where(k[...,None],np.array([.52,.52,.54])[None,None],col); mask=np.where(k,s1,mask); rough=np.where(k,.85,rough); ny_=j('footL')[1]+.040; nb=k*aa(ny_-y); col=col*(1-nb[...,None])+np.array([.03,.031,.036])*nb[...,None]; mask=np.maximum(mask*(1-nb),k*aa(.0030-np.abs(y-ny_+.004))); rough=rough*(1-nb)+.6*nb; bump=bump+nb*.0016
    k=idd==4; L0,L1=P[k][:,2].min(),P[k][:,2].max(); t=(z-L0)/(L1-L0); xc=np.interp(t,[0,.35,.7,1],[P[k&(np.abs(t-a)<.05)][:,0].mean() if (k&(np.abs(t-a)<.05)).any() else j('footL')[0] for a in(.03,.35,.7,.97)]); sole=aa(.021+.006*ss(.75,1.,t)+.004*ss(.2,0,t)-y); up_=1-sole
    tongue=aa((.017-.004*t-np.abs(x-xc))*1.)*ss(.30,.34,t)*ss(.70,.66,t)*(N[...,1]>.35); lace=tongue*(tri_w(t*22+np.abs(x-xc)*18)>.45); swoosh=aa((.016*(1-((t-.46)/.30)**2)-np.abs(y-.049-.035*(t-.46)-.05*np.maximum(.4-t,0)))*1.)*(np.abs(t-.46)<.30)*(N[...,1]<.6)*up_; toe=ss(.80,.815,t)*up_; heel=ss(.13,.12,t)*up_; collar=aa(y-.0835)*ss(.42,.38,t); mesh_=.00018*np.sin(z*2200)*np.sin(y*2200+x*900)
    c=np.array([.035,.036,.042])*np.ones((S,S,1)); c=c*(1-(toe+heel)[...,None]*.45); c=c*(1-sole[...,None])+np.array([.72,.72,.70])*sole[...,None]; c=c*(1-lace[...,None])+np.array([.75,.75,.75])*lace[...,None]; grv=(tri_w(z*70)<.25)*(y<.009); c=c*(1-.6*grv*sole)[...,None]; line=aa(.0014-np.abs(y-.0135))*sole; col=np.where(k[...,None],c,col); mask=np.where(k,np.clip(swoosh+line+collar*.0,0,1)*(1-lace),mask); rough=np.where(k,.62-.12*sole-.15*toe,rough); bump=np.where(k,mesh_*up_*(1-toe)*(1-swoosh)+.0011*lace+.0009*swoosh+.0008*toe+.0008*heel+.0012*collar-.0014*np.exp(-((y-.0215)/.0012)**2)-.0009*tongue*(1-lace)-.0012*grv,bump)
    col=col*(.55+.45*o['ao'])[...,None]*np.exp(.05*fbm(P,40,3,4))[...,None]
    yy,xx=np.mgrid[0:S,0:S]/S; R=D['rects']
    r=R['eye']; m=(xx>=r[0])&(xx<r[0]+r[2])&(yy>=r[1]); ex,ey=(xx-r[0]-r[2]/2)/(r[2]*.46),(yy-r[1]-r[3]/2)/(r[3]*.46); rd=np.hypot(ex,ey); an=np.arctan2(ey,ex); ir=.475; Q=np.stack([np.cos(an)*3,np.sin(an)*3,rd*1.2],2); fib=fbm(Q,5,4,8); vein=np.clip(fbm(np.stack([an*2.5,rd*2,0*rd],2),3,4,21)-.18,0,1)*ss(.5,1.,rd); sc=np.array([.66,.60,.55])*(1-.25*ss(.55,1.2,rd))[...,None]*np.exp(-vein[...,None]*np.array([.03,.30,.33])); iris=np.array([.105,.043,.017])*np.exp(.75*fib+.9*ss(.24,.40,rd)*ss(.47,.38,rd))[...,None]*(1-.85*ss(ir-.10,ir,rd))[...,None]; k_=ss(ir+.015,ir-.02,rd)[...,None]; e=sc*(1-k_)+iris*k_; pu=ss(.20,.175,rd)[...,None]; e=e*(1-pu)+.003*pu; col=np.where(m[...,None],e,col); rough=np.where(m,.05,rough)
    r=R['mouth']; m2=(xx>=r[0])&(xx<r[0]+r[2])&(yy>=r[1]); rd=np.hypot((xx-r[0]-r[2]/2)/(r[2]*.5),(yy-r[1]-r[3]/2)/(r[3]*.5)); e=np.array([.20,.045,.04])*(ss(.1,1.,rd)**1.2)[...,None]+.002; col=np.where(m2[...,None],e,col); rough=np.where(m2,.3,rough)
    r=R['teeth']; m3=(xx>=r[0])&(xx<r[0]+r[2])&(yy>=r[1])&(yy<r[1]+r[3]); u=(xx-r[0])/r[2]; v=(yy-r[1])/r[3]; wv=np.cumsum([1.0,1.0,.85,.72,.85,.8,.95]); wv=np.concatenate([[0],wv])/wv[-1]; a=np.abs(u-.5)*2; bi=np.clip(np.searchsorted(wv,a)-1,0,6); w0,w1=wv[bi],wv[np.minimum(bi+1,7)]; q=np.abs((a-w0)/(w1-w0)*2-1); up=v>.5; h=np.where(up,(1-v)*2,v*2); edge=ss(1.,.80,q+.35*np.maximum(h-.72,0)*2); gum=ss(.16,.10,h+.10*(1-q**2)); e=np.array([.62,.55,.43])*(edge*.85+.10)[...,None]*np.exp(-.5*a**2)[...,None]; e=e*(1-gum[...,None])+np.array([.30,.09,.08])*gum[...,None]; col=np.where(m3[...,None],e,col); rough=np.where(m3,.18,rough); bump=np.where(m3,0,bump)
    from hair import BAND
    r=BAND; m4=(xx>=r[0])&(xx<r[0]+r[2])&(yy>=r[1])&(yy<r[1]+r[3]); u=(xx-r[0])/r[2]; v=(yy-r[1])/r[3]; wv=fbm(np.stack([u*40,v*9,0*u],2),1,3,9); e=np.array([.30,.30,.30])*np.exp(.12*wv)[...,None]; brd=(np.abs(v-.5)>.34); e=np.where(brd[...,None],.03,e); col=np.where(m4[...,None],e,col); mask=np.where(m4,np.where(brd,0,1.),mask); rough=np.where(m4,.7,rough)
    ex_=m|m2|m3|m4; o['m']|=ex_; o['ao'][ex_]=1; o['ts'][ex_]=0; bump[ex_]=np.where(m4,.0,0)[ex_]
    save('gear_col',srgb(fill(col,o['m']))); m0=o['m'].copy(); pack(o,None,rough,mask,'gear',None)
    g=np.array(Image.open(TX+'gear_nrm.png')).astype(float)[::-1]/255; core=idd>=0; gx,gy=grad_normal(fill(bump,core),fill(P,core),core); g[...,0]=np.clip(g[...,0]+gx*.5,0,1); g[...,1]=np.clip(g[...,1]+gy*.5,0,1); save('gear_nrm',g)
    # -------------------------------------------------- hair strands
    K=2; r=np.random.default_rng(5); A=Image.new('L',(K*S,K*S),0); C=Image.new('L',(K*S,K*S),110); da,dc=ImageDraw.Draw(A),ImageDraw.Draw(C)
    for t in range(4):
        x0,x1=t*S*K/4+12,(t+1)*S*K/4-12; n=[92,76,60,84][t]
        for q in range(n):
            a=q/n; dens_=[1,.9,.75,1][t]; u0=x0+(x1-x0)*r.beta(1.7,1.7); drift=r.normal(0,14)+ (u0-(x0+x1)/2)*(-.25 if t<2 else .05); end=r.uniform(.45,1.0) if q>n*.15 else 1.; st_=r.uniform(0,.10); ph=r.uniform(0,6.28); am=[3,5,8,26][t]*r.uniform(.4,1.3); fr=[1.2,1.8,2.2,5.5][t]*r.uniform(.8,1.2); b_=int(np.clip(r.normal(120,42),30,250)); w=r.choice([5,7,9] if t<3 else [6,8]); pts=[]
            for s_ in np.linspace(st_,end,26): pts.append((np.clip(u0+drift*s_+am*np.sin(ph+fr*6.28*s_)*(.25+s_),x0-6,x1+6),K*S-1-(.07+.92*s_)*K*S))
            for i in range(25):
                ww=max(1,int(w*(1-(i/25)**1.5*.9)*min(1,.45+i/6))); da.line([pts[i],pts[i+1]],fill=255,width=ww); dc.line([pts[i],pts[i+1]],fill=b_,width=ww)
    da.rectangle([0,K*S-int(.066*K*S),K*S,K*S],fill=0); dc.rectangle([0,K*S-int(.066*K*S),K*S,K*S],fill=30)
    for h_,(a,b_,n) in enumerate(((.02,.48,74),)):
        for q in range(n):
            u=a+(b_-a)*(q+.5)/n; l=(.036+.010*r.random())*(1 if h_==0 else .8); s_=.006*((u-a)/(b_-a)-.5)*2+r.normal(0,.0016); da.line([(u*K*S,K*S-.010*K*S),((u+s_*.4)*K*S,K*S-(.012+l*.5)*K*S),((u+s_)*K*S,K*S-(.012+l)*K*S)],fill=255,width=5 if h_==0 else 4)
    al=np.asarray(A.resize((S,S),Image.BOX)).astype(float)[::-1]/255; cc=np.asarray(C.resize((S,S),Image.BOX)).astype(float)[::-1]/255; cc=fill(cc,al>.3); v=np.arange(S)[:,None]/S; cc=cc*(.55+.6*ss(.05,.7,v)); save('hair_col',np.dstack([cc]*3)); save('hair_aux',np.dstack([al,0*al,0*al]))
    # -------------------------------------------------- tiling detail: pores and mesh weave
    q=512; r=np.random.default_rng(2); pts=[]; g=34; 
    for a in range(g):
        for b_ in range(g): pts.append(((a+r.uniform(.05,.95))/g,(b_+r.uniform(.05,.95))/g))
    pts=np.array(pts); tl=np.concatenate([pts+[a,b_] for a in(-1,0,1) for b_ in(-1,0,1)]); yy,xx=np.mgrid[0:q,0:q]/q; d,_=cKDTree(tl).query(np.stack([xx,yy],2).reshape(-1,2),k=2); d1,d2=d[:,0].reshape(q,q)*g,d[:,1].reshape(q,q)*g
    h=.9*np.clip(d2-d1,0,.55)-.75*np.exp(-(d1/.20)**2); h=gaussian_filter(h,1.1,mode='wrap'); gx,gy=[(np.roll(h,-1,a)-np.roll(h,1,a))*q/g*.055 for a in(1,0)]
    c=16; u,v=xx*c,yy*c*1.; off=(np.floor(v)%2)*.5; hh=np.hypot(((u+off)%1-.5),(v%1-.5)); w=-ss(.30,.20,hh)+.25*np.sin(xx*c*8*np.pi)*np.sin(yy*c*8*np.pi)*ss(.28,.36,hh); w=gaussian_filter(w,1.,mode='wrap'); wx,wy=[(np.roll(w,-1,a)-np.roll(w,1,a))*q/c*.055*.5 for a in(1,0)]
    save('detail_nrm',np.dstack([gx*.5+.5,gy*.5+.5,wx*.5+.5])); save('detail_aux',np.dstack([wy*.5+.5]*3)); print('kit done')
