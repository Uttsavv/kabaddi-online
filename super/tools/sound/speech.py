"""Kokoro-82M with its pitch, loudness and timing opened up. SOUND_LAB holds hexgrad/Kokoro-82M in model/ and pip install --target py kokoro transformers pyloudnorm matplotlib."""
import importlib.util
import json
import os
import sys
import types
from pathlib import Path

LAB = Path(os.environ.get('SOUND_LAB', '/home/user/lab/sound'))
sys.path.insert(0, str(LAB / 'py'))
import numpy as np
import torch

SR = 24000
torch.set_num_threads(int(os.environ.get('SOUND_THREADS', 1)))
torch.set_flush_denormal(True)


def _load():
    pkg = types.ModuleType('kokoro')
    pkg.__path__ = [str(LAB / 'py/kokoro')]
    sys.modules['kokoro'] = pkg
    spec = importlib.util.spec_from_file_location('kokoro.model', LAB / 'py/kokoro/model.py')
    mod = importlib.util.module_from_spec(spec)
    sys.modules['kokoro.model'] = mod
    spec.loader.exec_module(mod)
    return mod.KModel(json.loads((LAB / 'model/config.json').read_text()), str(LAB / 'model/kokoro-v1_0.pth')).eval()


_model = None
_packs = {}


def pack(name):
    if name not in _packs:
        _packs[name] = torch.load(LAB / f'model/voices/{name}.pt', weights_only=True)
    return _packs[name]


def blend(parts):
    total = sum(parts.values())
    return sum(pack(n) * (w / total) for n, w in parts.items())


@torch.no_grad()
def speak(phonemes, voice, speed=1.0, pitch=None, power=None, stretch=None):
    """pitch and power reshape the frame curves (80 a second); stretch maps symbols to duration factors. Returns audio, symbol starts in seconds and the pitch curve."""
    global _model
    if _model is None:
        _model = _load()
    m = _model
    kept = [p for p in phonemes if p in m.vocab]
    ref = (blend(voice) if isinstance(voice, dict) else pack(voice))[min(len(kept) - 1, 509)]
    ids = torch.LongTensor([[0, *(m.vocab[p] for p in kept), 0]])
    n = torch.LongTensor([ids.shape[-1]])
    mask = torch.zeros_like(ids, dtype=torch.bool)
    hidden = m.bert_encoder(m.bert(ids, attention_mask=(~mask).int())).transpose(-1, -2)
    s = ref[:, 128:]
    d = m.predictor.text_encoder(hidden, s, n, mask)
    x, _ = m.predictor.lstm(d)
    dur = torch.sigmoid(m.predictor.duration_proj(x)).sum(-1).squeeze(0) / speed
    if stretch:
        for i, p in enumerate(kept):
            dur[i + 1] *= stretch.get(p, 1)
    dur = torch.round(dur).clamp(min=1).long()
    align = torch.zeros(ids.shape[1], int(dur.sum()))
    align[torch.repeat_interleave(torch.arange(ids.shape[1]), dur), torch.arange(int(dur.sum()))] = 1
    f0, level = m.predictor.F0Ntrain(d.transpose(-1, -2) @ align[None], s)
    if pitch:
        f0 = torch.as_tensor(np.asarray(pitch(f0[0].numpy().copy()), np.float32))[None]
    if power:
        level = torch.as_tensor(np.asarray(power(level[0].numpy().copy()), np.float32))[None]
    audio = m.decoder(m.text_encoder(ids, n, mask) @ align[None], f0, level, ref[:, :128]).squeeze().numpy()
    starts = np.concatenate([[0], np.cumsum(dur.numpy())])[1:-1] / 40
    return audio.astype(np.float64), list(zip(kept, starts)), f0[0].numpy()
