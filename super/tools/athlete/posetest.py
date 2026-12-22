from sheet import *; from weights import *
Z=np.load('out/weights.npz'); W=Z['W']; F=lod(1)['faces']
import scipy.sparse as sp
def smoothW(W,F,it=6,l=.5):
    n=len(W); e=np.concatenate([F[:,:2],F[:,1:],F[:,[2,0]]]); A=sp.coo_matrix((np.ones(len(e)),(e[:,0],e[:,1])),shape=(n,n)).tocsr(); A=((A+A.T)>0).astype(float); A=sp.diags(1/np.asarray(A.sum(1)).ravel())@A
    for _ in range(it): W=(1-l)*W+l*(A@W)
    idx=np.argsort(-W,1)[:,4:]; W=W.copy(); np.put_along_axis(W,idx,0,1); return W/W.sum(1,keepdims=True)
E_=lambda **k:k
POSES={
 'squat':E_(hips=(50,0,0),spine1=(-5,0,0),chest=(-8,0,0),neck=(-20,0,0),head=(-15,0,0),thighL=(-125,-20,28),thighR=(-125,20,-28),calfL=(115,0,0),calfR=(115,0,0),footL=(-35,0,0),footR=(-35,0,0),upperArmL=(0,-55,-35),upperArmR=(0,55,35),foreArmL=(0,-45,0),foreArmR=(0,45,0)),
 'lunge':E_(hips=(20,20,0),spine2=(10,10,0),chest=(10,10,0),neck=(-20,-20,0),head=(-10,0,0),thighL=(-95,0,8),calfL=(80,0,0),thighR=(35,0,-10),calfR=(25,0,0),footR=(15,0,0),toeR=(-40,0,0),upperArmL=(0,-85,5),foreArmL=(0,-8,0),upperArmR=(0,30,60),foreArmR=(0,70,0)),
 'overhead':E_(clavL=(0,0,15),clavR=(0,0,-15),upperArmL=(0,-15,70),upperArmR=(0,15,-70),foreArmL=(0,-25,0),foreArmR=(0,25,0)),
 'run':E_(hips=(15,0,0),chest=(5,-15,0),thighL=(-80,0,0),calfL=(95,0,0),thighR=(20,0,0),calfR=(50,0,0),footR=(25,0,0),upperArmL=(0,40,-65),foreArmL=(0,-95,0),upperArmR=(0,55,65),foreArmR=(0,95,0)),
 'rest':E_(upperArmL=(0,-12,-72),upperArmR=(0,12,72),foreArmL=(0,-20,0),foreArmR=(0,20,0)),
}
def solvepose(d,J):
    G={};p={}
    for b,par in BONES:
        l=Rt.from_euler('yxz',[ (d.get(b,(0,0,0)))[1],(d.get(b,(0,0,0)))[0],(d.get(b,(0,0,0)))[2]],degrees=True)
        if par is None: G[b]=l; p[b]=J[BI[b]].copy()
        else: G[b]=G[par]*l; p[b]=p[par]+G[par].apply(J[BI[b]]-J[BI[par]])
    return {b:Rt.from_quat(G[b].as_quat()[None]) for b in G},{b:p[b][None] for b in p}
def lbs(X,W,J,d):
    G,p=solvepose(d,J); R,t=skinbones(G,p); JS=np.concatenate([J,np.stack([J[BI[h[3]]] for h in HELP])]); A=R[0]; b=t[0]-np.einsum('bij,bj->bi',A,JS)
    return np.einsum('nb,bij,nj->ni',W,A,X)+W@b
if __name__=='__main__':
    B=np.load('out/b_raider.npz'); X=B['x']; J=np.stack([B['J'][JI[SRC[b]]] for b in BN]); Ws=smoothW(W,F)
    reset(); m=mat_clay(); lights()
    for k,(n,d) in enumerate(POSES.items()):
        Y=lbs(X,Ws,J,d); Y[:,1]-=Y[:,1].min(); add(Y-[0,0,np.median(Y[:,2])],F,m,(k*1.25,0,0),math.radians(-35)); add(Y-[0,0,np.median(Y[:,2])],F,m,(k*1.25,0,-2.0),math.radians(145))
    render('out/poses.png',2000,1300,(2.4,.05),6.4,16)
