from mh import *
from collections import defaultdict
def holes(L):
    T=L['texcoords']; TF=L['texcoord_faces']; F=L['faces']; E=defaultdict(list)
    for i,t in enumerate(TF):
        for a,b in((0,1),(1,2),(2,0)): E[tuple(sorted((int(t[a]),int(t[b]))))].append(i)
    ln=lambda e:np.linalg.norm(T[e[0]]-T[e[1]])
    ed=lambda i:[tuple(sorted((int(TF[i][a]),int(TF[i][b])))) for a,b in((0,1),(1,2),(2,0))]
    out={}
    for n,c,th in(('eyeR',(.195,.176),.0034),('eyeL',(.308,.176),.0034),('mouth',(.25,.305),.0085)):
        s=int(np.argmin(np.linalg.norm(T[TF].mean(1)-c,axis=1))); S={s}
        for start in sorted(ed(s),key=ln)[1:]:
            cur,e=s,start
            while ln(e)>th:
                j=[k for k in E[e] if k!=cur][0]; S.add(j); cur,e=j,sorted([q for q in ed(j) if q!=e],key=ln)[1]
        ct=defaultdict(int)
        for i in S:
            for a,b in((0,1),(1,2),(2,0)): ct[tuple(sorted((int(F[i][a]),int(F[i][b]))))]+=1
        bd=[e for e,k in ct.items() if k==1]; nb=defaultdict(list)
        for a,b in bd: nb[a].append(b); nb[b].append(a)
        assert all(len(v)==2 for v in nb.values()),n
        loop=[bd[0][0]]; prev=None
        while True:
            q=[x for x in nb[loop[-1]] if x!=prev][0]; prev=loop[-1]
            if q==loop[0]: break
            loop.append(q)
        assert len(loop)==len(bd); out[n]=(sorted(S),np.array(loop))
    return out
if __name__=='__main__':
    L=lod(1); 
    for b in('raider','raider2','corner','cover','tall'):
        z=np.load(f'out/b_{b}.npz'); X=z['x']; J=z['J']
        for n,(S,lp) in holes(L).items():
            P=X[lp]; print(b,n,len(S),len(lp),'size mm',(np.ptp(P,0)*1000).round(1), 'dist eye', (np.linalg.norm(P-J[JI['l_eye' if n=='eyeL' else 'r_eye']],axis=1)*1000)[[0,len(lp)//3,len(lp)//2]].round(1), 'range',(np.linalg.norm(P-J[JI['l_eye' if n=='eyeL' else 'r_eye']],axis=1)*1000).min().round(1),(np.linalg.norm(P-J[JI['l_eye' if n=='eyeL' else 'r_eye']],axis=1)*1000).max().round(1))
