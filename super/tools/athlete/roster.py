"""The fourteen players. Each side stands in the order of ROLES in src/contract.ts; names and faces follow studio/athlete/roster.json and art/Portraits.png."""
import json,os
import numpy as np
REPO=os.path.abspath(__file__).split('/super/')[0]
# stature m, strength 0 raider to 1 corner, extra waist cm, skin tone in linear light
_=lambda *a:dict(zip(('id','number','role','height','power','belly','tone'),a))
P=[_('arjun',7,'raider',1.83,.30,0,(.352,.182,.104)),
 _('kiran',10,'raider',1.69,.02,0,(.415,.232,.143)),
 _('dev',3,'leftCorner',1.86,.92,.85,(.205,.099,.056)),
 _('manoj',11,'leftCover',1.78,.48,.5,(.300,.152,.086)),
 _('rohit',4,'rightCover',1.87,.36,0,(.440,.258,.168)),
 _('vivek',9,'allRounder',1.79,.80,1.5,(.178,.086,.050)),
 _('sanjay',5,'rightCorner',1.73,.78,0,(.262,.130,.073)),
 _('imran',2,'leftCorner',1.91,.92,4.0,(.385,.212,.130)),
 _('yash',8,'raider',1.68,.05,0,(.158,.076,.045)),
 _('omkar',12,'leftCover',1.74,.42,0,(.128,.062,.038)),
 _('lakshay',15,'rightCover',1.92,.52,0,(.222,.106,.059)),
 _('tej',6,'rightCorner',1.84,.86,2.0,(.405,.222,.134)),
 _('harsh',1,'allRounder',1.76,.74,1.0,(.240,.120,.068)),
 _('aman',22,'raider',1.89,.22,0,(.325,.166,.094))]
BY={p['id']:p for p in P}
for r in json.load(open(REPO+'/studio/athlete/roster.json')): BY[r['name'].split()[0].lower()].update(name=r['name'],cut=r['cut'],beard=r['beard'],**{k:tuple(int(r[k][i:i+2],16)/255 for i in(0,2,4)) for k in('shoe','band')})
for k,v in dict(kiran=.65,yash=.65,manoj=.75).items(): BY[k]['gaunt']=v # cm off the cheek
IDS=[p['id'] for p in P]
# cm at 1.80 m on the T-pose for a raider and a corner: men who wrestle for a living, thicker than the fit men of dimensions.py from the waist up
LEAN=dict(neck=40.5,chest=110,waist=77.5,hip=95.5,arm=38,forearm=32.4,thigh=62.5,calf=40.5,wrist=17.8,ankle=22.2,seatwide=33,seatdeep=24.4,chestdeep=25.4)
FULL=dict(neck=45.5,chest=124,waist=88.5,hip=104.5,arm=43,forearm=35.3,thigh=69.5,calf=43.8,wrist=19.2,ankle=23.9,seatwide=36,seatdeep=26.8,chestdeep=29.4)
# joint spacings, hand and foot in hundredths of the height
FINE=dict(neck=6.7,shoulder=21.0,uparm=16.5,forearm=15.0,hips=9.5,thigh=24.8,shank=24.6,spine=28.3,hand=10.6,foot=15.2)
WIDE=dict(neck=6.4,shoulder=21.75,uparm=16.3,forearm=14.9,hips=9.8,thigh=24.5,shank=24.4,spine=28.7,hand=10.8,foot=15.5)
between=lambda a,b,t:{k:a[k]+(b[k]-a[k])*t for k in a}
def girths(p): g=between(LEAN,FULL,p['power']); s=(p['height']/1.80)**.8; g={k:v*s for k,v in g.items()}; g['waist']+=p['belly']*.6; return g
def frame(p): return between(FINE,WIDE,p['power'])
