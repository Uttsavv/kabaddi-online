"""python super/tools/sound/build.py [voice|crowd|sfx|music|pack ...] renders the parts, then packs every part it has into super/assets/sound and super/src/sound/bank.ts."""
import json
import pickle
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.io import wavfile

import dsp as d
from speech import LAB

ROOT = Path(__file__).resolve().parents[2]
MARK, LEAD, PAD, GAP = 0.02, 0.15, 0.1, 0.06
KBPS = {'sfx': 96, 'voice': 80, 'crowd': 112, 'pulse': 96, 'drums': 128, 'bass': 64, 'lead': 128}


def render(part):
    if part == 'voice':
        import voice
        out = {}
        for level in range(4):
            words = voice.words(level)
            out |= {f'kabaddi{level}{chr(97 + i)}': w for i, w in enumerate(words)}
        out['gasp'] = voice.gasp()
        out['relief'] = voice.relief()
        return {'voice': (out, {})}
    if part == 'crowd':
        import crowd
        loops, _ = crowd.build()
        return {'crowd': ({k: x for k, x in loops.items() if k not in ('bed', 'heat', 'chant')}, {k: loops[k] for k in ('bed', 'heat', 'chant')})}
    if part == 'sfx':
        import music
        import sfx
        say = sfx.voices()
        o = sfx.effects(say)
        aura = o.pop('aura')
        o['win'], o['lose'] = (music.sting(k).mean(1) * 1.2 for k in ('win', 'lose'))
        (LAB / 'cache').mkdir(exist_ok=True)
        pickle.dump(say['gang'], open(LAB / 'cache/gang.pkl', 'wb'))
        return {'sfx': (o, {'aura': aura})}
    import music
    gang = LAB / 'cache/gang.pkl'
    s = music.stems(pickle.load(open(gang, 'rb')) if gang.exists() else None)
    return {k: ({}, {k: x}) for k, x in s.items()}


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
    cache = LAB / 'cache'
    cache.mkdir(exist_ok=True)
    for part in [p for p in sys.argv[1:] if p != 'pack'] if sys.argv[1:] else ['voice', 'crowd', 'sfx', 'music']:
        for name, made in render(part).items():
            pickle.dump(made, open(cache / f'{name}.part', 'wb'))
    shots, loops = {}, {}
    for name in KBPS:
        s, l = pickle.load(open(cache / f'{name}.part', 'rb'))
        table = pack(name, s, l)
        loops |= {k: table[k] for k in l}
        shots |= {k: table[k] for k in s}
    row = lambda t: f"['{t[0]}', {t[1]:.5f}, {t[2]:.5f}]"
    lines = ['// Written by super/tools/sound/build.py: file, start and length in seconds.', f'export const FILES = {json.dumps(list(KBPS)).replace(chr(34), chr(39))} as const;', f'export const MARK = {MARK};',
             'export type Place = readonly [file: (typeof FILES)[number], start: number, length: number];',
             'export const SHOTS = {', *(f'  {k}: {row(v)},' for k, v in shots.items()), '} as const satisfies Record<string, Place>;',
             'export const LOOPS = {', *(f'  {k}: {row(v)},' for k, v in loops.items()), '} as const satisfies Record<string, Place>;',
             'export type Shot = keyof typeof SHOTS;', 'export type Loop = keyof typeof LOOPS;', '']
    (ROOT / 'src/sound/bank.ts').write_text('\n'.join(lines))


if __name__ == '__main__':
    main()
