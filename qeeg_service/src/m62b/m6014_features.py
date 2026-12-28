from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


def short(x,taps):
    x=x.reshape(-1,8,10,512).transpose(1,2)
    x=x-x.mean(-1,keepdim=True)
    p=[0,1,4,5,2,3,0,1,2,3];q=[4,5,6,7,4,5,2,3,6,7]
    v=torch.cat([x-x.mean(2,keepdim=True),x[:,:,p]-x[:,:,q]],2)
    ft=torch.fft.rfft(v.unsqueeze(-2)*taps).narrow(-1,4,156)*.125
    power=ft.abs().square().mean(-2)
    bands=[(1,3),(3,5),(5,7),(7,9),(9,11),(11,13),(13,18),(18,28),(28,40)]
    def interval(y,a,b):return y[...,4*(a-1):4*(b-1)]
    band=torch.stack([interval(power,l,r).sum(-1) for l,r in bands],-1)
    total=band.sum(-1)
    logp=(band+.001).log();frac=logp-(total[...,None]+.009).log()
    # Population matching is based on aggregate spectrum and rhythm, ignoring symmetry.
    broad=power[:,:,:8].mean(2)
    peak=interval(broad,6,14)
    bias=(peak.add(.00001)/peak.add(.00001).sum(-1,keepdim=True))
    hz=torch.arange(24,56,device=x.device)*.25
    rhythm=(bias*hz).sum(-1);purity=bias.amax(-1)
    state=torch.cat([frac[:,:,:8].mean(2),torch.stack([rhythm,purity,(total[:,:,:8]+.001).log().mean(2)],-1)],-1)
    # Robust morphology on raw and differenced series.
    rms=v.square().mean(-1).add(.01).sqrt()
    h=v/rms[...,None]
    delta=h.diff(dim=-1)
    curv=delta.diff(dim=-1)
    crest=h.abs().amax(-1)
    widths=h.abs().gt(2.5).float().mean(-1)
    step=delta.abs().amax(-1)
    kurt=h.pow(4).mean(-1).add(.1).log()
    bend=curv.abs().amax(-1)
    around=h.unfold(-1,17,4)
    center=around[...,8]
    heights=center-.5*(around[...,0]+around[...,-1])
    excursion=heights.abs().amax(-1)
    asym=(h.amax(-1)+h.amin(-1)).abs()
    sharp=(heights*center).clamp_min(0).amax(-1).add(1).log()
    slowfrac=frac[...,:3].logsumexp(-1)
    morphology=torch.stack([rms.log(),crest,widths,step,kurt,bend,excursion,asym,sharp,slowfrac],-1)
    def sides(a):
        l,r=a[:,:,::2],a[:,:,1::2]
        return torch.cat([.5*(l+r),(l-r).abs()],-1).flatten(2)
    def coherence(a,b):
        y=interval(ft,a,b).flatten(-2)
        i,j=y[:,:,::2],y[:,:,1::2]
        c=(i*j.conj()).sum(-1)/((i.abs().square().sum(-1)+.0001)*(j.abs().square().sum(-1)+.0001)).sqrt()
        return torch.cat([c.real,c.imag.abs()],-1)
    target=torch.cat([sides(frac),sides(morphology),coherence(1,7),coherence(7,13),coherence(13,28)],-1)
    assert target.shape[-1]==396 and state.shape[-1]==12
    return torch.cat([state,target],-1)
