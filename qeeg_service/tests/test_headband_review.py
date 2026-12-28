"""Synthetic data only. Never load the training set or clinical holdout."""
import io
import os
import sys
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault("QEEG_DISABLE_N1_BG", "1")
from app import app
from src import headband_review as hb

URL = "/api/qeeg/review-recording"
HEAD = b"Fp1,Fp2,F7,F8,P7,P8,O1,O2\n"
client = TestClient(app)


@pytest.fixture(autouse=True)
def internal(monkeypatch):
    monkeypatch.setenv("QEEG_INTERNAL_TOKEN", "review-test-only")


def send(data, authenticated=True):
    headers = {"Content-Type": "text/csv"}
    if authenticated:
        headers["X-Qeeg-Internal-Token"] = "review-test-only"
    return client.post(URL, content=data, headers=headers)


@pytest.fixture(scope="module")
def recording():
    data = np.random.default_rng(1).normal(size=(30012, 8)) * 12
    buf = io.BytesIO()
    np.savetxt(buf, data, fmt="%.6f", delimiter=",")
    return HEAD + buf.getvalue()


def test_real_inference_and_reordering(recording):
    assert len(recording) > 2 * 1024**2
    response = send(recording)
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    baseline = response.json()
    assert baseline == dict(model=hb.MODEL_ID, sampleCount=30012, clock="UNVERIFIED",
                            quality=[True] * 24, reviewSeconds=[], status="NO_MARK")
    lines = recording.splitlines()
    reverse = b"sample,O2,O1,T6,T5,F8,F7,Fp2,Fp1\n" + b"\n".join(
        str(i).encode() + b"," + b",".join(reversed(line.split(b",")))
        for i, line in enumerate(lines[1:]))
    assert send(reverse).json() == {**baseline, "clock": "SAMPLE"}
    a, leads, _ = hb.parse_recording(recording)
    b, backwards, _ = hb.parse_recording(reverse)
    for wave, names in [(a, leads), (b, backwards)]:
        result = hb.get_engine().evaluate_raw_waveform_cpu(wave, montage=names)
        if names == leads:
            original = result
        else:
            for key in ("z_glob", "z_loc"):
                np.testing.assert_allclose(original[key], result[key])


def test_flatline_is_not_clear():
    result = send(HEAD + b"0,0,0,0,0,0,0,0\n" * 30000).json()
    assert result["status"] == "INCOMPLETE"
    assert not any(result["quality"])
    assert not result["reviewSeconds"]


@pytest.mark.parametrize("data,reason", [
    (HEAD.replace(b"F7", b"AF7"), "CHANNELS"),
    (HEAD.replace(b"F7", b"CH3"), "CHANNELS"),
    (HEAD.replace(b"P8", b"T5"), "CHANNELS"),
    (HEAD + b"1,2,3,4,5,6,7,8", "DURATION"),
    (HEAD + b"1,2,3,4,5,6,7,nan", "FORMAT"),
    (HEAD + b"1,2,3,4,5,6,7,", "FORMAT"),
    (b"time_s," + HEAD + b"0,1,2,3,4,5,6,7,8\n0.008,1,2,3,4,5,6,7,8", "TIMING"),
])
def test_invalid(data, reason):
    res = send(data)
    assert res.status_code == 422 and res.json() == {"detail": reason}


def test_access_and_size_limits():
    assert send(HEAD, authenticated=False).status_code == 401
    assert send(b"1" * (hb.MAX_BYTES + 1)).status_code == 413


def test_corrupt_weights_no_fallback(recording, monkeypatch):
    hb.get_engine.cache_clear()
    monkeypatch.setattr(hb, "WEIGHTS", {"student_v2_f0_s6501.npz": "invalid"})
    response = send(recording)
    assert response.status_code == 503
    assert response.json() == {"detail": "REVIEW_UNAVAILABLE"}


def test_mark_at_end_of_first_global_window():
    time = np.arange(30000)[:, None] / 250
    wave = np.random.default_rng(2026).normal(size=(30000, 8)) * 4
    wave += 22 * np.sin(2 * np.pi * time * (2 + np.arange(8) * 0.18))
    buf = io.BytesIO()
    np.savetxt(buf, wave, fmt="%.5f", delimiter=",")
    response = send(HEAD + buf.getvalue())
    assert response.status_code == 200
    assert response.json()["reviewSeconds"] == [120]
    assert response.json()["status"] == "REVIEW"
