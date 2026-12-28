from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly
from .m50_local_net import Causal as Causal
from .m50_local_net import masked_average as masked_average

class Model(nn.Module):
    def __init__(self,mode):
        super().__init__()
        self.ch=nn.Sequential(nn.Linear(32,24),nn.SiLU(),nn.Linear(24,12),nn.Tanh())
        self.pair=nn.Sequential(nn.Linear(64,16),nn.SiLU())
        self.side=nn.Linear(96,24)
        self.emb=nn.Sequential(nn.Linear(76,40),nn.LayerNorm(40),nn.SiLU())
        self.combine=nn.Sequential(nn.Linear(160,48),nn.LayerNorm(48),nn.SiLU())
        self.blocks=nn.ModuleList(Causal(d) for d in (1,2,4))
        self.head=nn.Sequential(nn.Linear(96,32),nn.SiLU(),nn.Dropout(.20),nn.Linear(32,2))
    def forward(self,x,m):
        ok=m.float()[...,None]
        if self.training:x=x+.06*torch.randn_like(x[:,:1])
        x=x*ok
        v=self.ch(x[:,:,:256].unflatten(-1,(8,32)))
        a,b=v[:,:,::2],v[:,:,1::2]
        side=self.side(torch.cat([.5*(a+b),(a-b).abs()],-1).flatten(2)).tanh()
        e=self.emb(torch.cat([v.mean(2),v.amax(2),v.amin(2),side,self.pair(x[:,:,256:])],-1))*ok
        valid=F.pad(ok,(0,0,4,0))[:,:x.size(1)]
        def change(n):
            hist=F.pad(masked_average(e,ok,n),(0,0,4,0))[:,:x.size(1)]
            return (e-hist)*valid
        z=self.combine(torch.cat([e,change(4),change(12),change(48)],-1))*ok
        u=z
        for block in self.blocks:u=block(u,ok)
        return self.head(torch.cat([u,z],-1))*ok
