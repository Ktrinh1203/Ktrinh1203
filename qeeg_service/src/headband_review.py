"""One stateless review per contiguous, named 8-channel recording."""
from functools import lru_cache
from hashlib import sha256
from io import StringIO
from pathlib import Path

import numpy as np

from .m63.student_v2_int8_engine import M63StudentV2Int8Engine

MODEL_ID = "M63.3-StudentV2-f0-6501+6502"
MAX_BYTES = 12 * 1024 * 1024
FS = 250
WEIGHTS = {
    "student_v2_f0_s6501.npz": "5023a802abd9b50989910de9a6ca0860569c5c0f9456c4a9c48f7984a710af77",
    "student_v2_f0_s6502.npz": "857c94f4998271d785e53884586429c5e679292eb0f2af2c33e6e0ff001f34d4",
}
LEADS = ("FP1", "FP2", "F7", "F8", "P7", "P8", "O1", "O2")


@lru_cache(maxsize=1)
def get_engine():
    paths = []
    for filename, digest in WEIGHTS.items():
        path = Path(__file__).resolve().parents[1] / "models" / filename
        if sha256(path.read_bytes()).hexdigest() != digest:
            raise RuntimeError("WEIGHT_MISMATCH")
        paths.append(path)
    return M63StudentV2Int8Engine(paths)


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
    pred = get_engine().evaluate_raw_waveform_cpu(samples, fs_in=FS, montage=names)
    valid = pred["quality_ticks"]
    marks = pred["sends"]
    if not len(pred["z_glob"]) or not all(np.isfinite(pred[k]).all() for k in ("z_glob", "z_loc")):
        raise RuntimeError("INCOMPLETE_INFERENCE")
    return {
        "model": MODEL_ID,
        "sampleCount": len(samples),
        "clock": clock or "UNVERIFIED",
        "quality": valid.tolist(),
        "reviewSeconds": marks,
        "status": "REVIEW" if marks else "INCOMPLETE" if not valid.all() else "NO_MARK",
    }
