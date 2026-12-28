import { useEffect, useMemo, useState } from 'react';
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
  UserCheck,
  X,
} from 'lucide-react';
import type { QeegAnalysisResult } from '../api/types';
import { CompactWaveform } from './CompactWaveform';
import { BottomSheet, cn } from './ui';

export interface PatientEegMobileViewProps {
  analysis: QeegAnalysisResult | null;
  analyzing: boolean;
  err: string | null;
  analysisSource: 'case' | 'csv';
  csvFileName: string | null;
  caseId: string;
  isDemonstrationData: boolean;
  aiSuppressedByQuality: boolean;
  qualityScore: number;
  deidentifiedConfirmed: boolean;
  onConfirm: (value: boolean) => void;
  savedDatasetId: string | null;
  savingBusy: boolean;
  sendingToDoctorBusy: boolean;
  sharingDoctorBusy: boolean;
  sharedDoctorUsernames: string[];
  feedback: { kind: 'ok' | 'err'; text: string } | null;
  onTriggerCsvPick: () => void;
  onSelectCase: (caseId: string) => void;
  onSaveSimple: (note: string) => void;
  onSendToDoctor: (note: string) => void;
  onShareWithDoctor: (doctorUsername: string, note: string) => void;
  onExportDoctorReport: (note: string) => void;
  onOpenSavedTab: () => void;
}

export const PATIENT_MOBILE_SAMPLE_LABELS: Record<
  string,
  { label: string; shortDesc: string }
> = {
  case_healthy_alpha: {
    label: 'Thư giãn, tỉnh táo',
    shortDesc: 'Nhịp não ổn định, cân bằng hai bên',
  },
  case_sleep_fatigue_n3: {
    label: 'Buồn ngủ / Mệt mỏi',
    shortDesc: 'Nhịp chậm tăng nhẹ, giảm tập trung',
  },
  case_epilepsy_temporal: {
    label: 'Nhịp sóng có biến động lạ',
    shortDesc: 'Có đoạn sóng bất thường cần bác sĩ xem',
  },
  case_ischemia_lvo: {
    label: 'Hai bên não chênh lệch',
    shortDesc: 'Bên trái và bên phải hoạt động không đều',
  },
  case_ich_hemorrhage: {
    label: 'Sóng chậm bất thường rõ',
    shortDesc: 'Cần bác sĩ chuyên khoa kiểm tra sớm',
  },
  case_ads1299_hardware: {
    label: 'Bản đo mẫu từ vòng đo NeuroLink',
    shortDesc: 'Tín hiệu ghi thử từ thiết bị đeo đầu',
  },
};

const PATIENT_MOBILE_SAMPLE_ORDER = [
  'case_healthy_alpha',
  'case_sleep_fatigue_n3',
  'case_epilepsy_temporal',
  'case_ischemia_lvo',
  'case_ich_hemorrhage',
  'case_ads1299_hardware',
] as const;

const RECOMMENDED_DOCTORS = [
  { username: 'dr_minh', name: 'BS. CKII Nguyễn Văn Minh', specialty: 'Chuyên khoa Thần kinh' },
  { username: 'prof_lan', name: 'PGS. TS. Trần Mai Lan', specialty: 'Khoa học Thần kinh' },
  { username: 'bs_noitru_khang', name: 'BS. Nội trú Lê Minh Khang', specialty: 'Thần kinh tổng quát' },
] as const;

