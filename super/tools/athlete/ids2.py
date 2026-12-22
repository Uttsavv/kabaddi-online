from sheet import *
L=lod(1); S=L['shape_vectors'][:45]/100; V=L['base_shape']/100; F=L['faces']
hf=F[(V[F][:,:,1]>1.5).all(1)]
reset(); m=mat_clay(); lights()
rng=np.random.default_rng(11); C=np.zeros((40,45))
for k in range(40):
    c=np.zeros(45); c[20:40]=rng.normal(0,1.1,20); c[20]=rng.normal(-.1,.6); c[21]=rng.normal(.8,.9); c[22]=rng.normal(.7,1); c[24]=rng.normal(-2,.6)
    C[k]=c; v=V+np.tensordot(c,S,1); add(v-[0,1.6,0],hf,m,((k%10)*.22,0,-(k//10)*.31),.5)
np.save('out/ids2.npy',C)
render('out/ids2.png',2000,1240,(.99,-.45),2.2,12)
