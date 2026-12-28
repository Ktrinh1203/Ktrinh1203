from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


class Branch(nn.Module):
    def __init__(self):
        super().__init__()
        self.register_buffer("mu", torch.zeros(96))
        self.register_buffer("scale", torch.ones(96))
        self.encoder = nn.Sequential(
            nn.Linear(96, 32), nn.SiLU(), nn.Linear(32, 24), nn.Tanh()
        )
        self.conv = nn.Conv1d(24, 24, 3, groups=24)
        self.temporal = nn.Linear(24, 24)
        self.events = nn.Linear(24, 3)
        self.embed = nn.Sequential(nn.Linear(50, 24), nn.Tanh())
        self.head = nn.Linear(72, 1)

    def block(self, x):
        h = self.encoder(((x - self.mu) * self.scale).clamp(-5, 5))
        t = self.conv(F.pad(h.transpose(1, 2), (2, 0))).transpose(1, 2)
        h = h + 0.5 * self.temporal(t).tanh()
        ev = self.events(h)
        prob = ev.softmax(-1)
        # Soft emphasis on clean packets. No veto of a possible event.
        w = 1 - 0.7 * prob[:, :, 2:3]
        m = (h * w).sum(1) / w.sum(1)
        span = (h - m[:, None, :]).square().mean(1).add(0.0001).sqrt()
        v = self.embed(torch.cat((m, span, prob[:, :, 1:].amax(1)), 1))
        return v, ev

    def forward(self, x):
        b, n = x.shape[:2]
        v, ev = self.block(x.reshape(-1, 8, 96))
        v = v.reshape(b, n, -1)
        count = torch.arange(1, n + 1, device=x.device)[None, :, None]
        mean = v.cumsum(1) / count
        short = (v[:, 2:] + v[:, 1:-1] + v[:, :-2]) / 3
        sd = (
            (v.square().cumsum(1) / count - mean.square()).clamp_min(0).add(1e-4).sqrt()
        )
        features = torch.cat([mean[:, 2:], short, sd[:, 2:]], 2)
        mask = F.dropout(torch.ones_like(features[:, :1]), 0.25, self.training)
        return self.head(features * mask).squeeze(-1), ev

    def local(self, v):
        return self.head(torch.cat([v, v, torch.full_like(v, 0.01)], -1)).flatten()
