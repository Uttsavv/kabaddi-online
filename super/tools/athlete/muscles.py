import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from bones import *; import numpy as np; from scipy.spatial.transform import Rotation as Rt
"""Muscle bones: each hangs in the frame of one bone and moves as a fitted function of how the joint beside it is turned, so flesh gathers and stretches the way the full rig's does."""
REGION=[('shoulder','chest','upperArm','upperTwist',(.2,.4,.6,.8),.25),('hip','hips','thigh','thighTwist',(.25,.5,.75),.25),('elbow','upperArm','foreArm','foreArm',(.35,.65),.13),('knee','thigh','calf','calf',(.35,.65),.16)]
own=lambda b,S:b if b in('chest','hips') else b+S
MUSCLES=[(f'{r}M{i+1}{S}',own(fr,S),j+S,dr+S,j+S,share,rad) for S in 'LR' for r,fr,j,dr,sh,rad in REGION for i,share in enumerate(sh)]
SIZE=17
def features(R,twist,along):
    """R (K,3,3) turn of the driver in its frame, twist (K,) about its length, along the axis the limb lies on at rest"""
    d=R[:,:,along]; x,y,z=d.T; return np.concatenate([np.ones((len(R),1)),R.reshape(-1,9),np.stack([np.sin(twist),1-np.cos(twist),x*x,y*y,x*y,x*z,y*z],1)],1)
def drives(R,SB):
    """R (K,B,3,3) world turns of the palette; returns features (K,17) for each muscle bone"""
    at={b:i for i,b in enumerate(SB)}; out=[]
    for n,fr,j,dr,tw,_,_ in MUSCLES:
        F,D,T=R[:,at[fr]],R[:,at[dr]],R[:,at[tw]]; ax=0 if n[0] in 'se' else 1; l=np.einsum('kji,kjl->kil',D,T); q=Rt.from_matrix(l).as_quat(); out.append(features(np.einsum('kji,kjl->kil',F,D),2*np.arctan2(q[:,ax]*np.sign(q[:,3]+1e-9),np.abs(q[:,3])),ax))
    return out
def start(P,share,R):
    """coefficients (17,3,4) of a bone that takes `share` of the turn"""
    T=np.concatenate([Rt.from_rotvec(Rt.from_matrix(R).as_rotvec()*share).as_matrix(),np.zeros((len(R),3,1))],2); return np.linalg.solve(P.T@P+1e-2*np.eye(SIZE),P.T@T.reshape(len(R),12)).reshape(SIZE,3,4)
