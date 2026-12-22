import numpy as np
"""Five identities on the shared head. Units are millimetres, positions metres on the unscaled base head; x is mirrored."""
def ss(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
EYE=np.array([.0326,1.6232,.115])
FACES=dict(
 raider =dict(gain=0.85,pick=21,brow=1.0,browY=-1.0,eyeW=1.5,eyeH=1.0,tilt=2.2,deep=.5,noseW=-2.2,noseL=-1.,bridge=2.2,tip=.6,hump=0,cheek=2.2,hollow=2.4,jawW=-2.5,angle=2.5,chinL=1.5,chinF=2.2,chinW=-1.5,lip=.9,mouthW=-.6,ear=-3.2,earS=-.08,temple=-1.0,neckless=0,fore=1.0),
 raider2=dict(gain=0.8,pick=30,brow=0.4,browY=1.6,eyeW=.8,eyeH=1.1,tilt=-.8,deep=-0.4,noseW=-0.4,noseL=0.0,bridge=1.6,tip=0.2,hump=0.8,cheek=3.4,hollow=1.2,jawW=2.2,angle=4.0,chinL=-1.0,chinF=2.0,chinW=2.5,lip=1.3,mouthW=1.8,ear=1.5,earS=.06,temple=1.5,neckless=0,fore=0.),
 corner =dict(gain=0.42,pick=34,brow=2.2,browY=-.6,eyeW=-1.2,eyeH=0.4,tilt=-.6,deep=1.0,noseW=3.4,noseL=0.5,bridge=2.0,tip=-1.2,hump=2.0,cheek=2.0,hollow=0,jawW=3.0,angle=4.0,chinL=2.0,chinF=2.0,chinW=4.0,lip=1.6,mouthW=2.6,ear=-2.0,earS=.05,temple=1.5,neckless=0,fore=-1.),
 cover  =dict(gain=0.62,pick=17,brow=-1.0,browY=.8,eyeW=1.8,eyeH=1.3,tilt=.2,deep=-1.8,noseW=2.2,noseL=-2.0,bridge=0.3,tip=1.2,hump=0,cheek=3.2,hollow=-2.2,jawW=1.5,angle=-2.0,chinL=-2.5,chinF=0.5,chinW=0.,lip=2.3,mouthW=.8,ear=4.0,earS=.10,temple=1.8,neckless=0,fore=.5),
 tall   =dict(gain=0.62,pick=12,brow=1.2,browY=.6,eyeW=0.,eyeH=.3,tilt=1.0,deep=1.6,noseW=-1.6,noseL=2.2,bridge=3.0,tip=-2.0,hump=2.6,cheek=4.0,hollow=2.2,jawW=-1.5,angle=-1.,chinL=3.0,chinF=1.0,chinW=-2.5,lip=0.5,mouthW=.2,ear=1.0,earS=.0,temple=-1.0,neckless=0,fore=-1.5),
)
def coeffs(name,table):
    """identity coefficients toned toward the mean so one trait does not dominate every face"""
    c=np.zeros(45); c[20:40]=table[FACES[name]['pick']][20:40]*FACES[name]['gain']; c[24]*=.45; return c
def delta(name,X):
    """metres to add to the base head"""
    f=FACES[name]; D=np.zeros_like(X); ax=np.abs(X[:,0]); sx=np.sign(X[:,0]); y=X[:,1]; z=X[:,2]; head=ss(1.47,1.505,y)
    def g(cx,cy,cz,rx,ry,rz): return np.exp(-((ax-cx)/rx)**2-((y-cy)/ry)**2-((z-cz)/rz)**2)
    def move(w,dx=0,dy=0,dz=0): D[:,0]+=sx*w*dx*1e-3; D[:,1]+=w*dy*1e-3; D[:,2]+=w*dz*1e-3
    front=ss(.02,.07,z)
    ridge=g(.026,1.643,.128,.026,.0085,.035); move(ridge,0,f['browY'],f['brow']); move(g(.052,1.640,.105,.014,.010,.03),.4*f['brow'],f['browY'],.6*f['brow'])
    ew=g(EYE[0],EYE[1],EYE[2],.024,.013,.03); move(ew,0,0,-f['deep'])
    u=(ax-EYE[0])/.0138; ring=np.exp(-np.maximum(np.abs(u)-1,0)**2*6)*np.exp(-((y-EYE[1])/.011)**4)*front
    move(ring*np.clip(u,-1.4,1.4),f['eyeW'],f['tilt']); up=np.clip((y-EYE[1])/.004,-1,1); move(ring*up*np.clip(1-u*u*.6,0,1),0,f['eyeH'])
    nb=np.exp(-(ax/.0095)**2)*ss(1.585,1.60,y)*ss(1.650,1.628,y)*front; move(nb,0,0,f['bridge']); move(np.exp(-(ax/.009)**2)*np.exp(-((y-1.612)/.007)**2)*front,0,0,f['hump'])
    tip=g(.0,1.592,.150,.016,.014,.02); move(tip,0,f['tip'],.35*f['bridge']); wing=g(.0155,1.583,.135,.009,.010,.018); move(wing,f['noseW'],0,.25*max(f['noseW'],0)); move(g(.007,1.594,.150,.009,.010,.014),.45*f['noseW'],0,0)
    low=ss(1.612,1.586,y)*ss(1.558,1.574,y)*np.exp(-(ax/.024)**2)*front; move(low,0,-f['noseL'])
    move(ss(1.584,1.562,y)*head*front*np.exp(-(ax/.075)**4),0,-.35*f['noseL'])
    move(g(.057,1.604,.088,.018,.014,.03),f['cheek'],0,.45*f['cheek']); move(g(.052,1.567,.085,.016,.016,.03),-f['hollow'],0,-.5*f['hollow'])
    jaw=ss(1.590,1.535,y)*head*ss(.028,.055,ax)*ss(-.03,.0,z); move(jaw,f['jawW']); move(g(.062,1.548,.028,.018,.016,.028),f['angle'],-.35*f['angle'],0)
    ch=ss(1.548,1.520,y)*head*ss(.03,.07,z); move(ch,0,-f['chinL']); move(g(0,1.523,.137,.024,.014,.03),0,0,f['chinF']); move(g(.018,1.522,.125,.013,.014,.025),f['chinW'])
    um=g(0,1.5635,.140,.020,.0045,.02); lm=g(0,1.5495,.140,.019,.0052,.02); move(um,0,.75*f['lip'],.8*f['lip']); move(lm,0,-.8*f['lip'],.9*f['lip']); move(g(.020,1.556,.128,.010,.010,.02),f['mouthW'])
    ear=ss(.0775,.083,ax)*ss(1.565,1.578,y)*ss(1.660,1.640,y)*ss(.045,.030,z); c=np.array([.080,1.607,.008]); move(ear*ss(.02,-.02,z),f['ear'],0,0); D[:,1]+=ear*(y-c[1])*f['earS']; D[:,2]+=ear*(z-c[2])*f['earS']
    move(g(.068,1.665,.07,.02,.03,.04),f['temple']); move(g(0,1.685,.115,.045,.02,.03),0,0,f['fore'])
    return D*head[:,None]
