"""Frozen M63.3 deployment inference. See session63 for the shared waveform frontend."""

from __future__ import annotations

import time
from pathlib import Path
from typing import Any, Sequence

import numpy as np
from .causal_raw_streamer import CANONICAL_HB44_ORDER
from .session63 import Evidence, prepare
from .quality63 import STATE_GREEN, STATE_RED, STATE_YELLOW


def session_state(pred):
    """Latest quality plus history of confirmed sends in a contiguous recording."""
    if len(pred["quality_ticks"]) < 2 or not pred["last_quality"]["quality_ok"]:
        return STATE_YELLOW
    return STATE_RED if pred["sends"] else STATE_GREEN

BOUNDED_MEMORY_BLOCKS = 15


def _silu_np(x: np.ndarray) -> np.ndarray:
    x_c = np.clip(x, -25.0, 25.0)
    return (x / (1.0 + np.exp(-x_c))).astype(np.float32)


def _layernorm_np(
    x: np.ndarray, w: np.ndarray, b: np.ndarray, eps: float = 1e-5
) -> np.ndarray:
    mu = x.mean(axis=-1, keepdims=True)
    var = np.mean((x - mu) ** 2, axis=-1, keepdims=True)
    return ((x - mu) / np.sqrt(var + eps) * w + b).astype(np.float32)


def dispatch_standalone_v2(
    z_glob_norm: np.ndarray,
    z_loc_norm: np.ndarray,
    cfg: dict[str, Any],
    *,
    enable_local: bool = True,
    include_warmup_ticks: bool = False,
    valid: np.ndarray | None = None,
) -> list[int]:
    """Strictly causal event dispatcher (`>= 60s` cooldown) using ONLY Student-v2 outputs.

    - Global 40s stream:
      * Fires when `global_armed` is True and (`z >= high` OR grey-zone trajectory persistence).
      * Once an alert fires, `global_armed` latches False so a stationary elevated background NEVER
        spams repeat alarms every 80s; `global_armed` only re-arms after `>= 3` consecutive normal
        blocks (`z < screen`, i.e. 2 minutes of genuine baseline recovery during multi-hour wear).
    - Local 5s stream (`t = 10, 15, 20, ...`):
      * Startup `t <= 15s`: requires 2 consecutive 5s windows >= `loc_startup_cut`.
      * First alert `t > 15s`: 2 consecutive 5s windows >= `loc_cut` OR single burst >= `loc_cut + 0.75`.
      * Repeat alert (`t - last_send >= 60s`): requires a new paroxysmal surge (`local_rearmed` after
        dipping below `loc_cut - 0.25`) crossing `loc_repeat_cut`.
    """
    high = float(cfg["high"])
    screen = float(cfg["screen"])
    grey_mean_cut = float(cfg.get("grey_mean_cut", high + 0.15))
    repeat_high = float(cfg.get("repeat_high", high + 0.25))
    loc_cut = float(cfg.get("loc_cut", 1e9))
    loc_startup_cut = float(cfg.get("loc_startup_cut", loc_cut + 0.35))
    loc_rep_cut = float(cfg.get("loc_repeat_cut", loc_cut + 0.40))

    events_by_t: dict[int, dict[str, Any]] = {}
    if enable_local and len(z_loc_norm) >= 2:
        for s in range(1, len(z_loc_norm)):
            t_sec = (s + 1) * 5
            events_by_t.setdefault(t_sec, {})["loc"] = (
                float(z_loc_norm[s - 1]),
                float(z_loc_norm[s]),
            )

    t0_glob = 40 if include_warmup_ticks else 120
    for j in range(len(z_glob_norm)):
        t_sec = t0_glob + 40 * j
        events_by_t.setdefault(t_sec, {})["glob"] = (j, float(z_glob_norm[j]))

    sends: list[int] = []
    n_over_screen = 0
    recent_glob: list[float] = []
    global_armed = True
    consec_below_screen = 0
    local_rearmed = True

    for t in sorted(events_by_t):
        # Invalid ticks neither send nor consume cooldown or re-arm budget.
        tick = t // 5 - 1
        if valid is not None and not valid[tick]:
            continue
        can_send = (not sends) or (t - sends[-1] >= 60)
        ev = events_by_t[t]
        fired = False

        if "loc" in ev:
            z_prev, z_cur = ev["loc"]
            if valid is not None and not valid[tick - 1]:
                z_prev = -np.inf
            if sends and z_cur < (loc_cut - 0.25):
                local_rearmed = True
            if can_send:
                if not sends:
                    if t <= 15:
                        fired = (z_prev >= loc_startup_cut) and (
                            z_cur >= loc_startup_cut
                        )
                    else:
                        fired = ((z_prev >= loc_cut) and (z_cur >= loc_cut)) or (
                            z_cur >= loc_cut + 0.75
                        )
                elif local_rearmed:
                    fired = ((z_prev >= loc_rep_cut) and (z_cur >= loc_rep_cut)) or (
                        z_cur >= loc_rep_cut + 0.75
                    )

        if "glob" in ev:
            _j_idx, zg = ev["glob"]
            recent_glob.append(zg)
            if len(recent_glob) > BOUNDED_MEMORY_BLOCKS:
                recent_glob.pop(0)
            if zg >= screen:
                n_over_screen += 1
                consec_below_screen = 0
            else:
                consec_below_screen += 1
                if sends and consec_below_screen >= 3:
                    global_armed = True

            if not fired and can_send and global_armed:
                thr_g = high if not sends else repeat_high
                if zg >= thr_g:
                    fired = True
                elif (
                    not sends
                    and len(recent_glob) >= 3
                    and zg >= screen
                    and n_over_screen >= 3
                    and float(np.mean(recent_glob)) >= grey_mean_cut
                ):
                    fired = True

        if fired:
            sends.append(int(t))
            global_armed = False
            consec_below_screen = 0
            local_rearmed = False

    return sends


