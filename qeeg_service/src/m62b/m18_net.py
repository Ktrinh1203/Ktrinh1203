from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


def smooth(z):
    """One-sided filter. Keep the very first score, retain all threshold crossings."""
    if z.size(1) < 2:
        return z
    return torch.cat(
        [
            z[:, :1],
            0.7 * z[:, 1:2] + 0.3 * z[:, :1],
            0.58 * z[:, 2:] + 0.29 * z[:, 1:-1] + 0.13 * z[:, :-2],
        ],
        1,
    )

def short(x):
    return (x[:, 2:] + x[:, 1:-1] + x[:, :-2]) / 3

def running(x):
    return x.cumsum(1) / torch.arange(1, x.size(1) + 1, device=x.device)[None, :, None]
