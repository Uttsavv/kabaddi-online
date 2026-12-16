"""Blender 4.5 background cook. Pass the MHR JSON stem after --."""
import bpy, sys, json
import numpy as np
from pathlib import Path

src = sys.argv[sys.argv.index('--')+1]
roster = '--roster' in sys.argv
data = json.loads(Path(src+'.json').read_text())
body = data['parts'][0]
xyz = np.array(body['pos'])
rest = xyz.copy()
floor = xyz[:,1].min()
x, h, z = xyz.copy().T
h -= floor
a = abs(x)


def bell(x,c,r):
    return np.exp(-((x-c)/r)**2)


def fade(x,l,r):
    t = np.clip((x-l)/(r-l),0,1)
    return t*t*(3-2*t)


# Local muscle bellies and fitted cloth. No joint translations or limb stretching.
n = np.array(body['nrm'])
torso = fade(h,.99,1.04)*fade(h,1.54,1.49)*fade(a,.23,.15)
arm = fade(a,.13,.23)*fade(h,1.30,1.39)
low = fade(h,1.06,.93)
d = torso*(.009+.009*bell(h,1.36,.095)+.008*bell(h,1.10,.075))
d += arm*(.014*bell(a,.22,.07)+.013*bell(a,.347,.08)+.006*bell(a,.565,.06))
d += low*(.007*bell(h,.36,.08)+.008*bell(h,.656,.09)+.012*bell(h,.89,.12))
d += low*fade(h,.70,.738)*(.009+.004*bell(h,.75,.024))
d += .003*bell(h,.234,.011) + .003*bell(a,.717,.027)*arm
d += torso*.003*np.sin(h*114+18*x)*bell(h,1.106,.07)
if roster:
    # Gather at waist and sleeve hems, easing out into the rib cage and biceps.
    d += torso*(.0045*np.sin(116*h+33*a+9*z)*bell(h,1.09,.079)
                +.004*bell(h,1.034,.016)+.002*bell(h,1.021,.006))
    d += arm*(.005*bell(a,.317,.013)+.002*np.sin(155*a+31*z)*bell(a,.283,.045))
    d += low*(.004*bell(h,.744,.014)+.003*np.sin(122*a+25*h)*bell(h,.839,.10))
    d += .004*bell(h,.998,.013)*fade(a,.21,.16)
# Taper the inner thighs without crossing the midline.
offset = n*d[:,None]
offset[:,0] *= np.where(h<1,fade(a,.015,.057),1)
xyz += offset
# Swept crop, close around the ears with height over the forehead.
crown = fade(h,1.69,1.755)
crest = 0 if roster else crown*(.65+.35*fade(z,.018,.09))
xyz[:,1] += crest*(.026+.004*np.sin(233*x-63*z))
xyz[:,0] += crest*(-.012+.008*np.tanh(x/.03))
xyz[:,2] += crest*(.016*fade(z,.032,.094)-.009)
# Replace the forefoot with court shoes. Keep a sock overlap inside the collar.
faces = np.array(body['idx']).reshape(-1,3)
faces = faces[h[faces].max(1)>.074]
xyz[h<.078,2] = np.minimum(xyz[h<.078,2],.005)
xyz[h<.078,1] = np.maximum(xyz[h<.078,1],floor+.045)
body.update(name='SuperHero_Court',pos=xyz.round(6).tolist(),idx=faces.ravel().tolist(),
            mat={'map':src+'-home.png','kitmask':src+'-dye.png','color':'#ffffff'})
# Weld UV seams for normals only. Keep indices identical for every corrective.
verts, remap = np.unique(xyz,axis=0,return_inverse=True)
remap = remap.ravel()
mesh = bpy.data.meshes.new('Fitted strip')
mesh.from_pydata(verts.tolist(), [], remap[faces].tolist())
mesh.update()
norm = np.empty(len(verts)*3,np.float32)
mesh.vertices.foreach_get('normal',norm)
norm = norm.reshape(-1,3)[remap]
missing = np.linalg.norm(norm,axis=1)<.5
norm[missing] = n[missing]
body['nrm'] = norm.round(5).tolist()

if roster:
    sys.path.insert(0,str(Path(__file__).resolve().parent))
    from roster import portrait
    players = json.loads(Path('studio/athlete/roster.json').read_text())
    body['roster'] = [{k:p[k] for k in ('name','height','cut','beard')} for p in players]
    # The shared Blender mesh gives each identity key its own split-normal delta.
    for i,player in enumerate(players):
        delta = portrait(player,rest,xyz,n,floor)
        changed = np.abs(delta).max(1)>.00008
        delta[~changed] = 0
        unique = np.zeros_like(verts)
        unique[remap] = xyz + delta
        mesh.vertices.foreach_set('co',unique.astype(np.float32).ravel())
        mesh.update()
        shape = np.empty(len(verts)*3,np.float32)
        mesh.vertices.foreach_get('normal',shape)
        dn = shape.reshape(-1,3)[remap]-norm
        dn[(np.abs(dn).max(1)<.008)|missing] = 0
        body['morphs'].append(dict(name='Player_'+str(i),pos=delta.round(5).tolist(),nrm=dn.round(4).tolist()))

