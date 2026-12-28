from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


def high(a):
    # Coordinates are t-9 s, history strictly before previous 12 seconds.
    out=np.full(len(a),True)
    if len(a)>52:
        p=maximum_filter1d(a,size=1200,origin=599,mode='constant',cval=-np.inf)
        out[52:]=a[52:]>=p[39:-13]
    return out

def offers(x,cfg):
    t=np.asarray(cfg['cut']);u=np.asarray(cfg['mid'])
    scale=t-u;assert np.all(scale>.1)
    z=(x-t[:,None])/scale[:,None]
    mix=np.array([.25,.25,.50])@z
    def rising(a,peak=None):
        v=a>=0
        mask=v&~np.r_[False,v[:-1]]
        return (np.flatnonzero(mask if peak is None else mask&high(peak))+9).tolist()
    return dict(B=rising(z[1]),C=rising(z[2]),blend=rising(mix-cfg['mix']),
                Cpeak=rising(z[2],z[2]),Bpeak=rising(z[1],z[1]),rankH=rising(z[1],z[0]),peak=rising(mix-cfg['mix'],mix))
