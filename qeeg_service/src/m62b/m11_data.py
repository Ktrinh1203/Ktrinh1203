from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly
from scipy.fft import rfft as rfft

HANN = np.hanning(500).astype("f4")

BINS = [2, 4, 6, 8, 12, 16, 20, 24, 28, 40, 56, 72]

WIDTH = 96

def describe(raw):
    raw = np.asarray(raw, dtype="f4")
    if raw.shape[1:] != (8, 1250) or not np.isfinite(raw).all():
        raise ValueError("EEG")
    valid = (np.ptp(raw, axis=2) > 0).all(1)
    x = raw - raw.mean(1, keepdims=True)
    y = np.lib.stride_tricks.sliding_window_view(x, 500, axis=-1)[:, :, ::250]
    f = rfft((y - y.mean(-1, keepdims=True)) * HANN, axis=-1, workers=1)[..., :90]
    energy = np.add.reduceat(f.real**2 + f.imag**2, BINS, axis=-1) * 1e-5
    e = np.sqrt(energy + 0.0001).mean(2) ** 2
    p = np.log(e / e.sum(-1, keepdims=True))
    paired = (p[:, ::2] + p[:, 1::2]) * 0.5
    bands = np.log(np.add.reduceat(e, [0, 3, 5, 8], axis=-1))
    sym = (bands[:, ::2] + bands[:, 1::2]) * 0.5
    diff = np.abs(bands[:, ::2] - bands[:, 1::2])
    corr = (x[:, ::2] * x[:, 1::2]).mean(-1) / np.sqrt(
        (x[:, ::2] ** 2).mean(-1) * (x[:, 1::2] ** 2).mean(-1) + 1e-6
    )
    rough = np.log(np.diff(x, axis=-1).std(-1) + 0.001)
    peak = np.log(np.max(np.abs(x), axis=-1) + 0.001)
    v = np.hstack(
        [
            paired.reshape(-1, 48),
            sym.reshape(-1, 16),
            diff.reshape(-1, 16),
            corr,
            (rough[:, ::2] + rough[:, 1::2]) * 0.5,
            peak.reshape(len(x), 4, 2).max(-1),
            np.abs(rough[:, ::2] - rough[:, 1::2]),
        ]
    )
    if v.shape != (len(raw), WIDTH) or not np.isfinite(v).all():
        raise ValueError("width")
    v[~valid] = np.nan
    return v.astype("f4")
