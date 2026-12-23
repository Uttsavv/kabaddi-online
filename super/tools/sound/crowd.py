"""Thousands of throats: a few dozen real takes, each re-pitched, re-timed, set at its own distance and summed by the hundred."""
import numpy as np

import dsp as d
from voice import shout

MEN = ['hm_omega', 'hm_psi', 'am_fenrir', 'am_michael', 'am_onyx', 'am_puck', 'bm_george', 'im_nicola', 'em_alex', 'pm_alex']
WOMEN = ['hf_alpha', 'hf_beta', 'if_sara', 'af_heart', 'af_bella']
CRY = {
    'roar': [('jˈeːːː', 'e', 7), ('ˈɑːːː', 'ɑ', 8), ('hˈeɪːː', 'e', 6), ('wˈoːːː', 'o', 7), ('ˈɑːɹe', 'ɑ', 4), ('jˈæːːː', 'æ', 7)],
    'ohh': [('ˈoːːːh', 'o', 8), ('ˈuːːh', 'u', 6), ('hˈoːːː', 'o', 7)],
    'aww': [('ˈɔːːːh', 'ɔ', 8), ('ˈʌːːɹe', 'ʌ', 5), ('nəhˈiːː', 'i', 4)],
    'gasp': [('hˈɑː!', 'ɑ', 1.6), ('ˈoː!', 'o', 1.6), ('hˈʌ!', 'ʌ', 1.6)],
    'word': [('kəbˈʌɖɖi!', 'ʌ', 1.3)],
    'talk': [('ˈaɾe dˈekʰo jˈaɾ kjˌa kəɾ ɾəhˈa hɛ', 'a', 1), ('pˈəkəɖ lˈo ˈusko dʒˈəldi sˈe', 'ə', 1), ('ʃˈabaʃ bˈeʈa ˈɔɾ ˈaɡe tʃˈəlo', 'a', 1)],
}

# Octave levels from 125 Hz to 8 kHz, measured on recordings of excited, idle and murmuring crowds.
YELL = (-28, -15, -4, 0, -2, -9, -24)
IDLE = (-22, -9, -1, 0, -5, -13, -27)
ROUND = (-24, -10, 0, -3, -9, -17, -30)
TIMBRE = {'roar': YELL, 'word': YELL, 'gasp': IDLE, 'ohh': ROUND, 'aww': ROUND, 'talk': IDLE}


def soar(f):
    """A cheer climbs into its note, hangs, then falls off it."""
    return f * np.interp(np.linspace(0, 1, len(f)), (0, 0.22, 0.55, 1), (0.8, 1.14, 1.08, 0.72))


