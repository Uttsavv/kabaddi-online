import os
LAB=os.environ['ATHLETE_LAB']; MHR=os.environ.get('MHR_DIR',LAB+'/mhr'); REPO=os.path.abspath(__file__).split('/super/')[0]
import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from geo import *; from shoes import PIECES; import pickle,json,subprocess,os
O=LAB+'/out/'; W=O+'lod/'; os.makedirs(W,exist_ok=True)
D=pickle.load(open(O+'parts.pkl','rb')); parts=D['parts']; J=load_builds()[REF]['J']
T={'jersey':(3550,780),'shorts':(1580,380),'kneepad':(210,140),'elbowpad':(200,110),'wrist':(120,36),'sleeve':(480,110),'shin':(240,60),'sock':(220,60),'tights':(330,110),'eye':(140,60),'lid':(66,30),'lash':(54,16),'mouth':(190,40),'teeth':(56,28)}
SK={'head':(5200,1250),'neck':(520,170),'arms':(2290,440),'hands':(2000,400),'legs':(1450,290)}
jobs=[];meta=[]
def job(n,p,F,targets,wn=.35,scale=1.,lock=None,flags=('LockBorder',),wt=None):
    A=np.concatenate([p['pos'][REF],p['pos']['imran'],p['pos']['kiran']],1); P=p['pos'][REF]
    att=np.concatenate([p['nrm'][REF],p['nrm']['imran'],(p['pos']['imran']-P)*4,(p['pos']['kiran']-P)*4]+([p['morph'][3]*12] if np.abs(p['morph']).max()>0 else []),1).astype(np.float32); w=[wn]*6+[.5]*(att.shape[1]-6)
    P.astype(np.float32).tofile(W+n+'.pos'); att.tofile(W+n+'.att'); np.asarray(F,np.uint32).tofile(W+n+'.idx'); (np.zeros(len(P),np.uint8) if lock is None else lock.astype(np.uint8)).tofile(W+n+'.lock')
    jobs.append(dict(n=n,targets=list(targets),w=w,flags=list(flags)))
for i,p in enumerate(parts):
    if p['kind']==4 and not p['name'].startswith('lash'): continue
    if p['name']=='skin':
        P=p['pos'][REF]; c=P[p['F']].mean(1); r=np.where(c[:,1]>J[4,1]+.035,0,np.where(np.abs(c[:,0])>J[BI['handL'],0]-.03,3,np.where((np.abs(c[:,0])>.17)&(c[:,1]>1.2),2,np.where(c[:,1]>1.1,1,4)))); r[(np.abs(c[:,0])>.13)&(c[:,1]<J[4,1]+.05)&(r==0)]=1
        for k,n in enumerate(SK):
            f=p['F'][r==k]
            if n=='head':
                # finer eyes, mouth and nose
                job('skin_'+n,p,f,SK[n],wn=.012)
            else: job('skin_'+n,p,f,SK[n],wn=.02)
            meta.append((i,'skin_'+n))
    elif 'piece' in p:
        for q in np.unique(p['piece']): job(p['name']+q,p,p['F'][p['piece']==q],PIECES[q.rstrip('0123456789')],wn=.02,flags=()); meta.append((i,p['name']+q))
    else:
        k=[q for q in T if p['name'].startswith(q)][0]; job(p['name'],p,p['F'],T[k],wn=.012 if k in('jersey','shorts') else .02,flags=() if k in('jersey','shorts','kneepad','elbowpad','sleeve','shin','wrist','sock','tights') else ('LockBorder',) if k in('lid',) else ()); meta.append((i,p['name']))
json.dump(jobs,open(W+'jobs.json','w')); print(subprocess.run(['node',__file__.rsplit('/',1)[0]+'/lod.mjs',W],capture_output=True,text=True,check=True).stdout)
L=[{},{}]
for k in(0,1):
    for i,n in meta: L[k].setdefault(i,[]).append(np.fromfile(W+n+f'.out{k}',np.uint32).reshape(-1,3).astype(int))
    L[k]={i:np.concatenate(v) for i,v in L[k].items()}
pickle.dump(L,open(O+'lods.pkl','wb'))
for k in(0,1): print('LOD',k,'raider tris',sum(len(v) for i,v in L[k].items() if not parts[i]['only'] or REF in parts[i]['only']))
