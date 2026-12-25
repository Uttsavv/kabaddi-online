import os
import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from photo import *; import pickle,json,subprocess
"""Barbered hair: the cut is a solid volume measured off the portrait, and thin shells over it carry the ends of the hair, leaning the way it is combed and thinning out toward the clipped edges."""
nz=lambda v:v/(np.linalg.norm(v,axis=-1,keepdims=True)+1e-9); F0=lod(1)['faces']; TILE=.05
def comb(cut,P):
    """direction of the hair at points of the rest head"""
    d=P-C; x=d[:,0]/.075; u=np.clip((.09-d[:,2])/.19,0,1)[:,None]; one=np.ones((len(P),1)); v=lambda *a:one*np.array(a,float); out=np.stack([np.sign(x),0*x,0*x],1)
    top=dict(quiff=v(.25,.3,-1),fringe=v(.35,-.3,1)*(1-u)+v(.1,-.6,-1)*u,ridge=v(0,.5,-.8)-out*.6,part=np.where((x>-.38)[:,None],v(1,-.1,-.35),v(-1,-.4,-.3)),curls=v(.2,-.2,.9)*(1-u)+v(0,-.7,-.8)*u,brush=v(.1,.5,.8),sweep=v(.9,.1,-.75),crop=v(.15,.1,1)*(1-u)+v(0,-.6,-.8)*u,spikes=v(.2,.8,.3),wave=v(.8,.1,-.65),flat=v(0,.6,.5),fade=v(.35,.2,.9)*(1-u)+v(0,-.6,-.8)*u,buzz=v(0,-.2,.8)*(1-u)+v(0,-.8,-.5)*u,shaved=v(0,0,1))[cut]
    side=ss(.55,.95,np.abs(x))[:,None]; back=ss(-.03,-.08,d[:,2])[:,None]*ss(.09,.03,d[:,1])[:,None]; side=np.maximum(side,back); return nz(nz(top)*(1-side)+v(0,-1,-.30)*side)
POLE=dict(part=(-1,.25,.1),sweep=(-1,.2,.5),wave=(-1,.2,.5),quiff=(-.2,.0,1),ridge=(0,.0,1))
def strands_uv(cut,P,F):
    """tiles laid along the comb: v runs away from the point the hair is combed from, u goes round it. Returns corners split where u wraps"""
    pole=nz(np.array(POLE.get(cut,(.12,.95,-.30)))); a=nz(np.cross(pole,[.3,.1,.9])); b=np.cross(pole,a); d=nz(P-C); th=np.arccos(np.clip(d@pole,-1,1)); ph=np.arctan2(d@b,d@a)/(2*np.pi)+.5; n=round(2*np.pi*.085/TILE); uv=np.stack([ph*n,th*.1/TILE],1)
    f=F.ravel(); c=uv[f].reshape(-1,3,2); wrap=np.ptp(c[...,0],1)>n/2; c[...,0]+=n*(wrap[:,None]&(c[...,0]<n/2)); key_,ix,inv=np.unique(np.c_[f,np.round(c.reshape(-1,2)[:,0]*4)],axis=0,return_index=True,return_inverse=True); return f[ix],c.reshape(-1,2)[ix],inv.reshape(-1,3)
def thin(P,F,att,most):
    """drops triangles where the patch is even"""
    if len(F)<=most: return F
    W=O+'lod/'; os.makedirs(W,exist_ok=True); att=np.asarray(att,np.float32); P.astype(np.float32).tofile(W+'hair.pos'); att.tofile(W+'hair.att'); F.astype(np.uint32).tofile(W+'hair.idx'); np.zeros(len(P),np.uint8).tofile(W+'hair.lock'); os.makedirs(W+'hair',exist_ok=True)
    for q in('pos','att','idx','lock'): os.replace(W+'hair.'+q,W+'hair/hair.'+q)
    json.dump([dict(n='hair',targets=[most],w=[.02]*att.shape[1],flags=[])],open(W+'hair/jobs.json','w')); subprocess.run(['node',__file__.rsplit('/',1)[0]+'/lod.mjs',W+'hair'],check=True,capture_output=True); return np.fromfile(W+'hair/hair.out0',np.uint32).reshape(-1,3).astype(int)
def shells(P,F,d,length,lift,dens,uv,src,levels,flex):
    """one copy of the patch for each level: P root on the solid, d comb direction, length in metres"""
    N=vnorm(P,F); t=nz(d-N*(d*N).sum(1,keepdims=True)); n=len(P); q=dict(V=[],n=[],t=[],uv=[],flex=[],src=[],thr=[],F=[]); R=nz(P-C)
    for i,s in enumerate(levels):
        q['V'].append(P+(N*(lift*s)[:,None] if np.ndim(lift) else N*lift*s)*length[:,None]+t*(length*(s**1.4)*.8)[:,None]+N*.0003); q['n'].append(nz(N*.6+R*.4)); q['t'].append(nz(t+N*.25)); q['uv'].append(uv/16); q['flex'].append(flex*s); q['src'].append(src); q['thr'].append(1-(1-s)*dens); q['F'].append(F+i*n)
    return {k:np.concatenate(v) for k,v in q.items()}
