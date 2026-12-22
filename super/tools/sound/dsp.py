import os
from fractions import Fraction
from pathlib import Path

import numpy as np
from scipy import signal
from scipy.interpolate import interp1d
from scipy.ndimage import minimum_filter1d, uniform_filter1d

SR = 48000
LAB = Path(os.environ.get('SOUND_LAB', '/home/user/lab/sound'))
TAU = 2 * np.pi
rng = np.random.default_rng(7)


def n_of(seconds):
    return int(round(seconds * SR))


def t_of(seconds):
    return np.arange(n_of(seconds)) / SR


def noise(seconds, r=None):
    return (r or rng).standard_normal(n_of(seconds))


def band(x, lo=None, hi=None, order=2):
    if lo and hi:
        s = signal.butter(order, [lo, min(hi, SR * 0.49)], 'band', fs=SR, output='sos')
    elif lo:
        s = signal.butter(order, lo, 'high', fs=SR, output='sos')
    else:
        s = signal.butter(order, min(hi, SR * 0.49), 'low', fs=SR, output='sos')
    return signal.sosfilt(s, x, axis=0)


def _biquad(b, a, x):
    return signal.lfilter(np.array(b) / a[0], np.array(a) / a[0], x, axis=0)


def bell(x, f, db, q=1.0):
    A, w = 10 ** (db / 40), TAU * f / SR
    al, c = np.sin(w) / (2 * q), np.cos(w)
    return _biquad([1 + al * A, -2 * c, 1 - al * A], [1 + al / A, -2 * c, 1 - al / A], x)


def shelf(x, f, db, high=False):
    A, w = 10 ** (db / 40), TAU * f / SR
    c, s = np.cos(w) * (-1 if high else 1), np.sin(w) / np.sqrt(2) * 2 * np.sqrt(A)
    g = -1 if high else 1
    b = [A * (A + 1 - (A - 1) * c + s), g * 2 * A * (A - 1 - (A + 1) * c), A * (A + 1 - (A - 1) * c - s)]
    a = [A + 1 + (A - 1) * c + s, g * -2 * (A - 1 + (A + 1) * c), A + 1 + (A - 1) * c - s]
    return _biquad(b, a, x)


def sweep(x, freqs, q=1.5, mode='band', block=64):
    """State variable filter whose centre follows freqs."""
    f = np.broadcast_to(freqs, x.shape)
    out, lo, bd = np.empty_like(x), 0.0, 0.0
    k = 1 / q
    g = np.tan(np.pi * np.clip(f[::block], 20, SR * 0.45) / SR)
    for i, gi in enumerate(g):
        a1 = 1 / (1 + gi * (gi + k))
        a2, a3 = gi * a1, gi * gi * a1
        seg = x[i * block:(i + 1) * block]
        o = out[i * block:(i + 1) * block]
        for j, v in enumerate(seg.tolist()):
            v3 = v - lo
            v1 = a1 * bd + a2 * v3
            v2 = lo + a2 * bd + a3 * v3
            bd, lo = 2 * v1 - bd, 2 * v2 - lo
            o[j] = k * v1 if mode == 'band' else v2 if mode == 'low' else v - k * v1 - v2
    return out


def osc(freqs, shape='sine', phase=0.0):
    p = np.cumsum(freqs) / SR + phase
    if shape == 'sine':
        return np.sin(TAU * p)
    d = np.asarray(freqs) / SR
    f = p % 1
    b = np.where(f < d, 2 * f / d - (f / d) ** 2 - 1, np.where(f > 1 - d, (f - 1) / d * 2 + ((f - 1) / d) ** 2 + 1, 0))
    return 2 * f - 1 - b


def env(seconds, attack, decay, curve=1.0):
    t = t_of(seconds)
    return np.minimum(1, t / max(attack, 1e-5)) * np.exp(-(np.maximum(0, t - attack) / decay) ** curve)


