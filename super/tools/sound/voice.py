import hashlib

import numpy as np

import dsp as d
import speech

RAIDER = {'hm_psi': 0.5, 'am_michael': 0.25, 'am_fenrir': 0.25}


def shout(phonemes, voice, speed, lift, power=1.0, stretch=None, wobble=0.0, seed=0, floor=0.0, tune=None):
    """lift scales the voiced pitch, floor pulls it towards a flat line."""
    made = speech.LAB / 'cache/voice' / f"{hashlib.sha1(repr((phonemes, voice, speed, lift, power, stretch, wobble, seed, floor, tune and tune.__qualname__)).encode()).hexdigest()[:16]}.npz"
    if made.exists():
        z = np.load(made, allow_pickle=True)
        return z['a'], [(p, float(s)) for p, s in z['marks']]
    r = np.random.default_rng(seed)

    def pitch(f):
        on = f > 30
        if on.any():
            mid = np.median(f[on])
            f[on] = (mid + (f[on] - mid) * (1 - floor)) * lift
            f[on] *= 1 + wobble * np.interp(np.arange(len(f)), np.arange(len(f) // 4 + 2) * 4, r.standard_normal(len(f) // 4 + 2))[on]
        return tune(f) if tune else f

    a, marks, _ = speech.speak(phonemes, voice, speed, pitch, lambda n: n * power, stretch)
    a = d.resample(a, speech.SR, d.SR)
    made.parent.mkdir(parents=True, exist_ok=True)
    np.savez(made, a=a, marks=np.array(marks, object))
    return a, marks


def relief():
    x, _ = shout('hˈʌːːh', RAIDER, 0.8, 0.8, 1.0, {'ʌ': 3, 'ː': 2}, 0.02, 4, 0.3)
    return d.peak(d.fade(d.band(d.whisper(x, 6), 250) + 0.35 * d.band(x, 120), 0.02, 0.2), -4)
