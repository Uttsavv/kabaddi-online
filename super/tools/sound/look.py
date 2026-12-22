"""python look.py mix.wav out.png: spectrogram with the started sounds, loudness, and what a phone speaker would leave."""
import json
import sys
from pathlib import Path

import dsp as d
import speech
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import numpy as np
from scipy.io import wavfile
from scipy import signal

COLOUR = {'hits': '#ff5050', 'voice': '#ffe14d', 'others': '#ff9d2e', 'crowd': '#5ad1ff', 'heart': '#ff4fd8', 'desk': '#b6ff6b'}


def run(path, out):
    sr, x = wavfile.read(path)
    x = x / 32768
    log = Path(path).with_suffix('.json')
    plays = json.loads(log.read_text()) if log.exists() else []
    phone = d.band(x.mean(1), 350, order=4)
    p = lambda a: 20 * np.log10(np.abs(a).max() + 1e-9)
    print(f'loudness {d.lufs(x):.1f} LUFS, mono {d.lufs(x.mean(1)):.1f}, phone {d.lufs(phone):.1f}; peak {p(x):.2f} dB, true peak {p(signal.resample_poly(x, 4, 1, axis=0)):.2f} dB; crest {p(x) - 10 * np.log10((x ** 2).mean()):.1f} dB')
    f, t, S = signal.spectrogram(x.mean(1), sr, 'hann', 2048, 1536)
    fig, ax = plt.subplots(3, 1, figsize=(20, 11), height_ratios=[5, 1.3, 1.3], sharex=True)
    ax[0].pcolormesh(t, f, 10 * np.log10(S + 1e-11), vmin=-100, vmax=-35, cmap='magma', rasterized=True)
    ax[0].set_yscale('log'); ax[0].set_ylim(30, 20000)
    last = {}
    for at, name, bus, gain, pan in plays:
        if bus in COLOUR and at - last.get(name, -9) > 0.3:
            last[name] = at
            row = list(COLOUR).index(bus)
            ax[0].text(at, 19000 * 0.78 ** row, name, color=COLOUR[bus], fontsize=6, va='top')
    n = int(sr * 0.05)
    e = lambda a: 10 * np.log10(np.add.reduceat(a ** 2, np.arange(0, len(a), n)) / n + 1e-9)
    for a, y, c in ((ax[1], x.mean(1), 'k'), (ax[2], phone, 'tab:blue')):
        v = e(y)
        a.plot(np.arange(len(v)) * 0.05, v, c); a.set_ylim(-60, 0); a.grid(alpha=0.3)
    ax[1].set_ylabel('dB'); ax[2].set_ylabel('phone dB'); ax[0].set_xlim(0, len(x) / sr)
    fig.tight_layout(); fig.savefig(out, dpi=70)


if __name__ == '__main__':
    run(*sys.argv[1:3])
