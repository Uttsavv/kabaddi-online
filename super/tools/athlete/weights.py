import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from mh import *; from bones import *; from tpose import solve; from reg import fam,vnorm; import json,os; from roster import IDS,BY; from muscles import MUSCLES,SIZE,drives,start
O_=LAB+'/out/'
from scipy.spatial.transform import Rotation as Rt
SB=BN; SI=BI; ALLB=BN+[m[0] for m in MUSCLES]
def smoothW(W,F,it=6,l=.5):
    import scipy.sparse as sp
    n=len(W); e=np.concatenate([F[:,:2],F[:,1:],F[:,[2,0]]]); A=sp.coo_matrix((np.ones(len(e)),(e[:,0],e[:,1])),shape=(n,n)).tocsr(); A=((A+A.T)>0).astype(float); A=sp.diags(1/np.asarray(A.sum(1)).ravel())@A
    for _ in range(it): W=(1-l)*W+l*(A@W)
    idx=np.argsort(-W,1)[:,4:]; W=W.copy(); np.put_along_axis(W,idx,0,1); return W/W.sum(1,keepdims=True)
def twist(q,ax):
    q=q.copy(); t=np.zeros_like(q); t[:,ax]=q[:,ax]; t[:,3]=q[:,3]; n=np.linalg.norm(t,axis=1,keepdims=True); t=np.where(n<1e-6,[0,0,0,1.],t/np.maximum(n,1e-6)); return Rt.from_quat(t)
def skinbones(G,p):
    """G: dict bone->Rotation (K,), p: dict bone->(K,3); returns R (K,B,3,3), pos (K,B,3)"""
    G=dict(G); p=dict(p)
    for S in 'LR':
        l=G['clav'+S].inv()*G['upperArm'+S]; G['upperTwist'+S]=G['upperArm'+S]*twist(l.as_quat(),0).inv()
        l=G['upperArm'+S].inv()*G['foreArm'+S]; fa=G['foreArm'+S]*twist(l.as_quat(),0).inv(); G['foreArm'+S]=fa
        l=fa.inv()*G['hand'+S]; G['foreTwist'+S]=fa*twist(l.as_quat(),0)
        l=G['hips'].inv()*G['thigh'+S]; G['thighTwist'+S]=G['thigh'+S]*twist(l.as_quat(),1).inv()
        for a,b in(('upperTwist','upperArm'),('foreTwist','foreArm'),('thighTwist','thigh')): p[a+S]=p[b+S]
    return np.stack([G[b].as_matrix() for b in SB],1),np.stack([p[b] for b in SB],1)
def roots(J): return np.concatenate([J,np.stack([J[BI[m[2]]] for m in MUSCLES])])
def flexed(R,t,C,PH=None,k=1.):
    """the palette with the muscle bones worked out, for a man k times the size the fit was made on"""
    PH=drives(R,SB) if PH is None else PH; Rm=[];tm=[]
    for i,(_,fr,j,*_) in enumerate(MUSCLES): M=np.einsum('kf,fij->kij',PH[i],C[i]); F_=R[:,BI[fr]]; Rm.append(F_@M[:,:,:3]); tm.append(t[:,BI[j]]+k*np.einsum('kij,kj->ki',F_,M[:,:,3]))
    return np.concatenate([R,np.stack(Rm,1)],1),np.concatenate([t,np.stack(tm,1)],1)
