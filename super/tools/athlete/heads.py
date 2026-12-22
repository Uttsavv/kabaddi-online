import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from mh import *; from reg import vnorm; from roster import P as ROSTER; import json
import bpy; from mathutils.bvhtree import BVHTree; from mathutils import Vector
from scipy.interpolate import RBFInterpolator; from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation as Rt
"""Shapes the MHR head to each portrait: identity coefficients first, then a smooth warp that puts every landmark where the picture has it."""
O=LAB+'/out/'; HERE=os.path.dirname(os.path.abspath(__file__)); LM=json.load(open(HERE+'/faces/landmarks.json'))
def ss(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
L=lod(1); X0=L['base_shape']/100; F=L['faces'].astype(int); SH=L['shape_vectors'][20:40]/100
def project(P,cam):
    """rest-space metres to portrait shares"""
    R=Rt.from_rotvec(cam[:3]).as_matrix(); q=(P-[0,1.6,.06])@R.T; s=cam[3]*(1+cam[6]*q[:,2]); return np.stack([.5+cam[4]+s*q[:,0],.5+cam[5]-s*q[:,1]],1),q[:,2]
if __name__=='__main__':
    ref=np.array(LM['mean'])[:468]; t=BVHTree.FromPolygons(X0.tolist(),F[(X0[F][:,:,1]>1.45).all(1)].tolist()); Fh=F[(X0[F][:,:,1]>1.45).all(1)]; tri=[];bc=[];ok=[]
    for q in ref:
        x,y=(q[0]-.5)*.36,1.6-(q[1]-.5)*.36; h=t.ray_cast(Vector((x,y,.5)),Vector((0,0,-1)))
        if h[0] is None: ok.append(False); tri.append(Fh[0]); bc.append([1,0,0]); continue
        f=Fh[h[2]]; A=np.c_[X0[f],np.ones(3)].T; w=np.linalg.lstsq(A,np.r_[h[0],1],rcond=None)[0]; ok.append(h[1][2]>.12); tri.append(f); bc.append(w)
    ok=np.array(ok); tri=np.array(tri); bc=np.array(bc)[:,:,None]; at=lambda X:(X[tri]*bc).sum(1); print('landmarks on the surface',ok.sum())
    S_=np.stack([(s[tri]*bc).sum(1) for s in SH]); B0=at(X0); std=1.
    lips=[0,13,14,17,61,291,37,267,39,269,40,270,185,409,78,308,81,311,82,312,87,317,88,318,95,324,178,402,146,375,91,321,181,405,84,314,80,310,191,415]
    eyes=[33,133,159,145,158,153,157,154,160,144,161,163,246,7,173,155,263,362,386,374,385,380,384,381,387,373,388,390,466,249,398,382]
    # the outline is where the picture turns away, so it says less about the points themselves
    oval=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]
    w=ok.astype(float); w[lips]*=1.5; w[eyes]*=2.; w[oval]*=.8
    for p in ROSTER:
        q=np.array(LM[p['id']])[:468]
        def res(v):
            c=v[7:]; uv,z=project(B0+np.tensordot(c,S_,1),v[:7]); d=(uv-q[:,:2])*400; zz=-(q[:,2]-q[1,2])/v[3]*.85-(z[1]-z)*-1; return np.r_[(d*w[:,None]).ravel(),(zz*1000*.06*w),2.2*c,v[:3]*30,(v[6]-.35)*20]
        s=least_squares(res,np.r_[0,0,0,2.3,0,0,.35,np.zeros(20)]); v=s.x; cam=v[:7]; c=v[7:]; Y=X0+np.tensordot(c,SH,1); uv,z=project(at(Y),cam); e=(q[:,:2]-uv); R=Rt.from_rotvec(cam[:3]).as_matrix()
        mv=np.stack([e[:,0]/cam[3],-e[:,1]/cam[3],0*z],1)@R; k=np.where(ok)[0]; pts=at(Y)[k]
        rb=RBFInterpolator(pts,mv[k],kernel='thin_plate_spline',smoothing=2e-6,degree=1,neighbors=90)
        fade=ss(-.005,.055,Y[:,2])*ss(1.475,1.51,Y[:,1])*ss(1.735,1.69,Y[:,1]); m_=fade>0; D=np.zeros_like(Y); D[m_]=rb(Y[m_])*fade[m_,None]; D=np.clip(D,-.014,.014); Z=Y+D; f=project(at(Z),cam)[0]-q[:,:2]
        print(p['id'],'coef max %.2f'%np.abs(c).max(),'px of 1256: fit %.1f after warp %.1f'%(1256*np.sqrt((e[k]**2).sum(1)).mean(),1256*np.sqrt((f[k]**2).sum(1)).mean()),'warp mm %.1f'%(1000*np.linalg.norm(D,axis=1).max()),'cam',cam.round(3),flush=True)
        np.savez(O+f"face_{p['id']}.npz",d=(Z-X0)*100,cam=cam,c=c)
