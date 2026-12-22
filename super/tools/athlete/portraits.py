import os,sys,json; sys.path.insert(0,__file__.rsplit('/',1)[0])
"""Enlarges the players' portraits and finds the landmarks on them and on the bare head. Needs mediapipe; its results are kept in faces/, so the build runs without it."""
import torch,torch.nn as nn,torch.nn.functional as F
from sheet import *; from holes import holes; from roster import IDS; from PIL import Image
LAB=os.environ['ATHLETE_LAB']; REPO=os.path.abspath(__file__).split('/super/')[0]; OUT=__file__.rsplit('/',1)[0]+'/faces/'
class RDB(nn.Module):
    def __init__(s,n=64,g=32):
        super().__init__(); s.conv1=nn.Conv2d(n,g,3,1,1);s.conv2=nn.Conv2d(n+g,g,3,1,1);s.conv3=nn.Conv2d(n+2*g,g,3,1,1);s.conv4=nn.Conv2d(n+3*g,g,3,1,1);s.conv5=nn.Conv2d(n+4*g,n,3,1,1);s.l=nn.LeakyReLU(.2,True)
    def forward(s,x):
        a=s.l(s.conv1(x));b=s.l(s.conv2(torch.cat((x,a),1)));c=s.l(s.conv3(torch.cat((x,a,b),1)));d=s.l(s.conv4(torch.cat((x,a,b,c),1)));e=s.conv5(torch.cat((x,a,b,c,d),1));return e*.2+x
class RRDB(nn.Module):
    def __init__(s): super().__init__(); s.rdb1,s.rdb2,s.rdb3=RDB(),RDB(),RDB()
    def forward(s,x): return s.rdb3(s.rdb2(s.rdb1(x)))*.2+x
class Net(nn.Module):
    def __init__(s):
        super().__init__(); c=lambda a,b:nn.Conv2d(a,b,3,1,1); s.conv_first=c(3,64); s.body=nn.Sequential(*[RRDB() for _ in range(23)]); s.conv_body=c(64,64);s.conv_up1=c(64,64);s.conv_up2=c(64,64);s.conv_hr=c(64,64);s.conv_last=c(64,3);s.l=nn.LeakyReLU(.2,True)
    def forward(s,x):
        f=s.conv_first(x); f=f+s.conv_body(s.body(f)); up=lambda q:F.interpolate(q,scale_factor=2,mode='nearest'); f=s.l(s.conv_up1(up(f))); f=s.l(s.conv_up2(up(f))); return s.conv_last(s.l(s.conv_hr(f)))
def enlarge():
    n=Net(); n.load_state_dict(torch.load(LAB+'/dl/esrgan.pth',weights_only=True)['params_ema']); n.eval(); im=np.asarray(Image.open(REPO+'/art/Portraits.png').convert('RGB')).astype(np.float32)/255; H=len(im); q=H/4
    for i,b in enumerate(r['name'].split()[0].lower() for r in json.load(open(REPO+'/studio/athlete/roster.json'))):
        r,c=divmod(i,4); y,x=round(r*q),round(c*q); t=torch.tensor(im[y:y+314 if r<3 else H,x:x+314 if c<3 else H].copy()).permute(2,0,1)[None]
        with torch.no_grad(): o=n(t)[0].clamp(0,1).permute(1,2,0).numpy()
        Image.fromarray((o*255+.5).astype(np.uint8)).save(OUT+b+'.webp',quality=92,method=6)
def bare(path):
    """the unposed head with painted eyes and brows, 0.36 m across"""
    L=lod(1); X=L['base_shape']/100; T_=L['faces']; hf=T_[(X[T_][:,:,1]>1.40).all(1)]
    c=np.tile([.52,.30,.20],(len(X),1)); H=holes(L)
    for k in('eyeL','eyeR'): ids=np.unique(T_[H[k][0]]); q=X[ids]; c[ids]=[.8,.78,.75]; c[ids[np.linalg.norm((q-q.mean(0))[:,:2],axis=1)<.0058]]=[.05,.03,.02]
    y=X[:,1]; ax=np.abs(X[:,0]); c[(np.abs(y-1.642-.004*np.sin((ax-.012)/.045*3.1))<.0045)&(ax>.013)&(ax<.056)&(X[:,2]>.06)]=[.03,.02,.015]
    reset(); m=bpy.data.materials.new('s'); m.use_nodes=True; t=m.node_tree; a=t.nodes.new('ShaderNodeVertexColor'); a.layer_name='C'; t.links.new(a.outputs[0],t.nodes['Principled BSDF'].inputs['Base Color']); t.nodes['Principled BSDF'].inputs['Roughness'].default_value=.6
    o=add(X-[0,1.6,0],hf,m); ca=o.data.color_attributes.new(name='C',type='FLOAT_COLOR',domain='POINT'); ca.data.foreach_set('color',np.c_[c,np.ones(len(c))].astype(np.float32).ravel())
    sun((.3,.9,-.5),2.2); sun((-.5,.8,-.2),1.6); render(path,1000,1000,(0,0),.36,16)
def landmarks(paths):
    import mediapipe as mp
    from mediapipe.tasks.python import vision,BaseOptions
    d=vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=LAB+'/dl/face_landmarker.task'),num_faces=1,min_face_detection_confidence=.2))
    return {n:[[round(q.x,5),round(q.y,5)] for q in d.detect(mp.Image(image_format=mp.ImageFormat.SRGB,data=np.asarray(Image.open(p).convert('RGB')).copy())).face_landmarks[0]] for n,p in paths.items()}
if __name__=='__main__': enlarge(); bare(LAB+'/out/bare.png'); json.dump(landmarks({'mean':LAB+'/out/bare.png',**{b:OUT+b+'.webp' for b in IDS}}),open(OUT+'landmarks.json','w'),separators=(',',':'))
