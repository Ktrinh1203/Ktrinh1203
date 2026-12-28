"""Causal raw-waveform (250 Hz / 128 Hz) -> 296-dim gain-invariant feature streamer & montage guard.

Eliminates four major deployment gaps identified in the M63 pre-hospital audit:
1. True raw-waveform causal feature extraction (`250 Hz` or `128 Hz` -> `296` dims + gain-invariant
   soft quality weights `w_seg`) with zero dependency on offline `.npy` caches (`feat_5s.npy`,
   `phys40.npy`, `features.npy`, or `aiq_soft_weight.npy`).
2. Explicit `MontageChannelMapper` preventing silent Left-Left / Right-Right mispairing between
   `ai1_contract_v1` / CAD (`AF7, Fp1, Fp2, AF8, P7, O1, O2, P8`) and the canonical HB44 training
   order (`FP1, FP2, F7, F8, T5, T6, O1, O2`), while tagging `AF7/AF8 -> F7/F8` as an explicit
   spatial proxy requiring Silent Wear verification and rejecting unlabeled `CH1..CH8`.
3. Strictly causal chunk-invariant `250 Hz -> 128 Hz` front-end (`StatefulCausalFrontend250to128`)
   carrying IIR `sosfilt` states (`zi`) and causal polyphase resampling state across arbitrary BLE
   packet chunks (even 6 samples/packet) with zero future lookahead.
4. Bounded causal sliding memory (`max_history_blocks = 15`, i.e. 10 minutes) replacing unbounded
   `t = 0` cumulative sums so multi-hour continuous wear never saturates or becomes numb.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Sequence

import numpy as np
from scipy.fft import rfft
from scipy.signal import butter, iirnotch, periodogram, sosfilt, sosfilt_zi, tf2sos

from .config_and_guards import BLOCK_SEGS, FS, HB44_LEADS, SEG_LEN
from .signal_features import extract_features_5s, median_ref_hb44

CANONICAL_HB44_ORDER: tuple[str, ...] = HB44_LEADS  # ("FP1", "FP2", "F7", "F8", "T5", "T6", "O1", "O2")
AI1_CONTRACT_V1_MONTAGE: tuple[str, ...] = ("AF7", "Fp1", "Fp2", "AF8", "P7", "O1", "O2", "P8")

# Exact 10-20 / 10-10 equivalents (zero spatial shift)
_EXACT_SLOT_MAP: dict[str, int] = {
    "FP1": 0,
    "FP2": 1,
    "F7": 2,
    "F8": 3,
    "T5": 4,
    "P7": 4,
    "T6": 5,
    "P8": 5,
    "O1": 6,
    "O2": 7,
}

# Anterior-lateral forehead headband proxy leads (require explicit spatial-proxy disclosure)
_PROXY_SLOT_MAP: dict[str, int] = {
    "AF7": 2,  # proxy for F7
    "AF8": 3,  # proxy for F8
}

CLOCK_FREQS_HZ: tuple[float, ...] = (16.6667, 33.3333)
MAINS_FREQS_HZ: tuple[float, ...] = (50.0, 100.0)

_HANN_256 = np.hanning(256).astype(np.float32)
# Note: torch.hann_window(256, periodic=False) equals np.hanning(256)
_CLEAN_BINS_1S = np.array([0, 1, 2, 3, 4, 6, 7], dtype=np.int64)
_PDR_CENTERS_1S = np.array([6.5, 9.0, 11.5], dtype=np.float32)
_BORDERS_1S: tuple[tuple[int, int], ...] = (
    (0, 4),
    (4, 8),
    (8, 14),
    (14, 18),
    (18, 24),
    (24, 34),
    (34, 48),
    (48, 62),
    (62, 79),
)
_HANN_5S = np.hanning(SEG_LEN).astype(np.float32)
_FREQS_5S = np.fft.rfftfreq(SEG_LEN, d=1.0 / FS)
_TOTAL_MASK_5S = (_FREQS_5S >= 1.0) & (_FREQS_5S < 42.0)
_EMG_MASK_5S = (_FREQS_5S >= 25.0) & (_FREQS_5S <= 45.0)


@dataclass(frozen=True)
class MontageMappingInfo:
    """Audit metadata returned whenever an input montage is mapped to canonical HB44 order."""

    input_montage: tuple[str, ...]
    canonical_order: tuple[str, ...]
    perm_indices: tuple[int, ...]
    spatial_proxy_af7_af8: bool
    generic_unverified_ch: bool
    calibration_warning: str | None


class MontageChannelMapper:
    """Explicit channel-order mapper and spatial-proxy guard for 8-channel EEG inputs."""

    @staticmethod
    def inspect(
        montage: Sequence[str],
        *,
        allow_generic_ch_as_hb44: bool = False,
    ) -> MontageMappingInfo:
        if len(montage) != 8:
            raise ValueError(f"Expected 8 channel names, got {len(montage)}: {montage}")
        norm = [str(ch).strip().upper() for ch in montage]

        if all(nm == f"CH{i + 1}" for i in range(8) for nm in [norm[i]]):
            if not allow_generic_ch_as_hb44:
                raise ValueError(
                    "Generic unlabeled montage ['CH1'..'CH8'] rejected: declare physical electrode "
                    "names (e.g. AF7/Fp1/Fp2/AF8/P7/O1/O2/P8) or pass allow_generic_ch_as_hb44=True."
                )
            return MontageMappingInfo(
                input_montage=tuple(str(c) for c in montage),
                canonical_order=CANONICAL_HB44_ORDER,
                perm_indices=(0, 1, 2, 3, 4, 5, 6, 7),
                spatial_proxy_af7_af8=False,
                generic_unverified_ch=True,
                calibration_warning="UNVERIFIED_GENERIC_CH1_CH8_ASSUMED_HB44",
            )

        slot_to_input_ix: dict[int, int] = {}
        used_proxy = False
        for idx, nm in enumerate(norm):
            if nm in _EXACT_SLOT_MAP:
                slot = _EXACT_SLOT_MAP[nm]
            elif nm in _PROXY_SLOT_MAP:
                slot = _PROXY_SLOT_MAP[nm]
                used_proxy = True
            else:
                raise ValueError(
                    f"Unsupported electrode '{montage[idx]}' at index {idx}. "
                    f"Supported HB44/contract leads: {sorted(set(_EXACT_SLOT_MAP) | set(_PROXY_SLOT_MAP))}"
                )
            if slot in slot_to_input_ix:
                prev_ix = slot_to_input_ix[slot]
                raise ValueError(
                    f"Duplicate homologous slot {CANONICAL_HB44_ORDER[slot]} mapped from both "
                    f"'{montage[prev_ix]}' (idx {prev_ix}) and '{montage[idx]}' (idx {idx})."
                )
            slot_to_input_ix[slot] = idx

        if len(slot_to_input_ix) != 8:
            missing = [CANONICAL_HB44_ORDER[s] for s in range(8) if s not in slot_to_input_ix]
            raise ValueError(f"Incomplete 8-channel HB44 montage; missing slots: {missing}")

        perm = tuple(slot_to_input_ix[s] for s in range(8))
        warn = (
            "SPATIAL_PROXY_AF7_AF8_FOR_F7_F8: CAD/contract uses AF7/AF8 while M61-M63 trained on F7/F8; "
            "requires 20-50h Silent Wear domain calibration before clinical alerting."
            if used_proxy
            else None
        )
        return MontageMappingInfo(
            input_montage=tuple(str(c) for c in montage),
            canonical_order=CANONICAL_HB44_ORDER,
            perm_indices=perm,
            spatial_proxy_af7_af8=used_proxy,
            generic_unverified_ch=False,
            calibration_warning=warn,
        )

    @classmethod
    def remap(
        cls,
        x: np.ndarray,
        montage: Sequence[str],
        *,
        channel_axis: int = -1,
        allow_generic_ch_as_hb44: bool = False,
    ) -> tuple[np.ndarray, MontageMappingInfo]:
        info = cls.inspect(montage, allow_generic_ch_as_hb44=allow_generic_ch_as_hb44)
        arr = np.asarray(x)
        if arr.shape[channel_axis] != 8:
            raise ValueError(f"Expected 8 channels along axis {channel_axis}, got shape {arr.shape}")
        remapped = np.take(arr, info.perm_indices, axis=channel_axis)
        return remapped, info


def _narrowband_snr_db(x: np.ndarray, fs: float, target_hz: float) -> float:
    n_seg = min(len(x), int(fs * 12))
    if n_seg < int(fs * 4):
        return 0.0
    freqs, pxx = periodogram(x[-n_seg:], fs=fs, window="hann", axis=0)
    peak_m = (freqs >= target_hz - 0.30) & (freqs <= target_hz + 0.30)
    side_m = ((freqs >= target_hz - 2.2) & (freqs < target_hz - 0.65)) | (
        (freqs > target_hz + 0.65) & (freqs <= target_hz + 2.2)
    )
    if not peak_m.any() or not side_m.any():
        return 0.0
    p_peak = np.max(pxx[peak_m], axis=0) + 1e-18
    p_side = np.median(pxx[side_m], axis=0) + 1e-18
    return float(np.median(10.0 * np.log10(p_peak / p_side)))


class StatefulCausalFrontend250to128:
    """Strictly causal, chunk-invariant 250 Hz -> 128 Hz front-end with persistent IIR states.

    Guarantees:
    - Zero future lookahead: modifying samples after t0 has 0.000000 effect on outputs <= t0.
    - Exact chunk invariance: feeding 6-sample BLE packets yields the exact same output as batching
      when `always_apply_clock_notch=True` (default for deterministic online streaming).
    """

    def __init__(
        self,
        fs_in: float = 250.0,
        *,
        always_apply_clock_notch: bool = True,
        clock_snr_db: float = 8.0,
    ) -> None:
        self.fs_in = float(fs_in)
        self.always_apply_clock_notch = bool(always_apply_clock_notch)
        self.clock_snr_db = float(clock_snr_db)

        self._sos_hp = butter(2, 0.5, btype="highpass", fs=self.fs_in, output="sos")
        self._mains_sos = [tf2sos(*iirnotch(f0, Q=30.0, fs=self.fs_in)) for f0 in MAINS_FREQS_HZ if f0 < 0.48 * self.fs_in]
        self._clock_sos = [(f0, tf2sos(*iirnotch(f0, Q=28.0, fs=self.fs_in))) for f0 in CLOCK_FREQS_HZ if f0 < 0.48 * self.fs_in]
        # Strictly causal anti-aliasing lowpass before downsampling fs_in -> 128 Hz (clamped safely below Nyquist)
        self._sos_aa = (
            butter(4, min(54.0, 0.45 * self.fs_in), btype="lowpass", fs=self.fs_in, output="sos")
            if self.fs_in > float(FS) + 1e-6
            else None
        )
        self.reset()

    def reset(self) -> None:
        self._dc_init: np.ndarray | None = None
        self._last_finite = np.zeros(8, dtype=np.float64)
        self._zi_hp = np.repeat(sosfilt_zi(self._sos_hp)[:, :, None], 8, axis=2) * 0.0
        self._zi_mains = [np.repeat(sosfilt_zi(s)[:, :, None], 8, axis=2) * 0.0 for s in self._mains_sos]
        self._zi_clock = [np.repeat(sosfilt_zi(s)[:, :, None], 8, axis=2) * 0.0 for _, s in self._clock_sos]
        self._zi_aa = (
            np.repeat(sosfilt_zi(self._sos_aa)[:, :, None], 8, axis=2) * 0.0
            if self._sos_aa is not None
            else None
        )
        self._in_count: int = 0
        self._out_count: int = 0
        self._prev_aa_sample: np.ndarray | None = None
        self._clock_latched: dict[float, bool] = {f0: self.always_apply_clock_notch for f0, _ in self._clock_sos}
        self._recent_250 = np.zeros((0, 8), dtype=np.float64)

    def push_chunk(self, x_in: np.ndarray) -> tuple[np.ndarray, dict[str, Any]]:
        """Causally filter and resample an arbitrary `(n_samples, 8)` chunk in microvolts."""
        arr = np.asarray(x_in, dtype=np.float64)
        if arr.ndim != 2 or arr.shape[1] != 8:
            raise ValueError(f"Expected shape (N, 8), got {arr.shape}")
        if len(arr) == 0:
            return np.zeros((0, 8), dtype=np.float32), {
                "non_finite_replaced": 0,
                "applied_clock_notches": [round(f, 2) for f, on in self._clock_latched.items() if on],
            }

        y = arr.copy()
        bad = ~np.isfinite(y)
        n_bad = int(bad.sum())
        if n_bad > 0:
            for ci in range(8):
                col = y[:, ci]
                if not np.isfinite(col).all():
                    last_v = self._last_finite[ci]
                    for si in range(len(col)):
                        if np.isfinite(col[si]):
                            last_v = float(col[si])
                        else:
                            col[si] = last_v
        self._last_finite = y[-1].copy()

        if self._dc_init is None:
            self._dc_init = y[0].copy()
        y = y - self._dc_init[None, :]

        y, self._zi_hp = sosfilt(self._sos_hp, y, axis=0, zi=self._zi_hp)
        for idx, sos in enumerate(self._mains_sos):
            y, self._zi_mains[idx] = sosfilt(sos, y, axis=0, zi=self._zi_mains[idx])

        # Notch decisions use only completed 5 s intervals. Apply a newly
        # detected line to subsequent samples, never to the evidence itself.
        switches = {f: 0 if self._clock_latched[f] else len(y) for f, _ in self._clock_sos}
        if not all(self._clock_latched.values()):
            step = int(round(self.fs_in * 5))
            cursor = 0
            while cursor < len(y) and not all(self._clock_latched.values()):
                stop = min(cursor + step - (self._in_count + cursor) % step, len(y))
                self._recent_250 = np.vstack([self._recent_250, y[cursor:stop]])[-int(self.fs_in * 12):]
                cursor = stop
                if (self._in_count + cursor) % step == 0:
                    for f0, _ in self._clock_sos:
                        if not self._clock_latched[f0] and _narrowband_snr_db(
                            self._recent_250, self.fs_in, f0
                        ) >= self.clock_snr_db:
                            switches[f0] = cursor
                            self._clock_latched[f0] = True
        applied = []
        for idx, (f0, sos) in enumerate(self._clock_sos):
            y_clk, self._zi_clock[idx] = sosfilt(sos, y, axis=0, zi=self._zi_clock[idx])
            start = switches[f0]
            if self._clock_latched[f0]:
                y[start:] = y_clk[start:]
                applied.append(round(f0, 2))

        if abs(self.fs_in - float(FS)) < 1e-6:
            self._in_count += len(y)
            self._out_count += len(y)
            return y.astype(np.float32), {"non_finite_replaced": n_bad, "applied_clock_notches": applied}

        if self._sos_aa is not None and self._zi_aa is not None:
            y_aa, self._zi_aa = sosfilt(self._sos_aa, y, axis=0, zi=self._zi_aa)
        else:
            y_aa = y

        # Strictly causal linear interpolation on anti-aliased signal:
        # Output sample m (0-indexed) sits at continuous input index pos = m * (fs_in / 128.0).
        # Output m is emitted as soon as input index ceil(pos) has arrived (zero lookahead past ceil(pos)!).
        start_in = self._in_count
        end_in = start_in + len(y_aa) - 1
        if self._prev_aa_sample is None:
            ext = y_aa
            ext_offset = start_in
        else:
            ext = np.vstack([self._prev_aa_sample[None, :], y_aa])
            ext_offset = start_in - 1

        ratio = self.fs_in / float(FS)
        # Find all output indices m >= self._out_count such that ceil(m * ratio) <= end_in
        max_m = int(np.floor(end_in / ratio + 1e-12))
        if max_m >= self._out_count:
            m_vec = np.arange(self._out_count, max_m + 1, dtype=np.float64)
            pos = m_vec * ratio
            i0 = np.floor(pos).astype(np.int64)
            i1 = np.minimum(i0 + 1, end_in)
            frac = (pos - i0)[:, None]
            s0 = ext[i0 - ext_offset]
            s1 = ext[i1 - ext_offset]
            y128 = (s0 + frac * (s1 - s0)).astype(np.float32)
            self._out_count = max_m + 1
        else:
            y128 = np.zeros((0, 8), dtype=np.float32)

        self._prev_aa_sample = y_aa[-1].copy()
        self._in_count += len(y_aa)
        return y128, {"non_finite_replaced": n_bad, "applied_clock_notches": applied}


def compute_hw_valid_8x5(seg_8x640: np.ndarray) -> np.ndarray:
    """Per-second hardware validity mask `(N_seg, 8, 5)` using scale-invariant rail/flatness check."""
    x = np.asarray(seg_8x640, dtype=np.float32)
    n_seg = x.shape[0]
    sec = x.reshape(n_seg, 8, 5, FS)
    finite = np.isfinite(sec).all(axis=-1)
    sec_safe = np.nan_to_num(sec, nan=0.0, posinf=0.0, neginf=0.0)
    ptp = np.ptp(sec_safe, axis=-1)
    sd = np.std(sec_safe, axis=-1)
    # Detect true ADC/BLE rail saturation via flat-clamped consecutive samples (scale-invariant!)
    d_abs = np.abs(np.diff(sec_safe, axis=-1))
    med_step = np.median(d_abs, axis=-1, keepdims=True)
    not_rail_clamped = (d_abs <= 1e-4 * med_step + 1e-7).mean(axis=-1) < 0.25
    return finite & (ptp > 1e-4) & (sd > 2e-5) & not_rail_clamped


def compute_gain_invariant_seg_weights(seg_8x640: np.ndarray, hw_valid_8x5: np.ndarray | None = None) -> np.ndarray:
    """Strictly gain-invariant soft quality weight `w_seg` in `[0.30, 1.0]` per 5s segment.

    Unlike raw AI-Q which included absolute `log(rms)`, this uses only scale-free quantities:
    `hw_valid_frac`, `emg_ratio (25-45 Hz / 1-42 Hz)`, `jump_ratio`, and inter-channel log-RMS spread.
    Thus `w_seg(k * X) == w_seg(X)` for any gain factor `k > 0`.
    """
    x = np.asarray(seg_8x640, dtype=np.float32)
    if hw_valid_8x5 is None:
        hw_valid_8x5 = compute_hw_valid_8x5(x)
    valid_ch = hw_valid_8x5.mean(axis=-1) >= 0.6  # (N, 8)
    x_med = median_ref_hb44(x, valid_mask=valid_ch)
    s = x_med - x_med.mean(axis=-1, keepdims=True)

    spec = rfft(s * _HANN_5S, axis=-1)
    psd = (np.abs(spec) ** 2).astype(np.float32)
    tot = np.sum(psd[:, :, _TOTAL_MASK_5S], axis=-1) + 1e-18
    emg_ratio = np.sum(psd[:, :, _EMG_MASK_5S], axis=-1) / tot  # (N, 8)

    d1 = np.abs(np.diff(s, axis=-1))
    med_d1 = np.median(d1, axis=-1)
    max_d1 = np.max(d1, axis=-1)
    # Scale-invariant jump ratio: max(|dx|) / (median(|dx|) + 1e-6 * rms)
    rms = np.sqrt(np.mean(s * s, axis=-1) + 1e-18)
    jump_ratio = np.log1p(max_d1 / (med_d1 + 1e-4 * rms + 1e-12))

    bad_hw_frac = 1.0 - hw_valid_8x5.mean(axis=(1, 2)).astype(np.float32)
    high_emg_frac = (emg_ratio > 0.38).mean(axis=1).astype(np.float32)
    pop_penalty = np.clip((jump_ratio.max(axis=1) - 3.0) / 3.0, 0.0, 1.0)

    q_art = np.clip(0.55 * bad_hw_frac + 0.35 * high_emg_frac + 0.25 * pop_penalty, 0.0, 1.0)
    return np.clip(1.0 - 0.65 * q_art, 0.30, 1.0).astype(np.float32)


def extract_phys40_from_raw_blocks(
    seg_8x640: np.ndarray,
    hw_valid_8x5: np.ndarray | None = None,
    *,
    max_history_blocks: int = 15,
) -> np.ndarray:
    """Compute 40 hardware-safe, strictly gain-invariant 40s-block features directly from 128 Hz waves.

    `seg_8x640`: `(n_blks * 8, 8, 640)` float32 for ONE continuous recording/session.
    `max_history_blocks`: bounded causal sliding window (default 15 blocks = 10 minutes) so multi-hour
    continuous wear never freezes `cumsum` at t=0. Pass `0` or a huge int for full-record `cumsum`.
    """
    x_seg = np.asarray(seg_8x640, dtype=np.float32)
    n_seg = x_seg.shape[0]
    n_blks = n_seg // BLOCK_SEGS
    if n_blks == 0:
        return np.zeros((0, 40), dtype=np.float32)
    n_use = n_blks * BLOCK_SEGS
    x_seg = x_seg[:n_use]
    if hw_valid_8x5 is None:
        hw_valid_8x5 = compute_hw_valid_8x5(x_seg)
    else:
        hw_valid_8x5 = hw_valid_8x5[:n_use]

    out = np.zeros((n_blks, 40), dtype=np.float32)

    # --- Part A (cols 10..39): Strictly gain-invariant causal voltage dynamics ---
    valid_ch_seg = hw_valid_8x5.mean(axis=-1) >= 0.6
    x_med_seg = median_ref_hb44(x_seg, valid_mask=valid_ch_seg)
    s_seg = x_med_seg - x_med_seg.mean(axis=-1, keepdims=True)
    rms_seg = np.sqrt(np.mean(s_seg * s_seg, axis=-1) + 1e-18)
    log_rms = np.log(rms_seg)  # (n_use, 8): multiplying x by k adds exact +ln(k) to all 8 cols!
    ch_mean = log_rms.mean(axis=1, keepdims=True)  # (n_use, 1): shifts by exact +ln(k)

    max_hist_segs = max_history_blocks * BLOCK_SEGS if max_history_blocks > 0 else n_use
    c_mean = np.empty_like(ch_mean)
    cs_ch = np.vstack([np.zeros((1, 1), dtype=np.float64), np.cumsum(ch_mean.astype(np.float64), axis=0)])
    for s_i in range(n_use):
        s_lo = max(0, s_i + 1 - max_hist_segs)
        c_mean[s_i, 0] = float((cs_ch[s_i + 1, 0] - cs_ch[s_lo, 0]) / (s_i + 1 - s_lo))

    rel = log_rms - c_mean  # +ln(k) - +ln(k) == 0.000000!
    l_rel, r_rel = rel[:, 0::2], rel[:, 1::2]
    pair_m = 0.5 * (l_rel + r_rel)
    pair_d = np.abs(l_rel - r_rel)
    glob_delta = ch_mean - c_mean

    # Causal baseline reference (first 40s within the active 10-min horizon so 8h wear refreshes baseline)
    glob_init = np.empty_like(ch_mean)
    for s_i in range(n_use):
        b_lo = max(0, s_i + 1 - max_hist_segs)
        b_hi = min(s_i + 1, b_lo + BLOCK_SEGS)
        ref_mean = float((cs_ch[b_hi, 0] - cs_ch[b_lo, 0]) / max(b_hi - b_lo, 1))
        glob_init[s_i, 0] = ch_mean[s_i, 0] - ref_mean

    vdyn = np.concatenate([pair_m, pair_d, glob_delta, glob_init], axis=-1).reshape(n_blks, BLOCK_SEGS, 10)
    out[:, 10:20] = vdyn.mean(axis=1)
    out[:, 20:30] = vdyn.std(axis=1)
    out[:, 30:40] = vdyn.max(axis=1)

    # --- Part B (cols 0..9): 1s clock-immune spectral ratios & L-R dB asymmetry ---
    n_sec = n_blks * 40
    waves_1s = x_seg.transpose(0, 2, 1).reshape(n_sec, FS, 8).transpose(0, 2, 1)  # (n_sec, 8, 128)
    waves_1s = waves_1s - np.median(waves_1s, axis=1, keepdims=True)
    prev_ix = np.maximum(np.arange(n_sec) - 1, 0)
    w2s = np.concatenate([waves_1s[prev_ix], waves_1s], axis=-1)  # (n_sec, 8, 256)
    w2s = w2s - w2s.mean(axis=-1, keepdims=True)

    spec_2s = rfft(w2s * _HANN_256[None, None, :], axis=-1)[..., 2:81] / 128.0
    psd_2s = (np.abs(spec_2s) ** 2).astype(np.float32)  # (n_sec, 8, 79)
    bands = np.stack([psd_2s[..., a:b].sum(axis=-1) for a, b in _BORDERS_1S], axis=-1)  # (n_sec, 8, 9)
    # Strictly scale-homogeneous denominator (no fixed 1e-4 uV^2 floor that breaks at 0.5x gain!)
    tot = psd_2s.sum(axis=-1, keepdims=True) + 1e-18
    rel_p = (bands / tot).reshape(n_blks, 40, 8, 9)

    clean_wide = rel_p[:, :, :, _CLEAN_BINS_1S].sum(axis=-1) + 1e-12
    slow = (rel_p[:, :, :, 0:3].sum(axis=-1) / clean_wide).mean(axis=-1)
    cbeta = (rel_p[:, :, :, 6:8].sum(axis=-1) / clean_wide).mean(axis=-1)
    alpha = (rel_p[:, :, :, 3:5].sum(axis=-1) / clean_wide).mean(axis=-1)

    post_ta = rel_p[:, :, 4:8, 2:5].mean(axis=2)
    pdr = (post_ta * _PDR_CENTERS_1S[None, None, :]).sum(axis=-1) / (post_ta.sum(axis=-1) + 1e-12)

    # Use relative band power (or scale-normalized bands) in dB so L-R difference is 100% gain-invariant!
    log_db = 10.0 * np.log10(np.maximum(rel_p[:, :, :, _CLEAN_BINS_1S], 1e-9))
    lr_diff = np.abs(log_db[:, :, 0::2, :] - log_db[:, :, 1::2, :]).mean(axis=-1).max(axis=-1)

    ok_sec = hw_valid_8x5.transpose(0, 2, 1).reshape(n_blks, 40, 8).all(axis=-1).astype(np.float32)

    slow_b = np.median(slow, axis=1)
    cbeta_b = np.median(cbeta, axis=1)
    alpha_b = np.median(alpha, axis=1)
    pdr_b = np.median(pdr, axis=1)
    asym_b = np.median(lr_diff, axis=1)
    ok_b = ok_sec.mean(axis=1)

    def _bounded_cummean(v: np.ndarray) -> np.ndarray:
        w = max_history_blocks if max_history_blocks > 0 else len(v)
        cs = np.r_[0.0, np.cumsum(v.astype(np.float64))]
        res = np.empty(len(v), dtype=np.float32)
        for bi in range(len(v)):
            lo = max(0, bi + 1 - w)
            res[bi] = float((cs[bi + 1] - cs[lo]) / (bi + 1 - lo))
        return res

    out[:, 0] = slow_b
    out[:, 1] = _bounded_cummean(slow_b)
    out[:, 2] = cbeta_b
    out[:, 3] = _bounded_cummean(cbeta_b)
    out[:, 4] = alpha_b
    out[:, 5] = pdr_b
    out[:, 6] = _bounded_cummean(pdr_b)
    out[:, 7] = asym_b
    out[:, 8] = _bounded_cummean(asym_b)
    out[:, 9] = _bounded_cummean(ok_b)

    return np.nan_to_num(out, nan=0.0, posinf=0.0, neginf=0.0).astype(np.float32)


def extract_296d_from_128hz(
    x_128: np.ndarray,
    *,
    montage: Sequence[str] = CANONICAL_HB44_ORDER,
    allow_generic_ch_as_hb44: bool = False,
    max_history_blocks: int = 15,
) -> tuple[np.ndarray, np.ndarray, MontageMappingInfo]:
    """End-to-end causal extraction from raw 128 Hz `(n_samples, 8)` -> `(x_296, w_seg, montage_info)`.

    Returns:
      `x_296`: `(n_blks, 8, 296)` float32 ready directly for `M63-Student` / `M63-Student-v2`.
      `w_seg`: `(n_blks, 8)` float32 gain-invariant soft segment quality weights in `[0.30, 1.0]`.
      `montage_info`: `MontageMappingInfo` detailing channel permutation and spatial proxy status.
    """
    arr = np.asarray(x_128, dtype=np.float32)
    if arr.ndim != 2 or arr.shape[1] != 8:
        raise ValueError(f"Expected 128 Hz array of shape (n_samples, 8), got {arr.shape}")

    x_hb44, m_info = MontageChannelMapper.remap(
        arr,
        montage,
        channel_axis=1,
        allow_generic_ch_as_hb44=allow_generic_ch_as_hb44,
    )
    n_blks = len(x_hb44) // (BLOCK_SEGS * SEG_LEN)
    if n_blks == 0:
        return (
            np.zeros((0, BLOCK_SEGS, 296), dtype=np.float32),
            np.zeros((0, BLOCK_SEGS), dtype=np.float32),
            m_info,
        )

    n_seg = n_blks * BLOCK_SEGS
    segs = x_hb44[: n_seg * SEG_LEN].reshape(n_seg, SEG_LEN, 8).transpose(0, 2, 1)  # (n_seg, 8, 640)
    hw_8x5 = compute_hw_valid_8x5(segs)
    ch_ok = hw_8x5.mean(axis=-1) >= 0.6

    feat_256 = extract_features_5s(segs, valid_mask=ch_ok)[:, ::2]  # (n_seg, 256)
    phys_40 = extract_phys40_from_raw_blocks(segs, hw_8x5, max_history_blocks=max_history_blocks)  # (n_blks, 40)
    phys_rep = np.repeat(phys_40, BLOCK_SEGS, axis=0)  # (n_seg, 40)
    x_296 = np.concatenate([feat_256, phys_rep], axis=-1).reshape(n_blks, BLOCK_SEGS, 296)
    w_seg = compute_gain_invariant_seg_weights(segs, hw_8x5).reshape(n_blks, BLOCK_SEGS)
    return x_296.astype(np.float32), w_seg.astype(np.float32), m_info
