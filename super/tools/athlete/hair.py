import os
import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from photo import *; import pickle,bpy; from mathutils.bvhtree import BVHTree; from mathutils import Vector
"""Hair is a solid volume measured off the portrait, broken up by thin tapered locks that follow the way each cut is combed."""
nz=lambda v:v/(np.linalg.norm(v)+1e-9); TL=lambda i:(.006+.25*i,.244+.25*i); F0=lod(1)['faces']
# direction of the hair at a point, with x across, u 0 at the forehead and 1 at the nape; then length, width in mm, lift, count, wave, tiles
def flow(cut,x,u,n,r):
    up,back,fwd,out=np.array([0,1.,0]),np.array([0,-.15,-1.]),np.array([0,-.35,1.]),np.array([np.sign(x) if abs(x)>1e-3 else 1.,0,0])
    side=np.clip(abs(x)*1.6-.5,0,1); down=np.array([0,-1.,-.25])
    top=dict(quiff=up*.55*(1-u)+back*(.75+u)+np.array([.22,0,0]),fringe=fwd*(1.1-.9*u)+np.array([.35,-.5,0])+down*u,buzz=up,ridge=up*.7+back*.8-out*.55,part=np.array([1.,.10,-.45]) if x>-.35 else np.array([-1.,-.3,-.4]),curls=n+r.normal(0,.9,3),brush=up*.7+fwd*.25,sweep=np.array([.85,.25,-.75]),crop=fwd*.7+up*.25,spikes=up*1.1+n*.5+r.normal(0,.30,3),wave=np.array([np.sign(x+.2)*.8,.25,-.55])+r.normal(0,.2,3),flat=up,fade=up*.45+fwd*.35+np.array([.45,0,0]))[cut]
    return nz(nz(top)*(1-side*.8)+down*side*(cut not in('curls','spikes')))
STYLE=dict(quiff=(24,7.5,.20,420,.06,(0,1)),fringe=(30,7,.10,340,.10,(0,1,2)),buzz=(6,5,.9,0,0,(2,)),ridge=(18,6,.24,320,.05,(0,1)),part=(34,8,.08,340,.08,(0,1)),curls=(20,6.5,.8,450,.0,(3,)),brush=(8,5,.40,320,.03,(0,2)),sweep=(30,8,.10,340,.12,(0,1)),crop=(11,5.5,.22,340,.04,(0,2)),spikes=(17,5.5,.55,360,.04,(0,1)),wave=(30,8,.22,360,.45,(1,3)),flat=(8,5,.45,320,.02,(0,2)),fade=(11,5.5,.30,340,.05,(0,2)))
class Locks:
    def __init__(s,V,F,seed): s.P,s.F=V,F; s.N=vnorm(V,F0); s.r=np.random.default_rng(seed); s.bvh=BVHTree.FromPolygons(V.tolist(),F.tolist()); s.q=[[] for _ in range(9)]; s.n=0
    def roots(s,w,n,gap):
        t=s.P[s.F]; a=np.linalg.norm(np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0]),axis=1)*np.clip(w[s.F].mean(1),0,1)
        if a.sum()<1e-9 or not n: return []
        i=s.r.choice(len(a),n*10,p=a/a.sum()); u=s.r.random((n*10,2)); u=np.where(u.sum(1,keepdims=True)>1,1-u,u); b=np.stack([1-u.sum(1),u[:,0],u[:,1]],1); P=(t[i]*b[...,None]).sum(1); N=(s.N[s.F[i]]*b[...,None]).sum(1); k=[]
        for q in range(len(P)):
            if not k or np.linalg.norm(P[k]-P[q],axis=1).min()>gap: k.append(q)
            if len(k)>=n: break
        return [(P[q],nz(N[q]),s.F[i[q]][b[q].argmax()]) for q in k]
    def card(s,p,n,v,f,L,W,seg,tile,lift,wave=0,curl=0,roll=0,flex=1.,hug=.0012,top=.97):
        h=L/seg; d=f(p,n,0); d=nz(d-n*(d@n)); d=nz(d*np.cos(lift*1.3)+n*np.sin(lift*1.3)); q=p-n*.004; path=[q]; ph=s.r.random()*6.28; e1=nz(np.cross(d,n)); hand=s.r.choice([-1,1])
        for k in range(seg):
            t=(k+1)/seg; g=f(q,n,t); d=nz(d*.7+g*.3+np.array([0,-.12,0])*t); c,no,_,_=s.bvh.find_nearest(Vector(q)); q=q+d*h+e1*wave*np.sin(ph+t*7)*h
            if curl: a=ph+hand*t*7.5; q=q+(e1*np.cos(a)+n*np.sin(a))*curl
            c,no,_,_=s.bvh.find_nearest(Vector(q)); c,no=np.array(c),np.array(no); sd=(q-c)@no; q=q+no*max(hug*(.4+t)-sd,0); path.append(q)
        path=np.array(path); t=np.linspace(0,1,seg+1); T=np.gradient(path,axis=0); T/=np.linalg.norm(T,axis=1,keepdims=True); R=path-C; R/=np.linalg.norm(R,axis=1,keepdims=True); S=np.cross(T,R); S/=np.linalg.norm(S,axis=1,keepdims=True)+1e-9; U=np.cross(S,T); S=S*np.cos(roll)+U*np.sin(roll); w=W*(1-.55*t**2)[:,None]/2; m=seg+1; k=np.arange(seg); nn=nz(n)*.5+R*.5
        for sg,u in((-1,tile[0]),(1,tile[1])):
            N=nn+S*sg*.35; N/=np.linalg.norm(N,axis=1,keepdims=True)
            for a,b in zip(s.q,(path+S*w*sg,N,T,np.stack([np.full(m,u),.075+(top-.075)*t],1),flex*t**1.6,np.full(m,v))): a.append(b)
        s.q[6].append(np.concatenate([np.stack([k,k+m,k+1],1),np.stack([k+m,k+m+1,k+1],1)])+s.n); s.n+=2*m
    def done(s): return dict(zip(('V','n','t','uv','flex','src','F'),map(np.concatenate,s.q[:7]))) if s.n else dict(V=np.zeros((0,3)),n=np.zeros((0,3)),t=np.zeros((0,3)),uv=np.zeros((0,2)),flex=np.zeros(0),src=np.zeros(0,int),F=np.zeros((0,3),int))
