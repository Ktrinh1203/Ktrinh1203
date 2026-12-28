from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly
from .m18_net import running as running
from .m18_net import short as short
from .m18_net import smooth as smooth

def spatial(x):
    if x.shape[-1] != 576:
        raise ValueError("M18 descriptor width")
    c = x[:, :192].reshape(-1, 4, 8, 6).transpose(1, 2).reshape(-1, 8, 24)
    t = x[:, 480:].reshape(-1, 12, 8).transpose(1, 2)
    e = x[:, 192:480].reshape(-1, 3, 16, 6).transpose(1, 2).reshape(-1, 16, 18)
    return torch.cat([c, t], -1), e

def symmetric(x):
    # Corresponding left/right channels or left/right within-hemisphere pairs.
    a, b = x[:, :, ::2], x[:, :, 1::2]
    return torch.cat([(a + b) * 0.5, (a - b).abs()], -1).flatten(2)

class Spatial(nn.Module):
    def __init__(self):
        super().__init__()
        for name, width in [("channel", 36), ("edge", 18)]:
            self.register_buffer(name + "_mu", torch.zeros(width))
            self.register_buffer(name + "_si", torch.ones(width))
        self.channel = nn.Sequential(
            nn.Linear(36, 16), nn.SiLU(), nn.Linear(16, 12), nn.Tanh()
        )
        self.edge = nn.Sequential(
            nn.Linear(18, 10), nn.SiLU(), nn.Linear(10, 6), nn.Tanh()
        )
        self.frame = nn.Linear(192, 32)
        self.readout = nn.Linear(96, 1)

    def forward(self, x, e, q):
        h = self.channel(((x - self.channel_mu) * self.channel_si).clamp(-5, 5))
        u = self.edge(((e - self.edge_mu) * self.edge_si).clamp(-5, 5))
        v = torch.cat(
            [symmetric(h), u[:, :, :4].flatten(2), symmetric(u[:, :, 4:])], -1
        )
        v = v * F.dropout(torch.ones_like(v[:, :1]), 0.17, self.training)
        z = self.frame(v).tanh()
        w = 1 - 0.50 * q[:, :, :1]
        mean = (w * z).cumsum(1) / w.cumsum(1)
        var = (w * z.square()).cumsum(1) / w.cumsum(1) - mean.square()
        sd = (var.clamp_min(0) + 1e-4).sqrt()
        features = torch.cat([mean[:, 2:], sd[:, 2:], short(w * z) / short(w)], 2)
        return self.readout(
            features * F.dropout(torch.ones_like(features[:, :1]), 0.3, self.training)
        ).squeeze(-1)

class Gate(nn.Module):
    def __init__(self):
        super().__init__()
        self.register_buffer("base", torch.tensor([0.43, 0.32, 0.25]))
        self.proj = nn.Linear(12, 3)
        nn.init.zeros_(self.proj.weight)
        nn.init.zeros_(self.proj.bias)

    def forward(self, s, q):
        # s omits the first two unscored blocks. q includes them.
        u = (s / 2).tanh()
        delta = (u - running(u)).abs()
        conflict = (u - u.mean(-1, keepdim=True)).abs()
        f = torch.cat([u, delta, conflict, short(q)], -1)
        logits = self.base.log() + 0.55 * self.proj(f).tanh()
        w = logits.softmax(-1)
        adaptive = smooth((s * w).sum(2))
        fixed = smooth((s * self.base).sum(2))
        return adaptive, fixed, w
