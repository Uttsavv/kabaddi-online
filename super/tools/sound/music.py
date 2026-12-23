"""Sixteen bars at 150, written in sixteenths. Everything wraps, so the seam is the same as any other bar line."""
import numpy as np

import dsp as d

BPM = 150
STEP = 60 / BPM / 4
BARS = 16
LENGTH = d.n_of(STEP * 16 * BARS)
ROOTS = [38, 38, 34, 36, 38, 38, 43, 45, 34, 36, 38, 41, 34, 36, 39, 45]
CHORDS = {38: (0, 7, 12, 15, 19), 34: (0, 7, 12, 16, 19), 36: (0, 7, 12, 16, 19), 43: (0, 7, 12, 15, 19), 45: (0, 7, 12, 16, 19), 41: (0, 7, 12, 16, 19), 39: (0, 7, 12, 16, 19)}
TUNE = [
    [(0, 6, 74), (6, 6, 77), (12, 4, 79)], [(0, 6, 76), (6, 6, 79), (12, 4, 81)], [(0, 10, 81), (10, 2, 79), (12, 4, 77)], [(0, 6, 81), (6, 6, 84), (12, 4, 81)],
    [(0, 6, 82), (6, 6, 81), (12, 4, 77)], [(0, 6, 79), (6, 6, 76), (12, 4, 84)], [(0, 6, 82), (6, 6, 79), (12, 4, 75)], [(0, 8, 81), (8, 4, 85), (12, 4, 88)],
]
rng = np.random.default_rng(150)


def hz(m):
    return 440 * 2 ** ((m - 69) / 12)


def put(buf, bar, step, x, gain=1.0, pan=0.0, late=0.0):
    i = d.n_of((bar * 16 + step + (0.12 if step % 2 == 1 else 0)) * STEP + late)
    if buf.ndim > 1 and x.ndim == 1:
        a = (pan + 1) * np.pi / 4
        x = np.stack([x * np.cos(a), x * np.sin(a)], 1) * 1.2
    idx = (i + np.arange(len(x))) % len(buf)
    np.add.at(buf, idx, x * gain)


def ring(x, ir, wet, dry=1.0):
    """Reverb that wraps with the loop."""
    s = x if x.ndim > 1 else np.stack([x, x], 1)
    n = len(s)
    k = np.zeros((n, 2))
    k[:min(n, len(ir))] = ir[:n]
    return s * dry + wet * np.fft.irfft(np.fft.rfft(s, axis=0) * np.fft.rfft(k, axis=0), n, axis=0)


def around(x, f):
    """Runs a process over the loop twice and keeps the settled pass."""
    return f(np.concatenate([x, x]))[len(x):]


def skin(f0, seconds, ratios, decays, amps, glide, glide_time, snap, snap_band, snap_time, hard):
    t = d.t_of(seconds)
    g = 1 + glide * np.exp(-t / glide_time)
    x = sum(a * np.sin(d.TAU * np.cumsum(f0 * r * g) / d.SR + rng.random() * 0.6) * np.exp(-t / c) for r, c, a in zip(ratios, decays, amps))
    x += snap * d.band(d.noise(seconds, rng), *snap_band) * np.exp(-t / snap_time)
    return d.fade(d.drive(x * np.minimum(1, t / 0.0008), hard), 0, 0.02)


DRUM = (1, 1.59, 2.14, 2.30, 2.65, 2.92, 3.50, 4.06)


def taiko(size=1.0, hit=1.0):
    return d.peak(skin(64 / size * (1 + 0.02 * rng.standard_normal()), 1.1, DRUM, np.array((0.42, 0.24, 0.17, 0.14, 0.12, 0.1, 0.08, 0.06)) * size,
                       (1, 0.62, 0.5, 0.4, 0.34, 0.3, 0.22, 0.16), 0.42, 0.028, 0.55 * hit, (500, 4200), 0.009, 1.9))


def dagga():
    x = skin(82 * (1 + 0.015 * rng.standard_normal()), 0.42, DRUM, (0.17, 0.11, 0.08, 0.07, 0.06, 0.05, 0.04, 0.03), (1, 0.7, 0.55, 0.4, 0.4, 0.3, 0.25, 0.2), 0.3, 0.02, 0.5, (700, 3500), 0.006, 2.4)
    t = d.t_of(0.42)
    return d.peak(x + 0.35 * np.sin(d.TAU * np.cumsum(96 + 60 * np.clip(t / 0.16, 0, 1)) / d.SR) * np.exp(-t / 0.12))