def prior(L,X,J):
    """MHR 127-joint weights mapped to the skin palette"""
    W,_,_,_=fam(L); n=len(W); O=np.zeros((n,len(SB)))
    mp={'root':[('hips',1)],'body_world':[('hips',1)],'c_spine0':[('hips',.6),('spine1',.4)],'c_spine1':[('spine1',1)],'c_spine2':[('spine2',1)],'c_spine3':[('chest',1)],'c_neck':[('neck',1)],'c_neck_twist0_proc':[('neck',1)],'c_neck_twist1_proc':[('neck',.6),('head',.4)],'c_jaw':[('jaw',1)],'c_teeth':[('jaw',1)],'c_jaw_null':[('jaw',1)]}
    for s,S in(('l_','L'),('r_','R')):
        for f,to in(('thumb','thumb'),('index','index'),('middle','fingers'),('ring','ring'),('pinky','little')):
            for k in('0','1','2','3','_null'): mp[s+f+k]=[('hand'+S if k=='0' else to+(k if k in '123' else '3')+S,1)]
        mp[s+'thumb0']=[('hand'+S,.5),('thumb1'+S,.5)]
        mp[s+'clavicle']=[('clav'+S,1)]; mp[s+'wrist']=[('hand'+S,1)]; mp[s+'wrist_twist']=[('foreTwist'+S,1)]
        for k in('foot','talocrural','subtalar','transversetarsal'): mp[s+k]=[('foot'+S,1)]
        mp[s+'ball']=[('toe'+S,1)]
    for j,nm in enumerate(JN):
        if W[:,j].max()==0: continue
        if nm in mp:
            for b,f in mp[nm]: O[:,SI[b]]+=f*W[:,j]; 
        elif '_uparm' in nm or '_lowarm' in nm or '_upleg' in nm or '_lowleg' in nm:
            S='L' if nm[0]=='l' else 'R'; k=nm[2:].split('_')[0]
            a,b=dict(uparm=('upperArm','foreArm'),lowarm=('foreArm','hand'),upleg=('thigh','calf'),lowleg=('calf','foot'))[k]
            pa,pb=J[BI[a+S]],J[BI[b+S]]; ax=0 if 'arm' in k else 1; t=np.clip((X[:,ax]-pa[ax])/(pb[ax]-pa[ax]),0,1)
            if k=='uparm': O[:,SI['upperTwist'+S]]+=W[:,j]*(1-t); O[:,SI['upperArm'+S]]+=W[:,j]*t
            if k=='upleg': O[:,SI['thighTwist'+S]]+=W[:,j]*(1-t); O[:,SI['thigh'+S]]+=W[:,j]*t
            if k=='lowarm': O[:,SI['foreTwist'+S]]+=W[:,j]*t; O[:,SI['foreArm'+S]]+=W[:,j]*(1-t)
            if k=='lowleg': O[:,SI['calf'+S]]+=W[:,j]
        else: O[:,SI['head']]+=W[:,j]
    return O/O.sum(1,keepdims=True)
def digits(W,L,X,J):
    """the hands of W shared out among the finger joints as the rig shares them"""
    O=prior(L,X,J); W=W.copy()
    for S in 'LR': c=[SI[b] for b in HAND[S]]; o=O[:,c]; o[o.sum(1)<1e-6,0]=1; W[:,c]=W[:,c].sum(1,keepdims=True)*o/o.sum(1,keepdims=True)
    np.put_along_axis(W,np.argsort(-W,1)[:,4:],0,1); return W/W.sum(1,keepdims=True)
def regrip():
    """python weights.py hands: bodies fitted before every finger had its joints get them without a new fit"""
    L=lod(1); z=dict(np.load(O_+'weights.npz')); had=[str(b) for b in z['SB']]; W=np.zeros((len(z['W']),len(ALLB))); W[:,[ALLB.index(b) for b in had]]=z['W']; J=np.load(O_+'body_arjun.npz')['J'][[JI[SRC[b]] for b in BN]]; z.update(W=digits(W,L,z['X'],J),J=J,SB=np.array(ALLB)); np.savez(O_+'weights.npz',**z)
    for b in IDS:
        q=dict(np.load(O_+f'body_{b}.npz')); full=q['J'][[JI[SRC[n]] for n in BN]]; n=len(q['joints']); full[:n]=q['joints']; q['joints']=full; np.savez(O_+f'body_{b}.npz',**q)
AIM={b:2. if b.startswith(('upperArm','thigh','chest','hips')) else 1. for b in BN if not any(k in b for k in('Twist','thumb','index','fingers','ring','little','jaw','toe'))}
def rotation(q):
    x,y,z,w=q.unbind(-1); return torch.stack([1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w),2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w),2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)],-1).reshape(*q.shape[:-1],3,3)
