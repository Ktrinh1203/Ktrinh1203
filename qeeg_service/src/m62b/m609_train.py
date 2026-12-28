from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


class Temporal(nn.Module):
    def __init__(self,width):
        super().__init__()
        self.inp=nn.Sequential(nn.Linear(width,64),nn.LayerNorm(64),nn.SiLU(),nn.Dropout(.15),nn.Linear(64,24),nn.Tanh())
        self.quality=nn.Linear(24,2)
        self.out=nn.Sequential(nn.Linear(24*5,32),nn.SiLU(),nn.Dropout(.25),nn.Linear(32,1))
    def forward(self,x):
        z=self.inp(x*F.dropout(torch.ones_like(x[:,:1]),.30,self.training))
        weight=(2*self.quality(z).tanh()).exp()
        count=torch.arange(1,x.size(1)+1,device=x.device)[None,:,None]
        avg=z.cumsum(1)/count
        sd=(z.square().cumsum(1)/count-avg.square()).clamp_min(0).add(1.e-4).sqrt()
        a,b=weight.chunk(2,-1)
        h=(a*z).cumsum(1)/a.cumsum(1)
        v=(b*z).cumsum(1)/b.cumsum(1)
        recent=(z[:,2:]+z[:,1:-1]+z[:,:-2])/3
        return self.out(torch.cat([avg[:,2:],sd[:,2:],h[:,2:],v[:,2:],recent],2)).squeeze(-1)

def bag(a):
    counts=np.arange(1,len(a)+1)[:,None]
    mu=a.cumsum(0,dtype='f8')/counts
    sd=np.sqrt((np.square(a).cumsum(0,dtype='f8')/counts-mu*mu).clip(0))
    return np.concatenate([mu,sd],1)[2:].astype('f4')
