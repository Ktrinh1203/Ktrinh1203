from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


class Wave(nn.Module):
    def __init__(self):
        super().__init__()
        self.layers = nn.Sequential(
            nn.Conv1d(8, 12, 13, stride=4, padding=6),
            nn.SiLU(),
            nn.Conv1d(12, 12, 5, stride=2, padding=2),
            nn.SiLU(),
        )
        self.out = nn.Linear(24, 3)

    def forward(self, x):
        h = self.layers(torch.asinh(x / 12.0).clamp(-5.0, 5.0))
        features = torch.cat([h.mean(-1), h.amax(-1)], 1)
        return features, self.out(features)
