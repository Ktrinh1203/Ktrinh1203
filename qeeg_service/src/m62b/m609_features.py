from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


def avg(a,w):
    return (a*w).sum(1)/w.sum(1).clamp_min(.0001)

def freq(x,taps):
    # core, front to temporal, temporal to occipital, central to temporal,
    # front to central and central to occipital (in left/right pairs).
    x=x.reshape(-1,8,10,512).transpose(1,2)
    x=x-x.mean(-1,keepdim=True)
    b,t,c,_=x.size()
    p=[0,1,4,5,2,3,0,1,2,3]
    q=[4,5,6,7,4,5,2,3,6,7]
    v=torch.cat([x-x.mean(2,keepdim=True),x[:,:,p]-x[:,:,q]],2)
    fft=torch.fft.rfft(v.unsqueeze(-2)*taps).narrow(-1,4,156)*.125
    power=fft.abs().square().mean(-2)
    band=torch.stack([power[...,4*(l-1):4*(r-1)].sum(-1) for l,r in [(1,4),(4,6),(6,8),(8,10),(10,13),(13,18),(18,26),(26,40)]],-1)
    total=band.sum(-1)+.001
    frac=(band+.001)/(total[...,None]+.008)
    base=torch.cat([(band+.001).log(),frac.log()],-1)
    def pair(h):
        a=h[:,:,0::2];z=h[:,:,1::2]
        return torch.cat([.5*(a+z),abs(a-z)],-1).flatten(2)
    spec=pair(base)
    narrow=power[...,20:52]
    weight=(narrow+.00001)/(narrow.sum(-1,keepdim=True)+.00032)
    hz=torch.arange(24,56,device=x.device)*.25
    position=(weight*hz).sum(-1)
    width=(weight*(hz-position[...,None]).square()).sum(-1).add(.00001).sqrt()
    val,idx=narrow.max(-1)
    peak=hz[idx];strength=(val+.0001).log()-((band[...,1]+band[...,5])/28+.0001).log()
    prominence=(weight.amax(-1)*32).log()
    ent=-(weight*weight.log()).sum(-1)
    slow=frac[...,:3].sum(-1)
    alpha=frac[...,3:5].sum(-1)
    st=(power[...,:28].amax(-1)+1.e-5).log()-(band[...,:3].sum(-1)/28+1.e-5).log()
    desc=torch.stack([position,width,peak,strength,prominence,ent,slow,alpha,st],-1)
    def segment(f,l,r):
        u=f[...,4*(l-1):4*(r-1)].flatten(-2)
        a=u[:,:,0::2];b=u[:,:,1::2]
        xy=(a*b.conj()).sum(-1)/((a.abs().square().sum(-1)+.0001)*(b.abs().square().sum(-1)+.0001)).sqrt()
        return torch.cat([xy.real,xy.imag.abs()],-1)
    def flip(l,r):
        # phase opposition of adjacent pairs around temporal electrodes
        h=fft[...,4*(l-1):4*(r-1)].flatten(-2)
        a,b=h[:,:,8:10],h[:,:,10:12]
        return (a*b.conj()).sum(-1).real/((a.abs().square().sum(-1)+.0001)*(b.abs().square().sum(-1)+.0001)).sqrt()
    front=desc[:,:,0:2];post=desc[:,:,6:8]
    detail=torch.cat([pair(desc),pair(post-front),*[segment(fft,l,r) for l,r in [(1,4),(4,8),(8,13),(13,30)]],
           *[flip(l,r) for l,r in [(1,4),(4,8),(8,13),(13,30)]]],-1)
    def summarize(a):
        return torch.cat([a.mean(1),a.std(1,unbiased=False),a.diff(dim=1).abs().mean(1)],-1)
    a=summarize(spec);d=summarize(detail)
    alpha_state=(post[...,7].mean(2)-front[...,7].mean(2))*5+.55*post[...,3].mean(2)
    alpha_state=alpha_state.clamp(-4,4)
    def state(a):
        h=alpha_state.unsqueeze(-1)
        pos=avg(a,h.exp());neg=avg(a,(-h).exp())
        return torch.cat([pos,pos-neg],-1)
    # Retain signed consistency separately to avoid losing alternating sides.
    lt=desc[:,:,::2]-desc[:,:,1::2]
    asym=torch.cat([lt.mean(1).abs().flatten(1),lt.abs().amax(1).flatten(1)],-1)
    dyn=state(torch.cat([pair(desc),pair(base[...,:4]),pair(post-front)],-1))
    all_data=torch.cat([a,d,dyn,asym],1)
    return all_data,[a.size(1),d.size(1),dyn.size(1),asym.size(1)]