# Cross sections from heel counter to toe bumper. Each band has its own
# palette swatch. Feet roll onto the ball through the flexible forefoot.
palette = [(24,28,39),(244,235,208),(255,108,20),(55,64,82),(251,178,45)]
image = bpy.data.images.new('Court shoe swatches',width=80,height=16)
image.pixels = [v for _ in range(16) for c in palette for _ in range(16) for v in (*[k/255 for k in c],1)]
image.filepath_raw = src+'-shoes.png'
image.file_format = 'PNG'
image.save()
shoe = dict(name='Shoes', pos=[], uv=[], si=[], sw=[], idx=[], mat={'map':image.filepath_raw,'color':'#ffffff'})
if roster:
    shoe['mat']['map'] = src+'-faces.jpg'
sections = [(-.116,.015,.067),(-.106,.036,.108),(-.075,.044,.121),(-.038,.046,.119),
            (.004,.044,.115),(.032,.043,.104),(.055,.047,.089),(.078,.052,.075),
            (.099,.056,.066),(.132,.058,.061),(.157,.051,.055),(.175,.037,.049),(.184,.014,.041)]


def panel(points, color):
    ids = []
    for u,v,w in points:
        key = (u,v,w,color)
        if key not in lookup:
            lookup[key] = len(shoe['pos'])
            shoe['pos'].append([side*(.082+u+.065*(w+.045)),floor+v-.012,w])
            shoe['uv'].append([.5+(color+.5)/16, .25-1/128] if roster else [(color+.5)/len(palette),.5])
            toe = float(fade(w,.074,.148))
            shoe['si'].append(['foot_'+suffix,'ball_'+suffix])
            shoe['sw'].append([1-toe,toe])
        ids.append(lookup[key])
    if side<0: ids.reverse()
    for i in range(1,len(ids)-1):
        shoe['idx'].extend([ids[0],ids[i],ids[i+1]])


for side,suffix in [(1,'l'),(-1,'r')]:
    lookup = {}
    rings = []
    for w,r,t in sections:
        lift = .012*fade(w,.125,.184)+.004*fade(-w,.084,.116)
        half = [(0,0),(.92,0),(1,.009),(1,.021),(.94,.025),(.91,t*.73),(.53,t*.96),(0,t)]
        if roster:
            # Rounded bumper, narrow midfoot, raised heel counter, flex grooves.
            r *= 1-.065*bell(w,.011,.046)
            half = [(0,0),(.79,0),(.98,.006),(1,.014),(.975,.023),(.94,.026),
                    (.92,t*.63),(.83,t*.81),(.54,t*.95),(.32,t*.99),(0,t)]
        rings.append([(u*r,v+lift,w) for u,v in half+[(-u,v) for u,v in half[-2:0:-1]]])
    for j,(front,back) in enumerate(zip(rings[1:],rings)):
        for i in range(len(back)):
            band = min(i,13-i)
            color = [0,0,1,4,2,2,3][band]
            if band>=4 and (j in (0,1,10,11) or j==3): color=0
            if band==4 and j in (5,7): color=1
            if band==6: color=0
            if roster:
                band = min(i,19-i)
                color = [0,0,0,1,1,2,5,5,0,0][band]
                if band==2 and j in (2,3,4,8,9): color=4
                if band==4 and j in (1,2,3,4): color=2
                if band in (5,6,7) and j in (0,1,10,11): color=0
                if band==7 and j<4: color=0
                if band==6 and j in (2,3,4): color=2
                if band==5 and j==3: color=0
                if band in (6,7) and j in (5,7): color=2
                if band==7 and j in (4,6): color=7
                if band>7 and j in (0,1,10,11): color=2
            k = (i+1)%len(back)
            panel([back[i],back[k],front[k],front[i]],color)
    # Flat laces follow the top of the tongue. Keep the instep flexible.
    for j in (4,5,6,7):
        w,r,t = sections[j]
        nw,nr,nt = sections[j+1]
        if roster:
            for direction in (-1,1):
                def cross(s,edge):
                    f = .5+.33*s*direction+.112*edge
                    v = (t+(nt-t)*f)*(1-.051*abs(s))+.0028+.0008*direction
                    return (s*.56*(r+(nr-r)*f),v,w+(nw-w)*f)
                for l in (-1,-.5,0,.5):
                    panel([cross(l,-1),cross(l,1),cross(l+.5,1),cross(l+.5,-1)],1)
            continue
        for u in (.25,.71):
            def lace(s,f):
                return (s*.49*(r+(nr-r)*f), (t+(nt-t)*f)*(1-.035*abs(s))+.002, w+(nw-w)*f)
            for l in (-1,0):
                panel([lace(l,u-.11),lace(l,u+.11),lace(l+1,u+.11),lace(l+1,u-.11)],1)
    panel(rings[0][::-1],0)
    panel(rings[-1],0)
data['parts'].append(shoe)
if roster:
    from eyes import corneas
    from expressions import expressions
    eyes = corneas(body,rest,floor,faces,src)
    expressions(body,eyes,floor)
    data['parts'].append(eyes)
Path(src+'-kit.json').write_text(json.dumps(data))
