"""Shared quality checks for the service and the offline signal replay."""
from typing import Any
import numpy as np
from scipy.signal import butter, sosfilt

STATE_GREEN = "NO_ABNORMALITY_DETECTED"
STATE_YELLOW = "POOR_SIGNAL"
STATE_RED = "EEG_REVIEW_NEEDED"
STATE_NO_MODEL = "NO_MODEL"

class ThreeStateHardwareGate:
    """Hardened 3-state quality, pairwise/group bridging & low-gain attenuation gate."""

    def __init__(
        self,
        min_rms_uv: float = 0.45,
        min_array_median_rms_uv: float = 1.35,
        max_rms_uv: float = 250.0,
        rail_uv: float = 3265.0,
        ads_rail_uv: float = 180000.0,
        bridge_corr_thr: float = 0.975,
        pairwise_bridge_corr_thr: float = 0.985,
        bridge_diff_std_uv: float = 0.8,
        min_usable_channels: int = 6,
    ) -> None:
        self.min_rms_uv = min_rms_uv
        self.min_array_median_rms_uv = min_array_median_rms_uv
        self.max_rms_uv = max_rms_uv
        self.rail_uv = rail_uv
        self.ads_rail_uv = ads_rail_uv
        self.bridge_corr_thr = bridge_corr_thr
        self.pairwise_bridge_corr_thr = pairwise_bridge_corr_thr
        self.bridge_diff_std_uv = bridge_diff_std_uv
        self.min_usable_channels = min_usable_channels
        self.sos_qc_128 = butter(3, (1.0, 35.0), btype="bandpass", fs=128.0, output="sos")

    def inspect_signal(self, x_128: np.ndarray, raw_250: np.ndarray | None = None) -> dict[str, Any]:
        """Inspect `(n_samples, 8)` @ 128 Hz (and optional raw 250 Hz for BLE/ADC rail check)."""
        n = len(x_128)
        if n < 128:
            return {
                "quality_ok": False,
                "n_usable_channels": 0,
                "n_independent_usable_channels": 0,
                "valid_channels": [],
                "invalid_channels": [f"CH{i+1}" for i in range(8)],
                "bridged_pairs": [],
                "array_median_rms_uv": 0.0,
                "frontal_min_corr": 0.0,
                "frontal_diff12_std_uv": 0.0,
                "posterior_min_corr": 0.0,
                "bridging_fault": False,
                "low_amplitude_fault": False,
                "reasons": ["INSUFFICIENT_SIGNAL_LENGTH"],
            }
        n_sec = n // 128
        seg = x_128[: n_sec * 128].reshape(n_sec, 128, 8)
        ch_rms = np.sqrt(np.mean(seg ** 2, axis=1))
        ch_ptp = np.ptp(seg, axis=1)
        med_rms_per_ch = np.median(ch_rms, axis=0)

        if raw_250 is not None and len(raw_250) >= 250:
            raw_n = (len(raw_250) // 250) * 250
            r_arr = np.asarray(raw_250[:raw_n], dtype=np.float64)
            diff_abs = np.vstack([np.zeros((1, 8)), np.abs(np.diff(r_arr, axis=0))])
            # Catch BOTH legacy int16 BLE clip (±3270 uV flat) AND full-scale ADS1299 saturation (±180..187.5 mV flat)
            is_legacy_ble_clip = (np.abs(np.abs(r_arr) - self.rail_uv) <= 5.0) & (diff_abs <= 1e-3)
            is_ads_fullscale_clip = (np.abs(r_arr) >= self.ads_rail_uv) & (diff_abs <= 1e-3)
            is_flat_clip = is_legacy_ble_clip | is_ads_fullscale_clip
            rail_frac = np.mean(is_flat_clip, axis=0)
            step_jump = np.max(np.abs(np.diff(r_arr, axis=0)), axis=0) >= 5000.0
        else:
            rail_frac = np.zeros(8, dtype=np.float64)
            step_jump = np.zeros(8, dtype=bool)

        non_dead = (med_rms_per_ch > 0.05) & (np.median(ch_ptp, axis=0) > 0.15) & np.isfinite(x_128).all(axis=0)
        array_med_rms = float(np.median(med_rms_per_ch[non_dead])) if non_dead.any() else 0.0
        low_amp_fault = bool(int(non_dead.sum()) >= self.min_usable_channels and array_med_rms < self.min_array_median_rms_uv)

        ch_valid = (
            (med_rms_per_ch >= self.min_rms_uv)
            & (med_rms_per_ch <= self.max_rms_uv)
            & (np.median(ch_ptp, axis=0) > 1.0)
            & (rail_frac < 0.01)
            & ~step_jump
            & np.isfinite(x_128).all(axis=0)
        )
        n_usable_raw = int(ch_valid.sum())

        bp = sosfilt(self.sos_qc_128, x_128 - x_128[:1], axis=0)
        skip = min(256, len(bp) // 4)
        bp_mid = bp[skip:] if len(bp) > skip + 64 else bp
        sds = np.std(bp_mid, axis=0)
        safe_corr = np.zeros((8, 8), dtype=np.float64)
        ok_idx = np.flatnonzero(sds > 1e-4)
        if len(ok_idx) >= 2:
            cm = np.corrcoef(bp_mid[:, ok_idx].T)
            for a_i, ia in enumerate(ok_idx):
                for b_i, ib in enumerate(ok_idx):
                    safe_corr[ia, ib] = cm[a_i, b_i]

        def _group_bridge(ch_indices: tuple[int, ...]) -> tuple[bool, float, float]:
            active = [ci for ci in ch_indices if sds[ci] > 1e-4]
            if len(active) < 3:
                return False, 0.0, 0.0
            pair_rs, pair_diffs = [], []
            for ii in range(len(active)):
                for jj in range(ii + 1, len(active)):
                    a, b = active[ii], active[jj]
                    pair_rs.append(float(safe_corr[a, b]))
                    pair_diffs.append(float(np.std(bp_mid[:, a] - bp_mid[:, b])))
            high_cnt = sum(r > self.bridge_corr_thr for r in pair_rs)
            thr_cnt = 3 if len(active) >= 4 else 2
            bridged = (high_cnt >= thr_cnt) and (min(pair_diffs) < self.bridge_diff_std_uv)
            return bridged, float(min(pair_rs)), float(min(pair_diffs))

        frontal_bridging, f_min_r, f_min_diff = _group_bridge((0, 1, 2, 3))
        posterior_bridging, p_min_r, _ = _group_bridge((4, 5, 6, 7))

        # Pairwise 2-channel sweat/short bridge check across ALL 28 active pairs!
        # Also mark duplicate slave channels inside any triggered group bridge using the matching 0.975 / 0.8 uV threshold
        bridged_pairs: list[str] = []
        bridged_dup_slave = np.zeros(8, dtype=bool)
        for a in range(8):
            if sds[a] <= 1e-4:
                continue
            for b in range(a + 1, 8):
                if sds[b] <= 1e-4:
                    continue
                r_ab = float(safe_corr[a, b])
                d_ab = float(np.std(bp_mid[:, a] - bp_mid[:, b]))
                dyn_diff_thr = max(self.bridge_diff_std_uv, 0.14 * min(float(sds[a]), float(sds[b])))
                same_flagged_group = (frontal_bridging and a in (0, 1, 2, 3) and b in (0, 1, 2, 3)) or (
                    posterior_bridging and a in (4, 5, 6, 7) and b in (4, 5, 6, 7)
                )
                r_thr = self.bridge_corr_thr if same_flagged_group else self.pairwise_bridge_corr_thr
                d_thr = self.bridge_diff_std_uv if same_flagged_group else dyn_diff_thr
                if r_ab > r_thr and d_ab < d_thr:
                    bridged_pairs.append(f"CH{a+1}-CH{b+1}")
                    bridged_dup_slave[b] = True

        pairwise_bridging = len(bridged_pairs) > 0
        ch_indep_valid = ch_valid & ~bridged_dup_slave
        n_indep_usable = int(ch_indep_valid.sum())

        reasons: list[str] = []
        if frontal_bridging:
            reasons.append("FRONTAL_BRIDGING_OR_REF_FAULT")
        if posterior_bridging:
            reasons.append("POSTERIOR_BRIDGING_OR_REF_FAULT")
        if pairwise_bridging and not (frontal_bridging or posterior_bridging):
            reasons.append("PAIRWISE_ELECTRODE_SWEAT_BRIDGE")
        if low_amp_fault:
            reasons.append("LOW_ARRAY_AMPLITUDE_ATTENUATION")
        if n_usable_raw < self.min_usable_channels:
            reasons.append(f"LOW_USABLE_CHANNELS_{n_usable_raw}_OF_8")
        elif n_indep_usable < self.min_usable_channels:
            reasons.append(f"LOW_INDEPENDENT_CHANNELS_{n_indep_usable}_OF_8")
        rail_clip_fault = bool((rail_frac >= 0.01).any())
        if rail_clip_fault:
            reasons.append("ADC_OR_BLE_RAIL_CLIP")

        any_bridging = frontal_bridging or posterior_bridging or pairwise_bridging
        quality_ok = (
            (n_usable_raw >= self.min_usable_channels)
            and (n_indep_usable >= self.min_usable_channels)
            and not any_bridging
            and not low_amp_fault
            and not rail_clip_fault
        )
        return {
            "quality_ok": quality_ok,
            "n_usable_channels": n_usable_raw if not any_bridging else n_indep_usable,
            "n_independent_usable_channels": n_indep_usable,
            "valid_channels": [f"CH{i+1}" for i in range(8) if ch_indep_valid[i]],
            "invalid_channels": [f"CH{i+1}" for i in range(8) if not ch_indep_valid[i]],
            "bridged_pairs": bridged_pairs,
            "array_median_rms_uv": round(array_med_rms, 4),
            "frontal_min_corr": round(f_min_r, 4),
            "frontal_diff12_std_uv": round(f_min_diff, 4),
            "posterior_min_corr": round(p_min_r, 4),
            "bridging_fault": any_bridging,
            "low_amplitude_fault": low_amp_fault,
            "reasons": reasons,
        }

    def decide_state(self, score_z: float, threshold: float, qc: dict[str, Any], q_art: float = 0.0) -> str:
        """Return canonical AI 1 -> AI 2 3-state string."""
        if not qc["quality_ok"]:
            return STATE_YELLOW
        if q_art > 0.90 and score_z < threshold + 1.0:
            return STATE_YELLOW
        return STATE_RED if score_z >= threshold else STATE_GREEN
