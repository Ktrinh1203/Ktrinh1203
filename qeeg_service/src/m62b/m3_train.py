from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


def pool(h, n):
    # Batch x time x channels, with padding on the right only.
    def roll(v, k):
        t = v.shape[1]
        s = F.pad(v.cumsum(1), (0, 0, 1, 0))
        i = torch.arange(1, t + 1, device=v.device)
        return (s[:, 1:] - s[:, (i - k).clamp_min(0)]) / i.clamp_max(k)[None, :, None]

    short = roll(h, 3)
    if n == 3:
        return short
    m = roll(h, n)
    sd = (1e-4 + (roll(h.square(), n) - m.square()).clamp_min(0)).sqrt()
    return torch.cat([short, m, sd], dim=-1)
