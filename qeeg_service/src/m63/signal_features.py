"""Reference-invariant, gain-invariant, mirror-equivariant HB44 signal feature & SPD extractors.

All functions operate purely on local 5-second (8, 640) segments @ 128 Hz — zero cross-segment
or cross-subject leakage, zero external reference dependency for bipolar/SPD/relative features.
"""

from __future__ import annotations

import numpy as np
from scipy.fft import rfft, rfftfreq

from .config_and_guards import (
    BIPOLAR_PAIRS,
    CONN_BANDS,
    CONN_PAIRS,
    COV_BANDS,
    FS,
    NARROW_BANDS,
    SEG_LEN,
)

# Precomputed FFT grids for 640-sample (5 s @ 128 Hz) segments
_HANN_5S = np.hanning(SEG_LEN).astype(np.float32)
_FREQS_5S = rfftfreq(SEG_LEN, d=1.0 / FS)  # 0..64 Hz, step 0.2 Hz (321 bins)
_EPS = 1e-12

# Precomputed Welch-like 1s sub-window (5 non-overlapping 1s slices of 128 samples)
_HANN_1S = np.hanning(FS).astype(np.float32)
_FREQS_1S = rfftfreq(FS, d=1.0 / FS)  # 0..64 Hz, step 1 Hz (65 bins)

# Upper-triangular indices for 8x8 SPD covariance (36 elements per band)
_TRI_R, _TRI_C = np.triu_indices(8)
# Orthonormal Frobenius scaling: off-diagonals * sqrt(2)
_TRI_SCALE = np.where(_TRI_R == _TRI_C, 1.0, np.sqrt(2.0)).astype(np.float32)

# Precomputed masks
_NARROW_MASKS = [(_FREQS_5S >= lo) & (_FREQS_5S < hi) for lo, hi in NARROW_BANDS]
_COV_MASKS = [(_FREQS_5S >= lo) & (_FREQS_5S < hi) for lo, hi in COV_BANDS]
_CONN_MASKS = [(_FREQS_1S >= lo) & (_FREQS_1S < hi) for lo, hi in CONN_BANDS]
_PDR_MASK = (_FREQS_5S >= 5.5) & (_FREQS_5S <= 13.5)
_PDR_FREQS = _FREQS_5S[_PDR_MASK].astype(np.float32)
_APERIODIC_MASK = (_FREQS_5S >= 2.0) & (_FREQS_5S <= 35.0) & ~((_FREQS_5S >= 7.5) & (_FREQS_5S <= 13.5))
_LOG_AP_F = np.log10(_FREQS_5S[_APERIODIC_MASK]).astype(np.float32)
_LOG_AP_FC = _LOG_AP_F - _LOG_AP_F.mean()
_LOG_AP_DEN = float(np.sum(_LOG_AP_FC**2)) + _EPS
_ALPHA_MASK = (_FREQS_5S >= 8.0) & (_FREQS_5S <= 13.0)
_DELTA_MASK = (_FREQS_5S >= 1.0) & (_FREQS_5S < 4.0)
_THETA_MASK = (_FREQS_5S >= 4.0) & (_FREQS_5S < 8.0)
_BETA_MASK = (_FREQS_5S >= 13.0) & (_FREQS_5S < 30.0)
_TOTAL_MASK = (_FREQS_5S >= 1.0) & (_FREQS_5S < 42.0)
_EMG_MASK = (_FREQS_5S >= 25.0) & (_FREQS_5S <= 45.0)
_ENTROPY_MASK = (_FREQS_5S >= 1.0) & (_FREQS_5S <= 42.0)
_SLOW_MASK = (_FREQS_5S >= 1.0) & (_FREQS_5S < 8.0)
_WIDE_MASK = (_FREQS_5S >= 1.0) & (_FREQS_5S < 30.0)


# Precompute 14-pair bipolar incidence matrix B of shape (14, 8): X_bip = B @ X
BIPOLAR_MAT = np.zeros((len(BIPOLAR_PAIRS), 8), dtype=np.float32)
for _k, (_i, _j) in enumerate(BIPOLAR_PAIRS):
    BIPOLAR_MAT[_k, _i] = 1.0
    BIPOLAR_MAT[_k, _j] = -1.0

