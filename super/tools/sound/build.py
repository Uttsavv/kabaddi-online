"""python super/tools/sound/build.py [voice|crowd|sfx|feet|music ...] renders and packs those parts into super/assets/sound, and rewrites their rows of super/src/sound/bank.ts."""
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.io import wavfile

import dsp as d
from dsp import LAB

ROOT = Path(__file__).resolve().parents[2]
MARK, LEAD, PAD, GAP = 0.02, 0.15, 0.1, 0.06
KBPS = {'sfx': 96, 'feet': 80, 'voice': 80, 'crowd': 112, 'raid': 128, 'win': 112, 'sting': 112}
# The takes the first game played.
TAKES = {'raid': 'raidloop_A', 'win': 'victory_B', 'sting': 'stinger_A'}
SEAM = 0.015


def render(part):
    if part == 'voice':
        import voice
        return {'voice': ({'relief': voice.relief()}, {})}
    if part == 'crowd':
        import crowd
        loops, _ = crowd.build()
        return {'crowd': ({k: x for k, x in loops.items() if k not in ('bed', 'heat')}, {k: loops[k] for k in ('bed', 'heat')})}
    if part == 'sfx':
        import sfx
        return {'sfx': (sfx.effects(), {})}
    if part == 'feet':
        import feet
        return {'feet': (feet.effects(), {})}
    return {k: ({}, {k: closed(take(k))}) if k == 'raid' else ({k: take(k)}, {}) for k in TAKES}


def take(part):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', ROOT.parent / f'audio/kabaddi_{TAKES[part]}.mp3', '-f', 'f32le', '-ar', str(d.SR), '-ac', '2', '-'], capture_output=True, check=True).stdout
    return d.limit(d.lufs_to(np.frombuffer(raw, np.float32).reshape(-1, 2).astype(float), -16), -1.5)


def closed(x):
    """Fades the end into the beginning so the loop has no click."""
    n = d.n_of(SEAM)
    k = np.linspace(0, 1, n)[:, None]
    return np.concatenate([x[n:-n], x[-n:] * (1 - k) + x[:n] * k])


def pack(name, shots, loops):
    """A click at a known place tells the runtime how far each decoder shifted the file; loops carry their own neighbours on both sides."""
    wide = any(x.ndim > 1 for x in [*shots.values(), *loops.values()])
    lay = lambda x: np.stack([x, x], 1) if wide and x.ndim == 1 else x
    zero = lambda s: np.zeros((d.n_of(s), 2) if wide else d.n_of(s))
    head = zero(LEAD)
    t = d.t_of(0.003)
    head[d.n_of(MARK):d.n_of(MARK) + len(t)] = lay(0.8 * np.sin(d.TAU * 1500 * t))
    parts, at, table = [head], len(head), {}
    for k, x in loops.items():
        n = d.n_of(PAD)
        parts += [lay(np.concatenate([x[-n:], x, x[:n]])), zero(GAP)]
        table[k] = (name, (at + n) / d.SR, len(x) / d.SR)
        at += len(x) + 2 * n + d.n_of(GAP)
    for k, x in shots.items():
        parts += [lay(x), zero(GAP)]
        table[k] = (name, at / d.SR, len(x) / d.SR)
        at += len(x) + d.n_of(GAP)
    wav = LAB / f'cache/{name}.wav'
    wavfile.write(wav, d.SR, np.concatenate(parts).astype(np.float32))
    out = ROOT / f'assets/sound/{name}.mp3'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-c:a', 'libmp3lame', '-b:a', f'{KBPS[name]}k', '-map_metadata', '-1', '-fflags', '+bitexact', out], check=True)
    print(name, round(at / d.SR, 1), 's', out.stat().st_size // 1024, 'KB')
    return table


def main():
    (LAB / 'cache').mkdir(parents=True, exist_ok=True)
    bank = ROOT / 'src/sound/bank.ts'
    shots, loops = ({k: (f, float(a), float(n)) for k, f, a, n in re.findall(r"  (\w+): \['(\w+)', ([\d.]+), ([\d.]+)\]", half)} for half in bank.read_text().split('export const LOOPS'))
    for part in sys.argv[1:] or ['voice', 'crowd', 'sfx', 'feet', 'music']:
        for name, (s, l) in render(part).items():
            table = pack(name, s, l)
            for rows, made in ((shots, s), (loops, l)):
                for k in [k for k, r in rows.items() if r[0] == name]:
                    del rows[k]
                rows |= {k: table[k] for k in made}
    row = lambda t: f"['{t[0]}', {t[1]:.5f}, {t[2]:.5f}]"
    lines = ['// Written by super/tools/sound/build.py: file, start and length in seconds.', f'export const FILES = {json.dumps(list(KBPS)).replace(chr(34), chr(39))} as const;', f'export const MARK = {MARK};',
             'export type Place = readonly [file: (typeof FILES)[number], start: number, length: number];',
             'export const SHOTS = {', *(f'  {k}: {row(v)},' for k, v in shots.items()), '} as const satisfies Record<string, Place>;',
             'export const LOOPS = {', *(f'  {k}: {row(v)},' for k, v in loops.items()), '} as const satisfies Record<string, Place>;',
             'export type Shot = keyof typeof SHOTS;', 'export type Loop = keyof typeof LOOPS;', '']
    bank.write_text('\n'.join(lines))


if __name__ == '__main__':
    main()
