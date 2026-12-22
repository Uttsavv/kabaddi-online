import hashlib

import numpy as np

import dsp as d
import speech

RAIDER = {'hm_psi': 0.5, 'am_michael': 0.25, 'am_fenrir': 0.25}
WORD = 'kəbˈʌɖɖi'
SLURS = [WORD, WORD, 'kəbˈʌɖi', WORD, 'kbˈʌɖɖi', WORD, 'ɡəbˈʌɖɖi']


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


# speed, pitch, flatness, air, grit, wobble
LEVELS = [(1.25, 0.82, 0.40, 0.34, 0.00, 0.010), (1.4, 0.92, 0.30, 0.26, 0.05, 0.014), (1.55, 1.12, 0.20, 0.20, 0.12, 0.022), (1.7, 1.42, 0.10, 0.24, 0.22, 0.03)]


def close(x, air, grit, seed=1):
    """Lips almost on the microphone: air, chest, no room, squeezed flat."""
    voiced = d.shelf(x, 1500, -5 * air, high=True)
    y = voiced + d.band(d.whisper(x, seed), 1200) * air
    y = d.rough(y, grit * 0.7, 55, seed)
    y = d.band(y, 85)
    y = d.bell(d.bell(d.bell(y, 190, 3.5, 0.9), 420, -2.5, 1.0), 2800, 5 + grit * 3, 0.8)
    y = d.shelf(y, 9000, -4, high=True)
    y = d.compress(d.peak(y, -3), -24, 5, 0.002, 0.06)
    return d.peak(d.drive(d.peak(y), 1.2 + 2.2 * grit), -1.5)


def chant(level, seed, count=8):
    speed, lift, floor, air, grit, wobble = LEVELS[level]
    r = np.random.default_rng(seed)
    text = ' '.join(WORD if i in (0, count - 1) else SLURS[r.integers(len(SLURS))] for i in range(count))
    lean = (1.05, 0.97, 1.0, 0.95)

    def sung(x):
        return x * np.interp(np.arange(len(x)), np.linspace(0, len(x), count * 2), np.repeat(np.resize(lean, count), 2) * np.linspace(1.05, 0.93, count * 2) + 0.015 * r.standard_normal(count * 2))

    x, marks = shout(text, RAIDER, speed, lift, 1.0, None, wobble, seed, floor, sung)
    y = close(x, air, grit, seed)
    level_of = np.sqrt(d.uniform_filter1d(y ** 2, d.n_of(0.006)))
    cuts = [0]
    for (p, s), (q, _) in zip(marks, marks[1:]):
        if p == ' ':
            a = d.n_of(s - 0.045)
            cuts.append(a + int(np.argmin(level_of[a:d.n_of(s + 0.075)])))
    return y, cuts


def words(level):
    """Single words cut in the silence before each k, still carrying the lilt of the breath they came from."""
    out = []
    for seed in (3 + level, 23 + level):
        y, cuts = chant(level, seed)
        for a, b in zip(cuts[1:-1], cuts[2:]):
            w = y[a:b]
            alive = np.flatnonzero(d.uniform_filter1d(np.abs(w), d.n_of(0.01)) > 0.02 * np.abs(w).max())
            out.append(d.fade(w[max(0, alive[0] - d.n_of(0.02)):alive[-1] + d.n_of(0.025)], 0.003, 0.012))
    loud = np.median([d.lufs(w) for w in out])
    return [np.clip(w * 10 ** ((-16 - loud) / 20), -0.95, 0.95) for w in out]


def gasp(quick=1.0):
    """A cry played backwards is air going in."""
    x, _ = shout('hˈʌ', {'am_puck': 1}, 0.8, 2.2, 1.0, {'h': 3}, 0.02, 4, 0.2)
    y = (d.whisper(x, 3) + 0.9 * x)[::-1]
    on = np.flatnonzero(np.abs(y) > 0.01 * np.abs(y).max())
    return d.peak(d.rate(d.fade(d.band(y[on[0]:on[-1]], 150), 0.02, 0.04), quick), -2)


def relief():
    x, _ = shout('hˈʌːːh', RAIDER, 0.8, 0.8, 1.0, {'ʌ': 3, 'ː': 2}, 0.02, 4, 0.3)
    return d.peak(d.fade(d.band(d.whisper(x, 6), 250) + 0.35 * d.band(x, 120), 0.02, 0.2), -4)
