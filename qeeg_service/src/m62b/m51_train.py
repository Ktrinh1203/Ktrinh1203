from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly
from .m49_model import Local as Local

class Ordered(nn.Module):
    def __init__(self):
        super().__init__()
        self.base=Local()
        self.site=nn.Linear(60,12)
        self.kernel=nn.Linear(36,12)
        self.proj=nn.Linear(96,32)
    def forward(self,x):
        a=self.base(x[:2])
        h=F.silu(self.site(x[2].float().flatten(-3)))
        # Causal convolution with current and two past steps. Region and side are preserved.
        p=F.pad(h,(0,0,0,0,2,0))
        t=F.silu(self.kernel(torch.cat([p[:,:,j:j+8] for j in range(3)],-1)))
        u=torch.cat([t.mean(2),t.amax(2)],-1).flatten(2)
        return a+.5*self.proj(F.dropout(u,.18,self.training)).tanh()
