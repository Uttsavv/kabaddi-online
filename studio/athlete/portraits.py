"""Four by four atlas. Fourteen head islands and the shoe colour swatches."""
import json
from pathlib import Path
import numpy as np
from scipy.ndimage import distance_transform_edt
from PIL import Image

PLAYERS = json.loads(Path(__file__).with_name('roster.json').read_text())


def fade(x, low, high):
    t = np.clip((x-low)/(high-low), 0, 1)
    return t*t*(3-2*t)


# MHR facial landmarks in millimetres in the unscaled bind pose, relative
# to the sole. Eye and mouth corners register the portrait to the actual loops.
ANCHORS = {
    10:(0,1711), 9:(0,1679), 168:(0,1664), 6:(0,1656), 5:(0,1638),
    1:(0,1627), 2:(0,1620), 0:(0,1603), 13:(0,1597), 17:(0,1588), 152:(0,1546)
}
for left,right,x0,h0 in [
        (33,263,47,1662),(133,362,17,1661),(159,386,32,1667.5),
        (145,374,32,1657.5),(468,473,32,1662.5),
        (107,336,15,1679),(105,334,42,1682),(70,300,58,1676),
        (98,327,17,1623),(49,279,18,1630),(60,290,10,1624),
        (61,291,25,1594),(40,270,17,1601),(91,321,17,1592),
        (127,356,73,1655),(93,323,73,1625),(58,288,69,1595),
        (172,397,64,1575),(136,365,54,1564),(150,379,42,1557),(148,377,19,1549)]:
    ANCHORS[left],ANCHORS[right] = (-x0,h0),(x0,h0)


def projection(x,h):
    # Evaluate all portraits in one smooth surface fit. Restrict the projection
    # to the front of the head and feather the result behind the cheekbones.
    from scipy.interpolate import RBFInterpolator
    refs = Path(__file__).resolve().parents[2]/'art'
    landmarks = json.loads((refs/'Portraits.json').read_text())
    uv = np.array([[p[str(k)] for p in landmarks] for k in ANCHORS])
    surface = RBFInterpolator(np.array(list(ANCHORS.values())),uv,smoothing=1.4)
    coords = np.stack([x*1000,h*1000],1)
    samples = np.concatenate([surface(q) for q in np.array_split(coords,48)])
    source = np.asarray(Image.open(refs/'Portraits.png').convert('RGB'))
    return samples, source



def paint_eyes(src):
    # A 36 by 18 mm patch. The lids crop the iris and shade the top of the
    # sclera. Fine radial fibres stop at the pupil and darker limbal ring.
    y,x = np.mgrid[9:-9:256j,-18:18:512j]
    r,theta = np.hypot(x,y-.61),np.arctan2(y-.61,x)
    rng = np.random.default_rng(33)
    grain = rng.normal(size=r.shape)
    sclera = np.array([171,154,144])*(1-.5*fade(abs(x),5,13))[:,:,None]
    sclera[:,:,0] += 18*fade(abs(x),8,13)
    strand = sum(np.cos(k*theta+np.sin(.92*r+phase)) for k,phase in
                 [(53,0),(77,1.7),(139,3.2),(215,4.9)])
    iris = np.array([65,43,31])*(1+.085*strand+.06*grain-.24*np.sin(theta))[:,:,None]
    iris *= (1-.66*fade(r,4.79,5.88))[:,:,None]
    iris += fade(r,2.72,2.31)[:,:,None]*(np.array([14,11,12])-iris)
    eye = iris+fade(r,5.78,6.12)[:,:,None]*(sclera-iris)
    eye *= (1-.57*fade(y+.024*x*x,.25,4.0)-.34*fade(-y+.013*x*x,2.3,4.8))[:,:,None]
    # Moist lid margins and warm eye corners. Keep a narrow reflected rim
    # below the iris and a soft lash shadow along the upper arch.
    edge = fade(-y+.014*x*x,3.36,4.5)
    eye += edge[:,:,None]*(np.array([103,55,42])-eye)
    eye += (12*np.exp(-((y-.014*x*x+3.6)/.23)**2))[:,:,None]
    catch = np.hypot(x+1.7,y-1.7)
    eye += (fade(catch,.82,.29)*.76+.21*fade(np.hypot(x-2.5,y-1.7),.53,.21))[:,:,None]*232
    Image.fromarray(eye.clip(0,255).astype(np.uint8)).save(src+'-eyes.png')