def takes(seed=1):
    r = np.random.default_rng(seed)
    out = {}
    for kind, cries in CRY.items():
        bank = []
        for i, name in enumerate(MEN + WOMEN):
            for j in range(2 if kind == 'roar' else 1 if (i + len(kind)) % 4 or kind == 'word' else 0):
                sound, vowel, long = cries[(i + j * 2 + (i // 3)) % len(cries)]
                other = (MEN if i < len(MEN) else WOMEN)[r.integers(len(MEN if i < len(MEN) else WOMEN))]
                lift = {'talk': 1.25, 'aww': 1.45, 'ohh': 1.7, 'word': 2.1}.get(kind, 2.35) * (1 if i < len(MEN) else 0.72) * r.uniform(0.85, 1.15)
                x, _ = shout(sound, {name: 0.7, other: 0.3}, 1.0 if kind != 'talk' else 1.25, lift, 1.0, {vowel: long * r.uniform(0.7, 1.2), 'ː': long / 2.5 if long > 2 else 1}, 0.03, int(r.integers(1e6)), 0.2, soar if kind == 'roar' else None)
                x = d.band(x, 110)
                edge = np.flatnonzero(np.abs(x) > 0.02 * np.abs(x).max())
                x = d.fade(x[edge[0]:edge[-1]], 0.005, 0.05)
                loud = kind in ('roar', 'word')
                x = d.shape(d.drive(d.peak(x), 3 if loud else 1.3), TIMBRE[kind], 0.75)
                bank.append(d.rms_to(d.rough(d.compress(d.peak(x, -2), -18, 3), 0.25 if loud else 0.05, 70, i), -20))
        out[kind] = bank
    return out


def spread(bank, seed, variants=6, wide=(0.85, 1.22)):
    """Every take at several speeds and three distances."""
    r = np.random.default_rng(seed)
    out = []
    for x in bank:
        for _ in range(variants):
            y = d.rate(x, r.uniform(*wide))
            far = r.uniform(0, 1)
            y = d.band(y, 120, 9000 * (1 - far) + 1800 * far) if far > 0.15 else y
            out.append(y * (1 - 0.8 * far))
    return out


def fill(seconds, bank, count, when, seed, wrap=False, reach=0.6):
    """when draws a start time in seconds."""
    r = np.random.default_rng(seed)
    n = d.n_of(seconds)
    out = np.zeros((n, 2))
    for _ in range(count):
        x = bank[r.integers(len(bank))]
        i = d.n_of(when(r))
        a = r.uniform(0, np.pi / 2)
        g = r.lognormal(0, reach)
        if wrap:
            idx = (i + np.arange(len(x))) % n
            out[idx, 0] += x * g * np.cos(a)
            out[idx, 1] += x * g * np.sin(a)
        elif i < n:
            x = x[:n - i]
            out[i:i + len(x), 0] += x * g * np.cos(a)
            out[i:i + len(x), 1] += x * g * np.sin(a)
    return out


def palms(count, seed):
    r = np.random.default_rng(seed)
    out = []
    for _ in range(count):
        s = 0.03
        f = r.uniform(700, 2300)
        x = d.sweep(r.standard_normal(d.n_of(s)), f, r.uniform(1, 3)) * np.exp(-d.t_of(s) / r.uniform(0.003, 0.008))
        out.append(d.rms_to(x, -16) * r.uniform(0.3, 1))
    return out


def whistlers(seed, count=8):
    r = np.random.default_rng(seed)
    out = []
    for _ in range(count):
        s = r.uniform(0.35, 0.8)
        t = d.t_of(s) / s
        f = r.uniform(1900, 2900) * (1 + 0.25 * np.sin(np.pi * t * r.uniform(0.8, 1.6)) + 0.004 * np.sin(d.TAU * 30 * t))
        out.append(d.rms_to(d.fade((d.osc(f) + 0.06 * d.sweep(d.noise(s, r), f, 6)) * np.sin(np.pi * t) ** 0.4, 0.01, 0.05), -26))
    return out


def finish(x, ir, wet, target, wrap=False):
    if wrap:
        from music import ring
        y = ring(x, ir, wet, 0.55)
        y = np.concatenate([y, y])
    else:
        y = d.reverb(x, ir, wet, 0.55, tail=False)
    y = d.shape(y, target)
    y = d.compress(d.peak(y, -4), -20, 1.6, 0.02, 0.2)
    return y[len(x):] if wrap else y


def build():
    k = takes()
    ir = d.room(1.7, 1.4, seed=21, bright=0.5)
    v = {n: spread(b, 100 + i) for i, (n, b) in enumerate(k.items())}
    clap, trill = palms(60, 4), whistlers(5)
    even = lambda s: lambda r: r.uniform(0, s)
    burst = lambda peak_at, width: lambda r: max(0, peak_at + abs(r.normal(0, width)) - 0.05)
    loop = 8.0
    out = {}
    out['bed'] = finish(fill(loop, v['talk'], 90, even(loop), 1, True, 0.9) + 0.7 * fill(loop, v['roar'], 22, even(loop), 2, True) + 0.5 * fill(loop, v['word'], 14, even(loop), 3, True)
                        + 0.5 * fill(loop, clap, 260, even(loop), 4, True) + 0.7 * fill(loop, trill, 2, even(loop), 5, True), ir, 0.3, IDLE, True)
    out['heat'] = finish(fill(loop, v['roar'], 420, even(loop), 6, True) + 0.8 * fill(loop, v['word'], 130, even(loop), 7, True) + 0.7 * fill(loop, clap, 2600, even(loop), 8, True)
                         + 0.8 * fill(loop, trill, 9, even(loop), 9, True), ir, 0.22, YELL, True)
    beat, two = 0.4, 3.2
    chant = np.zeros((d.n_of(two), 2))
    for b in range(4):
        chant += fill(two, v['word'], 90, lambda r, b=b: (b * 0.8 + r.normal(0, 0.028)) % two, 20 + b, True)
        for c in (0, 1):
            chant += 0.8 * fill(two, clap, 420, lambda r, b=b, c=c: (b * 0.8 + c * beat + r.normal(0, 0.02)) % two, 30 + b * 2 + c, True)
    out['chant'] = finish(chant, ir, 0.2, YELL, True)
    swell = lambda s, a, h: np.interp(d.t_of(s), (0, a, a + h, s), (0.25, 1, 0.8, 0))[:, None]
    out['roar1'] = finish(fill(2.8, v['roar'], 170, burst(0.0, 0.3), 10) + 0.8 * fill(2.8, v['roar'], 120, burst(0.3, 0.8), 40) + 0.8 * fill(2.8, clap, 900, burst(0.25, 0.9), 11), ir, 0.22, YELL) * swell(2.8, 0.24, 0.8)
    out['roar2'] = finish(fill(2.8, v['roar'], 170, burst(0.02, 0.35), 12) + 0.8 * fill(2.8, v['word'], 70, burst(0.4, 0.7), 41) + fill(2.8, trill, 5, burst(0.3, 0.6), 13), ir, 0.22, YELL) * swell(2.8, 0.28, 0.8)
    out['triumph'] = finish(fill(5.5, v['roar'], 700, burst(0.0, 1.6), 14) + 0.9 * fill(5.5, clap, 4500, burst(0.4, 2.2), 15) + fill(5.5, trill, 16, burst(0.4, 1.8), 16), ir, 0.22, YELL) * swell(5.5, 0.35, 2.6)
    out['ohh'] = finish(fill(2.2, v['ohh'], 220, burst(0.05, 0.2), 17), ir, 0.25, ROUND) * swell(2.2, 0.32, 0.5)
    out['aww'] = finish(fill(3.0, v['aww'], 220, burst(0.1, 0.25), 18), ir, 0.28, ROUND) * swell(3.0, 0.3, 0.8)
    out['gasp'] = finish(fill(1.3, [d.whisper(x, i) * 0.7 + x * 0.5 for i, x in enumerate(v['gasp'])], 200, burst(0.02, 0.07), 19), ir, 0.22, IDLE) * swell(1.3, 0.14, 0.25)
    for n in out:
        if n not in ('bed', 'heat', 'chant'):
            out[n] = d.fade(out[n], 0.001, 0.15)
        out[n] = d.limit(d.lufs_to(out[n], -17), -1.5)
    return out, k