def grow(p,Y,far):
    b=p.b; cut=p.p['cut']; F=F0[(Y[F0][:,:,1]>1.47).all(1)]; g=Locks(Y,F,len(b)*7+p.p['number']); r=g.r; rg=p.region(Y); th=np.linalg.norm(Y-p.rest,axis=1); q=.30 if far else 1.; wide=1.7 if far else 1.
    if cut in STYLE and cut!='buzz':
        L,W,lift,n,wave,tiles=STYLE[cut]; fade=cut in('brush','crop','flat','fade','ridge','spikes'); az=np.degrees(np.arctan2(np.abs(Y[:,0]),Y[:,2]-C[2])); w=ss(2,9,rg)*ss(1.618,1.64,Y[:,1])*(np.where(az>60,ss(1.655,1.69,Y[:,1]),1) if fade else 1)
        for P,N,v in g.roots(w,int(n*q),.0055/q**.5):
            x=P[0]/.075; u=np.clip((.09-P[2])/.19,0,1); sd=1-.55*np.clip(abs(x)*1.6-.6,0,1)*(1 if not fade else 1.2); L_=L*sd*(.7+.6*r.random())/1000; jit=r.normal(0,.12,3)
            g.card(P,N,v,lambda a,b_,t:nz(flow(cut,a[0]/.075,np.clip((.09-a[2])/.19,0,1),N,r if cut in('x',) else np.random.default_rng(int(abs(P[0]*1e6)+abs(P[1]*1e6))))+jit),L_,W*wide*(.75+.5*r.random())/1000,2 if far else (5 if cut in('curls','wave') else 4 if L>15 else 3),TL(int(r.choice(tiles))),lift*(.6+.8*r.random()),wave,curl=.0034 if cut=='curls' else 0,roll=r.normal(0,.35),flex=min(1.,L/34)*.9)
        front=np.exp(-((rg-2.)/2.2)**2)*(az<75)*(Y[:,1]>1.655) # loose hairs across the hairline
        for P,N,v in g.roots(front,int((70 if cut in('fringe','curls','part','sweep','wave','quiff') else 46)*q),.004): x=P[0]/.075; g.card(P,N,v,lambda a,b_,t:nz(flow(cut,x,.05,N,np.random.default_rng(int(abs(P[0]*1e6))))+r.normal(0,.08,3)),(6+L*.35)*(.7+.6*r.random())/1000,W*.5*wide/1000,2 if far else 3,TL(2),.12,wave,roll=r.normal(0,.2),flex=.3,top=.6)
    k=BEARD.get(p.p['beard'],0)
    if k>.0024:
        w=p.beard(p.rest); w=ss(.45,.9,w); low=ss(1.548,1.530,Y[:,1])*ss(1.500,1.512,Y[:,1]); N=g.N; full=p.p['beard'] in('full','round'); w=w*low if not p.p['beard'] in('walrus','chevron') else w*0
        for P,Nn,v in g.roots(w if full else w*0,int(150*q),.0036/q**.5):
            x=P[0]; g.card(P,Nn,v,lambda a,b_,t:nz(np.array([-x*3*t,-1.,.45*(1-t)])),6*(.7+.6*r.random())/1000,5.*wide/1000,2,TL(int(r.choice([1,2]))),.06,.05,roll=r.normal(0,.2),flex=0,hug=.0006,top=.7)
    return g.done()
if __name__=='__main__':
    D=pickle.load(open(O+'parts0.pkl','rb')); B=load_builds(); sk=D['parts'][0]; sv=np.load(O+'t2v.npy')[sk['src']]; out={}
    for b in BUILDN:
        p=Photo(b); Y,t=p.shell(); X=B[b]['X']; c,R,m=place(p,X); G=X+((Y-p.rest)*c)@R.T; N=vnorm(G,F0); k=(p.rest[:,1]>1.45); w=ss(.0002,.0015,t)[:,None]; A=lap(F0,len(X))
        for _ in range(2): w=np.maximum(w,.6*(A@w))
        N=N*w+vnorm(X,F0)*(1-w); N/=np.linalg.norm(N,axis=1,keepdims=True); sk['pos'][b]=sk['pos'][b]+(G-X)[sv]; sk['nrm'][b]=N[sv]
        for l in(0,1):
            h=grow(p,Y,l==1); h['V']=c*h['V']@R.T+m; h['n']=h['n']@R.T; h['t']=h['t']@R.T; out[b,l]=h
        print(b,p.p['cut'],p.p['beard'],'hair mm',round(1000*t.max()),'tris',len(out[b,0]['F']),len(out[b,1]['F']),flush=True); np.savez(O+f'shell_{b}.npz',Y=Y,t=t,c=c,R=R,m=m)
    pickle.dump(out,open(O+'hair.pkl','wb')); pickle.dump(D,open(O+'parts.pkl','wb'))
