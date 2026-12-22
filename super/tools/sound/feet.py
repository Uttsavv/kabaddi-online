import numpy as np

import dsp as d
from music import skin

rng = np.random.default_rng(47)
PENTATONIC = (0, 3, 5, 7, 10, 12, 15, 17)


def pad(f0, decay):
    """The ball of a foot settling on foam: no click, no ring, nothing above 900 Hz."""
    t = d.t_of(0.16)
    body = d.band(d.noise(0.16, rng), f0 * 0.7, f0 * 3.2, 1) * np.minimum(1, t / 0.007) * np.exp(-t / decay)
    return d.peak(d.band(body, 45, 900, 1))


def step():
    f0 = rng.uniform(95, 140)
    return d.peak(d.fade(d.mix(0.24, (0, 0.55, pad(f0 * 0.85, 0.03)), (rng.uniform(0.028, 0.045), 1, pad(f0, 0.04))), 0.002, 0.05), -4)


def praise(tier):
    """A drum hit and a run of plucked notes, longer and higher for a rarer move."""
    seconds, base = 0.9 + 0.22 * tier, 294 * 2 ** (tier / 12)
    notes = []
    for i in range(2 + tier):
        f, t = base * 2 ** (PENTATONIC[i + (tier > 2)] / 12), d.t_of(0.6)
        pluck = sum(np.sin(d.TAU * f * k * t) * np.exp(-t * (2.5 + 2.2 * k)) / k ** 1.3 for k in range(1, 7)) * np.minimum(1, t / 0.002)
        notes.append((0.055 * i, 0.5 + 0.06 * i, d.fade(pluck, 0, 0.05)))
    drum = skin(92 - 6 * tier, 0.6, (1, 1.59, 2.14, 2.65), np.array((0.2, 0.12, 0.09, 0.06)), (1, 0.6, 0.4, 0.3), 0.4, 0.025, 0.4, (500, 3500), 0.008, 1.8)
    wet = d.reverb(d.mix(seconds, (0, 0.35 + 0.13 * tier, drum), *notes), d.room(0.8, 0.4, seed=9), 0.18, tail=False).mean(1)
    return d.peak(d.fade(wet, 0, 0.12), -3)


def effects():
    return {f'step{i}': step() for i in range(6)} | {f'praise{i}': praise(i) for i in range(5)}
