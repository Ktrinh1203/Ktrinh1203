from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly
from .m17_net import Branch as M17
from .m18_net import smooth as smooth
from .m18_robust_net import Gate as Gate
from .m18_robust_net import Spatial as Spatial
from .m7_net import Net as M9

def recent(u,width):
    # A fractional block contributes only its proportional weight. No future frames.
    t=torch.arange(1,u.size(1)+1,device=u.device)
    full=int(width)
    frac=width-full
    prefix=F.pad(u.cumsum(1),(0,0,1,0))
    i=(t-full).clamp_min(0)
    out=prefix[:,1:]-prefix[:,i]
    if frac:
        out=out+frac*(prefix[:,i]-prefix[:,(i-1).clamp_min(0)])
    return out/t.clamp_max(float(width))[None,:,None]

class Multi(nn.Module):
    """2, 5, 10 min windows with exact 5-second packets, including temporal variance."""
    def __init__(self):
        super().__init__()
        self.encode=nn.Sequential(nn.Linear(96,28),nn.SiLU(),nn.Linear(28,16),nn.Tanh())
        self.out=nn.Linear(96,1)
    def forward(self,u):
        b,n=u.shape[:2]
        x=self.encode(u).reshape(b,n*8,16)
        flat=torch.cat([x,x.square()],2)
        z=[]
        for width in (24,60,120):
            v=recent(flat,width)[:,23::8]
            av,sq=v.chunk(2,dim=2)
            z.extend((av,(sq-av.square()).clamp_min(0).add(.0001).sqrt()))
        h=torch.cat(z,dim=2)
        return self.out(h*F.dropout(torch.ones_like(h[:,:1]),.28,self.training)).squeeze(-1)

class Screen(nn.Module):
    def __init__(self,multi=False):
        super().__init__()
        self.m9=M9()
        self.m17=M17()
        self.spatial=Spatial()
        self.gate=Gate()
        self.multi=Multi() if multi else None
    def forward(self,x9,x17,c,e,q):
        # All four features are already standardized using the fit people only.
        a=self.m9(x9)
        b,_=self.m17(x17)
        d=self.spatial(c,e,q)
        raw=torch.stack([a,b,d],2)
        z=self.gate(raw,q)[0]
        if self.multi is not None:
            h=self.multi(x17)
            z=.72*z+.28*smooth(h)
            raw=torch.cat([raw,h[:,:,None]],2)
        return z,raw
