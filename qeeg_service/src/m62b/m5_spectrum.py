from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly
from scipy.fft import rfft as rfft

HANN = np.hanning(500).astype("f4")

SCALE = np.float32(2 / (500 * (HANN @ HANN)))

BINS = np.array([2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 30, 36, 44, 56, 72])

LEFT = [0, 1, 2, 3, 4, 5]

RIGHT = [2, 3, 6, 7, 6, 7]

WIDTH = 18 * 7 + 6 * 4 + 6 * 4 + 6 * 4

def describe(raw):
    a = np.asarray(raw, dtype="f4")
    if a.ndim != 3 or a.shape[1:] != (8, 10000) or not np.isfinite(a).all():
        raise ValueError("Expected finite 8x10000 samples")
    # No sample from the next 40 s interval is read.
    z = a.reshape(len(a), 8, 20, 500)
    z = z - z.mean(-1, keepdims=True)
    z -= z.mean(1, keepdims=True)
    fft = rfft(z * HANN, axis=-1, workers=1)[..., :88]

    def energy(f):
        return (f.real**2 + f.imag**2) * SCALE

    def robust(v):
        # Remove the two largest and two smallest subframes independently.
        return np.partition(v, [2, 17], axis=2)[:, :, 2:18].mean(2)

    def spectrum(f):
        return np.add.reduceat(energy(f), BINS, axis=-1)

    def relative(v):
        p = robust(v)
        return np.log((p + 0.0001) / (p.sum(-1, keepdims=True) + 0.0018))

    def bilateral(v):
        return (v[:, ::2] + v[:, 1::2]) * 0.5

    def bands(v):
        return np.add.reduceat(v, [0, 3, 7, 12, 14, 16], axis=-1)

    e = spectrum(fft)
    regional = bilateral(relative(e))
    bipolar = bilateral(relative(spectrum(fft[:, LEFT] - fft[:, RIGHT])))
    band = bands(e)
    logs = np.log(band + 0.0001)
    asym = robust(np.abs(logs[:, ::2] - logs[:, 1::2]))
    spread = bilateral(logs.std(2))
    cross = (fft[:, ::2] * fft[:, 1::2].conj()).real * SCALE
    corr = bands(np.add.reduceat(cross, BINS, axis=-1)) / np.sqrt(
        (band[:, ::2] + 1e-6) * (band[:, 1::2] + 1e-6)
    )
    out = np.hstack(
        [v.reshape(len(a), -1) for v in (regional, bipolar, asym, spread, robust(corr))]
    )
    if out.shape != (len(a), WIDTH) or not np.isfinite(out).all():
        raise ValueError("Invalid spectra")
    return out.astype("f4")
