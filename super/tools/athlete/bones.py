BONES=[('hips',None),('spine1','hips'),('spine2','spine1'),('chest','spine2'),('neck','chest'),('head','neck'),('jaw','head')]
for S in 'LR':
    BONES+=[('clav'+S,'chest'),('upperArm'+S,'clav'+S),('upperTwist'+S,'upperArm'+S),('foreArm'+S,'upperArm'+S),('foreTwist'+S,'foreArm'+S),('hand'+S,'foreArm'+S),('thumb1'+S,'hand'+S),('thumb2'+S,'thumb1'+S),('index1'+S,'hand'+S),('index2'+S,'index1'+S),('fingers1'+S,'hand'+S),('fingers2'+S,'fingers1'+S)]
for S in 'LR': BONES+=[('thigh'+S,'hips'),('thighTwist'+S,'thigh'+S),('calf'+S,'thigh'+S),('foot'+S,'calf'+S),('toe'+S,'foot'+S)]
BN=[b for b,_ in BONES]; BI={b:i for i,b in enumerate(BN)}; PAR=[-1 if p is None else BI[p] for _,p in BONES]
SRC={'hips':'root','spine1':'c_spine1','spine2':'c_spine2','chest':'c_spine3','neck':'c_neck','head':'c_head','jaw':'c_jaw'}
for S,s in(('L','l_'),('R','r_')):
    for a,b in dict(clav='clavicle',upperArm='uparm',upperTwist='uparm',foreArm='lowarm',foreTwist='lowarm',hand='wrist',thumb1='thumb1',thumb2='thumb2',index1='index1',index2='index2',fingers1='middle1',fingers2='middle2',thigh='upleg',thighTwist='upleg',calf='lowleg',foot='foot',toe='ball').items(): SRC[a+S]=s+b
