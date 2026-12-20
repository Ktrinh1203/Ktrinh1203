import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Battery,
  BookmarkPlus,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  FileDown,
  FileUp,
  Info,
  Lock,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Stethoscope,
  Wifi,
  X,
} from 'lucide-react';
import { devicesApi, eegDatasetsApi, qeegApi } from '../api/endpoints';
import { errorMessage } from '../api/client';
import type {
  ClinicalCategory,
  DatasetSplit,
  EegDatasetRecord,
  NeuralLabel,
  QeegAnalysisResult,
  QeegBsiPair,
  QeegChannelQuality,
  QeegPsdCurve,
  QeegTopomapNode,
} from '../api/types';
import { useAuth } from '../context/AuthContext';
import { useMode } from '../context/ModeContext';
import { CompactWaveform } from '../components/CompactWaveform';
import { BleFieldSyncCard } from '../components/BleFieldSyncCard';
import {
  PATIENT_MOBILE_SAMPLE_LABELS,
  PatientEegMobileView,
} from '../components/PatientEegMobileView';
import { BottomSheet, EmptyView, PillTabs, Spinner, cn } from '../components/ui';
import { useBleFieldSync } from '../hooks/useBleFieldSync';

type EegSubTab = 'analyze' | 'device' | 'saved';
type ClinicalSectionTab = 'overview' | 'waveform' | 'qeeg' | 'ai' | 'review';
type ChannelQualityStatus = 'GOOD' | 'NOISY' | 'DROPOUT' | 'SATURATED' | 'UNAVAILABLE';
type MetricDetailKey = 'dar' | 'bsi' | 'alphaPeak' | 'psd' | 'tar' | 'wpli' | 'pri';
type TopomapDisplayMode = 'MEASURED_6CH' | 'INTERPOLATED_ESTIMATE';
type TopomapMetricMode = 'DELTA_REL' | 'DAR';

const CLINICAL_SECTION_TABS: ReadonlyArray<{ id: ClinicalSectionTab; label: string }> = [
  { id: 'overview', label: '1. Tổng quan' },
  { id: 'waveform', label: '2. Sóng EEG' },
  { id: 'qeeg', label: '3. QEEG' },
  { id: 'ai', label: '4. Gợi ý AI' },
  { id: 'review', label: '5. Nhận định' },
];

const STANDARD_6_CHANNELS = ['F3', 'F4', 'C3', 'C4', 'O1', 'O2'] as const;

const CHANNEL_ANATOMY_MAP: Record<string, string> = {
  FP1: 'Cực trán trái',
  FP2: 'Cực trán phải',
  F7: 'Trán dưới trái',
  F3: 'Trán trái',
  FZ: 'Trán giữa',
  F4: 'Trán phải',
  F8: 'Trán dưới phải',
  T3: 'Thái dương giữa trái',
  C3: 'Trung tâm trái',
  CZ: 'Đỉnh trung tâm',
  C4: 'Trung tâm phải',
  T4: 'Thái dương giữa phải',
  T5: 'Thái dương sau trái',
  P3: 'Đỉnh trái',
  PZ: 'Đỉnh giữa',
  P4: 'Đỉnh phải',
  T6: 'Thái dương sau phải',
  O1: 'Chẩm trái',
  O2: 'Chẩm phải',
};

const SIMULATED_SAMPLE_ITEMS = [
  {
    id: 'case_healthy_alpha',
    label: 'Nhịp nền Alpha tham chiếu',
    hint: 'Nhịp Alpha vùng chẩm O1/O2 rõ khi nhắm mắt nghỉ ngơi',
  },
  {
    id: 'case_ischemia_lvo',
    label: 'Sóng chậm lệch bán cầu',
    hint: 'Tăng sóng chậm ưu thế một bên kênh đo kèm chênh lệch công suất',
  },
  {
    id: 'case_ich_hemorrhage',
    label: 'Sóng chậm biên độ cao lan tỏa',
    hint: 'Sóng chậm biên độ cao lan tỏa kèm bất đối xứng; cần CT đối chiếu',
  },
  {
    id: 'case_epilepsy_temporal',
    label: 'Hoạt động dạng động kinh (F3–C3)',
    hint: 'Biến động dạng nhọn–sóng chậm trên kênh phía trước–trung tâm',
  },
  {
    id: 'case_sleep_fatigue_n3',
    label: 'Buồn ngủ / Giảm cảnh tỉnh',
    hint: 'Tăng sóng chậm Theta–Delta tương đối đối xứng hai bán cầu',
  },
] as const;

const HARDWARE_SAMPLE_ITEMS = [
  {
    id: 'case_ads1299_hardware',
    label: 'Mẫu ADS1299 500 Hz',
    hint: 'Mẫu tệp 6 kênh hệ 10–20 rút gọn (F3, F4, C3, C4, O1, O2)',
  },
] as const;

const SAMPLE_LABEL_BY_ID: Record<string, string> = Object.fromEntries([
  ...SIMULATED_SAMPLE_ITEMS.map((item) => [item.id, item.label]),
  ...HARDWARE_SAMPLE_ITEMS.map((item) => [item.id, item.label]),
]);

const METRIC_INFO_DETAILS: Record<
  MetricDetailKey,
  {
    fullName: string;
    definition: string;
    formula: string;
    unit: string;
    channelsAndWindow: string;
    evidenceAndLimits: string;
  }
> = {
  dar: {
    fullName: 'Delta/Alpha Ratio (Tỷ số công suất Delta trên Alpha)',
    definition:
      'Tỷ số giữa công suất phổ dải sóng chậm Delta (0.5–4 Hz) và dải Alpha (8–13 Hz), phản ánh mức độ chậm hóa nền điện não.',
    formula: 'DAR = (1 / N) · Σ (P_delta,c / P_alpha,c) với N kênh hợp lệ',
    unit: 'Tỷ số không thứ nguyên (dimensionless ratio)',
    channelsAndWindow: 'Kênh F3, F4, C3, C4, O1, O2 · Cửa sổ phân tích đã cắt 0.5 s biên',
    evidenceAndLimits:
      'Dẫn chứng: Finnigan et al. (2016, Clin Neurophysiol) khảo sát ngưỡng DAR > 3.7 trên 19 kênh trong thiếu máu não cấp. Giới hạn: Chưa chuẩn hóa lâm sàng cho hệ 6 kênh NeuroLink; tăng DAR cũng gặp trong buồn ngủ, sóng chậm dạng động kinh, hoặc nhiễu chớp mắt / chuyển động.',
  },
  bsi: {
    fullName: 'Brain Symmetry Index (Chỉ số bất đối xứng hai bán cầu)',
    definition:
      'Đo mức độ chênh lệch công suất phổ giữa các cặp điện cực đối xứng hai bán cầu trên dải tần khảo sát.',
    formula: 'BSI = (1 / M) · Σ | (R(f) − L(f)) / (R(f) + L(f)) | (cặp F3–F4, C3–C4, O1–O2)',
    unit: 'Khoảng [0, 1] (0 = đối xứng hoàn toàn, 1 = bất đối xứng cực đại)',
    channelsAndWindow: '3 cặp đối xứng: F3–F4, C3–C4, O1–O2 · Dải 1–25 Hz (pdBSI) / toàn dải',
    evidenceAndLimits:
      'Dẫn chứng: van Putten & Tavy (2004, Stroke); Sheorajpanday et al. (2009) trên hệ 19 kênh. Giới hạn: Nhạy cảm với nhiễu cơ EMG một bên hoặc lệch tiếp xúc điện cực; BSI thấp (đối xứng) KHÔNG loại trừ đột quỵ tuần hoàn sau, ổ khuyết hoặc tổn thương hai bên.',
  },
  alphaPeak: {
    fullName: 'Alpha Peak Frequency (Tần số Đỉnh Alpha chẩm)',
    definition:
      'Tần số có mật độ công suất cực đại trong dải Alpha (8–13 Hz) đo tại vùng chẩm O1, O2.',
    formula: 'f_peak = argmax_{f ∈ [8, 13] Hz} PSD_{O1,O2}(f)',
    unit: 'Hz (Chuẩn người trưởng thành tỉnh táo nhắm mắt: ~8.5–12.0 Hz)',
    channelsAndWindow: 'Kênh O1, O2 · Điều kiện chuẩn: nhắm mắt nghỉ ngơi tỉnh táo',
    evidenceAndLimits:
      'Giới hạn: Mở mắt gây ức chế (blocking) nhịp Alpha. Khi tỷ trọng Alpha < 20% hoặc Delta > 50%, đỉnh Alpha có thể bị lấn át bởi sóng chậm hoặc chỉ phản ánh dao động nhiễu nền.',
  },
  psd: {
    fullName: 'Power Spectral Density (Phổ mật độ công suất Welch)',
    definition:
      'Phân bố năng lượng tín hiệu điện não theo tần số (µV²/Hz) và tỷ trọng phần trăm từng dải sóng.',
    formula: 'P_rel(band) = ∫_band PSD(f) df / ∫_{0.5}^{30 Hz} PSD(f) df × 100%',
    unit: 'Đường cong: µV²/Hz · Thanh tỷ trọng: % chuẩn hóa 100% trên 0.5–30 Hz',
    channelsAndWindow: '6 kênh đo · Dải chuẩn hóa 0.5–30 Hz (Gamma 30–45 Hz tách riêng)',
    evidenceAndLimits:
      'Giới hạn: Dải Gamma (30–45 Hz) tách khỏi mẫu số 100% để tránh nhiễu cơ (EMG) làm biến dạng tỷ trọng Delta–Beta. Biên độ tuyệt đối phụ thuộc trở kháng tiếp xúc và cấu hình lọc.',
  },
  tar: {
    fullName: 'Theta/Alpha Ratio (Tỷ số công suất Theta trên Alpha)',
    definition:
      'Tỷ số năng lượng dải Theta (4–8 Hz) trên dải Alpha (8–13 Hz), thường tăng khi giảm cảnh tỉnh hoặc buồn ngủ.',
    formula: 'TAR = P_theta(4–8 Hz) / P_alpha(8–13 Hz)',
    unit: 'Tỷ số không thứ nguyên',
    channelsAndWindow: 'Kênh F3, F4, C3, C4, O1, O2 · Cửa sổ đã cắt biên 0.5 s',
    evidenceAndLimits:
      'Giới hạn: Thay đổi mạnh theo trạng thái mở/nhắm mắt, tuổi tác và thuốc an thần; không đặc hiệu cho một bệnh lý đơn lẻ.',
  },
  wpli: {
    fullName: 'Weighted Phase Lag Index (Chỉ số trễ pha có trọng số)',
    definition:
      'Đo đồng bộ pha giữa các cặp kênh không phụ thuộc dẫn truyền thể tích tức thời (zero-lag), dựa trên phần ảo của phổ chéo.',
    formula: 'wPLI = |E{Im(S_xy)}| / E{|Im(S_xy)|} (Vinck et al., 2011, NeuroImage)',
    unit: 'Khoảng [0, 1] (0 = không đồng bộ pha lệch pha 0/π, 1 = khóa pha nhất quán)',
    channelsAndWindow: 'Các cặp kênh đo trong cấu hình 6 kênh · Cửa sổ ngắn hiện tại',
    evidenceAndLimits:
      'Giới hạn nghiêm trọng: wPLI bị thiên lệch (finite-sample bias) trên đoạn ghi ngắn (< 10–20 s) và mật độ điện cực thưa (6 kênh không đủ phân giải mạng lưới toàn vỏ não như 32–64 kênh).',
  },
  pri: {
    fullName: 'Power Ratio Index (Chỉ số tỷ số công suất chậm/nhanh)',
    definition:
      'Tỷ số giữa tổng công suất hai dải chậm (Delta + Theta) trên tổng công suất hai dải nhanh (Alpha + Beta).',
    formula: 'PRI = (P_delta + P_theta) / (P_alpha + P_beta) (Nagata et al., 1989)',
    unit: 'Tỷ số không thứ nguyên',
    channelsAndWindow: '6 kênh đo · Dải 0.5–30 Hz',
    evidenceAndLimits:
      'Giới hạn: Phản ánh chậm hóa điện não không đặc hiệu (gặp trong giảm cảnh tỉnh, chuyển hóa, tổn thương cấu trúc, hoặc nhiễu tần số thấp).',
  },
};

const CLINICAL_CATEGORY_OPTIONS: { value: ClinicalCategory; label: string }[] = [
  { value: 'VASCULAR_STROKE', label: 'Mạch máu não & Bất đối xứng' },
  { value: 'EPILEPSY_ICU', label: 'Động kinh & Hồi sức (ICU)' },
  { value: 'SLEEP_COGNITIVE', label: 'Giấc ngủ & Nhận thức' },
  { value: 'HARDWARE_BCI', label: 'Phần cứng & Giao diện Não-Máy (BCI)' },
];

const NEURAL_LABEL_OPTIONS: { value: NeuralLabel; label: string }[] = [
  { value: 'CONTROL', label: 'Sinh lý tham chiếu (Control)' },
  { value: 'ISCHEMIC_STROKE', label: 'Sóng chậm khu trú (mẫu mạch máu)' },
  { value: 'HEMORRHAGIC_STROKE', label: 'Sóng chậm biên độ cao / Cần CT' },
  { value: 'EPILEPTIFORM_SLOWING', label: 'Sóng nhọn / Chậm kịch phát' },
  { value: 'COGNITIVE_FATIGUE', label: 'Giảm cảnh tỉnh / Buồn ngủ' },
];

const DATASET_SPLIT_OPTIONS: { value: DatasetSplit; label: string }[] = [
  { value: 'TRAIN', label: 'Tập huấn luyện' },
  { value: 'VALIDATION', label: 'Tập kiểm định' },
  { value: 'TEST', label: 'Tập kiểm thử' },
  { value: 'EXTERNAL_HOLDOUT', label: 'Tập đối chứng độc lập' },
];

interface ClinicalChannelQualityView {
  channel: string;
  isRecorded: boolean;
  status: ChannelQualityStatus;
  rmsUv: number | null;
  ptpUv: number | null;
  noteVi: string;
}

interface WaveformAnnotationItem {
  id: string;
  startSec: number;
  endSec: number;
  kind: 'ABNORMAL' | 'ARTIFACT' | 'PHYSICIAN';
  channels?: string[];
  label: string;
  source: 'system' | 'physician';
}

interface PhysicianReviewState {
  backgroundAndFindings: string;
  artifactAndTechnicalLimits: string;
  conclusionAndPlan: string;
  lastKnownWellText: string;
  confirmedAt: string | null;
  confirmedByName: string | null;
  confirmedByUsername: string | null;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeNarrative(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(/CM\s*\[\s*2\s*,\s*1\s*\]\s*=\s*0/gi, 'tiêu chuẩn đối chiếu an toàn')
    .replace(/NGUY CƠ CAO ĐỘT QUỴ THIẾU MÁU CỤC BỘ\s*\(LVO\)/gi, 'Sóng chậm khu trú & bất đối xứng bán cầu')
    .replace(/ỨNG VIÊN TIÊU SỢI HUYẾT/gi, 'Cần bác sĩ đối chiếu lâm sàng & CT sọ não')
    .replace(/MIỄN NHIỄM GIẢ ĐỘT QUỴ/gi, 'Không ghi nhận lệch bán cầu rõ trên 6 kênh')
    .replace(/Ngủ sâu N3/gi, 'Tăng sóng chậm đối xứng (giảm cảnh tỉnh)')
    .replace(/Ngủ N3/gi, 'Giảm cảnh tỉnh')
    .replace(/LVO Trái/gi, 'Sóng chậm lệch bán cầu')
    .replace(/ICH\s*·\s*Khóa tPA/gi, 'Sóng chậm biên độ cao lan tỏa')
    .replace(/Chống chỉ định tPA/gi, 'Cần bác sĩ đối chiếu CT')
    .replace(/Cửa sổ tPA:\s*180\s*phút/gi, 'Cửa sổ xử trí do bác sĩ đánh giá')
    .replace(/thùy thái dương/gi, 'kênh F3–C3')
    .replace(/Thùy Thái dương/gi, 'kênh F3–C3')
    .trim();
}

function formatRatio(val: number): string {
  if (!Number.isFinite(val)) return '--';
  if (val >= 1000) return '>999';
  if (val >= 100) return val.toFixed(0);
  return val.toFixed(2);
}

function getChannelStatusMeta(status: ChannelQualityStatus): {
  label: string;
  dotColor: string;
  chipCls: string;
  textCls: string;
} {
  switch (status) {
    case 'GOOD':
      return {
        label: 'Hợp lệ',
        dotColor: '#16A34A',
        chipCls: 'border-[#BBF7D0] bg-[#ECFDF3] text-[#15803D]',
        textCls: 'text-[#15803D]',
      };
    case 'NOISY':
      return {
        label: 'Nhiễu',
        dotColor: '#D97706',
        chipCls: 'border-amber-200 bg-amber-50 text-amber-800',
        textCls: 'text-amber-700',
      };
    case 'DROPOUT':
      return {
        label: 'Mất tín hiệu',
        dotColor: '#DC2626',
        chipCls: 'border-red-200 bg-red-50 text-red-700',
        textCls: 'text-red-700',
      };
    case 'SATURATED':
      return {
        label: 'Bão hòa',
        dotColor: '#B91C1C',
        chipCls: 'border-red-200 bg-red-50 text-red-800',
        textCls: 'text-red-800',
      };
    case 'UNAVAILABLE':
    default:
      return {
        label: 'Không đo',
        dotColor: '#94A3B8',
        chipCls: 'border-slate-200 bg-slate-50 text-slate-600',
        textCls: 'text-slate-500',
      };
  }
}

function computeFallbackChannelQuality(
  analysis: QeegAnalysisResult,
  recordedChannels: string[],
  notch50Hz: boolean,
): {
  channels: ClinicalChannelQualityView[];
  hasLineNoiseWarning: boolean;
  hasEmgWarning: boolean;
  hasLowFreqArtifactWarning: boolean;
} {
  let hasLineNoiseWarning = false;
  let hasEmgWarning = false;
  let hasLowFreqArtifactWarning = false;

  const channels: ClinicalChannelQualityView[] = STANDARD_6_CHANNELS.map((ch) => {
    const provided: QeegChannelQuality | undefined = analysis.signalQuality?.channels?.find(
      (item) => item.channel.toUpperCase() === ch,
    );
    if (provided) {
      if (provided.lineNoiseRatio > 0.25) hasLineNoiseWarning = true;
      if (provided.emgRatio > 0.3) hasEmgWarning = true;
      if (provided.lowFreqDriftRatio > 0.35 || provided.ptpUv > 220) {
        hasLowFreqArtifactWarning = true;
      }
      return {
        channel: provided.channel,
        isRecorded: provided.isRecorded,
        status: provided.status,
        rmsUv: provided.rmsUv,
        ptpUv: provided.ptpUv,
        noteVi: getChannelStatusMeta(provided.status).label,
      };
    }

    if (!recordedChannels.includes(ch)) {
      return {
        channel: ch,
        isRecorded: false,
        status: 'UNAVAILABLE',
        rmsUv: null,
        ptpUv: null,
        noteVi: 'Không đo',
      };
    }

    const filteredSeries = analysis.waveforms.filtered[ch] ?? [];
    const rawSeries = analysis.waveforms.raw?.[ch] ?? [];
    if (filteredSeries.length < 4) {
      return {
        channel: ch,
        isRecorded: true,
        status: 'DROPOUT',
        rmsUv: 0,
        ptpUv: 0,
        noteVi: 'Mất tín hiệu',
      };
    }

    let minV = Infinity;
    let maxV = -Infinity;
    let sqSum = 0;
    let diffSq = 0;
    for (let i = 0; i < filteredSeries.length; i++) {
      const v = filteredSeries[i]!;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
      sqSum += v * v;
      if (i > 0) {
        const d = v - filteredSeries[i - 1]!;
        diffSq += d * d;
      }
    }
    const rmsUv = Math.sqrt(sqSum / filteredSeries.length);
    const ptpUv = maxV - minV;

    let rawDiffRms = 0;
    if (rawSeries.length === filteredSeries.length && rawSeries.length > 0) {
      let rawDiffSq = 0;
      for (let i = 0; i < rawSeries.length; i++) {
        const d = rawSeries[i]! - filteredSeries[i]!;
        rawDiffSq += d * d;
      }
      rawDiffRms = Math.sqrt(rawDiffSq / rawSeries.length);
    }

    const lineRatio = rmsUv > 0.1 ? rawDiffRms / (rmsUv + rawDiffRms) : 0;
    const hfRatio =
      rmsUv > 0.1
        ? Math.sqrt(diffSq / Math.max(1, filteredSeries.length - 1)) / (rmsUv * 1.5)
        : 0;

    if (lineRatio > 0.25 || (!notch50Hz && lineRatio > 0.18)) hasLineNoiseWarning = true;
    if (hfRatio > 0.65) hasEmgWarning = true;
    if (ptpUv > 180) hasLowFreqArtifactWarning = true;

    let status: ChannelQualityStatus = 'GOOD';
    if (rmsUv < 0.4 || ptpUv < 1.2) status = 'DROPOUT';
    else if (ptpUv > 360 || maxV > 240 || minV < -240) status = 'SATURATED';
    else if (lineRatio > 0.38 || hfRatio > 0.72) status = 'NOISY';

    return {
      channel: ch,
      isRecorded: true,
      status,
      rmsUv: Number(rmsUv.toFixed(1)),
      ptpUv: Number(ptpUv.toFixed(1)),
      noteVi: getChannelStatusMeta(status).label,
    };
  });

  return { channels, hasLineNoiseWarning, hasEmgWarning, hasLowFreqArtifactWarning };
}

function buildFallbackPsdCurve(analysis: QeegAnalysisResult): {
  curve: QeegPsdCurve;
  isEstimated: boolean;
} {
  if (
    analysis.psdCurve &&
    analysis.psdCurve.freqsHz.length >= 8 &&
    analysis.psdCurve.meanPowerUv2Hz.length === analysis.psdCurve.freqsHz.length
  ) {
    return { curve: analysis.psdCurve, isEstimated: false };
  }

  const freqsHz: number[] = [];
  const meanPowerUv2Hz: number[] = [];
  const d = Math.max(0.05, analysis.bandPowers.delta);
  const t = Math.max(0.05, analysis.bandPowers.theta);
  const a = Math.max(0.05, analysis.bandPowers.alpha);
  const b = Math.max(0.03, analysis.bandPowers.beta);
  const alphaCenter = Math.max(8.2, Math.min(12.5, analysis.biomarkers.alphaPeakHz || 10.0));

  for (let f = 0.5; f <= 45; f += 0.5) {
    const freq = Number(f.toFixed(1));
    freqsHz.push(freq);
    const oneOverF = (d * 18) / Math.pow(freq + 0.6, 1.45);
    const thetaBump = t * 14 * Math.exp(-Math.pow((freq - 6.0) / 1.8, 2));
    const alphaBump = a * 34 * Math.exp(-Math.pow((freq - alphaCenter) / 1.15, 2));
    const betaBump = b * 8 * Math.exp(-Math.pow((freq - 18.5) / 5.5, 2));
    const gammaTail = 0.25 * Math.exp(-Math.max(0, freq - 30) / 10);
    meanPowerUv2Hz.push(
      Number((oneOverF + thetaBump + alphaBump + betaBump + gammaTail).toFixed(3)),
    );
  }

  return {
    curve: {
      freqsHz,
      meanPowerUv2Hz,
      leftHemispherePowerUv2Hz: [],
      rightHemispherePowerUv2Hz: [],
      gammaRelRatio: 0,
      bandNormalizationBasis: '0.5–30 Hz',
    },
    isEstimated: true,
  };
}

function computeBsiPairs(analysis: QeegAnalysisResult): QeegBsiPair[] {
  if (analysis.bsiPairs && analysis.bsiPairs.length > 0) {
    return analysis.bsiPairs;
  }
  const nodeMap = new Map(analysis.topomap.map((n) => [n.name.toUpperCase(), n]));
  return [
    ['F3', 'F4'],
    ['C3', 'C4'],
    ['O1', 'O2'],
  ].map(([l, r]) => {
    const ln = nodeMap.get(l!);
    const rn = nodeMap.get(r!);
    if (ln && rn && ln.dar + rn.dar > 0) {
      const val = Math.abs(rn.dar - ln.dar) / (rn.dar + ln.dar);
      const side: QeegBsiPair['dominantSide'] =
        val < 0.08 ? 'BALANCED' : ln.dar > rn.dar ? 'LEFT' : 'RIGHT';
      return {
        pair: `${l}–${r}`,
        leftChannel: l!,
        rightChannel: r!,
        isAvailable: true,
        bsi: Number(val.toFixed(3)),
        pdBsi1To25Hz: Number(val.toFixed(3)),
        leftPower: Number(ln.dar.toFixed(2)),
        rightPower: Number(rn.dar.toFixed(2)),
        dominantSide: side,
      };
    }
    return {
      pair: `${l}–${r}`,
      leftChannel: l!,
      rightChannel: r!,
      isAvailable: true,
      bsi: Number(analysis.biomarkers.meanBsi.toFixed(3)),
      pdBsi1To25Hz: Number(analysis.biomarkers.meanBsi.toFixed(3)),
      leftPower: 0,
      rightPower: 0,
      dominantSide: 'BALANCED',
    };
  });
}

function formatFilterDescription(
  analysis: QeegAnalysisResult,
  waveformMode: 'filtered' | 'raw',
  notch50Hz: boolean,
): string {
  if (waveformMode === 'raw') {
    return 'Raw (Tín hiệu gốc chưa qua lọc số)';
  }
  const fc = analysis.filterConfig;
  if (fc) {
    const notchLabel = fc.notchHz ? `Notch ${fc.notchHz} Hz` : 'Notch Tắt';
    return `${fc.filterType || 'Butterworth'} ${fc.highpassHz}–${fc.lowpassHz} Hz · ${notchLabel}`;
  }
  return `Bandpass 0.5–45 Hz · Notch ${notch50Hz ? '50 Hz' : 'Tắt'}`;
}

function getCautiousPatternPresentation(
  analysis: QeegAnalysisResult,
  isProfessional: boolean,
  aiSuppressed: boolean,
  channels: ClinicalChannelQualityView[],
): {
  title: string;
  observation: string;
  tone: 'neutral' | 'amber' | 'quality';
  badgeLabel: string;
} {
  if (aiSuppressed) {
    const reasons = analysis.signalQuality?.suppressionReasons ?? [];
    const dropoutChs = channels.filter((c) => c.status === 'DROPOUT').map((c) => c.channel);
    const satChs = channels.filter((c) => c.status === 'SATURATED').map((c) => c.channel);
    const noisyChs = channels.filter((c) => c.status === 'NOISY').map((c) => c.channel);
    const parts: string[] = [];
    if (analysis.signalQuality?.suppressionReasonVi) {
      parts.push(analysis.signalQuality.suppressionReasonVi);
    }
    if (reasons.length > 0) parts.push(reasons.join(' '));
    if (dropoutChs.length > 0) parts.push(`Mất tín hiệu: ${dropoutChs.join(', ')}.`);
    if (satChs.length > 0) parts.push(`Bão hòa biên độ: ${satChs.join(', ')}.`);
    if (noisyChs.length > 0) parts.push(`Nhiễu nặng: ${noisyChs.join(', ')}.`);
    return {
      title: 'Không đủ điều kiện diễn giải EEG — Nhiễu nặng / Mất kênh / Bão hòa',
      observation:
        parts.length > 0
          ? parts.join(' ')
          : 'Tín hiệu không đạt chuẩn kỹ thuật — Đã khóa diễn giải và phân loại tự động.',
      tone: 'quality',
      badgeLabel: 'TÍN HIỆU KHÔNG ĐẠT CHUẨN',
    };
  }

  const label = analysis.classificationLabel;
  if (label === 'CONTROL') {
    return {
      title: isProfessional
        ? 'Hoạt động nền ổn định · Nhịp Alpha vùng chẩm cân đối'
        : 'Tín hiệu nền ổn định và cân đối',
      observation:
        'Không ghi nhận sóng chậm khu trú nổi bật hay bất đối xứng biên độ rõ giữa các cặp kênh đo được.',
      tone: 'neutral',
      badgeLabel: isProfessional ? 'MẪU NỀN THAM CHIẾU' : 'Ổn định',
    };
  }
  if (label === 'COGNITIVE_FATIGUE') {
    return {
      title: isProfessional
        ? 'Mẫu sóng chậm đối xứng (Giảm cảnh tỉnh / Buồn ngủ)'
        : 'Ghi nhận tăng sóng chậm nhẹ hai bên (dạng buồn ngủ / mệt mỏi)',
      observation:
        'Tăng tỷ trọng sóng chậm Theta–Delta tương đối đối xứng trên các kênh đo kèm giảm ưu thế Alpha; không thấy lệch bán cầu rõ.',
      tone: 'amber',
      badgeLabel: 'SÓNG CHẬM ĐỐI XỨNG',
    };
  }
  if (label === 'EPILEPTIFORM_SLOWING') {
    return {
      title: isProfessional
        ? 'Mẫu EEG cần lưu ý — Hoạt động dạng nhọn–sóng chậm trên F3–C3'
        : 'Phát hiện mẫu sóng nhọn–chậm cần bác sĩ xem xét',
      observation:
        'Ghi nhận biến động biên độ dạng nhọn–sóng chậm khu trú trên các kênh đo phía trước–trung tâm (F3–C3); cần bác sĩ đối chiếu lâm sàng và EEG chuẩn 10–20.',
      tone: 'amber',
      badgeLabel: 'DẠNG KỊCH PHÁT',
    };
  }
  if (label === 'HEMORRHAGIC_STROKE') {
    return {
      title: isProfessional
        ? 'Mẫu EEG cần lưu ý — Sóng chậm biên độ cao lan tỏa / lệch bán cầu'
        : 'Phát hiện sóng chậm biên độ cao — Cần bác sĩ đánh giá & chụp CT',
      observation:
        'Sóng chậm Delta biên độ cao kèm bất đối xứng giữa hai bên. Lưu ý: EEG không phân biệt được nhồi máu hay xuất huyết nội sọ khi chưa chụp CT sọ não.',
      tone: 'amber',
      badgeLabel: 'SÓNG CHẬM BIÊN ĐỘ CAO',
    };
  }
  return {
    title: isProfessional
      ? 'Mẫu EEG cần lưu ý — Sóng chậm Delta khu trú & bất đối xứng bán cầu'
      : 'Phát hiện sóng chậm bất đối xứng hai bên — Cần bác sĩ đánh giá',
    observation:
      'Tăng sóng chậm Delta ưu thế một bên kèm chênh lệch công suất giữa các cặp kênh đối xứng; cần đối chiếu bệnh sử, khám thần kinh và chẩn đoán hình ảnh.',
    tone: 'amber',
    badgeLabel: 'SÓNG CHẬM KHU TRÚ',
  };
}

function findSampleIndexForTime(times: number[], targetSec: number): number {
  const n = times.length;
  if (n === 0) return 0;
  if (targetSec <= times[0]!) return 0;
  if (targetSec >= times[n - 1]!) return n - 1;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid]! < targetSec) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(times[lo - 1]! - targetSec) < Math.abs(times[lo]! - targetSec)) {
    return lo - 1;
  }
  return lo;
}

