import numpy as np

import dsp as d
from crowd import soar
from voice import RAIDER, shout

rng = np.random.default_rng(31)
HALL = d.room(0.6, 0.35, seed=5, bright=0.7)
SKIN = (1, 1.59, 2.14, 2.65, 2.92)


def thud(f0, seconds, decay, drop=0.6, drop_time=0.03, grit=2.0):
    t = d.t_of(seconds)
    return d.drive(sum(np.sin(d.TAU * np.cumsum(f0 * r * (1 + drop * np.exp(-t / drop_time))) / d.SR) * np.exp(-t * (1 + 0.8 * i) / decay) * (0.8 ** i) for i, r in enumerate(SKIN)) * np.minimum(1, t / 0.0006), grit)


def small(x, amount, lo=260, hi=1000):
    """Harmonics of the low end, so a speaker with no bass still says there was some."""
    p = d.band(d.peak(x), hi=300)
    e = d.uniform_filter1d(np.abs(p), d.n_of(0.012)) + 0.02
    h = d.band(np.tanh(3.5 * p / e) * e ** 0.75, lo, hi)
    return d.drive(d.peak(x) * (1 - 0.35 * min(1, amount)) + 1.6 * amount * h / (np.abs(h).max() + 1e-9), 1.3)


def grain(lo, hi, seconds, decay, attack=0.0003):
    return d.band(d.noise(seconds, rng), lo, hi) * d.env(seconds, attack, decay)


def whoosh(seconds, f0, f1, f2, peak_at=0.45, q=1.1, grit=0.0):
    t = d.t_of(seconds) / seconds
    f = np.interp(t, (0, peak_at, 1), (f0, f1, f2))
    e = np.interp(t, (0, peak_at, 1), (0, 1, 0)) ** 1.8
    n = d.noise(seconds, rng)
    x = d.sweep(n, f, q) + 0.5 * d.sweep(d.noise(seconds, rng), f * 2.1, q)
    x = d.band(x, hi=max(f0, f1, f2) * 1.25, order=1)
    x *= e * (1 + 0.35 * np.sin(d.TAU * 31 * t * seconds))
    return d.peak(d.drive(d.peak(x), 1 + grit))


def cloth(seconds=0.3):
    t = d.t_of(seconds)
    gust = sum(np.exp(-((t - o) / w) ** 2) * g for o, w, g in zip(np.sort(rng.uniform(0.02, seconds * 0.75, 5)), rng.uniform(0.015, 0.05, 5), rng.uniform(0.4, 1, 5)))
    return d.peak(d.fade(d.shelf(d.band(d.noise(seconds, rng), 450, 5000), 1500, -7, high=True) * gust, 0.004, 0.03))


def slam(f0, seconds, decay, tone=0.0, edge=0.5, edge_decay=0.03, top=1800, attack=0.002):
    """Flesh or rubber on a foam mat: filtered noise, since a clean falling tone reads as a drum."""
    t = d.t_of(seconds)
    e = np.minimum(1, t / attack) * np.exp(-t / decay)
    low = d.band(d.noise(seconds, rng), f0 * 0.6, f0 * 2.6)
    top_ = d.band(d.noise(seconds, rng), 200, top, 1) * np.minimum(1, t / attack) * np.exp(-t / edge_decay)
    ring = np.sin(d.TAU * np.cumsum(f0 * (1 + 0.25 * np.exp(-t / 0.02))) / d.SR)
    return d.drive(d.peak((0.5 * low / low.std() + 1.5 * tone * ring) * e) + 2 * edge * top_ / np.abs(top_).max(), 1.6)


def step():
    scrape = d.band(d.noise(0.1, rng), 900, 5000) * np.sin(np.pi * d.t_of(0.1) / 0.1)
    return d.peak(d.mix(0.18, (0, 1, slam(rng.uniform(78, 105), 0.16, 0.028, 0.08, rng.uniform(1.1, 1.5), 0.02, 3600, 0.004)), (0.03, rng.uniform(0.05, 0.16), scrape)), -4)


