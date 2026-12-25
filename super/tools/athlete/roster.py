"""The fourteen players. Each side stands in the order of ROLES in src/contract.ts; names and faces follow studio/athlete/roster.json and art/Portraits.png."""
import json,os
import numpy as np
REPO=os.path.abspath(__file__).split('/super/')[0]
# stature m, strength 0 raider to 1 corner, extra waist cm, skin tone in linear light
_=lambda *a:dict(zip(('id','number','role','height','power','belly','tone'),a))
P=[_('arjun',7,'raider',1.83,.30,0,(.499,.273,.168)),
 _('kiran',10,'raider',1.69,.02,0,(.505,.288,.184)),
 _('dev',3,'leftCorner',1.86,1.05,3.0,(.475,.249,.145)),
 _('manoj',11,'leftCover',1.78,.48,.5,(.491,.261,.158)),
 _('rohit',4,'rightCover',1.87,.36,0,(.505,.293,.193)),
 _('vivek',9,'allRounder',1.79,.80,1.5,(.451,.232,.135)),
 _('sanjay',5,'rightCorner',1.73,.78,0,(.497,.267,.161)),
 _('imran',2,'leftCorner',1.91,1.10,3.5,(.414,.208,.117)),
 _('yash',8,'raider',1.68,.05,0,(.436,.221,.126)),
 _('omkar',12,'leftCover',1.74,.42,0,(.459,.236,.139)),
 _('lakshay',15,'rightCover',1.92,.52,0,(.341,.161,.087)),
 _('tej',6,'rightCorner',1.84,.95,2.0,(.484,.254,.149)),
 _('harsh',1,'allRounder',1.76,.74,1.0,(.502,.277,.172)),
 _('aman',22,'raider',1.89,.22,0,(.495,.265,.160))]
BY={p['id']:p for p in P}
for r in json.load(open(REPO+'/studio/athlete/roster.json')): BY[r['name'].split()[0].lower()].update(name=r['name'],cut=r['cut'],beard=r['beard'],shoe=tuple(int(r['shoe'][i:i+2],16)/255 for i in(0,2,4)))
IDS=[p['id'] for p in P]
# cm at 1.80 m on the T-pose for a raider and a corner, set where dimensions.py puts each man among the fit men of his height
LEAN=dict(neck=37.2,chest=104,waist=72.5,hip=95,arm=32.2,forearm=29.3,thigh=61.5,calf=40,wrist=17.2,seatwide=33.2,seatdeep=25.4,chestdeep=24.4)
FULL=dict(neck=42,chest=117,waist=87,hip=105,arm=37.2,forearm=33,thigh=68.5,calf=43.5,wrist=18.8,seatwide=36.6,seatdeep=28.4,chestdeep=28)
# joint spacings, hand and foot in hundredths of the height
FINE=dict(shoulder=19.9,uparm=16.5,forearm=15.0,hips=9.5,thigh=24.2,shank=24.4,spine=28.,hand=10.6,foot=15.2)
WIDE=dict(shoulder=20.8,uparm=16.3,forearm=14.9,hips=9.8,thigh=23.9,shank=24.1,spine=28.4,hand=10.8,foot=15.5)
between=lambda a,b,t:{k:a[k]+(b[k]-a[k])*t for k in a}
def girths(p): g=between(LEAN,FULL,p['power']); s=(p['height']/1.80)**.8; g={k:v*s for k,v in g.items()}; g['waist']+=p['belly']*.6; return g
def frame(p): return between(FINE,WIDE,p['power'])