def tilli(tight=1.0):
    return d.peak(skin(395 * tight * (1 + 0.02 * rng.standard_normal()), 0.16, (1, 1.6, 2.2, 2.9, 3.7), (0.045, 0.035, 0.028, 0.02, 0.015), (0.8, 1, 0.8, 0.6, 0.4), 0.05, 0.006, 0.9, (1800, 8500), 0.011, 2.0))


def kick():
    t = d.t_of(0.3)
    return d.peak(d.fade(d.drive(np.sin(d.TAU * np.cumsum(48 + 210 * np.exp(-t / 0.014) + 45 * np.exp(-t / 0.06)) / d.SR) * np.exp(-t / 0.13) + 0.3 * d.band(d.noise(0.3, rng), 1500, 6000) * np.exp(-t / 0.004), 2.6), 0, 0.03))


def clap():
    t = d.t_of(0.26)
    e = sum(np.where(t >= o, np.exp(-np.maximum(0, t - o) / c), 0) for o, c in ((0, 0.004), (0.011, 0.004), (0.021, 0.005), (0.03, 0.055)))
    x = d.noise(0.26, rng)
    return d.peak(d.band(x, 900, 2600) * e + 0.4 * d.band(x, 3000, 9000) * e)


def chimta(open_=False):
    """Steel jingles on tongs."""
    s = 0.24 if open_ else 0.09
    t = d.t_of(s)
    x = sum(np.sin(d.TAU * f * t + rng.random() * 6) * np.exp(-t / (s * k)) for f, k in ((3870, 0.4), (5130, 0.35), (6470, 0.3), (7930, 0.25), (9310, 0.2)))
    return d.peak(d.fade(x * 0.35 + d.band(d.noise(s, rng), 5000, 13000) * np.exp(-t / (s * 0.25)), 0.0005, 0.01))


def crash():
    t = d.t_of(2.2)
    x = d.noise(2.2, rng)
    return d.peak(sum(d.band(x, a, b) * np.exp(-t / c) * g for a, b, c, g in ((400, 2000, 0.5, 0.4), (2000, 6000, 0.7, 0.8), (6000, 14000, 0.45, 1.0))) * np.minimum(1, t / 0.002))


def synth_bass(m, steps):
    s = steps * STEP
    t = d.t_of(s)
    f = np.full(len(t), hz(m))
    x = d.osc(f, 'saw') * 0.6 + d.osc(f * 1.006, 'saw', 0.3) * 0.6 + d.osc(f * 2.003, 'saw', 0.6) * 0.35
    x = d.sweep(x, 260 + 1900 * np.exp(-t / 0.07), 1.3, 'low') + 0.75 * np.sin(d.TAU * f * t)
    return d.fade(d.drive(x * 0.8, 2.2), 0.002, min(0.03, s / 4))


def horns(notes, steps, bright=1.0, swell=False, players=3):
    s = steps * STEP
    t = d.t_of(s + 0.09)
    out = np.zeros((len(t), 2))
    for k, m in enumerate(notes):
        for p in range(players):
            w = rng.standard_normal(4)
            f = hz(m) * 2 ** ((w[0] * 7 + 5.5 * np.sin(d.TAU * (5.2 + w[1] * 0.3) * t + w[2]) * np.clip((t - 0.18) / 0.25, 0, 1) - 90 * np.exp(-t / 0.018)) / 1200)
            late = d.n_of(abs(w[3]) * 0.006)
            v = np.roll(d.osc(f, 'saw', rng.random()), late)
            a = (np.clip((k + p * 1.7) % 5 / 4, 0, 1) * 0.8 + 0.1) * np.pi / 2
            out += v[:, None] * [np.cos(a), np.sin(a)] / (1 + 0.15 * k)
    level = np.interp(t, (0, 0.012, 0.09, s, s + 0.09), (0, 1, 0.72, 0.62, 0)) if not swell else np.interp(t, (0, s * 0.9, s, s + 0.09), (0.1, 1, 1, 0))
    top = (700 + 4300 * bright * level ** 1.6 * (0.65 + 0.35 * np.exp(-t / 0.11)))
    y = np.stack([d.sweep(out[:, c], top, 0.8, 'low') for c in range(2)], 1) * level[:, None]
    y = d.bell(d.bell(d.band(y, 140), 1150, 4, 1.2), 2600, 3, 1.2)
    return d.peak(d.drive(d.peak(y), 1.8), -3)