# Mirror indices for exact channel features (8 -> 4 pairs) and bipolar features
_CH_L = np.array([0, 2, 4, 6])
_CH_R = np.array([1, 3, 5, 7])
_BP_LOCAL_L = np.array([4, 6])
_BP_LOCAL_R = np.array([5, 7])
_BP_LONG_L = np.array([8, 10])
_BP_LONG_R = np.array([9, 11])
_CONN_I = np.array([p[0] for p in CONN_PAIRS])
_CONN_J = np.array([p[1] for p in CONN_PAIRS])


def median_ref_hb44(x: np.ndarray, valid_mask: np.ndarray | None = None) -> np.ndarray:
    """Subtract per-sample median across valid HB44 channels (reference-invariant)."""
    # x: (N, 8, T)
    if valid_mask is None:
        ref = np.median(x, axis=1, keepdims=True)
    else:
        # valid_mask: (N, 8) bool
        xm = np.where(valid_mask[:, :, None], x, np.nan)
        ref = np.nanmedian(xm, axis=1, keepdims=True)
        ref = np.nan_to_num(ref, nan=0.0)
    return (x - ref).astype(np.float32)


def causal_eog_suppress(x_med: np.ndarray) -> np.ndarray:
    """Project out symmetric frontal blink component within each 5s segment (no future leak).

    eog = 0.5*(FP1 + FP2) - 0.5*(O1 + O2). Because it is symmetric (L+R), subtracting its
    projection from each channel preserves exact L<->R mirror equivariance and gain invariance.
    """
    # x_med: (N, 8, 640)
    eog = 0.5 * (x_med[:, 0, :] + x_med[:, 1, :]) - 0.5 * (x_med[:, 6, :] + x_med[:, 7, :])
    eog = eog - eog.mean(axis=-1, keepdims=True)
    denom = np.sum(eog * eog, axis=-1, keepdims=True) + _EPS  # (N, 1)
    # Only suppress posterior/temporal channels (F7, F8, T5, T6, O1, O2 -> indices 2..7)
    out = x_med.copy()
    tgt = x_med[:, 2:, :]  # (N, 6, 640)
    proj = np.sum(tgt * eog[:, None, :], axis=-1, keepdims=True) / denom[:, None, :]
    # Clamp coefficient to avoid amplifying inverted noise
    proj = np.clip(proj, -1.5, 1.5)
    out[:, 2:, :] = tgt - proj * eog[:, None, :]
    return out