def follow(want,P0,iters=260):
    """MHR parameters that turn every joint the way the game turned it; want: bone -> Rotation (K,), measured from the pose P0"""
    m=model(4,False); free=[PI[n] for n in PN[:68] if 'flexible' not in n and '_t' not in n[-3:]]; K=len(want['hips']); base=P0.repeat(K,1); x=base[:,free].clone().requires_grad_(True); mk=torch.zeros(204,len(free)); mk[free,range(len(free))]=1
    lim={int(i):(float(a),float(b)) for i,a,b in zip(rig['limit_parameter_index'],rig['limit_min'],rig['limit_max'])}; lo=torch.tensor([lim.get(i,(-9.,9.))[0] for i in free]); hi=torch.tensor([lim.get(i,(-9.,9.))[1] for i in free])
    _,s0=m(torch.zeros(1,45),P0,None); names=list(AIM); at=[JI[SRC[b]] for b in names]; R0=rotation(s0[0,at,3:7]); to=torch.tensor(np.stack([want[b].as_matrix() for b in names],1),dtype=torch.float32)@R0; wt=torch.tensor([AIM[b] for b in names]); opt=torch.optim.Adam([x],lr=.06); hold=base*(1-mk.sum(1))
    for it in range(iters):
        if it==iters*2//3: opt.param_groups[0]['lr']=.015
        _,s=m(torch.zeros(K,45),hold+x@mk.T,None); e=((rotation(s[:,at,3:7])-to)**2).sum((2,3)); L_=(e*wt).sum()+.3*(torch.relu(lo-x)**2+torch.relu(x-hi)**2).sum()+.001*(x**2).sum(); opt.zero_grad(); L_.backward(); opt.step()
    e=np.degrees(2*np.arcsin(np.clip(np.sqrt(e.detach().numpy()/8),0,1))); print('turned to within',{b:round(float(np.median(v)),1) for b,v in zip(names,e.T)}); return (hold+x@mk.T).detach()
def girdle(chest,arm,sg):
    """how a collar bone goes with the arm: up as it rises past the ribs, back as it goes out or behind, forward as it reaches"""
    d=(chest.inv()*arm).apply([sg,0,0]); rise=np.degrees(np.arccos(np.clip(-d[:,1],-1,1))); s=lambda a,b,x:np.clip((x-a)/(b-a),0,1)**2*(3-2*np.clip((x-a)/(b-a),0,1)); up=22*s(30,150,rise); back=14*s(0,.8,-d[:,2])-14*s(.2,1,d[:,2])+8*s(60,150,rise)
    return Rt.from_euler('yz',np.stack([sg*back,sg*up],1),degrees=True)
def performance(K,rng):
    """turns of every joint in the world for K moments of play and for K reaches to the ends of what a body does"""
    z=json.load(open(LAB+'/poses.json')); act=np.array(z['acts']); pick=[]; kinds=sorted(set(act))
    while len(pick)<K: pick+=[int(rng.choice(np.flatnonzero(act==k))) for k in kinds]
    q=np.array([z['rot'][i] for i in pick[:K]]).reshape(K,-1,4); L_={b:Rt.from_quat(q[:,i]) if i<q.shape[1] else Rt.identity(K) for i,b in enumerate(BN)}; e=lambda s,*a:Rt.from_euler(s,np.stack(a,1),degrees=True); u=lambda a,b:rng.uniform(a,b,K)*(rng.random(K)<.85); M={b:Rt.identity(K) for b in BN}
    M['spine1']=e('xyz',u(-10,25),u(-15,15),u(-12,12)); M['spine2']=e('xyz',u(-10,25),u(-15,15),u(-12,12)); M['chest']=e('xyz',u(-8,12),u(-10,10),u(-8,8)); M['neck']=e('xyz',u(-20,20),u(-30,30),u(-15,15)); M['head']=e('xyz',u(-15,15),u(-25,25),u(-10,10))
    for S,sg in(('L',1),('R',-1)):
        M['upperArm'+S]=Rt.from_euler('zyx',np.stack([sg*rng.uniform(-85,75,K),-sg*rng.uniform(-35,105,K),rng.uniform(-60,60,K)],1),degrees=True); M['foreArm'+S]=e('yx',-sg*rng.uniform(0,140,K),0*u(0,1)); M['hand'+S]=e('xyz',u(-60,60),u(-20,20),u(-55,55))
        M['thigh'+S]=e('xzy',-rng.uniform(-18,115,K),sg*u(-8,50),sg*u(-25,35)); M['calf'+S]=e('x',rng.uniform(0,140,K)); M['foot'+S]=e('xyz',u(-25,40),u(-12,12),u(-12,12))
    A={b:Rt.from_quat(np.concatenate([L_[b].as_quat(),M[b].as_quat()])) for b in BN}; G={}
    for b,p in BONES:
        G[b]=A[b] if p is None else G[p]*A[b]
        if b[:-1]=='clav': arm=G[p]*A[b]*A['upperArm'+b[-1]]; r=girdle(G[p],arm,1 if b[-1]=='L' else -1); G[b]=G[p]*r; A['upperArm'+b[-1]]=G[b].inv()*arm
    return G