def squeak():
    """Rubber letting go of vinyl."""
    s = rng.uniform(0.065, 0.11)
    t = d.t_of(s) / s
    f = np.cumsum(rng.uniform(2150, 2950) * (1 + rng.uniform(0.15, 0.3) * np.sin(np.pi * t))) / d.SR
    x = np.sin(d.TAU * f) + 0.5 * np.sin(2 * d.TAU * f) + 0.25 * np.sin(3 * d.TAU * f) + 0.1 * d.noise(s, rng)
    return d.peak(x * np.sin(np.pi * t) ** 0.5, -4)


def slap():
    """An open palm on skin: a spit of air, 40 ms of ringing flesh, a knuckle of weight, and a comic-book zip on top."""
    s = 0.42
    f = rng.uniform(0.85, 1.2)
    t = d.t_of(s)
    air = d.band(d.noise(s, rng), 1800, 12000) * np.exp(-t / 0.004)
    flesh = d.band(d.noise(s, rng), 480 * f, 2400 * f, 1) * np.exp(-t / 0.045)
    weight = np.sin(d.TAU * np.cumsum(120 + 200 * np.exp(-t / 0.008)) / d.SR) * np.exp(-t / 0.035)
    zip_ = d.osc(300 + 3000 * np.exp(-t / 0.014), 'saw') * np.exp(-t / 0.02)
    x = d.drive(d.peak(air + 1.3 * flesh + 0.3 * weight + 0.12 * zip_), 2.6)
    return d.peak(d.fade(d.reverb(x, HALL, 0.16, tail=False).mean(1), 0, 0.08), -1)


def drop():
    """The floor falling away under a clean touch."""
    t = d.t_of(0.95)
    f = 38 + 165 * np.exp(-t / 0.085)
    x = np.sin(d.TAU * np.cumsum(f) / d.SR) * np.exp(-t / 0.3)
    return d.peak(d.fade(small(d.drive(x, 3.2) + 0.12 * d.band(d.noise(0.95, rng), 60, 500) * np.exp(-t / 0.2), 0.55), 0.001, 0.1), -1)


def boom(size=1.0):
    s = 1.3 * size
    t = d.t_of(s)
    x = thud(46 / size, s, 0.36 * size, 2.2, 0.05, 3.2) + 0.9 * d.band(d.noise(s, rng), 70, 900) * np.exp(-t / (0.16 * size)) + 0.5 * grain(900, 9000, s, 0.03) + 0.2 * d.band(d.noise(s, rng), 2000, 9000) * np.exp(-t / 0.28)
    return d.fade(d.drive(small(x, 0.4), 2.6), 0, 0.15)


def aura(seconds=1.0):
    """One second of standing power that loops; the runtime climbs it with playback rate."""
    n = d.n_of(seconds)
    t = np.arange(n) / d.SR
    x = np.zeros(n)
    for f, g in ((55, 1), (110, 0.9), (165, 0.7), (220, 0.6), (277, 0.25), (330, 0.5), (440, 0.45), (660, 0.4), (880, 0.3), (1320, 0.22), (1760, 0.16)):
        x += g * np.sin(d.TAU * f * t + 2.2 * np.sin(d.TAU * 7 * t + f)) * (0.7 + 0.3 * np.sin(d.TAU * (3 + f % 5) * t))
    spectrum = np.fft.rfft(rng.standard_normal(n))
    f = np.fft.rfftfreq(n, 1 / d.SR)
    crackle = np.fft.irfft(spectrum * np.exp(-((np.log2(np.maximum(f, 1) / 2600)) / 0.9) ** 2), n)
    x += 2.4 * crackle / np.abs(crackle).max() * (0.35 + 0.65 * np.sin(d.TAU * 14 * t) ** 8)
    return d.peak(d.drive(d.peak(x), 1.9), -3)


def shimmer(seconds, notes, bright=1.0, attack=0.002):
    t = d.t_of(seconds)
    x = sum(np.sin(d.TAU * f * t + 1.1 * bright * np.exp(-t / 0.12) * np.sin(d.TAU * f * 3.01 * t)) * np.exp(-t / (seconds * 0.3)) * np.clip((t - i * 0.028) / attack, 0, 1) / (1 + 0.25 * i) for i, f in enumerate(notes))
    return d.peak(d.fade(x, 0, 0.05))


