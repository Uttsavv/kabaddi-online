"""Bake the home strip and dye channels on the MHR UV islands in bind space."""
import sys
import numpy as np
from scipy.ndimage import distance_transform_edt
from PIL import Image

src = sys.argv[1]
data = np.load(src + '.npz')
x, y, z = data['points'].T
h, a = y - y.min(), abs(x)
rgb = data['color'].copy()
skin = np.array([200,147,117])
rgb = np.where(((h>1.645)&(h<1.69)&(z>.10))[:,None],rgb,skin+.51*(rgb-skin))
mask = np.zeros_like(rgb)
noise = np.random.default_rng(11).normal(size=len(x))


def fade(x, lo, hi):
    t = np.clip((x-lo)/(hi-lo), 0, 1)
    return t*t*(3-2*t)


def paint(where, color, channel=None, shade=1):
    rgb[where] = np.array(color) * np.broadcast_to(shade, h.shape)[where, None]
    mask[where] = 0
    if channel is not None:
        mask[where, channel] = 255


roster = '--roster' in sys.argv
if roster:
    from portraits import paint_faces
    head = (data['row']<512)&(data['column']<512)
    rgb[head] = paint_faces(src, data, rgb, '--phone' in sys.argv)

ink, white = [29, 29, 37], [236, 233, 221]
if not roster:
    # Hairline, tapered temples, cheek line and moustache follow the jaw in 3D.
    hair = [35, 29, 29]
    strand = 1 + .13*noise + .09*np.sin(750*x - 260*z + 380*h)
    line = 1.59 + .079*fade(z, -.026, .032) + .046*fade(z, .048, .095)
    line -= .009*fade(a,.025,.055)
    ear = (a>.069) & (h<1.676) & (z>.013) & (z<.053)
    scalp = (h>line) & ~ear
    paint(scalp, hair, shade=strand)
    temple = (h>1.614) & (h<1.7) & (a>.056) & (z>.047) & (z<.061)
    paint(temple, hair, shade=strand)
    jaw = 1.575 + .032*fade(a,.018,.053) + .028*fade(a,.046,.067)
    cheek = fade(jaw-h,-.005,.006)*fade(h,1.528,1.542)*fade(z,.081-.04*fade(a,.023,.065),.09-.038*fade(a,.023,.065))
    cheek *= 1-fade(.031-a,0,.012)*fade(h,1.571,1.581)
    moustache = fade(z,.11,.128)*fade(a,.035,.029)*fade(h,1.599-.018*fade(a,.008,.031),1.602-.018*fade(a,.008,.031))
    moustache *= fade(h,1.611-.013*fade(a,.001,.029),1.607-.014*fade(a,.001,.029))
    coverage = np.maximum(cheek,moustache) * (~ear)
    rgb += coverage[:,None]*(hair*strand[:,None]*1.24-rgb)
    mask[:,2] = coverage*255
    lip = (a<.023)&(abs(h-1.592)<.006*(1-(a/.024)**2))&(z>.127)
    rgb[lip] *= [.87,.68,.75]
    brow = 1.679+.008*fade(a,.009,.039)-.006*fade(a,.039,.058)
    arch = fade(a,.009,.015)*fade(a,.059,.044)*fade(abs(h-brow),.005,.002)*(z>.094)
    rgb += arch[:,None]*(hair*strand[:,None]-rgb)
    # Hood the upper eyelids and add small catchlights.
    eye = ((a-.032)/.013)**2+((h-1.664)/.0055)**2
    lid = (eye<1.26)&(h>1.666+.045*(a-.032))&(z>.11)
    rgb[lid] = skin*.77
    paint((eye<1.18)&(abs(h-1.666-.045*(a-.032))<.00085)&(z>.11),hair)
    paint((np.hypot(abs(x+.0015)-.032,h-1.664)<.0011)&(z>.11),white)
