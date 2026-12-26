import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BookmarkCheck,
  CheckCircle2,
  ChevronDown,
  FileDown,
  FileUp,
  HeartPulse,
  Info,
  Send,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UserCheck,
} from 'lucide-react';
import type { QeegAnalysisResponse } from '../../api/endpoints';
import type { QeegCaseItem } from '../../api/types';
import { Alert, Button, Card, Input, cn } from '../../components/ui';
import {
  BrainWaveformViewer,
  type BrainWaveformChannelQuality,
} from './BrainWaveformViewer';

export interface PatientEegSummaryViewProps {
  analysis: QeegAnalysisResponse | null;
  isBusy: boolean;
  isUploadingCsv: boolean;
  analysisError: string | null;
  sourceMode: 'sample' | 'csv';
  csvFilename: string | null;
  selectedCaseId: string;
  cases: QeegCaseItem[];
  isDemonstrationData: boolean;
  aiSuppressedByQuality: boolean;
  qualityScore: number;
  channelQuality: BrainWaveformChannelQuality[];
  savedDatasetId: string | null;
  savedSampleId: string | null;
  savingBusy: boolean;
  sendingToDoctorBusy: boolean;
  sharingDoctorBusy: boolean;
  sharedDoctorUsernames: string[];
  feedback: { tone: 'success' | 'error'; text: string } | null;
  csvClientTruncation?: {
    originalChars: number;
    analyzedChars: number;
    filename: string;
  } | null;
  deidentifiedConfirmed?: boolean;
  onDeidentifiedConfirmedChange?: (checked: boolean) => void;
  onTriggerCsvUpload: () => void;
  onSelectCase: (caseId: string) => void;
  onSaveSimple: (note: string) => void;
  onSendToDoctor: (note: string) => void;
  onShareWithDoctor: (doctorUsername: string, note: string) => void;
  onExportDoctorReport: (note: string) => void;
  onViewSavedHistory?: () => void;
}

export const PATIENT_SAMPLE_LABELS: Record<
  string,
  { label: string; shortDesc: string; group: 'demo' | 'device' }
> = {
  case_healthy_alpha: {
    label: 'Thư giãn, tỉnh táo',
    shortDesc: 'Nhịp não ổn định, cân bằng hai bên',
    group: 'demo',
  },
  case_sleep_fatigue_n3: {
    label: 'Buồn ngủ / Mệt mỏi',
    shortDesc: 'Nhịp chậm tăng nhẹ, giảm tập trung',
    group: 'demo',
  },
  case_epilepsy_temporal: {
    label: 'Nhịp sóng có biến động lạ',
    shortDesc: 'Có đoạn sóng bất thường cần bác sĩ xem',
    group: 'demo',
  },
  case_ischemia_lvo: {
    label: 'Hai bên não chênh lệch',
    shortDesc: 'Bên trái và bên phải hoạt động không đều',
    group: 'demo',
  },
  case_ich_hemorrhage: {
    label: 'Sóng chậm bất thường rõ',
    shortDesc: 'Cần bác sĩ chuyên khoa kiểm tra sớm',
    group: 'demo',
  },
  case_ads1299_hardware: {
    label: 'Bản đo mẫu từ vòng đo NeuroLink',
    shortDesc: 'Tín hiệu ghi thử từ thiết bị đeo đầu',
    group: 'device',
  },
};

const PATIENT_SAMPLE_ORDER = [
  'case_healthy_alpha',
  'case_sleep_fatigue_n3',
  'case_epilepsy_temporal',
  'case_ischemia_lvo',
  'case_ich_hemorrhage',
  'case_ads1299_hardware',
] as const;

const RECOMMENDED_DOCTORS = [
  {
    username: 'dr_minh',
    name: 'BS. CKII Nguyễn Văn Minh',
    specialty: 'Chuyên khoa Thần kinh',
  },
  {
    username: 'prof_lan',
    name: 'PGS. TS. Trần Mai Lan',
    specialty: 'Khoa học Thần kinh',
  },
  {
    username: 'bs_noitru_khang',
    name: 'BS. Nội trú Lê Minh Khang',
    specialty: 'Thần kinh tổng quát',
  },
] as const;

export interface PatientEegDerivedSummary {
  tone: 'calm' | 'fatigue' | 'attention' | 'retry';
  badge: string;
  headline: string;
  summary: string;
  recommendation: string;
  urgentWarning?: string;
  clarity: {
    pct: number;
    label: string;
    detail: string;
    tone: 'good' | 'warn' | 'poor';
  };
  alertness: {
    available: boolean;
    score: number;
    label: string;
    detail: string;
  };
  balance: {
    available: boolean;
    pct: number;
    label: string;
    detail: string;
    tone: 'good' | 'warn' | 'attention';
  };
  states: ReadonlyArray<{
    key: 'relax' | 'focus' | 'drowsy' | 'deepRest';
    label: string;
    hint: string;
    pct: number;
    barClass: string;
  }>;
}

