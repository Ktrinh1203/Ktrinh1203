from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly
from .edge_fit import pack_affine as pack_affine
from .m3_train import pool as pool

BRANCHES = (("raw", 480, 10), ("fft", 198, 14), ("wave", 81, 8))

class Net(torch.nn.Module):
    def __init__(self):
        super().__init__()
        self.layers = torch.nn.ModuleList(
            [torch.nn.Linear(n, h) for _, n, h in BRANCHES]
        )
        self.base = torch.nn.Parameter(torch.full((32,), -1.3))
        self.slope = torch.nn.Parameter(torch.full((32,), -0.5))
        self.head = torch.nn.Linear(64, 1)

    def encode(self, x):
        return torch.cat(
            [
                layer(v)
                for layer, v in zip(
                    self.layers, x.split([480, 198, 81], dim=-1), strict=True
                )
            ],
            dim=-1,
        ).tanh()

    def forward(self, x):
        u = self.encode(x)
        short, mu, sd = pool(u, 12)[:, 2:].chunk(3, -1)
        gate = torch.sigmoid(self.base + sd * self.slope)
        z = torch.cat([mu + gate * (short - mu), sd], dim=-1)
        z = z * F.dropout(torch.ones_like(z[:, :1]), p=0.34, training=self.training)
        return self.head(z).squeeze(-1)

    def paired(self, x):
        h = self.encode(x)
        mu = h.mean(-2)
        sd = (h.var(-2, unbiased=False) + 1.0e-4).sqrt()
        return self.head(torch.cat([mu, sd], dim=-1)).squeeze(-1)

    def pack(self, par):
        def array(v):
            return v.detach().numpy()

        p = dict(
            par,
            context=np.int32(12),
            base=array(self.base),
            slope=array(self.slope),
            out=array(self.head.weight).ravel(),
            offset=array(self.head.bias),
        )
        for (name, _, _), layer in zip(BRANCHES, self.layers, strict=True):
            p[name], p[name + "scale"] = pack_affine(array(layer.weight))
            p[name + "bias"] = array(layer.bias)
        return p