function buildMobilePatientSummary(
  analysis: QeegAnalysisResult,
  aiSuppressedByQuality: boolean,
  qualityScore: number,
) {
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
          ? 'Có chút nhiễu nhẹ, vẫn có thể gửi bác sĩ xem.'
          : 'Nên ngồi yên, chỉnh lại cảm biến và đo lại.',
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
      const scale = 100 / partialSum;
      deltaPct = Math.floor(deltaPct * scale);
      thetaPct = Math.floor(thetaPct * scale);
      alphaPct = 100 - deltaPct - thetaPct;
      betaPct = 0;
    } else {
      betaPct = 100 - partialSum;
    }
  }

  const states = [
    {
      key: 'relax',
      label: 'Thư giãn, tỉnh táo',
      hint: 'Khi nhắm mắt nghỉ ngơi, tâm trí bình tĩnh',
      pct: alphaPct,
      barClass: 'bg-[#16A34A]',
    },
    {
      key: 'focus',
      label: 'Tập trung, suy nghĩ',
      hint: 'Khi làm việc, suy nghĩ hoặc hơi căng thẳng',
      pct: betaPct,
      barClass: 'bg-sky-600',
    },
    {
      key: 'drowsy',
      label: 'Mơ màng, buồn ngủ',
      hint: 'Khi thả lỏng sâu, buồn ngủ hoặc mệt mắt',
      pct: thetaPct,
      barClass: 'bg-violet-500',
    },
    {
      key: 'deepRest',
      label: 'Nghỉ sâu / Nhịp chậm',
      hint: 'Thường cao khi ngủ sâu hoặc cơ thể rất mệt',
      pct: deltaPct,
      barClass: 'bg-amber-500',
    },
  ];

  let alertness: { available: boolean; score: number; label: string; detail: string };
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
      detail: 'Tâm trí đang bình tĩnh, nghỉ ngơi dễ chịu.',
    };
  } else if (betaPct >= 32) {
    alertness = {
      available: true,
      score: Math.min(92, Math.round(52 + betaPct * 0.85)),
      label: 'Tập trung cao',
      detail: 'Não đang hoạt động tích cực hoặc hơi căng thẳng.',
    };
  } else if (deltaPct + thetaPct >= 55) {
    alertness = {
      available: true,
      score: Math.max(20, Math.round(98 - (deltaPct + thetaPct) * 0.78)),
      label: 'Hơi mệt / Chậm',
      detail: 'Nhịp não chậm lại — thường gặp khi buồn ngủ hoặc thiếu ngủ.',
    };
  } else {
    alertness = {
      available: true,
      score: 74,
      label: 'Tỉnh táo tự nhiên',
      detail: 'Các trạng thái hoạt động phân bố khá hài hòa.',
    };
  }

  const bsiVal = Number.isFinite(analysis.biomarkers.meanBsi)
    ? Math.max(0, Math.min(1, analysis.biomarkers.meanBsi))
    : 0;
  const balancePct = Math.max(0, Math.min(100, Math.round((1 - bsiVal) * 100)));
  let balance: {
    available: boolean;
    pct: number;
    label: string;
    detail: string;
    tone: 'good' | 'warn' | 'attention';
  };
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
      detail: 'Hai bên não trái – phải hoạt động đồng đều.',
      tone: 'good',
    };
  } else if (bsiVal < 0.3) {
    balance = {
      available: true,
      pct: balancePct,
      label: 'Chênh lệch nhẹ',
      detail: 'Hai bên hơi khác nhau — nên theo dõi thêm.',
      tone: 'warn',
    };
  } else {
    balance = {
      available: true,
      pct: balancePct,
      label: 'Chênh lệch rõ',
      detail: 'Hai bên não chênh lệch nhiều — nên gửi bác sĩ xem.',
      tone: 'attention',
    };
  }

  if (aiSuppressedByQuality) {
    return {
      tone: 'retry' as const,
      badge: 'Cần đo lại',
      headline: 'Bản đo bị nhiễu, chưa đủ rõ để nhận xét',
      summary:
        'Cảm biến có thể chưa áp sát hoặc bạn cử động nhiều lúc đo. Hãy ngồi yên, thả lỏng và đo lại — hoặc vẫn có thể gửi cho bác sĩ kiểm tra.',
      recommendation: 'Đo lại ở nơi yên tĩnh hoặc bấm "Gửi hỏi Bác sĩ ngay".',
      urgentWarning: undefined,
      clarity,
      alertness,
      balance,
      states,
    };
  }

  const label = analysis.classificationLabel;
  const darVal = Number.isFinite(analysis.biomarkers.meanDar)
    ? analysis.biomarkers.meanDar
    : 0;
  const isNormalControlRange =
    label === 'CONTROL' && (bsiVal < 0.28 || (bsiVal < 0.16 && darVal < 2.5));
  const hasFocalSlowingOrAsymmetry =
    bsiVal >= 0.28 ||
    (label !== 'CONTROL' &&
      !(bsiVal < 0.16 && darVal < 2.5) &&
      (analysis.signalQuality?.abnormalSegments ?? []).some((seg) =>
        /FOCAL_SLOWING|ASYM/i.test(seg.type),
      ));

  if (isNormalControlRange) {
    return {
      tone: 'calm' as const,
      badge: 'Ổn định',
      headline: 'Hoạt động sóng não đang ổn định và cân bằng',
      summary:
        'Hai bên não trái – phải hoạt động đồng đều, nhịp nghỉ ngơi tỉnh táo rõ ràng. Đây là bản tóm tắt tham khảo nhanh, không thay thế thăm khám của bác sĩ.',
      recommendation: 'Bạn có thể lưu lại theo dõi định kỳ hoặc gửi bác sĩ xem thêm nếu cần.',
      urgentWarning: undefined,
      clarity,
      alertness,
      balance,
      states,
    };
  }

  if (label === 'COGNITIVE_FATIGUE' && !hasFocalSlowingOrAsymmetry) {
    return {
      tone: 'fatigue' as const,
      badge: 'Dấu hiệu mệt mỏi',
      headline: 'Não đang có dấu hiệu buồn ngủ hoặc giảm tập trung',
      summary:
        'Nhịp sóng chậm tăng nhẹ ở cả hai bên não — thường gặp khi thiếu ngủ, làm việc căng thẳng hoặc đang rất buồn ngủ lúc đo.',
      recommendation: 'Hãy nghỉ ngơi và đo lại sau. Nếu hay mệt kéo dài, hãy gửi cho bác sĩ tư vấn.',
      urgentWarning: undefined,
      clarity,
      alertness,
      balance,
      states,
    };
  }

  if (label === 'EPILEPTIFORM_SLOWING') {
    return {
      tone: 'attention' as const,
      badge: 'Nên gửi bác sĩ xem',
      headline: 'Ghi nhận nhịp sóng khác thường — Nên gửi bác sĩ kiểm tra',
      summary:
        'Hệ thống phát hiện một số đoạn sóng thay đổi khác nhịp nghỉ thông thường. Thiết bị cá nhân không tự chẩn đoán — bác sĩ cần xem bản ghi gốc.',
      recommendation: 'Bạn có thể gửi bản tóm tắt và trao đổi với bác sĩ về tệp gốc.',
      urgentWarning: undefined,
      clarity,
      alertness,
      balance,
      states,
    };
  }

  if (label === 'HEMORRHAGIC_STROKE') {
    return {
      tone: 'attention' as const,
      badge: 'Nên khám sớm',
      headline: 'Ghi nhận sóng chậm bất thường rõ — Nên gửi bác sĩ đánh giá sớm',
      summary:
        'Bản ghi có nhiều nhịp chậm bất thường khác với trạng thái tỉnh táo bình thường. Bác sĩ chuyên khoa cần đối chiếu triệu chứng thực tế của bạn.',
      recommendation: 'Gửi ngay bản ghi kèm mô tả triệu chứng của bạn cho bác sĩ chuyên khoa.',
      urgentWarning:
        'Nếu bạn đang đau đầu dữ dội đột ngột, yếu liệt tay chân, nói khó hoặc chóng mặt nặng, hãy đến cơ sở y tế cấp cứu ngay.',
      clarity,
      alertness,
      balance,
      states,
    };
  }

  return {
    tone: 'attention' as const,
    badge: 'Nên gửi bác sĩ xem',
    headline: 'Hai bên não hoạt động chênh lệch — Nên gửi bác sĩ xem sớm',
    summary:
      'Hệ thống nhận thấy hoạt động giữa bên trái và bên phải não chênh lệch rõ. Thiết bị cá nhân không dùng để chẩn đoán — bác sĩ cần xem bản ghi gốc.',
    recommendation: 'Bạn có thể gửi bản tóm tắt và trao đổi với bác sĩ về tệp gốc.',
    urgentWarning:
      'Nếu đang có dấu hiệu đột ngột như yếu một bên người, nói khó, nhìn mờ hoặc đau đầu dữ dội, hãy liên hệ cấp cứu y tế ngay.',
    clarity,
    alertness,
    balance,
    states,
  };
}

