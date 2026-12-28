from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


def post(x):
    assert len(x)>=9
    h=np.lib.stride_tricks.sliding_window_view(x[3:],6)
    return .75*h.mean(-1)+.25*h.min(-1)