def patch(P,use):
    F=F0[use[F0].any(1)]; u,i=np.unique(F,return_inverse=True); return u,i.reshape(-1,3)
def grow(p,Y,far):
    cut=p.p['cut']; X=p.rest; rg=p.region(X); d=X-C; out=[]
    if cut!='shaved':
        _,L,lift,keep=CUT[cut]; side=np.clip(ss(.55,.95,np.abs(d[:,0])/.075)+ss(.0,-.08,d[:,2])*ss(.08,.01,d[:,1]),0,1); low=ss(.075,-.045,d[:,1])*side; length=L/1000*(1-(1-keep)*side)*(1-.55*low)*ss(-3,10,rg); ear=ss(.0725,.0755,np.abs(X[:,0]))*ss(1.640,1.632,X[:,1])*ss(.095,.085,X[:,2]); dens=np.clip(ss(-3.5,8+16*low,rg)*(1-.45*low),0,1)*(1-ear)*np.maximum(ss(1.606,1.626,X[:,1]),ss(.03,.01,X[:,2])); use=(rg>-3)&(X[:,1]>1.56)&(dens>.02); u,F=patch(X,use)
        f,uv,Fs=strands_uv(cut,X[u],F); u=u[f]; Fs=thin(Y[u],Fs,np.c_[dens[u],length[u]*100,uv*.1],330 if far else 900); out.append(shells(Y[u],Fs,comb(cut,X[u]),length[u],lift,dens[u],uv,u,(.10,.50) if far else (.04,.20,.38,.56,.74,.92),np.minimum(1,length[u]/.007)*.5))
    k=BEARD.get(p.p['beard'],0)
    if k>.0020:
        w=p.beard(X); A=lap(F0,len(X))
        for _ in range(3): w=.5*w+.5*(A@w)
        w=w*np.maximum(ss(1.580,1.560,X[:,1]),ss(.052,.040,np.abs(X[:,0]))); L=np.clip(k*.45,.0009,.0018); dens=ss(.30,.85,w)*.88; u,F=patch(X,(w>.42)&(X[:,2]>.02)); Q=X[u]; flow=np.stack([-Q[:,0]*4,-np.ones(len(Q)),.25+0*Q[:,0]],1); mo=(np.abs(Q[:,1]-1.572)<.012)&(np.abs(Q[:,0])<.035); flow[mo]=np.stack([np.sign(Q[mo,0])*.9,-.7+0*Q[mo,0],.1+0*Q[mo,0]],1)
        uv=np.stack([np.arctan2(Q[:,0],Q[:,2])*.085/TILE*4+8,(1.75-Q[:,1])/TILE*3.6],1); F=thin(Y[u],F,np.c_[dens[u],w[u]],150 if far else 480); out.append(shells(Y[u],F,nz(flow),np.full(len(u),L)*(.1+.9*ss(.4,.95,w[u])),.35,dens[u]*.9,uv,u,(.15,) if far else (.05,.28,.52,.78),np.zeros(len(u))))
    n=0
    for q in out: q['F']=q['F']+n; n+=len(q['V'])
    if not out: return None
    h={k:np.concatenate([q[k] for q in out]) for k in out[0]}; u,i=np.unique(h['F'],return_inverse=True); return {k:i.reshape(-1,3) if k=='F' else v[u] for k,v in h.items()}
if __name__=='__main__':
    D=pickle.load(open(O+'parts0.pkl','rb')); B=load_builds(); sk=D['parts'][0]; sv=np.load(O+'t2v.npy')[sk['src']]; out={}
    for b in BUILDN:
        p=Photo(b); Y,t=p.shell(); X=B[b]['X']; c,R,m=place(p,X); G=X+((Y-p.rest)*c)@R.T; N=vnorm(G,F0); w=ss(.0002,.0015,t)[:,None]; A=lap(F0,len(X))
        for _ in range(2): w=np.maximum(w,.6*(A@w))
        N=N*w+vnorm(X,F0)*(1-w); N/=np.linalg.norm(N,axis=1,keepdims=True); sk['pos'][b]=sk['pos'][b]+(G-X)[sv]; sk['nrm'][b]=N[sv]
        for l in(0,1):
            h=grow(p,Y,l==1); h['V']=c*h['V']@R.T+m+(X-c*p.rest@R.T-m)[h['src']]; h['n']=h['n']@R.T; h['t']=h['t']@R.T; out[b,l]=h
        print(b,p.p['cut'],p.p['beard'],'hair mm',round(1000*t.max()),'tris',len(out[b,0]['F']),len(out[b,1]['F']),flush=True); np.savez(O+f'shell_{b}.npz',Y=Y,t=t,c=c,R=R,m=m)
    pickle.dump(out,open(O+'hair.pkl','wb')); pickle.dump(D,open(O+'parts.pkl','wb'))