def tumbi(m, steps=1.0):
    """One steel string over a skin, plucked hard."""
    f = hz(m)
    s = 0.34
    n = d.n_of(s)
    period = d.SR / f
    p = int(period)
    frac = period - p
    line = d.band(rng.standard_normal(p + 2), hi=9000)
    out = np.zeros(n)
    buf = line.tolist()
    y1 = 0.0
    for i in range(n):
        a, b = buf[i % len(buf)], buf[(i + 1) % len(buf)]
        v = (a * (1 - frac) + b * frac) * 0.996
        v = 0.78 * v + 0.22 * y1
        y1 = v
        out[i] = a
        buf[i % len(buf)] = v
    out = d.drive(out / np.abs(out).max(), 2.5)
    return d.peak(d.fade(d.bell(d.bell(d.band(out, 300), 1700, 7, 2), 3400, 5, 2) * np.exp(-d.t_of(s) / 0.12), 0.0005, 0.03))


def strings(m, steps=0.9):
    s = steps * STEP
    t = d.t_of(s + 0.05)
    x = sum(d.osc(hz(m) * 2 ** (c / 1200) * np.ones(len(t)), 'saw', rng.random()) for c in (-11, -4, 3, 9))
    return d.peak(d.band(x, 260, 5200) * np.interp(t, (0, 0.012, s, s + 0.05), (0, 1, 0.6, 0)), -3)


