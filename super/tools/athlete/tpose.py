import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
from mh import *; from bones import *
HUNG=(.880,.078,-.468) # collar bones as they lie with the arms down, which is where a player's arms are nearly all the time
def skel(P,I=None):
    m=model(3,False); _,s=m(torch.zeros(1,45) if I is None else I,P,None); return s[:,:,:3]/100
TUCK,LIFT=9.,2. # degrees the pelvis tips under and the breastbone comes up from the way the scanned man stood
EAR,NAPE=.052,.034 # metres the skull and the neck joint sit in front of the hips
def tipped(q,a):
    """turn a about the axis from side to side, before q"""
    a=np.radians(a)/2; w=torch.tensor([np.sin(a),0,0,np.cos(a)],dtype=q.dtype); x1,y1,z1,w1=w; x2,y2,z2,w2=q; return torch.stack([w1*x2+x1*w2+y1*z2-z1*y2,w1*y2-x1*z2+y1*w2+z1*x2,w1*z2+x1*y2-y1*x2+z1*w2,w1*w2-x1*x2-y1*y2-z1*z2])
def solve(P0,iters=500,keep=()):
    """pose params (keeps scale entries of P0) giving a contract T-pose"""
    names=[n for n in PN[3:68]]; free=torch.tensor([PI[n] for n in PN[30:68] if 'flexible' not in n]+[PI['root_rx']]+[PI[n] for n in('spine_bend0','spine_bend1','neck_bend','head_bend') if n not in keep])
    base=P0.clone(); base[0,:130]=0
    for n in keep: base[0,PI[n]]=P0[0,PI[n]]
    m1=model(1,False); s0=m1(torch.zeros(1,45),base,None)[1][0,:,3:7].detach(); turned={n:tipped(s0[JI[n]],a) for n,a in(('root',-TUCK),('c_spine3',-LIFT),('c_head',0.))}
    x=torch.zeros(len(free),requires_grad=True); opt=torch.optim.Adam([x],lr=.03)
    J=JI
    def dirn(s,a,b): d=s[:,J[b]]-s[:,J[a]]; return d/d.norm(dim=-1,keepdim=True)
    for it in range(iters):
        if it==iters*2//3: opt.param_groups[0]['lr']=.006
        p=base.clone(); p[0,free]=x
        q=p.repeat(5,1)
        for k,n in enumerate(['l_elbow_bend','r_elbow_bend','l_knee_bend','r_knee_bend']): q[k+1,PI[n]]=q[k+1,PI[n]]+.4
        s=skel(q); L=0
        for sd,sg in(('l_',1.),('r_',-1.)):
            X=torch.tensor([sg,0,0]);
            for a,b in(('uparm','lowarm'),('lowarm','wrist'),('wrist','middle1')): L=L+((dirn(s[:1],sd+a,sd+b)-X)**2).sum()
            for a,b in(('upleg','lowleg'),('lowleg','foot')): L=L+((dirn(s[:1],sd+a,sd+b)-torch.tensor([0.,-1,0]))**2).sum()
            f=dirn(s[:1],sd+'foot',sd+'ball')[0]; L=L+(f[0]-sg*.06)**2+(f[1]+.31)**2*2
            k=dirn(s[:1],sd+'pinky1',sd+'index1')[0]; L=L+(k[1]**2+(k[2]-1)**2)
            i=1 if sd=='l_' else 2; d=s[i,J[sd+'wrist']]-s[0,J[sd+'wrist']]; d=d/(d.norm()+1e-6); L=L+.5*d[1]**2
            d=s[i+2,J[sd+'foot']]-s[0,J[sd+'foot']]; d=d/(d.norm()+1e-6); L=L+.5*d[0]**2
            c=dirn(s[:1],sd+'clavicle',sd+'uparm')[0]; L=L+3*((c-torch.tensor([sg*HUNG[0],HUNG[1],HUNG[2]]))**2).sum()
        t=dirn(s[:1],'root','c_spine3')[0]; L=L+t[2]**2*2; S1=m1(torch.zeros(1,45),p,None)[1][0]; L=L+sum(4*(1-(S1[JI[n],3:7]*q_).sum()**2) for n,q_ in turned.items()); z_=lambda n:(S1[JI[n],2]-S1[JI['root'],2])/100; L=L+30*((z_('c_head')-EAR)**2+(z_('c_neck')-NAPE)**2)
        L=L+.002*(x**2).sum()+.05*((p[0,PI["spine_bend0"]]**2+p[0,PI["spine_bend1"]]**2)); opt.zero_grad(); L.backward(); opt.step()
    p=base.clone(); p[0,free]=x.detach(); print('tpose loss',float(L.detach())); return p,s.detach()
if __name__=='__main__':
    p,s=solve(torch.zeros(1,204)); print({PN[i]:round(float(p[0,i]),2) for i in range(130) if abs(p[0,i])>.03})
    for b in BN: print(b,(s[0,JI[SRC[b]]]).numpy().round(3))
    d=(s[1]-s[0])[JI['l_wrist']]; print('elbow+',d, 'knee+',(s[3]-s[0])[JI['l_foot']])
