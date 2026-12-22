"""Four layers of one drum figure that the runtime stacks as the raider's breath runs out. No tune: skin, wood and one held note."""
import numpy as np

import dsp as d

BPM = 132
STEP = 60 / BPM / 4
BARS = 8
LENGTH = d.n_of(STEP * 16 * BARS)
rng = np.random.default_rng(132)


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


def chimta(open_=False):
    """Steel jingles on tongs."""
    s = 0.24 if open_ else 0.09
    t = d.t_of(s)
    x = sum(np.sin(d.TAU * f * t + rng.random() * 6) * np.exp(-t / (s * k)) for f, k in ((3870, 0.4), (5130, 0.35), (6470, 0.3), (7930, 0.25), (9310, 0.2)))
    return d.peak(d.fade(x * 0.35 + d.band(d.noise(s, rng), 5000, 13000) * np.exp(-t / (s * 0.25)), 0.0005, 0.01))


def heart():
    """Deep, with enough of it between 150 and 400 Hz to reach a phone's speaker."""
    t = d.t_of(0.5)
    body = np.sin(d.TAU * np.cumsum(52 + 26 * np.exp(-t / 0.03)) / d.SR) * np.exp(-t / 0.13)
    skin_ = d.band(d.noise(0.5, rng), 120, 420) * np.exp(-t / 0.05)
    return d.peak(d.fade(d.drive(body + 0.5 * skin_ / np.abs(skin_).max(), 1.6) * np.minimum(1, t / 0.006), 0, 0.05))


def held(low, high, breathing):
    """A drone whose partials all fit the loop, so it has no seam."""
    t = np.arange(LENGTH) / d.SR
    whole = lambda f: round(f * LENGTH / d.SR) / (LENGTH / d.SR)
    x = np.zeros(LENGTH)
    for root in (low, high):
        for k in range(1, 9):
            for o in (0, 0.003, -0.0024):
                x += np.sin(d.TAU * whole(root * k * (1 + o)) * t + k * 1.7 + o * 900) / k ** 1.1
    return x / np.abs(x).max() * (1 - breathing + breathing * np.sin(d.TAU * whole(BPM / 60) * t) ** 2)


def stems():
    ir, tight = d.room(1.1, 0.8, seed=11), d.room(0.5, 0.4, seed=12)
    wide = lambda: np.zeros((LENGTH, 2))
    big, deep, low, wood = [taiko(1.3, 1.1) for _ in range(3)], [heart() for _ in range(3)], [dagga() for _ in range(5)], [tilli() for _ in range(6)]
    pick = lambda bank: bank[rng.integers(len(bank))]
    human = lambda: 0.003 * rng.standard_normal()

    pulse = wide()
    for b in range(BARS):
        for s in (0, 8):
            put(pulse, b, s, pick(deep), 1.0, 0, human())
            put(pulse, b, s + 3, pick(deep), 0.5, 0, human())
    pulse = ring(pulse, ir, 0.12)

    hands = wide()
    for b in range(BARS):
        for s, g in ((0, 0.8), (3, 0.45), (6, 0.7), (8, 0.8), (11, 0.45), (14, 0.7)):
            put(hands, b, s, d.band(pick(low), hi=1500), g, -0.15, human())
        for s in range(2, 16, 4):
            put(hands, b, s, d.band(pick(wood), hi=2600), 0.22, 0.25, human())
    hands = ring(hands + 0.05 * held(73.4, 110, 0.5)[:, None], tight, 0.18)

    dhol = wide()
    for b in range(BARS):
        for s, g in ((0, 1.0), (3, 0.7), (6, 0.85), (8, 0.95), (11, 0.7), (14, 0.85)):
            put(dhol, b, s, pick(low), g, -0.15, human())
        for s in range(16):
            put(dhol, b, s, pick(wood), (0.55 if s % 4 == 2 else 0.3 if s % 2 == 0 else 0.2), 0.25, human())
        if b % 4 == 3:
            for s in range(10, 16):
                put(dhol, b, s, pick(low), 0.55 + 0.06 * (s - 10), -0.15, human())
    dhol = ring(dhol, tight, 0.16)

    peak = wide()
    for b in range(BARS):
        for s in range(0, 16, 4):
            put(peak, b, s, pick(big), 0.95 if s in (0, 8) else 0.6, 0.1, human())
        for s in range(16):
            put(peak, b, s, pick(wood), 0.55 if s % 3 == 0 else 0.34, 0.4, human())
            put(peak, b, s + 0.5, pick(wood), 0.2, -0.4, human())
            if s % 2:
                put(peak, b, s, pick(low), 0.55, -0.3, human())
        for s in range(2, 16, 4):
            put(peak, b, s, chimta(True), 0.16, 0.5)
    peak = ring(peak + 0.13 * d.band(held(73.4, 77.8, 0.7), 60, 2200)[:, None], tight, 0.16)

    out = {'pulse': pulse, 'hands': hands, 'dhol': dhol, 'peak': peak}
    return {k: d.limit(d.lufs_to(around(d.band(x, 38), lambda y: d.compress(d.peak(y, -2), -16, 2.5, 0.012, 0.12, 3)), -18), -1.5) for k, x in out.items()}
