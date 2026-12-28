from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


class Causal(nn.Module):
    def __init__(self,dilation):
        super().__init__()
        self.d=dilation
        self.conv=nn.Conv1d(48,48,3,dilation=dilation)
        self.norm=nn.LayerNorm(48)
    def forward(self,x,ok):
        # Explicit causal taps equal a 3-wide dilated convolution. On this laptop
        # the deterministic cuDNN path for these short sequences is unusually slow.
        d=self.d
        padded=F.pad(x,(0,0,2*d,0))
        taps=torch.cat([padded[:,:-2*d],padded[:,d:-d],x],-1)
        kernel=self.conv.weight.transpose(1,2).flatten(1)
        h=F.linear(taps,kernel,self.conv.bias)
        h=F.silu(self.norm(h))
        return (x+.55*F.dropout1d(h.transpose(1,2),.15,self.training).transpose(1,2))*ok

def masked_average(x,ok,n):
    # Trailing n completed positions only. Zero padding never enters the denominator.
    def totals(v):
        return F.avg_pool1d(F.pad(v.transpose(1,2),(n-1,0)),n,1).transpose(1,2)
    return totals(x*ok)/totals(ok).clamp_min(.5/n)

class Local(nn.Module):
    history=32
    def __init__(self,kind):
        super().__init__()
        assert kind in ('L1','L2')
        self.kind=kind
        self.ch=nn.Sequential(nn.Linear(32,24),nn.SiLU(),nn.Linear(24,12),nn.Tanh())
        self.edge=nn.Sequential(nn.Linear(64,20),nn.SiLU())
        self.side=nn.Linear(96,24)
        self.mixer=nn.Linear(68,48)
        if kind=='L2':
            self.shift=nn.Sequential(nn.Linear(32,16),nn.SiLU(),nn.Linear(16,10),nn.Tanh())
            self.change=nn.Linear(44,48)
        self.norm=nn.LayerNorm(48)
        self.stages=nn.ModuleList([Causal(d) for d in (1,2,4)])
        self.out=nn.Sequential(nn.Linear(96,24),nn.SiLU(),nn.Dropout(.20),nn.Linear(24,2))
    def forward(self,x,valid):
        b,t,_=x.shape
        ok=valid.unsqueeze(-1).float()
        x=x*ok
        if self.training:
            # Mild, temporally constant perturbations. No future statistics.
            x=(x+torch.randn_like(x[:,:1])*.06)*ok
        elec=x[...,:256].view(b,t,8,32)
        loc=self.ch(elec)
        left,right=loc[:,:,::2],loc[:,:,1::2]
        pair=self.side(torch.cat([.5*(left+right),(left-right).abs()],3).flatten(2)).tanh()
        emb=torch.cat([loc.mean(2),loc.amax(2),pair,self.edge(x[...,256:])],-1)
        u=self.mixer(emb)
        if self.kind=='L2':
            # Contrast with a trailing window ending two seconds earlier. No baseline needed to start.
            earlier=masked_average(x,ok,14)
            past=F.pad(earlier[:,:-2],(0,0,2,0))
            seen=F.pad(ok[:,:-2],(0,0,2,0))
            change=self.shift(((x-past)*seen)[...,:256].reshape(b,t,8,32))
            jump=torch.cat([change.mean(2),change.amax(2),(change[:,:,::2]-change[:,:,1::2]).abs().mean(2),
                           change.amin(2),((x-past)*seen)[...,256:].view(b,t,16,4).abs().mean(2)],2)
            u=u+self.change(jump)*seen
        u=F.silu(self.norm(u))*ok
        a=u
        for stage in self.stages:a=stage(a,ok)
        return self.out(torch.cat([a,u],2))*ok

def signal(output):
    # A secondary quality estimate downweights, never excludes, noisy observations.
    return output[...,0]-.30*output[...,1].sigmoid()