def _spectral_block(sig: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Compute gain-invariant spectral summaries for sig of shape (N, C, 640)."""
    s = sig - sig.mean(axis=-1, keepdims=True)
    spec = rfft(s * _HANN_5S, axis=-1)
    psd = (np.abs(spec) ** 2).astype(np.float32)  # (N, C, 321)

    # 9 narrow relative log-power bands (strictly gain-invariant)
    total = np.sum(psd[:, :, _TOTAL_MASK], axis=-1, keepdims=True) + _EPS
    rel_bands = np.stack(
        [np.log((np.sum(psd[:, :, m], axis=-1) + _EPS) / total[..., 0] + 1e-6) for m in _NARROW_MASKS],
        axis=-1,
    )  # (N, C, 9)

    # Key clinical ratios (gain-invariant)
    p_d = np.sum(psd[:, :, _DELTA_MASK], axis=-1) + _EPS
    p_t = np.sum(psd[:, :, _THETA_MASK], axis=-1) + _EPS
    p_a = np.sum(psd[:, :, _ALPHA_MASK], axis=-1) + _EPS
    p_b = np.sum(psd[:, :, _BETA_MASK], axis=-1) + _EPS
    p_slow = np.sum(psd[:, :, _SLOW_MASK], axis=-1) + _EPS
    p_wide = np.sum(psd[:, :, _WIDE_MASK], axis=-1) + _EPS
    ratios = np.stack([
        np.log(p_d / p_a + 1e-6),          # DAR
        np.log(p_t / p_a + 1e-6),          # TAR
        np.log((p_d + p_t) / (p_a + p_b) + 1e-6),  # DTABR
        p_slow / p_wide,                   # slow_ratio in [0, 1]
    ], axis=-1)  # (N, C, 4)

    # PDR / IAPF (center-of-gravity & spectral peak in 5.5..13.5 Hz)
    pdr_psd = psd[:, :, _PDR_MASK] + _EPS
    pdr_cog = np.sum(pdr_psd * _PDR_FREQS, axis=-1) / np.sum(pdr_psd, axis=-1)  # (N, C)
    pdr_peak = _PDR_FREQS[np.argmax(pdr_psd, axis=-1)]  # (N, C)

    # 1/f aperiodic slope & intercept-removed alpha prominence (strictly gain-invariant)
    log_ap = np.log10(psd[:, :, _APERIODIC_MASK] + _EPS)  # (N, C, K)
    log_ap_mean = log_ap.mean(axis=-1, keepdims=True)
    slope = -np.sum((log_ap - log_ap_mean) * _LOG_AP_FC, axis=-1) / _LOG_AP_DEN  # (N, C) positive exponent
    # Predicted log10 power at alpha center (~10 Hz)
    pred_alpha = log_ap_mean[..., 0] - slope * (np.log10(10.0) - _LOG_AP_F.mean())
    alpha_obs = np.log10(np.mean(psd[:, :, _ALPHA_MASK], axis=-1) + _EPS)
    alpha_prom = alpha_obs - pred_alpha  # (N, C) gain-invariant!

    # Shannon spectral entropy (normalized [0, 1])
    ep = psd[:, :, _ENTROPY_MASK] + _EPS
    ep = ep / np.sum(ep, axis=-1, keepdims=True)
    entropy = -np.sum(ep * np.log(ep + _EPS), axis=-1) / np.log(ep.shape[-1])

    return rel_bands, ratios, pdr_cog, pdr_peak, slope, alpha_prom, entropy


def _morph_block(sig: np.ndarray) -> np.ndarray:
    """Gain-invariant temporal morphology & transient spike features for sig of shape (N, C, 640)."""
    s = sig - sig.mean(axis=-1, keepdims=True)
    rms = np.sqrt(np.mean(s * s, axis=-1) + _EPS)  # (N, C)
    z = s / rms[:, :, None]

    # Hjorth mobility & complexity (strictly gain-invariant)
    d1 = np.diff(z, axis=-1)
    d2 = np.diff(d1, axis=-1)
    var0 = np.mean(z * z, axis=-1) + _EPS
    var1 = np.mean(d1 * d1, axis=-1) + _EPS
    var2 = np.mean(d2 * d2, axis=-1) + _EPS
    mobility = np.sqrt(var1 / var0)
    complexity = np.sqrt(var2 / var1) / (mobility + _EPS)

    # Line length / RMS, kurtosis, crest factor, zero-crossing rate
    line_len = np.mean(np.abs(d1), axis=-1)
    kurt = np.log1p(np.clip(np.mean(z**4, axis=-1), 0.0, 200.0))
    crest = np.log1p(np.clip(np.max(np.abs(z), axis=-1), 0.0, 50.0))
    zcr = np.mean(np.diff(np.signbit(z), axis=-1), axis=-1).astype(np.float32)

    # Sub-window 1-second burstiness: max_1s / median_1s (captures <1s spikes!)
    sub = z.reshape(z.shape[0], z.shape[1], 5, FS)
    sub_rms = np.sqrt(np.mean(sub * sub, axis=-1) + _EPS)
    sub_max_med = np.log1p(np.max(sub_rms, axis=-1) / (np.median(sub_rms, axis=-1) + 1e-4))
    sub_ll = np.mean(np.abs(np.diff(sub, axis=-1)), axis=-1)
    sub_ll_ratio = np.log1p(np.max(sub_ll, axis=-1) / (np.median(sub_ll, axis=-1) + 1e-4))

    return np.stack([mobility, complexity, line_len, kurt, crest, zcr, sub_max_med, sub_ll_ratio], axis=-1).astype(np.float32)


def _connectivity_block(x_med: np.ndarray) -> np.ndarray:
    """Reference-robust, mirror-invariant imaginary coherence & wPLI (5 bands x 8 symmetric slots = 80)."""
    # Split 5s into 5 x 1s windows -> (N, 8, 5, 128)
    n = x_med.shape[0]
    w = x_med.reshape(n, 8, 5, FS)
    w = w - w.mean(axis=-1, keepdims=True)
    f = rfft(w * _HANN_1S, axis=-1)  # (N, 8, 5, 65)
    s_i = f[:, _CONN_I, :, :]        # (N, 8_pairs, 5, 65)
    s_j = f[:, _CONN_J, :, :]
    cross = s_i * np.conj(s_j)
    im_cross = np.imag(cross)
    pi = np.abs(s_i) ** 2
    pj = np.abs(s_j) ** 2

    def _sym_conn(arr: np.ndarray) -> np.ndarray:
        # First 4 pairs are transverse L-R (already mirror-invariant).
        # Last 4 pairs are longitudinal mirror pairs: (4,5) = (FP1-O1, FP2-O2), (6,7) = (F7-T5, F8-T6).
        t_part = arr[:, :4]
        l_part = arr[:, [4, 6]]
        r_part = arr[:, [5, 7]]
        return np.concatenate([t_part, 0.5 * (l_part + r_part), np.abs(l_part - r_part)], axis=-1)

    feats = []
    for mask in _CONN_MASKS:
        ci = np.mean(im_cross[:, :, :, mask], axis=(2, 3))
        p_ii = np.mean(pi[:, :, :, mask], axis=(2, 3))
        p_jj = np.mean(pj[:, :, :, mask], axis=(2, 3))
        im_coh = np.clip(np.abs(ci) / (np.sqrt(p_ii * p_jj) + _EPS), 0.0, 1.0)

        # wPLI = |E[Im(S_ij)]| / E[|Im(S_ij)|]
        im_band = im_cross[:, :, :, mask].reshape(n, len(CONN_PAIRS), -1)
        wpli = np.clip(np.abs(np.mean(im_band, axis=-1)) / (np.mean(np.abs(im_band), axis=-1) + _EPS), 0.0, 1.0)
        feats.append(_sym_conn(im_coh))
        feats.append(_sym_conn(wpli))
    return np.concatenate(feats, axis=-1).astype(np.float32)  # (N, 80)


def extract_features_5s(x_raw_8: np.ndarray, valid_mask: np.ndarray | None = None) -> np.ndarray:
    """Extract compact, gain-invariant, reference-invariant feature vector per 5s segment.

    x_raw_8: (N, 8, 640) in HB44 order (FP1,FP2,F7,F8,T5,T6,O1,O2), float32/float16.
    Returns: (N, F) float32 with zero NaN/Inf.
    """
    x = np.asarray(x_raw_8, dtype=np.float32)
    x_med = median_ref_hb44(x, valid_mask)
    x_clean = causal_eog_suppress(x_med)

    # 14 reference-invariant anatomical bipolar derivations on EOG-suppressed signal
    bip = np.einsum("pc,nct->npt", BIPOLAR_MAT, x_clean)  # (N, 14, 640)

    # Spectral summaries on 14 bipolar pairs (100% ref-invariant & gain-invariant)
    b_rel, b_rat, b_cog, b_peak, b_slope, b_aprom, b_ent = _spectral_block(bip)
    b_morph = _morph_block(bip)

    # Compact spectral summaries on 8 median-ref EOG-suppressed channels (for L-R symmetry & AP gradient)
    c_rel, c_rat, c_cog, c_peak, c_slope, c_aprom, c_ent = _spectral_block(x_clean)

    # Exact L<->R absolute asymmetry (mirror-invariant!)
    # Channel-pair relative power asymmetry (4 pairs x 9 bands = 36)
    ch_rel_asym = np.abs(c_rel[:, _CH_L, :] - c_rel[:, _CH_R, :]).reshape(len(x), -1)
    ch_rat_asym = np.abs(c_rat[:, _CH_L, :] - c_rat[:, _CH_R, :]).reshape(len(x), -1)  # 16
    # Mirror-symmetric mean across L & R pairs (4 pairs x 4 ratios = 16)
    ch_rat_mean = (0.5 * (c_rat[:, _CH_L, :] + c_rat[:, _CH_R, :])).reshape(len(x), -1)
    ch_pdr_asym = np.abs(c_cog[:, _CH_L] - c_cog[:, _CH_R])  # 4
    ch_pdr_mean = 0.5 * (c_cog[:, _CH_L] + c_cog[:, _CH_R])  # 4
    ch_aprom_mean = 0.5 * (c_aprom[:, _CH_L] + c_aprom[:, _CH_R])  # 4
    ch_slope_mean = 0.5 * (c_slope[:, _CH_L] + c_slope[:, _CH_R])  # 4
    ch_ent_mean = 0.5 * (c_ent[:, _CH_L] + c_ent[:, _CH_R])        # 4

    # Log-RMS asymmetry across L-R pairs (strictly gain-invariant!)
    c_rms = np.sqrt(np.mean(x_clean**2, axis=-1) + _EPS)
    log_rms = np.log(c_rms + 1e-6)
    rms_asym = np.abs(log_rms[:, _CH_L] - log_rms[:, _CH_R])  # 4
    # Front-to-back log-RMS ratio (strictly gain-invariant!)
    front_rms = 0.5 * (log_rms[:, 0] + log_rms[:, 1])
    ant_t_rms = 0.5 * (log_rms[:, 2] + log_rms[:, 3])
    post_t_rms = 0.5 * (log_rms[:, 4] + log_rms[:, 5])
    occ_rms = 0.5 * (log_rms[:, 6] + log_rms[:, 7])
    ap_rms_grads = np.stack([front_rms - occ_rms, ant_t_rms - post_t_rms, front_rms - post_t_rms], axis=-1)  # 3

    # Bipolar mirror-invariant summaries:
    # 4 transverse pairs (0..3) are already L-R differences -> mirror-invariant directly
    # Local L/R (4,6 vs 5,7), Long L/R (8,10 vs 9,11), Diag (12 vs 13) -> mean + |diff|
    bp_l = np.array([4, 6, 8, 10, 12])
    bp_r = np.array([5, 7, 9, 11, 13])

    def sym_bp(arr: np.ndarray) -> np.ndarray:
        # arr: (N, 14, ...)
        flat = arr.reshape(len(x), 14, -1)
        t_part = flat[:, :4, :].reshape(len(x), -1)
        m_part = (0.5 * (flat[:, bp_l, :] + flat[:, bp_r, :])).reshape(len(x), -1)
        d_part = np.abs(flat[:, bp_l, :] - flat[:, bp_r, :]).reshape(len(x), -1)
        return np.concatenate([t_part, m_part, d_part], axis=-1)

    bp_rel_sym = sym_bp(b_rel)       # 14 * 9 = 126
    bp_rat_sym = sym_bp(b_rat)       # 14 * 4 = 56
    bp_cog_sym = sym_bp(b_cog)       # 14
    bp_peak_sym = sym_bp(b_peak)     # 14
    bp_slope_sym = sym_bp(b_slope)   # 14
    bp_aprom_sym = sym_bp(b_aprom)   # 14
    bp_ent_sym = sym_bp(b_ent)       # 14
    # Compact morphology (mean & |diff| on transverse + local + longitudinal)
    bp_morph_sym = sym_bp(b_morph[:, :, [0, 1, 2, 3, 6, 7]])  # 14 * 6 = 84

    # Phase connectivity (80)
    conn = _connectivity_block(x_clean)

    # Concatenate -> total 491? Let's keep exact deterministic count & sanitize
    feat = np.concatenate([
        ch_rel_asym, ch_rat_asym, ch_rat_mean,
        ch_pdr_asym, ch_pdr_mean, ch_aprom_mean, ch_slope_mean, ch_ent_mean,
        rms_asym, ap_rms_grads,
        bp_rel_sym, bp_rat_sym, bp_cog_sym, bp_peak_sym,
        bp_slope_sym, bp_aprom_sym, bp_ent_sym, bp_morph_sym,
        conn,
    ], axis=-1).astype(np.float32)
    return np.nan_to_num(feat, nan=0.0, posinf=0.0, neginf=0.0)
