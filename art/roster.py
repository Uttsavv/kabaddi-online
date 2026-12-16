"""Blender identity keys in the MHR bind pose. All lengths are metres."""
import numpy as np


def fade(x, start, end):
    t = np.clip((x-start)/(end-start), 0, 1)
    return t*t*(3-2*t)


def bell(x, centre, radius):
    return np.exp(-((x-centre)/radius)**2)


def portrait(player, rest, dressed, normal, floor):
    x, y, z = rest.T
    h, a = y-floor, abs(x)
    side = np.tanh(x/.026)
    face = fade(h,1.526,1.565)*fade(h,1.744,1.70)
    front = fade(z,.045,.119)
    width, jaw, length, nose, bridge, spacing = player['face']
    delta = np.zeros_like(rest)
    # Sculpt the cranium, mandible, malar plane, nasal bridge and eye sockets.
    chin = bell(h,1.566,.044)*fade(z,.035,.086)
    delta[:,0] = x*face*(.028*width + .041*jaw*bell(h,1.58,.041))
    delta[:,1] = -.003*length*chin
    delta[:,2] = .0016*jaw*chin*front
    delta[:,2] += .0016*(width-jaw)*bell(a,.044,.024)*bell(h,1.638,.025)*front
    delta[:,0] += side*.00155*spacing*bell(h,1.664,.023)*bell(a,.034,.022)*front
    delta[:,0] += .105*nose*x*bell(a,0,.019)*bell(h,1.624,.017)*front
    delta[:,2] += (.00155*bridge-.002)*bell(a,0,.013)*bell(h,1.637,.026)*front
    delta[:,1] += .0011*nose*bell(h,1.62,.017)*bell(a,0,.018)*front
    delta[:,2] += (.0012-.00052*spacing)*bell(h,1.663,.015)*bell(a,.032,.023)*front
    # Independently adjust the temporal hollow, zygoma, mandibular angle,
    # mental protuberance and slope of the frontal bone (millimetres).
    temples, cheek, corner, chin_width, projection, slope, lid, tilt, brow = player['contour']
    lateral = fade(a,.027,.063)*fade(z,-.006,.058)
    delta[:,0] += side*lateral*.001*(temples*bell(h,1.693,.034)
                    +cheek*bell(h,1.636,.023)+corner*bell(h,1.584,.025))
    delta[:,0] += .001*chin_width*side*bell(a,.029,.021)*bell(h,1.568,.025)*front
    delta[:,2] += .001*projection*bell(h,1.565,.021)*bell(a,0,.032)*front
    delta[:,2] += .001*slope*bell(h,1.708,.028)*fade(z,.084,.118)
    delta[:,2] += .001*brow*bell(h,1.68,.011)*bell(a,.031,.029)*front
    orbit = bell(h,1.662,.012)*bell(a,.033,.023)*fade(z,.097,.114)
    delta[:,1] += .001*orbit*((lid-.54)*np.tanh((h-1.662)/.003)+tilt*fade(a,.021,.045))
    # Slightly vary the width of the mouth and the forward lip plane.
    delta[:,0] += .001*side*(jaw+.5*width)*bell(a,.024,.015)*bell(h,1.597,.018)*front
    delta[:,2] += .00065*(nose-bridge)*bell(h,1.596,.011)*bell(a,0,.024)*front
    beard = {'full':.017,'round':.022,'taper':.012,'boxed':.006,'circle':.006,
             'anchor':.007,'goatee':.011,'chinstrap':.004,'short':.005}.get(player['beard'],0)
    if player['beard'] in ('goatee','circle','anchor','taper'):
        chin *= bell(a,0,.034)
    beard *= .42
    # Build up the jaw and cheek along the side plane of the fuller cuts.
    if player['beard'] in ('boxed','round','full','short','taper'):
        pad = fade(z,.025,.076)*fade(h,1.624,1.586)*fade(h,1.538,1.568)
        delta[:,0] += beard*.42*side*pad*fade(a,.028,.053)
        delta[:,2] += beard*.32*pad*front
    delta[:,1] -= beard*chin*bell(h,1.55,.026)
    delta[:,2] += beard*.53*chin*front*bell(h,1.56,.024)
    delta[:,0] += beard*.38*chin*side

    # Independent mass around the rib cage, waist, upper arms and thighs.
    chest, waist, arms, legs = player['build']
    trunk = fade(h,.89,1.045)*fade(h,1.534,1.43)*fade(a,.227,.159)
    arm = fade(h,1.29,1.37)*fade(a,.143,.224)
    low = fade(h,.982,.9)
    amount = trunk*(.006*chest*bell(h,1.357,.118)+.007*waist*bell(h,1.095,.164))
    amount += arm*arms*(.005*bell(a,.22,.072)+.005*bell(a,.351,.078)+.003*bell(a,.55,.061))
    amount += low*legs*(.004*bell(h,.755,.155)+.003*bell(h,.37,.089))
    muscle = normal*amount[:,None]
    muscle[:,0] *= np.where(h<1,fade(a,.015,.068),1)
    delta += muscle
    delta[:,0] += side*.004*chest*trunk*bell(h,1.31,.155)
    delta[:,0] += x*.046*arms*bell(h,1.538,.04)*fade(a,.087,.055)
    # Keep the original vault. Add short hair along its surface normal rather
    # than stretching the temples, forehead and back of the head together.
    top = fade(h,1.694,1.749)
    fore = fade(z,.012,.104)
    cut = player['cut']
    length = {'quiff':.012,'fringe':.008,'buzz':.002,'ridge':.008,'part':.009,
              'curls':.016,'brush':.007,'sweep':.013,'crop':.005,'shaved':0,
              'spikes':.011,'wave':.013,'flat':.007,'fade':.005}[cut]
    hair = top*length*(.72+.34*fore)
    # Follow the comb direction with shallow ridges. The detail tapers to
    # zero at the temple, keeping the ear and brow geometry unchanged.
    grain = np.sin(235*x+80*z)*np.cos(191*z) if cut in ('curls','spikes','fringe') else np.sin(261*x+95*z)
    hair *= 1 + .11*grain
    if cut in ('part','sweep','wave','quiff'):
        flow = 1 if cut in ('part','wave') else -1
        hair *= .86 + .35*fore*bell(x,flow*.026,.044)
        if cut == 'part':
            hair *= 1-.72*bell(x,-.033-.11*z,.008)
    if cut == 'ridge':
        hair *= .5+.9*bell(x,0,.029)
    if cut == 'flat':
        hair *= .7+.65*fade(a,.022,.06)
    delta += normal*hair[:,None]
    if cut in ('quiff','wave','sweep','part'):
        delta[:,0] += top*fore*length*(.52 if cut in ('part','wave') else -.52)
    # The lower face retains its own contour even on the full-beard players.
    return delta