// ---------------------------------------------------------------------------
// Mobile Clinical 6-Lead Waveform Viewer (SVG, Touch Scrub, Calibration, Marks)
// ---------------------------------------------------------------------------

function MobileClinicalWaveform({
  waveforms,
  isProfessional,
  channelQuality,
  annotations,
  selectedInterval,
  onClearInterval,
  svgRef,
}: {
  waveforms: QeegAnalysisResult['waveforms'];
  isProfessional: boolean;
  channelQuality: ClinicalChannelQualityView[];
  annotations: WaveformAnnotationItem[];
  selectedInterval: { startSec: number; endSec: number } | null;
  onClearInterval: () => void;
  svgRef: React.RefObject<SVGSVGElement | null>;
}) {
  const instanceId = useId().replace(/:/g, '');
  const hasRaw = Boolean(waveforms.raw && Object.keys(waveforms.raw).length > 0);
  const [signalMode, setSignalMode] = useState<'filtered' | 'raw'>('filtered');
  const [gainUv, setGainUv] = useState<25 | 50 | 100>(50);
  const [timeScale, setTimeScale] = useState<'ALL' | 5 | 2.5>('ALL');
  const [windowOffsetSec, setWindowOffsetSec] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [scrubIdx, setScrubIdx] = useState<number | null>(null);
  const sweepRef = useRef(0);
  const sweepLineRef = useRef<SVGLineElement | null>(null);
  const draggingRef = useRef(false);
  const internalSvgRef = useRef<SVGSVGElement | null>(null);

  const attachSvgRef = useCallback(
    (el: SVGSVGElement | null) => {
      internalSvgRef.current = el;
      if (svgRef && 'current' in svgRef) {
        (svgRef as React.MutableRefObject<SVGSVGElement | null>).current = el;
      }
    },
    [svgRef],
  );

  useEffect(() => {
    if (!hasRaw && signalMode === 'raw') {
      setSignalMode('filtered');
    }
  }, [hasRaw, signalMode]);

  const channels = useMemo(() => {
    const base = waveforms.channels.length > 0 ? waveforms.channels : [...STANDARD_6_CHANNELS];
    const merged = [...base];
    for (const std of STANDARD_6_CHANNELS) {
      if (!merged.includes(std)) merged.push(std);
    }
    return merged.slice(0, 6);
  }, [waveforms.channels]);

  const times = waveforms.time;
  const nTotal = times.length;
  const baseTimeSec = nTotal > 0 ? (times[0] ?? 0) : 0;
  const endTimeSec = useMemo(() => {
    if (nTotal < 2) return baseTimeSec + 5;
    const last = times[nTotal - 1] ?? baseTimeSec + 5;
    return last > baseTimeSec ? last : baseTimeSec + 5;
  }, [times, nTotal, baseTimeSec]);

  const totalDurationSec = Math.max(0.2, endTimeSec - baseTimeSec);
  const windowDurationSec =
    timeScale === 'ALL' ? totalDurationSec : Math.min(totalDurationSec, timeScale);
  const maxOffsetSec = Math.max(0, totalDurationSec - windowDurationSec);
  const clampedOffsetSec = Math.min(windowOffsetSec, maxOffsetSec);
  const viewStartSec = baseTimeSec + clampedOffsetSec;
  const viewEndSec = Math.min(endTimeSec, viewStartSec + windowDurationSec);

  useEffect(() => {
    if (windowOffsetSec > maxOffsetSec) {
      setWindowOffsetSec(maxOffsetSec);
    }
  }, [maxOffsetSec, windowOffsetSec]);

  // Center window on selectedInterval if zoomed
  useEffect(() => {
    if (!selectedInterval || maxOffsetSec <= 0.05) return;
    const center = (selectedInterval.startSec + selectedInterval.endSec) / 2;
    const desired = Math.max(0, Math.min(maxOffsetSec, center - baseTimeSec - windowDurationSec / 2));
    setWindowOffsetSec(desired);
  }, [selectedInterval, maxOffsetSec, baseTimeSec, windowDurationSec]);

  const activeMap = signalMode === 'raw' && hasRaw ? waveforms.raw! : waveforms.filtered;

  const qualityMap = useMemo(() => {
    const m = new Map<string, ClinicalChannelQualityView>();
    for (const q of channelQuality) {
      m.set(q.channel.toUpperCase(), q);
    }
    return m;
  }, [channelQuality]);

  const width = 420;
  const labelW = 92;
  const rightPad = 12;
  const plotW = width - labelW - rightPad;
  const laneH = 44;
  const topPad = 18;
  const bottomPad = 20;
  const height = topPad + channels.length * laneH + bottomPad;

  useEffect(() => {
    if (!playing || nTotal < 2) return;
    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    let raf = 0;
    let last = performance.now();
    const duration = Math.max(3.5, windowDurationSec);
    const tick = (now: number) => {
      raf = 0;
      if (document.hidden) return;
      const dt = (now - last) / 1000;
      last = now;
      sweepRef.current = (sweepRef.current + dt / duration) % 1;
      const xStr = (labelW + sweepRef.current * plotW).toFixed(2);
      if (sweepLineRef.current) {
        sweepLineRef.current.setAttribute('x1', xStr);
        sweepLineRef.current.setAttribute('x2', xStr);
      }
      raf = requestAnimationFrame(tick);
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        if (raf) {
          cancelAnimationFrame(raf);
          raf = 0;
        }
      } else if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(tick);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    if (!document.hidden) {
      raf = requestAnimationFrame(tick);
    }
    return () => {
      if (raf) cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [playing, nTotal, windowDurationSec, labelW, plotW]);

  const pxPerUv = 17 / gainUv;
  const cal50UvH = Math.min(34, Math.max(9, 50 * pxPerUv));
  const pxPerSec = plotW / Math.max(windowDurationSec, 0.1);
  const calSec = windowDurationSec < 1.0 ? 0.5 : 1.0;
  const calTimeW = Math.min(plotW * 0.28, Math.max(24, calSec * pxPerSec));

  const timeToX = useCallback(
    (t: number) => labelW + ((t - viewStartSec) / Math.max(windowDurationSec, 0.05)) * plotW,
    [labelW, plotW, viewStartSec, windowDurationSec],
  );

  const visibleRange = useMemo(() => {
    if (nTotal < 2) return { startIdx: 0, endIdx: 0 };
    const startIdx = Math.max(0, findSampleIndexForTime(times, viewStartSec) - 1);
    const endIdx = Math.min(nTotal - 1, findSampleIndexForTime(times, viewEndSec) + 1);
    return { startIdx, endIdx };
  }, [times, nTotal, viewStartSec, viewEndSec]);

  const paths = useMemo(() => {
    const { startIdx, endIdx } = visibleRange;
    const count = endIdx - startIdx + 1;
    const step = Math.max(1, Math.floor(count / 240));
    return channels.map((ch, idx) => {
      const q = qualityMap.get(ch.toUpperCase());
      const series = activeMap[ch] ?? [];
      const isRecorded = q ? q.isRecorded && q.status !== 'UNAVAILABLE' : series.length >= 2;
      if (!isRecorded || series.length < 2 || count < 2) return '';
      const cy = topPad + idx * laneH + laneH / 2;
      const cmds: string[] = [];
      for (let i = startIdx; i <= endIdx; i += step) {
        const t = times[i];
        const v = series[i];
        if (t === undefined || v === undefined) continue;
        const x = timeToX(t);
        const clamped = Math.max(-gainUv * 1.15, Math.min(gainUv * 1.15, v));
        const y = cy - clamped * pxPerUv;
        cmds.push(`${cmds.length === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
      }
      if ((endIdx - startIdx) % step !== 0 && endIdx > startIdx) {
        const t = times[endIdx];
        const v = series[endIdx];
        if (t !== undefined && v !== undefined) {
          const x = timeToX(t);
          const clamped = Math.max(-gainUv * 1.15, Math.min(gainUv * 1.15, v));
          const y = cy - clamped * pxPerUv;
          cmds.push(`L${x.toFixed(1)},${y.toFixed(1)}`);
        }
      }
      return cmds.join(' ');
    });
  }, [channels, qualityMap, activeMap, visibleRange, times, timeToX, gainUv, pxPerUv]);

  const activeIdx = useMemo(() => {
    const { startIdx, endIdx } = visibleRange;
    if (scrubIdx !== null) return Math.max(startIdx, Math.min(endIdx, scrubIdx));
    return null;
  }, [scrubIdx, visibleRange]);

  const updateScrub = (clientX: number) => {
    if (!internalSvgRef.current || nTotal < 2) return;
    const rect = internalSvgRef.current.getBoundingClientRect();
    const rx = ((clientX - rect.left) / Math.max(rect.width, 1)) * width;
    const frac = Math.max(0, Math.min(1, (rx - labelW) / plotW));
    const sec = viewStartSec + frac * windowDurationSec;
    setScrubIdx(findSampleIndexForTime(times, sec));
    setPlaying(false);
  };

  const cursorX = activeIdx !== null && times[activeIdx] !== undefined ? timeToX(times[activeIdx]!) : null;
  const activeTimeSec =
    activeIdx !== null && times[activeIdx] !== undefined ? times[activeIdx]!.toFixed(2) : null;

  const gridTicks = useMemo(() => {
    const step = windowDurationSec <= 3 ? 0.5 : windowDurationSec <= 8 ? 1 : 2;
    const first = Math.ceil(viewStartSec / step) * step;
    const ticks: number[] = [];
    for (let t = first; t <= viewEndSec + 0.001; t += step) {
      const r = Number(t.toFixed(2));
      if (r >= viewStartSec - 0.001 && r <= viewEndSec + 0.001) ticks.push(r);
    }
    return ticks;
  }, [viewStartSec, viewEndSec, windowDurationSec]);

  const visibleAnnotations = useMemo(
    () => annotations.filter((a) => a.endSec >= viewStartSec && a.startSec <= viewEndSec),
    [annotations, viewStartSec, viewEndSec],
  );

  const traceStroke =
    signalMode === 'raw' ? '#B45309' : isProfessional ? '#14532D' : '#16A34A';

  return (
    <div className="rounded-2xl border border-[#DCE6DF] bg-white overflow-hidden">
      {/* Row 1: Signal mode + Sweep + Timestamp */}
      <div className="px-3 py-2 bg-[#FAFDFB] border-b border-[#EDF3EF] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          {hasRaw ? (
            <div
              role="group"
              aria-label="Chế độ tín hiệu"
              className="inline-flex rounded-full border border-[#DCE6DF] bg-white p-0.5 text-[11px] font-semibold"
            >
              <button
                type="button"
                aria-pressed={signalMode === 'filtered'}
                onClick={() => setSignalMode('filtered')}
                className={cn(
                  'rounded-full px-2.5 h-8 transition-colors cursor-pointer',
                  signalMode === 'filtered'
                    ? 'bg-[#16A34A] text-white font-bold'
                    : 'text-[#5B6860]',
                )}
              >
                Đã lọc
              </button>
              <button
                type="button"
                aria-pressed={signalMode === 'raw'}
                onClick={() => setSignalMode('raw')}
                className={cn(
                  'rounded-full px-2.5 h-8 transition-colors cursor-pointer',
                  signalMode === 'raw' ? 'bg-amber-600 text-white font-bold' : 'text-[#5B6860]',
                )}
              >
                Tín hiệu gốc
              </button>
            </div>
          ) : (
            <span className="inline-flex items-center rounded-full border border-[#DCE6DF] bg-white px-2.5 h-8 text-[11px] font-semibold text-[#5B6860]">
              Đã lọc
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              setScrubIdx(null);
              setPlaying((p) => !p);
            }}
            aria-label={playing ? 'Tạm dừng' : 'Chạy sóng'}
            className="inline-flex items-center gap-1 rounded-full bg-[#ECFDF3] border border-[#BBF7D0] px-2.5 h-8 text-[11px] font-semibold text-[#15803D] cursor-pointer"
          >
            {playing ? <Pause className="size-3.5" aria-hidden /> : <Play className="size-3.5" aria-hidden />}
            <span>{playing ? 'Dừng' : 'Chạy'}</span>
          </button>
        </div>

        <span className="font-mono text-[11px] font-semibold text-[#5B6860] tabular-nums">
          {activeTimeSec ? `${activeTimeSec}s` : 'Chạm để soi'}
        </span>
      </div>

      {/* Row 2: Gain (25 | 50 | 100 µV) & Time Scale (Toàn đoạn | 5s | 2.5s) */}
      <div className="px-3 py-1.5 border-b border-[#EDF3EF] flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
        <div
          role="group"
          aria-label="Độ nhạy biên độ"
          className="inline-flex items-center rounded-full border border-[#DCE6DF] bg-[#F5FAF7] p-0.5 font-mono font-semibold"
        >
          {([25, 50, 100] as const).map((uv) => (
            <button
              key={uv}
              type="button"
              aria-pressed={gainUv === uv}
              onClick={() => setGainUv(uv)}
              className={cn(
                'rounded-full px-2.5 h-7.5 transition-colors cursor-pointer tabular-nums',
                gainUv === uv ? 'bg-[#14532D] text-white' : 'text-[#5B6860]',
              )}
            >
              {uv === 100 ? '100 µV' : uv}
            </button>
          ))}
        </div>

        <div
          role="group"
          aria-label="Cửa sổ thời gian"
          className="inline-flex items-center rounded-full border border-[#DCE6DF] bg-[#F5FAF7] p-0.5 font-mono font-semibold"
        >
          {(['ALL', 5, 2.5] as const).map((opt) => {
            const disabled = opt !== 'ALL' && totalDurationSec <= opt + 0.05;
            return (
              <button
                key={String(opt)}
                type="button"
                disabled={disabled}
                aria-pressed={timeScale === opt}
                onClick={() => {
                  setTimeScale(opt);
                  if (opt === 'ALL') setWindowOffsetSec(0);
                }}
                className={cn(
                  'rounded-full px-2.5 h-7.5 transition-colors cursor-pointer tabular-nums',
                  disabled && 'opacity-40 cursor-not-allowed',
                  timeScale === opt ? 'bg-[#14532D] text-white' : 'text-[#5B6860]',
                )}
              >
                {opt === 'ALL' ? 'Toàn đoạn' : `${opt}s`}
              </button>
            );
          })}
        </div>
      </div>

      {maxOffsetSec > 0.05 && (
        <div className="px-3 py-1.5 bg-[#FAFDFB] border-b border-[#EDF3EF] flex items-center gap-2 text-[11px]">
          <input
            type="range"
            min={0}
            max={maxOffsetSec}
            step={0.1}
            value={clampedOffsetSec}
            onChange={(e) => setWindowOffsetSec(parseFloat(e.target.value))}
            aria-label="Thanh trượt cửa sổ thời gian EEG"
            className="flex-1 accent-[#16A34A] cursor-pointer"
          />
          <span className="font-mono text-[#374151] tabular-nums shrink-0">
            {viewStartSec.toFixed(1)}–{viewEndSec.toFixed(1)}s
          </span>
        </div>
      )}

      {selectedInterval && (
        <div className="px-3 py-1 bg-[#ECFDF3] border-b border-[#BBF7D0] flex items-center justify-between text-[11px] text-[#15803D]">
          <span className="font-mono font-semibold">
            Đoạn đang soi: {selectedInterval.startSec.toFixed(1)}–{selectedInterval.endSec.toFixed(1)}s
          </span>
          <button
            type="button"
            onClick={onClearInterval}
            className="font-semibold underline cursor-pointer"
          >
            Bỏ chọn
          </button>
        </div>
      )}

      {/* Crisp SVG 6-Lead Clinical Paper */}
      <svg
        ref={attachSvgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="block w-full h-auto touch-pan-y select-none cursor-crosshair bg-white"
        onPointerDown={(e) => {
          draggingRef.current = true;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore synthetic pointer capture failures
          }
          updateScrub(e.clientX);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current || e.buttons > 0) updateScrub(e.clientX);
        }}
        onPointerUp={(e) => {
          draggingRef.current = false;
          try {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          } catch {
            // ignore
          }
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
        role="img"
        aria-label={
          isProfessional ? 'Biểu đồ sóng não 6 đạo trình' : 'Biểu đồ sóng não 6 kênh'
        }
      >
        <defs>
          {channels.map((ch, idx) => (
            <clipPath key={ch} id={`mob-eeg-clip-${instanceId}-${idx}`}>
              <rect
                x={labelW}
                y={topPad + idx * laneH + 1}
                width={plotW}
                height={laneH - 2}
              />
            </clipPath>
          ))}
        </defs>

        <rect x={0} y={0} width={width} height={height} fill="#FFFFFF" />
        <rect x={0} y={0} width={labelW} height={height} fill="#F8FBF9" />
        <line x1={labelW} y1={0} x2={labelW} y2={height} stroke="#DCE6DF" strokeWidth="1" />

        {/* Vertical Time Grid */}
        {gridTicks.map((sec) => {
          const x = timeToX(sec);
          const anchor =
            x - labelW < 14 ? 'start' : x > labelW + plotW - 14 ? 'end' : 'middle';
          const lx = anchor === 'start' ? x + 2 : anchor === 'end' ? x - 2 : x;
          return (
            <g key={`tick-${sec}`}>
              <line
                x1={x}
                y1={topPad}
                x2={x}
                y2={height - bottomPad}
                stroke="#EDF3EF"
                strokeWidth="1"
              />
              <text
                x={lx}
                y={height - 6}
                textAnchor={anchor}
                fontSize="8"
                fontWeight="600"
                fontFamily="JetBrains Mono, monospace"
                fill="#5B6860"
              >
                {sec.toFixed(1)}s
              </text>
            </g>
          );
        })}

        <text
          x={6}
          y={height - 6}
          fontSize="7.5"
          fontWeight="700"
          fill="#7A8880"
        >
          Thời gian (s)
        </text>

        {/* Highlighted Selected Interval */}
        {selectedInterval &&
          selectedInterval.endSec >= viewStartSec &&
          selectedInterval.startSec <= viewEndSec &&
          (() => {
            const x1 = timeToX(Math.max(viewStartSec, selectedInterval.startSec));
            const x2 = timeToX(Math.min(viewEndSec, selectedInterval.endSec));
            return (
              <rect
                x={x1}
                y={topPad}
                width={Math.max(3, x2 - x1)}
                height={channels.length * laneH}
                fill="rgba(22, 163, 74, 0.14)"
                stroke="#16A34A"
                strokeWidth="0.8"
              />
            );
          })()}

        {/* Abnormal / Artifact / Physician Highlight Bands */}
        {visibleAnnotations.map((ann, idx) => {
          const x1 = timeToX(Math.max(viewStartSec, ann.startSec));
          const x2 = timeToX(Math.min(viewEndSec, ann.endSec));
          const w = Math.max(4, x2 - x1);
          const isArt = ann.kind === 'ARTIFACT';
          const isPhys = ann.kind === 'PHYSICIAN';
          const fill = isArt
            ? 'rgba(124, 58, 237, 0.10)'
            : isPhys
              ? 'rgba(13, 148, 136, 0.12)'
              : 'rgba(245, 158, 11, 0.14)';
          const stroke = isArt ? '#7C3AED' : isPhys ? '#0D9488' : '#D97706';
          const pillW = Math.min(118, Math.max(44, ann.label.length * 4.4 + 10));
          const pillX = Math.min(labelW + plotW - pillW - 2, Math.max(labelW + 2, x1));
          return (
            <g key={`${ann.id}-${idx}`} pointerEvents="none">
              <rect
                x={x1}
                y={topPad}
                width={w}
                height={channels.length * laneH}
                fill={fill}
              />
              <line
                x1={x1}
                y1={topPad}
                x2={x1}
                y2={height - bottomPad}
                stroke={stroke}
                strokeWidth="0.9"
                strokeDasharray={isArt ? '3 2' : undefined}
              />
              <rect x={pillX} y={2} width={pillW} height={13} rx={3} fill="#FFFBEB" stroke={stroke} strokeWidth="0.7" />
              <text x={pillX + 4} y={11} fontSize="7" fontWeight="700" fill="#78350F">
                {ann.label.length > 22 ? `${ann.label.slice(0, 21)}…` : ann.label}
              </text>
            </g>
          );
        })}

        {/* 6 Channels */}
        {channels.map((ch, idx) => {
          const laneTop = topPad + idx * laneH;
          const cy = laneTop + laneH / 2;
          const q = qualityMap.get(ch.toUpperCase());
          const series = activeMap[ch] ?? [];
          const isRecorded = q ? q.isRecorded && q.status !== 'UNAVAILABLE' : series.length >= 2;
          const status: ChannelQualityStatus = !isRecorded
            ? 'UNAVAILABLE'
            : q?.status ?? (series.length >= 2 ? 'GOOD' : 'UNAVAILABLE');
          const stMeta = getChannelStatusMeta(status);

          let rmsVal = q?.rmsUv ?? null;
          let ptpVal = q?.ptpUv ?? null;
          if (isRecorded && (rmsVal === null || ptpVal === null) && series.length > 0) {
            let mn = Infinity;
            let mx = -Infinity;
            let sq = 0;
            for (const v of series) {
              if (v < mn) mn = v;
              if (v > mx) mx = v;
              sq += v * v;
            }
            rmsVal = Math.sqrt(sq / series.length);
            ptpVal = mx - mn;
          }

          const valAtCursor =
            isRecorded && activeIdx !== null ? series[activeIdx] : undefined;

          return (
            <g key={ch}>
              <line
                x1={0}
                y1={laneTop + laneH}
                x2={width}
                y2={laneTop + laneH}
                stroke="#F1F5F2"
                strokeWidth="1"
              />
              <line
                x1={labelW}
                y1={cy}
                x2={width - rightPad}
                y2={cy}
                stroke={isRecorded ? '#E8EFEA' : '#CBD5E1'}
                strokeDasharray={isRecorded ? undefined : '4 3'}
                strokeWidth="1"
              />

              {/* Quality dot + Channel Name */}
              <circle cx={9} cy={cy - 6} r={3} fill={stMeta.dotColor} />
              <text
                x={16}
                y={cy - 3}
                fontSize="10"
                fontWeight="800"
                fontFamily="JetBrains Mono, monospace"
                fill="#111827"
              >
                {ch}
              </text>
              <text
                x={labelW - 5}
                y={cy - 3}
                textAnchor="end"
                fontSize="6.8"
                fontWeight="700"
                fill={stMeta.dotColor}
              >
                {stMeta.label}
              </text>

              {/* RMS · PtP */}
              <text
                x={7}
                y={cy + 10}
                fontSize="6.8"
                fontFamily="JetBrains Mono, monospace"
                fill="#5B6860"
              >
                {isRecorded && rmsVal !== null && ptpVal !== null
                  ? `RMS ${rmsVal.toFixed(0)} · PtP ${ptpVal.toFixed(0)}µV`
                  : 'Không đo'}
              </text>

              {isRecorded ? (
                <path
                  d={paths[idx]}
                  fill="none"
                  stroke={traceStroke}
                  strokeWidth="1.25"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  clipPath={`url(#mob-eeg-clip-${instanceId}-${idx})`}
                />
              ) : (
                <g pointerEvents="none">
                  <rect
                    x={labelW + plotW / 2 - 58}
                    y={cy - 8}
                    width={116}
                    height={16}
                    rx={8}
                    fill="#F8FAFC"
                    stroke="#CBD5E1"
                    strokeWidth="0.8"
                  />
                  <text
                    x={labelW + plotW / 2}
                    y={cy + 2.8}
                    textAnchor="middle"
                    fontSize="7.5"
                    fontWeight="600"
                    fill="#64748B"
                  >
                    Không đo (Not recorded)
                  </text>
                </g>
              )}

              {valAtCursor !== undefined && cursorX !== null && (
                <text
                  x={width - rightPad - 3}
                  y={laneTop + laneH - 4}
                  textAnchor="end"
                  fontSize="7.5"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                  fill="#15803D"
                >
                  {valAtCursor.toFixed(0)}µV
                </text>
              )}
            </g>
          );
        })}

        {/* Safe Calibration Box (50 µV / 1.0 s) — never clips right edge */}
        {(() => {
          const boxW = Math.max(calTimeW + 20, 82);
          const boxX = Math.max(labelW + 6, labelW + plotW - boxW - 8);
          return (
            <g transform={`translate(${boxX}, ${topPad + 3})`} pointerEvents="none">
              <rect
                x={0}
                y={0}
                width={boxW}
                height={cal50UvH + 17}
                rx={4}
                fill="rgba(255,255,255,0.94)"
                stroke="#CBD5E1"
                strokeWidth="0.8"
              />
              <path
                d={`M 8 5 L 8 ${5 + cal50UvH} L ${8 + calTimeW} ${5 + cal50UvH}`}
                fill="none"
                stroke="#111827"
                strokeWidth="1.4"
              />
              <text
                x={12}
                y={Math.min(5 + cal50UvH - 2, 13)}
                fontSize="7"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
                fill="#111827"
              >
                50 µV
              </text>
              <text
                x={boxW / 2}
                y={cal50UvH + 13}
                textAnchor="middle"
                fontSize="6.8"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
                fill="#111827"
              >
                {calSec.toFixed(1)} s · ±{gainUv} µV
              </text>
            </g>
          );
        })()}

        {(cursorX !== null || playing) && (
          <line
            ref={sweepLineRef}
            x1={cursorX ?? labelW + sweepRef.current * plotW}
            y1={topPad}
            x2={cursorX ?? labelW + sweepRef.current * plotW}
            y2={height - bottomPad}
            stroke="#15803D"
            strokeWidth="1.1"
            strokeDasharray="3 2"
          />
        )}
      </svg>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Mobile Scalp Topography (10-20 Measured Channels vs Interpolated Reference)
// ---------------------------------------------------------------------------

const STANDARD_10_20_LAYOUT: Array<{ name: string; x: number; y: number }> = [
  { name: 'FP1', x: -0.31, y: 0.9 },
  { name: 'FP2', x: 0.31, y: 0.9 },
  { name: 'F7', x: -0.78, y: 0.56 },
  { name: 'F3', x: -0.38, y: 0.48 },
  { name: 'FZ', x: 0.0, y: 0.48 },
  { name: 'F4', x: 0.38, y: 0.48 },
  { name: 'F8', x: 0.78, y: 0.56 },
  { name: 'T3', x: -0.92, y: 0.0 },
  { name: 'C3', x: -0.46, y: 0.0 },
  { name: 'CZ', x: 0.0, y: 0.0 },
  { name: 'C4', x: 0.46, y: 0.0 },
  { name: 'T4', x: 0.92, y: 0.0 },
  { name: 'T5', x: -0.78, y: -0.56 },
  { name: 'P3', x: -0.38, y: -0.48 },
  { name: 'PZ', x: 0.0, y: -0.48 },
  { name: 'P4', x: 0.38, y: -0.48 },
  { name: 'T6', x: 0.78, y: -0.56 },
  { name: 'O1', x: -0.31, y: -0.9 },
  { name: 'O2', x: 0.31, y: -0.9 },
];

function displayElectrodeName(upper: string): string {
  if (upper === 'FP1') return 'Fp1';
  if (upper === 'FP2') return 'Fp2';
  if (upper === 'FZ') return 'Fz';
  if (upper === 'CZ') return 'Cz';
  if (upper === 'PZ') return 'Pz';
  return upper;
}

function intensityToRgb(t: number): [number, number, number] {
  const c = Math.max(0, Math.min(1, t));
  if (c < 0.35) {
    const f = c / 0.35;
    return [
      Math.round(2 + 18 * f),
      Math.round(132 + 52 * f),
      Math.round(199 - 33 * f),
    ];
  }
  if (c < 0.65) {
    const f = (c - 0.35) / 0.3;
    return [
      Math.round(20 + 225 * f),
      Math.round(184 - 26 * f),
      Math.round(166 - 155 * f),
    ];
  }
  const f = (c - 0.65) / 0.35;
  return [
    Math.round(245 - 25 * f),
    Math.round(158 - 120 * f),
    Math.round(11 + 27 * f),
  ];
}

function MobileScalpTopomap({
  nodes,
  meanBsi,
  meanDar,
  trafficLight,
  recordedChannels,
  qualitySuppressed,
  channelStatuses,
  isProfessional,
}: {
  nodes: QeegTopomapNode[];
  meanBsi: number;
  meanDar: number;
  trafficLight: QeegAnalysisResult['trafficLight'];
  recordedChannels: string[];
  qualitySuppressed: boolean;
  channelStatuses: Record<string, string>;
  isProfessional: boolean;
}) {
  const [displayMode, setDisplayMode] = useState<TopomapDisplayMode>('MEASURED_6CH');
  const [metricMode, setMetricMode] = useState<TopomapMetricMode>('DELTA_REL');
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const size = 216;
  const cx = 108;
  const cy = 110;
  const headR = 72;

  const coordScale = useMemo(() => {
    if (nodes.length === 0) return 1;
    const maxAbs = Math.max(...nodes.map((n) => Math.max(Math.abs(n.x), Math.abs(n.y))), 1);
    return maxAbs > 1.05 ? 1 / maxAbs : 1;
  }, [nodes]);

  const recordedSet = useMemo(
    () => new Set(recordedChannels.map((c) => c.trim().toUpperCase())),
    [recordedChannels],
  );

  const normalizedNodes = useMemo(() => {
    const incomingMap = new Map<string, QeegTopomapNode>();
    for (const nd of nodes) incomingMap.set(nd.name.trim().toUpperCase(), nd);

    return STANDARD_10_20_LAYOUT.map((std) => {
      const incoming = incomingMap.get(std.name);
      const nx = incoming ? incoming.x * coordScale : std.x;
      const ny = incoming ? incoming.y * coordScale : std.y;
      const chStatus = (channelStatuses[std.name] ?? incoming?.qualityStatus)?.toUpperCase();
      const isInvalid =
        Boolean(incoming?.isInvalidQuality) ||
        chStatus === 'DROPOUT' ||
        chStatus === 'SATURATED';
      const isRawRecorded = recordedSet.has(std.name) && Boolean(incoming);
      const isMeasured = isRawRecorded && !isInvalid;
      const value = isInvalid ? 0 : (incoming?.value ?? 0);
      const dar = isInvalid ? 0 : (incoming?.dar ?? 0);
      const metricVal = metricMode === 'DAR' ? dar : value;
      const rawInt = isInvalid
        ? 0
        : metricMode === 'DAR'
          ? (metricVal - 0.6) / (7.0 - 0.6)
          : (metricVal - 0.08) / (0.78 - 0.08);

      const state: 'MEASURED' | 'INTERPOLATED' | 'NOT_RECORDED' | 'INVALID' = isInvalid
        ? 'INVALID'
        : isMeasured
          ? 'MEASURED'
          : displayMode === 'INTERPOLATED_ESTIMATE'
            ? 'INTERPOLATED'
            : 'NOT_RECORDED';

      return {
        name: incoming?.name ?? displayElectrodeName(std.name),
        displayName: displayElectrodeName(std.name),
        sx: cx + nx * headR * 0.84,
        sy: cy - ny * headR * 0.84,
        value,
        dar,
        intensity: isInvalid ? 0 : Math.max(0, Math.min(1, rawInt)),
        isMeasured,
        isInvalid,
        invalidReason: chStatus,
        state,
      };
    });
  }, [nodes, coordScale, channelStatuses, recordedSet, metricMode, displayMode]);

  const measuredNodes = useMemo(
    () => normalizedNodes.filter((n) => n.isMeasured),
    [normalizedNodes],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, size, size);
    if (displayMode !== 'INTERPOLATED_ESTIMATE' || measuredNodes.length === 0) return;

    const img = ctx.createImageData(size, size);
    const rSqLimit = (headR - 1) * (headR - 1);
    for (let py = 0; py < size; py++) {
      for (let px = 0; px < size; px++) {
        const dx = px - cx;
        const dy = py - cy;
        const idx = (py * size + px) * 4;
        if (dx * dx + dy * dy > rSqLimit) continue;
        let wSum = 0;
        let vSum = 0;
        for (const nd of measuredNodes) {
          const d2 = (px - nd.sx) ** 2 + (py - nd.sy) ** 2 + 260;
          const w = 1 / d2;
          wSum += w;
          vSum += w * nd.intensity;
        }
        const [r, g, b] = intensityToRgb(wSum > 0 ? vSum / wSum : 0);
        img.data[idx] = r;
        img.data[idx + 1] = g;
        img.data[idx + 2] = b;
        img.data[idx + 3] = 135;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [displayMode, measuredNodes]);

  const activeNode = useMemo(() => {
    if (selectedName) {
      return (
        normalizedNodes.find((n) => n.name.toUpperCase() === selectedName.toUpperCase()) ??
        normalizedNodes[0]
      );
    }
    const pool = measuredNodes.length > 0 ? measuredNodes : normalizedNodes;
    return [...pool].sort((a, b) => b.dar - a.dar)[0];
  }, [selectedName, normalizedNodes, measuredNodes]);

  const summaryText = useMemo(() => {
    if (qualitySuppressed) return { text: 'Tín hiệu không đạt chuẩn', cls: 'text-slate-600' };
    if (trafficLight === 'purple') {
      return { text: 'Sóng chậm biên độ cao · Cần đối chiếu CT', cls: 'text-amber-800' };
    }
    if (trafficLight === 'red') {
      return { text: 'Tăng sóng chậm lệch bán cầu', cls: 'text-amber-800' };
    }
    if (trafficLight === 'yellow') {
      return { text: 'Sóng chậm nhẹ lan tỏa', cls: 'text-amber-700' };
    }
    return {
      text: isProfessional ? 'Phân bố sinh lý bình thường' : 'Hoạt động bình thường',
      cls: 'text-[#15803D]',
    };
  }, [qualitySuppressed, trafficLight, isProfessional]);

  return (
    <div className="rounded-2xl border border-[#DCE6DF] bg-white p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-xs font-bold text-[#111827] truncate">
            Bản đồ phân bố EEG trên da đầu
          </h3>
          <p className="text-[10.5px] text-[#5B6860]">EEG Scalp Topography</p>
        </div>
        <div
          role="group"
          aria-label="Chọn đại lượng Topomap"
          className="inline-flex shrink-0 rounded-full border border-[#DCE6DF] bg-[#F5FAF7] p-0.5 text-[11px] font-semibold"
        >
          <button
            type="button"
            aria-pressed={metricMode === 'DELTA_REL'}
            onClick={() => setMetricMode('DELTA_REL')}
            className={cn(
              'rounded-full px-2.5 h-8 transition-colors cursor-pointer',
              metricMode === 'DELTA_REL' ? 'bg-[#14532D] text-white' : 'text-[#5B6860]',
            )}
          >
            Delta (%)
          </button>
          <button
            type="button"
            aria-pressed={metricMode === 'DAR'}
            onClick={() => setMetricMode('DAR')}
            className={cn(
              'rounded-full px-2.5 h-8 transition-colors cursor-pointer',
              metricMode === 'DAR' ? 'bg-[#14532D] text-white' : 'text-[#5B6860]',
            )}
          >
            DAR
          </button>
        </div>
      </div>

      {/* Measured N vs Interpolated switch */}
      <div
        role="group"
        aria-label="Chế độ hiển thị Topomap"
        className="grid grid-cols-2 rounded-full border border-[#DCE6DF] bg-[#F5FAF7] p-0.5 text-[11px] font-semibold"
      >
        <button
          type="button"
          aria-pressed={displayMode === 'MEASURED_6CH'}
          onClick={() => setDisplayMode('MEASURED_6CH')}
          className={cn(
            'rounded-full h-9 transition-colors cursor-pointer',
            displayMode === 'MEASURED_6CH' ? 'bg-[#16A34A] text-white' : 'text-[#5B6860]',
          )}
        >
          Kênh đo ({measuredNodes.length > 0 ? measuredNodes.length : recordedChannels.length})
        </button>
        <button
          type="button"
          aria-pressed={displayMode === 'INTERPOLATED_ESTIMATE'}
          onClick={() => setDisplayMode('INTERPOLATED_ESTIMATE')}
          className={cn(
            'rounded-full h-9 transition-colors cursor-pointer',
            displayMode === 'INTERPOLATED_ESTIMATE'
              ? 'bg-amber-600 text-white'
              : 'text-[#5B6860]',
          )}
        >
          Nội suy (Tham khảo)
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className={cn('font-semibold', summaryText.cls)}>{summaryText.text}</span>
        <span className="font-mono text-[#5B6860] tabular-nums">
          {qualitySuppressed && measuredNodes.length === 0
            ? 'BSI: N/A · DAR: N/A'
            : `BSI ${meanBsi.toFixed(2)} · DAR ${formatRatio(meanDar)}`}
        </span>
      </div>

      {/* Scalp Map */}
      <div
        className={cn(
          'relative mx-auto select-none',
          qualitySuppressed && 'opacity-70 grayscale-[35%]',
        )}
        style={{ width: size, height: size }}
      >
        <canvas
          ref={canvasRef}
          width={size}
          height={size}
          className="absolute inset-0 size-full pointer-events-none"
          aria-hidden
        />
        <svg viewBox={`0 0 ${size} ${size}`} className="relative size-full">
          <text
            x={cx}
            y={12}
            textAnchor="middle"
            fontSize="7.5"
            fontWeight="700"
            fill="#4B5563"
          >
            PHÍA TRƯỚC / NASION
          </text>
          <path
            d={`M ${cx - 9} ${cy - headR + 2} L ${cx} ${cy - headR - 11} L ${cx + 9} ${cy - headR + 2} Z`}
            fill="#F8FAFC"
            stroke="#1F2937"
            strokeWidth="1.4"
          />
          <circle cx={cx} cy={cy} r={headR} fill="none" stroke="#1F2937" strokeWidth="1.5" />
          <line
            x1={cx}
            y1={cy - headR}
            x2={cx}
            y2={cy + headR}
            stroke="rgba(15,23,42,0.14)"
            strokeDasharray="3 3"
          />
          <line
            x1={cx - headR}
            y1={cy}
            x2={cx + headR}
            y2={cy}
            stroke="rgba(15,23,42,0.14)"
            strokeDasharray="3 3"
          />

          {normalizedNodes.map((n) => {
            const isSel = activeNode?.name.toUpperCase() === n.name.toUpperCase();
            const [r, g, b] = intensityToRgb(n.intensity);
            const rgbHalo = `rgba(${r},${g},${b},0.28)`;

            if (n.state === 'INVALID') {
              return (
                <g
                  key={n.name}
                  role="button"
                  tabIndex={0}
                  aria-label={`Điện cực ${n.displayName}`}
                  onClick={() => setSelectedName(n.name)}
                  className="cursor-pointer outline-none"
                >
                  <circle cx={n.sx} cy={n.sy} r={14} fill="transparent" />
                  <circle
                    cx={n.sx}
                    cy={n.sy}
                    r={isSel ? 10 : 8.5}
                    fill={isSel ? '#334155' : '#F1F5F9'}
                    stroke="#94A3B8"
                    strokeWidth="1.5"
                    strokeDasharray="2.2 1.5"
                  />
                  <text
                    x={n.sx}
                    y={n.sy + 2.5}
                    textAnchor="middle"
                    fontSize="6.8"
                    fontWeight="700"
                    fontFamily="JetBrains Mono, monospace"
                    fill={isSel ? '#FFFFFF' : '#475569'}
                  >
                    {n.displayName}
                  </text>
                </g>
              );
            }

            if (n.state === 'NOT_RECORDED') {
              return (
                <g
                  key={n.name}
                  role="button"
                  tabIndex={0}
                  aria-label={`Điện cực ${n.displayName}`}
                  onClick={() => setSelectedName(n.name)}
                  className="cursor-pointer outline-none"
                >
                  <circle cx={n.sx} cy={n.sy} r={13} fill="transparent" />
                  <circle
                    cx={n.sx}
                    cy={n.sy}
                    r={isSel ? 7.5 : 5.8}
                    fill={isSel ? '#E2E8F0' : 'rgba(248,250,252,0.95)'}
                    stroke={isSel ? '#475569' : '#CBD5E1'}
                    strokeWidth={isSel ? 1.4 : 1}
                  />
                  <text
                    x={n.sx}
                    y={n.sy + 2.1}
                    textAnchor="middle"
                    fontSize="5.8"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                    fill="#64748B"
                  >
                    {n.displayName}
                  </text>
                </g>
              );
            }

            if (n.state === 'INTERPOLATED') {
              return (
                <g
                  key={n.name}
                  role="button"
                  tabIndex={0}
                  aria-label={`Điện cực ${n.displayName}`}
                  onClick={() => setSelectedName(n.name)}
                  className="cursor-pointer outline-none"
                >
                  <circle cx={n.sx} cy={n.sy} r={13} fill="transparent" />
                  <circle
                    cx={n.sx}
                    cy={n.sy}
                    r={isSel ? 7.5 : 5.8}
                    fill={isSel ? '#334155' : 'rgba(255,255,255,0.8)'}
                    stroke="#475569"
                    strokeWidth="1"
                    strokeDasharray="2 1.5"
                  />
                  <text
                    x={n.sx}
                    y={n.sy + 2.1}
                    textAnchor="middle"
                    fontSize="5.8"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                    fill={isSel ? '#FFFFFF' : '#334155'}
                  >
                    {n.displayName}
                  </text>
                </g>
              );
            }

            return (
              <g
                key={n.name}
                role="button"
                tabIndex={0}
                aria-label={`Điện cực ${n.displayName}`}
                onClick={() => setSelectedName(n.name)}
                className="cursor-pointer outline-none"
              >
                <circle cx={n.sx} cy={n.sy} r={16} fill="transparent" />
                {displayMode === 'MEASURED_6CH' && (
                  <circle cx={n.sx} cy={n.sy} r={17} fill={rgbHalo} stroke={`rgba(${r},${g},${b},0.45)`} strokeWidth="0.7" />
                )}
                <circle
                  cx={n.sx}
                  cy={n.sy}
                  r={isSel ? 10 : 8.5}
                  fill={isSel ? '#111827' : 'rgba(255,255,255,0.95)'}
                  stroke="#111827"
                  strokeWidth="1.6"
                />
                <text
                  x={n.sx}
                  y={n.sy + 2.6}
                  textAnchor="middle"
                  fontSize="7"
                  fontWeight="800"
                  fontFamily="JetBrains Mono, monospace"
                  fill={isSel ? '#FFFFFF' : '#111827'}
                >
                  {n.displayName}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {displayMode === 'INTERPOLATED_ESTIMATE' && (
        <p className="text-[10.5px] leading-snug text-amber-800 text-center">
          Nội suy tham khảo từ {measuredNodes.length || recordedChannels.length} kênh đo — không dùng để định khu vùng không đo.
        </p>
      )}

      {activeNode && (
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#EDF3EF] text-xs">
          <div className="min-w-0 flex items-center gap-1.5">
            <p className="font-mono text-base font-bold text-[#111827]">{activeNode.displayName}</p>
            <span className="text-[11px] text-[#5B6860] truncate">
              ({CHANNEL_ANATOMY_MAP[activeNode.name.toUpperCase()] ?? '10–20'})
            </span>
          </div>
          {activeNode.state === 'INVALID' ? (
            <span className="text-[11px] font-semibold text-amber-800">
              Lỗi ({activeNode.invalidReason ?? 'DROPOUT'})
            </span>
          ) : activeNode.state === 'NOT_RECORDED' ? (
            <span className="text-[11px] text-[#5B6860]">Không đo</span>
          ) : (
            <span className="font-mono text-[11px] font-semibold text-[#111827] tabular-nums shrink-0">
              Delta {(activeNode.value * 100).toFixed(0)}% · DAR {activeNode.dar.toFixed(2)}
              {activeNode.state === 'INTERPOLATED' ? ' (Nội suy)' : ''}
            </span>
          )}
        </div>
      )}

      {/* Single 3-State Legend */}
      <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 pt-1.5 border-t border-[#EDF3EF] text-[10.5px] text-[#5B6860]">
        <span className="inline-flex items-center gap-1">
          <span className="inline-block size-2 rounded-full bg-[#111827]" aria-hidden />
          Đo trực tiếp
        </span>
        <span aria-hidden>·</span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block size-2 rounded-full border border-dashed border-[#475569] bg-[#F1F5F9]" aria-hidden />
          Nội suy tham khảo
        </span>
        <span aria-hidden>·</span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block size-2 rounded-full border border-[#94A3B8] bg-white" aria-hidden />
          Không đo
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Welch PSD Spectrum Curve (SVG)
// ---------------------------------------------------------------------------

function MobilePsdChart({
  curve,
  isEstimated,
}: {
  curve: QeegPsdCurve;
  isEstimated: boolean;
}) {
  const w = 340;
  const h = 132;
  const padL = 28;
  const padR = 10;
  const padT = 12;
  const padB = 20;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxFreq = Math.max(35, Math.min(45, curve.freqsHz[curve.freqsHz.length - 1] ?? 45));
  const maxPow = Math.max(
    1,
    ...curve.meanPowerUv2Hz,
    ...(curve.leftHemispherePowerUv2Hz ?? []),
    ...(curve.rightHemispherePowerUv2Hz ?? []),
  );

  const toX = (f: number) => padL + (Math.min(f, maxFreq) / maxFreq) * plotW;
  const toY = (p: number) => padT + plotH - (Math.max(0, p) / (maxPow * 1.08)) * plotH;

  const buildPath = (vals: number[]) =>
    curve.freqsHz
      .map((f, i) => `${i === 0 ? 'M' : 'L'}${toX(f).toFixed(1)},${toY(vals[i] ?? 0).toFixed(1)}`)
      .join(' ');

  const meanPath = buildPath(curve.meanPowerUv2Hz);
  const leftPath =
    curve.leftHemispherePowerUv2Hz.length === curve.freqsHz.length &&
    curve.leftHemispherePowerUv2Hz.length > 0
      ? buildPath(curve.leftHemispherePowerUv2Hz)
      : null;
  const rightPath =
    curve.rightHemispherePowerUv2Hz.length === curve.freqsHz.length &&
    curve.rightHemispherePowerUv2Hz.length > 0
      ? buildPath(curve.rightHemispherePowerUv2Hz)
      : null;

  const bands = [
    { label: 'δ', from: 0.5, to: 4, fill: 'rgba(148,163,184,0.14)' },
    { label: 'θ', from: 4, to: 8, fill: 'rgba(245,158,11,0.10)' },
    { label: 'α', from: 8, to: 13, fill: 'rgba(22,163,74,0.14)' },
    { label: 'β', from: 13, to: 30, fill: 'rgba(14,116,144,0.08)' },
    { label: 'γ', from: 30, to: maxFreq, fill: 'rgba(100,116,139,0.06)' },
  ];

  return (
    <div className="rounded-xl border border-[#EDF3EF] bg-[#FAFDFB] p-2 space-y-1">
      <div className="flex items-center justify-between gap-2 text-[10.5px]">
        <span className="font-semibold text-[#111827]">Đường cong Welch PSD (µV²/Hz)</span>
        <span className="font-mono text-[#5B6860]">
          {isEstimated ? 'Ước lượng từ bandPowers' : '0.5–45 Hz'}
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto block bg-white rounded-lg border border-[#EDF3EF]">
        {bands.map((b) => {
          const x1 = toX(b.from);
          const x2 = toX(b.to);
          return (
            <g key={b.label}>
              <rect x={x1} y={padT} width={Math.max(0, x2 - x1)} height={plotH} fill={b.fill} />
              <text x={(x1 + x2) / 2} y={padT + 9} textAnchor="middle" fill="#475569" fontSize="8" fontWeight="700">
                {b.label}
              </text>
            </g>
          );
        })}
        <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#CBD5E1" />
        <line x1={padL} y1={padT + plotH} x2={padL + plotW} y2={padT + plotH} stroke="#CBD5E1" />
        {[0, 4, 8, 13, 20, 30, 40].map((hz) => (
          <text
            key={hz}
            x={toX(hz)}
            y={h - 5}
            textAnchor="middle"
            fontSize="7.5"
            fontFamily="JetBrains Mono, monospace"
            fill="#64748B"
          >
            {hz}
          </text>
        ))}
        <text x={padL - 3} y={padT + 7} textAnchor="end" fontSize="7.5" fontFamily="JetBrains Mono, monospace" fill="#64748B">
          {maxPow.toFixed(0)}
        </text>
        {leftPath && <path d={leftPath} fill="none" stroke="#0284C7" strokeWidth="1.1" strokeDasharray="3 2" />}
        {rightPath && <path d={rightPath} fill="none" stroke="#D97706" strokeWidth="1.1" strokeDasharray="3 2" />}
        <path d={meanPath} fill="none" stroke="#15803D" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 7-Section HTML Report Export (Sample & CSV)
// ---------------------------------------------------------------------------

function buildMobileFallbackWaveformSvg(analysis: QeegAnalysisResult): string {
  const wf =
    analysis.waveforms ??
    (analysis as { waveformPreview?: QeegAnalysisResult['waveforms'] }).waveformPreview;
  const baseChannels =
    wf?.channels && wf.channels.length > 0 ? wf.channels : [...STANDARD_6_CHANNELS];
  const mergedChannels = [...baseChannels];
  for (const std of STANDARD_6_CHANNELS) {
    if (!mergedChannels.includes(std)) mergedChannels.push(std);
  }
  const channels = mergedChannels.slice(0, 6);
  const times = wf?.time ?? [];
  const n = times.length;
  if (n < 2) {
    return '<div style="padding:14px;border:1px dashed #cbd5e1;color:#64748b;font-size:12px;">Bản ghi không có dữ liệu sóng để dựng biểu đồ.</div>';
  }
  const svgW = 760;
  const labelW = 70;
  const plotW = svgW - labelW - 14;
  const laneH = 42;
  const topPad = 14;
  const bottomPad = 20;
  const svgH = topPad + channels.length * laneH + bottomPad;
  const step = Math.max(1, Math.floor(n / 360));
  const t0 = times[0] ?? 0;
  const tEnd = times[n - 1] ?? 10;
  const dur = Math.max(0.1, tEnd - t0);

  const gridLines = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => {
      const x = (labelW + f * plotW).toFixed(1);
      const sec = (t0 + f * dur).toFixed(1);
      return `<line x1="${x}" y1="${topPad}" x2="${x}" y2="${svgH - bottomPad}" stroke="#e2e8f0" stroke-width="1"/><text x="${x}" y="${svgH - 6}" text-anchor="middle" font-size="9" font-family="Consolas,monospace" fill="#475569">${sec}s</text>`;
    })
    .join('');

  const lanes = channels
    .map((ch, idx) => {
      const cy = topPad + idx * laneH + laneH / 2;
      const arr = wf?.filtered?.[ch] ?? wf?.raw?.[ch] ?? [];
      let maxAbs = 50;
      for (let i = 0; i < arr.length; i += step) {
        const a = Math.abs(arr[i] ?? 0);
        if (Number.isFinite(a) && a > maxAbs) maxAbs = a;
      }
      const scaleUv = Math.min(200, Math.max(50, maxAbs * 1.1));
      const pxPerUv = (laneH * 0.38) / scaleUv;
      const cmds: string[] = [];
      for (let i = 0; i < Math.min(n, arr.length); i += step) {
        const x = labelW + ((times[i]! - t0) / dur) * plotW;
        const v = Math.max(-scaleUv, Math.min(scaleUv, arr[i] ?? 0));
        const y = cy - v * pxPerUv;
        cmds.push(`${cmds.length === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
      }
      return `<line x1="${labelW}" y1="${cy.toFixed(1)}" x2="${svgW - 14}" y2="${cy.toFixed(1)}" stroke="#f1f5f9" stroke-width="1"/><text x="10" y="${(cy + 3.5).toFixed(1)}" font-size="11" font-weight="700" font-family="Consolas,monospace" fill="#0f172a">${escapeHtml(ch)}</text><path d="${cmds.join(' ')}" fill="none" stroke="#1e3a5f" stroke-width="1.25" stroke-linejoin="round"/>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" style="width:100%;height:auto;display:block;background:#ffffff;border:1px solid #cbd5e1;border-radius:6px;"><rect width="${svgW}" height="${svgH}" fill="#ffffff"/><rect width="${labelW}" height="${svgH}" fill="#f8fafc"/><line x1="${labelW}" y1="0" x2="${labelW}" y2="${svgH}" stroke="#cbd5e1" stroke-width="1"/>${gridLines}${lanes}</svg>`;
}

function exportMobileClinicalReport(params: {
  analysis: QeegAnalysisResult;
  subjectCode: string;
  isDemonstrationData: boolean;
  dataOriginLabel: string;
  recordedChannels: string[];
  unavailableChannels: string[];
  totalDurationSec: number;
  usableDurationSec: number;
  filterDescription: string;
  channelQuality: ClinicalChannelQualityView[];
  annotations: WaveformAnnotationItem[];
  bsiPairs: QeegBsiPair[];
  review: PhysicianReviewState;
  reviewerName: string;
  reviewerUsername: string;
  isVerifiedReviewer: boolean;
  exportedByPatient?: boolean;
  patientNote?: string;
  aiSuppressed: boolean;
  hasValidChannels: boolean;
  suppressionReasonVi: string;
  svgElement: SVGSVGElement | null;
}): 'opened' | 'downloaded' {
  const {
    analysis,
    subjectCode,
    isDemonstrationData,
    dataOriginLabel,
    recordedChannels,
    unavailableChannels,
    totalDurationSec,
    usableDurationSec,
    filterDescription,
    channelQuality,
    annotations,
    bsiPairs,
    review,
    reviewerName,
    reviewerUsername,
    isVerifiedReviewer,
    exportedByPatient = false,
    patientNote = '',
    aiSuppressed,
    hasValidChannels,
    suppressionReasonVi,
    svgElement,
  } = params;

  const mountedWaveformSvg =
    svgElement && svgElement.isConnected
      ? svgElement
      : typeof document !== 'undefined'
        ? (document.querySelector('#mob-sec-waveform svg') as SVGSVGElement | null)
        : null;
  let svgMarkup = buildMobileFallbackWaveformSvg(analysis);
  if (mountedWaveformSvg) {
    const clone = mountedWaveformSvg.cloneNode(true) as SVGSVGElement;
    clone.removeAttribute('class');
    clone.setAttribute(
      'style',
      'width:100%;height:auto;display:block;background:#ffffff;border:1px solid #cbd5e1;border-radius:6px;',
    );
    svgMarkup = new XMLSerializer().serializeToString(clone);
  }

  const generatedAt = new Date().toLocaleString('vi-VN');
  const isConfirmed = Boolean(review.confirmedAt);
  const confirmedAtStr = review.confirmedAt
    ? new Date(review.confirmedAt).toLocaleString('vi-VN')
    : 'Chưa xác nhận';
  const gammaRatio = analysis.psdCurve?.gammaRelRatio;

  const html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Báo cáo QEEG Lâm Sàng - ${escapeHtml(subjectCode)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body { font-family: "Segoe UI", Arial, sans-serif; color: #0f172a; background: #fff; margin: 0; padding: 18px; font-size: 12px; line-height: 1.45; }
    .page { max-width: 820px; margin: 0 auto; }
    .header { border-bottom: 2px solid #16a34a; padding-bottom: 10px; margin-bottom: 12px; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
    .brand { font-size: 15px; font-weight: 800; color: #15803d; }
    .banner { border: 1px solid #d97706; background: #fffbeb; color: #92400e; font-weight: 700; padding: 8px 10px; border-radius: 6px; margin-bottom: 10px; font-size: 11px; text-align: center; }
    .draft { border: 1.5px dashed #b91c1c; background: #fef2f2; color: #991b1b; font-weight: 800; padding: 8px 10px; border-radius: 6px; margin-bottom: 10px; text-align: center; }
    h2 { font-size: 13px; font-weight: 700; color: #0f172a; border-left: 3px solid #16a34a; padding-left: 8px; margin: 14px 0 6px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; }
    th { background: #f1f5f9; }
    .mono { font-family: Consolas, monospace; }
    .box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
    .physician { border: 1.5px solid #16a34a; border-radius: 6px; padding: 10px; background: #f0fdf4; }
    @media print { .no-print { display: none; } body { padding: 0; } }
  </style>
</head>
<body>
  <div class="page">
    <div class="no-print" style="text-align:right;margin-bottom:10px;">
      <button onclick="window.print()" style="padding:7px 14px;border-radius:6px;border:0;background:#16a34a;color:#fff;font-weight:700;cursor:pointer;">In / Lưu PDF</button>
    </div>
    <div class="header">
      <div>
        <div class="brand">NEUROLINK MOBILE · BÁO CÁO QEEG LÂM SÀNG</div>
        <div style="font-size:11px;color:#475569;">Trạm đọc Điện não đồ 6 Kênh &amp; Hồ sơ Nhận định Bác sĩ</div>
      </div>
      <div class="mono" style="font-size:10.5px;">
        <div>Mã đối tượng: <strong>${escapeHtml(subjectCode)}</strong></div>
        <div>Xuất lúc: ${escapeHtml(generatedAt)}</div>
      </div>
    </div>

    ${isDemonstrationData ? '<div class="banner">DỮ LIỆU MÔ PHỎNG — CHỈ MINH HỌA, KHÔNG DÙNG CHO QUYẾT ĐỊNH LÂM SÀNG</div>' : ''}
    ${exportedByPatient ? '<div class="draft">HỒ SƠ SÓNG NÃO DO NGƯỜI DÙNG XUẤT ĐỂ GỬI BÁC SĨ CHUYÊN KHOA — CHƯA CÓ NHẬN ĐỊNH CỦA BÁC SĨ</div>' : !isConfirmed ? '<div class="draft">BẢN NHÁP CHƯA CÓ CHỮ KÝ XÁC NHẬN CỦA BÁC SĨ</div>' : ''}
    ${aiSuppressed ? `<div class="banner">TÍN HIỆU KHÔNG ĐẠT CHUẨN KỸ THUẬT — ${escapeHtml(suppressionReasonVi)}</div>` : ''}

    <h2>1. Thông tin Định danh &amp; Metadata Bản ghi</h2>
    <table><tbody>
      <tr><th>Nguồn dữ liệu</th><td>${escapeHtml(dataOriginLabel)}</td><th>Tần số lấy mẫu</th><td class="mono">${analysis.samplingRateHz} Hz</td></tr>
      <tr><th>Thời lượng / Khả dụng</th><td class="mono">${totalDurationSec.toFixed(1)} s (${usableDurationSec.toFixed(1)} s)</td><th>Số kênh</th><td>${recordedChannels.length} kênh (${escapeHtml(recordedChannels.join(', '))})${unavailableChannels.length ? ` · Không đo: ${escapeHtml(unavailableChannels.join(', '))}` : ''}</td></tr>
      <tr><th>Tham chiếu &amp; Bộ lọc</th><td>${escapeHtml(analysis.filterConfig?.reference || 'CAR')} · ${escapeHtml(filterDescription)}</td><th>Trở kháng điện cực</th><td>Chưa có dữ liệu (Not available)</td></tr>
      <tr><th>Last Known Well</th><td colspan="3">${escapeHtml(review.lastKnownWellText.trim() || 'Chưa có dữ liệu')}</td></tr>
      ${patientNote.trim() ? `<tr><th>Ghi chú triệu chứng người đo</th><td colspan="3">${escapeHtml(patientNote.trim())}</td></tr>` : ''}
    </tbody></table>

    <h2>2. Chất lượng Tín hiệu Từng Kênh</h2>
    <table>
      <thead><tr><th>Kênh</th><th>Vùng</th><th>Trạng thái</th><th>RMS (µV)</th><th>PtP (µVpp)</th></tr></thead>
      <tbody>
        ${channelQuality.map((c) => `<tr><td class="mono"><strong>${escapeHtml(c.channel)}</strong></td><td>${escapeHtml(CHANNEL_ANATOMY_MAP[c.channel.toUpperCase()] ?? '10–20')}</td><td>${escapeHtml(c.noteVi)}</td><td class="mono">${c.rmsUv != null ? c.rmsUv.toFixed(1) : '—'}</td><td class="mono">${c.ptpUv != null ? c.ptpUv.toFixed(1) : '—'}</td></tr>`).join('')}
      </tbody>
    </table>

    <h2>3. Ảnh chụp Đoạn Sóng EEG &amp; Đoạn Đánh dấu</h2>
    <div>${svgMarkup}</div>
    ${annotations.length > 0 ? `<p style="font-size:11px;margin-top:6px;">${annotations.map((a) => `• <span class="mono">${a.startSec.toFixed(1)}–${a.endSec.toFixed(1)}s</span> (${escapeHtml(a.channels?.join(', ') || 'Toàn bộ')}): ${escapeHtml(a.label)}`).join('<br/>')}</p>` : '<p style="color:#64748b;font-size:11px;">Không có đoạn sóng đánh dấu riêng.</p>'}

    <h2>4. Bảng Chỉ số QEEG Định lượng</h2>
    <table>
      <thead><tr><th>Chỉ số</th><th>Giá trị</th><th>Chi tiết &amp; Giới hạn</th></tr></thead>
      <tbody>
        <tr><td><strong>DAR</strong></td><td class="mono">${aiSuppressed ? (!hasValidChannels ? 'N/A — Tín hiệu hỏng' : `${analysis.biomarkers.meanDar.toFixed(2)} (Không tin cậy)`) : analysis.biomarkers.meanDar.toFixed(2)}</td><td>Chưa chuẩn hóa lâm sàng cho hệ 6 kênh.</td></tr>
        <tr><td><strong>BSI</strong></td><td class="mono">${aiSuppressed ? (!hasValidChannels ? 'N/A — Tín hiệu hỏng' : `${analysis.biomarkers.meanBsi.toFixed(3)} (Không tin cậy)`) : analysis.biomarkers.meanBsi.toFixed(3)}</td><td>${escapeHtml(bsiPairs.map((p) => `${p.pair}: ${p.bsi.toFixed(2)}`).join(' · '))}${analysis.pdBsi1To25Hz !== undefined ? ` · pdBSI: ${analysis.pdBsi1To25Hz.toFixed(3)}` : ''}</td></tr>
        <tr><td><strong>Đỉnh Alpha (O1, O2)</strong></td><td class="mono">${aiSuppressed && (!hasValidChannels || analysis.biomarkers.alphaPeakHz <= 0) ? 'N/A — Tín hiệu hỏng' : `${analysis.biomarkers.alphaPeakHz.toFixed(1)} Hz`}</td><td>${analysis.bandPowers.alpha < 0.2 || analysis.bandPowers.delta > 0.5 ? 'Biên độ Alpha thấp / bị lấn át bởi sóng chậm.' : 'Trong dải Alpha chuẩn (8.5–12 Hz).'}</td></tr>
        <tr><td><strong>Phổ PSD (0.5–30 Hz = 100%)</strong></td><td class="mono">δ ${(analysis.bandPowers.delta * 100).toFixed(0)}% · θ ${(analysis.bandPowers.theta * 100).toFixed(0)}% · α ${(analysis.bandPowers.alpha * 100).toFixed(0)}% · β ${(analysis.bandPowers.beta * 100).toFixed(0)}%</td><td>${gammaRatio !== undefined ? `Gamma (30–45 Hz tách riêng): ${(gammaRatio * 100).toFixed(1)}%` : 'Gamma 30–45 Hz tách riêng.'}</td></tr>
        <tr><td><strong>Nâng cao (TAR / wPLI / PRI)</strong></td><td class="mono">TAR ${analysis.biomarkers.meanTar.toFixed(2)} · wPLI ${analysis.biomarkers.wpli.toFixed(2)} · PRI ${analysis.biomarkers.pri.toFixed(2)}</td><td>wPLI thiên lệch trên mẫu ngắn &amp; 6 kênh thưa.</td></tr>
      </tbody>
    </table>

    <h2>5. Điểm Mô hình Thực nghiệm (Chưa hiệu chuẩn xác suất bệnh lý)</h2>
    <div class="box">${aiSuppressed ? `<strong>ĐÃ KHÓA</strong> — ${escapeHtml(suppressionReasonVi)}` : `<div class="mono" style="font-size:11px;">Nền tham chiếu ${(analysis.probabilities.control * 100).toFixed(1)}% | Mạch máu ${(analysis.probabilities.ischemic * 100).toFixed(1)}% | Biên độ cao/ICH ${(analysis.probabilities.hemorrhagic * 100).toFixed(1)}% | Kịch phát ${(analysis.probabilities.epileptiform * 100).toFixed(1)}% | Giảm cảnh tỉnh ${(analysis.probabilities.cognitiveFatigue * 100).toFixed(1)}%</div>`}</div>

    <h2>6. Nhận định Chuyên môn của Bác sĩ &amp; Xác nhận</h2>
    <div class="physician">
      <p><strong>Nhận định lâm sàng &amp; mô tả điện não:</strong><br/>${escapeHtml(review.backgroundAndFindings.trim() || '(Chưa nhập nhận định)')}</p>
      <p><strong>Đánh giá nhiễu &amp; giới hạn kỹ thuật:</strong><br/>${escapeHtml(review.artifactAndTechnicalLimits.trim() || '(Chưa nhập)')}</p>
      <p><strong>Kết luận &amp; Đề xuất theo dõi:</strong><br/>${escapeHtml(review.conclusionAndPlan.trim() || '(Chưa nhập)')}</p>
      <hr style="border:none;border-top:1px solid #bbf7d0;margin:8px 0;" />
      <div>${exportedByPatient ? `<strong>Người cung cấp bản ghi:</strong> ${escapeHtml(reviewerName)} (@${escapeHtml(reviewerUsername)}) · <strong>Bác sĩ đọc:</strong> Chưa có bác sĩ tiếp nhận` : `<strong>Người đọc:</strong> ${escapeHtml(review.confirmedByName || reviewerName)} (@${escapeHtml(review.confirmedByUsername || reviewerUsername)})${isVerifiedReviewer ? ' · Đã xác minh' : ''}`}</div>
      <div><strong>Trạng thái:</strong> ${exportedByPatient ? 'CHỜ BÁC SĨ CHUYÊN KHOA ĐỌC &amp; XÁC NHẬN' : isConfirmed ? `Đã xác nhận lúc ${escapeHtml(confirmedAtStr)}` : 'BẢN NHÁP CHƯA XÁC NHẬN'}</div>
    </div>

    <h2>7. Khuyến nghị Quy trình &amp; Tuyên bố Giới hạn Hệ 6 Kênh</h2>
    <div class="box">Hệ 6 kênh (F3, F4, C3, C4, O1, O2) không thay thế EEG chuẩn 19 kênh hoặc chẩn đoán hình ảnh CT/MRI sọ não, và không tự chỉ định điều trị tiêu sợi huyết.</div>
  </div>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `neurolink-qeeg-${subjectCode.replace(/[^a-zA-Z0-9_-]/g, '_')}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);

  const win = window.open('', '_blank', 'width=900,height=780');
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
    return 'opened';
  }
  return 'downloaded';
}

// ---------------------------------------------------------------------------
// Legacy Helpers Preserved for Device & Saved Tabs
// ---------------------------------------------------------------------------

function buildDatasetPreview(rec: EegDatasetRecord) {
  const n = 200;
  const time = Array.from({ length: n }, (_, i) => Number(((i / (n - 1)) * 4).toFixed(3)));
  const channels = ['F3', 'F4', 'C3', 'C4', 'O1', 'O2', 'T3', 'T4'];
  const slow = rec.status === 'REVIEW_PENDING' || /giấc ngủ|động kinh/i.test(rec.title);
  const filtered: Record<string, number[]> = {};
  channels.forEach((ch, ci) => {
    filtered[ch] = time.map((t) =>
      Number(
        (
          (slow ? 28 : 8) * Math.sin(2 * Math.PI * 1.8 * t + ci) +
          (ch.startsWith('O') ? 24 : 13) * Math.sin(2 * Math.PI * 10.1 * t + ci * 0.4)
        ).toFixed(2),
      ),
    );
  });
  return { time, channels, filtered };
}

function filterChannelForDisplay(samples: number[], fs: number): number[] {
  const n = samples.length;
  if (n === 0) return [];
  const safeFs = fs > 10 ? fs : 250;
  const alpha = 1 / (1 + (2 * Math.PI * 0.5) / safeFs);

  const hp = new Array<number>(n);
  let prevX = Number.isFinite(samples[0]) ? samples[0]! : 0;
  let prevY = 0;
  hp[0] = 0;
  for (let i = 1; i < n; i++) {
    const raw = samples[i];
    const x = Number.isFinite(raw) ? raw! : prevX;
    const y = alpha * (prevY + x - prevX);
    hp[i] = y;
    prevX = x;
    prevY = y;
  }

  let notched = hp;
  if (safeFs > 110) {
    const w0 = (2 * Math.PI * 50) / safeFs;
    const cosW0 = Math.cos(w0);
    const alphaNotch = Math.sin(w0) / (2 * 15);
    const b0 = 1;
    const b1 = -2 * cosW0;
    const b2 = 1;
    const a0 = 1 + alphaNotch;
    const a1 = -2 * cosW0;
    const a2 = 1 - alphaNotch;

    notched = new Array<number>(n);
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < n; i++) {
      const x0 = hp[i]!;
      const y0 = (b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
      notched[i] = y0;
      x2 = x1;
      x1 = x0;
      y2 = y1;
      y1 = y0;
    }
  }

  let sum = 0;
  for (let i = 0; i < n; i++) sum += notched[i]!;
  const mean = sum / n;
  return notched.map((v) => Number((v - mean).toFixed(2)));
}

function buildDeviceWaveform(
  bufferedSamples: number[][] | undefined,
  sampleRateSps: number,
  pulse: number,
) {
  const channels = ['F3', 'F4', 'C3', 'C4', 'O1', 'O2', 'T3', 'T4'];
  if (bufferedSamples && bufferedSamples.length >= 20) {
    const slice = bufferedSamples.slice(-250);
    const rate = sampleRateSps || 500;
    const time = slice.map((_, i) => Number((i / rate).toFixed(3)));
    const raw: Record<string, number[]> = {};
    const filtered: Record<string, number[]> = {};
    channels.forEach((ch, ci) => {
      const rawArr = slice.map((row) => Number((row[ci] ?? 0).toFixed(2)));
      raw[ch] = rawArr;
      filtered[ch] = filterChannelForDisplay(rawArr, rate);
    });
    return { time, channels, raw, filtered };
  }

  const n = 200;
  const time = Array.from({ length: n }, (_, i) => Number(((i / (n - 1)) * 2).toFixed(3)));
  const phaseShift = pulse * 0.65;
  const filtered: Record<string, number[]> = {};
  channels.forEach((ch, ci) => {
    filtered[ch] = time.map((t) =>
      Number(
        (
          (ch.startsWith('O') ? 22 : 12) * Math.sin(2 * Math.PI * 10.0 * t + ci * 0.45 + phaseShift) +
          7 * Math.sin(2 * Math.PI * 18.0 * t + ci + phaseShift * 0.5)
        ).toFixed(2),
      ),
    );
  });
  return { time, channels, filtered };
}

function formatAiState(state?: string | null): string {
  if (!state) return 'Sẵn sàng';
  const upper = state.toUpperCase();
  if (upper === 'NORMAL') return 'Ổn định';
  if (upper === 'WARNING') return 'Cần lưu ý';
  if (upper === 'ALERT' || upper === 'STROKE_ALERT') return 'Cảnh báo';
  if (upper === 'CRITICAL') return 'Nguy kịch';
  if (upper === 'ONLINE') return 'Trực tuyến';
  if (upper === 'STREAMING') return 'Đang đo';
  if (upper === 'IDLE') return 'Sẵn sàng';
  if (upper === 'OFFLINE') return 'Ngoại tuyến';
  return state;
}

function formatPlainAlertMessage(message: string): string {
  return message
    .replace(/\bTI\s+ADS1299\b/gi, 'cảm biến sóng não')
    .replace(/\bESP32[-_]?ADS1299(?:_V\d+)?\b/gi, 'thiết bị đo')
    .replace(/\bADS1299\b/gi, 'thiết bị đo')
    .replace(/\s*\(CH\d+\)/gi, '');
}

// ---------------------------------------------------------------------------
// Main EegPage Component
// ---------------------------------------------------------------------------

export function EegPage() {
  const { user } = useAuth();
  const { isProfessional } = useMode();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [subTab, setSubTab] = useState<EegSubTab>('analyze');
  const [clinicalTab, setClinicalTab] = useState<ClinicalSectionTab>('waveform');

  // Case & CSV state
  const [caseId, setCaseId] = useState<string>('case_healthy_alpha');
  const [analysisSource, setAnalysisSource] = useState<'case' | 'csv'>('case');
  const [csvFileName, setCsvFileName] = useState<string | null>(null);
  const [csvTextCache, setCsvTextCache] = useState<string>('');
  const [timeWindowSec, setTimeWindowSec] = useState<number>(6);
  const [notch50Hz, setNotch50Hz] = useState<boolean>(true);
  const [csvSamplingMode, setCsvSamplingMode] = useState<'AUTO' | 'MANUAL'>('AUTO');
  const [csvSamplingHz, setCsvSamplingHz] = useState<number>(500);

  // Toolbar popups & drawers
  const [sampleSheetOpen, setSampleSheetOpen] = useState(false);
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [metricInfoKey, setMetricInfoKey] = useState<MetricDetailKey | null>(null);
  const [showAdvancedQeeg, setShowAdvancedQeeg] = useState(false);

  const [analysis, setAnalysis] = useState<QeegAnalysisResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const loadedQueryKeyRef = useRef<string | null>(null);
  const waveformSvgRef = useRef<SVGSVGElement | null>(null);
  const tabScrollRef = useRef<HTMLDivElement | null>(null);

  // Waveform segment inspection
  const [selectedInterval, setSelectedInterval] = useState<{
    startSec: number;
    endSec: number;
  } | null>(null);

  // Physician Review State (empty by default, persisted per caseId)
  const [reviewState, setReviewState] = useState<PhysicianReviewState>({
    backgroundAndFindings: '',
    artifactAndTechnicalLimits: '',
    conclusionAndPlan: '',
    lastKnownWellText: '',
    confirmedAt: null,
    confirmedByName: null,
    confirmedByUsername: null,
  });
  const [showExtraReviewFields, setShowExtraReviewFields] = useState(false);
  const [reviewFeedback, setReviewFeedback] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Save Modal State (Tab 5 -> Lưu bản ghi)
  const [saveSheetOpen, setSaveSheetOpen] = useState(false);
  const [saveTitle, setSaveTitle] = useState('');
  const [saveSubjectCode, setSaveSubjectCode] = useState('');
  const [saveCategory, setSaveCategory] = useState<ClinicalCategory>('VASCULAR_STROKE');
  const [saveLabel, setSaveLabel] = useState<NeuralLabel>('CONTROL');
  const [saveSplit, setSaveSplit] = useState<DatasetSplit>('TRAIN');
  const [saveNote, setSaveNote] = useState('');
  const [deidentifiedConfirmed, setDeidentifiedConfirmed] = useState(true);
  const [savedDatasetId, setSavedDatasetId] = useState<string | null>(null);
  const [savedSampleId, setSavedSampleId] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null,
  );
  const [patientSavingBusy, setPatientSavingBusy] = useState(false);
  const [sendingToDoctorBusy, setSendingToDoctorBusy] = useState(false);
  const [sharingDoctorBusy, setSharingDoctorBusy] = useState(false);
  const [sharedDoctorUsernames, setSharedDoctorUsernames] = useState<string[]>([]);

  // Device & saved tab states
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [deviceNotice, setDeviceNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [demoStreaming, setDemoStreaming] = useState(false);
  const [deviceWaveVisible, setDeviceWaveVisible] = useState(false);
  const [deviceWavePulse, setDeviceWavePulse] = useState(0);
  const [selectedRecId, setSelectedRecId] = useState<string | null>(null);
  const [addRecOpen, setAddRecOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newNote, setNewNote] = useState('');
  const [recErr, setRecErr] = useState<string | null>(null);

  const loadPersistedReview = useCallback((id: string) => {
    try {
      const raw = localStorage.getItem(`neurolink_eeg_review_${id}`);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PhysicianReviewState>;
        const bg = parsed.backgroundAndFindings ?? '';
        const art = parsed.artifactAndTechnicalLimits ?? '';
        const conc = parsed.conclusionAndPlan ?? '';
        setReviewState({
          backgroundAndFindings: bg,
          artifactAndTechnicalLimits: art,
          conclusionAndPlan: conc,
          lastKnownWellText: parsed.lastKnownWellText ?? '',
          confirmedAt: parsed.confirmedAt ?? null,
          confirmedByName: parsed.confirmedByName ?? null,
          confirmedByUsername: parsed.confirmedByUsername ?? null,
        });
        setShowExtraReviewFields(Boolean(art.trim() || conc.trim()));
        return;
      }
    } catch {
      // ignore storage errors
    }
    setReviewState({
      backgroundAndFindings: '',
      artifactAndTechnicalLimits: '',
      conclusionAndPlan: '',
      lastKnownWellText: '',
      confirmedAt: null,
      confirmedByName: null,
      confirmedByUsername: null,
    });
    setShowExtraReviewFields(false);
  }, []);

  const persistReview = useCallback((id: string, next: PhysicianReviewState) => {
    try {
      localStorage.setItem(`neurolink_eeg_review_${id}`, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const syncAfterAnalysis = useCallback(
    (res: QeegAnalysisResult, source: 'case' | 'csv', filename?: string) => {
      setAnalysis(res);
      setErr(null);
      setSelectedInterval(null);
      setSavedDatasetId(null);
      setSavedSampleId(null);
      setSharedDoctorUsernames([]);
      setSaveFeedback(null);
      setReviewFeedback(null);
      loadPersistedReview(res.caseId);
      const label = SAMPLE_LABEL_BY_ID[res.caseId];
      setSaveTitle(
        source === 'csv'
          ? `CSV qEEG · ${filename || 'Bản ghi tải lên'}`
          : label
            ? `qEEG · ${label}`
            : `Bản ghi qEEG (${res.caseId})`,
      );
      setSaveSubjectCode(
        source === 'csv'
          ? `CSV-${Date.now().toString().slice(-4)}`
          : `NL-${res.caseId.slice(-4).toUpperCase()}`,
      );
      setSaveCategory(res.clinicalCategory);
      setSaveLabel(res.classificationLabel);
      setSaveNote('');
      setDeidentifiedConfirmed(true);
    },
    [loadPersistedReview],
  );

  // Run qEEG analysis for built-in case without wiping uploaded CSV across tab switches
  useEffect(() => {
    if (subTab !== 'analyze' || analysisSource !== 'case') return;
    const qKey = `${caseId}|${timeWindowSec}|${notch50Hz ? 1 : 0}`;
    if (loadedQueryKeyRef.current === qKey && analysis) return;
    let alive = true;
    setAnalyzing(true);
    setErr(null);
    qeegApi
      .analyzeCase({ caseId, timeWindowSec, notch50Hz, fastScore: 0 })
      .then((res) => {
        if (alive) {
          loadedQueryKeyRef.current = qKey;
          syncAfterAnalysis(res, 'case');
        }
      })
      .catch((e) => {
        if (alive) setErr(errorMessage(e));
      })
      .finally(() => {
        if (alive) setAnalyzing(false);
      });
    return () => {
      alive = false;
    };
  }, [caseId, timeWindowSec, notch50Hz, subTab, analysisSource, analysis, syncAfterAnalysis]);

  const runCsvAnalysis = async (filename: string, csvText: string) => {
    setAnalyzing(true);
    setErr(null);
    try {
      const res = await qeegApi.analyzeCsv({
        filename,
        csvText,
        ...(csvSamplingMode === 'MANUAL'
          ? { samplingRateHz: csvSamplingHz, forceSamplingRate: true }
          : {}),
      });
      loadedQueryKeyRef.current = null;
      setAnalysisSource('csv');
      setCsvFileName(filename);
      setCsvTextCache(csvText);
      syncAfterAnalysis(res, 'csv', filename);
    } catch (er) {
      setErr(errorMessage(er));
    } finally {
      setAnalyzing(false);
    }
  };

  const handleCsvPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = (await file.text()).slice(0, 350_000);
    await runCsvAnalysis(file.name, text);
  };

  const handleSelectCase = (nextCaseId: string) => {
    setAnalysisSource('case');
    setCsvFileName(null);
    setCsvTextCache('');
    if (nextCaseId === caseId) {
      loadedQueryKeyRef.current = null;
    }
    setCaseId(nextCaseId);
    setSampleSheetOpen(false);
  };

  const saveToPlatformMut = useMutation({
    mutationFn: () => {
      if (!analysis) throw new Error('Chưa có kết quả phân tích để lưu.');
      const confirmedSummary = reviewState.confirmedAt
        ? `[BS ${reviewState.confirmedByName ?? user?.displayName ?? 'Chuyên gia'} xác nhận] ${reviewState.backgroundAndFindings}`
        : undefined;
      return qeegApi.saveToPlatform({
        title: saveTitle.trim(),
        clinicalCategory: saveCategory,
        groundTruthLabel: saveLabel,
        split: saveSplit,
        subjectCode: saveSubjectCode.trim() || undefined,
        clinicalNote:
          saveNote.trim() || confirmedSummary || 'Bản ghi QEEG chờ bác sĩ xác nhận nhận định.',
        deidentifiedConfirmed,
        analysis,
      });
    },
    onSuccess: (res) => {
      setSavedDatasetId(res.dataset.id);
      setSaveSheetOpen(false);
      setSaveFeedback({
        kind: 'ok',
        text: `Đã lưu bản ghi ${res.sample.subjectCode} (${res.dataset.patientCode}) lên nền tảng.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['eeg-datasets'] });
    },
    onError: (e) => {
      setSaveFeedback({ kind: 'err', text: errorMessage(e) });
    },
  });

  // Device & Saved Queries
  const devicesQuery = useQuery({
    queryKey: ['devices'],
    queryFn: () => devicesApi.list(),
    enabled: subTab === 'device',
    refetchInterval: subTab === 'device' ? 6000 : false,
    refetchIntervalInBackground: false,
  });

  const savedQuery = useQuery({
    queryKey: ['eeg-datasets', isProfessional ? 'workspace' : 'my'],
    queryFn: () =>
      isProfessional ? eegDatasetsApi.getWorkspaceDatasets() : eegDatasetsApi.getMyDatasets(),
    enabled: subTab === 'saved',
  });

  const showDeviceNotice = (kind: 'ok' | 'err', text: string) => {
    setDeviceNotice({ kind, text });
    if (kind === 'ok') setTimeout(() => setDeviceNotice(null), 2600);
  };

  const simMut = useMutation({
    mutationFn: ({ id, scenario }: { id: string; scenario: 'normal' | 'stroke_alert' }) =>
      devicesApi.simulate(id, scenario),
    onSuccess: (res, vars) => {
      setDeviceWaveVisible(true);
      setDeviceWavePulse((p) => p + 1);
      showDeviceNotice('ok', `Đã nhận ${res.samplesIngested} mẫu tín hiệu`);
      void queryClient.invalidateQueries({ queryKey: ['devices'] });
      void queryClient.invalidateQueries({ queryKey: ['device-telemetry', vars.id] });
    },
    onError: (e) => showDeviceNotice('err', errorMessage(e)),
  });

  const captureMut = useMutation({
    mutationFn: (id: string) => devicesApi.captureSession(id, { title: 'Phiên đo di động' }),
    onSuccess: () => {
      showDeviceNotice('ok', 'Đã lưu phiên đo');
      void queryClient.invalidateQueries({ queryKey: ['devices'] });
    },
    onError: (e) => showDeviceNotice('err', errorMessage(e)),
  });

  const ackMut = useMutation({
    mutationFn: ({ deviceId, alertId }: { deviceId: string; alertId: string }) =>
      devicesApi.ackAlert(deviceId, alertId),
    onSuccess: () => {
      showDeviceNotice('ok', 'Đã xác nhận cảnh báo');
      void queryClient.invalidateQueries({ queryKey: ['devices'] });
    },
    onError: (e) => showDeviceNotice('err', errorMessage(e)),
  });

  const createRecMut = useMutation({
    mutationFn: () =>
      eegDatasetsApi.create({
        title: newTitle.trim(),
        samplingRate: '250 Hz',
        channelsCount: 8,
        duration: '15 phút',
        clinicalNote: newNote.trim() || 'Bản ghi từ NeuroLink Mobile',
      }),
    onSuccess: (res) => {
      setAddRecOpen(false);
      setNewTitle('');
      setNewNote('');
      setRecErr(null);
      setSelectedRecId(res.dataset.id);
      void queryClient.invalidateQueries({ queryKey: ['eeg-datasets'] });
    },
    onError: (e) => setRecErr(errorMessage(e)),
  });

  const datasets = savedQuery.data?.datasets ?? [];
  const activeDataset = datasets.find((d) => d.id === selectedRecId) ?? datasets[0] ?? null;
  const datasetPreview = useMemo(
    () => (activeDataset ? buildDatasetPreview(activeDataset) : null),
    [activeDataset],
  );

  const devices = devicesQuery.data?.devices ?? [];
  const alerts = (devicesQuery.data?.alerts ?? []).filter((a) => !a.acknowledged);
  const primaryDevice = devices.find((d) => d.id === selectedDeviceId) ?? devices[0];

  const bleSync = useBleFieldSync({
    deviceId: primaryDevice?.id,
    deviceCode: primaryDevice?.deviceCode,
    montage: primaryDevice?.montage ?? 'neurolink6',
    onSynced: () => {
      void queryClient.invalidateQueries({ queryKey: ['devices'] });
      if (primaryDevice?.id) {
        void queryClient.invalidateQueries({ queryKey: ['device-telemetry', primaryDevice.id] });
      }
    },
  });

  const telemetryQuery = useQuery({
    queryKey: ['device-telemetry', primaryDevice?.id],
    queryFn: () => devicesApi.getTelemetry(primaryDevice!.id),
    enabled: subTab === 'device' && Boolean(primaryDevice?.id) && (deviceWaveVisible || demoStreaming),
    refetchInterval: subTab === 'device' && demoStreaming ? 4500 : false,
    refetchIntervalInBackground: false,
  });

  const deviceWaveform = useMemo(
    () =>
      buildDeviceWaveform(
        bleSync.bleLiveSamples.length >= 20
          ? bleSync.bleLiveSamples
          : telemetryQuery.data?.bufferedSamples,
        bleSync.bleLiveSamples.length >= 20
          ? bleSync.bleTelemetry?.rateSps ?? 250
          : primaryDevice?.sampleRateSps ?? 500,
        deviceWavePulse,
      ),
    [
      bleSync.bleLiveSamples,
      bleSync.bleTelemetry?.rateSps,
      telemetryQuery.data?.bufferedSamples,
      primaryDevice?.sampleRateSps,
      deviceWavePulse,
    ],
  );

  useEffect(() => {
    if (isProfessional || subTab !== 'device') {
      setDemoStreaming(false);
    }
  }, [isProfessional, subTab]);

  useEffect(() => {
    if (!demoStreaming || isProfessional || subTab !== 'device' || !primaryDevice?.id) return;
    const timer = setInterval(() => {
      if (!simMut.isPending) {
        simMut.mutate({ id: primaryDevice.id, scenario: 'normal' });
      }
    }, 4500);
    return () => clearInterval(timer);
  }, [demoStreaming, isProfessional, subTab, primaryDevice?.id]);

  // Derived clinical context for Tab 1..5
  const derived = useMemo(() => {
    if (!analysis) return null;

    const recordedChannels =
      analysis.recordedChannels && analysis.recordedChannels.length > 0
        ? analysis.recordedChannels
        : analysis.waveforms.channels.length > 0
          ? analysis.waveforms.channels
          : [...STANDARD_6_CHANNELS];

    const unavailableChannels =
      analysis.unavailableChannels ??
      STANDARD_6_CHANNELS.filter((c) => !recordedChannels.includes(c));

    const tArr = analysis.waveforms.time;
    const computedDur =
      tArr.length >= 2
        ? Number((tArr[tArr.length - 1]! - tArr[0]!).toFixed(1))
        : timeWindowSec;
    const totalDurationSec =
      analysis.durationSec ?? analysis.signalQuality?.totalDurationSec ?? computedDur;

    const qualityScore =
      analysis.signalQuality?.overallScore ?? analysis.biomarkers.signalQualityScore ?? 0.92;
    const usableDurationSec =
      analysis.usableDurationSec ??
      analysis.signalQuality?.usableDurationSec ??
      Number((totalDurationSec * Math.max(0.4, Math.min(1, qualityScore))).toFixed(1));

    const isDemonstrationData =
      analysis.isDemonstrationData !== undefined
        ? analysis.isDemonstrationData
        : analysisSource === 'case';

    const dataOriginLabel =
      analysis.dataOrigin === 'USER_UPLOADED_CSV' || analysisSource === 'csv'
        ? 'CSV tải lên'
        : analysis.dataOrigin === 'HARDWARE_SAMPLE_CSV' ||
            analysis.caseId === 'case_ads1299_hardware'
          ? 'Mẫu phần cứng ADS1299'
          : 'Mẫu mô phỏng';

    const filterDescription = formatFilterDescription(analysis, 'filtered', notch50Hz);
    const qualityAssessment = computeFallbackChannelQuality(analysis, recordedChannels, notch50Hz);
    const validChannelsCount = qualityAssessment.channels.filter((c) => c.status === 'GOOD').length;
    const hasValidChannels = qualityAssessment.channels.some(
      (c) => c.isRecorded && c.status !== 'DROPOUT' && c.status !== 'SATURATED',
    );

    const aiSuppressedByQuality =
      Boolean(analysis.signalQuality?.aiSuppressedByQuality) ||
      usableDurationSec < 1.5 ||
      validChannelsCount < 2 ||
      qualityScore < 0.35;

    const suppressionReasonVi =
      analysis.signalQuality?.suppressionReasonVi ||
      analysis.signalQuality?.suppressionReasons?.join(' ') ||
      'Tín hiệu nhiễu / mất kênh — Đã khóa gợi ý phân loại tự động để tránh diễn giải sai.';

    const psdData = buildFallbackPsdCurve(analysis);
    const bsiPairs = computeBsiPairs(analysis);
    const patternPresentation = getCautiousPatternPresentation(
      analysis,
      isProfessional,
      aiSuppressedByQuality,
      qualityAssessment.channels,
    );

    const annotations: WaveformAnnotationItem[] = [
      ...(analysis.signalQuality?.abnormalSegments ?? []).map((s, i) => ({
        id: `sys-abn-${i}`,
        startSec: s.startSec,
        endSec: s.endSec,
        kind: 'ABNORMAL' as const,
        channels: s.channels,
        label: s.labelVi || s.type,
        source: 'system' as const,
      })),
      ...(analysis.signalQuality?.artifactSegments ?? []).map((s, i) => ({
        id: `sys-art-${i}`,
        startSec: s.startSec,
        endSec: s.endSec,
        kind: 'ARTIFACT' as const,
        channels: s.channels,
        label: s.labelVi || s.type,
        source: 'system' as const,
      })),
    ];

    const alphaLowOrMasked = analysis.bandPowers.alpha < 0.2 || analysis.bandPowers.delta > 0.5;
    const isVerifiedReviewer = Boolean(
      user?.professionalProfiles?.some((p) => p.verificationStatus === 'VERIFIED'),
    );

    return {
      recordedChannels,
      unavailableChannels,
      totalDurationSec,
      usableDurationSec,
      qualityScore,
      qualityPct: Math.round(qualityScore * 100),
      isDemonstrationData,
      dataOriginLabel,
      filterDescription,
      qualityAssessment,
      hasValidChannels,
      aiSuppressedByQuality,
      suppressionReasonVi,
      psdData,
      bsiPairs,
      patternPresentation,
      annotations,
      alphaLowOrMasked,
      isVerifiedReviewer,
    };
  }, [analysis, analysisSource, timeWindowSec, notch50Hz, isProfessional, user]);

  const currentTabIdx = CLINICAL_SECTION_TABS.findIndex((t) => t.id === clinicalTab);
  const prevTab = currentTabIdx > 0 ? CLINICAL_SECTION_TABS[currentTabIdx - 1] : null;
  const nextTab =
    currentTabIdx >= 0 && currentTabIdx < CLINICAL_SECTION_TABS.length - 1
      ? CLINICAL_SECTION_TABS[currentTabIdx + 1]
      : null;

  const handleConfirmReview = () => {
    if (!analysis) return;
    if (
      reviewState.backgroundAndFindings.trim().length < 5 &&
      reviewState.conclusionAndPlan.trim().length < 5
    ) {
      setReviewFeedback({
        kind: 'err',
        text: 'Vui lòng nhập nhận định lâm sàng (≥ 5 ký tự) trước khi xác nhận.',
      });
      return;
    }
    const next: PhysicianReviewState = {
      ...reviewState,
      confirmedAt: new Date().toISOString(),
      confirmedByName: user?.displayName ?? 'Bác sĩ đọc ca',
      confirmedByUsername: user?.username ?? 'physician',
    };
    setReviewState(next);
    persistReview(analysis.caseId, next);
    setReviewFeedback({
      kind: 'ok',
      text: `Đã xác nhận nhận định lúc ${new Date(next.confirmedAt!).toLocaleString('vi-VN')}.`,
    });
  };

  const handleExportReport = (opts?: { exportedByPatient?: boolean; patientNote?: string }) => {
    if (!analysis || !derived) return;
    const isPatientExport = Boolean(opts?.exportedByPatient);
    const outcome = exportMobileClinicalReport({
      analysis,
      subjectCode: saveSubjectCode || (analysisSource === 'csv' && csvFileName ? csvFileName : analysis.caseId),
      isDemonstrationData: derived.isDemonstrationData,
      dataOriginLabel: derived.dataOriginLabel,
      recordedChannels: derived.recordedChannels,
      unavailableChannels: derived.unavailableChannels,
      totalDurationSec: derived.totalDurationSec,
      usableDurationSec: derived.usableDurationSec,
      filterDescription: derived.filterDescription,
      channelQuality: derived.qualityAssessment.channels,
      annotations: derived.annotations,
      bsiPairs: derived.bsiPairs,
      review: reviewState,
      reviewerName: user?.displayName ?? (isPatientExport ? 'Người dùng' : 'Bác sĩ đọc ca'),
      reviewerUsername: user?.username ?? (isPatientExport ? 'patient' : 'physician'),
      isVerifiedReviewer: derived.isVerifiedReviewer,
      exportedByPatient: isPatientExport,
      patientNote: opts?.patientNote ?? '',
      aiSuppressed: derived.aiSuppressedByQuality,
      hasValidChannels: derived.hasValidChannels,
      suppressionReasonVi: derived.suppressionReasonVi,
      svgElement: waveformSvgRef.current,
    });
    if (isPatientExport) {
      setSaveFeedback({
        kind: 'ok',
        text:
          outcome === 'opened'
            ? 'Đã mở & tải báo cáo đầy đủ kèm hình ảnh sóng não để bạn mang đi khám / gửi bác sĩ.'
            : 'Đã tải xuống báo cáo đầy đủ kèm hình ảnh sóng não để bạn mang đi khám / gửi bác sĩ.',
      });
    } else {
      setReviewFeedback({
        kind: 'ok',
        text:
          outcome === 'opened'
            ? 'Đã mở & tải báo cáo HTML lâm sàng 7 mục kèm ảnh sóng SVG.'
            : 'Đã tải xuống báo cáo HTML lâm sàng 7 mục kèm ảnh sóng SVG.',
      });
    }
  };

  const ensureSavedForPatient = async (
    patientNote: string,
  ): Promise<{ datasetId: string; sampleId: string }> => {
    if (!analysis) {
      throw new Error('Chưa có kết quả đo sóng não để lưu.');
    }
    if (savedDatasetId && savedSampleId) {
      return { datasetId: savedDatasetId, sampleId: savedSampleId };
    }
    const friendlyTitle =
      analysisSource === 'csv' && csvFileName
        ? `Bản đo sóng não · ${csvFileName}`
        : `Bản đo sóng não · ${PATIENT_MOBILE_SAMPLE_LABELS[analysis.caseId]?.label ?? 'Bản ghi cá nhân'}`;

    const res = await qeegApi.saveToPlatform({
      title: friendlyTitle.slice(0, 190),
      clinicalCategory: analysis.clinicalCategory,
      groundTruthLabel: analysis.classificationLabel,
      split: 'TRAIN',
      subjectCode: saveSubjectCode.trim() || `NL-${Date.now().toString().slice(-4)}`,
      clinicalNote:
        patientNote.trim() ||
        'Bản đo sóng não cá nhân — người dùng lưu để theo dõi hoặc gửi bác sĩ xem.',
      deidentifiedConfirmed: true,
      analysis,
    });
    setSavedDatasetId(res.dataset.id);
    setSavedSampleId(res.sample.id);
    void queryClient.invalidateQueries({ queryKey: ['eeg-datasets'] });
    return { datasetId: res.dataset.id, sampleId: res.sample.id };
  };

  const handlePatientSaveSimple = async (patientNote: string) => {
    if (!analysis) return;
    setPatientSavingBusy(true);
    setSaveFeedback(null);
    try {
      await ensureSavedForPatient(patientNote);
      setSaveFeedback({
        kind: 'ok',
        text: 'Đã lưu bản đo vào Lịch sử của bạn (kèm đầy đủ dữ liệu gốc cho bác sĩ).',
      });
    } catch (e) {
      setSaveFeedback({ kind: 'err', text: errorMessage(e) });
    } finally {
      setPatientSavingBusy(false);
    }
  };

  const handlePatientSendToDoctor = async (patientNote: string) => {
    if (!analysis) return;
    setSendingToDoctorBusy(true);
    setSaveFeedback(null);
    try {
      const { datasetId, sampleId } = await ensureSavedForPatient(patientNote);
      const noteQuery = patientNote.trim()
        ? `&note=${encodeURIComponent(patientNote.trim().slice(0, 500))}`
        : '';
      navigate(
        `/consult?ask=1&sampleId=${encodeURIComponent(sampleId)}&datasetId=${encodeURIComponent(datasetId)}&category=${encodeURIComponent(analysis.clinicalCategory)}${noteQuery}`,
      );
    } catch (e) {
      setSaveFeedback({ kind: 'err', text: errorMessage(e) });
    } finally {
      setSendingToDoctorBusy(false);
    }
  };

  const handlePatientShareWithDoctor = async (doctorUsername: string, patientNote: string) => {
    if (!analysis) return;
    const clean = doctorUsername.trim().replace(/^@/, '');
    if (!clean) return;
    setSharingDoctorBusy(true);
    setSaveFeedback(null);
    try {
      const { datasetId } = await ensureSavedForPatient(patientNote);
      await eegDatasetsApi.grantConsent(datasetId, clean);
      setSharedDoctorUsernames((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
      void queryClient.invalidateQueries({ queryKey: ['eeg-datasets'] });
      setSaveFeedback({
        kind: 'ok',
        text: `Đã cấp quyền cho bác sĩ @${clean} xem bản ghi sóng gốc của bạn.`,
      });
    } catch (e) {
      setSaveFeedback({ kind: 'err', text: errorMessage(e) });
    } finally {
      setSharingDoctorBusy(false);
    }
  };

  return (
    <div className="px-3.5 pt-3.5 pb-6 space-y-3">
      {/* Main Sub-Tab Bar */}
      <div className="flex items-center justify-between gap-2">
        <PillTabs<EegSubTab>
          items={
            isProfessional
              ? [
                  { id: 'analyze', label: 'Phân tích' },
                  { id: 'device', label: 'Thiết bị' },
                  { id: 'saved', label: 'Đã lưu' },
                ]
              : [
                  { id: 'analyze', label: 'Kiểm tra' },
                  { id: 'device', label: 'Thiết bị' },
                  { id: 'saved', label: 'Lịch sử' },
                ]
          }
          value={subTab}
          onChange={setSubTab}
          dark={isProfessional}
        />
      </div>

      {/* =================================================================== */}
      {/* SUB-TAB 1: Abstracted Patient View (General) / 5-Tab Clinical (Pro) */}
      {/* =================================================================== */}
      {subTab === 'analyze' && (
        <div className="space-y-2.5">
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={handleCsvPick}
          />

          {!isProfessional ? (
            <PatientEegMobileView
              analysis={analysis}
              analyzing={analyzing}
              err={err}
              analysisSource={analysisSource}
              csvFileName={csvFileName}
              caseId={caseId}
              isDemonstrationData={derived ? derived.isDemonstrationData !== false : true}
              aiSuppressedByQuality={Boolean(derived?.aiSuppressedByQuality)}
              qualityScore={
                analysis?.signalQuality?.overallScore ??
                analysis?.biomarkers.signalQualityScore ??
                0.92
              }
              savedDatasetId={savedDatasetId}
              savingBusy={patientSavingBusy}
              sendingToDoctorBusy={sendingToDoctorBusy}
              sharingDoctorBusy={sharingDoctorBusy}
              sharedDoctorUsernames={sharedDoctorUsernames}
              feedback={saveFeedback}
              onTriggerCsvPick={() => csvInputRef.current?.click()}
              onSelectCase={handleSelectCase}
              onSaveSimple={(note) => {
                void handlePatientSaveSimple(note);
              }}
              onSendToDoctor={(note) => {
                void handlePatientSendToDoctor(note);
              }}
              onShareWithDoctor={(doc, note) => {
                void handlePatientShareWithDoctor(doc, note);
              }}
              onExportDoctorReport={(note) =>
                handleExportReport({ exportedByPatient: true, patientNote: note })
              }
              onOpenSavedTab={() => setSubTab('saved')}
            />
          ) : (
            <>

          {/* Compact 1-Row Mobile Toolbar: Tải CSV | Kho mẫu ▾ | Bộ lọc ▾ */}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => csvInputRef.current?.click()}
              aria-label="Tải tệp CSV"
              className={cn(
                'inline-flex items-center justify-center gap-1.5 h-10 rounded-xl border px-2 text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer truncate',
                analysisSource === 'csv'
                  ? 'border-[#16A34A] bg-[#16A34A] text-white'
                  : 'border-[#DCE6DF] bg-white text-[#15803D] hover:border-[#16A34A]',
              )}
            >
              <FileUp className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">Tải CSV</span>
            </button>

            <button
              type="button"
              onClick={() => setSampleSheetOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={sampleSheetOpen}
              className={cn(
                'inline-flex items-center justify-center gap-1 h-10 rounded-xl border px-2 text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer min-w-0',
                analysisSource === 'case'
                  ? 'border-[#86EFAC] bg-[#ECFDF3] text-[#15803D]'
                  : 'border-[#DCE6DF] bg-white text-[#374151]',
              )}
            >
              <span className="truncate">Kho mẫu</span>
              <ChevronDown className="size-3.5 shrink-0" aria-hidden />
            </button>

            <button
              type="button"
              onClick={() => setFilterDrawerOpen((v) => !v)}
              aria-expanded={filterDrawerOpen}
              className={cn(
                'inline-flex items-center justify-center gap-1 h-10 rounded-xl border px-2 text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer',
                filterDrawerOpen
                  ? 'border-[#16A34A] bg-[#ECFDF3] text-[#15803D]'
                  : 'border-[#DCE6DF] bg-white text-[#374151]',
              )}
            >
              <SlidersHorizontal className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">Bộ lọc</span>
              <ChevronDown
                className={cn('size-3 shrink-0 transition-transform', filterDrawerOpen && 'rotate-180')}
                aria-hidden
              />
            </button>
          </div>

          {/* Collapsible Filter & Sampling Rate Drawer */}
          {filterDrawerOpen && (
            <div className="rounded-2xl border border-[#86EFAC] bg-[#FAFDFB] p-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#111827]">Cài đặt đọc &amp; Bộ lọc EEG</span>
                <button
                  type="button"
                  onClick={() => setFilterDrawerOpen(false)}
                  aria-label="Đóng bộ lọc"
                  className="flex size-8 items-center justify-center rounded-full text-[#5B6860] cursor-pointer"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label htmlFor="mob-qeeg-win" className="text-[11px] font-medium text-[#5B6860] block">
                    Cửa sổ phân tích
                  </label>
                  <select
                    id="mob-qeeg-win"
                    value={timeWindowSec}
                    onChange={(e) => setTimeWindowSec(Number(e.target.value))}
                    className="h-10 w-full rounded-xl border border-[#DCE6DF] bg-white px-2.5 font-mono text-xs text-[#111827]"
                  >
                    <option value={4}>4 giây</option>
                    <option value={6}>6 giây</option>
                    <option value={8}>8 giây</option>
                    <option value={10}>10 giây</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="mob-qeeg-fs" className="text-[11px] font-medium text-[#5B6860] block">
                    Tần số CSV
                  </label>
                  <select
                    id="mob-qeeg-fs"
                    value={csvSamplingMode === 'AUTO' ? 'AUTO' : String(csvSamplingHz)}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (v === 'AUTO') {
                        setCsvSamplingMode('AUTO');
                      } else {
                        setCsvSamplingMode('MANUAL');
                        setCsvSamplingHz(Number(v));
                      }
                    }}
                    className="h-10 w-full rounded-xl border border-[#DCE6DF] bg-white px-2.5 font-mono text-xs text-[#111827]"
                  >
                    <option value="AUTO">Tự động từ cột time</option>
                    <option value="250">250 Hz</option>
                    <option value="256">256 Hz</option>
                    <option value="500">500 Hz</option>
                    <option value="1000">1000 Hz</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[#111827] cursor-pointer min-h-[40px]">
                  <input
                    type="checkbox"
                    checked={notch50Hz}
                    onChange={(e) => setNotch50Hz(e.target.checked)}
                    className="size-4 accent-[#16A34A]"
                  />
                  <span>Notch 50 Hz</span>
                </label>

                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => {
                    setFilterDrawerOpen(false);
                    if (analysisSource === 'csv' && csvFileName && csvTextCache) {
                      void runCsvAnalysis(csvFileName, csvTextCache);
                    } else {
                      loadedQueryKeyRef.current = null;
                      setAnalyzing(true);
                      qeegApi
                        .analyzeCase({ caseId, timeWindowSec, notch50Hz, fastScore: 0 })
                        .then((res) => {
                          loadedQueryKeyRef.current = `${caseId}|${timeWindowSec}|${notch50Hz ? 1 : 0}`;
                          syncAfterAnalysis(res, 'case');
                        })
                        .catch((e) => setErr(errorMessage(e)))
                        .finally(() => setAnalyzing(false));
                    }
                  }}
                  className="inline-flex items-center gap-1.5 h-10 rounded-full bg-[#16A34A] px-4 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="size-3.5" aria-hidden />
                  <span>Áp dụng</span>
                </button>
              </div>
            </div>
          )}

          {/* Active CSV indicator pill */}
          {analysisSource === 'csv' && csvFileName && (
            <div className="flex items-center justify-between gap-2 rounded-full border border-[#BBF7D0] bg-[#ECFDF3] px-3.5 py-1.5 text-xs text-[#15803D]">
              <span className="truncate font-medium">CSV: {csvFileName}</span>
              <button
                type="button"
                onClick={() => handleSelectCase(caseId)}
                aria-label="Quay về mẫu chuẩn"
                className="flex size-7 shrink-0 items-center justify-center rounded-full hover:bg-[#16A34A]/15 cursor-pointer"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </div>
          )}

          {err && (
            <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {err}
            </div>
          )}

          {analyzing && !analysis ? (
            <Spinner label="Đang đọc tín hiệu..." />
          ) : analysis && derived ? (
            <>
              {/* Thin Demonstration Notice */}
              {derived.isDemonstrationData !== false && (
                <div
                  role="status"
                  className="flex items-start gap-1.5 rounded-xl border border-amber-200 bg-amber-50/85 px-3 py-1.5 text-[10.5px] leading-snug font-medium text-amber-900"
                >
                  <ShieldAlert className="size-3.5 text-amber-700 shrink-0 mt-0.5" aria-hidden />
                  <span>
                    Dữ liệu mô phỏng — Chỉ minh họa, không dùng cho quyết định lâm sàng.
                  </span>
                </div>
              )}

              {/* Compact Context Line + 5 Clinical Tabs (Role=Tablist) */}
              <div className="rounded-2xl border border-[#DCE6DF] bg-white overflow-hidden">
                <div className="px-3 py-1.5 bg-[#FAFDFB] border-b border-[#EDF3EF] flex items-center justify-between gap-1.5 text-[10.5px]">
                  <span className="font-mono font-semibold text-[#111827] truncate min-w-0">
                    {analysisSource === 'csv' && csvFileName ? csvFileName : analysis.caseId}
                  </span>
                  <span className="font-mono text-[#374151] shrink-0 whitespace-nowrap tabular-nums">
                    {analysis.samplingRateHz} Hz · {derived.recordedChannels.length} kênh ·{' '}
                    <span
                      className={cn(
                        'font-semibold',
                        derived.aiSuppressedByQuality ? 'text-red-700' : 'text-[#15803D]',
                      )}
                    >
                      Chất lượng {derived.qualityPct}%
                    </span>
                  </span>
                </div>

                <div
                  ref={tabScrollRef}
                  role="tablist"
                  aria-label="Các mục đọc EEG lâm sàng"
                  className="flex items-center gap-1 overflow-x-auto no-scrollbar px-2 py-1.5"
                >
                  {CLINICAL_SECTION_TABS.map((tab) => {
                    const active = clinicalTab === tab.id;
                    const showAiDot =
                      tab.id === 'ai' &&
                      (derived.patternPresentation.tone !== 'neutral' ||
                        derived.aiSuppressedByQuality);
                    const showReviewCheck = tab.id === 'review' && Boolean(reviewState.confirmedAt);
                    return (
                      <button
                        key={tab.id}
                        id={`mob-tab-${tab.id}`}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        aria-controls={`mob-sec-${tab.id}`}
                        onClick={() => setClinicalTab(tab.id)}
                        className={cn(
                          'shrink-0 inline-flex items-center gap-1.5 rounded-full px-3 h-10 text-xs transition-colors whitespace-nowrap cursor-pointer',
                          active
                            ? isProfessional
                              ? 'bg-[#14532D] text-white font-semibold'
                              : 'bg-[#16A34A] text-white font-semibold'
                            : 'bg-[#F5FAF7] text-[#4B5563] font-medium border border-[#DCE6DF]',
                        )}
                      >
                        <span>{tab.label}</span>
                        {showAiDot && (
                          <span className="size-1.5 rounded-full bg-amber-400 shrink-0" aria-hidden />
                        )}
                        {showReviewCheck && (
                          <CheckCircle2
                            className={cn('size-3.5 shrink-0', active ? 'text-white' : 'text-[#16A34A]')}
                            aria-hidden
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* =========================================================== */}
              {/* TAB 1: TỔNG QUAN                                            */}
              {/* =========================================================== */}
              {clinicalTab === 'overview' && (
                <section
                  id="mob-sec-overview"
                  role="tabpanel"
                  aria-labelledby="mob-tab-overview"
                  className="rounded-2xl border border-[#DCE6DF] bg-white p-3.5 space-y-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-[#111827]">1. Tổng quan bản ghi</h2>
                    <span className="font-mono text-[11px] text-[#5B6860] truncate">
                      {derived.dataOriginLabel}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="min-w-0">
                      <span className="text-[11px] text-[#5B6860] block">Mã bản ghi</span>
                      <strong className="font-mono text-[#111827] truncate block">
                        {analysisSource === 'csv' && csvFileName ? csvFileName : analysis.caseId}
                      </strong>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-[#5B6860] block">Thời lượng / Khả dụng</span>
                      <strong className="font-mono text-[#111827]">
                        {derived.totalDurationSec.toFixed(1)} s ({derived.usableDurationSec.toFixed(1)} s)
                      </strong>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-[#5B6860] block">Tần số lấy mẫu</span>
                      <strong className="font-mono text-[#111827]">
                        {analysis.samplingRateHz} Hz
                        {analysis.samplingRateSource === 'CSV_TIMESTAMP' ? ' (tự động)' : ''}
                      </strong>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-[#5B6860] block">Kênh &amp; Montage</span>
                      <strong className="text-[#111827]">
                        {derived.recordedChannels.length} kênh · 10–20 rút gọn
                      </strong>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-[#5B6860] block">Tham chiếu</span>
                      <strong className="text-[#111827]">
                        {analysis.filterConfig?.reference || 'CAR'} · Vật lý:{' '}
                        {analysis.filterConfig?.physicalReference || 'Chưa có dữ liệu'}
                      </strong>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-[#5B6860] block">Cấu hình lọc</span>
                      <strong className="text-[#111827]">{derived.filterDescription}</strong>
                    </div>
                  </div>

                  {/* Signal Quality 6 Channels */}
                  <div className="pt-3 border-t border-[#EDF3EF] space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[#111827]">Chất lượng tín hiệu 6 kênh</span>
                      <span
                        className={cn(
                          'rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold',
                          derived.aiSuppressedByQuality
                            ? 'border-red-200 bg-red-50 text-red-700'
                            : 'border-[#BBF7D0] bg-[#ECFDF3] text-[#15803D]',
                        )}
                      >
                        {derived.aiSuppressedByQuality
                          ? `Không đạt chuẩn · ${derived.qualityPct}%`
                          : `Đạt chuẩn · ${derived.qualityPct}%`}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {derived.qualityAssessment.channels.map((ch) => {
                        const st = getChannelStatusMeta(ch.status);
                        return (
                          <span
                            key={ch.channel}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-mono font-semibold',
                              st.chipCls,
                            )}
                          >
                            <span aria-hidden>{ch.status === 'UNAVAILABLE' ? '○' : '●'}</span>
                            <span>{ch.channel}</span>
                            <span className="font-sans font-medium">· {st.label}</span>
                          </span>
                        );
                      })}
                    </div>

                    {(derived.qualityAssessment.hasLineNoiseWarning ||
                      derived.qualityAssessment.hasEmgWarning ||
                      derived.qualityAssessment.hasLowFreqArtifactWarning) && (
                      <p className="text-[11px] text-amber-800 flex items-center gap-1.5">
                        <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
                        <span>
                          {[
                            derived.qualityAssessment.hasLineNoiseWarning && 'Nhiễu 50 Hz',
                            derived.qualityAssessment.hasEmgWarning && 'Nhiễu cơ EMG',
                            derived.qualityAssessment.hasLowFreqArtifactWarning && 'Trôi / chớp mắt',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </p>
                    )}
                  </div>

                  {/* Completely Separate Electrode Impedance Field */}
                  <div className="pt-3 border-t border-[#EDF3EF] flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#5B6860]">
                      Trở kháng điện cực (Electrode Impedance)
                    </span>
                    <strong className="text-[#111827] text-right">
                      Chưa có dữ liệu (Not available)
                    </strong>
                  </div>
                </section>
              )}

              {/* =========================================================== */}
              {/* TAB 2: SÓNG EEG (Lazy Mounted on Active Tab to Save RAM)    */}
              {/* =========================================================== */}
              {clinicalTab === 'waveform' && (
                <section
                  id="mob-sec-waveform"
                  role="tabpanel"
                  aria-labelledby="mob-tab-waveform"
                  className="space-y-2"
                >
                  <MobileClinicalWaveform
                    waveforms={analysis.waveforms}
                    isProfessional={isProfessional}
                    channelQuality={derived.qualityAssessment.channels}
                    annotations={derived.annotations}
                    selectedInterval={selectedInterval}
                    onClearInterval={() => setSelectedInterval(null)}
                    svgRef={waveformSvgRef}
                  />
                </section>
              )}

              {/* =========================================================== */}
              {/* TAB 3: QEEG                                                 */}
              {/* =========================================================== */}
              {clinicalTab === 'qeeg' && (
                <section
                  id="mob-sec-qeeg"
                  role="tabpanel"
                  aria-labelledby="mob-tab-qeeg"
                  className="space-y-3"
                >
                  {/* Scalp Topomap */}
                  <MobileScalpTopomap
                    nodes={analysis.topomap}
                    meanBsi={analysis.biomarkers.meanBsi}
                    meanDar={analysis.biomarkers.meanDar}
                    trafficLight={analysis.trafficLight}
                    recordedChannels={derived.recordedChannels}
                    qualitySuppressed={derived.aiSuppressedByQuality}
                    channelStatuses={Object.fromEntries(
                      derived.qualityAssessment.channels.map((c) => [
                        c.channel.toUpperCase(),
                        c.status,
                      ]),
                    )}
                    isProfessional={isProfessional}
                  />

                  {/* 3 Core Metrics: DAR, BSI + pairs + pdBSI, Alpha Peak */}
                  <div className="rounded-2xl border border-[#DCE6DF] bg-white overflow-hidden">
                    <div className="grid grid-cols-3 divide-x divide-[#EDF3EF]">
                      {/* DAR */}
                      <div className="p-2.5 flex flex-col justify-between min-w-0">
                        <div className="flex items-start justify-between gap-1">
                          <span className="text-[11px] font-bold text-[#111827] leading-tight">
                            DAR
                          </span>
                          <button
                            type="button"
                            onClick={() => setMetricInfoKey('dar')}
                            aria-label="Giải thích chỉ số DAR"
                            className="flex size-7 -mt-1 -mr-1 items-center justify-center rounded-full text-[#15803D] hover:bg-[#ECFDF3] cursor-pointer"
                          >
                            <Info className="size-3.5" aria-hidden />
                          </button>
                        </div>
                        <span className="mt-1 font-mono text-base font-bold text-[#111827] tabular-nums truncate">
                          {derived.aiSuppressedByQuality && !derived.hasValidChannels
                            ? 'N/A'
                            : formatRatio(analysis.biomarkers.meanDar)}
                        </span>
                        <span className="mt-1 text-[10px] leading-tight text-[#5B6860]">
                          {derived.aiSuppressedByQuality
                            ? derived.hasValidChannels
                              ? 'Không tin cậy'
                              : 'N/A — Tín hiệu hỏng'
                            : 'Delta / Alpha'}
                        </span>
                      </div>

                      {/* BSI */}
                      <div className="p-2.5 flex flex-col justify-between min-w-0">
                        <div className="flex items-start justify-between gap-1">
                          <span className="text-[11px] font-bold text-[#111827] leading-tight">
                            BSI
                          </span>
                          <button
                            type="button"
                            onClick={() => setMetricInfoKey('bsi')}
                            aria-label="Giải thích chỉ số BSI"
                            className="flex size-7 -mt-1 -mr-1 items-center justify-center rounded-full text-[#15803D] hover:bg-[#ECFDF3] cursor-pointer"
                          >
                            <Info className="size-3.5" aria-hidden />
                          </button>
                        </div>
                        <span className="mt-1 font-mono text-base font-bold text-[#111827] tabular-nums truncate">
                          {derived.aiSuppressedByQuality && !derived.hasValidChannels
                            ? 'N/A'
                            : analysis.biomarkers.meanBsi.toFixed(2)}
                        </span>
                        <span className="mt-1 text-[10px] leading-tight text-[#5B6860]">
                          {derived.aiSuppressedByQuality
                            ? derived.hasValidChannels
                              ? 'Không tin cậy'
                              : 'N/A — Tín hiệu hỏng'
                            : analysis.pdBsi1To25Hz !== undefined
                              ? `pdBSI ${analysis.pdBsi1To25Hz.toFixed(2)}`
                              : 'Bất đối xứng'}
                        </span>
                      </div>

                      {/* Đỉnh Alpha */}
                      <div className="p-2.5 flex flex-col justify-between min-w-0">
                        <div className="flex items-start justify-between gap-1">
                          <span className="text-[11px] font-bold text-[#111827] leading-tight">
                            Đỉnh Alpha
                          </span>
                          <button
                            type="button"
                            onClick={() => setMetricInfoKey('alphaPeak')}
                            aria-label="Giải thích chỉ số Đỉnh Alpha"
                            className="flex size-7 -mt-1 -mr-1 items-center justify-center rounded-full text-[#15803D] hover:bg-[#ECFDF3] cursor-pointer"
                          >
                            <Info className="size-3.5" aria-hidden />
                          </button>
                        </div>
                        <span className="mt-1 font-mono text-base font-bold text-[#15803D] tabular-nums truncate">
                          {derived.aiSuppressedByQuality &&
                          (!derived.hasValidChannels || analysis.biomarkers.alphaPeakHz <= 0)
                            ? 'N/A'
                            : `${analysis.biomarkers.alphaPeakHz.toFixed(1)}Hz`}
                        </span>
                        <span
                          className={cn(
                            'mt-1 text-[10px] leading-tight',
                            derived.aiSuppressedByQuality || derived.alphaLowOrMasked
                              ? 'font-semibold text-amber-800'
                              : 'text-[#5B6860]',
                          )}
                        >
                          {derived.aiSuppressedByQuality
                            ? derived.hasValidChannels && analysis.biomarkers.alphaPeakHz > 0
                              ? 'Không tin cậy'
                              : 'N/A — Tín hiệu hỏng'
                            : !derived.recordedChannels.some(
                                (ch) => ch.toUpperCase() === 'O1' || ch.toUpperCase() === 'O2',
                              )
                              ? 'Không có kênh O1, O2'
                              : derived.alphaLowOrMasked
                                ? 'Alpha thấp / bị lấn át'
                                : 'O1, O2 (8–13 Hz)'}
                        </span>
                      </div>
                    </div>

                    {/* BSI Pairs + Alpha Masked Full Explanation Strip */}
                    <div className="px-3 py-2 bg-[#FAFDFB] border-t border-[#EDF3EF] space-y-1 text-[11px]">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[#5B6860]">
                        {derived.bsiPairs.map((pair) => (
                          <span key={pair.pair}>
                            {pair.pair}:{' '}
                            <strong className="text-[#111827]">
                              {pair.isAvailable ? pair.bsi.toFixed(2) : 'N/A'}
                            </strong>
                          </span>
                        ))}
                      </div>
                      {!derived.aiSuppressedByQuality && derived.alphaLowOrMasked && (
                        <p className="text-amber-800 font-medium">
                          Biên độ Alpha thấp / bị lấn át bởi sóng chậm.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* PSD 4 Bands (0.5–30 Hz = 100%, Gamma separate) + Welch Curve */}
                  <div className="rounded-2xl border border-[#DCE6DF] bg-white p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-xs font-bold text-[#111827]">
                          Phổ công suất 4 dải tần (PSD)
                        </h3>
                        <p className="text-[10.5px] text-[#5B6860]">
                          0.5–30 Hz = 100%
                          {analysis.psdCurve?.gammaRelRatio !== undefined
                            ? ` · Gamma (30–45 Hz tách riêng): ${(analysis.psdCurve.gammaRelRatio * 100).toFixed(1)}%`
                            : ' · Gamma 30–45 Hz tách riêng'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setMetricInfoKey('psd')}
                        aria-label="Giải thích phổ công suất PSD"
                        className="flex size-8 shrink-0 items-center justify-center rounded-full text-[#15803D] hover:bg-[#ECFDF3] cursor-pointer"
                      >
                        <Info className="size-4" aria-hidden />
                      </button>
                    </div>

                    <div className="space-y-2 text-xs">
                      {(
                        [
                          { label: 'Delta (0.5–4 Hz)', val: analysis.bandPowers.delta, cls: 'bg-[#14532D]' },
                          { label: 'Theta (4–8 Hz)', val: analysis.bandPowers.theta, cls: 'bg-amber-500' },
                          { label: 'Alpha (8–13 Hz)', val: analysis.bandPowers.alpha, cls: 'bg-[#16A34A]' },
                          { label: 'Beta (13–30 Hz)', val: analysis.bandPowers.beta, cls: 'bg-[#0284C7]' },
                        ] as const
                      ).map((b) => {
                        const pct = Math.min(100, Math.max(0, Math.round(b.val * 100)));
                        return (
                          <div key={b.label} className="space-y-0.5">
                            <div className="flex justify-between text-[11px]">
                              <span className="font-medium text-[#5B6860]">{b.label}</span>
                              <span className="font-mono font-semibold text-[#111827] tabular-nums">
                                {pct}%
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-[#EDF3EF] overflow-hidden">
                              <div className={cn('h-full rounded-full', b.cls)} style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <MobilePsdChart
                      curve={derived.psdData.curve}
                      isEstimated={derived.psdData.isEstimated}
                    />
                  </div>

                  {/* Collapsible Advanced Metrics (TAR · wPLI · PRI · 80 Features) */}
                  <div className="rounded-2xl border border-[#DCE6DF] bg-white overflow-hidden">
                    <button
                      type="button"
                      aria-expanded={showAdvancedQeeg}
                      onClick={() => setShowAdvancedQeeg((v) => !v)}
                      className="flex w-full items-center justify-between px-3.5 h-11 text-xs font-bold text-[#111827] cursor-pointer"
                    >
                      <span>Phân tích nâng cao (TAR · wPLI · PRI · 80 đặc trưng)</span>
                      {showAdvancedQeeg ? (
                        <ChevronUp className="size-4 text-[#5B6860]" aria-hidden />
                      ) : (
                        <ChevronDown className="size-4 text-[#5B6860]" aria-hidden />
                      )}
                    </button>

                    {showAdvancedQeeg && (
                      <div className="border-t border-[#EDF3EF] divide-y divide-[#EDF3EF] text-xs">
                        <div className="p-3 flex items-center justify-between gap-2">
                          <div>
                            <strong className="text-[#111827]">TAR (Theta/Alpha)</strong>
                            <p className="text-[11px] text-[#5B6860]">Tăng khi giảm cảnh tỉnh / buồn ngủ</p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-[#111827]">
                              {derived.aiSuppressedByQuality && !derived.hasValidChannels
                                ? 'N/A'
                                : analysis.biomarkers.meanTar.toFixed(2)}
                            </span>
                            <button
                              type="button"
                              onClick={() => setMetricInfoKey('tar')}
                              aria-label="Giải thích chỉ số TAR"
                              className="flex size-8 items-center justify-center rounded-full text-[#15803D]"
                            >
                              <Info className="size-3.5" aria-hidden />
                            </button>
                          </div>
                        </div>

                        <div className="p-3 flex items-center justify-between gap-2">
                          <div>
                            <strong className="text-[#111827]">wPLI (Đồng bộ pha)</strong>
                            <p className="text-[11px] text-[#5B6860]">
                              Thiên lệch trên đoạn ngắn &amp; 6 kênh thưa
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-[#111827]">
                              {derived.aiSuppressedByQuality && !derived.hasValidChannels
                                ? 'N/A'
                                : analysis.biomarkers.wpli.toFixed(2)}
                            </span>
                            <button
                              type="button"
                              onClick={() => setMetricInfoKey('wpli')}
                              aria-label="Giải thích chỉ số wPLI"
                              className="flex size-8 items-center justify-center rounded-full text-[#15803D]"
                            >
                              <Info className="size-3.5" aria-hidden />
                            </button>
                          </div>
                        </div>

                        <div className="p-3 flex items-center justify-between gap-2">
                          <div>
                            <strong className="text-[#111827]">PRI (Chậm/Nhanh)</strong>
                            <p className="text-[11px] text-[#5B6860]">
                              (Delta + Theta) / (Alpha + Beta)
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-[#111827]">
                              {derived.aiSuppressedByQuality && !derived.hasValidChannels
                                ? 'N/A'
                                : analysis.biomarkers.pri.toFixed(2)}
                            </span>
                            <button
                              type="button"
                              onClick={() => setMetricInfoKey('pri')}
                              aria-label="Giải thích chỉ số PRI"
                              className="flex size-8 items-center justify-center rounded-full text-[#15803D]"
                            >
                              <Info className="size-3.5" aria-hidden />
                            </button>
                          </div>
                        </div>

                        <div className="p-3 flex items-center justify-between gap-2">
                          <div>
                            <strong className="text-[#111827]">Vector 80 đặc trưng</strong>
                            <p className="text-[11px] text-[#5B6860]">
                              Phổ/Hjorth 6 kênh · BSI · wPLI ({analysis.latencyMs} ms)
                            </p>
                          </div>
                          <span className="font-mono font-bold text-[#111827]">
                            {analysis.featureVector80.length || 80}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </section>
              )}

              {/* =========================================================== */}
              {/* TAB 4: GỢI Ý AI (4 Calm Blocks, Quality-Locked if Bad)      */}
              {/* =========================================================== */}
              {clinicalTab === 'ai' && (
                <section
                  id="mob-sec-ai"
                  role="tabpanel"
                  aria-labelledby="mob-tab-ai"
                  className={cn(
                    'rounded-2xl border bg-white p-3.5 space-y-3.5',
                    derived.patternPresentation.tone === 'neutral'
                      ? 'border-[#DCE6DF]'
                      : 'border-amber-300 bg-amber-50/20',
                  )}
                >
                  <div className="space-y-1.5 border-b border-[#EDF3EF] pb-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full border border-[#DCE6DF] bg-[#F5FAF7] px-2.5 py-0.5 text-[10.5px] font-medium text-[#5B6860]">
                        Công cụ hỗ trợ — Không phải chẩn đoán lâm sàng
                      </span>
                      <span
                        className={cn(
                          'rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold',
                          derived.patternPresentation.tone === 'neutral'
                            ? 'border-[#BBF7D0] bg-[#ECFDF3] text-[#15803D]'
                            : 'border-amber-300 bg-amber-50 text-amber-900',
                        )}
                      >
                        {derived.patternPresentation.badgeLabel}
                      </span>
                    </div>
                    <h2 className="text-sm font-bold text-[#111827]">
                      {derived.patternPresentation.title}
                    </h2>
                  </div>

                  {/* Block 1: EEG Feature Observations */}
                  <div className="space-y-1 text-xs">
                    <strong className="text-[#111827] block">1. Quan sát đặc trưng EEG</strong>
                    {derived.aiSuppressedByQuality ? (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11.5px] text-amber-950 flex items-start gap-2">
                        <Lock className="size-4 text-amber-700 shrink-0 mt-0.5" aria-hidden />
                        <span>{derived.patternPresentation.observation}</span>
                      </div>
                    ) : (
                      <div className="space-y-1 text-[#374151] leading-relaxed">
                        <p>{derived.patternPresentation.observation}</p>
                        {analysis.decisionReason && (
                          <p className="text-[11px] text-[#5B6860]">
                            Ghi nhận kỹ thuật: {sanitizeNarrative(analysis.decisionReason)}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Block 2: Experimental 5-Class Scores (Locked when poor quality) */}
                  <div className="space-y-1.5 pt-2.5 border-t border-[#EDF3EF] text-xs">
                    <div>
                      <strong className="text-[#111827] block">
                        2. Điểm mô hình thực nghiệm (5 nhóm)
                      </strong>
                      <span className="text-[10.5px] text-[#5B6860]">
                        Chưa hiệu chuẩn xác suất bệnh lý — không thay thế chẩn đoán
                      </span>
                    </div>

                    {derived.aiSuppressedByQuality ? (
                      <div className="rounded-xl border border-amber-200 bg-amber-50/75 p-2.5 text-[11px] text-amber-900 flex items-start gap-2">
                        <Lock className="size-3.5 text-amber-700 shrink-0 mt-0.5" aria-hidden />
                        <span>{derived.suppressionReasonVi}</span>
                      </div>
                    ) : (
                      <div className="space-y-1.5 text-[11px]">
                        {[
                          { label: 'Nền tham chiếu', val: analysis.probabilities.control, bar: 'bg-[#16A34A]' },
                          { label: 'Sóng chậm khu trú (mẫu mạch máu)', val: analysis.probabilities.ischemic, bar: 'bg-amber-600' },
                          { label: 'Sóng chậm biên độ cao (mẫu ICH)', val: analysis.probabilities.hemorrhagic, bar: 'bg-amber-700' },
                          { label: 'Mẫu dạng kịch phát', val: analysis.probabilities.epileptiform, bar: 'bg-amber-500' },
                          { label: 'Giảm cảnh tỉnh / Buồn ngủ', val: analysis.probabilities.cognitiveFatigue, bar: 'bg-slate-500' },
                        ].map((p) => {
                          const pct = Math.max(0, Math.min(100, Math.round(p.val * 100)));
                          return (
                            <div key={p.label} className="space-y-0.5">
                              <div className="flex justify-between">
                                <span className="text-[#5B6860]">{p.label}</span>
                                <span className="font-mono font-semibold text-[#111827] tabular-nums">
                                  {(p.val * 100).toFixed(1)}%
                                </span>
                              </div>
                              <div className="h-1.5 rounded-full bg-[#EDF3EF] overflow-hidden">
                                <div className={cn('h-full rounded-full', p.bar)} style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Block 3: Validation Status & Demonstration Notice */}
                  <div className="space-y-1 pt-2.5 border-t border-[#EDF3EF] text-xs">
                    <strong className="text-[#111827] block">
                      3. Tình trạng xác thực &amp; dữ liệu mô phỏng
                    </strong>
                    <p className="text-[11px] text-[#5B6860] leading-relaxed">
                      Thuật toán phân loại thực nghiệm 5 nhóm chưa qua thử nghiệm kiểm định lâm sàng đa trung tâm.
                      {derived.isDemonstrationData !== false && (
                        <>
                          {' '}
                          <strong className="text-amber-800">Dữ liệu mô phỏng</strong> — chỉ dùng minh họa quy trình.
                        </>
                      )}
                    </p>
                  </div>

                  {/* Block 4: 6-Channel Limitations + Manual LKW Input */}
                  <div className="space-y-2 pt-2.5 border-t border-[#EDF3EF] text-xs">
                    <strong className="text-[#111827] block">
                      4. Giới hạn 6 kênh &amp; Bối cảnh lâm sàng
                    </strong>
                    <p className="text-[11px] text-[#5B6860] leading-relaxed">
                      Hệ 6 kênh không thể chẩn đoán phân biệt nhồi máu/xuất huyết, tắc mạch lớn hay tự chỉ định tPA khi chưa thăm khám thần kinh và chụp CT/CTA sọ não.
                    </p>

                    <div className="space-y-1">
                      <label htmlFor="mob-lkw-input" className="text-[11px] font-semibold text-[#111827] block">
                        Thời điểm khởi phát (Last Known Well):{' '}
                        <span className="font-normal text-[#5B6860]">
                          {reviewState.lastKnownWellText.trim() || 'Chưa có dữ liệu'}
                        </span>
                      </label>
                      <input
                        id="mob-lkw-input"
                        type="text"
                        value={reviewState.lastKnownWellText}
                        onChange={(e) => {
                          const next = { ...reviewState, lastKnownWellText: e.target.value };
                          setReviewState(next);
                          persistReview(analysis.caseId, next);
                        }}
                        placeholder="Chưa có dữ liệu (Bác sĩ nhập tay nếu có)"
                        className="w-full h-10 rounded-xl border border-[#DCE6DF] bg-[#F5FAF7] px-3 text-xs text-[#111827] focus:bg-white focus:border-[#16A34A] focus:outline-none"
                      />
                    </div>

                    <p className="rounded-xl border border-[#DCE6DF] bg-[#F5FAF7] px-3 py-2 text-[11px] text-[#111827]">
                      <strong>Khuyến nghị quy trình:</strong>{' '}
                      {derived.aiSuppressedByQuality
                        ? 'Kiểm tra điện cực, nguồn nhiễu 50 Hz và ghi lại tối thiểu 4 kênh sạch trước khi diễn giải.'
                        : analysis.trafficLight === 'red' || analysis.trafficLight === 'purple'
                          ? 'Nếu có dấu hiệu thần kinh khu trú cấp tính, kích hoạt quy trình cấp cứu dưới giám sát bác sĩ và chỉ định CT sọ não.'
                          : 'Đối chiếu triệu chứng lâm sàng, thuốc đang dùng và đo EEG chuẩn 10–20 (19 kênh) khi cần.'}
                    </p>

                    {!isProfessional && (
                      <Link
                        to="/consult?ask=1"
                        className="flex w-full items-center justify-center gap-2 h-11 rounded-full bg-[#16A34A] text-xs font-semibold text-white"
                      >
                        <Stethoscope className="size-4" aria-hidden />
                        <span>Hỏi bác sĩ về bản đo này</span>
                      </Link>
                    )}
                  </div>
                </section>
              )}

              {/* =========================================================== */}
              {/* TAB 5: NHẬN ĐỊNH (Physician Review & Report)                */}
              {/* =========================================================== */}
              {clinicalTab === 'review' && (
                <section
                  id="mob-sec-review"
                  role="tabpanel"
                  aria-labelledby="mob-tab-review"
                  className="space-y-3"
                >
                  {saveFeedback && (
                    <div
                      role="status"
                      className={cn(
                        'rounded-2xl border px-3.5 py-2.5 text-xs font-medium',
                        saveFeedback.kind === 'err'
                          ? 'border-red-200 bg-red-50 text-red-700'
                          : 'border-[#BBF7D0] bg-[#ECFDF3] text-[#15803D]',
                      )}
                    >
                      {saveFeedback.text}
                    </div>
                  )}
                  {reviewFeedback && (
                    <div
                      role="status"
                      className={cn(
                        'rounded-2xl border px-3.5 py-2.5 text-xs font-medium',
                        reviewFeedback.kind === 'err'
                          ? 'border-red-200 bg-red-50 text-red-700'
                          : 'border-[#BBF7D0] bg-[#ECFDF3] text-[#15803D]',
                      )}
                    >
                      {reviewFeedback.text}
                    </div>
                  )}

                  {/* Marked Segment Chips (Tap to jump to Tab 2 Waveform) */}
                  <div className="rounded-2xl border border-[#DCE6DF] bg-white p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold text-[#111827]">
                        Đoạn sóng đánh dấu ({derived.annotations.length})
                      </h3>
                      <button
                        type="button"
                        onClick={() => setClinicalTab('waveform')}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#15803D] cursor-pointer"
                      >
                        <BookmarkPlus className="size-3.5" aria-hidden />
                        <span>Soi sóng</span>
                      </button>
                    </div>

                    {derived.annotations.length === 0 ? (
                      <p className="text-[11px] text-[#5B6860]">
                        Không có đoạn nhiễu/bất thường đánh dấu riêng trên đoạn này.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {derived.annotations.map((ann) => (
                          <button
                            key={ann.id}
                            type="button"
                            onClick={() => {
                              setSelectedInterval({ startSec: ann.startSec, endSec: ann.endSec });
                              setClinicalTab('waveform');
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE6DF] bg-[#F5FAF7] px-3 min-h-[36px] text-[11px] text-[#111827] hover:border-[#16A34A] cursor-pointer"
                          >
                            <span className="font-mono font-bold text-[#15803D]">
                              {ann.startSec.toFixed(1)}–{ann.endSec.toFixed(1)}s
                            </span>
                            <span className="truncate max-w-[160px]">{ann.label}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Read-only Automated Summary */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 space-y-1.5 text-xs">
                    <strong className="text-slate-800 block">
                      Tóm tắt tự động (Chỉ đọc — Chưa xác thực)
                    </strong>
                    <p className="text-[11.5px] text-slate-700 leading-relaxed">
                      {derived.patternPresentation.observation}
                    </p>
                    <p className="font-mono text-[11px] text-slate-600">
                      {derived.aiSuppressedByQuality && !derived.hasValidChannels
                        ? 'QEEG: N/A — Tín hiệu hỏng'
                        : `DAR ${analysis.biomarkers.meanDar.toFixed(2)} · BSI ${analysis.biomarkers.meanBsi.toFixed(2)} · Alpha ${analysis.biomarkers.alphaPeakHz.toFixed(1)} Hz`}
                    </p>
                  </div>

                  {/* Physician Interpretation (EMPTY by default — NEVER pre-filled with AI) */}
                  <div className="rounded-2xl border border-[#16A34A]/60 bg-white p-3.5 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-[#15803D]">Nhận định chuyên môn của Bác sĩ</strong>
                      <button
                        type="button"
                        onClick={() => setShowExtraReviewFields((v) => !v)}
                        className="text-[11px] font-semibold text-[#15803D] cursor-pointer"
                      >
                        {showExtraReviewFields ? 'Thu gọn' : '+ Ghi chú phụ'}
                      </button>
                    </div>

                    <textarea
                      rows={3}
                      aria-label="Nhận định chuyên môn của Bác sĩ"
                      value={reviewState.backgroundAndFindings}
                      onChange={(e) => {
                        const next = {
                          ...reviewState,
                          backgroundAndFindings: e.target.value,
                          confirmedAt: null,
                        };
                        setReviewState(next);
                        persistReview(analysis.caseId, next);
                      }}
                      placeholder="Bác sĩ tự mô tả nhịp nền, đáp ứng Alpha, sóng chậm hoặc hoạt động bất thường..."
                      className="w-full rounded-xl border border-[#DCE6DF] bg-[#FAFDFB] p-3 text-xs text-[#111827] focus:bg-white focus:border-[#16A34A] focus:outline-none resize-none"
                    />

                    {showExtraReviewFields && (
                      <div className="space-y-2">
                        <textarea
                          rows={2}
                          value={reviewState.artifactAndTechnicalLimits}
                          onChange={(e) => {
                            const next = {
                              ...reviewState,
                              artifactAndTechnicalLimits: e.target.value,
                              confirmedAt: null,
                            };
                            setReviewState(next);
                            persistReview(analysis.caseId, next);
                          }}
                          placeholder="Đánh giá nhiễu (EMG, 50 Hz, chớp mắt) & giới hạn 6 kênh..."
                          className="w-full rounded-xl border border-[#DCE6DF] bg-[#FAFDFB] p-2.5 text-xs text-[#111827] focus:bg-white focus:border-[#16A34A] focus:outline-none resize-none"
                        />
                        <textarea
                          rows={2}
                          value={reviewState.conclusionAndPlan}
                          onChange={(e) => {
                            const next = {
                              ...reviewState,
                              conclusionAndPlan: e.target.value,
                              confirmedAt: null,
                            };
                            setReviewState(next);
                            persistReview(analysis.caseId, next);
                          }}
                          placeholder="Kết luận & Đề xuất theo dõi (CT/MRI, EEG 19 kênh)..."
                          className="w-full rounded-xl border border-[#DCE6DF] bg-[#FAFDFB] p-2.5 text-xs text-[#111827] focus:bg-white focus:border-[#16A34A] focus:outline-none resize-none"
                        />
                      </div>
                    )}

                    {/* Reader Identity & Timestamp */}
                    <div className="pt-2 border-t border-[#EDF3EF] space-y-0.5 text-[11px] text-[#5B6860]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <strong className="text-[#111827]">
                          {user?.displayName || 'Người đọc bản ghi'}
                        </strong>
                        {(derived.isVerifiedReviewer || isProfessional) && (
                          <span className="rounded-full border border-[#BBF7D0] bg-[#ECFDF3] px-2 py-0.5 text-[10px] font-semibold text-[#15803D]">
                            Đã xác minh chuyên môn
                          </span>
                        )}
                      </div>
                      <p className="font-mono text-[10.5px]">
                        {reviewState.confirmedAt
                          ? `Đã xác nhận lúc: ${new Date(reviewState.confirmedAt).toLocaleString('vi-VN')}`
                          : 'Bản nháp chưa ký xác nhận'}
                      </p>
                    </div>

                    {/* 3 Action Buttons (>= 44px touch targets) */}
                    <div className="space-y-2 pt-1">
                      <button
                        type="button"
                        onClick={handleConfirmReview}
                        className="flex w-full items-center justify-center gap-1.5 h-11 rounded-full bg-[#16A34A] text-xs font-semibold text-white active:scale-[0.98] transition-transform cursor-pointer"
                      >
                        <CheckCircle2 className="size-4" aria-hidden />
                        <span>Xác nhận nhận định</span>
                      </button>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSaveFeedback(null);
                            if (reviewState.confirmedAt && !saveNote.trim()) {
                              setSaveNote(
                                `[BS ${reviewState.confirmedByName ?? user?.displayName ?? 'Chuyên gia'} xác nhận] ${reviewState.backgroundAndFindings.trim()}`,
                              );
                            }
                            setSaveSheetOpen(true);
                          }}
                          className="flex items-center justify-center gap-1.5 h-11 rounded-full border border-[#DCE6DF] bg-[#F5FAF7] text-xs font-semibold text-[#111827] cursor-pointer"
                        >
                          <Check className="size-3.5 text-[#16A34A]" aria-hidden />
                          <span>{savedDatasetId ? 'Đã lưu' : 'Lưu bản ghi'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleExportReport()}
                          className="flex items-center justify-center gap-1.5 h-11 rounded-full border border-[#DCE6DF] bg-white text-xs font-semibold text-[#15803D] cursor-pointer"
                        >
                          <FileDown className="size-3.5" aria-hidden />
                          <span>Xuất báo cáo</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {/* Sequential Footer: ← Trước | Tiếp theo → */}
              <div className="grid grid-cols-2 gap-2 pt-0.5">
                {prevTab ? (
                  <button
                    type="button"
                    onClick={() => setClinicalTab(prevTab.id)}
                    className="inline-flex items-center justify-center gap-1.5 h-11 rounded-full border border-[#DCE6DF] bg-white px-3 text-xs font-semibold text-[#374151] active:scale-[0.98] cursor-pointer truncate"
                  >
                    <ArrowLeft className="size-3.5 shrink-0" aria-hidden />
                    <span className="truncate">Trước: {prevTab.label}</span>
                  </button>
                ) : (
                  <div />
                )}

                {nextTab ? (
                  <button
                    type="button"
                    onClick={() => setClinicalTab(nextTab.id)}
                    className="inline-flex items-center justify-center gap-1.5 h-11 rounded-full border border-[#BBF7D0] bg-[#ECFDF3] px-3 text-xs font-semibold text-[#15803D] active:scale-[0.98] cursor-pointer truncate"
                  >
                    <span className="truncate">Tiếp theo: {nextTab.label}</span>
                    <ArrowRight className="size-3.5 shrink-0" aria-hidden />
                  </button>
                ) : (
                  <div className="flex items-center justify-center h-11 rounded-full bg-[#F5FAF7] text-[11px] font-semibold text-[#15803D]">
                    Hoàn tất 5 mục
                  </div>
                )}
              </div>
            </>
          ) : null}

          {/* BottomSheet: Kho mẫu EEG */}
          <BottomSheet
            open={sampleSheetOpen}
            onClose={() => setSampleSheetOpen(false)}
            title="Kho mẫu EEG"
          >
            <div className="space-y-4 text-xs">
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#5B6860]">
                  Tình huống mẫu mô phỏng (Không phải phân loại chẩn đoán)
                </p>
                <div className="space-y-1.5">
                  {SIMULATED_SAMPLE_ITEMS.map((item) => {
                    const active = analysisSource === 'case' && caseId === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-case-id={item.id}
                        onClick={() => handleSelectCase(item.id)}
                        className={cn(
                          'w-full text-left rounded-2xl border p-3 flex items-center justify-between gap-2 cursor-pointer transition-colors',
                          active
                            ? 'border-[#16A34A] bg-[#ECFDF3] text-[#15803D]'
                            : 'border-[#DCE6DF] bg-white text-[#111827]',
                        )}
                      >
                        <div className="min-w-0">
                          <strong className="block text-xs">{item.label}</strong>
                          <span className="text-[11px] text-[#5B6860] block mt-0.5">
                            {item.hint}
                          </span>
                        </div>
                        {active && <CheckCircle2 className="size-4 shrink-0 text-[#16A34A]" aria-hidden />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-[#EDF3EF]">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#5B6860]">
                  Mẫu tệp phần cứng
                </p>
                {HARDWARE_SAMPLE_ITEMS.map((item) => {
                  const active = analysisSource === 'case' && caseId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-case-id={item.id}
                      onClick={() => handleSelectCase(item.id)}
                      className={cn(
                        'w-full text-left rounded-2xl border p-3 flex items-center justify-between gap-2 cursor-pointer transition-colors',
                        active
                          ? 'border-[#16A34A] bg-[#ECFDF3] text-[#15803D]'
                          : 'border-[#DCE6DF] bg-white text-[#111827]',
                      )}
                    >
                      <div className="min-w-0">
                        <strong className="block text-xs">{item.label}</strong>
                        <span className="text-[11px] text-[#5B6860] block mt-0.5">{item.hint}</span>
                      </div>
                      {active && <CheckCircle2 className="size-4 shrink-0 text-[#16A34A]" aria-hidden />}
                    </button>
                  );
                })}
              </div>
            </div>
          </BottomSheet>

          {/* BottomSheet: Metric Evidence & Formula Info */}
          <BottomSheet
            open={Boolean(metricInfoKey)}
            onClose={() => setMetricInfoKey(null)}
            title={metricInfoKey ? METRIC_INFO_DETAILS[metricInfoKey].fullName : 'Chi tiết chỉ số'}
          >
            {metricInfoKey && (
              <div className="space-y-2.5 text-xs text-[#1F2937]">
                <p className="leading-relaxed">{METRIC_INFO_DETAILS[metricInfoKey].definition}</p>
                <div className="rounded-xl border border-[#DCE6DF] bg-[#F5FAF7] p-2.5 font-mono text-[11px] text-[#111827]">
                  {METRIC_INFO_DETAILS[metricInfoKey].formula}
                </div>
                <p>
                  <strong>Đơn vị:</strong> {METRIC_INFO_DETAILS[metricInfoKey].unit}
                </p>
                <p>
                  <strong>Kênh &amp; Cửa sổ:</strong>{' '}
                  {METRIC_INFO_DETAILS[metricInfoKey].channelsAndWindow}
                </p>
                <p className="text-[#5B6860] leading-relaxed">
                  <strong className="text-[#111827]">Dẫn chứng &amp; Giới hạn:</strong>{' '}
                  {METRIC_INFO_DETAILS[metricInfoKey].evidenceAndLimits}
                </p>
              </div>
            )}
          </BottomSheet>

          {/* BottomSheet: Save Analysis to Platform */}
          <BottomSheet
            open={saveSheetOpen}
            onClose={() => setSaveSheetOpen(false)}
            title="Lưu bản ghi lên nền tảng"
            headerRight={
              <button
                type="button"
                disabled={saveTitle.trim().length < 3 || !deidentifiedConfirmed || saveToPlatformMut.isPending}
                onClick={() => saveToPlatformMut.mutate()}
                className="rounded-full bg-[#16A34A] px-4 h-9 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
              >
                {saveToPlatformMut.isPending ? 'Đang lưu...' : 'Lưu'}
              </button>
            }
          >
            <form
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                if (saveTitle.trim().length >= 3 && deidentifiedConfirmed) {
                  saveToPlatformMut.mutate();
                }
              }}
              className="space-y-3 text-xs"
            >
              {saveFeedback && saveFeedback.kind === 'err' && (
                <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-red-700">
                  {saveFeedback.text}
                </p>
              )}

              <div className="space-y-1">
                <label className="font-semibold text-[#111827] block">Tiêu đề hồ sơ *</label>
                <input
                  type="text"
                  value={saveTitle}
                  onChange={(e) => setSaveTitle(e.target.value)}
                  className="w-full h-11 rounded-2xl border border-[#DCE6DF] bg-[#F5FAF7] px-3.5 text-xs focus:bg-white focus:border-[#16A34A] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="font-semibold text-[#111827] block">Mã ẩn danh</label>
                  <input
                    type="text"
                    value={saveSubjectCode}
                    onChange={(e) => setSaveSubjectCode(e.target.value)}
                    className="w-full h-11 rounded-2xl border border-[#DCE6DF] bg-[#F5FAF7] px-3 font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-[#111827] block">Tập dữ liệu</label>
                  <select
                    value={saveSplit}
                    onChange={(e) => setSaveSplit(e.target.value as DatasetSplit)}
                    className="w-full h-11 rounded-2xl border border-[#DCE6DF] bg-white px-2.5 text-xs"
                  >
                    {DATASET_SPLIT_OPTIONS.map((sp) => (
                      <option key={sp.value} value={sp.value}>
                        {sp.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#111827] block">Nhóm chuyên khoa</label>
                <select
                  value={saveCategory}
                  onChange={(e) => setSaveCategory(e.target.value as ClinicalCategory)}
                  className="w-full h-11 rounded-2xl border border-[#DCE6DF] bg-white px-3 text-xs"
                >
                  {CLINICAL_CATEGORY_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#111827] block">Nhãn chuẩn đề xuất</label>
                <select
                  value={saveLabel}
                  onChange={(e) => setSaveLabel(e.target.value as NeuralLabel)}
                  className="w-full h-11 rounded-2xl border border-[#DCE6DF] bg-white px-3 text-xs"
                >
                  {NEURAL_LABEL_OPTIONS.map((l) => (
                    <option key={l.value} value={l.value}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-[#111827] block">Ghi chú lâm sàng</label>
                <textarea
                  rows={2}
                  value={saveNote}
                  onChange={(e) => setSaveNote(e.target.value)}
                  placeholder="Ghi chú bác sĩ hoặc tóm tắt ngắn..."
                  className="w-full rounded-2xl border border-[#DCE6DF] bg-[#F5FAF7] p-3 text-xs resize-none"
                />
              </div>

              <label className="inline-flex items-center gap-2 font-medium text-[#111827] cursor-pointer min-h-[40px]">
                <input
                  type="checkbox"
                  checked={deidentifiedConfirmed}
                  onChange={(e) => setDeidentifiedConfirmed(e.target.checked)}
                  className="size-4 accent-[#16A34A]"
                />
                <span>Xác nhận dữ liệu đã ẩn danh thông tin cá nhân</span>
              </label>
            </form>
          </BottomSheet>
            </>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 2: Live Hardware Device (Preserved 100%)                    */}
      {/* =================================================================== */}
      {subTab === 'device' && (
        <div className="space-y-3">
          {deviceNotice && (
            <div
              role={deviceNotice.kind === 'err' ? 'alert' : 'status'}
              className={cn(
                'rounded-2xl border px-3.5 py-2.5 text-xs font-medium',
                deviceNotice.kind === 'err'
                  ? 'border-red-200 bg-red-50 text-red-700'
                  : 'border-[#BBF7D0] bg-[#ECFDF3] text-[#15803D]',
              )}
            >
              {deviceNotice.text}
            </div>
          )}
          {devicesQuery.isLoading ? (
            <Spinner />
          ) : !primaryDevice ? (
            <EmptyView icon={<Cpu className="size-8" />} title="Chưa có thiết bị EEG" />
          ) : (
            <>
              {devices.length > 1 && (
                <PillTabs
                  items={devices.map((d, idx) => ({
                    id: d.id,
                    label: isProfessional ? d.deviceCode : `Thiết bị ${idx + 1}`,
                  }))}
                  value={primaryDevice.id}
                  onChange={setSelectedDeviceId}
                  dark={isProfessional}
                />
              )}
              <div className="rounded-2xl border border-[#DCE6DF] bg-white p-4 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    {isProfessional ? (
                      <>
                        <h2 className="text-[15px] font-bold text-[#111827] truncate">{primaryDevice.name}</h2>
                        <p className="font-mono text-xs text-[#5B6860]">{primaryDevice.deviceCode}</p>
                      </>
                    ) : (
                      <>
                        <h2 className="text-[14px] font-bold text-[#111827] truncate">
                          Thiết bị đo sóng não cá nhân
                        </h2>
                        <p className="mt-0.5 text-xs text-[#5B6860]">
                          {demoStreaming ? 'Đang chạy mô phỏng trực tiếp' : 'Sẵn sàng mô phỏng 1 chạm'}
                        </p>
                      </>
                    )}
                  </div>
                  <span
                    className={cn(
                      'inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold',
                      primaryDevice.status === 'ALERT'
                        ? 'bg-red-50 text-red-700'
                        : demoStreaming || primaryDevice.status === 'STREAMING' || primaryDevice.status === 'ONLINE'
                          ? 'bg-[#ECFDF3] text-[#15803D]'
                          : 'bg-[#F5FAF7] text-[#5B6860]',
                    )}
                  >
                    <Radio className={cn('size-3', demoStreaming && 'animate-pulse')} aria-hidden />
                    <span>
                      {demoStreaming && !isProfessional
                        ? 'Đang đo'
                        : primaryDevice.status === 'STREAMING'
                          ? 'Đang phát'
                          : primaryDevice.status === 'ONLINE'
                            ? 'Trực tuyến'
                            : primaryDevice.status === 'ALERT'
                              ? 'Cảnh báo'
                              : 'Chờ kết nối'}
                    </span>
                  </span>
                </div>

                <div className="grid grid-cols-3 divide-x divide-[#EDF3EF] text-center">
                  <div>
                    <span className="flex items-center justify-center gap-1 text-[11px] text-[#5B6860]">
                      <Battery className="size-3" aria-hidden /> Pin
                    </span>
                    <span className="mt-0.5 block font-mono text-base font-bold text-[#111827] tabular-nums">
                      {primaryDevice.lastBatteryPct ?? '--'}%
                    </span>
                  </div>
                  <div>
                    <span className="flex items-center justify-center gap-1 text-[11px] text-[#5B6860]">
                      <Wifi className="size-3" aria-hidden /> Tần số
                    </span>
                    <span className="mt-0.5 block font-mono text-base font-bold text-[#111827] tabular-nums">
                      {primaryDevice.sampleRateSps} Hz
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-[#5B6860]">Trạng thái AI</span>
                    <span className="mt-0.5 block text-xs font-bold text-[#15803D] truncate px-1 pt-1">
                      {formatAiState(primaryDevice.lastAiState)}
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={simMut.isPending}
                      onClick={() => {
                        setDeviceWaveVisible(true);
                        simMut.mutate({ id: primaryDevice.id, scenario: 'normal' });
                      }}
                      className="h-10.5 rounded-full bg-[#16A34A] text-xs font-semibold text-white hover:bg-[#15803D] active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                    >
                      Đo mẫu ổn định
                    </button>
                    <button
                      type="button"
                      disabled={captureMut.isPending}
                      onClick={() => captureMut.mutate(primaryDevice.id)}
                      className="inline-flex items-center justify-center gap-1.5 h-10.5 rounded-full border border-[#DCE6DF] bg-[#F5FAF7] text-xs font-semibold text-[#111827] active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                    >
                      <Camera className="size-3.5 text-[#16A34A]" aria-hidden />
                      <span>Lưu phiên</span>
                    </button>
                  </div>

                  {!isProfessional && (
                    <button
                      type="button"
                      disabled={simMut.isPending}
                      onClick={() => {
                        const next = !demoStreaming;
                        setDemoStreaming(next);
                        if (next) {
                          setDeviceWaveVisible(true);
                          simMut.mutate({ id: primaryDevice.id, scenario: 'normal' });
                        } else {
                          showDeviceNotice('ok', 'Đã dừng mô phỏng');
                        }
                      }}
                      className={cn(
                        'inline-flex w-full items-center justify-center gap-2 h-10 rounded-full border text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50',
                        demoStreaming
                          ? 'border-[#16A34A] bg-[#ECFDF3] text-[#15803D]'
                          : 'border-[#DCE6DF] bg-[#F5FAF7] text-[#15803D] hover:border-[#16A34A]',
                      )}
                    >
                      <Radio className={cn('size-3.5', demoStreaming && 'animate-pulse')} aria-hidden />
                      <span>
                        {demoStreaming ? 'Đang bật mô phỏng (Demo) · Bấm để dừng' : 'Bật mô phỏng (Demo)'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {(deviceWaveVisible || demoStreaming || bleSync.bleLiveSamples.length >= 20) && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between px-1 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#111827]">
                      <span
                        className={cn(
                          'size-2 rounded-full bg-[#16A34A]',
                          (demoStreaming || bleSync.bleStatus === 'connected') && 'animate-pulse',
                        )}
                        aria-hidden
                      />
                      <span>{isProfessional ? 'Tín hiệu điện não trực tiếp' : 'Sóng não trực tiếp · 6 kênh'}</span>
                    </span>
                    <span className="font-mono text-[11px] text-[#5B6860] tabular-nums">
                      {bleSync.bleLiveSamples.length >= 20
                        ? `${bleSync.bleTelemetry?.rateSps ?? 250} Hz · BLE`
                        : `${primaryDevice.sampleRateSps} Hz`}
                    </span>
                  </div>
                  <CompactWaveform
                    waveforms={deviceWaveform}
                    dark={isProfessional}
                    plainLanguage={!isProfessional}
                  />
                </div>
              )}

              <BleFieldSyncCard
                webBluetoothAvailable={bleSync.webBluetoothAvailable}
                bleStatus={bleSync.bleStatus}
                pairedDeviceId={bleSync.pairedDeviceId}
                onSavePairedDeviceId={(id) => void bleSync.savePairedDeviceId(id)}
                bleDeviceName={bleSync.bleDeviceName}
                bleTelemetry={bleSync.bleTelemetry}
                bleStreamMode={bleSync.bleStreamMode}
                onChangeBleStreamMode={(m) => void bleSync.changeBleStreamMode(m)}
                pendingBatches={bleSync.pendingBatches}
                wifiOnly={bleSync.wifiOnly}
                onToggleWifiOnly={bleSync.setWifiOnly}
                networkStatus={bleSync.networkStatus}
                syncing={bleSync.syncing}
                lastSyncAt={bleSync.lastSyncAt}
                statusMessage={bleSync.statusMessage}
                onConnectBle={() => void bleSync.connectRealBle()}
                onDisconnectBle={bleSync.disconnectBle}
                onSimulateBle={(sc) => void bleSync.simulateOutdoorBleCapture(sc)}
                onForceSync={() => void bleSync.forceSyncNow()}
              />

              {alerts.length > 0 && (
                <div className="space-y-2">
                  {alerts.slice(0, 3).map((al) => (
                    <div
                      key={al.id}
                      className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-3"
                    >
                      <AlertTriangle className="size-4.5 text-amber-600 shrink-0" aria-hidden />
                      <p className="flex-1 text-xs font-medium text-amber-950 line-clamp-2">
                        {isProfessional ? al.message : formatPlainAlertMessage(al.message)}
                      </p>
                      <button
                        type="button"
                        onClick={() => ackMut.mutate({ deviceId: al.deviceId, alertId: al.id })}
                        aria-label="Xác nhận"
                        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white text-amber-800 border border-amber-200 cursor-pointer"
                      >
                        <Check className="size-4" aria-hidden />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 3: Saved EEG Recordings (Preserved 100%)                    */}
      {/* =================================================================== */}
      {subTab === 'saved' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setAddRecOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#16A34A] px-3.5 h-9 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="size-3.5" aria-hidden />
              <span>Thêm bản ghi</span>
            </button>
          </div>

          {savedQuery.isLoading ? (
            <Spinner />
          ) : datasets.length === 0 ? (
            <EmptyView title="Chưa có bản ghi đã lưu" />
          ) : (
            <>
              <div className="space-y-2">
                {datasets.map((rec) => {
                  const selected = activeDataset?.id === rec.id;
                  return (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => setSelectedRecId(rec.id)}
                      className={cn(
                        'w-full text-left rounded-2xl border p-3.5 transition-colors cursor-pointer',
                        selected ? 'border-[#16A34A] bg-[#ECFDF3]' : 'border-[#DCE6DF] bg-white',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-[#111827] truncate">{rec.title}</span>
                        <span
                          className={cn(
                            'size-2 rounded-full shrink-0',
                            rec.status === 'ANALYZED' ? 'bg-[#16A34A]' : 'bg-amber-500',
                          )}
                        />
                      </div>
                      <p className="mt-1 text-[11px] text-[#5B6860] tabular-nums">
                        {isProfessional
                          ? `${rec.patientCode} · ${rec.channelsCount} kênh · ${rec.samplingRate}`
                          : `${rec.date} · ${rec.duration.replace(/\s*\(qEEG Epoch\)/gi, '')} · ${rec.status === 'ANALYZED' ? 'Bác sĩ đã xem' : 'Chờ bác sĩ xem'}`}
                      </p>
                    </button>
                  );
                })}
              </div>

              {activeDataset && datasetPreview && (
                <div className="space-y-2.5 pt-1">
                  {!isProfessional ? (
                    <>
                      <Link
                        to={`/consult?ask=1&datasetId=${encodeURIComponent(activeDataset.id)}`}
                        className="flex w-full items-center justify-center gap-2 h-11 rounded-full bg-[#16A34A] text-xs font-semibold text-white"
                      >
                        <Stethoscope className="size-4" aria-hidden />
                        <span>Gửi hỏi Bác sĩ về bản ghi này</span>
                      </Link>
                      {activeDataset.clinicalNote && (
                        <p className="rounded-2xl border border-[#DCE6DF] bg-white px-3.5 py-3 text-xs leading-relaxed text-[#374151]">
                          <strong className="text-[#111827]">Ghi chú: </strong>
                          {activeDataset.clinicalNote}
                        </p>
                      )}
                      <details className="group rounded-2xl border border-[#DCE6DF] bg-white overflow-hidden">
                        <summary className="list-none cursor-pointer px-4 py-3 flex items-center justify-between gap-2 text-xs font-semibold text-[#111827]">
                          <span className="inline-flex items-center gap-2">
                            <Activity className="size-4 text-[#15803D]" aria-hidden />
                            <span>Xem hình ảnh sóng não minh họa (không bắt buộc)</span>
                          </span>
                          <ChevronDown
                            className="size-4 text-[#5B6860] shrink-0 transition-transform group-open:rotate-180"
                            aria-hidden
                          />
                        </summary>
                        <div className="border-t border-[#EDF3EF] p-3 bg-[#FAFDFB]">
                          <CompactWaveform
                            waveforms={datasetPreview}
                            dark={false}
                            plainLanguage={true}
                          />
                        </div>
                      </details>
                    </>
                  ) : (
                    <>
                      <CompactWaveform
                        waveforms={datasetPreview}
                        dark={true}
                        plainLanguage={false}
                      />
                      {activeDataset.clinicalNote && (
                        <p className="rounded-2xl border border-[#DCE6DF] bg-white px-3.5 py-3 text-xs leading-relaxed text-[#374151]">
                          {activeDataset.clinicalNote}
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Add Dataset Bottom Sheet */}
      <BottomSheet
        open={addRecOpen}
        onClose={() => setAddRecOpen(false)}
        title={isProfessional ? 'Lưu bản ghi EEG' : 'Thêm bản ghi sóng não'}
        headerRight={
          <button
            type="button"
            disabled={newTitle.trim().length < 3 || createRecMut.isPending}
            onClick={() => createRecMut.mutate()}
            className="rounded-full bg-[#16A34A] px-4 h-9 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
          >
            Lưu
          </button>
        }
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (newTitle.trim().length >= 3) createRecMut.mutate();
          }}
          className="space-y-3"
        >
          {recErr && (
            <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">
              {recErr}
            </p>
          )}
          <input
            type="text"
            placeholder="Tên bản ghi (vd: Đo giấc ngủ tối nay)"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            className="w-full h-11 rounded-2xl border border-[#DCE6DF] bg-[#F5FAF7] px-4 text-sm focus:bg-white focus:border-[#16A34A] focus:outline-none"
          />
          <textarea
            rows={3}
            placeholder="Ghi chú ngắn (tùy chọn)"
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
            className="w-full rounded-2xl border border-[#DCE6DF] bg-[#F5FAF7] p-3.5 text-sm focus:bg-white focus:border-[#16A34A] focus:outline-none resize-none"
          />
        </form>
      </BottomSheet>
    </div>
  );
}