export function buildPatientEegSummary(
  analysis: QeegAnalysisResponse,
  aiSuppressedByQuality: boolean,
  qualityScore: number,
): PatientEegDerivedSummary {
  const clarityPct = Math.max(0, Math.min(100, Math.round(qualityScore * 100)));
  const clarityTone: 'good' | 'warn' | 'poor' =
    aiSuppressedByQuality || clarityPct < 60
      ? 'poor'
      : clarityPct >= 85
        ? 'good'
        : 'warn';

  const clarity = {
    pct: clarityPct,
    label:
      clarityTone === 'good'
        ? 'Rất rõ'
        : clarityTone === 'warn'
          ? 'Khá rõ'
          : 'Nhiều nhiễu',
    detail:
      clarityTone === 'good'
        ? 'Tín hiệu sạch, đủ rõ để bác sĩ đọc trực tiếp.'
        : clarityTone === 'warn'
          ? 'Có chút nhiễu nhẹ khi đo, vẫn có thể gửi bác sĩ xem.'
          : 'Nên ngồi yên, chỉnh lại cảm biến và đo lại để rõ hơn.',
    tone: clarityTone,
  };

  const rawDelta = Math.max(0, analysis.bandPowers.delta || 0);
  const rawTheta = Math.max(0, analysis.bandPowers.theta || 0);
  const rawAlpha = Math.max(0, analysis.bandPowers.alpha || 0);
  const rawBeta = Math.max(0, analysis.bandPowers.beta || 0);
  const rawSum = rawDelta + rawTheta + rawAlpha + rawBeta;

  let deltaPct = 0;
  let thetaPct = 0;
  let alphaPct = 0;
  let betaPct = 0;
  if (rawSum > 0) {
    deltaPct = Math.round((rawDelta / rawSum) * 100);
    thetaPct = Math.round((rawTheta / rawSum) * 100);
    alphaPct = Math.round((rawAlpha / rawSum) * 100);
    const partialSum = deltaPct + thetaPct + alphaPct;
    if (partialSum > 100) {
      // Scale down proportionally to keep total <= 100%
      const scale = 100 / partialSum;
      deltaPct = Math.floor(deltaPct * scale);
      thetaPct = Math.floor(thetaPct * scale);
      alphaPct = 100 - deltaPct - thetaPct;
      betaPct = 0;
    } else {
      betaPct = 100 - partialSum;
    }
  }

  const states: PatientEegDerivedSummary['states'] = [
    {
      key: 'relax',
      label: 'Thư giãn, tỉnh táo',
      hint: 'Tăng khi nhắm mắt nghỉ ngơi, tâm trí bình tĩnh',
      pct: alphaPct,
      barClass: 'bg-[#16A34A]',
    },
    {
      key: 'focus',
      label: 'Tập trung, suy nghĩ',
      hint: 'Tăng khi làm việc, suy nghĩ hoặc hơi căng thẳng',
      pct: betaPct,
      barClass: 'bg-sky-600',
    },
    {
      key: 'drowsy',
      label: 'Mơ màng, buồn ngủ',
      hint: 'Tăng khi thả lỏng sâu, buồn ngủ hoặc mệt mắt',
      pct: thetaPct,
      barClass: 'bg-violet-500',
    },
    {
      key: 'deepRest',
      label: 'Nghỉ sâu / Nhịp chậm',
      hint: 'Thường cao khi ngủ sâu hoặc cơ thể đang rất mệt',
      pct: deltaPct,
      barClass: 'bg-amber-500',
    },
  ];

  let alertness: PatientEegDerivedSummary['alertness'];
  if (aiSuppressedByQuality) {
    alertness = {
      available: false,
      score: 0,
      label: 'Chưa đủ rõ',
      detail: 'Tín hiệu bị nhiễu nên chưa ước tính được trạng thái thư giãn.',
    };
  } else if (alphaPct >= 35) {
    alertness = {
      available: true,
      score: Math.min(96, Math.round(58 + alphaPct * 0.85)),
      label: 'Thư giãn tốt',
      detail: 'Tâm trí đang ở trạng thái bình tĩnh, nghỉ ngơi dễ chịu.',
    };
  } else if (betaPct >= 32) {
    alertness = {
      available: true,
      score: Math.min(92, Math.round(52 + betaPct * 0.85)),
      label: 'Đang tập trung cao',
      detail: 'Não bộ đang hoạt động tích cực hoặc có chút căng thẳng.',
    };
  } else if (deltaPct + thetaPct >= 55) {
    alertness = {
      available: true,
      score: Math.max(20, Math.round(98 - (deltaPct + thetaPct) * 0.78)),
      label: 'Hơi mệt / Nhịp chậm',
      detail: 'Nhịp não đang chậm lại — thường gặp khi buồn ngủ hoặc thiếu ngủ.',
    };
  } else {
    alertness = {
      available: true,
      score: 74,
      label: 'Tỉnh táo tự nhiên',
      detail: 'Các trạng thái hoạt động của não phân bố khá hài hòa.',
    };
  }

  const bsiVal = Number.isFinite(analysis.biomarkers.meanBsi)
    ? Math.max(0, Math.min(1, analysis.biomarkers.meanBsi))
    : 0;
  const balancePct = Math.max(0, Math.min(100, Math.round((1 - bsiVal) * 100)));
  let balance: PatientEegDerivedSummary['balance'];
  if (aiSuppressedByQuality) {
    balance = {
      available: false,
      pct: 0,
      label: 'Chưa đủ rõ',
      detail: 'Cần tín hiệu ổn định hơn để so sánh hai bên não.',
      tone: 'warn',
    };
  } else if (bsiVal < 0.15) {
    balance = {
      available: true,
      pct: balancePct,
      label: 'Cân bằng tốt',
      detail: 'Hai bên não trái và phải đang hoạt động đồng đều.',
      tone: 'good',
    };
  } else if (bsiVal < 0.3) {
    balance = {
      available: true,
      pct: balancePct,
      label: 'Chênh lệch nhẹ',
      detail: 'Hai bên hơi khác nhau một chút — bạn có thể theo dõi thêm.',
      tone: 'warn',
    };
  } else {
    balance = {
      available: true,
      pct: balancePct,
      label: 'Chênh lệch rõ',
      detail: 'Hai bên não hoạt động chênh lệch đáng kể — nên gửi bác sĩ xem.',
      tone: 'attention',
    };
  }

  if (aiSuppressedByQuality) {
    return {
      tone: 'retry',
      badge: 'Cần đo lại',
      headline: 'Bản đo bị nhiễu, chưa đủ rõ để nhận xét',
      summary:
        'Cảm biến có thể chưa áp sát da đầu hoặc bạn cử động, nháy mắt nhiều lúc đo. Bạn nên đo lại ở nơi yên tĩnh — hoặc vẫn có thể gửi bản ghi này để bác sĩ kiểm tra.',
      recommendation:
        'Ngồi thả lỏng 1–2 phút rồi đo lại, hoặc bấm "Gửi hỏi Bác sĩ ngay" nếu muốn nhờ bác sĩ xem.',
      clarity,
      alertness,
      balance,
      states,
    };
  }

  const label = analysis.classificationLabel;
  const darVal = Number.isFinite(analysis.biomarkers.meanDar) ? analysis.biomarkers.meanDar : 0;
  const isNormalControlRange = label === 'CONTROL' && (bsiVal < 0.28 || (bsiVal < 0.16 && darVal < 2.5));
  const hasFocalSlowingOrAsymmetry =
    bsiVal >= 0.28 ||
    (label !== 'CONTROL' &&
      !(bsiVal < 0.16 && darVal < 2.5) &&
      (analysis.signalQuality?.abnormalSegments ?? []).some((seg) =>
        /FOCAL_SLOWING|ASYM/i.test(seg.type),
      ));

  if (isNormalControlRange) {
    return {
      tone: 'calm',
      badge: 'Ổn định',
      headline: 'Hoạt động sóng não đang ổn định và cân bằng',
      summary:
        'Hai bên não trái – phải hoạt động đồng đều, nhịp nghỉ ngơi tỉnh táo rõ ràng. Đây là bản tóm tắt tham khảo nhanh cho người dùng, không thay thế việc bác sĩ thăm khám.',
      recommendation:
        'Bạn có thể lưu bản đo vào lịch sử để theo dõi định kỳ, hoặc gửi cho bác sĩ xem thêm nếu đang cảm thấy khó chịu.',
      clarity,
      alertness,
      balance,
      states,
    };
  }

  if (label === 'COGNITIVE_FATIGUE' && !hasFocalSlowingOrAsymmetry) {
    return {
      tone: 'fatigue',
      badge: 'Dấu hiệu mệt mỏi',
      headline: 'Não đang có dấu hiệu buồn ngủ hoặc giảm tập trung',
      summary:
        'Nhịp sóng chậm tăng nhẹ ở cả hai bên não — thường gặp khi bạn thiếu ngủ, làm việc căng thẳng kéo dài hoặc đang rất buồn ngủ lúc đo.',
      recommendation:
        'Hãy nghỉ ngơi, ngủ đủ giấc và đo lại vào lúc tỉnh táo. Nếu hay mệt mỏi kéo dài, hãy gửi bản ghi này cho bác sĩ tư vấn.',
      clarity,
      alertness,
      balance,
      states,
    };
  }

  if (label === 'EPILEPTIFORM_SLOWING') {
    return {
      tone: 'attention',
      badge: 'Nên gửi bác sĩ xem',
      headline: 'Ghi nhận nhịp sóng khác thường — Nên gửi bác sĩ kiểm tra',
      summary:
        'Hệ thống phát hiện một số đoạn sóng thay đổi khác nhịp nghỉ bình thường. Thiết bị đo cá nhân không thể tự chẩn đoán bệnh — bác sĩ chuyên khoa cần xem trực tiếp bản ghi gốc.',
      recommendation:
        'Bấm "Gửi hỏi Bác sĩ ngay" bên dưới để tự động đính kèm toàn bộ dữ liệu gốc cho bác sĩ chuyên khoa đọc.',
      clarity,
      alertness,
      balance,
      states,
    };
  }

  if (label === 'HEMORRHAGIC_STROKE') {
    return {
      tone: 'attention',
      badge: 'Nên khám sớm',
      headline: 'Ghi nhận sóng chậm bất thường rõ — Nên gửi bác sĩ đánh giá sớm',
      summary:
        'Bản ghi xuất hiện nhiều nhịp chậm bất thường khác rõ với trạng thái tỉnh táo bình thường. Kết quả này chỉ là gợi ý sơ bộ — bác sĩ cần đối chiếu triệu chứng thực tế của bạn.',
      recommendation:
        'Gửi ngay bản ghi này cho bác sĩ chuyên khoa kèm mô tả cảm giác hiện tại của bạn.',
      urgentWarning:
        'Nếu bạn đang đau đầu dữ dội đột ngột, yếu liệt tay chân, méo miệng, nói khó hoặc chóng mặt nặng, hãy đến cơ sở y tế cấp cứu ngay.',
      clarity,
      alertness,
      balance,
      states,
    };
  }

  return {
    tone: 'attention',
    badge: 'Nên gửi bác sĩ xem',
    headline: 'Hai bên não hoạt động chênh lệch — Nên gửi bác sĩ xem sớm',
    summary:
      'Hệ thống nhận thấy hoạt động giữa bên trái và bên phải não chênh lệch rõ trong bản đo này. Thiết bị cá nhân không dùng để chẩn đoán — bác sĩ cần xem dữ liệu gốc kết hợp với tình trạng sức khỏe của bạn.',
    recommendation:
      'Bấm "Gửi hỏi Bác sĩ ngay" để chuyển trọn bộ dữ liệu sóng gốc và chỉ số chi tiết cho bác sĩ chuyên khoa.',
    urgentWarning:
      'Nếu đang có dấu hiệu đột ngột như yếu một bên người, nói khó, nhìn mờ hoặc đau đầu dữ dội, hãy liên hệ cấp cứu y tế ngay.',
    clarity,
    alertness,
    balance,
    states,
  };
}

