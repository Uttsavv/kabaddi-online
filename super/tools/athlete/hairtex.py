import os
"""Strand atlas: red is strand brightness, green is coverage. Four quarter-width tiles run root to tip up the picture; lashes sit under the first two."""
LAB=os.environ['ATHLETE_LAB']; REPO=os.path.abspath(__file__).split('/super/')[0]
import numpy as np
from PIL import Image,ImageDraw
from scipy.ndimage import gaussian_filter
S,K=1024,3; N=S*K; r=np.random.default_rng(5); ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
A=np.zeros((N,N),np.float32); C=np.full((N,N),.45,np.float32); V0=.07
def layer(paths):
    """one pass of strands: every pass shades what lies beneath it, so clumps get depth"""
    global A,C
    a=Image.new('L',(N,N),0); c=Image.new('L',(N,N),0); da,dc=ImageDraw.Draw(a),ImageDraw.Draw(c)
    for pts,w,b in paths:
        n=len(pts)-1
        for i in range(n):
            t=i/n; ww=max(1,int(round(w*min(1,.6+2*t)*(1-.75*max(0,t-.45)/.55)))); da.line([pts[i],pts[i+1]],fill=255,width=ww); dc.line([pts[i],pts[i+1]],fill=int(255*b),width=ww)
    a=np.asarray(a,np.float32)/255; c=np.asarray(c,np.float32)/255; sh=gaussian_filter(a,(5,5)); C=C*(1-.42*sh*(1-a)); C=C*(1-a)+c*a; A=np.maximum(A,a)
def tile(t,count,passes,spread,converge,wave,freq,ends):
    x0,x1=(t+.05)*N/4,(t+.95)*N/4; cx,hw=(x0+x1)/2,(x1-x0)/2
    for p in range(passes):
        out=[]; k=p/max(1,passes-1)
        for q in range(count//passes):
            u=np.clip(r.normal(0,spread),-1,1); clump=np.round(u*2.5)/2.5; end=r.uniform(*ends) if q>4 else ends[1]; ph=clump*2.1+r.normal(0,.35); st=r.uniform(0,.03)+.10*u*u*r.random(); b=np.clip(r.normal(.36+.16*k,.13),.10,.95); s=np.linspace(st,end,30); e=s/end
            x=u*(1-converge*e**1.7)+(clump-u)*.24*np.sin(np.pi*np.clip(e,0,1))**2*(converge<1.2)+wave*np.sin(ph+freq*6.283*s)*(.2+s)+r.normal(0,.05)*e**2
            out.append(([(float(cx+hw*np.clip(a,-1.04,1.04)),float(N-1-(V0+(1-V0-.012)*b_)*N)) for a,b_ in zip(x,s)],r.uniform(3.,6.),b))
        layer(out)
tile(0,900,7,.55,.93,.03,.6,(.55,1.0)); tile(1,760,7,.55,.55,.06,.9,(.45,1.0)); tile(2,150,3,.50,.35,.09,1.1,(.35,1.0)); tile(3,820,7,.58,.25,.16,2.2,(.70,1.0))
A[N-int(.064*N):]=0; C[N-int(.064*N):]=.10
la=Image.new('L',(N,N),0); d=ImageDraw.Draw(la)
for q in range(96):
    u=.02+.46*(q+.5)/96+r.normal(0,.0012); l=.030+.014*r.random(); s=.010*((u-.02)/.46-.5)*2+r.normal(0,.0022); d.line([(u*N,N-.010*N),((u+s*.4)*N,N-(.012+l*.5)*N),((u+s)*N,N-(.012+l)*N)],fill=255,width=4)
A=np.maximum(A,np.asarray(la,np.float32)/255)
box=lambda x:np.asarray(Image.fromarray(x).resize((S,S),Image.BOX))[::-1]
al=box(A); c=box(C*np.maximum(A,1e-3))/np.maximum(box(np.maximum(A,1e-3)),1e-3); w=(al>.25)*1.; bl=c.copy()
for sg in(2,6,20): g=gaussian_filter(w,sg); bl=np.where(al>.25,c,np.where(g>.02,gaussian_filter(c*w,sg)/np.maximum(g,1e-4),bl))
v=np.arange(S)[:,None]/S; bl=bl*(.42+.75*ss(.06,.55,v)); im=np.dstack([bl,al,0*al])
Image.fromarray((np.clip(im,0,1)*255+.5).astype(np.uint8)[::-1]).save(LAB+'/out/tex/hair.png'); print('coverage',[round(float(al[:,i*256:(i+1)*256].mean()),2) for i in range(4)])

# the eye: sclera, limbus, layered iris and pupil, looking straight out; the runtime tints the iris through blue
E=1024; yy,xx=(np.mgrid[0:E,0:E]+.5)/E*2.174-1.087; rd=np.hypot(xx,yy); an=np.arctan2(yy,xx); ir,pr=.480,.185
def rings(fr,n,sd,rs=6):
    g=np.random.default_rng(sd).normal(0,1,(rs,n)); a=(an/6.2832%1)*n; b=np.clip(rd/1.1,0,.999)*(rs-1); i=a.astype(int); k=b.astype(int); fa,fb=a-i,b-k; fa=fa*fa*(3-2*fa); q=lambda y,x:g[y,x%n]; return (q(k,i)*(1-fa)+q(k,i+1)*fa)*(1-fb)+(q(k+1,i)*(1-fa)+q(k+1,i+1)*fa)*fb
fib=.55*rings(1,150,1)+.45*rings(1,64,2)+.35*rings(1,22,3); vein=np.clip(rings(1,40,4,14)+.6*rings(1,90,5,20)-1.35,0,1)*ss(.60,1.05,rd)
t=np.clip((rd-pr)/(ir-pr),0,1); iris=np.array([.46,.40,.34])*np.exp(.42*fib+.55*np.exp(-((t-.30)/.16)**2)-.35*np.exp(-((t-.62)/.14)**2))[...,None]*(1-.90*ss(.70,1.0,t))[...,None]*(.35+.65*ss(0,.10,t))[...,None]
scl=np.array([.70,.65,.60])*(1-.30*ss(.60,1.08,rd))[...,None]*np.exp(-vein[...,None]*np.array([.05,.55,.55]))*(1-.35*np.exp(-((rd-ir)/.05)**2))[...,None]
k=ss(ir+.022,ir-.022,rd)[...,None]; e=scl*(1-k)+iris*k; p=ss(pr+.012,pr-.012,rd)[...,None]; e=e*(1-p)+.003*p
e=np.where(e<=.0031308,e*12.92,1.055*np.clip(e,1e-9,None)**(1/2.4)-.055); Image.fromarray((np.clip(e,0,1)*255+.5).astype(np.uint8)).resize((256,256),Image.LANCZOS).save(LAB+'/out/tex/eye.png')
