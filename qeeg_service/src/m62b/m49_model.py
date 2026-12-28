from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly
from .m18_net import smooth as smooth

def drop(x,p,on):
    # Locked masks across time keep dropout from creating artificial events.
    return x*F.dropout(torch.ones_like(x[:,:1]),p,on)

class Spectrum(nn.Module):
    """Four spectro-spatial views, encoded and regularized independently."""
    def __init__(self):
        super().__init__()
        self.views=nn.ModuleList(nn.Linear(width,12) for width in (678,192,576,948))
        self.proj=nn.Linear(48,32)
    def forward(self,x):
        h=torch.cat([layer(drop(v,.17,self.training)).tanh()
                   for layer,v in zip(self.views,x,strict=True)],dim=-1)
        return self.proj(drop(h,.23,self.training)).tanh()

class Local(nn.Module):
    """Shared morphology encoder across electrode sites. Symmetric homologous pairs."""
    def __init__(self):
        super().__init__()
        self.ch=nn.Sequential(nn.Linear(141,24),nn.SiLU(),nn.Linear(24,12),nn.Tanh())
        self.coh=nn.Linear(336,16)
        self.proj=nn.Linear(124,32)
    def forward(self,x):
        u,rel=x
        h=self.ch(drop(u,.15,self.training))
        a,b=h[:,:,::2],h[:,:,1::2]
        sym=torch.cat([.5*(a+b),(a-b).abs()],-1).flatten(2)
        salient=h.amax(2)
        coh=self.coh(drop(rel,.18,self.training)).tanh()
        z=torch.cat([sym,salient,coh],-1)
        return self.proj(drop(z,.24,self.training)).tanh()

class Confirm(nn.Module):
    """Record context, variability, short evidence and cumulative soft attention."""
    def __init__(self,arm):
        super().__init__()
        self.view=Local() if arm=='local' else Spectrum()
        self.gate=nn.Linear(32,1)
        self.out=nn.Linear(128,1)

    def forward(self,views,q):
        x=self.view(views)
        w=1-.35*q
        den=w.cumsum(1)
        mean=(w*x).cumsum(1)/den
        sd=((w*x.square()).cumsum(1)/den-mean.square()).clamp_min(0).add(1.e-4).sqrt()
        def last3(v):
            return v[:,2:]+v[:,1:-1]+v[:,:-2]
        near=last3(x*w)/last3(w)
        att=(2.0*self.gate(x).tanh()).exp()*w
        focus=(att*x).cumsum(1)/att.cumsum(1)
        pooled=torch.cat([mean[:,2:],sd[:,2:],near,focus[:,2:]],-1)
        return smooth(self.out(drop(pooled,.28,self.training)).squeeze(-1))