def truth(shape,P):
    """skin of the full rig, pose correctives and all, at parameters P, with the turn and place of every game bone"""
    m=model(1,True); C=m.character_torch; V=[];S_=[]
    with torch.no_grad():
        for a in range(0,len(P),20): jp=C.model_parameters_to_joint_parameters(torch.cat([P[a:a+20],torch.zeros(len(P[a:a+20]),117)],1)); s=C.joint_parameters_to_skeleton_state(jp); V.append((C.skin_points(skel_state=s,rest_vertex_positions=torch.tensor(shape,dtype=torch.float32)[None]+m.pose_correctives_model(jp))/100).numpy()); S_.append(s.numpy())
    return np.concatenate(V),np.concatenate(S_)
def carried(S_,s0):
    G={};p={}
    for b in BN: j=JI[SRC[b]]; G[b]=Rt.from_quat(S_[:,j,3:7])*Rt.from_quat(s0[j,3:7]).inv(); p[b]=S_[:,j,:3]/100
    return skinbones(G,p)
def settle(X,W,R,t,JS,V,mu=.02):
    """the rest shape that lands closest to the true skin over all poses"""
    out=X.copy(); K=len(R); b0=t-np.einsum('kbij,bj->kbi',R,JS)
    for a in range(0,len(X),1500):
        w=W[a:a+1500]; A=np.einsum('nb,kbij->nkij',w,R,optimize=True); b=np.einsum('nb,kbi->nki',w,b0,optimize=True); d=V[:,a:a+1500].transpose(1,0,2)-b; H=np.einsum('nkij,nkil->njl',A,A)/K+mu*np.eye(3); g=np.einsum('nkij,nki->nj',A,d)/K+mu*X[a:a+1500]; out[a:a+1500]=np.linalg.solve(H,g[...,None])[...,0]
    return out
def nn(H,g,mask,w,it=400):
    Lc=np.abs(H).sum(2).max(1)+1e-9; y=w.copy(); tt=1.
    for _ in range(it):
        gr=np.einsum('nij,nj->ni',H,y)-g; z=np.where(mask,y-gr/Lc[:,None],-1e9)
        u=-np.sort(-z,1); cs=np.cumsum(u,1)-1; idx=np.arange(1,z.shape[1]+1); c=(u-cs/idx>0).sum(1); th=cs[np.arange(len(z)),c-1]/c; wn=np.maximum(z-th[:,None],0) # onto the simplex
        t2=(1+np.sqrt(1+4*tt*tt))/2; y=wn+(tt-1)/t2*(wn-w); w=wn; tt=t2
    return w
def error(X,W,R,t,JS,V):
    b0=t-np.einsum('kbij,bj->kbi',R,JS); return np.linalg.norm(np.einsum('nb,kbij,nj->kni',W,R,X,optimize=True)+np.einsum('nb,kbi->kni',W,b0,optimize=True)-V,axis=2)