class M63StudentV2Int8Engine:
    """Zero-CUDA, pure-NumPy real `int8` CPU inference engine for `M63StandaloneStudentV2`."""

    def __init__(self, npz_paths: Sequence[Path]) -> None:
        if not npz_paths:
            raise ValueError("At least one quantized .npz model path is required")
        self.models: list[dict[str, Any]] = []
        linear_names = (
            "enc_fc1",
            "enc_fc2",
            "loc_fc1",
            "loc_fc2",
            "blk_fc1",
            "head_fc1",
            "head_fc2",
        )
        for p in npz_paths:
            with np.load(p, allow_pickle=False) as data:
                d: dict[str, Any] = {k: data[k] for k in data.files}
            keys = [str(k) for k in d["calib_keys"]]
            vals = d["calib_vals"].astype(np.float32)
            d["calib"] = {k: float(v) for k, v in zip(keys, vals)}
            # Pre-unpack real int8 weights * fp16 channel scales once on load for fast SIMD matmul
            for pfx in linear_names:
                assert d[f"{pfx}_q"].dtype == np.int8, f"{pfx}_q must be real int8!"
                w_deq = (
                    d[f"{pfx}_q"].astype(np.float32)
                    * d[f"{pfx}_s"].astype(np.float32)[:, None]
                )
                d[f"{pfx}_wt"] = np.ascontiguousarray(w_deq.T)
                d[f"{pfx}_bf"] = d[f"{pfx}_b"].astype(np.float32)
            for ln in ("enc_ln1", "loc_ln1", "blk_ln1"):
                d[f"{ln}_wf"] = d[f"{ln}_w"].astype(np.float32)
                d[f"{ln}_bf"] = d[f"{ln}_b"].astype(np.float32)
            self.models.append(d)

        self.feat_mu = self.models[0]["feat_mu"].astype(np.float32)
        self.feat_sd = np.maximum(self.models[0]["feat_sd"].astype(np.float32), 1e-3)
        self.memory_blocks = int(self.models[0]["memory_blocks"][0])
        self.calib = dict(self.models[0]["calib"])

    @staticmethod
    def _linear_int8(x: np.ndarray, m: dict[str, Any], prefix: str) -> np.ndarray:
        return x @ m[f"{prefix}_wt"] + m[f"{prefix}_bf"]

    def _forward_one(
        self,
        m: dict[str, Any],
        x_norm: np.ndarray,
        w_seg: np.ndarray,
        *,
        include_warmup_ticks: bool,
        local_norm: np.ndarray,
    ) -> tuple[np.ndarray, np.ndarray]:
        # x_norm: (nb, 8, 296), w_seg: (nb, 8)
        nb = x_norm.shape[0]

        def encode(rows):
            z1 = self._linear_int8(rows, m, "enc_fc1")
            z1 = _silu_np(_layernorm_np(z1, m["enc_ln1_wf"], m["enc_ln1_bf"]))
            return np.tanh(self._linear_int8(z1, m, "enc_fc2")).astype(np.float32)

        # The current block summary is never available to its own local ticks.
        h_flat = encode(local_norm)
        s_ix = np.arange(len(h_flat))
        h_p1 = h_flat[np.maximum(s_ix - 1, 0)]
        h_p2 = h_flat[np.maximum(s_ix - 2, 0)]
        loc_ctx = np.concatenate(
            [h_flat, 0.5 * (h_flat + h_p1), h_flat - h_p2], axis=-1
        )
        lu = _silu_np(
            _layernorm_np(
                self._linear_int8(loc_ctx, m, "loc_fc1"),
                m["loc_ln1_wf"],
                m["loc_ln1_bf"],
            )
        )
        z_loc = self._linear_int8(lu, m, "loc_fc2").squeeze(-1)

        if not nb:
            return np.zeros(0, np.float32), z_loc.astype(np.float32)
        h_seg = encode(x_norm)
        # Global 40s head
        w2 = np.maximum(w_seg[:, :, None], 0.1)
        wm = (h_seg * w2).sum(axis=1) / w2.sum(axis=1)
        part_top2 = np.partition(h_seg, -2, axis=1)[:, -2:, :].mean(axis=1)
        blk_in = np.concatenate([wm, part_top2], axis=-1)
        blk = _silu_np(
            _layernorm_np(
                self._linear_int8(blk_in, m, "blk_fc1"),
                m["blk_ln1_wf"],
                m["blk_ln1_bf"],
            )
        )

        wb = np.maximum(w_seg.mean(axis=-1, keepdims=True), 0.1)
        bw = blk * wb
        cs_bw = np.vstack(
            [np.zeros((1, blk.shape[1]), dtype=np.float32), np.cumsum(bw, axis=0)]
        )
        cs_w = np.vstack([np.zeros((1, 1), dtype=np.float32), np.cumsum(wb, axis=0)])
        hi_ix = np.arange(1, nb + 1)
        lo_ix = np.maximum(hi_ix - self.memory_blocks, 0)
        c_m = (cs_bw[hi_ix] - cs_bw[lo_ix]) / np.maximum(
            cs_w[hi_ix] - cs_w[lo_ix], 1e-4
        )

        b_ix = np.arange(nb)
        b_p1 = blk[np.maximum(b_ix - 1, 0)]
        b_p2 = blk[np.maximum(b_ix - 2, 0)]
        short_m = (blk + b_p1 + b_p2) / 3.0

        gh = _silu_np(
            self._linear_int8(
                np.concatenate([blk, short_m, c_m], axis=-1), m, "head_fc1"
            )
        )
        z_glob_all = self._linear_int8(gh, m, "head_fc2").squeeze(-1)
        z_glob = z_glob_all if include_warmup_ticks else z_glob_all[2:]
        return z_glob.astype(np.float32), z_loc.astype(np.float32)

    def predict_features_cpu(
        self, x_296, w_seg, *, include_warmup_ticks=False, enable_local=True
    ):
        """Compatibility with complete blocks. No QC metadata in this feature-only API."""
        x = np.asarray(x_296, dtype=np.float32)
        if x.ndim != 3 or x.shape[1:] != (8, 296):
            raise ValueError("Expected (blocks,8,296)")
        ev = Evidence(
            x[:, :, :256].reshape(-1, 256),
            x[:, 0, 256:],
            np.asarray(w_seg).reshape(-1),
            np.ones(len(x) * 8, dtype=bool),
        )
        return self.predict_evidence(
            ev, enable_local=enable_local, include_warmup_ticks=include_warmup_ticks
        )

    def predict_evidence(
        self, ev: Evidence, *, enable_local=True, include_warmup_ticks=False
    ):
        """One scoring path for qEEG, hardware checks and held-out development folds."""
        t0 = time.perf_counter()
        n = len(ev.short)
        nb = n // 8
        if (
            ev.short.shape != (n, 256)
            or ev.phys.shape != (nb, 40)
            or ev.weight.shape != (n,)
            or ev.valid.shape != (n,)
        ):
            raise ValueError("Invalid M63.3 evidence layout")
        if not n:
            return dict(
                z_glob=np.zeros(0, np.float32),
                z_loc=np.zeros(0, np.float32),
                max_glob_z=-9.0,
                max_loc_z=-9.0,
                sends=[],
                cpu_model_ms=0.0,
            )
        short = np.clip((ev.short - self.feat_mu[:256]) / self.feat_sd[:256], -5.0, 5.0)
        phys = np.clip((ev.phys - self.feat_mu[256:]) / self.feat_sd[256:], -5.0, 5.0)
        # At 5..40 s there is no previous block. Zero after standardization
        # is the fold-specific training mean, never a later observation.
        history = np.vstack([np.zeros((1, 40), np.float32), phys])
        local_norm = np.column_stack((short, history[np.arange(n) // 8]))
        x_norm = np.column_stack((short[: nb * 8], np.repeat(phys, 8, axis=0))).reshape(
            nb, 8, 296
        )
        w_arr = ev.weight[: nb * 8].reshape(nb, 8)
        g_list, l_list = [], []
        for m in self.models:
            zg, zl = self._forward_one(
                m,
                x_norm,
                w_arr,
                include_warmup_ticks=include_warmup_ticks,
                local_norm=local_norm,
            )
            g_list.append(zg)
            l_list.append(zl)
        z_g_raw = np.mean(g_list, axis=0)
        z_l_raw = np.mean(l_list, axis=0)

        g_med = float(self.calib["glob_med"])
        g_iqr = max(float(self.calib["glob_iqr"]), 1e-3)
        l_med = float(self.calib["loc_med"])
        l_iqr = max(float(self.calib["loc_iqr"]), 1e-3)

        z_g = np.clip((z_g_raw - g_med) / g_iqr, -6.0, 6.0).astype(np.float32)
        z_l = np.clip((z_l_raw - l_med) / l_iqr, -12.0, 12.0).astype(np.float32)

        cfg = self.calib
        if not enable_local:
            # Frozen global-only control has its own calibration, as in v2.
            high = cfg["high_global_only"]
            cfg = {
                **cfg,
                "high": high,
                "grey_mean_cut": high + 0.12,
                "repeat_high": high + 0.38,
            }
        sends = dispatch_standalone_v2(
            z_g,
            z_l,
            cfg,
            enable_local=enable_local,
            include_warmup_ticks=include_warmup_ticks,
            valid=ev.valid,
        )
        return dict(
            z_glob=z_g,
            z_loc=z_l,
            max_glob_z=float(z_g.max()) if len(z_g) else -9.0,
            max_loc_z=float(z_l.max()) if enable_local and len(z_l) else -9.0,
            sends=sends,
            cpu_model_ms=round((time.perf_counter() - t0) * 1000, 4),
        )

    def evaluate_raw_waveform_cpu(
        self,
        raw_wave,
        *,
        fs_in=250.0,
        montage=CANONICAL_HB44_ORDER,
        allow_generic_ch_as_hb44=False,
        enable_local=True,
    ):
        """Evaluate a contiguous prefix, including any 5s ticks after the last full block."""
        t0 = time.perf_counter()
        ev, meta = prepare(
            raw_wave, fs_in, montage, allow_generic=allow_generic_ch_as_hb44
        )
        pred = self.predict_evidence(ev, enable_local=enable_local)
        return {
            **meta,
            **pred,
            "quality_ticks": ev.valid,
            "cpu_total_ms": round((time.perf_counter() - t0) * 1000, 3),
        }