export function PatientEegMobileView({
  analysis,
  analyzing,
  err,
  analysisSource,
  csvFileName,
  caseId,
  isDemonstrationData,
  aiSuppressedByQuality,
  qualityScore,
  deidentifiedConfirmed,
  onConfirm,
  savedDatasetId,
  savingBusy,
  sendingToDoctorBusy,
  sharingDoctorBusy,
  sharedDoctorUsernames,
  feedback,
  onTriggerCsvPick,
  onSelectCase,
  onSaveSimple,
  onSendToDoctor,
  onShareWithDoctor,
  onExportDoctorReport,
  onOpenSavedTab,
}: PatientEegMobileViewProps) {
  const [sampleSheetOpen, setSampleSheetOpen] = useState(false);
  const [patientNote, setPatientNote] = useState('');
  const [showDirectShare, setShowDirectShare] = useState(false);
  const [customDoctorUsername, setCustomDoctorUsername] = useState('');

  useEffect(() => {
    setPatientNote('');
    setShowDirectShare(false);
  }, [analysisSource, caseId, csvFileName]);

  const summary = useMemo(
    () =>
      analysis
        ? buildMobilePatientSummary(analysis, aiSuppressedByQuality, qualityScore)
        : null,
    [analysis, aiSuppressedByQuality, qualityScore],
  );

  const activeSampleLabel =
    analysisSource === 'csv' && csvFileName
      ? csvFileName
      : PATIENT_MOBILE_SAMPLE_LABELS[caseId]?.label ?? 'Tình huống minh họa';

  const heroCls =
    summary?.tone === 'calm'
      ? 'border-[#BBF7D0] bg-[#F5FCF8]'
      : summary?.tone === 'retry'
        ? 'border-rose-200 bg-rose-50/50'
        : 'border-amber-200 bg-amber-50/60';

  const badgeCls =
    summary?.tone === 'calm'
      ? 'border-[#86EFAC] bg-[#ECFDF3] text-[#15803D]'
      : summary?.tone === 'retry'
        ? 'border-rose-300 bg-rose-50 text-rose-800'
        : 'border-amber-300 bg-amber-100/80 text-amber-950';

  return (
    <div className="space-y-3">
      {/* Clean 2-button mobile action bar */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onTriggerCsvPick}
          className={cn(
            'inline-flex items-center justify-center gap-1.5 h-11 rounded-2xl border px-3 text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer',
            analysisSource === 'csv'
              ? 'border-[#16A34A] bg-[#16A34A] text-white'
              : 'border-[#16A34A] bg-white text-[#15803D]',
          )}
        >
          <FileUp className="size-4 shrink-0" aria-hidden />
          <span className="truncate">Tải tệp đo (CSV)</span>
        </button>

        <button
          type="button"
          onClick={() => setSampleSheetOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={sampleSheetOpen}
          className="inline-flex items-center justify-between gap-1.5 h-11 rounded-2xl border border-[#DCE6DF] bg-white px-3 text-xs font-semibold text-[#111827] active:scale-[0.98] transition-all cursor-pointer min-w-0"
        >
          <span className="truncate">{activeSampleLabel}</span>
          <ChevronDown className="size-4 text-[#5B6860] shrink-0" aria-hidden />
        </button>
      </div>

      {analysisSource === 'csv' && csvFileName && (
        <div className="flex items-center justify-between gap-2 rounded-full border border-[#BBF7D0] bg-[#ECFDF3] px-3.5 py-1.5 text-xs text-[#15803D]">
          <span className="truncate font-medium">Tệp của bạn: {csvFileName}</span>
          <button
            type="button"
            onClick={() => onSelectCase('case_healthy_alpha')}
            aria-label="Quay về mẫu minh họa"
            className="flex size-7 shrink-0 items-center justify-center rounded-full hover:bg-[#16A34A]/15 cursor-pointer"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
      )}

      {isDemonstrationData && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50/85 px-3.5 py-2 text-[11px] leading-snug text-amber-900"
        >
          <Info className="size-4 text-amber-700 shrink-0 mt-0.5" aria-hidden />
          <span>
            <strong>Đang xem dữ liệu minh họa</strong> — Tải tệp đo (CSV) hoặc mở mục <strong>Thiết bị</strong> để xem bản đo thật của bạn.
          </span>
        </div>
      )}

      {err && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
          {err}
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className={cn(
            'rounded-2xl border px-3.5 py-2.5 text-xs font-medium flex items-center justify-between gap-2',
            feedback.kind === 'err'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-[#BBF7D0] bg-[#ECFDF3] text-[#15803D]',
          )}
        >
          <span>{feedback.text}</span>
          {feedback.kind === 'ok' && (
            <button
              type="button"
              onClick={onOpenSavedTab}
              className="underline font-bold shrink-0 cursor-pointer"
            >
              Xem lịch sử
            </button>
          )}
        </div>
      )}

      {analyzing && !analysis ? (
        <div className="rounded-2xl border border-[#DCE6DF] bg-white p-6 text-center text-xs text-[#5B6860]">
          Đang đọc bản đo sóng não của bạn...
        </div>
      ) : analysis && summary ? (
        <>
          {/* 1. Hero Summary Card */}
          <section className={cn('rounded-2xl border p-4 space-y-3', heroCls)}>
            <div className="flex items-start gap-3">
              <div
                className={cn(
                  'flex size-10 shrink-0 items-center justify-center rounded-2xl',
                  summary.tone === 'calm'
                    ? 'bg-[#DCFCE7] text-[#15803D]'
                    : summary.tone === 'retry'
                      ? 'bg-rose-100 text-rose-700'
                      : 'bg-amber-100 text-amber-900',
                )}
              >
                {summary.tone === 'calm' ? (
                  <HeartPulse className="size-5" aria-hidden />
                ) : (
                  <AlertCircle className="size-5" aria-hidden />
                )}
              </div>
              <div className="min-w-0 space-y-1">
                <span
                  className={cn(
                    'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold',
                    badgeCls,
                  )}
                >
                  {summary.badge}
                </span>
                <h2 className="text-sm font-bold text-[#111827] leading-snug">
                  {summary.headline}
                </h2>
              </div>
            </div>

            <p className="text-xs text-[#374151] leading-relaxed">{summary.summary}</p>

            {summary.urgentWarning && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11.5px] text-rose-900 leading-relaxed"
              >
                <strong>Lưu ý an toàn:</strong> {summary.urgentWarning}
              </div>
            )}

            <p className="text-[11px] text-[#5B6860] pt-2 border-t border-[#DCE6DF]/80">
              <strong className="text-[#111827]">Gợi ý:</strong> {summary.recommendation}
            </p>
          </section>

          {/* 2. Three Easy Wellness Cards */}
          <div className="grid grid-cols-1 gap-2.5">
            {/* Signal Clarity */}
            <div className="rounded-2xl border border-[#DCE6DF] bg-white p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#5B6860]">Độ rõ của bản đo</span>
                <span
                  className={cn(
                    'rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                    summary.clarity.tone === 'good'
                      ? 'bg-[#ECFDF3] text-[#15803D]'
                      : summary.clarity.tone === 'warn'
                        ? 'bg-amber-50 text-amber-800'
                        : 'bg-rose-50 text-rose-700',
                  )}
                >
                  {summary.clarity.label} · {summary.clarity.pct}%
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#EFF6F1] overflow-hidden">
                <div
                  className={cn(
                    'h-full rounded-full',
                    summary.clarity.tone === 'good'
                      ? 'bg-[#16A34A]'
                      : summary.clarity.tone === 'warn'
                        ? 'bg-amber-500'
                        : 'bg-rose-500',
                  )}
                  style={{ width: `${summary.clarity.pct}%` }}
                />
              </div>
              <p className="text-[11.5px] text-[#5B6860]">{summary.clarity.detail}</p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {/* Alertness */}
              <div className="rounded-2xl border border-[#DCE6DF] bg-white p-3.5 space-y-1.5">
                <span className="text-[11px] font-semibold text-[#5B6860] block">
                  Thư giãn &amp; tỉnh táo
                </span>
                <div className="text-lg font-bold text-[#111827] tabular-nums">
                  {summary.alertness.available ? `${summary.alertness.score}/100` : '—'}
                </div>
                <span
                  className={cn(
                    'inline-block rounded-full px-2 py-0.5 text-[10.5px] font-semibold',
                    !summary.alertness.available
                      ? 'bg-slate-100 text-slate-600'
                      : summary.alertness.score < 55
                        ? 'bg-amber-50 text-amber-800'
                        : 'bg-[#ECFDF3] text-[#15803D]',
                  )}
                >
                  {summary.alertness.label}
                </span>
                <p className="text-[11px] text-[#5B6860] leading-snug">
                  {summary.alertness.detail}
                </p>
              </div>

              {/* Balance */}
              <div className="rounded-2xl border border-[#DCE6DF] bg-white p-3.5 space-y-1.5">
                <span className="text-[11px] font-semibold text-[#5B6860] block">
                  Cân bằng hai bên não
                </span>
                <div className="text-lg font-bold text-[#111827] tabular-nums">
                  {summary.balance.available ? `${summary.balance.pct}%` : '—'}
                </div>
                <span
                  className={cn(
                    'inline-block rounded-full px-2 py-0.5 text-[10.5px] font-semibold',
                    summary.balance.tone === 'good'
                      ? 'bg-[#ECFDF3] text-[#15803D]'
                      : 'bg-amber-50 text-amber-800',
                  )}
                >
                  {summary.balance.label}
                </span>
                <p className="text-[11px] text-[#5B6860] leading-snug">
                  {summary.balance.detail}
                </p>
              </div>
            </div>
          </div>

          {/* 3. Everyday Brain States */}
          <section className="rounded-2xl border border-[#DCE6DF] bg-white p-4 space-y-3">
            <div>
              <h3 className="text-xs font-bold text-[#111827] flex items-center gap-1.5">
                <Sparkles className="size-3.5 text-[#16A34A]" aria-hidden />
                <span>Nhịp não nghiêng về trạng thái nào?</span>
              </h3>
              <p className="text-[11px] text-[#5B6860] mt-0.5">
                Quy đổi từ bản đo sang 4 trạng thái quen thuộc
              </p>
            </div>

            {aiSuppressedByQuality ? (
              <p className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900">
                Bản đo bị nhiễu nên tạm ẩn tỷ lệ các trạng thái. Bạn có thể đo lại hoặc gửi cho bác sĩ kiểm tra.
              </p>
            ) : (
              <div className="space-y-3">
                {summary.states.map((st) => (
                  <div key={st.key} className="space-y-1">
                    <div className="flex items-baseline justify-between text-xs">
                      <span className="font-semibold text-[#111827]">{st.label}</span>
                      <span className="font-bold text-[#111827] tabular-nums">{st.pct}%</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-[#EFF6F1] overflow-hidden">
                      <div
                        className={cn('h-full rounded-full', st.barClass)}
                        style={{ width: `${Math.max(3, st.pct)}%` }}
                      />
                    </div>
                    <p className="text-[10.5px] text-[#5B6860]">{st.hint}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 4. Send to Doctor Handoff Card */}
          <section className="rounded-2xl border border-[#86EFAC] bg-[#FAFDFB] p-4 space-y-3">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1 rounded-full border border-[#BBF7D0] bg-[#ECFDF3] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#15803D]">
                <ShieldCheck className="size-3" aria-hidden />
                <span>Chia sẻ bản tóm tắt và ghi chú</span>
              </span>
              <h3 className="text-sm font-bold text-[#111827]">Gửi bản ghi này cho Bác sĩ xem</h3>
              <p className="text-xs text-[#5B6860] leading-relaxed">
                Bác sĩ nhận bản tóm tắt và ghi chú khi bạn chia sẻ. Tệp sóng gốc vẫn ở máy bạn.
              </p>
            </div>

            {!savedDatasetId && (
              <label className="flex items-start gap-2 text-xs text-[#262624]">
                <input type="checkbox" checked={deidentifiedConfirmed} onChange={e => onConfirm(e.target.checked)} className="size-5 shrink-0" />
                Tôi đã bỏ thông tin nhận diện cá nhân trước khi lưu hoặc gửi tóm tắt.
              </label>
            )}
            <input
              type="text"
              value={patientNote}
              onChange={(e) => setPatientNote(e.target.value)}
              placeholder="Ghi chú cảm giác lúc đo (vd: hơi đau đầu, mất ngủ)..."
              aria-label="Ghi chú cảm giác lúc đo"
              className="w-full h-11 rounded-2xl border border-[#DCE6DF] bg-white px-3.5 text-xs text-[#111827] focus:border-[#16A34A] focus:outline-none"
            />

            <button
              type="button"
              disabled={sendingToDoctorBusy}
              onClick={() => onSendToDoctor(patientNote)}
              className="flex w-full items-center justify-center gap-2 h-11 rounded-full bg-[#16A34A] text-xs font-semibold text-white active:scale-[0.98] transition-transform disabled:opacity-50 cursor-pointer"
            >
              <Send className="size-4" aria-hidden />
              <span>{sendingToDoctorBusy ? 'Đang chuẩn bị bản ghi...' : 'Gửi hỏi Bác sĩ chuyên khoa ngay'}</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={savingBusy}
                onClick={() => onSaveSimple(patientNote)}
                className="flex items-center justify-center gap-1.5 h-11 rounded-full border border-[#DCE6DF] bg-white px-3 text-xs font-semibold text-[#111827] cursor-pointer disabled:opacity-50"
              >
                <BookmarkCheck className="size-3.5 text-[#15803D]" aria-hidden />
                <span>{savedDatasetId ? 'Đã lưu ✓' : 'Lưu lịch sử'}</span>
              </button>

              <button
                type="button"
                onClick={() => onExportDoctorReport(patientNote)}
                className="flex items-center justify-center gap-1.5 h-11 rounded-full border border-[#DCE6DF] bg-white px-3 text-xs font-semibold text-[#15803D] cursor-pointer"
              >
                <FileDown className="size-3.5" aria-hidden />
                <span>Tải báo cáo</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowDirectShare((v) => !v)}
              className="flex w-full items-center justify-center gap-1.5 h-10 rounded-xl border border-[#DCE6DF] bg-white text-xs font-medium text-[#374151] cursor-pointer"
            >
              <UserCheck className="size-3.5 text-[#15803D]" aria-hidden />
              <span>{showDirectShare ? 'Ẩn danh sách bác sĩ quen' : 'Chia sẻ trực tiếp cho bác sĩ quen'}</span>
            </button>

            {showDirectShare && (
              <div className="space-y-2 pt-1">
                {RECOMMENDED_DOCTORS.map((doc) => {
                  const shared = sharedDoctorUsernames.includes(doc.username);
                  return (
                    <div
                      key={doc.username}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#DCE6DF] bg-white px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[#111827] truncate">{doc.name}</div>
                        <div className="text-[10.5px] text-[#5B6860]">{doc.specialty}</div>
                      </div>
                      <button
                        type="button"
                        disabled={sharingDoctorBusy || shared}
                        onClick={() => onShareWithDoctor(doc.username, patientNote)}
                        className={cn(
                          'shrink-0 rounded-full px-3 h-8 text-[11px] font-semibold cursor-pointer disabled:opacity-50',
                          shared
                            ? 'border border-[#BBF7D0] bg-[#ECFDF3] text-[#15803D]'
                            : 'bg-[#16A34A] text-white',
                        )}
                      >
                        {shared ? 'Đã chia sẻ ✓' : 'Chia sẻ'}
                      </button>
                    </div>
                  );
                })}
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={customDoctorUsername}
                    onChange={(e) => setCustomDoctorUsername(e.target.value)}
                    placeholder="Hoặc nhập tài khoản bác sĩ (vd: dr_minh)..."
                    aria-label="Tài khoản bác sĩ"
                    className="flex-1 min-w-0 h-10 rounded-xl border border-[#DCE6DF] bg-white px-3 text-xs text-[#111827] focus:border-[#16A34A] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={sharingDoctorBusy || !customDoctorUsername.trim()}
                    onClick={() => {
                      const clean = customDoctorUsername.trim().replace(/^@/, '');
                      if (!clean) return;
                      onShareWithDoctor(clean, patientNote);
                      setCustomDoctorUsername('');
                    }}
                    className="shrink-0 h-10 rounded-xl border border-[#16A34A] bg-white px-3 text-xs font-semibold text-[#15803D] disabled:opacity-40 cursor-pointer"
                  >
                    Cấp quyền
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* 5. Optional Collapsed Visual Waveform Preview */}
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
            <div className="border-t border-[#EDF3EF] p-3 bg-[#FAFDFB] space-y-2">
              <CompactWaveform
                waveforms={analysis.waveforms}
                dark={false}
                plainLanguage={true}
              />
              <p className="text-[11px] text-[#5B6860]">
                Hình ảnh tham khảo — bác sĩ sẽ xem phiên bản chi tiết đầy đủ khi bạn gửi bản ghi.
              </p>
            </div>
          </details>
        </>
      ) : null}

      {/* Friendly Sample Picker BottomSheet */}
      <BottomSheet
        open={sampleSheetOpen}
        onClose={() => setSampleSheetOpen(false)}
        title="Chọn tình huống minh họa"
      >
        <div className="space-y-2 text-xs">
          {PATIENT_MOBILE_SAMPLE_ORDER.map((id) => {
            const meta = PATIENT_MOBILE_SAMPLE_LABELS[id]!;
            const active = analysisSource === 'case' && caseId === id;
            return (
              <button
                key={id}
                type="button"
                data-case-id={id}
                onClick={() => {
                  onSelectCase(id);
                  setSampleSheetOpen(false);
                }}
                className={cn(
                  'w-full text-left rounded-2xl border p-3.5 flex items-center justify-between gap-2 cursor-pointer transition-colors',
                  active
                    ? 'border-[#16A34A] bg-[#ECFDF3] text-[#15803D]'
                    : 'border-[#DCE6DF] bg-white text-[#111827]',
                )}
              >
                <div className="min-w-0">
                  <strong className="block text-xs">{meta.label}</strong>
                  <span className="text-[11px] text-[#5B6860] block mt-0.5">{meta.shortDesc}</span>
                </div>
                {active && <CheckCircle2 className="size-4 shrink-0 text-[#16A34A]" aria-hidden />}
              </button>
            );
          })}
        </div>
      </BottomSheet>
    </div>
  );
}
