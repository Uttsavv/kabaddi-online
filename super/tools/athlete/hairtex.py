import os
"""Hair tile, repeating both ways and combed up the picture. Red and green are the shade and height of straight strands, blue and alpha of curls."""
LAB=os.environ['ATHLETE_LAB']; import numpy as np; from PIL import Image; from scipy.ndimage import gaussian_filter,map_coordinates
S=512; ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1)); yy,xx=np.mgrid[0:S,0:S].astype(float)
even=lambda x:np.argsort(np.argsort(x.ravel())).reshape(x.shape)/x.size
cloud=lambda sy,sx,sd:(lambda g:g/g.std())(gaussian_filter(np.random.default_rng(sd).normal(0,1,(S,S)),(sy,sx),mode='wrap'))
warp=lambda im,dx,dy:map_coordinates(im,[(yy+dy)%S,(xx+dx)%S],order=1,mode='grid-wrap')
clump=cloud(60,9,1); bend=cloud(50,30,2)*7; fine=cloud(26,1.5,3); mid=cloud(40,3.6,4); H=warp(.85*fine+.75*mid+.55*clump,bend,0); shade=warp(.7*cloud(34,1.3,6)+.5*mid+.5*clump,bend,0)
ph=cloud(26,26,7); cu=np.sin(np.hypot(*[cloud(17,17,q)*2.6 for q in(8,9)])*5+ph*1.3); HC=cu+.35*cloud(3,2,10)+.7*cloud(20,20,11); SC=cu*.8+.5*cloud(3,1.6,12)
im=np.dstack([even(shade),even(H),even(SC),even(HC)]); Image.fromarray((im*255+.5).astype(np.uint8)[::-1]).save(LAB+'/out/tex/hair.png')

# the eye: sclera, limbus, layered iris and pupil, looking straight out; the runtime tints the iris through blue
E=1024; yy,xx=(np.mgrid[0:E,0:E]+.5)/E*2.174-1.087; rd=np.hypot(xx,yy); an=np.arctan2(yy,xx); ir,pr=.480,.185
def rings(fr,n,sd,rs=6):
    g=np.random.default_rng(sd).normal(0,1,(rs,n)); a=(an/6.2832%1)*n; b=np.clip(rd/1.1,0,.999)*(rs-1); i=a.astype(int); k=b.astype(int); fa,fb=a-i,b-k; fa=fa*fa*(3-2*fa); q=lambda y,x:g[y,x%n]; return (q(k,i)*(1-fa)+q(k,i+1)*fa)*(1-fb)+(q(k+1,i)*(1-fa)+q(k+1,i+1)*fa)*fb
fib=.55*rings(1,150,1)+.45*rings(1,64,2)+.35*rings(1,22,3); vein=np.clip(rings(1,40,4,14)+.6*rings(1,90,5,20)-1.35,0,1)*ss(.60,1.05,rd)
t=np.clip((rd-pr)/(ir-pr),0,1); iris=np.array([.46,.40,.34])*np.exp(.42*fib+.55*np.exp(-((t-.30)/.16)**2)-.35*np.exp(-((t-.62)/.14)**2))[...,None]*(1-.90*ss(.70,1.0,t))[...,None]*(.35+.65*ss(0,.10,t))[...,None]
scl=np.array([.70,.65,.60])*(1-.30*ss(.60,1.08,rd))[...,None]*np.exp(-vein[...,None]*np.array([.05,.55,.55]))*(1-.35*np.exp(-((rd-ir)/.05)**2))[...,None]
k=ss(ir+.022,ir-.022,rd)[...,None]; e=scl*(1-k)+iris*k; p=ss(pr+.012,pr-.012,rd)[...,None]; e=e*(1-p)+.003*p
e=np.where(e<=.0031308,e*12.92,1.055*np.clip(e,1e-9,None)**(1/2.4)-.055); Image.fromarray((np.clip(e,0,1)*255+.5).astype(np.uint8)).resize((256,256),Image.LANCZOS).save(LAB+'/out/tex/eye.png')
