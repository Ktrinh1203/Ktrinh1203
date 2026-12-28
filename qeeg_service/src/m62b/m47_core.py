from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


def waveblocks(z):
 a=z.float().reshape(-1,8,8,5,128).permute(0,1,3,2,4).reshape(-1,8,128)
 return a-a.mean(1,keepdim=True)

def wave_summary(model,a):
 h,z=model(a)
 def stats(v):
    v=v.reshape(-1,40,v.shape[1])
    return torch.cat([v.mean(1),v.std(1,unbiased=False),v.topk(3,dim=1).values.mean(1)],1)
 p=z.softmax(1)
 q=p.reshape(-1,40,3)
 return torch.cat([stats(h),stats(p)],1),torch.stack([q[:,:,2].mean(1),q[:,:,2].amax(1),q[:,:,1].amax(1)],1)
