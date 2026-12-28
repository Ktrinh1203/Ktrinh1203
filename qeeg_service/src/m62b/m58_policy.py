from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


def tick(x,cut):
    yes=x>=cut
    return (np.flatnonzero(yes&~np.r_[False,yes[:-1]])+9).tolist() if len(yes) else []
