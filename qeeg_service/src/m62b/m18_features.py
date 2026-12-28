from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


BANDS = ((2, 8), (8, 16), (16, 26), (26, 40), (40, 60), (60, 88))

LEFT = [0, 2, 4, 6, 0, 1, 0, 1, 2, 3, 2, 3, 4, 5, 0, 1]

RIGHT = [1, 3, 5, 7, 2, 3, 4, 5, 4, 5, 6, 7, 6, 7, 6, 7]

WIDTH = 8 * 6 * 4 + 16 * 6 * 3 + 8 * 5 + 8 * 7

@torch.no_grad()
def extract(x):
    """Within one 40 s block, robust spatial spectra, temporal variability and morphology."""
    if x.ndim != 3 or tuple(x.shape[1:]) != (8, 10000):
        raise ValueError("Wrong channel count or sampling rate")
    x = x - x.mean(1, keepdim=True)
    z = x.reshape(-1, 8, 20, 500)
    t = torch.linspace(-1, 1, 500, device=z.device)
    z = z - z.mean(-1, keepdim=True)
    z = z - ((t * z).sum(-1, keepdim=True) / t.square().sum()) * t
    win = torch.hann_window(500, periodic=False, device=z.device)
    f = torch.fft.rfft(z * win, dim=-1)[..., :88] / (500 * 0.375) ** 0.5
    power = f.real.square() + f.imag.square()
    e = torch.stack([power[..., b:e].mean(-1) for b, e in BANDS], -1).clamp_min(1e-6)
    rel = (e / e.sum(-1, keepdim=True)).log()
    # Non-overlapping 2 s intervals. Avoid domination by brief high-amplitude activity.
    log = e.log().sort(2).values
    spatial = [
        rel.mean(2),
        log[:, :, 2:-2].mean(2),
        log[:, :, 15] - log[:, :, 4],
        log[:, :, -2] - log[:, :, 10],
    ]
    cross = f[:, LEFT] * f[:, RIGHT].conj()
    denom = (e[:, LEFT] * e[:, RIGHT]).sqrt()
    coherence = torch.stack([cross[..., b:e].mean(-1) for b, e in BANDS], -1) / denom
    cov = coherence.mean(2)
    spatial.extend([cov.real, cov.imag.abs(), coherence.real.std(2)])
    # Dominant rhythm and entropy, limited to the 1-44 Hz band.
    p = power[..., 2:88].clamp_min(1e-7)
    p = p / p.sum(-1, keepdim=True)
    peak = p[..., 10:26]
    fx = torch.arange(12, 28, device=p.device) * 0.5
    center = (peak * fx).sum(-1) / peak.sum(-1).clamp_min(1e-9)
    entropy = -(p * p.log()).sum(-1)
    a = peak.sum(-1)
    spatial.extend(
        [center.mean(2), center.std(2), entropy.mean(2), entropy.std(2), a.std(2)]
    )
    # Filtered morphology and robust complexity. No new temporal context here.
    u = torch.fft.rfft(z, dim=-1)
    u[..., :2] = 0
    u[..., 88:] = 0
    b = torch.fft.irfft(u, n=500, dim=-1)
    sd = b.std(-1).clamp_min(1e-4)
    d = b.diff(dim=-1)
    ratio = d.std(-1).clamp_min(1e-5) / sd
    sharp = d.abs().amax(-1) / sd
    crest = b.abs().amax(-1) / sd
    kurt = (b / sd.unsqueeze(-1)).pow(4).mean(-1).clamp_min(0.01).log()
    spatial.extend(
        [
            sd.log().std(2),
            ratio.mean(2),
            ratio.std(2),
            sharp.amax(2),
            crest.amax(2),
            kurt.mean(2),
            kurt.amax(2),
        ]
    )
    out = torch.cat([v.flatten(1) for v in spatial], dim=1)
    if out.shape != (len(x), WIDTH):
        raise ValueError("Unexpected descriptor width")
    return out
