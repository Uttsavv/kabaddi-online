import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from geo import *
"""An indoor court shoe built round each player's own foot: gum outsole, thick midsole, upper with an open collar and throat, tongue and laces."""
SH=np.array([0,.02,.07,.14,.22,.30,.38,.46,.54,.62,.70,.78,.85,.91,.955,.985,1.]); K=len(SH)-1; N=2*K
RING=np.r_[SH,SH[-2:0:-1]]; SIDE=np.r_[np.ones(K+1),-np.ones(K-1)]; SIDE[0]=SIDE[K]=0
SOLE,WALL,UPPER,TONGUE,LACE,LINING=range(6)
I=np.interp
def shoe(X,J,sd):
    """vertices with, for each, place along the foot, height up its own piece and which piece and which side"""
    sg=1 if sd=='L' else -1; ft=J[BI['foot'+sd]]; k=ft[1]/.091; m=(X[:,1]<.135*k)&(X[:,0]*sg>0); P=X[m]*[sg,1,1]; low=P[P[:,1]<.05*k]; z0,z1=low[:,2].min()-.008,low[:,2].max()+.013; Ln=z1-z0; w=Ln/.285
    def across(z,y0,y1):
        q=P[(np.abs(P[:,2]-z)<.012)&(P[:,1]>y0*k)&(P[:,1]<y1*k),0]; return (q.min(),q.max()) if len(q)>3 else (np.nan,np.nan)
    def table(zs,y0,y1): a=np.array([across(z,y0,y1) for z in zs]); g=~np.isnan(a[:,0]); return np.stack([I(zs,zs[g],a[g,q]) for q in(0,1)],1)
    zs=z0+SH*Ln; a=table(zs,-1,.05); xc=a.mean(1); xc=np.convolve(np.pad(xc,3,'edge'),np.ones(7)/7,'valid')+I(SH,[0,.3,.6,.85,1.],[0,0,.001,-.001,-.005])
    hw=I(SH,[0,.02,.07,.14,.30,.46,.62,.74,.85,.91,.955,.985,1.],[0,.0185,.0295,.0335,.0335,.036,.0445,.0485,.0475,.0440,.0385,.0275,0])*w; need=np.where((SH>.1)&(SH<.88),np.maximum(xc-a[:,0],a[:,1]-xc)+.0015,0); hw=np.maximum(hw,np.minimum(need,hw*1.12))
    ix=np.r_[np.arange(K+1),np.arange(K-1,0,-1)]; cx,cz=xc[ix],zs[ix]; out=SIDE*hw[ix]; at=lambda f:np.stack([cx+out*f,cz],1)
    toe=ss(.86,1.,RING); heel=ss(.10,0,RING); mid=np.array([cx.mean(),z0+.5*Ln]); bot=I(RING,[0,.08,.70,.85,1.],[.007,.001,.0,.004,.017])*k; th=I(RING,[0,.15,.42,.70,.90,1.],[.034,.033,.025,.022,.021,.020])*k
    def outline(f,back=0): q=at(f); q[:,1]+=(toe-heel)*back; return q
    lay=lambda q,y:np.stack([q[:,0],np.broadcast_to(y,len(q)),q[:,1]],1)
    V=[];C=[];F=[];n=0
    def add(rows,comp,v,close=True,s=None):
        nonlocal n
        r=len(rows); c=len(rows[0]); V.append(np.concatenate(rows)); C.append(np.stack([np.tile(RING if s is None else s,r) if c==N or s is not None else np.zeros(r*c),np.repeat(v,c),np.full(r*c,comp),np.tile(SIDE,r) if c==N else np.zeros(r*c)],1)); i=np.arange(c if close else c-1); j=(i+1)%c
        for q in range(r-1): F.append(np.concatenate([np.stack([i,j,i+c],1),np.stack([j,j+c,i+c],1)])+n+q*c)
        n+=r*c
    # outsole and midsole
    add([lay(outline(.05,-.12),bot+.0005),lay(outline(.84,-.007),bot),lay(outline(.99,0),bot+.0018)],SOLE,[0,.5,1])
    add([lay(outline(.99,0),bot+.0018),lay(outline(1.022,.002),bot+.0070),lay(outline(1.038,.0035),bot+.0070+.45*(th-.007)),lay(outline(1.035,.003),bot+th-.0025),lay(outline(.985,-.0005),bot+th),lay(outline(.93,-.004),bot+th-.0015)],WALL,[0,.22,.55,.90,1.,1.05])
    # upper: each point of the outline climbs to its own point of the opening
    oz=z0+Ln*I(RING,[0,.07,.22,.38,.46,.62,.78,.91,1],[.030,.050,.165,.300,.365,.45,.54,.61,.655]); an=P[(P[:,1]>.066*k)&(P[:,1]<.098*k)]
    near=lambda z:np.abs(an[:,2]-z)<.014; ax=np.array([(lambda q:(q.min(),q.max()) if len(q)>2 else (np.nan,np.nan))(an[near(z),0]) for z in oz]); g=~np.isnan(ax[:,0]); xs=np.argsort(oz[g]); ax=np.stack([I(oz,oz[g][xs],ax[g][xs,q]) for q in(0,1)],1); ac=ax.mean(1)
    fit=np.maximum(ax[:,1]-ac,ac-ax[:,0])+.0045; slim=I(RING,[0,.02,.07,.14,.22,.30,.38,.44,.46,.62,.78,.91,1],[0,.35,.78,1,1,1,1,.7,0,0,0,0,0]); thr=I(RING,[0,.38,.46,.62,.78,.91,.97,1],[.0,.018,.0165,.0150,.0140,.0120,.007,0])*w
    ox=SIDE*np.where(slim>0,slim*fit+(1-slim)*thr,thr); ocx=np.where(RING<.42,ac,I(RING,[.42,.6,1],[ac[6],xc[9],xc[10]]))
    topf=lambda z:np.array([(lambda q:q.max() if len(q) else 0)(P[(np.abs(P[:,2]-v)<.010)&(np.abs(P[:,0]-I(v,zs,xc))<.016)&(P[:,1]<.115*k),1]) for v in np.atleast_1d(z)])
    oy=I(RING,[0,.02,.07,.14,.22,.30,.38,.46,.62,.78,1],[.132,.130,.124,.117,.114,.114,.112,.106,.086,.071,.060])*k; oy=np.where(RING>.44,np.maximum(I(RING,[.44,1],[0,0]),np.clip(topf(oz)+.0060,oy*.9,oy*1.12)),oy)
    O=np.stack([ocx+ox,oy,oz],1); p0=lay(outline(.955,-.003),bot+th-.0012); cy=I(RING,[0,.10,.22,.46,.70,.85,1.],[.070,.066,.060,.078,.079,.083,.083])*k; q=outline(I(RING,[0,.3,.6,1],[1.0,.99,.95,1.04]),I(0,[0,1],[0,0])); q[:,1]+=heel*.004-toe*.006; ctrl=lay(q,cy); us=np.array([0,.14,.30,.48,.66,.84,1.]); up=[((1-u)**2)*p0+2*u*(1-u)*ctrl+u*u*O for u in us]
    add(up,UPPER,us); nin=np.stack([ocx-O[:,0],0*oy,(z0+.30*Ln)-O[:,2]],1); nin/=np.linalg.norm(nin,axis=1,keepdims=True)+1e-9; collar=ss(.50,.40,RING)[:,None]; add([O,O+nin*.0035*collar+[0,.0012,0],O+nin*(.0130*collar+.002)+np.stack([0*oy,-.022*collar[:,0]-.004,0*oy],1)],LINING,[0,.3,1])
    # tongue
    ts=np.array([.70,.62,.54,.47,.41]); tz=z0+ts*Ln; ty=np.maximum.accumulate(np.maximum(topf(tz)+.0062,.052*k)); yy=np.array([ty[-1]+.012,ty[-1]+.026]); fr=np.array([P[(np.abs(P[:,1]-y)<.010*k),2].max() if (np.abs(P[:,1]-y)<.010*k).any() else tz[-1] for y in np.minimum(yy,.128*k)])+[.0085,.0105]; pz=np.r_[tz,np.minimum(fr,tz[-1])]; py=np.r_[ty,yy]; px=np.r_[I(ts,SH,xc),np.repeat(I(ts[-1],SH,xc),2)*.5+.5*ac[6]]; tw=np.array([.013,.0165,.0185,.020,.021,.0225,.021])*w; e=np.array([-1,-.55,0,.55,1.]); dn=.0050*np.abs(e)**2.2
    add([np.stack([px[i]+e*tw[i],py[i]-dn,pz[i]-dn*.6*(i>4)],1) for i in range(7)],TONGUE,np.linspace(0,1,7),False,e)
    # laces: a cross at every pair of eyelets, then a bow
    path=lambda q:np.array([I(q,np.linspace(0,1,5),c) for c in(px[:5],py[:5],pz[:5])])
    def ribbon(pts,wd,nn):
        pts=np.asarray(pts); d=np.gradient(pts,axis=0); s=np.cross(d,nn); s/=np.linalg.norm(s,axis=1,keepdims=True)+1e-9; add([pts-s*wd/2-np.asarray(nn)*.0006,pts+np.asarray(nn)*.0008,pts+s*wd/2-np.asarray(nn)*.0006],LACE,[0,.5,1],False,np.linspace(0,1,len(pts)))
    sl=path(.95)-path(.15); nn=np.cross(sl,[1,0,0]); nn/=np.linalg.norm(nn); nn*=np.sign(nn[1]); ew=lambda q:I(q,[0,1],[.0165,.0205])*w; rows=np.linspace(.16,.98,6)
    for a_,b_ in zip(rows[:-1],rows[1:]):
        for s in(1,-1): A=path(a_)+[s*ew(a_),0,0]; B_=path(b_)+[-s*ew(b_),0,0]; ribbon([A+nn*.0015,(A*.7+B_*.3)+nn*.0026,(A+B_)/2+nn*(.0030 if s>0 else .0042),(A*.3+B_*.7)+nn*.0026,B_+nn*.0006],.0056*w,nn)
    A=path(rows[0]); ribbon([A+[-ew(.16),0,0]+nn*.0015,A+nn*.0045,A+[ew(.16),0,0]+nn*.0015],.0056*w,nn); kn=path(.98)+nn*.0075
    for s in(1,-1):
        L=lambda x,y,z:kn+np.array([s*x*w,y,z]); ribbon([L(0,0,0),L(.014,.004,.004),L(.029,-.003,.006),L(.031,-.010,.012),L(.017,-.006,.014),L(.002,-.001,.004)],.0052*w,nn); ribbon([L(0,0,.001),L(.010,-.003,.010),L(.020,-.014,.019)],.0050*w,nn)
    V=np.concatenate(V); V[:,1]=np.maximum(V[:,1],0); return V*[sg,1,1],np.concatenate(C),np.concatenate(F)
def outward(V,C,F):
    """turns every piece the right way out"""
    F=F.copy(); c=V[F].mean(1); n=np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]]); comp=C[F[:,0],2]; mid=V.mean(0)
    for k in range(6):
        g=comp==k; d=n[g]@[0,-1.,0] if k==SOLE else (n[g]*(c[g]-[mid[0],.03,mid[2]])).sum(1) if k in(WALL,UPPER) else n[g]@[0,1.,.35] if k in(TONGUE,LACE) else -(n[g]*(c[g]-[mid[0],c[g][:,1].mean(),V[C[:,2]==LINING][:,2].mean()])).sum(1)
        if d.sum()<0: F[g]=F[g][:,::-1]
    return F
def labels(C,F):
    return C[F[:,0],2].astype(int)+6*((C[F,3].mean(1)<0)&np.isin(C[F[:,0],2],(WALL,UPPER,LINING)))
