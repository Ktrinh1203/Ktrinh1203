from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


def local_evidence(v):
    # v[0] is the score at second 1, never allowed to send. The first eligible score is v[3].
    x=v[3:].astype('f8')
    z=x-.55
    z[2:]=np.maximum(z[2:],.60*x[2:]+.25*x[1:-1]+.15*x[:-2])
    prev=np.full_like(z,-np.inf)
    for j in (1,2,3,4):prev[j:]=np.maximum(prev[j:],z[:-j])
    idx=np.flatnonzero(z>prev)
    return idx+4,z[idx],prev[idx]

def starts(local,cut):
    t,u,h=local
    return t[(u>=cut)&(h<cut)]

def local_scores(v):
    assert v.shape[:2]==(2,3)
    z=v.mean(1,dtype='f8')
    return {'L1':z[0],'L2':z[1],'both':.5*(z[0]+z[1])}
