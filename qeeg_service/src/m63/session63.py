"""M63.1-3. Frozen inference on one contiguous recording starting at t=0.

All decisions are emitted only at the end of completed five-second intervals.
The server and development evaluation use this same signal path.
"""
from __future__ import annotations

import time
import warnings
from dataclasses import dataclass
import numpy as np

from .causal_raw_streamer import (
    CANONICAL_HB44_ORDER, MontageChannelMapper, StatefulCausalFrontend250to128,
    compute_gain_invariant_seg_weights, compute_hw_valid_8x5,
    extract_features_5s, extract_phys40_from_raw_blocks,
)
from .quality63 import ThreeStateHardwareGate

POLICY_ID = "m63.3-local5-prev40-global120-qc5-v1"


@dataclass
class Evidence:
    # Exactly one row per completed 5s except phys (one per completed 40s).
    short: np.ndarray
    phys: np.ndarray
    weight: np.ndarray
    valid: np.ndarray


def prepare(wave, fs_in=128., montage=CANONICAL_HB44_ORDER, *, allow_generic=False):
    t0=time.perf_counter()
    raw,info=MontageChannelMapper.remap(np.asarray(wave,dtype=np.float32), montage,
        channel_axis=1,allow_generic_ch_as_hb44=allow_generic)
    fs=float(fs_in)
    if not np.isfinite(fs) or fs<128:
        raise ValueError("UNSUPPORTED_SAMPLING_RATE")
    if fs==500:
        n=len(raw)//2*2
        raw=0.5*(raw[:n:2]+raw[1:n:2])
        fs=250.
    fe=StatefulCausalFrontend250to128(fs_in=fs,always_apply_clock_notch=False)
    y,meta=fe.push_chunk(raw)
    n=min(len(y)//640,int(len(raw)//(5*fs)))
    mark=time.perf_counter()
    gate=ThreeStateHardwareGate()
    ok=np.zeros(n,dtype=bool)
    qc=gate.inspect_signal(y[:0])
    for i in range(n):
        left,right=int(np.ceil(i*5*fs)),int(np.ceil((i+1)*5*fs))
        obs=raw[left:right]
        qc=gate.inspect_signal(y[i*640:(i+1)*640],raw_250=obs if fs==250 else None)
        if not np.isfinite(obs).all():
            qc["quality_ok"]=False
            qc["reasons"].append("NONFINITE_INPUT")
        ok[i]=qc["quality_ok"]
    segs=y[:n*640].reshape(n,640,8).transpose(0,2,1)
    if n:
        mask=compute_hw_valid_8x5(segs)
        # The existing reference extractor substitutes zero if every channel
        # is invalid. The quality mask still excludes such ticks from dispatch.
        with warnings.catch_warnings():
            warnings.filterwarnings("ignore",message="All-NaN slice encountered",category=RuntimeWarning)
            short=extract_features_5s(segs,valid_mask=mask.mean(axis=-1)>=0.6)[:,::2].copy()
            phys=extract_phys40_from_raw_blocks(segs,mask,max_history_blocks=15)
            weight=compute_gain_invariant_seg_weights(segs,mask)
    else:
        short=np.empty((0,256),np.float32)
        phys=np.empty((0,40),np.float32)
        weight=np.empty(0,np.float32)
    if not all(np.isfinite(z).all() for z in (short,phys,weight)):
        raise ValueError("NONFINITE_FEATURES")
    return Evidence(short,phys,weight,ok),dict(
        n_samples_128hz=len(y),n_blocks_40s=n//8,frontend_meta=meta,montage_info=info,
        last_quality=qc,cpu_frontend_ms=round((mark-t0)*1000,3),
        cpu_feature_296d_ms=round((time.perf_counter()-mark)*1000,3),policy_id=POLICY_ID)
