from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


PAIRS=[(0,1),(2,3),(4,5),(6,7),(0,2),(1,3),(2,6),(3,7),
       (0,4),(1,5),(4,6),(5,7),(2,4),(3,5),(0,6),(1,7)]

CHANNELS=32

def describe(waves,prev):
    # Separate robust reference per sample. No cross-subject operation.
    x=waves.float()
    x=x-x.median(1,keepdim=True).values
    x=torch.cat([x[prev],x],-1)
    x=x-x.mean(-1,keepdim=True)
    eps=1.e-4
    def rms(a):return (a.square().mean(-1)+eps).sqrt()
    amp=rms(x);dx=x.diff(dim=-1);dv=rms(dx)
    tap=torch.hann_window(256,periodic=False,device=x.device)
    s=torch.fft.rfft(x*tap,dim=-1)[...,2:81]/128.
    pow=s.abs().square()
    # Spectral concentration and band power on the same bins for all records.
    borders=[0,4,8,14,18,24,34,48,62,79]
    bands=torch.stack([pow[...,a:b].sum(-1) for a,b in zip(borders,borders[1:])],-1)
    lp=(bands+.0001).log()
    tot=pow.sum(-1,keepdim=True)+.0001
    rel=pow/tot
    mid=x[:,:,128:]
    early=x[:,:,:128]
    peak=x.abs().amax(-1)
    unit=x/(amp.unsqueeze(-1)+.01)
    coeff=(x[...,1:]*x[...,:-1]).mean(-1)/(amp.square()+eps)
    stats=torch.stack([amp.log(),dv.log(),(dv/amp+.001).log(),
          (rms(dx.diff(dim=-1))/dv+.001).log(),(dx.abs().mean(-1)+.001).log(),
          (peak/amp+.001).log(),(unit.pow(4).mean(-1)+.001).log(),
          (rms(mid)/rms(early)+.001).log(),coeff,
          (rel*(rel+.00001).log()).sum(-1),rel.amax(-1),
          ((x[:,:,1:]*x[:,:,:-1])<0).float().mean(-1),
          (amp.log()-amp.log().median(1,keepdim=True).values), (x.abs()>200).float().mean(-1)],-1)
    ch=torch.cat([lp,lp-tot.log(),stats],-1)
    assert ch.shape[-1]==CHANNELS
    p,q=torch.as_tensor(PAIRS,device=x.device).T
    def corr(a):
        # Real correlation in this band, not magnitude-only coherence.
        flat=torch.view_as_real(a).flatten(2)
        m=F.normalize(flat,dim=-1,eps=.001)
        return (m[:,p]*m[:,q]).sum(-1)
    link=torch.stack([(unit[:,p]*unit[:,q]).mean(-1),corr(s[...,:14]),
                        corr(s[...,14:34]),corr(s[...,34:])],-1)
    return torch.cat([ch.flatten(1),link.flatten(1)],1)
