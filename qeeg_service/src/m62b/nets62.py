from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly
from .features62 import paired as paired

def tensor(x):return torch.as_tensor(x,device='cpu')

class Global(nn.Module):
    def __init__(self):
        super().__init__()
        self.emb=nn.Sequential(nn.Linear(1536,72),nn.LayerNorm(72),nn.SiLU(),nn.Dropout(.22),
            nn.Linear(72,32),nn.LayerNorm(32),nn.SiLU())
        self.head=nn.Sequential(nn.Linear(32*3,32),nn.SiLU(),nn.Dropout(.15),nn.Linear(32,1))
    def forward(self,x):
        if self.training:
            x=x*F.dropout(torch.ones_like(x[:,:1]),.22)
        h=self.emb(x)
        n=torch.arange(1,1+h.shape[1],device=h.device)[None,:,None]
        mean=h.cumsum(1)/n
        now=(h[:,2:]+h[:,1:-1]+h[:,:-2])/3
        trend=h.cummax(1).values[:,2:]
        return self.head(torch.cat([mean[:,2:],now,trend],-1)).squeeze(-1)

class Recheck(nn.Module):
    def __init__(self):
        super().__init__()
        self.net=nn.Sequential(nn.Dropout(.15),nn.Linear(1280,64),nn.LayerNorm(64),nn.SiLU(),
                             nn.Dropout(.25),nn.Linear(64,20),nn.SiLU(),nn.Linear(20,1))
    def forward(self,x):return self.net(x).squeeze(-1)

def raw_r(arr,rr,ii,tt):
    if not len(ii):return torch.zeros((0,1280),device='cpu')
    assert len(ii)==len(tt) and all(1<=t<=5*rr[i]['size'] for i,t in zip(ii,tt))
    # Last 16 completed seconds ending at t. Clamp to first available second at startup.
    z=[]
    for j in range(0,len(ii),2048):
        off=np.asarray([rr[i]['off']*5 for i in ii[j:j+2048]])
        p=off[:,None]+np.maximum(np.asarray(tt[j:j+2048])[:,None]+np.arange(-16,0),0)
        v=paired(tensor(arr[p]).float())
        now=v[:,-4:].mean(1);prev=v[:,:-4].mean(1)
        z.append(torch.cat([now,prev,now-prev,v[:,-6:].std(1)],dim=1))
    return torch.cat(z)