if __name__=='__main__' and 'hands' in sys.argv: regrip()
elif __name__=='__main__':
    L=lod(1); F=L['faces']; rng=np.random.default_rng(3); z=np.load(O_+'body_arjun.npz'); k=float(z['k']); P0=torch.tensor(z['P2']); X=z['x']; J0=z['J']; J=J0[[JI[SRC[b]] for b in BN]]; shape=z['shape']; K=140
    cache=O_+'played.npy'
    if not os.path.exists(cache): np.save(cache,follow(performance(K,rng),P0).numpy())
    PS=torch.tensor(np.load(cache)); V,S_=truth(shape,PS); _,s0=truth(shape,P0); s0=s0[0]; R,t=carried(S_,s0); V=V*k; t=t*k; lift=J0[0]-s0[0,:3]/100*k; assert np.abs(J0-s0[:,:3]/100*k-lift).max()<1e-3
    N0_=len(SB); B=len(ALLB); n=len(X); O=np.concatenate([prior(L,X,J),np.zeros((n,len(MUSCLES)))],1); cand=O>1e-3; ov=np.zeros(n); test=np.arange(len(R))%5==0; f_=~test; at={b:i for i,b in enumerate(ALLB)}
    PH=drives(R,SB); C=[]; near=np.zeros((n,len(MUSCLES)))
    for i,(nme,fr,j,dr,tw,share,rad) in enumerate(MUSCLES):
        side=X[:,0]*(1 if nme[-1]=='L' else -1)>-.02; r=np.linalg.norm(X-J[BI[j]],axis=1); C.append(start(PH[i],share,np.einsum('kji,kjl->kil',R[:,at[fr]],R[:,at[dr]]))); m_=side&(r<rad)&(X[:,1]<J[BI['neck'],1]+.03)&((O[:,[at[b] for b in {fr,dr,j,tw}]].sum(1)>.02)|(('shoulder' in nme)&(O[:,[SI['spine2'],SI['clav'+nme[-1]]]].sum(1)>.02))); cand[m_,N0_+i]=True; near[:,i]=m_*max(rad,.01)*(1-r/rad).clip(0)
    full=lambda R,t,PH:flexed(R,t,C,PH); JA=roots(J); W=O.copy(); g_=np.clip(near.sum(1)*6,0,.6); W[:,N0_:]=near/np.maximum(near.sum(1,keepdims=True),1e-9)*g_[:,None]; W[:,:N0_]*=1-g_[:,None]; Y=X.copy(); Vf=V[f_]; Kf=int(f_.sum())
    d=lambda b,r:np.linalg.norm(X-J[BI[b]],axis=1)<r; zones=dict(shoulder=d('upperArmL',.13),armpit=d('upperArmL',.13)&(X[:,1]<J[BI['upperArmL'],1]-.03),elbow=d('foreArmL',.08),hip=d('thighL',.16),knee=d('calfL',.1),wrist=d('handL',.05),trunk=(np.abs(X[:,0])<.12)&(X[:,1]>J[0,1])&(X[:,1]<J[BI['neck'],1]-.1),neck=d('neck',.09)); played=np.arange(len(R))%(2*K)<K
    def fit_muscles():
        for sweep in range(2):
            for r in {m_[0][:-2]+m_[0][-1] for m_ in MUSCLES}:
                ids=[i for i,m_ in enumerate(MUSCLES) if m_[0][:-2]+m_[0][-1]==r]; v=np.flatnonzero(W[:,[N0_+i for i in ids]].sum(1)>.01); _,fr,j,*_=MUSCLES[ids[0]]; R_,t_=full(R,t,PH); R_,t_=R_[f_],t_[f_]; Wo=W[v].copy(); Wo[:,[N0_+i for i in ids]]=0
                part=np.einsum('nb,kbij,nj->kni',Wo,R_,Y[v],optimize=True)+np.einsum('nb,kbi->kni',Wo,t_-np.einsum('kbij,bj->kbi',R_,JA),optimize=True); mass=W[v][:,[N0_+i for i in ids]]; res=Vf[:,v]-part-mass.sum(1)[None,:,None]*t_[:,at[j]][:,None]; res=np.einsum('kji,knj->kni',R_[:,at[fr]],res)
                h=np.concatenate([Y[v]-J[BI[j]],np.ones((len(v),1))],1); A=(mass[:,:,None]*h[:,None]).reshape(len(v),-1); P=PH[ids[0]][f_]; AA=A.T@A; PP=P.T@P/Kf; old=np.stack([C[i] for i in ids]).transpose(0,3,1,2).reshape(-1,SIZE,3)
                q=A.shape[1]; big=np.kron(AA,PP); ridge=np.kron(np.diag(np.tile([.012,.012,.012,1.],len(ids))),np.eye(SIZE))*len(v)*.002; rhs=np.einsum('nq,kf,kni->qfi',A,P/Kf,res,optimize=True).reshape(q*SIZE,3)+ridge@old.reshape(q*SIZE,3); new=np.linalg.solve(big+ridge,rhs).reshape(len(ids),4,SIZE,3)
                for e,i in enumerate(ids): C[i]=new[e].transpose(1,2,0)
    def say(nm,Y,W):
        R_,t_=full(R,t,PH)
        for k_,m in(('play',test&played),('reach',test&~played)): e=error(Y,W,R_[m],t_[m],JA,V[m]); print(nm,k_,'mm rms %.2f'%(1000*np.sqrt((e**2).mean())),'p99 %.1f'%(1000*np.quantile(e,.99)),{q:round(float(1000*np.sqrt((e[:,m_]**2).mean())),1) for q,m_ in zones.items()},flush=True)
    Y=settle(X,W,*[q[f_] for q in full(R,t,PH)],JA,Vf); say('start',Y,W)
    for turn in range(7):
        fit_muscles() if turn else [fit_muscles() for _ in range(2)]; R_,t_=full(R,t,PH); Rf,tf=R_[f_],t_[f_]; Y=settle(X,W,Rf,tf,JA,Vf); Wn=np.zeros((n,B)); lam=.0001
        for a in range(0,n,1500):
            sl_=slice(a,min(a+1500,n)); D=np.einsum('kbij,nbj->nkbi',Rf,Y[sl_][:,None]-JA[None],optimize=True)+tf[None]; A=D-Vf[:,sl_].transpose(1,0,2)[:,:,None]; H=np.einsum('nkbi,nkci->nbc',A,A,optimize=True)/Kf
            H2=H+lam*np.eye(B); g=lam*O[sl_]; w=nn(H2,g,cand[sl_],W[sl_].copy(),150); top=np.argsort(-w,1)[:,:4]; mk=np.zeros_like(w,bool); np.put_along_axis(mk,top,True,1); mk&=cand[sl_]; w0=np.where(mk,w,0); w0/=w0.sum(1,keepdims=True); Wn[sl_]=nn(H2,g,mk,w0,100)
        W=digits(smoothW(Wn,F,2),L,X,J); Y=settle(X,W,Rf,tf,JA,Vf); say(f'turn {turn}',Y,W)
        if turn==1: off=np.sqrt((error(Y,W,*full(R,t,PH),JA,V)**2).mean(1)); ok=off<2.2*np.median(off); print('poses the rig could not follow',int((~ok).sum())); f_&=ok; test&=ok; Vf=V[f_]; Kf=int(f_.sum())
    C=np.stack(C); np.savez(O_+'weights.npz',W=W,X=Y,J=J,SB=np.array(ALLB),C=C); print('used',{b:round(float(W[:,at[b]].sum()),1) for b in ALLB[len(BN):]})
    every=np.flatnonzero(f_)[::2]
    for b in IDS:
        z=dict(np.load(O_+f'body_{b}.npz')); P=PS[every].clone(); P[:,136:]=torch.tensor(z['P2'])[0,136:]; k=float(z['k']); V,S_=truth(z['shape'],P); _,s0=truth(z['shape'],torch.tensor(z['P2'])); J=z['J'][[JI[SRC[q]] for q in BN]]; R,t=carried(S_,s0[0]); size=BY[b]['height']/BY['arjun']['height']; R,t=flexed(R,t*k,C,None,size); z['worn']=settle(z['x'],W,R,t,roots(J),V*k); print(b,'mm rms %.1f'%(1000*np.sqrt((error(z['worn'],W,R,t,roots(J),V*k)**2).mean())),flush=True); np.savez(O_+f'body_{b}.npz',**z)
