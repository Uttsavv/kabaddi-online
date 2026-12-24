import os
LAB=os.environ['ATHLETE_LAB']; MHR=os.environ.get('MHR_DIR',LAB+'/mhr'); REPO=os.path.abspath(__file__).split('/super/')[0]
import numpy as np, scipy.sparse as sp
from reg import vnorm
from mh import *; from bones import *
from roster import IDS as BUILDN
REF='arjun'
def ss(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
class CM:
    """mesh whose vertices are fixed linear combinations of the source mesh vertices"""
    def __init__(s,F,C): s.F=np.asarray(F,int); s.C=sp.csr_matrix(C); s.lab=None
    @staticmethod
    def of(F,n): return CM(F,sp.eye(n,format='csr'))
    def compact(s):
        u,i=np.unique(s.F,return_inverse=True); return s._c(i.reshape(-1,3),s.C[u])
    def _c(s,F,C): m=CM(F,C); return m
    def split(s,f):
        """split along f=0, returns (mesh, per-face sign)"""
        f=np.where(np.abs(f)<1e-5,1e-5,f); F=s.F; n=s.C.shape[0]; e={}; rows=[]; out=[]; sg=[]
        def cut(a,b):
            k=(min(a,b),max(a,b))
            if k not in e:
                t=f[k[0]]/(f[k[0]]-f[k[1]]); e[k]=n+len(rows); rows.append((k[0],1-t,k[1],t))
            return e[k]
        pos=f[F]>0; c=pos.sum(1)
        for i in np.where((c==0)|(c==3))[0]: out.append(F[i]); sg.append(c[i]==3)
        for i in np.where((c==1)|(c==2))[0]:
            t=F[i]; p=pos[i]; lone=(c[i]==1); k=int(np.where(p==lone)[0][0]); a,b,d=t[k],t[(k+1)%3],t[(k+2)%3]; x,y=cut(a,b),cut(a,d)
            out+= [(a,x,y),(x,b,d),(x,d,y)]; sg+=[lone,not lone,not lone]
        if rows:
            r=np.array(rows); m=len(r); i=np.repeat(np.arange(m),2); S=sp.csr_matrix((r[:,[1,3]].ravel(),(i,r[:,[0,2]].astype(int).ravel())),shape=(m,n)); C=sp.vstack([s.C,S@s.C]).tocsr()
        else: C=s.C
        return CM(np.array(out),C),np.array(sg,bool)
    def subdiv(s):
        F=s.F; E=np.sort(np.concatenate([F[:,:2],F[:,1:],F[:,[2,0]]]),1); u,i=np.unique(E,axis=0,return_inverse=True); i=i.ravel(); n=s.C.shape[0]; m=len(F); a,b,c=F.T; ab,bc,ca=n+i[:m],n+i[m:2*m],n+i[2*m:]
        S=sp.csr_matrix((np.full(2*len(u),.5),(np.repeat(np.arange(len(u)),2),u.ravel())),shape=(len(u),n)); r=CM(np.concatenate([np.stack(t,1) for t in((a,ab,ca),(ab,b,bc),(ca,bc,c),(ab,bc,ca))]),sp.vstack([s.C,S@s.C]))
        if s.lab is not None: r.lab=np.tile(s.lab,4)
        return r
    def clip(s,f):
        m,g=s.split(f); m.F=m.F[g]; return m.compact()
def adj(F,n):
    e=np.concatenate([F[:,:2],F[:,1:],F[:,[2,0]]]); A=sp.coo_matrix((np.ones(len(e)),(e[:,0],e[:,1])),shape=(n,n)).tocsr(); return ((A+A.T)>0).astype(float)
def lap(F,n): A=adj(F,n); return sp.diags(1/np.maximum(np.asarray(A.sum(1)).ravel(),1))@A
def bedges(F):
    E=np.concatenate([F[:,:2],F[:,1:],F[:,[2,0]]]); k=np.sort(E,1); u,inv,ct=np.unique(k,axis=0,return_inverse=True,return_counts=True); return E[ct[inv.ravel()]==1]
def loops(F):
    nx={}; 
    for a,b in bedges(F): nx.setdefault(int(a),[]).append(int(b))
    out=[]
    while nx:
        s=next(iter(nx)); l=[s]; c=nx[s].pop(); 
        if not nx[s]: del nx[s]
        while c!=s:
            l.append(c); q=nx[c].pop(); 
            if not nx[c]: del nx[c]
            c=q
        out.append(np.array(l))
    return out
DROP=dict(clavL=(0,-4,-11),clavR=(0,4,11),upperArmL=(0,4,11),upperArmR=(0,-4,-11)) # collar bones as they lie with the arms down, which is where a player's arms are nearly all the time
def load_builds():
    from posetest import lbs,smoothW,solvepose
    B={}; WS=smoothW(np.load(LAB+'/out/weights.npz')['W'],lod(1)['faces'])
    for b in BUILDN:
        z=np.load(LAB+f'/out/body_{b}.npz'); J=np.stack([z['J'][JI[SRC[k]]] for k in BN]); p=solvepose(DROP,J)[1]; B[b]=dict(X=lbs(z['x'],WS,J,DROP),J=np.concatenate([p[k] for k in BN]),k=float(z['k']),hs=1.05)
    return B