def curve(seconds, *points):
    t, v = zip(*points)
    return np.interp(t_of(seconds), t, v)


def fade(x, a=0.002, b=0.01):
    x = x.copy()
    na, nb = n_of(a), n_of(b)
    shape = (-1,) + (1,) * (x.ndim - 1)
    if na:
        x[:na] *= np.linspace(0, 1, na).reshape(shape)
    if nb:
        x[-nb:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, nb))).reshape(shape)
    return x


def drive(x, amount):
    return np.tanh(x * amount) / np.tanh(amount)


def mix(seconds, *layers):
    """Each layer is (start seconds, gain, samples)."""
    wide = max((l[2].ndim for l in layers), default=1) > 1
    out = np.zeros((n_of(seconds), 2) if wide else n_of(seconds))
    for at, g, x in layers:
        i = n_of(at)
        x = x[:max(0, len(out) - i)]
        out[i:i + len(x)] += g * (x[:, None] if wide and x.ndim == 1 else x)
    return out


def rate(x, factor):
    """Speeds up and raises pitch together."""
    n = int(len(x) / factor)
    if factor > 1:
        x = band(x, hi=SR * 0.47 / factor, order=6)
    return interp1d(np.arange(len(x)), x, axis=0, kind='cubic', bounds_error=False, fill_value=0)(np.arange(n) * factor)


def resample(x, a, b):
    f = Fraction(b, a)
    return signal.resample_poly(x, f.numerator, f.denominator, axis=0)


def compress(x, threshold=-20, ratio=4, attack=0.003, release=0.08, makeup=0.0):
    m = np.abs(x) if x.ndim == 1 else np.abs(x).max(1)
    hop = 32
    p = np.maximum.reduceat(m, np.arange(0, len(m), hop))
    lv, a, r = 0.0, np.exp(-hop / SR / attack), np.exp(-hop / SR / release)
    g = np.empty(len(p))
    for i, v in enumerate(p.tolist()):
        lv = v + (lv - v) * (a if v > lv else r)
        over = 20 * np.log10(lv + 1e-9) - threshold
        g[i] = -max(0, over) * (1 - 1 / ratio)
    g = 10 ** ((np.interp(np.arange(len(m)), np.arange(len(p)) * hop, g) + makeup) / 20)
    return x * (g if x.ndim == 1 else g[:, None])


def limit(x, ceiling=-1.0, release=0.05):
    c = 10 ** (ceiling / 20)
    m = np.abs(x) if x.ndim == 1 else np.abs(x).max(1)
    n = n_of(0.002)
    need = np.minimum(1, c / np.maximum(m, 1e-9))

    g = uniform_filter1d(minimum_filter1d(need, 2 * n + 1), n)
    g = np.minimum(g, uniform_filter1d(minimum_filter1d(need, 2 * n_of(release) + 1), n_of(release)))
    return np.clip(x * (g if x.ndim == 1 else g[:, None]), -c, c)


def peak(x, db=-1.0):
    return x * 10 ** (db / 20) / (np.abs(x).max() + 1e-12)


def rms_to(x, db):
    return x * 10 ** (db / 20) / (np.sqrt((x ** 2).mean()) + 1e-12)


def room(seconds, decay, lo=150, hi=7000, pre=0.012, early=12, seed=3, bright=0.45):
    """Stereo arena impulse: sparse slaps off boards and roof, then a tail whose top dies first."""
    r = np.random.default_rng(seed)
    t = t_of(seconds)
    out = np.zeros((len(t), 2))
    for c in range(2):
        w = r.standard_normal(len(t))
        for f0, f1, d in ((lo, 500, decay), (500, 2000, decay * 0.8), (2000, hi, decay * bright)):
            out[:, c] += band(w, f0, f1) * np.exp(-6.9 * t / d)
        out[:, c] *= np.minimum(1, t / 0.03)
        for k in range(early):
            i = n_of(pre + r.random() ** 1.5 * 0.09)
            out[i, c] += r.choice([-1, 1]) * (0.9 - 0.5 * k / early) * 2
    return out / np.sqrt((out ** 2).sum(0).mean())


