from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


def paired(v):
    ch=v[...,:256].reshape(*v.shape[:-1],4,2,32)
    # Symmetric representation with separate posterior and frontal pairs.
    return torch.cat([ch.mean(-2).flatten(-2),(ch[...,0,:]-ch[...,1,:]).abs().flatten(-2),v[...,256:]],-1)

def describe(z):
    u=paired(z)
    q=u.sort(dim=1).values
    a=z[:,:,:256].reshape(-1,40,4,2,32)
    signed=(a[:,:,:,0]-a[:,:,:,1])
    mid=signed.mean(1).abs()
    stability=mid/(signed.abs().mean(1)+.01)
    segment=u.reshape(-1,8,5,320).mean(2)
    return torch.cat([q[:,4:36].mean(1),q[:,35]-q[:,4],q[:,38]-q[:,20],
                      segment.diff(dim=1).abs().mean(1),mid.flatten(1),stability.flatten(1)],1)
