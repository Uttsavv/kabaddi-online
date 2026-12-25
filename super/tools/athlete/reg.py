import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from mh import *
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
