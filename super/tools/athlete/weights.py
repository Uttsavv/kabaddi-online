import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from mh import *; from bones import *; from tpose import solve; from reg import fam,vnorm; from bodies import lbsmats
from scipy.spatial.transform import Rotation as Rt
HELP=[('shoulderHL','clavL','upperTwistL','upperArmL'),('elbowHL','upperArmL','foreArmL','foreArmL'),('hipHL','hips','thighTwistL','thighL'),('kneeHL','thighL','calfL','calfL')]
HELP+=[tuple(x if x=='hips' else x[:-1]+'R' for x in h) for h in HELP]
SB=BN+[h[0] for h in HELP]; SI={b:i for i,b in enumerate(SB)}
def twist(q,ax):
    q=q.copy(); t=np.zeros_like(q); t[:,ax]=q[:,ax]; t[:,3]=q[:,3]; n=np.linalg.norm(t,axis=1,keepdims=True); t=np.where(n<1e-6,[0,0,0,1.],t/np.maximum(n,1e-6)); return Rt.from_quat(t)
def half(A,B):
    d=(A.inv()*B).as_rotvec(); return A*Rt.from_rotvec(d*.5)
def skinbones(G,p):
    """G: dict bone->Rotation (K,), p: dict bone->(K,3); returns R (K,49,3,3), pos (K,49,3)"""
    G=dict(G); p=dict(p)
    for S in 'LR':
        l=G['clav'+S].inv()*G['upperArm'+S]; G['upperTwist'+S]=G['upperArm'+S]*twist(l.as_quat(),0).inv()
        l=G['upperArm'+S].inv()*G['foreArm'+S]; fa=G['foreArm'+S]*twist(l.as_quat(),0).inv(); G['foreArm'+S]=fa
        l=fa.inv()*G['hand'+S]; G['foreTwist'+S]=fa*twist(l.as_quat(),0)
        l=G['hips'].inv()*G['thigh'+S]; G['thighTwist'+S]=G['thigh'+S]*twist(l.as_quat(),1).inv()
        for a,b in(('upperTwist','upperArm'),('foreTwist','foreArm'),('thighTwist','thigh')): p[a+S]=p[b+S]
    for n,a,b,j in HELP: G[n]=half(G[a],G[b]); p[n]=p[j]
    return np.stack([G[b].as_matrix() for b in SB],1),np.stack([p[b] for b in SB],1)
def prior(L,X,J):
    """MHR 127-joint weights mapped to the skin palette"""
    W,_,_,_=fam(L); n=len(W); O=np.zeros((n,len(SB)))
    mp={'root':[('hips',1)],'body_world':[('hips',1)],'c_spine0':[('hips',.6),('spine1',.4)],'c_spine1':[('spine1',1)],'c_spine2':[('spine2',1)],'c_spine3':[('chest',1)],'c_neck':[('neck',1)],'c_neck_twist0_proc':[('neck',1)],'c_neck_twist1_proc':[('neck',.6),('head',.4)],'c_jaw':[('jaw',1)],'c_teeth':[('jaw',1)],'c_jaw_null':[('jaw',1)]}
    for s,S in(('l_','L'),('r_','R')):
        for f,tn,to in(('index','index1','index2'),('middle','fingers1','fingers2'),('ring','fingers1','fingers2'),('pinky','fingers1','fingers2')):
            for k in('0','1','2','3','_null'): mp[s+f+k]=[(({'0':'hand','1':tn}).get(k,to)+S,1)]
        mp[s+'thumb0']=[('hand'+S,.6),('thumb1'+S,.4)]; mp[s+'thumb1']=[('thumb1'+S,1)]; mp[s+'thumb2']=mp[s+'thumb3']=mp[s+'thumb_null']=[('thumb2'+S,1)]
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
def samples(K,rng):
    P=torch.zeros(K,204); lim={int(i):(float(a),float(b)) for i,a,b in zip(rig['limit_parameter_index'],rig['limit_min'],rig['limit_max']) if i<68}
    for i,(a,b) in lim.items():
        if 'flexible' in PN[i] or b==a: continue
        sc=.45 if 'lowleg_twist' in PN[i] or 'foot_lean' in PN[i] else (.6 if 'spine' in PN[i] else .85)
        P[:,i]=torch.tensor(rng.uniform(a*sc,b*sc,K)*(rng.random(K)<.75),dtype=torch.float32)
    return P