def whistle(blows):
    """A pea whistle: two close pitches chopped by the pea."""
    parts = []
    for on, off in blows:
        t = d.t_of(on)
        trill = 0.5 + 0.5 * np.sin(d.TAU * np.cumsum(38 + 8 * np.exp(-t / 0.05)) / d.SR)
        f = 2850 * (1 - 0.12 * np.exp(-t / 0.018)) * (1 + 0.022 * trill)
        x = np.sin(d.TAU * np.cumsum(f) / d.SR) + 0.7 * np.sin(d.TAU * np.cumsum(f * 1.087) / d.SR) + 0.18 * np.sin(d.TAU * np.cumsum(f * 2) / d.SR)
        x = x * (0.35 + 0.65 * trill) + 0.35 * d.sweep(d.noise(on, rng), 2900, 3)
        parts += [d.fade(x * np.interp(t, (0, 0.012, on - 0.04, on), (0, 1, 0.9, 0)), 0.002, 0.02), np.zeros(d.n_of(off))]
    x = np.concatenate([*parts, np.zeros(d.n_of(0.5))])
    return d.peak(d.reverb(x, d.room(0.9, 0.8, seed=8), 0.2, tail=False).mean(1), -3)


def lub(second=False):
    """A valve, not a drum: a slow edge, a body too deep for a phone, and its murmur between 220 and 520 Hz for the phones."""
    k = 1.35 if second else 1.0
    s = 0.36
    t = d.t_of(s)
    attack = np.sin(np.pi / 2 * np.clip(t / 0.026, 0, 1)) ** 2
    fall = lambda c: attack * np.exp(-np.maximum(0, t - 0.026) / c)
    wave = np.sin(d.TAU * np.cumsum(38 * k * (1 + 0.12 * np.exp(-t / 0.05))) / d.SR) + 0.35 * np.sin(d.TAU * 65 * k * t + 1)
    rumble = d.band(d.noise(s, rng), 50 * k, 190 * k)
    body = (wave + 0.1 * rumble / rumble.std()) * fall(0.07 if second else 0.1)
    murmur = d.band(np.tanh(3 * wave) + 0.5 * d.noise(s, rng), 220 * k, 520 * k) * fall(0.06 if second else 0.08)
    return d.peak(d.fade(d.drive(body / np.abs(body).max() + 1.7 * murmur / np.abs(murmur).max(), 1.2), 0, 0.06), -1)


def suck(seconds=0.42):
    """The room inhaled, pitch falling as the clock lets go."""
    t = d.t_of(seconds) / seconds
    x = d.sweep(d.noise(seconds, rng), 250 * 22 ** t, 1.4) * t ** 2.4 * 2 + 0.5 * d.osc(900 * 0.18 ** t, 'saw') * t ** 1.2 * (1 - t) ** 0.3
    return d.peak(d.fade(x, 0.005, 0.012), -2)


def slowed(seconds=1.2):
    t = d.t_of(seconds)
    x = d.drive(np.sin(d.TAU * np.cumsum(33 + 75 * np.exp(-t / 0.22)) / d.SR), 3) * np.exp(-t / 0.5) + 0.25 * d.sweep(d.noise(seconds, rng), 900 * np.exp(-t / 0.3) + 120, 3) * np.exp(-t / 0.35)
    return d.peak(d.fade(small(x, 0.5), 0.002, 0.2), -2)


