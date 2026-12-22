import sys,time; sys.path.insert(0,__file__.rsplit('/',1)[0])
from mh import *
from scipy.spatial import cKDTree
import scipy.sparse as sp, scipy.sparse.linalg as sl
torch.set_num_threads(3)
def vnorm(v,f):
    n=np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]]); N=np.zeros_like(v)
    for j in range(3): np.add.at(N,f[:,j],n)
    return N/(np.linalg.norm(N,axis=1,keepdims=True)+1e-12)
def fam(L):
    W=np.zeros((len(L['base_shape']),127),np.float32); np.add.at(W,(np.arange(len(W))[:,None],L['skin_indices']),L['skin_weights'])
    def g(pred): return W[:,[i for i,n in enumerate(JN) if pred(n)]].sum(1)
    hand=g(lambda n:any(k in n for k in('wrist','thumb','index','middle','ring','pinky')) and 'twist' not in n)
    head=g(lambda n:any(k in n for k in('c_head','jaw','eye','tongue','teeth')))
    foot=g(lambda n:any(k in n for k in('_foot','talo','subt','transv','ball')))
    return W,hand,head,foot
def fit(name,iters=360):
    z=np.load(f'out/s_{name}.npz'); SV,SN=z['v'].astype(np.float64),z['n'].astype(np.float64)
    L3=lod(3); F3=L3['faces']; _,hand,head,foot=fam(L3); w=torch.tensor((1-hand)*(1-.85*head)*(1-.6*foot),dtype=torch.float32)
    m=model(3,True)
    tree=cKDTree(SV)
    free=[i for i in range(6,68)]+[139,140,141,142,143,146,147,148,149,150,151,152,153]
    lo,hi=np.full(204,-3.),np.full(204,3.)
    P=torch.zeros(204,requires_grad=True); I=torch.zeros(45,requires_grad=True); T=torch.zeros(3,requires_grad=True); s=torch.zeros(1,requires_grad=True); R=torch.zeros(1,requires_grad=True)
    mask=torch.zeros(204); mask[free]=1; idm=torch.zeros(45); idm[:20]=1
    opt=torch.optim.Adam([{'params':[P],'lr':.02},{'params':[I],'lr':.06},{'params':[T],'lr':.004},{'params':[s,R],'lr':.004}])
    rng=np.random.default_rng(0)
    for it in range(iters):
        if it==iters*2//3:
            for g in opt.param_groups: g['lr']*=.3
        p=(P*mask)[None]; v,_=m(( I*idm)[None],p,None); v=v[0]/100*torch.exp(s)
        c,sn=torch.cos(R),torch.sin(R); v=torch.stack([v[:,0],c*v[:,1]-sn*v[:,2],sn*v[:,1]+c*v[:,2]],1)+T
        vn=v.detach().numpy().astype(np.float64); N=vnorm(vn,F3)
        k=.03
        d,i=tree.query(np.hstack([vn]),k=1); ok=(SN[i]*N).sum(1)>.2
        tgt=torch.tensor(SV[i],dtype=torch.float32); tn=torch.tensor(SN[i],dtype=torch.float32); wt=w*torch.tensor(ok,dtype=torch.float32)
        r=v-tgt; e=((r*tn).sum(1)**2+.15*(r**2).sum(1)); l1=(wt*e/(e.detach()+k*k)).sum()/wt.sum()
        q=rng.integers(0,len(SV),5000); t2=cKDTree(np.hstack([vn,N*.05])); d2,j=t2.query(np.hstack([SV[q],SN[q]*.05])); r2=v[j]-torch.tensor(SV[q],dtype=torch.float32); e2=(r2**2).sum(1); w2=w[j]; l2=(w2*e2/(e2.detach()+k*k)).sum()/w2.sum()
        spine=(P[6:30]**2).sum()
        reg=.002*(P[6:68]**2).sum()+.004*spine+.06*(P[130:204]**2).sum()+.5*P[141]**2+.0015*(I**2).sum()
        # symmetry
        loss=l1+.7*l2+reg
        opt.zero_grad(); loss.backward(); opt.step()
        if it%60==0 or it==iters-1: print(name,it,'%.4f %.4f reg %.4f med mm %.1f s %.3f'%(l1,l2,reg,1000*np.median(d[(w.numpy()>.5)]),float(torch.exp(s))),flush=True)
    return (P*mask).detach().numpy(),(I*idm).detach().numpy(),T.detach().numpy(),float(torch.exp(s)),float(R)
def nonrigid(name,P,I,T,s,Rr):
    z=np.load(f'out/s_{name}.npz'); SV,SF,SN=z['v'].astype(np.float64),z['f'],z['n'].astype(np.float64); tree=cKDTree(SV)
    L=lod(1); F=L['faces']; W,hand,head,foot=fam(L); m=model(1,True)
    v,_=m(torch.tensor(I)[None].float(),torch.tensor(P)[None].float(),None); v0=v[0].numpy()/100*s
    R=np.array([[1,0,0],[0,np.cos(Rr),-np.sin(Rr)],[0,np.sin(Rr),np.cos(Rr)]]); v0=(v0@R.T+T).astype(np.float64)
    n=len(v0); e=np.concatenate([F[:,:2],F[:,1:],F[:,[2,0]]]); A=sp.coo_matrix((np.ones(len(e)),(e[:,0],e[:,1])),shape=(n,n)).tocsr(); A=((A+A.T)>0).astype(float); D=sp.diags(np.asarray(A.sum(1)).ravel()); Lp=sp.diags(1/np.asarray(A.sum(1)).ravel())@A-sp.eye(n)
    keep=np.clip(hand*1.5+np.clip(head*1.4,0,1)+foot*1.2,0,1)
    x=v0.copy(); LL=(Lp.T@Lp)
    for it,(al,dm) in enumerate([(400,.06),(200,.06),(100,.05),(40,.05),(20,.04),(8,.03),(4,.03),(2,.03),(1,.02),(.5,.02),(.25,.02),(.1,.015),(.04,.015)]):
        N=vnorm(x,F); d,i=tree.query(x,k=12)
        cs=np.einsum('nkj,nj->nk',SN[i],N); cost=d+(cs<.35)*1.+.01*(1-cs); b=cost.argmin(1); ii=i[np.arange(n),b]; dd=d[np.arange(n),b]; ok=(cs[np.arange(n),b]>.35)&(dd<dm)
        # tangent-plane projected target so detail does not slide
        off=((SV[ii]-x)*SN[ii]).sum(1,keepdims=True)*SN[ii]; tg=x+off
        w=ok*(1-keep); 
        M=sp.diags(w)+al*LL+sp.diags(keep*50+1e-6)
        rhs=w[:,None]*(tg-v0)
        lu=sl.splu(M.tocsc()); u=lu.solve(rhs); x=v0+u
        print(name,'nr',al,'mm %.2f ok %.2f'%(1000*np.abs(off[w>.5]).mean(),ok.mean()),flush=True)
    return x,v0,F
if __name__=='__main__':
    for name in sys.argv[1:]:
        t=time.time(); r=fit(name); x,v0,F=nonrigid(name,*r); np.savez(f'out/r_{name}.npz',x=x,v0=v0,P=r[0],I=r[1],T=r[2],s=r[3],R=r[4]); print(name,'t',time.time()-t); print({PN[i]:round(float(r[0][i]),2) for i in range(6,154) if abs(r[0][i])>.15})
