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
# girths in cm at 1.80 m for a sprinting raider and a corner who lifts men off the mat (ANSUR II, the fit and the muscular thirds); limbs relaxed
LEAN=dict(neck=38.5,chest=99,waist=74,hip=96,arm=32.5,forearm=27.8,thigh=59,calf=38.5)
FULL=dict(neck=43.5,chest=112,waist=87,hip=106,arm=37.5,forearm=31.2,thigh=67,calf=42.5)
# joint spacings in hundredths of the height
FINE=dict(shoulder=19.9,uparm=16.6,forearm=15.4,hips=9.5,thigh=24.2,shank=24.4,spine=28.)
WIDE=dict(shoulder=20.8,uparm=16.4,forearm=15.2,hips=9.8,thigh=23.9,shank=24.1,spine=28.4)
between=lambda a,b,t:{k:a[k]+(b[k]-a[k])*t for k in a}
def girths(p): g=between(LEAN,FULL,p['power']); s=(p['height']/1.80)**.8; g={k:v*s for k,v in g.items()}; g['waist']+=p['belly']*.6; return g
def frame(p): return between(FINE,WIDE,p['power'])
