import os
LAB=os.environ['ATHLETE_LAB']; MHR=os.environ.get('MHR_DIR',LAB+'/mhr'); REPO=os.path.abspath(__file__).split('/super/')[0]
import json,sys,subprocess
P=json.load(open(LAB+'/obja/paths.json')); I={x['uid']:x for x in json.load(open(LAB+'/obja/index.json')) if isinstance(x,dict)}
for p in sys.argv[1:]:
    for u in I:
        if u.startswith(p):
            subprocess.run(['curl','-sL','-m','400','-o',LAB+f'/obja/glb/{p}.glb','https://huggingface.co/datasets/allenai/objaverse/resolve/main/'+P[u]])
            x=I[u]; print(p,u,x['lic'],x['user'],x['name'],'|',x['desc'][:300].replace('\n',' '))
