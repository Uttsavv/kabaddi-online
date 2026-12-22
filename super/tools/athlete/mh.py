import os
LAB=os.environ['ATHLETE_LAB']; MHR=os.environ.get('MHR_DIR',LAB+'/mhr'); REPO=os.path.abspath(__file__).split('/super/')[0]
import numpy as np, torch, os
A=MHR+'/assets'
_m={}
def model(lod=1,corr=True):
    from mhr import MHR
    if (lod,corr) not in _m: _m[lod,corr]=MHR.from_files(folder=A,device='cpu',lod=lod,wants_pose_correctives=corr)
    return _m[lod,corr]
rig=np.load(A+'/rig.npz'); PN=[str(x) for x in rig['parameter_names']]; PI={n:i for i,n in enumerate(PN)}
JN=[str(x) for x in rig['joint_names']]; JI={n:i for i,n in enumerate(JN)}
def params(**k):
    p=torch.zeros(1,204)
    for n,v in k.items(): p[0,PI[n]]=v
    return p
def lod(n):
    z=np.load(f'{A}/lod{n}.npz'); return {k:z[k] for k in ('base_shape','faces','skin_indices','skin_weights','texcoord_faces','texcoords','shape_vectors')}
