import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from geo import *; from heads import project,HERE; from roster import BY; from PIL import Image; from scipy.ndimage import map_coordinates,gaussian_filter,gaussian_filter1d,binary_opening,label,median_filter,binary_fill_holes
"""What each portrait says about its player, read in the space of the unposed MHR head."""
O=LAB+'/out/'; L_=lod(1); BASE=L_['base_shape']/100; C=np.array([0,1.655,.0]); LUM=np.array([.2126,.7152,.0722])
lin=lambda x:np.where(x<=.04045,x/12.92,((x+.055)/1.055)**2.4)
AZG=np.arange(-180,181,2.)
# standard outline of cropped hair from the sideburn over the ear to the nape, degrees of azimuth and elevation
OUTA=[46,49,55,58,62,74,86,96,106,122,140,156,180]; OUTE=[8,-21,-23,-20,-20,-21,-23,-31,-39,-46,-51,-55,-57]
# for each cut: most it may stand off the skull in mm, length of loose hair on top in mm, how far that lifts, share kept on the sides
CUT=dict(quiff=(15,7,.35,.30),fringe=(11,6,.18,.35),buzz=(2,1.6,.9,.7),ridge=(12,5,.45,.25),part=(11,6,.15,.35),curls=(17,7,.8,.40),brush=(8,4,.75,.30),sweep=(13,7,.18,.40),crop=(7,3.5,.5,.30),shaved=(1,0,0,0),spikes=(12,6,.8,.30),wave=(14,7,.3,.45),flat=(9,3,.9,.25),fade=(7,3.5,.6,.22))
class Photo:
    def __init__(s,b):
        z=np.load(O+f'face_{b}.npz'); s.cam=z['cam']; s.rest=BASE+z['d']/100; s.b=b; s.p=BY[b]
        im=np.asarray(Image.open(HERE+f'/faces/{b}.webp').convert('RGB')).astype(np.float32)/255; s.srgb=im; s.im=lin(im); s.n=im.shape[0]
        bg=np.median(im[:60].reshape(-1,3),0); d=np.abs(im-bg).max(2); sat=im.max(2)-im.min(2); fg=binary_opening((d>.17)|(sat>.12),iterations=2); l,_=label(fg); s.fg=binary_fill_holes(l==l[int(.5*s.n),int(.52*s.n)])
        ck=np.array([[.047,1.603,.105],[-.047,1.603,.105],[.040,1.600,.11],[-.040,1.600,.11],[0,1.69,.12]]); s.skin=np.median(np.concatenate([s.im[int(v*s.n)-14:int(v*s.n)+14,int(u*s.n)-14:int(u*s.n)+14].reshape(-1,3) for u,v in project(ck,s.cam)[0]]),0); s.lum=s.im@LUM/(s.skin@LUM); s.soft=gaussian_filter(s.lum,3.)
        s.outline(); s.hairline()
    def look(s,P,img=None):
        img=s.im if img is None else img; uv,_=project(P.reshape(-1,3),s.cam); q=np.stack([uv[:,1],uv[:,0]])*s.n-.5
        r=np.stack([map_coordinates(img[...,k],q,order=1,mode='nearest') for k in range(img.shape[2])],1) if img.ndim==3 else map_coordinates(img,q,order=1,mode='nearest'); return r.reshape(P.shape[:-1]+r.shape[1:])
    def outline(s):
        """how far the hair stands off the skull, by angle in the picture plane, zero at the left ear and 180 at the right"""
        X=s.rest[(s.rest[:,1]>1.60)]; a=np.degrees(np.arctan2(X[:,1]-C[1],X[:,0])); r=np.hypot(X[:,0],X[:,1]-C[1]); s.ANG=np.arange(-10,191,3.); T=[]
        for t in s.ANG:
            g=np.abs((a-t+180)%360-180); sk=r[g<max(3.,np.sort(g)[4])].max(); q=np.linspace(.05,.20,301); P=np.stack([np.cos(np.radians(t))*q,C[1]+np.sin(np.radians(t))*q,0*q],1); hit=s.look(P,s.fg.astype(np.float32))>.5; T.append((q[hit].max() if hit.any() else sk)-sk)
        most=CUT[s.p['cut']][0]/1000; T=np.array(T); s.T=most*np.tanh(T/most); lo=np.interp(26,s.ANG,s.T),np.interp(154,s.ANG,s.T); s.T=np.where(s.ANG<26,lo[0],np.where(s.ANG>154,lo[1],s.T)); s.T=np.clip(gaussian_filter1d(median_filter(s.T,5,mode='nearest'),1.2,mode='nearest'),0,.06)*(.3+.7*ss(-6,30,90-np.abs(s.ANG-90)))
    def hairline(s):
        """elevation where the hair starts for each azimuth: read off the picture at the front, the barber's outline behind it"""
        E=[]
        for a in AZG:
            aa=abs(a); std=np.interp(aa,OUTA,OUTE); e=np.arange(6,72,1.)
            if aa<=44:
                ra,re=np.radians(a),np.radians(e); d=np.stack([np.sin(ra)*np.cos(re),np.sin(re),np.cos(ra)*np.cos(re)],1); P=C+d*s.radius(d)[:,None]; l=s.look(P,s.soft); brow=P[:,1]>1.668; dark=(l<.40)&brow; ok=[e[i] for i in range(len(e)-3) if dark[i:i+4].all()]; E.append(ok[0] if ok else (70. if s.p['cut']=='shaved' else 58.))
            else: E.append(std)
        E=np.array(E); f=np.abs(AZG)<=44; g=E.copy(); g[f]=np.median(np.stack([np.interp(AZG[f]+q,AZG,E) for q in(-6,-3,0,3,6)]),0); E=np.where(f,gaussian_filter1d(g,1.0),g); t=ss(30,38,np.abs(AZG))*ss(62,54,np.abs(AZG)); s.E=E*(1-t)+gaussian_filter1d(E,2.6)*t # the temple turns in a curve, not a corner
    def radius(s,d):
        if not hasattr(s,'_t'): from scipy.spatial import cKDTree; X=s.rest[s.rest[:,1]>1.57]-C; r=np.linalg.norm(X,axis=1); s._t=(cKDTree(X/r[:,None]),r)
        q,i=s._t[0].query(d,k=3); w=1/(q+1e-3); return (s._t[1][i]*w).sum(1)/w.sum(1)
    def region(s,P):
        """degrees inside the hairline"""
        d=P-C; r=np.linalg.norm(d,axis=-1); return np.degrees(np.arcsin(np.clip(d[...,1]/r,-1,1)))-np.interp(np.degrees(np.arctan2(d[...,0],d[...,2])),AZG,s.E)
    def volume(s,P):
        d=P-C; t=np.interp(np.degrees(np.arctan2(d[...,1],d[...,0])),s.ANG,s.T); e=np.degrees(np.arctan2(d[...,1],np.hypot(d[...,0],d[...,2]))); side=min(s.T[0],s.T[-1]); bk=ss(.0,-.07,d[...,2])
        return t*(1-bk)+bk*(np.minimum(t,.026)*ss(-10,45,e)+min(side,.012)*(1-ss(-10,45,e)))
    def razor(s,P):
        """moustache and jaw, where any man's beard would grow"""
        x,y,z=np.abs(P[...,0]),P[...,1],P[...,2]; return ss(1.556,1.562,y)*ss(.046,.036,x)*np.maximum(ss(1.581,1.575,y),ss(.018,.026,x)),ss(.034,.052,z+.55*np.clip(y-1.585,0,.04))*ss(1.496,1.510,y+.10*np.clip(.10-z,0,.1))
    def allowed(s,P):
        """where this style leaves hair on the face; elsewhere a dark picture is only shade"""
        x,y=np.abs(P[...,0]),P[...,1]; mo,jaw=s.razor(P); st=s.p['beard']
        return mo*(st!='clean') if st in('walrus','chevron','pencil','clean') else np.maximum(mo,jaw*ss(.044,.032,x)*(y<1.565)) if st in('goatee','circle','anchor') else np.maximum(mo,jaw)
    def beard(s,P):
        """0..1 growth on the lower face, read from how dark the picture is there; lips stay clear"""
        l=s.look(P,s.soft); g=ss(.56,.26,l)*ss(1.604,1.590,P[...,1])*s.allowed(P); c=s.look(P); red=c[...,0]/(c[...,1]+1e-3)/(s.skin[0]/s.skin[1]); return g*(1-ss(1.05,1.25,red)*(np.abs(P[...,1]-1.553)<.014)*(np.abs(P[...,0])<.032))
    def shell(s):
        """rest-space head with its hair and beard grown out as one solid volume, and how far each vertex moved"""
        X=s.rest; F=lod(1)['faces']; N=vnorm(X,F); r=s.region(X); bk=ss(.035,-.02,X[:,2]); t=s.volume(X)*(ss(-1.,13.,r)*(1-bk)+ss(-4.,62.,r)*bk)*ss(1.555,1.585,X[:,1]); d=(X-C)/np.linalg.norm(X-C,axis=1,keepdims=True); d=d*.75+N*.25; d/=np.linalg.norm(d,axis=1,keepdims=True)
        A=lap(F,len(X)); Y=X+d*t[:,None]; w=ss(.001,.006,t)[:,None]
        for _ in range(6): Y=Y+.5*w*(A@Y-Y)
        b=s.beard(X)*BEARD.get(s.p['beard'],.0015)
        for _ in range(2): b=.5*b+.5*(A@b)
        return Y+N*b[:,None],np.maximum(t,b)
# how much of the skin a few days' growth covers where the razor went
STUBBLE=dict(shadow=.46,pencil=.30,walrus=.34,chevron=.36,goatee=.26,circle=.26,anchor=.26)
BEARD=dict(full=.0042,round=.0040,boxed=.0026,short=.0025,taper=.0024,goatee=.0026,circle=.0030,anchor=.0028,walrus=.0040,chevron=.0032,pencil=.0012,chinstrap=.0014,shadow=.0010,clean=0)
def place(p,X):
    """similarity that carries the rest head onto the head of an assembled body"""
    k=p.rest[:,1]>1.53; A=p.rest[k]; Y=X[k]; a=A-A.mean(0); y=Y-Y.mean(0); U,S_,V=np.linalg.svd(a.T@y); R=(U@V).T; c=S_.sum()/(a**2).sum(); m=Y.mean(0)-c*A.mean(0)@R.T; return c,R,m
if __name__=='__main__':
    for b in BUILDN: p=Photo(b); print(b,p.p['cut'],'skin',p.skin.round(3),'T mm',(1000*p.T[::6]).round(0),'line',p.E[np.abs(AZG)<=64][::8].round(0),flush=True)
