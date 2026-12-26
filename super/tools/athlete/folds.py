from geo import *
from scipy.spatial import cKDTree
"""Creases drawn on the shirt as curves: round the trunk (turn from the front, height), or round the sleeve (turn from the top, distance from the shoulder joint)."""
ROUND,ARM=.165,.062
HANG_=[ # points of the curve; half width where it starts and ends, metres; height, mm; whether it runs out at the hem
 ([(.98,1.330),(.80,1.21),(.52,1.08),(.34,.88)],0.013,0.026,8.8,1),([(-.80,1.305),(-.66,1.18),(-.36,1.04),(-.20,.88)],0.014,0.027,9.0,1),
 ([(1.22,1.310),(1.14,1.17),(.98,1.03),(.92,.88)],0.012,0.022,7.8,1),([(-1.16,1.310),(-1.12,1.16),(-.94,1.02),(-.90,.88)],0.012,0.024,8.3,1),
 ([(1.72,1.300),(1.62,1.16),(1.50,1.03),(1.54,.88)],0.013,0.022,7.3,1),([(-1.70,1.300),(-1.58,1.15),(-1.62,.88)],0.013,0.022,7.3,1),
 ([(2.42,1.375),(2.58,1.24),(2.84,1.10),(2.90,.88)],0.014,0.027,9.0,1),([(-2.36,1.385),(-2.44,1.25),(-2.62,1.10),(-2.60,.88)],0.014,0.027,9.0,1),
 ([(2.02,1.330),(2.12,1.18),(2.28,1.04),(2.30,.88)],0.013,0.022,7.3,1),
 ([(1.20,1.375),(.98,1.395),(.76,1.385)],.008,.011,3.6,0),([(1.22,1.350),(1.00,1.345),(.80,1.315)],.008,.011,3.4,0),([(-1.20,1.378),(-1.00,1.402),(-.74,1.398)],.008,.011,3.6,0),([(-1.24,1.345),(-1.02,1.335),(-.86,1.300)],.008,.011,3.4,0),
 ([(1.96,1.385),(2.16,1.400),(2.40,1.385)],.008,.012,3.4,0),([(-1.98,1.380),(-2.20,1.398),(-2.42,1.380)],.008,.012,3.4,0)]
SLEEVE_=[([(2.2,.030),(1.3,.052),(.5,.080)],.008,.013,3.6,0),([(2.5,.060),(1.7,.088),(.9,.112)],.008,.013,3.2,0),([(-2.2,.028),(-1.4,.056),(-.6,.078)],.008,.013,3.6,0),([(-2.6,.066),(-1.8,.092),(-1.0,.110)],.008,.013,3.0,0)]
LIFT_=[([(1.30,1.360),(.92,1.325),(.42,1.325)],.010,.016,6.0,0),([(1.32,1.340),(1.00,1.265),(.58,1.220)],.010,.018,7.5,0),([(1.36,1.330),(1.18,1.215),(.92,1.110)],.010,.019,7.0,0),([(1.46,1.320),(1.42,1.190),(1.32,1.050)],.010,.019,6.0,0),
 ([(1.80,1.350),(2.10,1.320),(2.50,1.320)],.010,.016,5.5,0),([(1.76,1.330),(2.02,1.230),(2.40,1.160)],.010,.018,7.0,0),([(1.70,1.320),(1.82,1.190),(2.02,1.060)],.010,.019,6.0,0)]
CRUNCH_=[([(1.35,1.090),(.60,1.130),(-.15,1.120)],.012,.017,5.0,0),([(-1.40,1.075),(-.75,1.100),(-.10,1.070)],.012,.017,5.5,0),([(1.40,1.030),(.75,1.030),(.10,1.010)],.012,.018,5.5,0),([(-1.35,1.010),(-.70,1.015),(-.20,.990)],.012,.017,4.5,0)]
def crease(U,line,w0,w1,high,open_,around):
    """height of one crease over the points U: a rounded ridge between two shallow troughs, steeper on one side"""
    from scipy.interpolate import PchipInterpolator
    p=np.array(line,float); k=np.linspace(0,1,len(p)); q=np.linspace(0,1,81); c=np.stack([PchipInterpolator(k,p[:,i])(q) for i in(0,1)],1)*[around,1]; d=np.gradient(c,axis=0); d/=np.linalg.norm(d,axis=1,keepdims=True); full=2*np.pi*around; best=np.full(len(U),9.); i=np.zeros(len(U),int); V=U.copy()
    for s in(-full,0,full):
        e,n=cKDTree(c).query(U+[s,0]); b=e<best; best[b],i[b]=e[b],n[b]; V[b]=U[b]+[s,0]
    o=V-c[i]; side=o[:,0]*d[i,1]-o[:,1]*d[i,0]; t=q[i]; past=np.abs((o*d[i]).sum(1)); w=w0+(w1-w0)*t; r=side/(w*(1+.28*np.tanh(side/w))); swell=ss(-.02,.35,t)*(1 if open_ else ss(1.02,.55,t))
    return high*.001*swell*np.exp(-(past/w)**2)*(np.exp(-r*r)-.22*np.exp(-(r/2.1)**2))/.78
def chart(P,arm,worn):
    """points as worn on the trunk and at rest on the sleeve, and how far each belongs to them"""
    x,y,z=P.T; u,v,w=worn.T
    return np.stack([np.arctan2(u,w+.015)*ROUND,v],1),np.stack([np.arctan2(z-arm[2],y-arm[1])*ARM,np.abs(x)-arm[0]],1),ss(arm[0]+.055,arm[0]+.005,np.abs(x)),ss(arm[0]-.01,arm[0]+.035,np.abs(x))
def creased(P,arm,worn,round_,sleeve=(),mirror=False):
    T,S,on,off=chart(P,arm,worn); f=0*T[:,0]; g=f.copy()
    for c in round_:
        f=f+crease(T,*c,ROUND)
        if mirror: f=f+crease(T*[-1,1],*c,ROUND)
    for c in sleeve: g=g+crease(S,*c,ARM)
    return f*on+g*off
