"""One stateless review per contiguous, named 8-channel recording."""
from functools import lru_cache
from hashlib import sha256
from io import StringIO
from pathlib import Path

import numpy as np

import os
import threading
from .m63.causal_raw_streamer import StatefulCausalFrontend250to128
from .m63.quality63 import ThreeStateHardwareGate
from .m62b.bundle_id import MANIFEST_SHA256

MODEL_ID = "M62-B-full-f0"
MAX_BYTES = 12 * 1024 * 1024
FS = 250
LEADS = ("FP1", "FP2", "F7", "F8", "P7", "P8", "O1", "O2")
_lock = threading.Lock()


def bundle_dir():
    if os.environ.get("M62B_BUNDLE"):
        return Path(os.environ["M62B_BUNDLE"])
    if os.name == "nt":
        return Path(os.environ["LOCALAPPDATA"]) / "NeuroLink" / "M62B_private_v1"
    return Path("/run/neurolink/m62b")


@lru_cache(maxsize=1)
def get_engine():
    root = bundle_dir()
    if sha256((root / "manifest.json").read_bytes()).hexdigest() != MANIFEST_SHA256:
        raise RuntimeError("M62B_MANIFEST_MISMATCH")
    import torch
    from .m62b.engine import Fold
    torch.set_num_threads(1)
    return Fold(root, 0)


def quality_ticks(raw):
    # Hardware QC only. No Student network, thresholds or dispatch logic.
    frontend = StatefulCausalFrontend250to128(fs_in=FS, always_apply_clock_notch=False)
    filtered, _ = frontend.push_chunk(raw)
    gate = ThreeStateHardwareGate()
    n = len(raw) // 1250
    if len(filtered) < 640 * n:
        raise RuntimeError("SHORT_QC")
    return [bool(gate.inspect_signal(filtered[i*640:(i+1)*640],
                  raw_250=raw[i*1250:(i+1)*1250])["quality_ok"]) for i in range(n)]


class InvalidRecording(ValueError):
    pass


def parse_recording(data: bytes):
    if len(data) > MAX_BYTES:
        raise InvalidRecording("SIZE")
    try:
        stream = StringIO(data.decode("utf-8-sig"), newline=None)
    except UnicodeError:
        raise InvalidRecording("FORMAT") from None
    header = stream.readline(256).strip().upper().split(",")
    names = [s.strip() for s in header]
    clock = names.pop(0) if names[0] in ("SAMPLE", "TIME_S") else None
    names = [{"T5": "P7", "T6": "P8"}.get(s, s) for s in names]
    if len(names) != 8 or set(names) != set(LEADS):
        raise InvalidRecording("CHANNELS")
    samples = np.empty((FS * 600, 8), dtype=np.float32)
    count = 0
    origin = 0.0
    for line in stream:
        if count >= len(samples):
            raise InvalidRecording("DURATION")
        if len(line) > 512 or line.count(",") != 7 + bool(clock):
            raise InvalidRecording("FORMAT")
        try:
            row = list(map(float, line.split(",")))
        except ValueError:
            raise InvalidRecording("FORMAT") from None
        if clock:
            value = row.pop(0)
            if count == 0:
                origin = value
            elapsed = (value - origin) * (FS if clock == "TIME_S" else 1)
            if not abs(elapsed - count) < 0.01:
                raise InvalidRecording("TIMING")
        if not all(-1e9 <= x <= 1e9 for x in row):
            raise InvalidRecording("FORMAT")
        samples[count] = row
        count += 1
    if count < 120 * FS:
        raise InvalidRecording("DURATION")
    return samples[:count], tuple(names), clock


def review(data: bytes):
    samples, names, clock = parse_recording(data)
    raw = np.ascontiguousarray(samples[:, [names.index(name) for name in LEADS]])
    with _lock:
        engine = get_engine()
        valid = quality_ticks(raw)
        # All-bad data cannot be presented as a usable EEG review.
        marks = []
        if any(valid):
            pred = engine.replay(raw)
            marks = pred["rings"]
            for i, code in enumerate(pred["native_codes"]):
                if code != 1:
                    valid[8*i:8*i+8] = [False]*8
    if not any(valid):
        marks = []
    return {
        "model": MODEL_ID,
        "sampleCount": len(samples),
        "clock": clock or "UNVERIFIED",
        "quality": valid,
        "reviewSeconds": marks,
        "status": "INCOMPLETE" if not any(valid) else
                  "REVIEW" if marks else "INCOMPLETE" if not all(valid) else "NO_MARK",
    }
