"""Stand-ins for listening: a transcriber (openai/whisper-small) and an AudioSet tagger (MIT/ast-finetuned-audioset-10-10-0.4593), both under SOUND_LAB/ears."""
import os
import sys
from fractions import Fraction
from pathlib import Path

LAB = Path(os.environ.get('SOUND_LAB', '/home/user/lab/sound'))
sys.path.insert(0, str(LAB / 'py'))
import numpy as np
import torch
from scipy.signal import resample_poly
from transformers import AutoFeatureExtractor, AutoModelForAudioClassification, WhisperForConditionalGeneration, WhisperProcessor

_held = {}


def _get(key, make):
    if key not in _held:
        _held[key] = make()
    return _held[key]


def _at(x, sr, to):
    x = np.asarray(x, np.float64)
    x = x.mean(1) if x.ndim > 1 else x
    f = Fraction(to, sr)
    return resample_poly(x, f.numerator, f.denominator).astype(np.float32)


@torch.no_grad()
def hear(x, sr, language='hi'):
    d = LAB / 'ears/whisper-small'
    p, m = _get('asr', lambda: (WhisperProcessor.from_pretrained(d), WhisperForConditionalGeneration.from_pretrained(d).eval()))
    f = p(_at(x, sr, 16000), sampling_rate=16000, return_tensors='pt').input_features
    return p.batch_decode(m.generate(f, language=language, task='transcribe', max_new_tokens=120), skip_special_tokens=True)[0].strip()


@torch.no_grad()
def tags(x, sr, k=6):
    d = LAB / 'ears/ast-finetuned-audioset-10-10-0.4593'
    p, m = _get('ast', lambda: (AutoFeatureExtractor.from_pretrained(d), AutoModelForAudioClassification.from_pretrained(d).eval()))
    s = torch.sigmoid(m(**p(_at(x, sr, 16000), sampling_rate=16000, return_tensors='pt')).logits[0])
    return [(m.config.id2label[int(i)], round(float(s[i]), 2)) for i in s.argsort(descending=True)[:k]]