export function PatientEegSummaryView({
  analysis,
  isBusy,
  isUploadingCsv,
  analysisError,
  sourceMode,
  csvFilename,
  selectedCaseId,
  cases,
  isDemonstrationData,
  aiSuppressedByQuality,
  qualityScore,
  channelQuality,
  savedDatasetId,
  savedSampleId,
  savingBusy,
  sendingToDoctorBusy,
  sharingDoctorBusy,
  sharedDoctorUsernames,
  feedback,
  csvClientTruncation,
  deidentifiedConfirmed = false,
  onDeidentifiedConfirmedChange,
  onTriggerCsvUpload,
  onSelectCase,
  onSaveSimple,
  onSendToDoctor,
  onShareWithDoctor,
  onExportDoctorReport,
  onViewSavedHistory,
}: PatientEegSummaryViewProps) {
  const [sampleMenuOpen, setSampleMenuOpen] = useState(false);
  const [patientNote, setPatientNote] = useState('');
  const [customDoctorUsername, setCustomDoctorUsername] = useState('');
  const [showDirectShare, setShowDirectShare] = useState(false);
  const sampleDropdownRef = useRef<HTMLDivElement | null>(null);

  // Clear symptom note whenever the user switches to a different sample or uploads a new CSV
  useEffect(() => {
    setPatientNote('');
    setShowDirectShare(false);
  }, [sourceMode, selectedCaseId, csvFilename]);

  useEffect(() => {
    if (!sampleMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (sampleDropdownRef.current && !sampleDropdownRef.current.contains(e.target as Node)) {
        setSampleMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSampleMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [sampleMenuOpen]);

  const orderedSamples = useMemo(() => {
    const map = new Map(cases.map((c) => [c.id, c]));
    const list: Array<{ id: string; label: string; shortDesc: string }> = [];
    for (const id of PATIENT_SAMPLE_ORDER) {
      const meta = PATIENT_SAMPLE_LABELS[id];
      if (meta && (map.has(id) || cases.length === 0)) {
        list.push({ id, label: meta.label, shortDesc: meta.shortDesc });
      }
    }
    for (const c of cases) {
      if (!list.some((item) => item.id === c.id)) {
        list.push({
          id: c.id,
          label: c.name,
          shortDesc: 'Tình huống minh họa',
        });
      }
    }
    return list;
  }, [cases]);

  const activeSourceLabel = useMemo(() => {
    if (sourceMode === 'csv' && csvFilename) return csvFilename;
    return PATIENT_SAMPLE_LABELS[selectedCaseId]?.label ?? 'Tình huống minh họa';
  }, [sourceMode, csvFilename, selectedCaseId]);

  const summary = useMemo(
    () =>
      analysis
        ? buildPatientEegSummary(analysis, aiSuppressedByQuality, qualityScore)
        : null,
    [analysis, aiSuppressedByQuality, qualityScore],
  );

  const heroStyles =
    summary?.tone === 'calm'
      ? {
          card: 'border-[#BBF7D0] bg-gradient-to-br from-[#F4FBF7] via-white to-[#ECFDF3]/60',
          badge: 'border-[#86EFAC] bg-[#ECFDF3] text-[#15803D]',
          iconWrap: 'bg-[#DCFCE7] text-[#15803D]',
        }
      : summary?.tone === 'fatigue'
        ? {
            card: 'border-amber-200 bg-gradient-to-br from-amber-50/70 via-white to-amber-50/30',
            badge: 'border-amber-300 bg-amber-50 text-amber-900',
            iconWrap: 'bg-amber-100 text-amber-800',
          }
        : summary?.tone === 'retry'
          ? {
              card: 'border-rose-200 bg-gradient-to-br from-rose-50/60 via-white to-amber-50/30',
              badge: 'border-rose-300 bg-rose-50 text-rose-800',
              iconWrap: 'bg-rose-100 text-rose-700',
            }
          : {
              card: 'border-amber-300 bg-gradient-to-br from-amber-50/80 via-white to-orange-50/30',
              badge: 'border-amber-300 bg-amber-100/80 text-amber-950',
              iconWrap: 'bg-amber-100 text-amber-900',
            };

  return (
    <div className="space-y-4">
      {/* Simple Top Bar: Upload / Pick Demo Sample / Quick Save & Send to Doctor */}
      <div className="rounded-2xl border border-[#DCE6DF] bg-white px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Button
            type="button"
            size="sm"
            variant={sourceMode === 'csv' ? 'primary' : 'outline'}
            loading={isUploadingCsv}
            onClick={onTriggerCsvUpload}
            className={cn(
              'h-9 rounded-xl px-3 text-xs font-semibold whitespace-nowrap shrink-0',
              sourceMode === 'csv'
                ? ''
                : 'border-[#16A34A] text-[#15803D] hover:bg-[#F5FAF7]',
            )}
            icon={<FileUp className="size-3.5" aria-hidden />}
          >
            Tải tệp đo của bạn (CSV)
          </Button>

          <div ref={sampleDropdownRef} className="relative min-w-0">
            <button
              type="button"
              aria-expanded={sampleMenuOpen}
              aria-haspopup="menu"
              onClick={() => setSampleMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-[#DCE6DF] bg-[#F5FAF7] hover:bg-[#E8F4EC] text-xs font-medium text-[#141413] transition-colors cursor-pointer max-w-full"
            >
              <span className="text-[#575652] shrink-0">Xem thử mẫu:</span>
              <span className="font-semibold text-[#15803D] truncate max-w-[160px] sm:max-w-[220px]">
                {activeSourceLabel}
              </span>
              <ChevronDown className="size-3.5 text-[#575652] shrink-0" aria-hidden />
            </button>

            {sampleMenuOpen && (
              <div
                role="menu"
                className="absolute left-0 top-full mt-1.5 z-40 w-80 sm:w-96 rounded-2xl border border-[#DCE6DF] bg-white shadow-lg p-2 space-y-1 text-xs"
              >
                <div className="px-2.5 py-1.5 text-[11px] font-semibold text-[#6E6D68]">
                  Chọn tình huống minh họa để xem thử
                </div>
                {orderedSamples.map((item) => {
                  const active = sourceMode === 'sample' && selectedCaseId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      data-case-id={item.id}
                      disabled={isBusy}
                      onClick={() => {
                        onSelectCase(item.id);
                        setSampleMenuOpen(false);
                      }}
                      className={cn(
                        'w-full text-left flex items-start justify-between gap-2 px-3 py-2 rounded-xl transition-colors cursor-pointer',
                        active
                          ? 'bg-[#ECFDF3] text-[#15803D]'
                          : 'text-[#141413] hover:bg-[#F5FAF7]',
                      )}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{item.label}</div>
                        <div className="text-[11px] text-[#6E6D68] mt-0.5">{item.shortDesc}</div>
                      </div>
                      {active && (
                        <CheckCircle2 className="size-4 text-[#16A34A] shrink-0 mt-0.5" aria-hidden />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!analysis || savingBusy}
            loading={savingBusy}
            onClick={() => onSaveSimple(patientNote)}
            className="h-9 rounded-xl border-[#DCE6DF] bg-white text-[#141413] hover:bg-[#F5FAF7] px-3 text-xs font-medium"
            icon={<BookmarkCheck className="size-3.5 text-[#15803D]" aria-hidden />}
          >
            {savedDatasetId ? 'Đã lưu ✓' : 'Lưu vào lịch sử'}
          </Button>

          <Button
            type="button"
            size="sm"
            variant="primary"
            disabled={!analysis || sendingToDoctorBusy}
            loading={sendingToDoctorBusy}
            onClick={() => onSendToDoctor(patientNote)}
            className="h-9 rounded-xl px-3.5 text-xs font-semibold"
            icon={<Stethoscope className="size-3.5" aria-hidden />}
          >
            Gửi bác sĩ xem
          </Button>
        </div>
      </div>

      {/* Subtle Demo Data Notice */}
      {isDemonstrationData && (
        <div
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50/75 px-3.5 py-2 flex items-center gap-2 text-xs text-amber-900"
        >
          <Info className="size-4 text-amber-700 shrink-0" aria-hidden />
          <span>
            <strong>Đang xem dữ liệu minh họa</strong> — Để kiểm tra kết quả của riêng bạn, hãy tải tệp đo (CSV) hoặc kết nối thiết bị đo ở mục <strong>Thiết bị đo</strong>.
          </span>
        </div>
      )}

      {sourceMode === 'csv' && csvClientTruncation && (
        <div
          role="status"
          className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 flex items-start gap-2 text-xs text-amber-950"
        >
          <AlertCircle className="size-4 text-amber-700 shrink-0 mt-0.5" aria-hidden />
          <span>
            <strong>Tệp CSV đã được cắt gọn theo giới hạn dung lượng trình duyệt</strong> — Tệp{' '}
            <span className="font-mono">{csvClientTruncation.filename}</span> ({csvClientTruncation.originalChars.toLocaleString('vi-VN')} ký tự) vượt ngưỡng 350.000 ký tự nên chỉ giữ{' '}
            {csvClientTruncation.analyzedChars.toLocaleString('vi-VN')} ký tự đầu tại ranh giới dòng hoàn chỉnh trước khi tải lên.
          </span>
        </div>
      )}

      {analysis?.dataIntegrity?.isTruncated && (
        <div
          role="status"
          className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 flex items-start gap-2 text-xs text-amber-950"
        >
          <AlertCircle className="size-4 text-amber-700 shrink-0 mt-0.5" aria-hidden />
          <span>
            <strong>Dữ liệu phân tích trên máy chủ bị giới hạn</strong> (
            {analysis.dataIntegrity.limitType === 'DURATION_LIMIT'
              ? 'Giới hạn thời lượng'
              : 'Giới hạn số dòng'}
            ): đã đọc {analysis.dataIntegrity.analyzedRowCount.toLocaleString('vi-VN')} /{' '}
            {analysis.dataIntegrity.originalRowCount.toLocaleString('vi-VN')} dòng.
            {analysis.dataIntegrity.truncationReason ? ` ${analysis.dataIntegrity.truncationReason}` : ''}
            {analysis.dataIntegrity.missingValueCount > 0
              ? ` · Có ${analysis.dataIntegrity.missingValueCount} giá trị thiếu.`
              : ''}
          </span>
        </div>
      )}

      {analysis?.channelMapping?.droppedChannels &&
        analysis.channelMapping.droppedChannels.length > 0 && (
          <div
            role="status"
            className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 flex items-start gap-2 text-xs text-amber-950"
          >
            <AlertCircle className="size-4 text-amber-700 shrink-0 mt-0.5" aria-hidden />
            <span>
              Kênh vật lý không đưa vào phân tích 6 kênh:{' '}
              <strong>{analysis.channelMapping.droppedChannels.join(', ')}</strong> (không bị giả lập hay xóa âm thầm).
            </span>
          </div>
        )}

      {analysisError && <Alert tone="error">{analysisError}</Alert>}
      {feedback && (
        <Alert tone={feedback.tone}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{feedback.text}</span>
            {feedback.tone === 'success' && onViewSavedHistory && (
              <button
                type="button"
                onClick={onViewSavedHistory}
                className="underline font-semibold text-xs cursor-pointer"
              >
                Mở Lịch sử đã lưu →
              </button>
            )}
          </div>
        </Alert>
      )}

      {analysis && summary && (
        <>
          {/* 1. HERO SUMMARY CARD: Plain-language result in 5 seconds */}
          <Card className={cn('p-5 sm:p-6 rounded-2xl border space-y-4', heroStyles.card)}>
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="flex items-start gap-3.5 min-w-0">
                <div
                  className={cn(
                    'flex size-11 shrink-0 items-center justify-center rounded-2xl',
                    heroStyles.iconWrap,
                  )}
                >
                  {summary.tone === 'calm' ? (
                    <HeartPulse className="size-5" aria-hidden />
                  ) : (
                    <AlertCircle className="size-5" aria-hidden />
                  )}
                </div>

                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
                        heroStyles.badge,
                      )}
                    >
                      {summary.badge}
                    </span>
                    <span className="text-[11px] text-[#6E6D68]">
                      Tóm tắt dễ hiểu cho người dùng
                    </span>
                  </div>

                  <h2 className="text-base sm:text-lg font-bold tracking-tight text-[#141413] leading-snug">
                    {summary.headline}
                  </h2>

                  <p className="text-xs sm:text-sm text-[#374151] leading-relaxed max-w-3xl">
                    {summary.summary}
                  </p>
                </div>
              </div>
            </div>

            {summary.urgentWarning && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50/90 px-3.5 py-2.5 text-xs text-rose-900 flex items-start gap-2"
              >
                <AlertCircle className="size-4 text-rose-700 shrink-0 mt-0.5" aria-hidden />
                <span className="leading-relaxed">
                  <strong>Lưu ý an toàn:</strong> {summary.urgentWarning}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#DCE6DF]/80 text-xs">
              <p className="text-[#575652]">
                <strong className="text-[#141413]">Gợi ý tiếp theo:</strong> {summary.recommendation}
              </p>
              <span className="text-[11px] text-[#6E6D68] shrink-0">
                Chỉ mang tính tham khảo — Không thay thế chẩn đoán y khoa
              </span>
            </div>
          </Card>

          {/* 2. THREE EASY-TO-UNDERSTAND INDICATORS (Abstracted from raw QEEG) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
            {/* Indicator 1: Signal Clarity */}
            <Card className="p-4 rounded-2xl border-[#DCE6DF] bg-white space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#575652]">Độ rõ của bản đo</span>
                <span
                  className={cn(
                    'rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap shrink-0',
                    summary.clarity.tone === 'good'
                      ? 'bg-[#ECFDF3] text-[#15803D]'
                      : summary.clarity.tone === 'warn'
                        ? 'bg-amber-50 text-amber-800'
                        : 'bg-rose-50 text-rose-700',
                  )}
                >
                  {summary.clarity.label}
                </span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-bold text-[#141413] tabular-nums">
                  {summary.clarity.pct}%
                </span>
                <span className="text-xs text-[#6E6D68]">tín hiệu sạch</span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#EFF6F1] overflow-hidden">
                <div
                  className={cn(
                    'h-full rounded-full transition-all duration-300',
                    summary.clarity.tone === 'good'
                      ? 'bg-[#16A34A]'
                      : summary.clarity.tone === 'warn'
                        ? 'bg-amber-500'
                        : 'bg-rose-500',
                  )}
                  style={{ width: `${summary.clarity.pct}%` }}
                />
              </div>
              <p className="text-xs text-[#575652] leading-relaxed">{summary.clarity.detail}</p>
            </Card>

            {/* Indicator 2: Relaxation & Alertness */}
            <Card className="p-4 rounded-2xl border-[#DCE6DF] bg-white space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#575652]">
                  Thư giãn &amp; tỉnh táo
                </span>
                <span
                  className={cn(
                    'rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap shrink-0',
                    !summary.alertness.available
                      ? 'bg-slate-100 text-slate-600'
                      : summary.alertness.score < 55
                        ? 'bg-amber-50 text-amber-800'
                        : 'bg-[#ECFDF3] text-[#15803D]',
                  )}
                >
                  {summary.alertness.label}
                </span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-bold text-[#141413] tabular-nums">
                  {summary.alertness.available ? `${summary.alertness.score}/100` : '—'}
                </span>
                <span className="text-xs text-[#6E6D68]">điểm tham khảo</span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#EFF6F1] overflow-hidden">
                <div
                  className={cn(
                    'h-full rounded-full transition-all duration-300',
                    summary.alertness.score < 55 ? 'bg-amber-500' : 'bg-[#16A34A]',
                  )}
                  style={{
                    width: `${summary.alertness.available ? summary.alertness.score : 0}%`,
                  }}
                />
              </div>
              <p className="text-xs text-[#575652] leading-relaxed">{summary.alertness.detail}</p>
            </Card>

            {/* Indicator 3: Left-Right Brain Balance */}
            <Card className="p-4 rounded-2xl border-[#DCE6DF] bg-white space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#575652]">
                  Cân bằng hai bên não
                </span>
                <span
                  className={cn(
                    'rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap shrink-0',
                    !summary.balance.available
                      ? 'bg-slate-100 text-slate-600'
                      : summary.balance.tone === 'good'
                        ? 'bg-[#ECFDF3] text-[#15803D]'
                        : summary.balance.tone === 'warn'
                          ? 'bg-amber-50 text-amber-800'
                          : 'bg-amber-100 text-amber-900',
                  )}
                >
                  {summary.balance.label}
                </span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-bold text-[#141413] tabular-nums">
                  {summary.balance.available ? `${summary.balance.pct}%` : '—'}
                </span>
                <span className="text-xs text-[#6E6D68]">độ đồng đều trái – phải</span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#EFF6F1] overflow-hidden">
                <div
                  className={cn(
                    'h-full rounded-full transition-all duration-300',
                    summary.balance.tone === 'good'
                      ? 'bg-[#16A34A]'
                      : summary.balance.tone === 'warn'
                        ? 'bg-amber-500'
                        : 'bg-orange-500',
                  )}
                  style={{
                    width: `${summary.balance.available ? summary.balance.pct : 0}%`,
                  }}
                />
              </div>
              <p className="text-xs text-[#575652] leading-relaxed">{summary.balance.detail}</p>
            </Card>
          </div>

          {/* 3. TWO-COLUMN MAIN BODY: Everyday Brain States + Send to Doctor Handoff */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left: Everyday Brain States */}
            <Card className="lg:col-span-6 p-5 rounded-2xl border-[#DCE6DF] bg-white space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#141413] flex items-center gap-1.5">
                    <Sparkles className="size-4 text-[#16A34A]" aria-hidden />
                    <span>Nhịp não của bạn nghiêng về trạng thái nào?</span>
                  </h3>
                  <p className="text-xs text-[#6E6D68] mt-0.5">
                    Quy đổi từ bản đo sang 4 trạng thái quen thuộc hằng ngày
                  </p>
                </div>
              </div>

              {aiSuppressedByQuality ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900">
                  Bản ghi hiện bị nhiễu nhiều nên tạm ẩn tỷ lệ các trạng thái để tránh hiểu nhầm. Bạn có thể đo lại hoặc gửi trực tiếp cho bác sĩ kiểm tra.
                </div>
              ) : (
                <div className="space-y-3.5">
                  {summary.states.map((st) => (
                    <div key={st.key} className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#141413]">{st.label}</span>
                        <span className="font-bold text-[#141413] tabular-nums">{st.pct}%</span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-[#EFF6F1] overflow-hidden">
                        <div
                          className={cn('h-full rounded-full transition-all duration-300', st.barClass)}
                          style={{ width: `${Math.max(3, st.pct)}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-[#6E6D68]">{st.hint}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Right: Dedicated Clinical Handoff Card — Send to Doctor */}
            <Card className="lg:col-span-6 p-5 rounded-2xl border-[#86EFAC] bg-[#FAFDFB] space-y-4">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-[#ECFDF3] border border-[#BBF7D0] px-2.5 py-0.5 text-[11px] font-semibold text-[#15803D]">
                  <ShieldCheck className="size-3.5" aria-hidden />
                  <span>Tự động đính kèm dữ liệu chuyên sâu cho bác sĩ</span>
                </div>
                <h3 className="text-sm sm:text-base font-bold text-[#141413]">
                  Gửi bản ghi này cho Bác sĩ xem
                </h3>
                <p className="text-xs text-[#575652] leading-relaxed">
                  Bạn không cần hiểu các chỉ số kỹ thuật. Khi bạn gửi đi, NeuroLink sẽ tự động gửi kèm{' '}
                  <strong className="text-[#141413]">
                    toàn bộ sóng não gốc và các thông số chuyên khoa
                  </strong>{' '}
                  để bác sĩ mở đọc trực tiếp trên màn hình y khoa.
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="patient-eeg-symptom-note"
                  className="text-xs font-semibold text-[#262624] block"
                >
                  Ghi chú cảm giác của bạn lúc đo (không bắt buộc)
                </label>
                <Input
                  id="patient-eeg-symptom-note"
                  value={patientNote}
                  onChange={(e) => setPatientNote(e.target.value)}
                  placeholder="VD: Hôm nay hơi đau đầu, tối qua ngủ ít, vừa nghỉ 5 phút trước khi đo..."
                  className="bg-white text-xs"
                />
              </div>

              {!savedDatasetId && (
                <label
                  htmlFor="patient-eeg-deid-confirm"
                  className="flex items-start gap-2 rounded-xl border border-[#DCE6DF] bg-white px-3 py-2.5 text-xs text-[#262624] cursor-pointer"
                >
                  <input
                    id="patient-eeg-deid-confirm"
                    type="checkbox"
                    checked={deidentifiedConfirmed}
                    onChange={(e) => onDeidentifiedConfirmedChange?.(e.target.checked)}
                    className="mt-0.5 size-4 rounded border-[#DCE6DF] accent-[#16A34A] text-[#16A34A] shrink-0"
                  />
                  <span className="leading-relaxed">
                    Tôi tự xác nhận bản ghi/tệp này đã loại bỏ thông tin nhận diện cá nhân trước khi lưu hoặc gửi bác sĩ{' '}
                    <span className="text-[#6E6D68]">
                      (đây là xác nhận của bạn, hệ thống không tự động xóa dữ liệu định danh PHI)
                    </span>
                    .
                  </span>
                </label>
              )}

              <div className="space-y-2">
                <Button
                  type="button"
                  size="md"
                  variant="primary"
                  disabled={sendingToDoctorBusy}
                  loading={sendingToDoctorBusy}
                  onClick={() => onSendToDoctor(patientNote)}
                  className="w-full justify-center rounded-xl text-xs sm:text-sm font-semibold"
                  icon={<Send className="size-4" aria-hidden />}
                >
                  Gửi hỏi Bác sĩ chuyên khoa ngay
                </Button>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowDirectShare((v) => !v)}
                    className="w-full justify-center rounded-xl border-[#DCE6DF] bg-white text-[#141413] hover:bg-[#F5FAF7] text-xs whitespace-nowrap"
                    icon={<UserCheck className="size-3.5 text-[#15803D] shrink-0" aria-hidden />}
                  >
                    Chia sẻ bác sĩ quen
                  </Button>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onExportDoctorReport(patientNote)}
                    className="w-full justify-center rounded-xl border-[#DCE6DF] bg-white text-[#141413] hover:bg-[#F5FAF7] text-xs whitespace-nowrap"
                    icon={<FileDown className="size-3.5 text-[#15803D] shrink-0" aria-hidden />}
                  >
                    Tải báo cáo đi khám
                  </Button>
                </div>
              </div>

              {(savedDatasetId || savedSampleId) && (
                <div className="rounded-xl border border-[#BBF7D0] bg-[#ECFDF3] px-3 py-2 text-[11.5px] text-[#15803D] flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="size-3.5 shrink-0" aria-hidden />
                    <span>Đã lưu an toàn vào Lịch sử của bạn</span>
                  </span>
                  {onViewSavedHistory && (
                    <button
                      type="button"
                      onClick={onViewSavedHistory}
                      className="font-bold underline shrink-0 cursor-pointer"
                    >
                      Xem lịch sử
                    </button>
                  )}
                </div>
              )}

              {/* Direct Doctor Share Drawer (Optional, 1-click consent) */}
              {showDirectShare && (
                <div className="rounded-xl border border-[#DCE6DF] bg-white p-3.5 space-y-2.5 text-xs">
                  <div className="font-semibold text-[#141413]">
                    Chọn bác sĩ được phép mở xem bản ghi gốc này
                  </div>
                  <div className="space-y-1.5">
                    {RECOMMENDED_DOCTORS.map((doc) => {
                      const alreadyShared = sharedDoctorUsernames.includes(doc.username);
                      return (
                        <div
                          key={doc.username}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[#DCE6DF] bg-[#FAFDFB] px-3 py-2"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[#141413] truncate">{doc.name}</div>
                            <div className="text-[11px] text-[#6E6D68]">{doc.specialty}</div>
                          </div>
                          <Button
                            type="button"
                            size="xs"
                            variant={alreadyShared ? 'outline' : 'primary'}
                            disabled={sharingDoctorBusy || alreadyShared}
                            onClick={() => onShareWithDoctor(doc.username, patientNote)}
                            className="shrink-0"
                          >
                            {alreadyShared ? 'Đã chia sẻ ✓' : 'Chia sẻ'}
                          </Button>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <div className="flex-1 min-w-0">
                      <Input
                        value={customDoctorUsername}
                        onChange={(e) => setCustomDoctorUsername(e.target.value)}
                        placeholder="Hoặc nhập tên tài khoản bác sĩ (vd: dr_minh)..."
                        className="h-8 bg-white text-xs"
                      />
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={sharingDoctorBusy || !customDoctorUsername.trim()}
                      onClick={() => {
                        const target = customDoctorUsername.trim().replace(/^@/, '');
                        if (!target) return;
                        onShareWithDoctor(target, patientNote);
                        setCustomDoctorUsername('');
                      }}
                      className="h-8 shrink-0"
                    >
                      Cấp quyền
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          </div>

          {/* 4. OPTIONAL COLLAPSED WAVEFORM PREVIEW (Hidden by default so non-specialists are never overwhelmed) */}
          <details className="group rounded-2xl border border-[#DCE6DF] bg-white overflow-hidden">
            <summary className="list-none cursor-pointer px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[#F5FAF7] transition-colors">
              <div className="flex items-center gap-2.5 min-w-0">
                <Activity className="size-4 text-[#15803D] shrink-0" aria-hidden />
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-semibold text-[#141413]">
                    Xem hình ảnh sóng não trực quan (không bắt buộc)
                  </div>
                  <div className="text-[11px] text-[#6E6D68]">
                    Chỉ để tham khảo trực quan — bác sĩ sẽ xem phiên bản chi tiết đầy đủ khi bạn gửi bản ghi
                  </div>
                </div>
              </div>
              <ChevronDown
                className="size-4 text-[#6E6D68] shrink-0 transition-transform group-open:rotate-180"
                aria-hidden
              />
            </summary>

            <div className="border-t border-[#DCE6DF] p-4 space-y-2.5 bg-[#FAFDFB]">
              <BrainWaveformViewer
                waveforms={analysis.waveforms}
                samplingRateHz={analysis.samplingRateHz}
                isProfessional={false}
                hideInternalHeader={true}
                channelQuality={channelQuality}
                title="Hình ảnh sóng não tham khảo"
                subtitle="Dữ liệu đầy đủ được giữ nguyên vẹn khi gửi cho bác sĩ"
              />
            </div>
          </details>
        </>
      )}
    </div>
  );
}
