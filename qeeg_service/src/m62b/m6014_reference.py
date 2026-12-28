from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


class Library:
    def __init__(self,bank):
        assert bank.size(1)==6 and bank.size(2)==408
        x=bank.reshape(-1,408)
        sd,m=torch.std_mean(x,0)
        self.center=m
        self.sd=sd.clamp_min(.001)
        v=((x-self.center)/self.sd).clamp(-6,6)
        self.ref=v[:,:12].contiguous()
        self.level=self.ref.square().sum(-1)
        self.points=v[:,12:].contiguous()
    def summarize(self,x,ignore):
        v=((x-self.center)/self.sd).clamp(-6,6).flatten(0,1)
        q=v[:,:12]
        d=(self.level-2*(q@self.ref.T)).reshape(len(q),-1,6)
        dist,pick=d.min(2)
        skip=ignore.repeat_interleave(10)
        person=torch.arange(dist.shape[1],device=x.device)
        dist.masked_fill_(person[None,:]==skip[:,None],float('inf'))
        which=dist.topk(24,largest=False,sorted=True).indices
        idx=which*6+torch.gather(pick,1,which)
        near=self.points[idx]
        sd,mu=torch.std_mean(near,1)
        z=((v[:,12:]-mu)/sd.clamp_min(.5)).clamp(-6,6)
        def pool(a):
            u=a.reshape(-1,10,396)
            # Extremes versus sustained changes. No future block enters a decision.
            return torch.cat([u.mean(1),u.amax(1),u.amin(1)],1)
        return torch.cat([pool(v[:,12:]),pool(z)],1),(which==skip[:,None]).sum()