def reverb(x, ir, wet=0.3, dry=1.0, tail=True):
    s = x if x.ndim > 1 else np.stack([x, x], 1)
    w = np.stack([signal.fftconvolve(s[:, c], ir[:, c]) for c in range(2)], 1)
    n = len(w) if tail else len(s)
    out = w[:n] * wet
    out[:len(s)] += s[:n] * dry
    return out


def _stft(x, win=1024, hop=256):
    w = np.hanning(win)
    x = np.pad(x, (win, win))
    return np.fft.rfft(np.lib.stride_tricks.sliding_window_view(x, win)[::hop] * w), w


def _istft(X, w, length, win=1024, hop=256):
    f = np.fft.irfft(X) * w
    n = (len(X) - 1) * hop + win
    out, norm = np.zeros(n), np.zeros(n)
    for i, v in enumerate(f):
        out[i * hop:i * hop + win] += v
        norm[i * hop:i * hop + win] += w * w
    return (out / np.maximum(norm, 1e-3))[win:win + length]


def envelope(X, lifter=60):
    c = np.fft.irfft(np.log(np.abs(X) + 1e-6))
    c[:, lifter:-lifter] = 0
    return np.exp(np.fft.rfft(c).real)


def whisper(x, seed=1, tilt=2.0):
    """The same mouth with air instead of vocal cords."""
    X, w = _stft(x)
    r = np.random.default_rng(seed)
    N, _ = _stft(r.standard_normal(len(x)))
    f = np.linspace(0, SR / 2, X.shape[1])
    e = envelope(X) * (np.clip(f, 200, 8000) / 1000) ** (tilt / 6 * 2) * (f > 250)
    y = _istft(e * N / np.sqrt((np.abs(N) ** 2).mean()), w, len(x))
    return y * np.sqrt((x ** 2).mean() / ((y ** 2).mean() + 1e-12))


def rough(x, depth, rate_hz, seed=2):
    r = np.random.default_rng(seed)
    m = band(r.standard_normal(len(x)), rate_hz * 0.6, rate_hz * 1.5)
    return x * (1 - depth * np.clip(0.5 + m / (2.2 * m.std()), 0, 1))


def lufs(x):
    import pyloudnorm
    y = x if len(x) > n_of(0.41) else np.pad(x, [(0, n_of(0.41) - len(x))] + [(0, 0)] * (x.ndim - 1))
    return float(pyloudnorm.Meter(SR).integrated_loudness(y))


def lufs_to(x, target):
    return x * 10 ** ((target - lufs(x)) / 20)


OCTAVES = np.array([125, 250, 500, 1000, 2000, 4000, 8000])


def octaves(x):
    f, p = signal.welch(x if x.ndim == 1 else x.mean(1), SR, nperseg=min(len(x), 8192))
    o = np.array([10 * np.log10(p[(f >= c / 1.41) & (f < c * 1.41)].sum() + 1e-15) for c in OCTAVES])
    return o - o.max()


def shape(x, target, strength=1.0, reach=24):
    """Bends the long term spectrum towards target, in dB for each octave from 125 Hz to 8 kHz."""
    target = np.asarray(target, float)
    for _ in range(2):
        gain = np.clip((target - octaves(x)) * strength, -reach, reach)
        f = np.fft.rfftfreq(4096, 1 / SR)
        g = np.interp(np.log2(np.maximum(f, 40)), np.log2([40, *OCTAVES, 16000]), [gain[0] - 12, *gain, gain[-1] - 6])
        fir = np.fft.irfft(10 ** (g / 20))
        fir = np.roll(fir, 1024)[:2048] * np.hanning(2048)
        x = signal.oaconvolve(x, fir if x.ndim == 1 else fir[:, None], axes=0)[1024:1024 + len(x)]
        strength *= 0.7
    return x
