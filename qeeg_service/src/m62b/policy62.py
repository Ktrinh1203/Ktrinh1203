from __future__ import annotations
import numpy as np, torch, math
from torch import nn
from torch.nn import functional as F
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly


def combine(b,sc,variant):
    g=np.clip((np.asarray(b['G'])-sc[0])/sc[1],-4.,4.)
    if variant=='C':z=g
    else:
        z=np.asarray(b['old'])
        if variant=='B':z=.75*z+.25*g
    return (z,b['m'] if variant=='C' else b['loc'],b['R'])

def decide(rec,cfg,reset=False,limit=None):
    # Replay points chronologically. No look-ahead beyond the instant of dispatch.
    z,loc,rt=rec
    points={120+40*j:a for j,a in enumerate(z)}
    loc=set(loc)
    cand=[];alerts=[];pending=-1;last_evidence=-1;armed=True;low=0
    for t in sorted(set(points)|loc|set(rt)):
        if limit is not None and t>limit:break
        tick=t in points
        first_global=tick and points[t]>=cfg['high']
        local=t in loc
        found=local or (tick and points[t]>=cfg['screen'])
        if found:
            cand.append(t)
            low=0;last_evidence=t
        elif tick:
            low+=1
            if reset and low>=3 and t-last_evidence>=120:armed=True
        if local:pending=t+5
        if not alerts and (first_global or local):
            alerts.append(t);armed=False;pending=-1
        elif alerts and t-alerts[-1]>=60:
            if (reset and armed and first_global) or (t<=pending and rt[t]>=cfg['repeat']):
                alerts.append(t);armed=False;pending=-1
    return cand,alerts
