"""Low-frequency cloth relief in bind space, shared by the two teams."""
import numpy as np


def folds(x,h,z):
    # A raised roll, a smaller return and a crease under the roll. Distances
    # and height are in metres. Preserve the smooth centre of the jersey.
    depth = np.zeros_like(x)
    occlusion = np.zeros_like(x)
    def roll(d,along,w,l,rise):
        t = d/w
        falloff = np.exp(-(along/l)**2)
        groove = np.exp(-((t+1.26)/.69)**2)
        depth[:] += rise*(np.exp(-t*t)-.42*groove)*falloff
        occlusion[:] += (rise*85)*groove*falloff

    # Compression from tucking the shirt, and diagonal tension at the flanks.
    for side,offset in [(-1,.012),(1,0)]:
        u = x*side
        roll(h-1.055-offset-.31*(u-.1)+2.6*(u-.1)**2, u-.112, .012,.046,.0015)
        roll(h-1.115-offset+.54*(u-.1)-.17*z, u-.135, .013,.073,.0021)
        roll(h-1.192+.42*offset-.54*(u-.1)-.19*z, u-.145, .012,.062,.0017)
        roll(h-1.267+offset-.95*(u-.14)+.21*z, u-.159, .009,.046,.0024)
        roll(h-1.295+offset-1.11*(u-.14), u-.146, .017,.050,.0019)
        # Sleeve tension and the turn of the fabric under the deltoid.
        roll(u-.296+.25*(h-1.41)+.19*z,h-1.413,.009,.051,.0017)
        roll(u-.242-.48*(h-1.417)+.11*z,h-1.42,.012,.047,.0021)
        # Loose shorts hang from the outside hip. Keep tension away from the
        # front panel, even where the hip folds deeply in a defending stance.
        roll(u-.153+.08*(h-.89)+.07*z,h-.886-offset,.012,.069,.0011)
        roll(u-.174-.12*(h-.84),h-.825+offset,.009,.056,.0008)
    for j,c in enumerate([-.153,-.112,-.057,.005,.061,.104,.141]):
        slope = .23*np.sin(14*j+2)
        if abs(c)>.09:
            roll(x-c+slope*(h-.98)+.063*z,h-.972,.008,.033,.0011)
        roll(x-c-slope*(h-1.037)+.032*z,h-1.039,.007,.025,.0011)
    # Leave a smooth channel for the elastic and the folded hems.
    fade = np.clip((np.abs(h-1.007)-.021)/.016,0,1)*np.clip((h-.74)/.03,0,1)
    depth *= fade
    occlusion *= fade
    # Store ambient attenuation and height in the same linear sampler.
    return np.stack([np.clip(1-occlusion,.52,1),np.clip(.5+depth/.012,0,1),
                     np.zeros_like(h)],1)*255
