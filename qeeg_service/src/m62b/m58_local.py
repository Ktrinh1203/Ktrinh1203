from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


class Verify(nn.Module):
    def __init__(self):
        super().__init__()
        self.enc=nn.Sequential(nn.Linear(128,36),nn.LayerNorm(36),nn.SiLU(),nn.Linear(36,12),nn.Tanh())
        self.edge=nn.Sequential(nn.Linear(192,32),nn.SiLU(),nn.Linear(32,16))
        self.classify=nn.Sequential(nn.Linear(112,48),nn.LayerNorm(48),nn.SiLU(),nn.Dropout(.25),nn.Linear(48,2))
    def forward(self,x,m):
        ok=m.reshape(-1,4,4,1).float()
        h=x.reshape(-1,4,4,320)*ok
        trend=h.sum(2)/ok.sum(2).clamp_min(1.)
        a,b,c,d=trend.unbind(1)
        diff=(d-a)*(ok[:,0].sum(1)>0)
        rise=(d-c)*(ok[:,2].sum(1)>0)
        var=((h[:,3]-d[:,None]).square()*ok[:,3]).mean(1).add(.001).sqrt()
        z=self.enc(torch.cat([v[:,:256].reshape(-1,8,32) for v in (d,rise,diff,var)],2))
        q=self.edge(torch.cat([v[:,256:] for v in (d,rise,diff)],1))
        pair=(z[:,::2]-z[:,1::2]).abs()
        return self.classify(torch.cat([z.mean(1),z.amax(1),z.amin(1),pair.mean(1),pair.flatten(1),q],1))
