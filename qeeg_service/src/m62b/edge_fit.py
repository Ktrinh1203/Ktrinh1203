from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


def gain_center(values):
    """Remove uniform shifts of log power. Other features are relative or differences."""
    a = np.array(values, dtype="f4", copy=True)
    med = a[..., :160].reshape(*a.shape[:-1], 8, 20)
    center = med[..., :4].mean(axis=(-1, -2), keepdims=True)
    med[..., :4] -= center
    return a

def pack_affine(weights):
    a = np.maximum(np.abs(weights).max(axis=1), 1e-6).astype("f4") / 127.0
    quant = np.clip(np.rint(weights / a[:, None]), -127, 127).astype(np.int8)
    return quant, a
