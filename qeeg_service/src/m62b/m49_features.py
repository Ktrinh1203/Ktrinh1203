from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


BANDS=((2,8),(8,16),(16,26),(26,40),(40,60),(60,81))

def stats(x):
    # [block, electrode, time, feature], use both background and brief extremes.
    s=x.sort(dim=2).values
    lo=s[:,:,3];high=s[:,:,-4];mid=s[:,:,x.shape[2]//2]
    peak=s[:,:,-2:].mean(2)
    return torch.cat((mid,high-lo,peak-mid),-1)

def extract(w,win):
    # Repack eight 5 s packets in the original order. EEG already resampled to 128 Hz.
    x=w.float().transpose(1,2).flatten(2)
    x=x-x.mean(1,keepdim=True)
    segment=x.unfold(-1,256,128)
    segment=segment-segment.mean(-1,keepdim=True)
    spec=torch.fft.rfft(segment*win,dim=-1)[...,:81]
    power=spec.abs().square()/64
    e=torch.stack([power[...,a:b].sum(-1) for a,b in BANDS],-1)+1e-6
    freq=power[...,2:]+1e-6
    rel=freq/freq.sum(-1,keepdim=True)
    ent=-(rel*rel.log()).sum(-1)
    d=segment.diff(dim=-1)
    amp=(segment.square().mean(-1)+1e-5).sqrt()
    slope=(d.square().mean(-1)+1e-5).sqrt()
    norm=segment/amp[...,None]
    peak=norm.abs().amax(-1)
    mobility=slope/amp
    acceleration=(d.diff(dim=-1).square().mean(-1)+1e-5).sqrt()/slope
    center=rel.cumsum(-1)
    edge=(center<.90).float().sum(-1)
    # amplitude, relative spectral slowing, alpha prominence, temporal and shape descriptors
    features=[amp.log(),mobility.log(),(acceleration/mobility).log(),ent,edge,
        (e[...,:2].sum(-1)/e[...,2:].sum(-1)).log(),
        (e[...,2]/(e[...,1]+e[...,3])).log(),peak.log(),
        norm.pow(3).mean(-1).abs().log1p(),norm.pow(4).mean(-1).log(),
        (d.abs().amax(-1)/slope).log(),d.abs().mean(-1)/amp,
        ((d[...,1:]*d[...,:-1])<0).float().mean(-1),
        ((norm[...,1:]*norm[...,:-1])<0).float().mean(-1)]
    # Difference of symmetric flank means vs center, normalized locally.
    for gap in (2,5,12,24):
        left=norm[...,gap:-gap]-norm[...,:-2*gap]
        right=norm[...,gap:-gap]-norm[...,2*gap:]
        sharp=torch.minimum(left.abs(),right.abs())*(left*right>0)
        features.extend([sharp.amax(-1).log1p(),(sharp>1.5).float().mean(-1)])
    # Spectral consistency of nearby 2 s slices, dominant alpha frequency and asymmetry.
    dom=(rel[...,10:26].argmax(-1).float()+12.)*.5
    delta=(rel[:,:,1:]-rel[:,:,:-1]).abs().sum(-1)
    features.extend([dom,torch.cat([delta[:,:,:1],delta],2)])
    p=e/e.sum(-1,keepdim=True)
    by_channel=stats(torch.cat([torch.stack(features,-1),p.log()],-1))
    # Left and right electrode pairs, and comparison with other sites in the same block.
    l,r=segment[:,::2],segment[:,1::2]
    corr=(l*r).mean(-1)/(amp[:,::2]*amp[:,1::2])
    ratios=(e[:,::2].log()-e[:,1::2].log()).abs()
    pair=stats(torch.cat([ratios,corr.unsqueeze(-1)],-1))
    common=by_channel[:,:,:30].median(1,keepdim=True).values
    return torch.cat([by_channel,(by_channel[:,:,:30]-common).abs(),pair.repeat_interleave(2,1)],-1)