# Blue channel marks beard. Skin tint is restricted to exposed skin in the shader.
jersey, shorts = [238, 102, 19], [30, 39, 67]
collar = 1.535 - (.073*fade(z,.006,.055)+.018)*(1-fade(a,0,.095)) + .044*fade(a,.082,.17)
cuff = .329 + .10*(h-1.46)
shirt = (h>=1.018) & (h<collar) & (a<cuff)
weave = 1+.018*noise+.017*np.sin(950*h)
fold = .96 + .045*np.sin(147*h+21*x+14*np.cos(9*x))*fade(h,1.24,1.04)
paint(shirt, jersey, 0, fold*weave)
panel = a + .20*abs(z) + .15*(1.27-h)
paint(shirt & (panel>.16) & (h<1.31) & (a<.195), shorts, 1, weave)
paint(shirt & (abs(panel-.16)<.003) & (h<1.31) & (a<.195), white)
# Paired diagonal chest bars and a shield above the heart.
slash = h-.40*a
paint(shirt & (z>.02) & (a<.159) & (abs(slash-1.247)<.015), shorts, 1)
paint(shirt & (z>.02) & (a<.159) & (abs(slash-1.22)<.003), white)
crest = (z>.066) & (abs(x-.081)<.022) & (h<1.402) & (h>1.349+.54*abs(x-.081))
paint(crest, white)
paint(crest & (abs(x-.081)<.016) & (h<1.396) & (h>1.357+.54*abs(x-.081)), shorts, 1)
edge = np.minimum(collar-h, cuff-a)
paint(shirt & (edge<.022), shorts, 1)
paint(shirt & (abs(edge-.016)<.003), white)
hem = .726+.021*fade(a,.136,.184)
paint((h>=.66)&(h<hem), ink, shade=weave*.69)
pants = (h>=hem)&(h<1.018)
paint(pants, shorts, 1, weave)
paint(pants & (a>.12) & (abs(z-.11*(h-.76))<.026), jersey, 0)
paint(pants & (abs(h-hem-.013)<.004), white)
paint(pants & (h>.993), ink)
# Ribbed crew socks, ankle stripes and staggered wrist wraps.
paint(h<.244, white, shade=weave*(.96+.035*np.cos(840*x)))
paint((abs(h-.218)<.007)|(abs(h-.235)<.003), shorts, 1)
wrap = ((x>.675)&(x<.743)) | ((x<-.711)&(x>-.742))
paint(wrap, white, shade=.95+.05*np.sin(530*x))
paint(wrap & (abs(a-.729)<.004), shorts, 1)

if roster:
    # Split raglan seam, collar stitching, shorts vents and woven shoulder flashes.
    seam = a-.109-.54*(1.508-h)
    paint(shirt & (h>1.326) & (abs(seam)<.004),shorts,1)
    paint(shirt & (h>1.326) & (abs(seam-.008)<.0018),white)
    for stripe in (.209,.246):
        paint(shirt & (h>1.49) & (abs(a-stripe+.22*z)<.009), shorts,1)
    paint(shirt & (abs(edge-.026)<.002),white)
    paint(pants & (abs(h-.985)<.003),jersey,0)
    paint(pants & (abs(h-hem-.022)<.002),white)
    paint(pants & (a>.14)&(abs(z-.11*(h-.76))<.013),shorts,1)
    # Two woven chevrons inside the crest.
    for stripe in (1.369,1.382):
        paint(crest & (abs(h-stripe-.48*abs(x-.081))<.0028),white)
    paint((h<.714)&(h>.699)&(a>.119)&(abs(z-.03)<.015),white)

# Dilate the island borders before mip generation.
n = int(data['size'])
ij = data['row'], data['column']
empty = np.ones((n,n), bool)
empty[ij] = False
nearest = tuple(distance_transform_edt(empty, return_distances=False, return_indices=True))
for suffix, values in [('home',rgb), ('dye',mask)]:
    out = np.zeros((n,n,3), np.uint8)
    out[ij] = values.clip(0,255).astype(np.uint8)
    Image.fromarray(out[nearest]).save(src+'-'+suffix+'.png')