def voices():
    """The other people on the mat."""
    out = {}
    men = ['am_onyx', 'hm_omega', 'am_puck', 'pm_alex', 'am_michael', 'im_nicola']

    def cry(text, voice, speed, lift, rasp=0.3, long=None, seed=0, force=1.5, tune=None):
        x, _ = shout(text, voice, speed, lift, 1.0, long, 0.03, seed, 0.2, tune)
        x = d.band(x, 130)
        on = np.flatnonzero(np.abs(x) > 0.03 * np.abs(x).max())
        x = d.fade(x[on[0]:on[-1]], 0.003, 0.04)
        x = x + rasp * d.band(d.whisper(x, seed), 1200)
        x = d.shape(d.drive(d.peak(x), force), (-20, -9, -1, 0, -3, -9, -20), 0.5)
        return d.peak(d.compress(d.peak(x, -2), -18, 3), -2)

    for i, (text, v) in enumerate((('hˈʌ!', 0), ('hˈɑh!', 1), ('hˈɑː!', 2), ('hˈeː!', 3))):
        out[f'grunt{i}'] = cry(text, men[v], 1.1, (1.25, 1.1, 1.6, 1.5)[i], 0.3, seed=i)
    for i, text in enumerate(('hˈɑ!', 'hˈʌ!', 'jˈɑː!')):
        out[f'effort{i}'] = cry(text, RAIDER, 1.1, (1.6, 1.5, 1.8)[i], 0.3, seed=10 + i)
    for i, text in enumerate(('ˈʌɡhːː', 'nˈɡːʌːh', 'ˈɯːːɡh')):
        out[f'strain{i}'] = cry(text, RAIDER, 0.9, 1.45 + 0.15 * i, 0.4, {'ː': 1.6, 'ʌ': 2, 'ɯ': 2}, 20 + i)
    out['ouch0'] = cry('ˈʌh!', men[4], 1.1, 1.5, 0.3, seed=31)
    out['ouch1'] = cry('ˈɑːh!', men[5], 1.1, 1.6, 0.3, seed=32)
    out['pack'] = None
    pack = [cry(t, men[i], 1.1, 1.8, 0.3, {'ː': 2}, 40 + i) for i, t in enumerate(('pˈəkəɖ!', 'jˈeːː!', 'pˈəkəɖ!', 'hˈoːː!', 'pˈəkəɖ!', 'jˈeːː!'))]
    out['pack'] = d.peak(d.mix(1.1, *((0.03 * i * (i % 3), 0.6, x) for i, x in enumerate(pack))), -2)
    bellow = [cry('jˈɑːːːːː!', v, 0.8, lift, 0.6, {'ɑ': 6, 'ː': 5}, 50 + i, 4, soar) for i, (v, lift) in enumerate(((RAIDER, 2.1), (RAIDER, 1.4), ('am_fenrir', 2.4), ('am_onyx', 1.05)))]
    roar = d.mix(1.9, *((0.012 * i, g, x) for i, (x, g) in enumerate(zip(bellow, (1, 0.6, 0.6, 0.45)))))
    out['roar'] = d.peak(d.fade(d.reverb(d.drive(d.peak(roar), 2), HALL, 0.12, tail=False).mean(1), 0, 0.2), -1)
    out['gang'] = d.peak(d.mix(0.5, *((0.008 * i, 0.7, cry('hˈɔɪ!', m, 1.2, 1.7, 0.3, seed=60 + i)) for i, m in enumerate(men))), -3)
    return out


