from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


def verifier_features(x):
    # [blocks,8,time]. Independent view from electrode power, cross spectra and wave morphology.
    import torch
    q=x.float().reshape(-1,8,8,640).transpose(1,2).flatten(2)
    q=q-q.median(1,keepdim=True).values
    u=q.reshape(len(q),8,20,256)
    u=u-u.mean(-1,keepdim=True)
    w=torch.hann_window(256,device=q.device)
    f=torch.fft.rfft(u*w,dim=-1)[:,:,:,2:81]/128
    power=f.abs().square()+1e-9
    bands=[(0,6),(6,14),(14,24),(24,38),(38,58),(58,79)]
    p=torch.stack([power[...,a:b].sum(-1) for a,b in bands],dim=-1)
    rel=p/p.sum(-1,keepdim=True)
    ent=-(rel*rel.log()).sum(-1)
    dom=power[...,:24].argmax(-1).float()*.5+1
    dx=u.diff(dim=-1)
    morph=[(u.square().mean(-1)+.01).log(),(dx.square().mean(-1)+.01).log(),
           (dx.abs().amax(-1)+.01).log(),ent,dom]
    vals=torch.cat([p.log(),rel.log(),torch.stack(morph,-1)],-1)
    ch=torch.cat([vals.median(2).values,vals.std(2,unbiased=False),vals.topk(3,dim=2).values.mean(2)],-1)
    both=torch.cat([ch.flatten(1),(ch[:,::2]-ch[:,1::2]).abs().flatten(1)],1)
    left,right=torch.triu_indices(8,8,1,device=x.device)
    coh=[]
    for a,b in bands:
        h=f[...,a:b].flatten(2)
        h=h/(h.abs().square().sum(-1,keepdim=True)+1e-6).sqrt()
        r=h@h.transpose(1,2).conj()
        coh.extend([r[:,left,right].real,r[:,left,right].imag.abs()])
    return torch.cat([both,*coh],1)
