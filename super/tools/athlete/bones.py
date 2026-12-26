BONES=[('hips',None),('spine1','hips'),('spine2','spine1'),('chest','spine2'),('neck','chest'),('head','neck'),('jaw','head')]
for S in 'LR':
    BONES+=[('clav'+S,'chest'),('upperArm'+S,'clav'+S),('upperTwist'+S,'upperArm'+S),('foreArm'+S,'upperArm'+S),('foreTwist'+S,'foreArm'+S),('hand'+S,'foreArm'+S),('thumb1'+S,'hand'+S),('thumb2'+S,'thumb1'+S),('index1'+S,'hand'+S),('index2'+S,'index1'+S),('fingers1'+S,'hand'+S),('fingers2'+S,'fingers1'+S)]
for S in 'LR': BONES+=[('thigh'+S,'hips'),('thighTwist'+S,'thigh'+S),('calf'+S,'thigh'+S),('foot'+S,'calf'+S),('toe'+S,'foot'+S)]
for S in 'LR': BONES+=[('thumb3'+S,'thumb2'+S),('index3'+S,'index2'+S),('fingers3'+S,'fingers2'+S)]+[(f'{f}{i}{S}',f'{f}{i-1}{S}' if i>1 else 'hand'+S) for f in('ring','little') for i in(1,2,3)]
BN=[b for b,_ in BONES]; BI={b:i for i,b in enumerate(BN)}; PAR=[-1 if p is None else BI[p] for _,p in BONES]
SRC={'hips':'root','spine1':'c_spine1','spine2':'c_spine2','chest':'c_spine3','neck':'c_neck','head':'c_head','jaw':'c_jaw'}
for S,s in(('L','l_'),('R','r_')):
    for a,b in dict(clav='clavicle',upperArm='uparm',upperTwist='uparm',foreArm='lowarm',foreTwist='lowarm',hand='wrist',thumb1='thumb1',thumb2='thumb2',index1='index1',index2='index2',fingers1='middle1',fingers2='middle2',thumb3='thumb3',index3='index3',fingers3='middle3',**{f'ring{i}':f'ring{i}' for i in(1,2,3)},**{f'little{i}':f'pinky{i}' for i in(1,2,3)},thigh='upleg',thighTwist='upleg',calf='lowleg',foot='foot',toe='ball').items(): SRC[a+S]=s+b
HAND={S:['hand'+S]+[f'{f}{i}{S}' for f in('thumb','index','fingers','ring','little') for i in(1,2,3)] for S in 'LR'}