def effects(say):
    o = {}
    for i in range(6):
        o[f'step{i}'] = step()
    for i in range(5):
        o[f'squeak{i}'] = squeak()
    for i in range(3):
        o[f'lunge{i}'] = d.peak(d.mix(0.34, (0, 1, whoosh(0.3, 350, 1300 + 300 * i, 450, 0.4, 1.4)), (0.02, 0.35, cloth(0.24))), -3)
    for i in range(4):
        o[f'slap{i}'] = slap()
    o['drop'] = drop()
    o['aura'] = aura()
    o['full'] = d.peak(d.mix(0.9, (0, 0.8, shimmer(0.9, (1174.7, 1760, 2349, 3520))), (0, 0.7, thud(120, 0.4, 0.1, 1.5, 0.02, 3)), (0, 0.3, grain(3000, 12000, 0.3, 0.05))), -2)
    o['dash'] = d.peak(d.drive(d.mix(0.95, (0, 1, boom(0.7)), (0, 0.8, whoosh(0.8, 700, 3400, 260, 0.16, 0.9, 1.5)), (0, 0.4, d.osc(90 + 1300 * np.exp(-d.t_of(0.5) / 0.07), 'saw') * np.exp(-d.t_of(0.5) / 0.12))), 1.6), -1)
    o['suck'] = suck()
    o['slowed'] = slowed()
    o['snap'] = d.peak(d.mix(0.7, (0, 0.8, d.sweep(d.noise(0.16, rng), np.linspace(300, 7000, d.n_of(0.16)), 1.2) * np.linspace(0, 1, d.n_of(0.16)) ** 2), (0.155, 1, thud(140, 0.4, 0.09, 1.6, 0.02, 3)), (0.155, 0.8, grain(1500, 11000, 0.3, 0.03))), -2)
    for i in range(3):
        o[f'grab{i}'] = d.peak(d.drive(small(d.mix(0.6, (0, 1, slam(72 + 8 * i, 0.4, 0.06, 0.06, 0.9, 0.035, 2200)), (0.004, 0.6, slap()), (0.03, 0.45, cloth(0.35)), (0.05 + 0.012 * i, 0.45, slam(100, 0.25, 0.04))), 0.2), 1.7), -1)
    for i in range(3):
        o[f'cloth{i}'] = d.peak(cloth(0.28 + 0.05 * i), -5)
    o['burst'] = d.peak(d.mix(1.7, (0, 1, boom(1.25)), (0, 0.6, whoosh(1.0, 2000, 4200, 200, 0.08, 0.8, 1.5)), (0.06, 0.35, shimmer(0.8, (587, 880, 1175)))), -1)
    for i in range(4):
        fall = d.mix(0.8, (0, 1, slam(58 + 6 * i, 0.5, 0.075, 0.05, 0.6, 0.04, 1500)), (0.06 + 0.02 * i, 0.6, slam(90, 0.3, 0.045)), (0.14 + 0.02 * i, 0.3, slam(80, 0.3, 0.05)), (0.03, 0.3, cloth(0.4)))
        o[f'land{i}'] = d.peak(d.drive(d.reverb(fall, HALL, 0.2, tail=False).mean(1), 1.5), -1)
    surge = d.t_of(2.2)
    o['surge'] = d.peak(d.mix(2.3, (0, 1, boom(1.5)), (0.02, 0.5, d.sweep(d.noise(2.2, rng), 300 + 5200 * np.clip(surge / 0.7, 0, 1) ** 2, 1.1) * np.interp(surge, (0, 0.6, 2.2), (0.2, 1, 0))),
                             (0, 0.3, sum(d.osc(f * (1 + 0.5 * np.clip(surge / 0.6, 0, 1)), 'saw', f) for f in (73.4, 110, 146.8, 220.6)) * np.interp(surge, (0, 0.5, 2.2), (0.3, 0.8, 0)) * 0.4), (0.55, 0.12, shimmer(1.6, (587, 880, 1175, 1760, 2349)))), -1)
    o['whistle'] = whistle([(0.55, 0)])
    o['whistles'] = whistle([(0.16, 0.08), (0.16, 0.08), (0.75, 0)])
    o['bonus'] = d.peak(d.mix(1.0, (0, 1, shimmer(0.7, (880, 1318.5), 0.6)), (0.09, 1, shimmer(0.9, (1174.7, 1760, 2349), 0.6))), -3)
    o['line'] = d.peak(small(d.mix(0.8, (0, 1, thud(68, 0.7, 0.2, 1.0, 0.05, 2.5)), (0, 0.4, whoosh(0.45, 300, 1700, 300, 0.3)), (0, 0.18, shimmer(0.7, (587, 880)))), 0.5), -3)
    o['baulk'] = d.peak(small(d.mix(0.6, (0, 1, thud(96, 0.4, 0.12, 0.8, 0.03, 2.5)), (0, 0.25, shimmer(0.5, (880, 1175)))), 0.5), -4)
    o['tick'] = d.peak(d.mix(0.12, (0, 1, thud(320, 0.08, 0.018, 0.8, 0.006)), (0, 0.4, grain(2500, 9000, 0.03, 0.004))), -5)
    o['go'] = d.peak(small(d.mix(0.9, (0, 1, thud(78, 0.7, 0.16, 1.4, 0.03, 3)), (0, 0.5, slap()[:d.n_of(0.2)]), (0.03, 0.35, shimmer(0.8, (587, 880, 1175)))), 0.5), -2)
    o['miss'] = d.peak(d.mix(0.5, (0, 1, whoosh(0.42, 260, 900, 200, 0.35, 0.9)), (0.05, 0.3, cloth(0.3))), -3)
    o['lub'], o['dub'] = lub(), lub(True)
    o.update({k: v for k, v in say.items() if k != 'gang'})
    return o