if __name__=='__main__':
    L=lod(1); F=L['faces']; m=model(1,True); rng=np.random.default_rng(3)
    PT,_=solve(torch.zeros(1,204)); K=220; PS=samples(K,rng); 
    v0,s0=m(torch.zeros(1,45),PT,None); X=v0[0].detach().numpy()/100; J0=s0[0,:,:3].numpy()/100; Q0=Rt.from_quat(s0[0,:,3:7].numpy())
    J=np.stack([J0[JI[SRC[b]]] for b in BN]); O=prior(L,X,J)
    Vs=[];G={b:[] for b in BN};p={b:[] for b in BN}
    for a in range(0,K,20):
        with torch.no_grad(): v,s=m(torch.zeros(1,45),PS[a:a+20],None)
        Vs.append(v.numpy()/100); s=s.numpy()
        for b in BN: j=JI[SRC[b]]; G[b].append(s[:,j,3:7]); p[b].append(s[:,j,:3]/100)
    V=np.concatenate(Vs)
    for b in BN: G[b]=Rt.from_quat(np.concatenate(G[b]))*Q0[JI[SRC[b]]].inv(); p[b]=np.concatenate(p[b])
    R,t=skinbones(G,p); JS=np.concatenate([J,np.stack([J[BI[h[3]]] for h in HELP])])
    def apply(W): # W n x B
        return np.einsum('kbij,nbj->knbi',R,X[:,None]-JS[None],optimize=True)
    n=len(X); B=len(SB); err0=[];
    # candidates: geodesically near prior + helpers next to them
    cand=O>1e-3
    for nme,a,b,j in HELP:
        near=np.linalg.norm(X-J[BI[j]],axis=1)<(.24 if 'hip' in nme or 'shoulder' in nme else .16); fam_=(O[:,SI[a]]+O[:,SI[b]]+O[:,SI[j]])>.02
        g=near&fam_; cand[g,SI[nme]]=True; cand[g,SI[a]]=True; cand[g,SI[b]]=True
        O[g,SI[nme]]+=0
    # smooth prior: give helpers their share where both sides overlap
    for nme,a,b,j in HELP:
        ov=2*np.minimum(O[:,SI[a]],O[:,SI[b]])*cand[:,SI[nme]]; O[:,SI[a]]-=ov*.4; O[:,SI[b]]-=ov*.4; O[:,SI[nme]]+=ov*.8
    Wf=np.zeros((n,B)); chunk=1500; lam=.0004
    face=X[:,1]>J[BI['head'],1]+.0
    def nn(H,g,mask,w,it=400):
        Lc=np.abs(H).sum(2).max(1)+1e-9; y=w.copy(); tt=1.
        for _ in range(it):
            gr=np.einsum('nij,nj->ni',H,y)-g; z=np.where(mask,y-gr/Lc[:,None],-1e9)
            # simplex projection
            u=-np.sort(-z,1); cs=np.cumsum(u,1)-1; idx=np.arange(1,z.shape[1]+1); c=(u-cs/idx>0).sum(1); th=cs[np.arange(len(z)),c-1]/c; wn=np.maximum(z-th[:,None],0)
            t2=(1+np.sqrt(1+4*tt*tt))/2; y=wn+(tt-1)/t2*(wn-w); w=wn; tt=t2
        return w
    for a in range(0,n,chunk):
        sl_=slice(a,min(a+chunk,n)); Xc=X[sl_]; D=np.einsum('kbij,nbj->nkbi',R,Xc[:,None]-JS[None],optimize=True)+t[None]
        A=D-V[:,sl_].transpose(1,0,2)[:,:,None]; H=np.einsum('nkbi,nkci->nbc',A,A,optimize=True)/K
        l=lam*np.ones(len(Xc)); H2=H+l[:,None,None]*np.eye(B); g=l[:,None]*O[sl_]
        w=nn(H2,g,cand[sl_],O[sl_].copy()); top=np.argsort(-w,1)[:,:4]; mk=np.zeros_like(w,bool); np.put_along_axis(mk,top,True,1); mk&=cand[sl_]
        w0=np.where(mk,w,0); w0/=w0.sum(1,keepdims=True); w=nn(H2,g,mk,w0,200); Wf[sl_]=w
        print(a,'rms mm', 1000*np.sqrt(np.einsum('nb,nbc,nc->n',w,H,w).mean()),'prior',1000*np.sqrt(np.einsum('nb,nbc,nc->n',O[sl_],H,O[sl_]).mean()),flush=True)
    np.savez('out/weights.npz',W=Wf,X=X,J=J,SB=np.array(SB)); print('used helpers',{b:round(float(Wf[:,SI[b]].sum()),1) for b in SB[41:]})
