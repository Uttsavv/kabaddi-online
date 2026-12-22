"""The fourteen players. Each side stands in the order of ROLES in src/contract.ts; names and faces follow studio/athlete/roster.json and art/Portraits.png."""
import json,os
import numpy as np
REPO=os.path.abspath(__file__).split('/super/')[0]
# stature m, strength 0 raider to 1 corner, extra waist cm, skin tone in linear light
_=lambda *a:dict(zip(('id','number','role','height','power','belly','tone'),a))
P=[_('dev',3,'leftCorner',1.81,1.05,3.0,(.475,.249,.145)),
 _('kiran',10,'raider',1.69,.02,0,(.505,.288,.184)),
 _('manoj',11,'leftCover',1.77,.48,.5,(.491,.261,.158)),
 _('arjun',7,'raider',1.83,.30,0,(.499,.273,.168)),
 _('rohit',4,'rightCover',1.79,.36,0,(.505,.293,.193)),
 _('vivek',9,'allRounder',1.78,.80,1.5,(.451,.232,.135)),
 _('sanjay',5,'rightCorner',1.75,.78,0,(.497,.267,.161)),
 _('imran',2,'leftCorner',1.80,1.10,3.5,(.414,.208,.117)),
 _('yash',8,'raider',1.68,.05,0,(.436,.221,.126)),
 _('omkar',12,'leftCover',1.74,.42,0,(.459,.236,.139)),
 _('aman',22,'raider',1.85,.22,0,(.495,.265,.160)),
 _('lakshay',15,'rightCover',1.82,.52,0,(.341,.161,.087)),
 _('harsh',1,'allRounder',1.76,.74,1.0,(.502,.277,.172)),
 _('tej',6,'rightCorner',1.83,.95,2.0,(.484,.254,.149))]
BY={p['id']:p for p in P}
for r in json.load(open(REPO+'/studio/athlete/roster.json')): BY[r['name'].split()[0].lower()].update(name=r['name'],cut=r['cut'],beard=r['beard'],shoe=tuple(int(r['shoe'][i:i+2],16)/255 for i in(0,2,4)))
IDS=[p['id'] for p in P]
# girths in cm at 1.78 m for a raider of about 73 kg and a corner of about 88 kg; limbs relaxed
LEAN=dict(neck=37.5,chest=98,waist=77,hip=93,arm=31.5,forearm=27.5,thigh=55.5,calf=37.5,shoulder=48.5)
FULL=dict(neck=41,chest=107.5,waist=86,hip=100.5,arm=35.5,forearm=30.2,thigh=61,calf=40.8,shoulder=51.5)
def girths(p):
    s=(p['height']/1.78)**.75; g={k:(LEAN[k]+(FULL[k]-LEAN[k])*p['power'])*s for k in LEAN}; g['waist']+=p['belly']; return g