def paint_faces(src, data, rgb, small):
    # MHR's head occupies the top left quadrant. Preserve the UV layout.
    paint_eyes(src)
    iy, ix = data['row'], data['column']
    use = (iy<512)&(ix<512)
    ij = iy[use], ix[use]
    xyz = data['points']
    x,y,z = xyz[use].T
    h, a = y-xyz[:,1].min(), abs(x)
    empty = np.ones((512,512),bool)
    empty[ij] = False
    nearest = tuple(distance_transform_edt(empty, return_distances=False, return_indices=True))
    atlas = np.zeros((2048,2048,3),np.uint8)
    noise = np.random.default_rng(17).normal(size=x.size)
    from scipy.ndimage import map_coordinates
    samples,source = projection(x,h)
    # The projected portrait includes an open eye. Keep its pupil and
    # sclera off the moving lids, including the texture filtering margin.
    rest = np.asarray(json.loads(Path(src+'.json').read_text())['parts'][0]['pos'])
    start,count = (32,26) if len(rest)>8000 else (24,16)
    rim = rest[start:start+count].copy()
    rim[:,1] -= rest[:,1].min()
    def margin(points):
        points = points[np.argsort(abs(points[:,0]))]
        return np.interp(a,abs(points[:,0]),points[:,1])
    upper = margin(rim[rim[:,1]>1.661])
    lower = margin(rim[rim[:,1]<=1.661])
    above = h>(upper+lower)*.5
    dist = np.maximum(h-upper,lower-h)
    socket = fade(z,.094,.107)*fade(a,.015,.020)*fade(a,.050,.045)
    lid = socket*fade(dist,.0039,.00065)
    lash = fade(dist,.00115,.0001)*np.where(above,.68,.25)
    # Rounded auricle boundary, with room for the helix above the canal.
    radius = np.hypot((z-.025)/.024,(h-1.633)/.039)
    temple = fade(radius,.87,1.13)
    temple = np.maximum(temple,1-fade(a,.060,.071))
    for i,p in enumerate(PLAYERS):
        row,column = divmod(i,4)
        col = rgb[use].copy()
        u,v = samples[:,i,:].T
        # Above the forehead, follow the vault towards the crown. Keep the
        # outer edge of the source silhouette out of the scalp texture.
        top = fade(h,1.705,1.745)
        u = u + top*(.51 + 3*x - u)
        v = v + top*(.124+2.2*(1.753-h)-v)
        uv = [(row+v.clip(.01,.99))*len(source)/4,(column+u.clip(.01,.99))*len(source)/4]
        face = np.stack([map_coordinates(source[:,:,k],uv,order=1) for k in range(3)],1).astype(float)
        # Match diffuse cheek colour to the neck, retaining natural variation
        # across the nose, brows, nasolabial folds, lips and beard.
        cheeks = (a>.024)&(a<.049)&(h>1.625)&(h<1.646)&(z>.097)
        tone = np.median(face[cheeks],axis=0)
        face *= np.clip(np.array([200,147,117])/tone,.80,1.29)
        warmth = .64+.17*fade(dist,0,.003)+.025*noise
        skin = np.array([191,132,102])*warmth[:,None]
        skin += lash[:,None]*(np.array([28,18,16])-skin)
        face += lid[:,None]*(skin-face)
        # Extend the sideburn and fade around the ear without projecting a
        # second ear or carrying the portrait background onto the temples.
        cut = p['cut']
        line = 1.587+.079*fade(z,-.031,.022)+.048*fade(z,.058,.105)-.022*fade(z,.036,.055)*fade(z,.075,.057)
        line += {'fringe':-.009,'crop':-.007,'buzz':.003,'brush':.006,'shaved':.018}.get(cut,0)
        line += .0017*noise+.002*np.sin(163*x+i)
        scalp = fade(h-line,-.014,.008)*temple
        if cut in ('fade','quiff','buzz','flat','ridge','crop','spikes','brush'):
            scalp *= .25+.75*fade(h,1.61,1.706)
        if cut=='shaved': scalp *= .035
        if cut=='buzz': scalp *= .77
        direction = 540*x + 280*z + 8*np.sin(38*x+i) + 4*np.sin(55*z)
        fibre = .12*np.sin(direction)+.1*np.sin(2.6*direction) + .19*noise
        hair = np.array([29,25,24])*(1+fibre)[:,None]
        # Sample the actual cheek growth along a side contour and taper at
        # the neck. Keep sideburns continuous with the temple fade.
        beard = {'full':.96,'round':.99,'boxed':.77,'taper':.92,'shadow':.22,
                 'short':.82,'chinstrap':.20,'walrus':.15,'circle':.10}.get(p['beard'],0)
        cheek = fade(h,1.531,1.558)*fade(h,1.605+.034*fade(a,.051,.071),1.568+.038*fade(a,.051,.071))
        cheek *= fade(z,.057-.034*fade(a,.025,.068),.096-.024*fade(a,.025,.068))
        sideburn = fade(a,.052,.066)*fade(z,.028,.057)*fade(z,.083,.062)
        sideburn *= fade(h,1.58,1.61)*fade(h,1.686,1.65)
        if cut=='shaved': sideburn *= fade(h,1.647,1.604)
        growth = np.maximum(scalp,beard*np.maximum(cheek,sideburn)*temple)
        col += growth[:,None]*(hair-col)
        col += (noise*4*growth)[:,None]
        weight = fade(z,.054,.097)*fade(a,.069,.054)*fade(h,1.537,1.561)
        weight *= fade(h,1.764,1.749)
        if cut=='shaved':
            weight *= fade(h,1.727,1.686)
        weight *= 1-fade(a,.020,.065)*fade(1.581-h,.0,.028)
        # Ease the side of the forehead into the hair rather than projecting
        # the rectangular edge of a source tile onto the skull.
        weight *= 1-fade(a,.041,.064)*fade(h,1.686,1.718)
        col += weight[:,None]*(face-col)
        # The density of the underlying stubble softens the boundary of
        # the longer, individually modelled beard fibres.
        if p['beard'] in ('full','round','boxed','taper','short','chinstrap'):
            border = 1.581+.043*np.minimum(1,(a/.069)**3)+.002*noise
            density = fade(h,border+.006,border-.007)*fade(h,1.541,1.561)
            density *= fade(z,.097-.049*fade(a,.018,.066),.12-.052*fade(a,.018,.066))
            density *= fade(a,.004,.025)+fade(a,.025,.004)*fade(h,1.582,1.569)
            col += (density*beard*.48)[:,None]*(hair-col)
        tile = np.zeros((512,512,3),np.uint8)
        tile[ij] = col.clip(0,255)
        atlas[row*512:(row+1)*512,column*512:(column+1)*512] = tile[nearest]
        # Accent, mesh, counter, rubber and lace colours are per athlete.
        accent = list(bytes.fromhex(p['shoe']))
        swatches = [[21,25,34],[235,233,218],accent,[53,61,73],[188,123,65],
                    [246,242,228] if i%3 else [43,49,62], [242,239,222] if i%2 else [34,38,53], [128,138,152]]
        for j,c in enumerate(swatches):
            atlas[1536+i*32:1568+i*32,1024+j*128:1152+j*128] = c
    image = Image.fromarray(atlas)
    if small: image = image.resize((1024,1024),Image.Resampling.LANCZOS)
    image.save(src+'-faces.jpg',quality=96,subsampling=0)
    return atlas[ij]