def stems(gang=None):
    ir = d.room(1.5, 1.2, seed=11)
    tight = d.room(0.5, 0.4, seed=12)
    mono = lambda: np.zeros(LENGTH)
    wide = lambda: np.zeros((LENGTH, 2))
    T = [taiko(1.0) for _ in range(4)]
    big = [taiko(1.35, 1.2) for _ in range(3)]
    high = [taiko(0.55, 0.9) for _ in range(4)]
    D = [dagga() for _ in range(5)]
    N = [tilli() for _ in range(6)]
    pick = lambda bank: bank[rng.integers(len(bank))]
    human = lambda: 0.003 * rng.standard_normal()

    pulse = np.zeros((LENGTH // 2, 2))
    for b in range(BARS // 2):
        for s, g in ((0, 1.0), (3, 0.45), (8, 0.3 if b % 2 else 0.0), (14, 0.35 if b % 2 else 0)):
            if g:
                put(pulse, b, s, pick(big), g * 0.8, 0, human())
        for s in range(0, 16, 2):
            put(pulse, b, s, chimta(), 0.11 if s % 4 else 0.18, 0.35 if s % 8 < 4 else -0.35, human())
        for s in (6, 11, 14):
            put(pulse, b, s, pick(N), 0.1, -0.3, human())
    t = np.arange(LENGTH // 2) / d.SR
    loop = LENGTH / 2 / d.SR
    whole = lambda f: round(f * loop) / loop
    drone = sum(g * np.sin(d.TAU * whole(hz(38) * k * (1 + o)) * t + k) for k, g in ((1, 0.5), (2, 0.6), (3, 0.5), (4, 0.35), (5, 0.18), (6, 0.22), (8, 0.1)) for o in (0, 0.0021, -0.0017))
    drone *= 0.6 + 0.4 * np.sin(d.TAU * whole(1 / 3.2) * t) ** 2
    pulse += 0.055 * drone[:, None]
    pulse = ring(pulse, ir, 0.22)

    drums = wide()
    for b in range(BARS):
        fill = b % 8 == 7
        for s in range(16):
            if s in (0, 3, 6, 8, 11, 14):
                put(drums, b, s, pick(D), 0.95 if s in (0, 8) else 0.75, -0.12, human())
            else:
                put(drums, b, s, pick(N), (0.5 if s in (4, 12) else 0.3) * (1 + 0.15 * rng.standard_normal()), 0.22, human())
            if s in (4, 12, 7, 15):
                put(drums, b, s, pick(N), 0.42, 0.3, human())
        for s in (0, 4, 8, 12):
            put(drums, b, s, kick(), 0.8)
        for s in (4, 12):
            put(drums, b, s, clap(), 0.42, 0, human())
        for s, g in ((0, 1.0), (6, 0.6), (10, 0.7 if b % 2 else 0)):
            if g and not fill:
                put(drums, b, s, pick(T), g * 0.8, 0.1, human())
        for s in range(2, 16, 4):
            put(drums, b, s, chimta(True), 0.2, 0.45)
        if b % 4 == 3:
            for s in range(8, 16):
                put(drums, b, s, pick(high if s % 2 else T), 0.3 + 0.07 * (s - 8), -0.5 + (s - 8) / 7, human())
        if fill:
            for s in range(0, 8, 2):
                put(drums, b, s, pick(T), 0.7, 0.3 if s % 4 else -0.3, human())
    for b in (0, 8):
        put(drums, b, 0, crash(), 0.33, 0.15)
        put(drums, b, 0, pick(big), 0.8)
    if gang is not None:
        for b, s in ((3, 12), (7, 8), (7, 12), (11, 12), (15, 8), (15, 12)):
            put(drums, b, s, gang, 0.5)
    drums = ring(drums, tight, 0.16)

    bass = mono()
    figure = [(0, 2, 0), (2, 1, 0), (3, 2, 12), (5, 1, 0), (6, 2, 0), (8, 2, 0), (10, 1, 12), (11, 2, 0), (13, 1, 0), (14, 2, 7)]
    held = {}
    for b, r in enumerate(ROOTS):
        r = r if r < 41 else r - 12 if r > 43 else r
        for s, n, o in figure:
            if (r, n, o) not in held:
                held[r, n, o] = synth_bass(r + o - (12 if r + o > 48 else 0), n * 0.92)
            put(bass, b, s, held[r, n, o], 0.8 if s in (0, 3, 6, 8, 11) else 0.6)
    pump = np.tile(np.interp(np.arange(LENGTH // (BARS * 4)) / d.SR, (0, 0.01, 0.16), (0.35, 0.35, 1)), BARS * 4)
    bass = bass * pump

    lead = wide()
    riff = [74, 0, 74, 77, 0, 74, 72, 74, 0, 74, 69, 72, 0, 74, 0, 72]
    plucks = {m: [tumbi(m) for _ in range(2)] for m in (69, 72, 73, 74, 77)}
    runs = {}
    for b, r in enumerate(ROOTS):
        chord = [r + 12 + c for c in CHORDS[r]]
        low = [m - 12 if m > 72 else m for m in chord]
        if b < 8:
            for s, n, g in ((0, 2.6, 1.0), (3, 1.2, 0.8), (6, 1.6, 0.9)) + (((10, 1, 0.7), (12, 1, 0.8), (14, 1.6, 0.95)) if b % 2 else ()):
                put(lead, b, s, horns(low, n), 0.62 * g)
            for s, m in enumerate(riff):
                if m:
                    m = 73 if ROOTS[b] == 45 and m == 72 else m
                    put(lead, b, s, plucks[m][s % 2], 0.36 if s % 4 else 0.46, 0.3)
        else:
            put(lead, b, 0, horns(low, 13, 0.55), 0.42)
            for at, n, m in TUNE[b - 8]:
                put(lead, b, at, horns([m, m - 12], n * 0.95, 1.1, players=4), 0.7)
        for s in range(16):
            m = r + 24 + (0, 7, 12, 7)[s % 4] - (12 if r > 42 else 0)
            if (m, s % 2) not in runs:
                runs[m, s % 2] = strings(m)
            put(lead, b, s, runs[m, s % 2], 0.17 if s % 4 else 0.25, -0.4)
    put(lead, 15, 8, horns([57, 64, 69, 73], 8, 1.2, True), 0.5)
    lead = ring(lead, ir, 0.2)

    out = {'pulse': pulse, 'drums': drums, 'bass': bass, 'lead': lead}
    for k, hp in (('pulse', 38), ('drums', 38), ('bass', 34), ('lead', 150)):
        out[k] = around(out[k], lambda x: d.limit(d.compress(d.peak(d.band(x, hp), -2), -16, 2.5, 0.012, 0.12, 3), -1.5))
    return out


def sting(kind, crowd=None):
    """A two second answer to how the raid ended, over the last hit of the drums."""
    s = 3.4
    out = np.zeros((d.n_of(s), 2))
    global STEP
    ir = d.room(1.8, 1.6, seed=13)
    if kind == 'win':
        for at, n, notes, g in ((0, 2.4, (50, 57, 62, 65, 69), 1), (3, 1.4, (50, 57, 62, 65, 69), 0.8), (6, 1.8, (48, 55, 60, 64, 67), 0.9), (8, 16, (50, 57, 62, 66, 69, 74, 78), 1.1)):
            i = d.n_of(at * STEP)
            x = horns(notes, n, 1.2, players=4)
            out[i:i + len(x)] += x[:len(out) - i] * g
        beats = (0, 3, 6, 8, 9, 10, 11, 12)
    else:
        for at, n, notes, g in ((0, 5, (50, 53, 56, 62), 1), (5, 5, (49, 52, 55, 61), 0.9), (10, 14, (38, 45, 50, 53), 1)):
            i = d.n_of(at * STEP)
            x = horns(notes, n, 0.45, players=4)
            out[i:i + len(x)] += x[:len(out) - i] * g
        beats = (0, 5, 10)
    for b in beats:
        x = taiko(1.35, 1.2) * (1 if b < 9 else 0.6)
        i = d.n_of(b * STEP)
        out[i:i + len(x)] += x[:len(out) - i, None]
    out = d.reverb(out, ir, 0.24, tail=False)
    return d.limit(d.peak(d.fade(out, 0, 0.6), 1), -1.5)
