import numpy as np
from scipy.ndimage import distance_transform_edt, gaussian_filter
def raster(uv,F,S,yflip=False):
    """texel -> triangle index and barycentrics; row 0 is v=0"""
    tri=-np.ones((S,S),np.int32); bar=np.zeros((S,S,3),np.float32); P=uv*S-.5; best=np.full((S,S),-9.,np.float32)
    for i,t in enumerate(F):
        a,b,c=P[t[0]],P[t[1]],P[t[2]]; x0=max(int(np.floor(min(a[0],b[0],c[0]))),0); x1=min(int(np.ceil(max(a[0],b[0],c[0]))),S-1); y0=max(int(np.floor(min(a[1],b[1],c[1]))),0); y1=min(int(np.ceil(max(a[1],b[1],c[1]))),S-1)
        d=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1])
        if abs(d)<1e-9 or x1<x0 or y1<y0: continue
        X=np.arange(x0,x1+1)[None]-a[0]; Y=np.arange(y0,y1+1)[:,None]-a[1]
        w1=(X*(c[1]-a[1])-(c[0]-a[0])*Y)/d; w2=((b[0]-a[0])*Y-X*(b[1]-a[1]))/d; w0=1-w1-w2; e=.02; lo=np.minimum(np.minimum(w0,w1),w2)*min(1.,abs(d)); s=(slice(y0,y1+1),slice(x0,x1+1)); m=(w0>=-e)&(w1>=-e)&(w2>=-e)&(lo>best[s])
        if not m.any(): continue
        best[s][m]=lo[m]; tri[s][m]=i; q=np.stack([w0,w1,w2],2); bar[s][m]=np.clip(q[m],0,1)
    return tri,bar
def interp(A,F,tri,bar):
    m=tri>=0; o=np.zeros(tri.shape+A.shape[1:],np.float32); t=F[tri[m]]; b=bar[m]; o[m]=(A[t]*b.reshape(b.shape+(1,)*(A.ndim-1))).sum(1); return o
def fill(img,m):
    i=distance_transform_edt(~m,return_distances=False,return_indices=True); return img[tuple(i)]
def tangents(P,N,uv,F):
    e1=P[F[:,1]]-P[F[:,0]]; e2=P[F[:,2]]-P[F[:,0]]; d1=uv[F[:,1]]-uv[F[:,0]]; d2=uv[F[:,2]]-uv[F[:,0]]; r=d1[:,0]*d2[:,1]-d2[:,0]*d1[:,1]; r=np.where(np.abs(r)<1e-12,1e-12,r); ar=np.abs(r)
    t=(e1*d2[:,1:]-e2*d1[:,1:])*np.sign(r)[:,None]; b=(e2*d1[:,:1]-e1*d2[:,:1])*np.sign(r)[:,None]; T=np.zeros_like(P); B=np.zeros_like(P)
    nrm=lambda v:v/(np.linalg.norm(v,axis=-1,keepdims=True)+1e-20); ar_=np.linalg.norm(np.cross(e1,e2),axis=1,keepdims=True); t=nrm(t)*ar_; b=nrm(b)*ar_
    for j in range(3): np.add.at(T,F[:,j],t); np.add.at(B,F[:,j],b)
    T=nrm(T-N*(T*N).sum(1,keepdims=True)); w=np.where((np.cross(N,T)*B).sum(1)<0,-1.,1.); return np.concatenate([T,w[:,None]],1)
def noise3(P,f,seed=0):
    """gradient-free value noise on points"""
    P=P*f+seed*17.13; i=np.floor(P).astype(np.int64); u=P-i; u=u*u*(3-2*u); o=0
    def h(a): 
        n=(a[...,0]*73856093)^(a[...,1]*19349663)^(a[...,2]*83492791)^(seed*2654435761); n=(n^(n>>13))*1274126177&0x7fffffff; n=(n^(n>>16))&0xffff; return n/65535.
    for dx in(0,1):
        for dy in(0,1):
            for dz in(0,1): o=o+h(i+np.array([dx,dy,dz]))*(u[...,0] if dx else 1-u[...,0])*(u[...,1] if dy else 1-u[...,1])*(u[...,2] if dz else 1-u[...,2])
    return o*2-1
def fbm(P,f,o=4,seed=0,g=.5): return sum(noise3(P,f*2**k,seed+k)*g**k for k in range(o))
