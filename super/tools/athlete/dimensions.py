"""Every player's body against the ANSUR II men of his height who train: python dimensions.py ansur_male.csv [out.json]"""
import csv,json
from kit import *
from bodies import ring,hull,E as EDGES
from mhr import FACE_EXPRESSION_NAMES as FE
ATTENTION=dict(upperArmL=(0,-8,-80),upperArmR=(0,8,80)); APART=dict(HANG,upperArmL=(0,0,0),upperArmR=(0,0,0),foreArmL=(0,0,0),foreArmR=(0,0,0))
SELF=np.abs(L['base_shape'][:,0])<.05
TWO=lambda q,a:100*np.ptp(q[:,a])
eye=XR[np.linalg.norm(L['shape_vectors'][45+[i for i,n in enumerate(FE) if n.startswith('eyesClosed')][0]],axis=1)>.15].mean(0)[1]
thumb=np.asarray(WS)[:,[BI[n+s] for n in('thumb1','thumb2','thumb3') for s in 'LR']].sum(1)>.2
def dims(b):
    J=B[b]['J']; X=stand(B[b]['X'],WS,b,pose=APART); X=X-[0,X[:,1].min(),0]; J=J*1; g=lambda n:J[BI[n]]; H=X[:,1].max(); S=stand(B[b]['X'],WS,b,pose=ATTENTION); S=S-[0,S[:,1].min(),0]; arm=np.asarray(WS)[:,[BI[n+s] for n in('upperArm','foreArm','hand') for s in 'LR']].sum(1)>.5
    trunk=np.abs(X[:,0])<g('upperArmL')[0]+.01; left=X[:,0]>.002; every=np.ones(len(X),bool); at=lambda y,k=trunk,P=X:ring(P,1,y,k); span=lambda a,z,n=11:np.linspace(a,z,n); d={}
    belly=.600*H; chest=g('upperArmL')[1]-.105*H/1.8; q=at(belly); d['waistcircumference'],d['waistbreadth'],d['waistdepth']=hull(q),TWO(q,0),TWO(q,1)
    q=at(chest); d['chestcircumference'],d['chestdepth']=hull(q),TWO(q,1)
    hips=[at(y) for y in span(g('thighL')[1]-.10,g('thighL')[1]+.02)]; q=max(hips,key=hull); d['buttockcircumference'],d['hipbreadth'],d['buttockdepth']=hull(q),max(TWO(r,0) for r in hips),TWO(q,1)
    sh=[at(y,every,S) for y in span(g('upperArmL')[1]-.13,g('upperArmL')[1]-.01,9)]; d['shouldercircumference'],d['bideltoidbreadth']=max(map(hull,sh)),max(TWO(r,0) for r in sh)
    d['neckcircumference']=min(hull(at(y,np.abs(X[:,0])<.11)) for y in span(g('neck')[1]+.02,g('head')[1]))
    seam=X[SELF&(X[:,1]<g('hips')[1])]; crotch=seam[:,1].min(); d['crotchheight']=100*crotch
    d['thighcircumference']=max(hull(at(y,left&trunk)) for y in span(crotch-.05,crotch-.02,4)); knee=g('calfL')[1]; d['lowerthighcircumference']=min(hull(at(y,left)) for y in span(knee+.05,knee+.09,5)); d['kneeheightmidpatella']=100*knee
    a=g('footL')[1]; d['calfcircumference']=max(hull(at(y,left)) for y in span(knee-.18,knee-.07)); d['anklecircumference']=min(hull(at(y,left)) for y in span(a+.02,a+.10))
    s,e,w=(g(n)[0] for n in('upperArmL','foreArmL','handL')); up=lambda x,k=left:ring(X,0,x,k); d['bicepscircumferenceflexed']=1.07*max(hull(up(x)) for x in span(s+.4*(e-s),s+.75*(e-s))); d['forearmcircumferenceflexed']=1.04*max(hull(up(x)) for x in span(e+.05*(w-e),e+.4*(w-e))); d['span']=200*X[:,0].max(); d['wristcircumference']=min(hull(up(x)) for x in span(w-.05,w+.005))
    tip=X[:,0].max(); d['handlength']=100*(tip-w); d['handbreadth']=max(TWO(up(x,left&~thumb),1) for x in span(w+.45*(tip-w),w+.55*(tip-w),4)); foot=X[(X[:,1]<.05)&left]; d['footlength'],d['footbreadthhorizontal']=TWO(foot,2),TWO(foot,0)
    k=B[b]['k']/R['k']; y0=g('head')[1]+(eye-j('head')[1])*k*(B[b]['hs']/R['hs']); face=X[(np.abs(X[:,0])<.006)&(X[:,1]>y0-.16)&(X[:,1]<y0)&(X[:,2]>g('head')[2]+.05)]; ring_=at(y0+.035,every); d['headcircumference'],d['headbreadth'],d['headlength']=hull(ring_),max(TWO(at(y,every),0) for y in span(y0+.03,y0+.08,5)),TWO(ring_,1)
    front=np.array([X[(np.abs(X[:,0])<.008)&(np.abs(X[:,1]-y)<.004),2].max(initial=-1) for y in span(y0-.14,y0-.05,46)]); drop=np.flatnonzero(front<front[20:].max()-.03); d['mentonsellionlength']=100*(y0+.004-span(y0-.14,y0-.05,46)[drop.max()+1 if len(drop) else 0]); d['stature']=100*H; return d
if __name__=='__main__':
    men=[r for r in csv.DictReader(open(sys.argv[1],encoding='latin1')) if r['Gender']=='Male']; out={}
    for b in BUILDN:
        d=dims(b); near=[r for r in men if abs(float(r['stature'])/10-d['stature'])<4 and float(r['waistcircumference'])/float(r['chestcircumference'])<.88 and 23<float(r['weightkg'])/10/(float(r['stature'])/1000)**2<31]
        out[b]={k:dict(ours=round(v,1),**dict(zip(('p5','p50','p95'),(np.percentile([float(r[k])/10 for r in near],(5,50,95))).round(1).tolist())),pct=round(100*float(np.mean([float(r[k])/10<v for r in near])))) for k,v in d.items()}|{'men':len(near)}
    names=list(d); print('%-28s'%'hundredths of the spread',*('%8s'%b[:7] for b in BUILDN))
    for k in names: print('%-28s'%k,*('%4.0f%4d'%(out[b][k]['ours'],out[b][k]['pct']) for b in BUILDN),'| arjun p5-50-95',*(out['arjun'][k][q] for q in('p5','p50','p95')))
    print('men',[out[b]['men'] for b in BUILDN])
    if len(sys.argv)>2: json.dump(out,open(sys.argv[2],'w'),indent=1)
