import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MutableRefObject,
} from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  Battery,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Cpu,
  Flag,
  HardDrive,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Save,
  ShieldCheck,
  Square,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { devicesApi } from '../../api/endpoints';
import { errorMessage } from '../../api/client';
import type {
  DeviceAlertItem,
  DeviceCommandLifecycleStatus,
  DeviceCommandStatusItem,
  DeviceRealtimeEventDetail,
  DeviceRecordingSessionItem,
  DeviceSimulationScenario,
  DeviceStatus,
  DeviceWaveformEventPayload,
  HardwareDeviceItem,
} from '../../api/types';
import { Alert, Button, Card, Input, Spinner, cn } from '../../components/ui';
import { useMode } from '../../context/ModeContext';
import { DEVICE_REALTIME_EVENT_NAME, useRealtimeStatus } from '../realtime/useRealtimeEvents';
import {
  CHANNEL_NAMES,
  COMMAND_MAX_POLLS,
  COMMAND_POLL_INTERVAL_MS,
  STALE_THRESHOLD_MS,
  applyCommandDispatchResponse,
  applyCommandStatusUpdate,
  buildWifiSetCli,
  doesWaveformEventMatchDevice,
  formatAiDar,
  formatRelativeLastSeen,
  isCommandInFlightState,
  isTelemetryStale,
  isTerminalCommandStatus,
  isValidDeviceCode,
  pollCommandStatusUntilSettled,
  resolveConfirmedSdRecording,
  resolveQeegProvenanceMeta,
  validateTelemetryPayload,
  type DeviceCommandState,
} from './hardwareUtils';

export interface HardwareDevicePanelProps {
  isProfessional?: boolean;
}

const PLAIN_ELECTRODE_LABELS: Record<string, string> = {
  F3: 'Trán trái',
  F4: 'Trán phải',
  C3: 'Đỉnh trái',
  C4: 'Đỉnh phải',
  O1: 'Chẩm trái',
  O2: 'Chẩm phải',
  T3: 'Thái dương trái',
  T4: 'Thái dương phải',
};
const CHANNEL_COUNT = CHANNEL_NAMES.length;
const RING_CAPACITY = 1000; // 2s window at 500 Hz
const TRACE_COLORS_GENERAL = [
  '#0D9488',
  '#0F766E',
  '#14B8A6',
  '#0D9488',
  '#0F766E',
  '#14B8A6',
  '#0D9488',
  '#0F766E',
] as const;
const TRACE_COLORS_PRO = [
  '#1E293B',
  '#334155',
  '#0F766E',
  '#1D4ED8',
  '#1E293B',
  '#334155',
  '#0F766E',
  '#1D4ED8',
] as const;

type ScopeScaleUv = 'auto' | 50 | 100 | 200;

interface CreatedCredentialBanner {
  deviceId: string;
  deviceCode: string;
  deviceName: string;
  apiKey: string;
  wifiSetCommand: string;
  wsAuthHeader?: string;
  wsAuthGuidance?: string;
}

function formatStatusMeta(status: DeviceStatus, isProfessional: boolean) {
  switch (status) {
    case 'STREAMING':
      return {
        label: 'Đang phát trực tiếp',
        badge: isProfessional
          ? 'bg-teal-50 text-teal-800 border-teal-200'
          : 'bg-teal-50 text-teal-800 border-teal-200',
        dot: 'bg-teal-600 animate-pulse',
      };
    case 'ONLINE':
      return {
        label: 'Trực tuyến',
        badge: 'bg-teal-50 text-teal-800 border-teal-200',
        dot: 'bg-teal-600',
      };
    case 'ALERT':
      return {
        label: 'Cảnh báo',
        badge: 'bg-red-50 text-red-700 border-red-200',
        dot: 'bg-red-600 animate-pulse',
      };
    default:
      return {
        label: 'Ngoại tuyến',
        badge: 'bg-slate-100 text-slate-700 border-slate-300',
        dot: 'bg-slate-400',
      };
  }
}

function formatAlertBadge(severity: DeviceAlertItem['severity']) {
  if (severity === 'CRITICAL') {
    return 'bg-red-50 text-red-700 border-red-200';
  }
  if (severity === 'WARNING') {
    return 'bg-amber-50 text-amber-800 border-amber-200';
  }
  return 'bg-teal-50 text-teal-800 border-teal-200';
}

function formatCommandStatusBadge(status: DeviceCommandLifecycleStatus) {
  switch (status) {
    case 'ACKNOWLEDGED':
      return {
        label: 'Đã xác nhận (ACK)',
        className: 'bg-teal-50 text-teal-800 border-teal-200',
      };
    case 'SENT':
      return {
        label: 'Đã gửi · Chờ ACK',
        className: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 'PENDING':
      return {
        label: 'Đang xếp hàng',
        className: 'bg-slate-100 text-slate-700 border-slate-300',
      };
    case 'TIMEOUT':
      return {
        label: 'Quá hạn (TIMEOUT)',
        className: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 'FAILED':
      return {
        label: 'Thất bại',
        className: 'bg-red-50 text-red-700 border-red-200',
      };
  }
}

function formatSseBadge(state: string, authExpired: boolean) {
  if (authExpired) {
    return {
      label: 'Phiên hết hạn (401)',
      className: 'bg-red-50 text-red-700 border-red-200',
      dot: 'bg-red-600',
    };
  }
  switch (state) {
    case 'CONNECTED':
      return {
        label: 'SSE Trực tiếp',
        className: 'bg-teal-50 text-teal-800 border-teal-200',
        dot: 'bg-teal-600',
      };
    case 'CONNECTING':
    case 'AUTHENTICATING':
      return {
        label: 'Đang kết nối SSE',
        className: 'bg-slate-100 text-slate-700 border-slate-300',
        dot: 'bg-slate-500 animate-pulse',
      };
    case 'RECONNECTING':
      return {
        label: 'Đang thử kết nối lại',
        className: 'bg-amber-50 text-amber-800 border-amber-200',
        dot: 'bg-amber-500 animate-pulse',
      };
    case 'ERROR':
      return {
        label: 'Lỗi kênh thời gian thực',
        className: 'bg-red-50 text-red-700 border-red-200',
        dot: 'bg-red-600',
      };
    default:
      return {
        label: 'SSE Ngắt kết nối',
        className: 'bg-slate-100 text-slate-700 border-slate-300',
        dot: 'bg-slate-400',
      };
  }
}

function summarizeSessionQeeg(session: DeviceRecordingSessionItem): {
  label: string;
  tone: 'emerald' | 'amber' | 'red' | 'neutral';
  metrics: string;
  provenanceMeta: ReturnType<typeof resolveQeegProvenanceMeta>;
} {
  const raw = session.qeegResultJson;
  if (!raw || typeof raw !== 'object') {
    return {
      label: 'Chưa phân tích',
      tone: 'neutral',
      metrics: '—',
      provenanceMeta: resolveQeegProvenanceMeta(null),
    };
  }

  const provenanceMeta = resolveQeegProvenanceMeta({
    provenance: raw.provenance,
    engineSource: raw.engineSource,
    degraded: raw.degraded,
    featureSchemaVersion: raw.featureSchemaVersion,
  });

  const title =
    (typeof raw.classificationTitle === 'string' && raw.classificationTitle) ||
    (typeof raw.classificationLabel === 'string' && raw.classificationLabel) ||
    (typeof raw.aiState === 'string' && raw.aiState) ||
    'Đã phân tích qEEG';

  const biomarkers =
    raw.biomarkers && typeof raw.biomarkers === 'object'
      ? (raw.biomarkers as Record<string, unknown>)
      : null;

  const darVal =
    typeof biomarkers?.meanDar === 'number'
      ? biomarkers.meanDar
      : typeof raw.meanDar === 'number'
        ? raw.meanDar
        : typeof raw.dar === 'number'
          ? raw.dar
          : null;

  const bsiVal =
    typeof biomarkers?.meanBsi === 'number'
      ? biomarkers.meanBsi
      : typeof raw.meanBsi === 'number'
        ? raw.meanBsi
        : typeof raw.bsi === 'number'
          ? raw.bsi
          : null;

  const parts: string[] = [];
  if (darVal !== null && Number.isFinite(darVal)) parts.push(`DAR ${darVal.toFixed(2)}`);
  if (bsiVal !== null && Number.isFinite(bsiVal)) parts.push(`BSI ${bsiVal.toFixed(2)}`);

  const upper = title.toUpperCase();
  const isDanger =
    upper.includes('STROKE') ||
    upper.includes('ĐỘT QUỴ') ||
    upper.includes('XUẤT HUYẾT') ||
    upper.includes('THIẾU MÁU') ||
    raw.trafficLight === 'red' ||
    raw.trafficLight === 'purple';
  const isWarn =
    upper.includes('EPILEP') ||
    upper.includes('FATIGUE') ||
    upper.includes('CẢNH BÁO') ||
    raw.trafficLight === 'yellow';

  return {
    label: title,
    tone: isDanger ? 'red' : isWarn ? 'amber' : 'emerald',
    metrics: parts.length > 0 ? parts.join(' · ') : 'Đã hoàn tất phân tích',
    provenanceMeta,
  };
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatFriendlyAiStatus(aiState: string, isProfessional: boolean): string {
  if (isProfessional) return `AI: ${aiState}`;
  const upper = aiState.toUpperCase();
  if (upper.includes('STROKE') || upper.includes('ALERT')) return 'Trạng thái: Cần chú ý';
  if (upper.includes('BATTERY') || upper.includes('LOW')) return 'Trạng thái: Pin yếu';
  return 'Trạng thái: Ổn định';
}

function formatAlertCodeLabel(code: string, isProfessional: boolean): string {
  if (isProfessional) return code;
  const upper = code.toUpperCase();
  if (upper === 'LEAD_OFF' || upper.includes('LOFF') || upper.includes('ELECTRODE')) {
    return 'Độ bám điện cực chưa chặt';
  }
  if (upper === 'STROKE_ALERT' || upper === 'BSI_DAR_HIGH' || upper.includes('STROKE')) {
    return 'Cảnh báo sóng chậm bất thường';
  }
  if (upper === 'LOW_BATTERY' || upper === 'BAT_LOW' || upper.includes('BAT')) {
    return 'Pin thiết bị yếu';
  }
  if (upper.includes('POST_SELF_TEST') || upper.includes('SELF_TEST')) {
    return 'Kiểm tra thiết bị đạt chuẩn';
  }
  return code;
}

function formatAlertMessageText(message: string, isProfessional: boolean): string {
  if (isProfessional) return message;
  if (/ADS1299|uVrms|POST/i.test(message)) {
    return 'Thiết bị đã tự kiểm tra tín hiệu ổn định và các điện cực tiếp xúc tốt.';
  }
  return message;
}

const SCENARIO_LABELS: Record<DeviceSimulationScenario, string> = {
  normal: 'Bình thường',
  stroke_alert: 'Cảnh báo Đột quỵ',
  low_battery: 'Pin yếu',
};

interface OscilloscopeCanvasProps {
  isProfessional: boolean;
  scaleUv: ScopeScaleUv;
  sampleRateSps: number;
  scopePaused: boolean;
  hasSamples: boolean;
  ringRef: MutableRefObject<Float32Array[]>;
  writeIdxRef: MutableRefObject<number>;
  filledCountRef: MutableRefObject<number>;
  dirtyRef: MutableRefObject<boolean>;
  scheduleDrawRef: MutableRefObject<(() => void) | null>;
}

function OscilloscopeCanvas({
  isProfessional,
  scaleUv,
  sampleRateSps,
  scopePaused,
  hasSamples,
  ringRef,
  writeIdxRef,
  filledCountRef,
  dirtyRef,
  scheduleDrawRef,
}: OscilloscopeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef<boolean>(scopePaused);
  const scaleUvRef = useRef<ScopeScaleUv>(scaleUv);
  const sampleRateRef = useRef<number>(sampleRateSps);

  pausedRef.current = scopePaused;
  scaleUvRef.current = scaleUv;
  sampleRateRef.current = sampleRateSps;

  useEffect(() => {
    dirtyRef.current = true;
    scheduleDrawRef.current?.();
  }, [scaleUv, scopePaused, sampleRateSps, dirtyRef, scheduleDrawRef]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = canvasWrapRef.current;
    if (!canvas || !wrap) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const CANVAS_HEIGHT = isProfessional ? 432 : 396;
    const hpBuf = new Float32Array(RING_CAPACITY);
    const notchBuf = new Float32Array(RING_CAPACITY);
    const absBuf = new Float32Array(RING_CAPACITY);
    const tracePalette = isProfessional ? TRACE_COLORS_PRO : TRACE_COLORS_GENERAL;
    const labelColor = isProfessional ? '#1E293B' : '#0F766E';
    const plotBg = isProfessional ? '#F8FAFC' : '#F0FDFA';
    const gridColor = isProfessional ? '#E2E8F0' : '#CCFBF1';
    const borderColor = isProfessional ? '#CBD5E1' : '#99F6E4';

    const drawFrame = () => {
      const width = Math.max(280, Math.floor(wrap.clientWidth));
      const height = CANVAS_HEIGHT;
      const leftGutter = width < 480 ? 34 : 46;
      const rightPad = 10;
      const topPad = 10;
      const bottomPad = 10;
      const plotW = Math.max(100, width - leftGutter - rightPad);
      const plotH = height - topPad - bottomPad;
      const laneH = plotH / CHANNEL_COUNT;
      const scale = scaleUvRef.current;
      const fs = sampleRateRef.current > 10 ? sampleRateRef.current : 500;
      const alphaHp = 1 / (1 + (2 * Math.PI * 0.5) / fs);
      const useNotch = fs > 110;
      const w0 = (2 * Math.PI * 50) / fs;
      const cosW0 = Math.cos(w0);
      const alphaNotch = Math.sin(w0) / (2 * 15);
      const b0 = 1;
      const b1 = -2 * cosW0;
      const b2 = 1;
      const a0 = 1 + alphaNotch;
      const a1 = -2 * cosW0;
      const a2 = 1 - alphaNotch;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = plotBg;
      ctx.fillRect(leftGutter, topPad, plotW, plotH);

      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const vDivs = 8;
      for (let i = 0; i <= vDivs; i++) {
        const x = leftGutter + (plotW * i) / vDivs;
        ctx.moveTo(Math.round(x) + 0.5, topPad);
        ctx.lineTo(Math.round(x) + 0.5, topPad + plotH);
      }
      ctx.stroke();

      ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';

      for (let ch = 0; ch < CHANNEL_COUNT; ch++) {
        const centerY = topPad + laneH * ch + laneH / 2;

        ctx.strokeStyle = gridColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(leftGutter, Math.round(centerY) + 0.5);
        ctx.lineTo(leftGutter + plotW, Math.round(centerY) + 0.5);
        ctx.stroke();

        ctx.fillStyle = labelColor;
        ctx.fillText(CHANNEL_NAMES[ch]!, leftGutter - 8, centerY);
      }

      const rings = ringRef.current;
      const filled = filledCountRef.current;
      const writeIdx = writeIdxRef.current;
      const halfLane = laneH * 0.42;

      if (filled > 1) {
        const startIdx = filled < RING_CAPACITY ? 0 : writeIdx;
        const stepX = plotW / (RING_CAPACITY - 1);

        for (let ch = 0; ch < CHANNEL_COUNT; ch++) {
          const buf = rings[ch]!;
          const centerY = topPad + laneH * ch + laneH / 2;

          const raw0 = buf[startIdx] ?? 0;
          let prevX = Number.isFinite(raw0) ? raw0 : 0;
          let prevY = 0;
          let minRaw = prevX;
          let maxRaw = prevX;
          let sumRaw = prevX;
          hpBuf[0] = 0;

          for (let i = 1; i < filled; i++) {
            const sampleIdx = (startIdx + i) % RING_CAPACITY;
            const rawVal = buf[sampleIdx] ?? 0;
            const xVal = Number.isFinite(rawVal) ? rawVal : prevX;
            if (xVal < minRaw) minRaw = xVal;
            if (xVal > maxRaw) maxRaw = xVal;
            sumRaw += xVal;
            const hpVal = alphaHp * (prevY + xVal - prevX);
            hpBuf[i] = hpVal;
            prevX = xVal;
            prevY = hpVal;
          }

          let displayBuf = hpBuf;
          let sumDisp = 0;
          if (useNotch) {
            let nx1 = 0;
            let nx2 = 0;
            let ny1 = 0;
            let ny2 = 0;
            for (let i = 0; i < filled; i++) {
              const nx0 = hpBuf[i]!;
              const ny0 = (b0 * nx0 + b1 * nx1 + b2 * nx2 - a1 * ny1 - a2 * ny2) / a0;
              notchBuf[i] = ny0;
              sumDisp += ny0;
              nx2 = nx1;
              nx1 = nx0;
              ny2 = ny1;
              ny1 = ny0;
            }
            displayBuf = notchBuf;
          } else {
            for (let i = 0; i < filled; i++) {
              sumDisp += hpBuf[i]!;
            }
          }

          const meanDisp = sumDisp / filled;
          for (let i = 0; i < filled; i++) {
            const centered = displayBuf[i]! - meanDisp;
            displayBuf[i] = centered;
            absBuf[i] = Math.abs(centered);
          }

          const isRail = maxRaw - minRaw < 2 && Math.abs(sumRaw / filled) > 150000;
          let chScale: number;
          if (scale === 'auto') {
            const sortedAbs = absBuf.subarray(0, filled).sort();
            const p95Idx = Math.min(filled - 1, Math.floor(filled * 0.95));
            const p95 = sortedAbs[p95Idx] ?? 0;
            chScale = Math.max(25, p95 * 1.15);
          } else {
            chScale = scale;
          }

          ctx.strokeStyle = isRail ? '#DC2626' : (tracePalette[ch] ?? '#0D9488');
          ctx.lineWidth = 1.4;
          ctx.beginPath();

          for (let i = 0; i < filled; i++) {
            const uv = displayBuf[i]!;
            const clamped = Math.max(-chScale, Math.min(chScale, uv));
            const x = leftGutter + i * stepX;
            const y = centerY - (clamped / chScale) * halfLane;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();

          ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'right';
          ctx.fillStyle = isRail ? '#DC2626' : '#64748B';
          const badgeText = isRail
            ? 'RAIL!'
            : `±${chScale >= 1000 ? `${(chScale / 1000).toFixed(1)}k` : Math.round(chScale)}µV`;
          ctx.fillText(badgeText, leftGutter + plotW - 4, topPad + laneH * ch + 10);
        }
      }

      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 1;
      ctx.strokeRect(leftGutter + 0.5, topPad + 0.5, plotW - 1, plotH - 1);
    };

    let rafId = 0;
    const draw = () => {
      rafId = 0;
      if (pausedRef.current || document.hidden) return;
      if (dirtyRef.current) {
        dirtyRef.current = false;
        drawFrame();
      }
      if (dirtyRef.current && !pausedRef.current && !document.hidden) {
        scheduleDraw();
      }
    };

    const scheduleDraw = () => {
      if (rafId !== 0 || !dirtyRef.current || pausedRef.current || document.hidden) {
        return;
      }
      rafId = window.requestAnimationFrame(draw);
    };

    scheduleDrawRef.current = scheduleDraw;

    const syncCanvasSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssWidth = Math.max(280, Math.floor(wrap.clientWidth));
      canvas.width = Math.floor(cssWidth * dpr);
      canvas.height = Math.floor(CANVAS_HEIGHT * dpr);
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${CANVAS_HEIGHT}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dirtyRef.current = false;
      drawFrame();
    };

    syncCanvasSize();
    const ro = new ResizeObserver(() => syncCanvasSize());
    ro.observe(wrap);

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (dirtyRef.current && !pausedRef.current) {
        scheduleDraw();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    if (dirtyRef.current && !pausedRef.current && !document.hidden) {
      scheduleDraw();
    }

    return () => {
      scheduleDrawRef.current = null;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
      }
      ro.disconnect();
    };
  }, [isProfessional, ringRef, writeIdxRef, filledCountRef, dirtyRef, scheduleDrawRef]);

  const scaleLegendText =
    scaleUv === 'auto'
      ? 'Thang biên độ: Tự động từng kênh (Auto/CH)'
      : `Thang biên độ ±${scaleUv} µV`;

  return (
    <div className="space-y-1.5">
      <div
        ref={canvasWrapRef}
        className={cn(
          'relative w-full overflow-hidden rounded-lg border bg-white',
          isProfessional ? 'border-slate-300' : 'border-teal-200',
        )}
      >
        <canvas
          ref={canvasRef}
          aria-label="Biểu đồ sóng não 8 kênh trực tiếp"
          className="block w-full"
        />
        {!hasSamples && (
          <div className="pointer-events-none absolute inset-y-0 left-9 right-2 sm:left-12 flex items-center justify-center px-2 text-center">
            <div
              className={cn(
                'max-w-sm rounded-lg border px-3 py-2 text-xs font-medium leading-relaxed shadow-sm',
                isProfessional
                  ? 'border-slate-200 bg-white/95 text-slate-600'
                  : 'border-teal-200 bg-white/95 text-teal-800',
              )}
            >
              Đang chờ dữ liệu sóng não 8 kênh (F3, F4, C3, C4, O1, O2, T3, T4)...
            </div>
          </div>
        )}
      </div>
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 px-0.5 font-mono text-[11px] leading-relaxed text-slate-600">
        <span>{scaleLegendText}</span>
        <span aria-hidden>·</span>
        <span>Lọc 0.5 Hz + Notch 50 Hz</span>
        <span aria-hidden>·</span>
        <span>Cửa sổ {RING_CAPACITY} mẫu</span>
      </p>
    </div>
  );
}

export function HardwareDevicePanel({ isProfessional: isProfessionalProp }: HardwareDevicePanelProps) {
  const modeCtx = useMode();
  const isProfessional = isProfessionalProp ?? modeCtx.isProfessional;
  const queryClient = useQueryClient();
  const realtimeStatus = useRealtimeStatus();

  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [simScenario, setSimScenario] = useState<DeviceSimulationScenario>('normal');
  const [isSimulating, setIsSimulating] = useState(false);
  const [showRealSetup, setShowRealSetup] = useState(false);
  const [scaleUv, setScaleUv] = useState<ScopeScaleUv>('auto');
  const [scopePaused, setScopePaused] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [showGatewayCenter, setShowGatewayCenter] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(
    null,
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [createdCred, setCreatedCred] = useState<CreatedCredentialBanner | null>(null);
  const [commandStatesByDevice, setCommandStatesByDevice] = useState<Record<string, DeviceCommandState>>({});
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());

  // Add device form state
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newMontage, setNewMontage] = useState('10-20-8ch');
  const [newRate, setNewRate] = useState('500');
  const [newPga, setNewPga] = useState('24');

  // High-frequency oscilloscope refs (zero React re-render per sample batch)
  const ringRef = useRef<Float32Array[]>(
    Array.from({ length: CHANNEL_COUNT }, () => new Float32Array(RING_CAPACITY)),
  );
  const writeIdxRef = useRef<number>(0);
  const filledCountRef = useRef<number>(0);
  const dirtyRef = useRef<boolean>(true);
  const scheduleDrawRef = useRef<(() => void) | null>(null);
  const recentSamplesCounterRef = useRef<number>(0);
  const totalSamplesRef = useRef<number>(0);
  const commandPollAbortRef = useRef<AbortController | null>(null);
  const [liveStats, setLiveStats] = useState<{ sps: number; total: number }>({ sps: 0, total: 0 });
  const [hasSamples, setHasSamples] = useState(false);

  // Theme tokens driven by ModeContext (C6)
  const theme = useMemo(
    () =>
      isProfessional
        ? {
            card: 'border-slate-300 bg-white text-slate-900',
            subCard: 'border-slate-300 bg-slate-50/70',
            headerStrip: 'bg-slate-800 text-white',
            badgeIconWrap: 'bg-slate-800 text-white',
            selectClass:
              'border-slate-300 bg-white text-slate-900 focus:ring-2 focus:ring-slate-500/25',
            accentText: 'text-slate-900',
            mutedText: 'text-slate-600',
            divider: 'border-slate-200',
            pillBg: 'border-slate-300 bg-slate-50 text-slate-800',
            tableHeader: 'border-b border-slate-200 bg-slate-50 text-slate-600',
          }
        : {
            card: 'border-teal-200 bg-white text-teal-900',
            subCard: 'border-teal-200 bg-teal-50/60',
            headerStrip: '',
            badgeIconWrap: 'bg-teal-600 text-white',
            selectClass:
              'border-teal-200 bg-teal-50/60 text-teal-900 focus:ring-2 focus:ring-teal-500/25',
            accentText: 'text-teal-900',
            mutedText: 'text-teal-700',
            divider: 'border-teal-100',
            pillBg: 'border-teal-200 bg-teal-50/60 text-teal-900',
            tableHeader: 'border-b border-teal-200 bg-teal-50/60 text-teal-800',
          },
    [isProfessional],
  );

  const overviewQuery = useQuery({
    queryKey: ['devices'],
    queryFn: () => devicesApi.list(),
    refetchInterval: 15000,
    refetchIntervalInBackground: false,
  });

  const devices = useMemo(() => overviewQuery.data?.devices ?? [], [overviewQuery.data?.devices]);
  const alerts = useMemo(() => overviewQuery.data?.alerts ?? [], [overviewQuery.data?.alerts]);
  const sessions = useMemo(() => overviewQuery.data?.sessions ?? [], [overviewQuery.data?.sessions]);
  const gateway = useMemo(
    () => ({
      wsPath: overviewQuery.data?.gateway?.wsPath || '/ws/hardware',
      ingestPath: overviewQuery.data?.gateway?.ingestPath || '/api/devices/ingest',
    }),
    [overviewQuery.data?.gateway],
  );

  useEffect(() => {
    if (devices.length === 0) {
      setSelectedDeviceId('');
      return;
    }
    setSelectedDeviceId((prev) =>
      prev && devices.some((d) => d.id === prev) ? prev : devices[0]!.id,
    );
  }, [devices]);

  const selectedDevice: HardwareDeviceItem | null = useMemo(() => {
    if (devices.length === 0) return null;
    return devices.find((d) => d.id === selectedDeviceId) ?? devices[0] ?? null;
  }, [devices, selectedDeviceId]);

  // C2: Auto-clear one-time API key banner when switching to another device or unmounting
  useEffect(() => {
    if (createdCred && selectedDeviceId && createdCred.deviceId !== selectedDeviceId) {
      setCreatedCred(null);
    }
  }, [selectedDeviceId, createdCred]);

  useEffect(() => {
    return () => {
      setCreatedCred(null);
      commandPollAbortRef.current?.abort();
    };
  }, []);

  const telemetryQuery = useQuery({
    queryKey: ['devices', 'telemetry', selectedDevice?.id],
    queryFn: () => devicesApi.getTelemetry(selectedDevice!.id),
    enabled: Boolean(selectedDevice?.id),
    refetchInterval: 12000,
    refetchIntervalInBackground: false,
  });

  const diagnosticsQuery = useQuery({
    queryKey: ['devices', 'diagnostics', selectedDevice?.id],
    queryFn: () => devicesApi.getDiagnostics(selectedDevice!.id),
    enabled: Boolean(isProfessional && showGatewayCenter && showDiagnostics && selectedDevice?.id),
    retry: false,
  });

  const isConnected = Boolean(
    selectedDevice &&
      (selectedDevice.isWsConnected ||
        selectedDevice.wsConnected ||
        selectedDevice.status === 'ONLINE' ||
        selectedDevice.status === 'STREAMING' ||
        selectedDevice.status === 'ALERT' ||
        liveStats.sps > 0),
  );
  const isWorkspaceOpen = isConnected || isSimulating || Boolean(selectedDevice);

  const pushSamplesToRing = useCallback((samples: number[][], countForRate: boolean) => {
    if (!samples || samples.length === 0) return;
    const rings = ringRef.current;
    let idx = writeIdxRef.current;
    let filled = filledCountRef.current;

    for (let s = 0; s < samples.length; s++) {
      const row = samples[s];
      if (!Array.isArray(row)) continue;
      for (let ch = 0; ch < CHANNEL_COUNT; ch++) {
        const val = Number(row[ch] ?? 0);
        rings[ch]![idx] = Number.isFinite(val) ? val : 0;
      }
      idx = (idx + 1) % RING_CAPACITY;
      if (filled < RING_CAPACITY) filled += 1;
    }

    writeIdxRef.current = idx;
    filledCountRef.current = filled;
    if (filled > 0) {
      setHasSamples((prev) => (prev ? prev : true));
    }
    dirtyRef.current = true;
    scheduleDrawRef.current?.();

    if (countForRate) {
      recentSamplesCounterRef.current += samples.length;
      totalSamplesRef.current += samples.length;
    }
  }, []);

  const resetRingBuffer = useCallback(() => {
    for (let ch = 0; ch < CHANNEL_COUNT; ch++) {
      ringRef.current[ch]!.fill(0);
    }
    writeIdxRef.current = 0;
    filledCountRef.current = 0;
    recentSamplesCounterRef.current = 0;
    totalSamplesRef.current = 0;
    setHasSamples(false);
    dirtyRef.current = true;
    scheduleDrawRef.current?.();
    setLiveStats({ sps: 0, total: 0 });
  }, []);

  // Reset ring & cancel active command poll when switching devices
  useEffect(() => {
    resetRingBuffer();
    commandPollAbortRef.current?.abort();
  }, [selectedDevice?.id, resetRingBuffer]);

  // Hydrate ring buffer from initial telemetry bufferedSamples
  useEffect(() => {
    const buffered = telemetryQuery.data?.bufferedSamples;
    if (buffered && buffered.length > 0 && filledCountRef.current === 0) {
      pushSamplesToRing(buffered, false);
      totalSamplesRef.current = buffered.length;
      setLiveStats((prev) => ({ ...prev, total: buffered.length }));
    }
  }, [telemetryQuery.data?.bufferedSamples, pushSamplesToRing]);

  // Subscribe to SSE window events dispatched by useRealtimeEvents (C3 + C5)
  const selectedDeviceRef = useRef<HardwareDeviceItem | null>(null);
  selectedDeviceRef.current = selectedDevice;

  useEffect(() => {
    const handleDeviceEvent = (evt: Event) => {
      const customEvt = evt as CustomEvent<DeviceRealtimeEventDetail>;
      const detail = customEvt.detail;
      if (!detail) return;

      const currentDev = selectedDeviceRef.current;

      if (detail.type === 'device:waveform') {
        // C3 + C4: Strictly reject untagged waveforms & never overwrite simulator isolation silently
        const payload = detail.payload as unknown as DeviceWaveformEventPayload;
        if (
          !isSimulating &&
          doesWaveformEventMatchDevice(payload, currentDev) &&
          Array.isArray(payload.samples)
        ) {
          pushSamplesToRing(payload.samples, true);
        }
        return;
      }

      if (detail.type === 'device:telemetry') {
        const rawLog = (detail.payload?.log ?? detail.payload) as unknown;
        const validation = validateTelemetryPayload(rawLog);
        if (!validation.valid) {
          return;
        }
        if (currentDev?.id) {
          void queryClient.invalidateQueries({
            queryKey: ['devices', 'telemetry', currentDev.id],
          });
        }
        return;
      }

      if (detail.type === 'device:command') {
        const cmdPayload = detail.payload as Partial<DeviceCommandStatusItem>;
        const targetDeviceId =
          typeof cmdPayload.deviceId === 'string' && cmdPayload.deviceId
            ? cmdPayload.deviceId
            : currentDev?.id;
        if (!targetDeviceId) return;

        setCommandStatesByDevice((prev) => {
          const existing = prev[targetDeviceId];
          const updated = applyCommandStatusUpdate(existing, cmdPayload);
          if (!updated) return prev;
          if (isTerminalCommandStatus(updated.status)) {
            commandPollAbortRef.current?.abort();
          }
          return { ...prev, [targetDeviceId]: updated };
        });

        if (cmdPayload.status === 'ACKNOWLEDGED') {
          void queryClient.invalidateQueries({ queryKey: ['devices'] });
          if (currentDev?.id) {
            void queryClient.invalidateQueries({
              queryKey: ['devices', 'telemetry', currentDev.id],
            });
          }
        }
        return;
      }

      if (
        detail.type === 'device:heartbeat' ||
        detail.type === 'device:status' ||
        detail.type === 'device:alert' ||
        detail.type === 'device:session'
      ) {
        void queryClient.invalidateQueries({ queryKey: ['devices'] });
        if (currentDev?.id) {
          void queryClient.invalidateQueries({
            queryKey: ['devices', 'telemetry', currentDev.id],
          });
        }
      }
    };

    window.addEventListener(DEVICE_REALTIME_EVENT_NAME, handleDeviceEvent);
    return () => {
      window.removeEventListener(DEVICE_REALTIME_EVENT_NAME, handleDeviceEvent);
    };
  }, [isSimulating, pushSamplesToRing, queryClient]);

  // Update live SPS badge & relative clock every 1s
  useEffect(() => {
    const timer = window.setInterval(() => {
      const sps = recentSamplesCounterRef.current;
      recentSamplesCounterRef.current = 0;
      const total = totalSamplesRef.current;
      setLiveStats((prev) => (prev.sps === sps && prev.total === total ? prev : { sps, total }));
      setNowTickMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Mutations
  const createDeviceMutation = useMutation({
    mutationFn: devicesApi.create,
    onSuccess: (res) => {
      setCreatedCred({
        deviceId: res.device.id,
        deviceCode: res.device.deviceCode,
        deviceName: res.device.name,
        apiKey: res.apiKey,
        wifiSetCommand: res.wifiSetCommand,
        wsAuthHeader: res.wsAuthHeader,
        wsAuthGuidance:
          res.wsAuthGuidance ??
          'Xác thực thiết bị qua header khóa thiết bị do máy chủ cấp phát.',
      });
      setSelectedDeviceId(res.device.id);
      setShowAddForm(false);
      setNewName('');
      setNewCode('');
      setFeedback({
        tone: 'success',
        text: `Đã tạo thiết bị ${res.device.name} (${res.device.deviceCode}). Hãy sao chép Device API Key ngay — chỉ hiển thị một lần.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['devices'] });
    },
    onError: (err) => {
      setFeedback({ tone: 'error', text: errorMessage(err) });
    },
  });

  const deleteDeviceMutation = useMutation({
    mutationFn: (id: string) => devicesApi.remove(id),
    onSuccess: (_res, deletedId) => {
      if (createdCred?.deviceId === deletedId) {
        setCreatedCred(null);
      }
      setFeedback({ tone: 'info', text: 'Đã xóa thiết bị khỏi danh sách.' });
      void queryClient.invalidateQueries({ queryKey: ['devices'] });
    },
    onError: (err) => {
      setFeedback({ tone: 'error', text: errorMessage(err) });
    },
  });

  const simulateMutation = useMutation({
    mutationFn: ({ id, scenario }: { id: string; scenario: DeviceSimulationScenario }) =>
      devicesApi.simulate(id, scenario),
    onSuccess: (res) => {
      setFeedback({
        tone: simScenario === 'normal' ? 'success' : 'info',
        text: `Dữ liệu mô phỏng (không phải thiết bị thật): đã nạp ${res.samplesIngested} mẫu (${SCENARIO_LABELS[simScenario]}).`,
      });
      void queryClient.invalidateQueries({ queryKey: ['devices'] });
      if (selectedDevice?.id) {
        void queryClient.invalidateQueries({
          queryKey: ['devices', 'telemetry', selectedDevice.id],
        });
      }
    },
    onError: (err) => {
      setFeedback({ tone: 'error', text: errorMessage(err) });
    },
  });

  const COMMAND_LABELS: Record<string, string> = {
    MKR: 'Đánh dấu sự kiện',
    REC_START: 'Ghi thẻ nhớ',
    REC_STOP: 'Dừng ghi',
  };

  const activeCommandState = selectedDevice
    ? (commandStatesByDevice[selectedDevice.id] ?? null)
    : null;

  const commandMutation = useMutation({
    mutationFn: ({ id, command }: { id: string; command: string }) =>
      devicesApi.sendCommand(id, command),
    onMutate: ({ id, command }) => {
      const target = devices.find((d) => d.id === id);
      setCommandStatesByDevice((prev) => ({
        ...prev,
        [id]: {
          commandId: null,
          deviceId: id,
          deviceCode: target?.deviceCode ?? '',
          command,
          status: 'PENDING',
          errorCode: null,
          message: `Đang xếp hàng gửi lệnh ${COMMAND_LABELS[command] ?? command}...`,
          updatedAt: Date.now(),
        },
      }));
    },
    onSuccess: (res, variables) => {
      const nextState = applyCommandDispatchResponse(
        variables.id,
        res.deviceCode,
        res,
      );
      setCommandStatesByDevice((prev) => ({
        ...prev,
        [variables.id]: nextState,
      }));

      if (!isTerminalCommandStatus(nextState.status) && nextState.commandId) {
        commandPollAbortRef.current?.abort();
        const pollController = new AbortController();
        commandPollAbortRef.current = pollController;

        void pollCommandStatusUntilSettled({
          deviceId: variables.id,
          deviceCode: res.deviceCode,
          command: res.command,
          commandId: nextState.commandId,
          fetchStatus: (devId, cmdId) => devicesApi.getCommandStatus(devId, cmdId),
          intervalMs: COMMAND_POLL_INTERVAL_MS,
          maxPolls: COMMAND_MAX_POLLS,
          signal: pollController.signal,
          onUpdate: (polledState) => {
            setCommandStatesByDevice((prev) => ({
              ...prev,
              [variables.id]: polledState,
            }));
            if (polledState.status === 'ACKNOWLEDGED') {
              void queryClient.invalidateQueries({ queryKey: ['devices'] });
              void queryClient.invalidateQueries({
                queryKey: ['devices', 'telemetry', variables.id],
              });
            }
          },
        });
      } else if (nextState.status === 'ACKNOWLEDGED') {
        void queryClient.invalidateQueries({ queryKey: ['devices'] });
      }
    },
    onError: (err, variables) => {
      const msg = errorMessage(err);
      const target = devices.find((d) => d.id === variables.id);
      setCommandStatesByDevice((prev) => ({
        ...prev,
        [variables.id]: {
          commandId: null,
          deviceId: variables.id,
          deviceCode: target?.deviceCode ?? '',
          command: variables.command,
          status: 'FAILED',
          errorCode: 'DISPATCH_FAILED',
          message: msg,
          updatedAt: Date.now(),
        },
      }));
      setFeedback({ tone: 'error', text: msg });
    },
  });

  const isCommandInFlight =
    commandMutation.isPending || isCommandInFlightState(activeCommandState);

  const ackAlertMutation = useMutation({
    mutationFn: ({ deviceId, alertId }: { deviceId: string; alertId: string }) =>
      devicesApi.ackAlert(deviceId, alertId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['devices'] });
    },
    onError: (err) => {
      setFeedback({ tone: 'error', text: errorMessage(err) });
    },
  });

  const captureSessionMutation = useMutation({
    mutationFn: ({ id, title, samples }: { id: string; title?: string; samples?: number[][] }) =>
      devicesApi.captureSession(id, { title, samples }),
    onSuccess: (res) => {
      setFeedback({
        tone: 'success',
        text: `Đã lưu phiên "${res.session.title}" (${res.session.sampleCount} mẫu) & đọc qEEG.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['devices'] });
    },
    onError: (err) => {
      setFeedback({ tone: 'error', text: errorMessage(err) });
    },
  });

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      setFeedback({ tone: 'error', text: 'Không thể sao chép vào clipboard.' });
    }
  };

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = newName.trim();
    if (trimmedName.length < 2) {
      setFeedback({ tone: 'error', text: 'Tên thiết bị cần tối thiểu 2 ký tự.' });
      return;
    }
    const trimmedCode = newCode.trim();
    if (trimmedCode && !isValidDeviceCode(trimmedCode)) {
      setFeedback({
        tone: 'error',
        text: 'Mã thiết bị phải dài 2–40 ký tự (bắt đầu bằng chữ/số, chỉ gồm A-Z, 0-9, ., _, -).',
      });
      return;
    }
    createDeviceMutation.mutate({
      name: trimmedName,
      deviceCode: trimmedCode || undefined,
      montage: newMontage,
      sampleRateSps: Number(newRate) || 500,
      pgaGain: Number(newPga) || 24,
    });
  };

  const extractBufferedRows = (): number[][] => {
    const filled = filledCountRef.current;
    if (filled === 0) return [];
    const rings = ringRef.current;
    const startIdx = filled < RING_CAPACITY ? 0 : writeIdxRef.current;
    const rows: number[][] = [];
    for (let i = 0; i < filled; i++) {
      const idx = (startIdx + i) % RING_CAPACITY;
      const row: number[] = [];
      for (let ch = 0; ch < CHANNEL_COUNT; ch++) {
        row.push(Number((rings[ch]![idx] ?? 0).toFixed(3)));
      }
      rows.push(row);
    }
    return rows;
  };

  const handleCaptureSession = () => {
    if (!selectedDevice) return;
    const nowLabel = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    const rows = extractBufferedRows();
    captureSessionMutation.mutate({
      id: selectedDevice.id,
      title: `Ghi trực tiếp ${selectedDevice.deviceCode} (${nowLabel})`,
      samples: rows.length >= 16 ? rows : undefined,
    });
  };

  // Neutral technical gateway preview using gateway host placeholders only
  const wsProtocol =
    typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'wss' : 'ws';
  const wsPath = gateway.wsPath || '/ws/hardware';
  const wsEndpointPreview = selectedDevice?.deviceCode
    ? `${wsProtocol}://<GATEWAY_HOST>${wsPath}?deviceCode=${encodeURIComponent(selectedDevice.deviceCode)}`
    : `${wsProtocol}://<GATEWAY_HOST>${wsPath}?deviceCode=<DEVICE_CODE>`;
  const ingestPath = gateway.ingestPath || '/api/devices/ingest';
  const wifiSetCli = buildWifiSetCli({
    wifiSetCommand:
      createdCred && selectedDevice && createdCred.deviceId === selectedDevice.id
        ? createdCred.wifiSetCommand
        : null,
    deviceCode: selectedDevice?.deviceCode,
    wsPath,
  });

  // Strict validation of telemetry & device metrics (C4)
  const latestLog = telemetryQuery.data?.logs?.[0] ?? null;
  const validatedDeviceResult = selectedDevice ? validateTelemetryPayload(selectedDevice) : null;
  const validatedLogResult = latestLog ? validateTelemetryPayload(latestLog) : null;
  const validatedDevice = validatedDeviceResult?.valid ? validatedDeviceResult.data : null;
  const validatedLog = validatedLogResult?.valid ? validatedLogResult.data : null;
  const hasTelemetryCorruption =
    (validatedDeviceResult !== null && !validatedDeviceResult.valid) ||
    (validatedLogResult !== null && !validatedLogResult.valid);

  const activeLoffMask = validatedDevice?.loffMask ?? validatedLog?.loffMask ?? 0;
  const goodElectrodes = CHANNEL_NAMES.reduce(
    (acc, _, idx) => acc + ((activeLoffMask & (1 << idx)) === 0 ? 1 : 0),
    0,
  );

  const batteryPct =
    validatedDevice?.batPct ??
    validatedLog?.batPct ??
    (isSimulating ? (simScenario === 'low_battery' ? 14 : 92) : null);
  const batteryMv = validatedDevice?.vbatMv ?? validatedLog?.vbatMv ?? null;
  const aiState =
    selectedDevice?.lastAiState ??
    latestLog?.aiState ??
    (isSimulating
      ? simScenario === 'stroke_alert'
        ? 'STROKE_RISK'
        : simScenario === 'low_battery'
          ? 'LOW_BATTERY'
          : 'NORMAL'
      : 'NORMAL');
  const isStrokeAlert =
    aiState.toUpperCase().includes('STROKE') || aiState.toUpperCase().includes('ALERT');

  const actualSpsVal = validatedLog?.actualSps ?? selectedDevice?.actualSps ?? null;
  const nominalSpsVal = selectedDevice?.sampleRateSps ?? 500;
  const effectiveNotchSampleRateSps = (selectedDevice?.actualSps ?? actualSpsVal ?? nominalSpsVal) || 500;
  const spsDisplay =
    actualSpsVal !== null
      ? { value: Math.round(actualSpsVal), kind: 'Thực tế' as const }
      : isSimulating
        ? { value: 500, kind: 'Mô phỏng' as const }
        : { value: nominalSpsVal, kind: 'Danh định' as const };

  const displayDar =
    validatedDevice?.aiDar ??
    validatedLog?.aiDar ??
    (isSimulating ? (simScenario === 'stroke_alert' ? 3.85 : 1.18) : null);
  const displayBsi =
    validatedDevice?.aiBsi ??
    validatedLog?.aiBsi ??
    (isSimulating ? (simScenario === 'stroke_alert' ? 0.31 : 0.06) : null);

  // C5: SD recording state comes ONLY from authoritative server device/telemetry state
  const confirmedSdRecording = resolveConfirmedSdRecording(
    selectedDevice?.sdRecording ?? validatedLog?.sdRec ?? false,
    activeCommandState,
  );

  const isStale = Boolean(
    selectedDevice && !isSimulating && isTelemetryStale(selectedDevice.lastSeenAt, nowTickMs, STALE_THRESHOLD_MS),
  );
  const relativeLastSeen = formatRelativeLastSeen(selectedDevice?.lastSeenAt, nowTickMs);

  const deviceProvenanceMeta = selectedDevice?.processingProvenance
    ? resolveQeegProvenanceMeta({
        provenance: selectedDevice.processingProvenance,
        engineSource: selectedDevice.processingEngineSource,
        degraded: selectedDevice.processingDegraded,
      })
    : null;

  // Continuous 8-channel synthetic EEG generator ONLY when explicitly in Demo simulator mode
  // and NOT while a real WebSocket hardware stream is active (C4 isolation).
  const isRealHardwareStreaming = Boolean(
    selectedDevice &&
      (selectedDevice.isWsConnected ||
        selectedDevice.wsConnected ||
        selectedDevice.status === 'STREAMING'),
  );
  const simPhaseRef = useRef<number>(0);

  useEffect(() => {
    if (!isSimulating || scopePaused || isRealHardwareStreaming) return;
    const sampleRate = 500;
    const batchSize = 25; // 50ms interval => 500 samples/sec
    const timer = window.setInterval(() => {
      const batch: number[][] = [];
      for (let i = 0; i < batchSize; i++) {
        const t = simPhaseRef.current / sampleRate;
        simPhaseRef.current += 1;
        const row: number[] = [];
        for (let ch = 0; ch < CHANNEL_COUNT; ch++) {
          const isLeft = ch % 2 === 0; // F3, C3, O1, T3
          const isOccipital = ch === 4 || ch === 5; // O1, O2
          const alphaAmp = isOccipital ? 28 : 16;
          const alpha = alphaAmp * Math.sin(2 * Math.PI * 10.2 * t + ch * 0.65);
          const beta = 7 * Math.sin(2 * Math.PI * 19.5 * t + ch * 1.1);
          const theta = 9 * Math.sin(2 * Math.PI * 5.6 * t + ch * 0.4);
          const strokeDelta =
            simScenario === 'stroke_alert' && isLeft
              ? 48 * Math.sin(2 * Math.PI * 1.6 * t + ch * 0.3)
              : 0;
          const noise = (Math.random() - 0.5) * 6;
          row.push(alpha + beta + theta + strokeDelta + noise);
        }
        batch.push(row);
      }
      pushSamplesToRing(batch, true);
    }, 50);
    return () => window.clearInterval(timer);
  }, [isSimulating, scopePaused, simScenario, isRealHardwareStreaming, pushSamplesToRing]);

  const handleStartDemo = () => {
    if (isRealHardwareStreaming) {
      setFeedback({
        tone: 'info',
        text: 'Thiết bị thật đang phát trực tiếp — không chèn tín hiệu mô phỏng đè lên luồng phần cứng thật.',
      });
      return;
    }
    setIsSimulating(true);
    setScopePaused(false);
    setShowRealSetup(false);
    if (selectedDevice) {
      simulateMutation.mutate({ id: selectedDevice.id, scenario: simScenario });
    } else {
      setFeedback({
        tone: 'info',
        text: 'Đã bật chế độ mô phỏng sóng não 8 kênh trực tiếp (Dữ liệu mô phỏng — không phải thiết bị thật).',
      });
    }
  };

  const handleStopDemo = () => {
    setIsSimulating(false);
    resetRingBuffer();
  };

  const deviceAlerts = useMemo(() => {
    const base = !selectedDevice
      ? alerts
      : (() => {
          const filtered = alerts.filter((a) => a.deviceId === selectedDevice.id);
          return filtered.length > 0 ? filtered : alerts;
        })();
    if (isSimulating && base.length === 0 && simScenario !== 'normal') {
      const demoAlert: DeviceAlertItem = {
        id: `demo-${simScenario}`,
        deviceId: selectedDevice?.id ?? 'demo-device',
        severity: simScenario === 'stroke_alert' ? 'CRITICAL' : 'WARNING',
        code: simScenario === 'stroke_alert' ? 'BSI_DAR_HIGH' : 'BAT_LOW',
        message:
          simScenario === 'stroke_alert'
            ? 'Mô phỏng: Sóng chậm Delta tăng lệch bán cầu trái (DAR 3.85 · BSI 0.31).'
            : 'Mô phỏng: Dung lượng pin thiết bị xuống dưới 15%.',
        acknowledged: false,
        acknowledgedAt: null,
        createdAt: new Date().toISOString(),
      };
      return [demoAlert];
    }
    return base;
  }, [alerts, selectedDevice, isSimulating, simScenario]);

  const unackedAlertsCount = deviceAlerts.filter((a) => !a.acknowledged).length;

  const statusMeta = formatStatusMeta(selectedDevice?.status ?? 'OFFLINE', isProfessional);
  const sseBadge = formatSseBadge(realtimeStatus.state, realtimeStatus.authExpired);

  if (overviewQuery.isLoading) {
    return (
      <Card className={cn('p-8 flex items-center justify-center gap-2 text-sm', theme.card)}>
        <Spinner className={cn('size-4', isProfessional ? 'text-slate-700' : 'text-teal-600')} />
        <span>Đang tải danh sách thiết bị...</span>
      </Card>
    );
  }

  if (overviewQuery.isError) {
    return (
      <Card className={cn('p-6 space-y-4', theme.card)}>
        <Alert tone="error">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="font-bold">Không thể tải dữ liệu thiết bị phần cứng</div>
              <p className="text-xs">{errorMessage(overviewQuery.error)}</p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void overviewQuery.refetch()}
              icon={<RefreshCw className="size-3.5" aria-hidden />}
            >
              Thử lại
            </Button>
          </div>
        </Alert>
      </Card>
    );
  }

  return (
    <div className="space-y-4 min-w-0">
      {/* Feedback Banner */}
      {feedback && (
        <Alert tone={feedback.tone}>
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 break-words">{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs font-semibold underline shrink-0"
            >
              Đóng
            </button>
          </div>
        </Alert>
      )}

      {/* C4: Persistent Simulator / Non-Real Data Banner (NEVER hidden even when isConnected is true!) */}
      {isSimulating && (
        <div
          role="status"
          className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-amber-950 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="size-4 text-amber-700 shrink-0" aria-hidden />
            <div className="text-xs sm:text-sm">
              <span className="font-bold uppercase tracking-wide">
                DỮ LIỆU MÔ PHỎNG / SIMULATOR
              </span>
              <span className="mx-1.5 text-amber-700">·</span>
              <span>Không phải dữ liệu thiết bị thật (kịch bản: {SCENARIO_LABELS[simScenario]}).</span>
            </div>
          </div>
          <Button type="button" size="xs" variant="outline" onClick={handleStopDemo}>
            Tắt mô phỏng
          </Button>
        </div>
      )}

      {/* C3: SSE Auth Expired or Connection Error Banner */}
      {(realtimeStatus.authExpired || realtimeStatus.state === 'ERROR') && (
        <Alert tone="error">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5 min-w-0">
              <div className="font-semibold text-xs sm:text-sm">
                {realtimeStatus.authExpired
                  ? 'Phiên đăng nhập đã hết hạn — không thể duy trì luồng dữ liệu thời gian thực.'
                  : 'Mất kết nối kênh thời gian thực (SSE).'}
              </div>
              {realtimeStatus.lastError && (
                <p className="text-xs opacity-90">{realtimeStatus.lastError}</p>
              )}
            </div>
            {!realtimeStatus.authExpired && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => void realtimeStatus.reconnectNow()}
                icon={<RefreshCw className="size-3.5" aria-hidden />}
              >
                Kết nối lại
              </Button>
            )}
          </div>
        </Alert>
      )}

      {/* C2: One-time API Key & WIFI_SET Banner (memory-only React state, auto-cleared on switch/unmount) */}
      {createdCred && (
        <Card className="p-4 border-teal-300 bg-teal-50/70 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-bold text-teal-950">
                <CheckCircle2 className="size-4 text-teal-700 shrink-0" aria-hidden />
                <span>Khóa kết nối 1 lần · {createdCred.deviceCode}</span>
              </div>
              <p className="text-xs text-teal-900">
                Sao chép Device API Key ngay — khóa này chỉ lưu tạm trong bộ nhớ giao diện và sẽ tự xóa khi chuyển thiết bị hoặc rời trang.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreatedCred(null)}
              className="text-xs font-semibold text-teal-800 hover:text-teal-950 underline shrink-0"
            >
              Đã lưu &amp; Đóng
            </button>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-teal-200 bg-white p-2.5 space-y-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  Device API Key{createdCred.wsAuthHeader ? ` (${createdCred.wsAuthHeader})` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy('new-apikey', createdCred.apiKey)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline shrink-0"
                >
                  {copiedKey === 'new-apikey' ? <Check className="size-3" /> : <Copy className="size-3" />}
                  {copiedKey === 'new-apikey' ? 'Đã chép' : 'Sao chép'}
                </button>
              </div>
              <code className="block text-xs font-mono text-slate-900 break-all">
                {createdCred.apiKey}
              </code>
            </div>

            <div className="rounded-lg border border-teal-200 bg-white p-2.5 space-y-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  Lệnh nạp cấu hình Wi-Fi
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy('new-wifiset', createdCred.wifiSetCommand)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline shrink-0"
                >
                  {copiedKey === 'new-wifiset' ? <Check className="size-3" /> : <Copy className="size-3" />}
                  {copiedKey === 'new-wifiset' ? 'Đã chép' : 'Sao chép'}
                </button>
              </div>
              <code className="block text-xs font-mono text-slate-900 break-all">
                {createdCred.wifiSetCommand}
              </code>
            </div>
          </div>

          <p className="text-[11px] text-teal-900/90">{createdCred.wsAuthGuidance}</p>
        </Card>
      )}

      {/* TOP HEADER & ACTION BAR */}
      <Card className={cn('p-0 overflow-hidden', theme.card)}>
        {/* Restrained Navy Header Accent Strip for Professional Mode */}
        {isProfessional && (
          <div className="px-4 py-1.5 bg-slate-800 text-white flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold tracking-wide uppercase">
              Bảng điều khiển thiết bị phần cứng lâm sàng · 8 kênh EEG
            </span>
            <span className="font-mono text-slate-200">
              {selectedDevice ? selectedDevice.deviceCode : 'Chưa chọn thiết bị'}
            </span>
          </div>
        )}

        <div className="p-4 flex flex-col gap-3">
          {/* Row 1: Title + Active Status Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <div
                className={cn(
                  'flex size-8 items-center justify-center rounded-lg shrink-0',
                  theme.badgeIconWrap,
                )}
              >
                <Cpu className="size-4" aria-hidden />
              </div>
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-bold whitespace-normal break-words leading-snug">
                  Kết nối Thiết bị Đo Sóng Não (8 kênh)
                </h2>
                {selectedDevice && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600">
                    <span className="font-mono font-semibold text-slate-800">
                      {selectedDevice.deviceCode}
                    </span>
                    <span aria-hidden>·</span>
                    <span
                      className="inline-flex items-center gap-1"
                      title={selectedDevice.lastSeenAt ?? undefined}
                    >
                      <Clock className="size-3 shrink-0" aria-hidden />
                      Lần cuối: {relativeLastSeen}
                      {selectedDevice.lastSeenAt ? ` (${formatDateTime(selectedDevice.lastSeenAt)})` : ''}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* SSE Connection Badge */}
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold',
                  sseBadge.className,
                )}
              >
                <span className={cn('size-2 rounded-full', sseBadge.dot)} aria-hidden />
                {sseBadge.label}
              </span>

              {(realtimeStatus.state === 'RECONNECTING' || realtimeStatus.state === 'ERROR') &&
                !realtimeStatus.authExpired && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => void realtimeStatus.reconnectNow()}
                    icon={<RefreshCw className="size-3" aria-hidden />}
                  >
                    Kết nối lại
                  </Button>
                )}

              {selectedDevice && (
                <div
                  className={cn(
                    'inline-flex flex-wrap items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-mono tabular-nums',
                    theme.pillBg,
                  )}
                >
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 font-sans font-semibold',
                      isStrokeAlert || selectedDevice.status === 'ALERT'
                        ? 'text-red-700'
                        : isProfessional
                          ? 'text-slate-900'
                          : 'text-teal-800',
                    )}
                  >
                    <span className={cn('size-2 rounded-full', statusMeta.dot)} aria-hidden />
                    {statusMeta.label}
                  </span>

                  {isStale && (
                    <>
                      <span className="text-slate-300" aria-hidden>·</span>
                      <span className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-sans text-[11px] font-semibold text-amber-800">
                        Dữ liệu cũ (&gt;30s)
                      </span>
                    </>
                  )}

                  <span className="text-slate-300" aria-hidden>·</span>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 font-semibold',
                      batteryPct !== null && batteryPct < 20 ? 'text-amber-700' : '',
                    )}
                    title={batteryMv !== null ? `${batteryMv} mV` : undefined}
                  >
                    <Battery className="size-3.5 text-teal-600 shrink-0" aria-hidden />
                    {batteryPct !== null ? `${batteryPct}%` : '—'}
                    {batteryMv !== null ? ` (${batteryMv}mV)` : ''}
                  </span>

                  <span className="text-slate-300" aria-hidden>·</span>
                  <span
                    className="inline-flex items-center gap-1 font-semibold"
                    title="Trạng thái ghi thẻ nhớ SD trên thiết bị"
                  >
                    <HardDrive className="size-3.5 text-slate-600 shrink-0" aria-hidden />
                    {confirmedSdRecording ? 'Đang ghi SD' : 'Không ghi SD'}
                  </span>

                  <span className="text-slate-300" aria-hidden>·</span>
                  <span className="font-semibold">
                    {spsDisplay.value} Hz ({spsDisplay.kind})
                  </span>

                  <span className="text-slate-300" aria-hidden>·</span>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 font-bold',
                      isStrokeAlert ? 'text-red-700' : isProfessional ? 'text-slate-800' : 'text-teal-800',
                    )}
                  >
                    <Radio className="size-3 shrink-0" aria-hidden />
                    {formatFriendlyAiStatus(aiState, isProfessional)}
                  </span>

                  {deviceProvenanceMeta && (
                    <>
                      <span className="text-slate-300" aria-hidden>·</span>
                      <span
                        className={cn(
                          'rounded border px-1.5 py-0.5 font-sans text-[11px] font-semibold',
                          deviceProvenanceMeta.badgeClass,
                        )}
                      >
                        {deviceProvenanceMeta.label}
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Row 2: Workspace Controls */}
          <div className={cn('flex flex-wrap items-center justify-between gap-2 pt-2 border-t', theme.divider)}>
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {devices.length > 0 && (
                <select
                  aria-label="Chọn thiết bị đo sóng não"
                  value={selectedDevice?.id ?? ''}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  className={cn('h-8.5 max-w-[220px] rounded-lg border px-2.5 text-xs font-semibold focus:outline-none', theme.selectClass)}
                >
                  {devices.map((dev) => (
                    <option key={dev.id} value={dev.id}>
                      {dev.deviceCode} · {dev.name}
                    </option>
                  ))}
                </select>
              )}

              <select
                aria-label="Kịch bản mô phỏng"
                value={simScenario}
                onChange={(e) => {
                  const next = e.target.value as DeviceSimulationScenario;
                  setSimScenario(next);
                  if (isSimulating && selectedDevice && !isRealHardwareStreaming) {
                    simulateMutation.mutate({ id: selectedDevice.id, scenario: next });
                  }
                }}
                className={cn('h-8.5 rounded-lg border px-2 text-xs font-medium focus:outline-none', theme.selectClass)}
              >
                <option value="normal">Bình thường</option>
                <option value="stroke_alert">Cảnh báo Đột quỵ</option>
                <option value="low_battery">Pin yếu</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isSimulating ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleStopDemo}
                  icon={<Square className="size-3.5 text-red-600" aria-hidden />}
                >
                  Dừng mô phỏng
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  disabled={isRealHardwareStreaming}
                  loading={simulateMutation.isPending}
                  onClick={handleStartDemo}
                  icon={<Activity className="size-3.5" aria-hidden />}
                  className={isProfessional ? 'bg-slate-800 hover:bg-slate-900' : 'bg-teal-600 hover:bg-teal-700'}
                >
                  Bật mô phỏng (Demo)
                </Button>
              )}

              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  setShowAddForm((v) => !v);
                  setShowRealSetup(true);
                }}
                icon={<Plus className="size-3.5" aria-hidden />}
              >
                Thêm thiết bị
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {/* Telemetry query error alert (C6: never swallow errors silently) */}
      {selectedDevice && telemetryQuery.isError && (
        <Alert tone="error">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs sm:text-sm">
              Lỗi tải telemetry thiết bị {selectedDevice.deviceCode}: {errorMessage(telemetryQuery.error)}
            </span>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => void telemetryQuery.refetch()}
              icon={<RefreshCw className="size-3" aria-hidden />}
            >
              Thử lại
            </Button>
          </div>
        </Alert>
      )}

      {/* Telemetry corruption warning */}
      {hasTelemetryCorruption && (
        <Alert tone="error">
          <span>
            Một số trường dữ liệu telemetry từ thiết bị không hợp lệ (ngoài ngưỡng hoặc không hữu hạn) đã bị lọc bỏ để đảm bảo an toàn hiển thị.
          </span>
        </Alert>
      )}

      {/* EMPTY STATE WHEN NO DEVICE REGISTERED AND DEMO IS OFF */}
      {devices.length === 0 && !isSimulating && (
        <Card className={cn('p-8 sm:p-10 text-center space-y-5', theme.card)}>
          <div
            className={cn(
              'mx-auto flex size-14 items-center justify-center rounded-2xl border',
              isProfessional
                ? 'bg-slate-100 text-slate-800 border-slate-300'
                : 'bg-teal-50 text-teal-700 border-teal-200',
            )}
          >
            <Activity className="size-7" aria-hidden />
          </div>
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h3 className="text-base sm:text-lg font-bold">
              Chưa có thiết bị đo sóng não nào được đăng ký
            </h3>
            <p className={cn('text-xs sm:text-sm', theme.mutedText)}>
              Thêm thiết bị EEG 8 kênh để lấy Device API Key kết nối phần cứng thật, hoặc bật mô phỏng để thử nghiệm luồng sóng não 8 kênh.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button
              type="button"
              size="md"
              variant="primary"
              loading={simulateMutation.isPending}
              onClick={handleStartDemo}
              icon={<Play className="size-4" aria-hidden />}
              className={cn(
                'px-5 shadow-sm',
                isProfessional ? 'bg-slate-800 hover:bg-slate-900' : 'bg-teal-600 hover:bg-teal-700',
              )}
            >
              Bật mô phỏng trực tiếp (Demo)
            </Button>
            <Button
              type="button"
              size="md"
              variant="outline"
              onClick={() => {
                setShowRealSetup(true);
                setShowAddForm(true);
              }}
              icon={<Wifi className="size-4 text-teal-600" aria-hidden />}
            >
              Đăng ký thiết bị thật
            </Button>
          </div>
        </Card>
      )}

      {/* REAL DEVICE SELECTOR & INLINE ADD DEVICE FORM */}
      {(showRealSetup || showAddForm) && (
        <Card className={cn('p-4 space-y-3', theme.subCard)}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold">Cấu hình &amp; Đăng ký thiết bị đo sóng não</h3>
            <div className="flex items-center gap-2">
              {selectedDevice && (
                <button
                  type="button"
                  disabled={deleteDeviceMutation.isPending}
                  onClick={() => {
                    if (window.confirm(`Xóa thiết bị ${selectedDevice.deviceCode}?`)) {
                      deleteDeviceMutation.mutate(selectedDevice.id);
                    }
                  }}
                  aria-label={`Xóa thiết bị ${selectedDevice.deviceCode}`}
                  title="Xóa thiết bị"
                  className="inline-flex size-8 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:text-red-600 hover:border-red-200 transition-colors"
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowRealSetup(false);
                  setShowAddForm(false);
                }}
                className="text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Đóng
              </button>
            </div>
          </div>

          {(showAddForm || devices.length === 0) && (
            <form onSubmit={handleAddSubmit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 text-xs pt-1">
              <div className="sm:col-span-2 space-y-1">
                <label htmlFor="hw-dev-name" className="font-semibold block">
                  Tên thiết bị *
                </label>
                <Input
                  id="hw-dev-name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="VD: Holter Phòng khám 02"
                  className="bg-white h-9"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="hw-dev-code" className="font-semibold block">
                  Mã thiết bị (CM08)
                </label>
                <Input
                  id="hw-dev-code"
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder="Tự sinh (NL-DEV-...)"
                  className="bg-white h-9 font-mono"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="hw-dev-rate" className="font-semibold block">
                  Tần số (Hz)
                </label>
                <select
                  id="hw-dev-rate"
                  value={newRate}
                  onChange={(e) => setNewRate(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
                >
                  <option value="250">250 mẫu/giây (Hz)</option>
                  <option value="500">500 mẫu/giây (Hz)</option>
                  <option value="1000">1000 mẫu/giây (Hz)</option>
                  <option value="2000">2000 mẫu/giây (Hz)</option>
                  <option value="4000">4000 mẫu/giây (Hz)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="hw-dev-pga" className="font-semibold block">
                  Khuếch đại / Kênh
                </label>
                <div className="flex gap-1.5">
                  <select
                    id="hw-dev-pga"
                    value={newPga}
                    onChange={(e) => setNewPga(e.target.value)}
                    className="h-9 w-20 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900"
                  >
                    <option value="1">×1</option>
                    <option value="4">×4</option>
                    <option value="8">×8</option>
                    <option value="12">×12</option>
                    <option value="24">×24</option>
                  </select>
                  <select
                    aria-label="Chọn sơ đồ kênh"
                    value={newMontage}
                    onChange={(e) => setNewMontage(e.target.value)}
                    className="h-9 flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900"
                  >
                    <option value="10-20-8ch">8 kênh mở rộng (F3..T4)</option>
                    <option value="neurolink6">8 kênh chuẩn (Legacy ID)</option>
                  </select>
                </div>
              </div>

              <div className="sm:col-span-2 lg:col-span-5 flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setShowAddForm(false);
                    if (!isWorkspaceOpen) setShowRealSetup(false);
                  }}
                >
                  Hủy
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  variant="primary"
                  loading={createDeviceMutation.isPending}
                  icon={<Plus className="size-3.5" aria-hidden />}
                  className={isProfessional ? 'bg-slate-800 hover:bg-slate-900' : 'bg-teal-600 hover:bg-teal-700'}
                >
                  Tạo &amp; Sinh khóa kết nối
                </Button>
              </div>
            </form>
          )}
        </Card>
      )}

      {/* LIVE 8-CHANNEL OSCILLOSCOPE + CONTROLS */}
      {isWorkspaceOpen && (
        <Card className={cn('p-4 space-y-3', theme.card)}>
          {/* Offline notice banner inside oscilloscope card when device is offline and demo is off */}
          {selectedDevice && !isConnected && !isSimulating && (
            <div className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <WifiOff className="size-3.5 text-slate-500 shrink-0" aria-hidden />
                Thiết bị <strong className="font-mono">{selectedDevice.deviceCode}</strong> hiện đang ngoại tuyến ({relativeLastSeen}). Dữ liệu hiển thị là bản lưu gần nhất.
              </span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => setShowRealSetup((v) => !v)}
              >
                Xem cấu hình kết nối
              </Button>
            </div>
          )}

          {/* Oscilloscope Header */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <h3 className="text-sm font-bold">
                {isProfessional ? 'Dao động ký 8 kênh trực tiếp' : 'Sóng não 8 kênh trực tiếp'}
              </h3>
              {isProfessional && (
                <>
                  <span
                    className={cn(
                      'rounded-md border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums',
                      theme.pillBg,
                    )}
                    title="Tốc độ lấy mẫu ADC phần cứng"
                  >
                    {spsDisplay.value} Hz · {spsDisplay.kind}
                  </span>
                  {liveStats.sps > 0 && (
                    <span
                      className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs font-medium text-slate-600 tabular-nums"
                      title="Tốc độ nhận/vẽ mẫu sóng não trên giao diện"
                    >
                      {liveStats.sps} mẫu/s (UI)
                    </span>
                  )}
                  <span className="font-mono text-xs text-slate-600 tabular-nums">
                    {liveStats.total.toLocaleString('vi-VN')} mẫu
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {isProfessional && (
                <div className="inline-flex rounded-lg border border-slate-300 bg-slate-50 p-0.5 text-xs">
                  {(['auto', 50, 100, 200] as const).map((uv) => (
                    <button
                      key={uv}
                      type="button"
                      onClick={() => setScaleUv(uv)}
                      className={cn(
                        'rounded-md px-2 py-0.5 font-mono font-medium transition-colors',
                        scaleUv === uv
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-700 hover:text-slate-900',
                      )}
                    >
                      {uv === 'auto' ? 'Auto/CH' : `±${uv}µV`}
                    </button>
                  ))}
                </div>
              )}

              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => setScopePaused((p) => !p)}
                icon={
                  scopePaused ? (
                    <Play className="size-3.5 text-teal-600" aria-hidden />
                  ) : (
                    <Pause className="size-3.5 text-slate-600" aria-hidden />
                  )
                }
              >
                {scopePaused ? 'Tiếp tục' : 'Tạm dừng'}
              </Button>
            </div>
          </div>

          {/* Canvas Container */}
          {(selectedDevice || isSimulating) && (
            <OscilloscopeCanvas
              isProfessional={isProfessional}
              scaleUv={scaleUv}
              sampleRateSps={effectiveNotchSampleRateSps}
              scopePaused={scopePaused}
              hasSamples={hasSamples}
              ringRef={ringRef}
              writeIdxRef={writeIdxRef}
              filledCountRef={filledCountRef}
              dirtyRef={dirtyRef}
              scheduleDrawRef={scheduleDrawRef}
            />
          )}

          {/* Electrode Impedance / Lead-Off Bar (8 channels responsive grid) */}
          <div className={cn('rounded-lg border p-3 space-y-2', theme.subCard)}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold">Độ bám điện cực (8 kênh)</span>
              <span
                className={cn(
                  'font-mono font-semibold tabular-nums',
                  goodElectrodes === CHANNEL_COUNT ? 'text-teal-700' : 'text-amber-700',
                )}
              >
                {goodElectrodes}/{CHANNEL_COUNT} điện cực bám tốt
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-1.5">
              {CHANNEL_NAMES.map((ch, idx) => {
                const isLeadOff = (activeLoffMask & (1 << idx)) !== 0;
                return (
                  <div
                    key={ch}
                    className={cn(
                      'flex items-center justify-between gap-1 rounded-md border px-2 py-1.5 text-xs min-w-0',
                      isLeadOff
                        ? 'border-red-200 bg-red-50 text-red-700'
                        : isProfessional
                          ? 'border-slate-300 bg-white text-slate-900'
                          : 'border-teal-200 bg-white text-teal-900',
                    )}
                  >
                    <span className={cn('font-semibold truncate', isProfessional && 'font-mono')}>
                      {isProfessional ? `CH${idx + 1}·${ch}` : PLAIN_ELECTRODE_LABELS[ch] ?? ch}
                    </span>
                    <span
                      className={cn(
                        'size-2 rounded-full shrink-0',
                        isLeadOff ? 'bg-red-600' : 'bg-teal-600',
                      )}
                      title={isLeadOff ? 'Bong điện cực / Mất tiếp xúc' : 'Tiếp xúc tốt'}
                      aria-label={isLeadOff ? `${ch} mất tiếp xúc` : `${ch} tiếp xúc tốt`}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* C5: Command Lifecycle Status Bar */}
          {activeCommandState && (
            <div
              role="status"
              className={cn(
                'rounded-lg border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2',
                theme.subCard,
              )}
            >
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span
                  className={cn(
                    'rounded border px-1.5 py-0.5 font-semibold shrink-0',
                    formatCommandStatusBadge(activeCommandState.status).className,
                  )}
                >
                  {formatCommandStatusBadge(activeCommandState.status).label}
                </span>
                <span className="font-mono font-semibold text-slate-800 shrink-0">
                  {activeCommandState.command}
                </span>
                {activeCommandState.commandId && (
                  <span className="font-mono text-[11px] text-slate-500 truncate max-w-[180px]">
                    #{activeCommandState.commandId}
                  </span>
                )}
                <span className="text-slate-700 break-words">{activeCommandState.message}</span>
              </div>
              {activeCommandState.errorCode && (
                <span className="font-mono text-[11px] text-red-700 shrink-0">
                  [{activeCommandState.errorCode}]
                </span>
              )}
            </div>
          )}

          {/* Edge AI Quick Telemetry Strip + Remote Device Controls */}
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 pt-1">
            {isProfessional ? (
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-slate-700">
                <span className={cn('rounded-md border px-2 py-1', theme.pillBg)}>
                  DAR: {formatAiDar(displayDar)}
                </span>
                <span className={cn('rounded-md border px-2 py-1', theme.pillBg)}>
                  BSI: {displayBsi !== null && displayBsi !== undefined ? displayBsi.toFixed(2) : '—'}
                </span>
                <span className={cn('rounded-md border px-2 py-1', theme.pillBg)}>
                  SD: {confirmedSdRecording ? 'ON' : 'OFF'}
                </span>
              </div>
            ) : (
              <div className="text-xs font-medium text-teal-800">
                {displayBsi !== null && displayBsi !== undefined && displayBsi >= 0.25
                  ? 'Hai bên não đang hơi chênh lệch — bạn có thể lưu bản đo để gửi bác sĩ xem.'
                  : 'Tín hiệu đang ghi nhận ổn định — bấm Lưu bản đo khi hoàn tất.'}
              </div>
            )}

            {/* Remote controls with C5 cross-button in-flight lock */}
            <div className="flex flex-wrap items-center gap-2">
              {isProfessional && (
                <>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={!selectedDevice || isCommandInFlight}
                    loading={
                      isCommandInFlight && activeCommandState?.command === 'MKR'
                    }
                    onClick={() =>
                      selectedDevice && commandMutation.mutate({ id: selectedDevice.id, command: 'MKR' })
                    }
                    icon={<Flag className="size-3.5 text-teal-600" aria-hidden />}
                  >
                    Đánh dấu sự kiện
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={!selectedDevice || isCommandInFlight}
                    loading={
                      isCommandInFlight && activeCommandState?.command === 'REC_START'
                    }
                    onClick={() =>
                      selectedDevice &&
                      commandMutation.mutate({ id: selectedDevice.id, command: 'REC_START' })
                    }
                    icon={<Play className="size-3.5 text-teal-600" aria-hidden />}
                  >
                    Ghi thẻ nhớ
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={!selectedDevice || isCommandInFlight}
                    loading={
                      isCommandInFlight && activeCommandState?.command === 'REC_STOP'
                    }
                    onClick={() =>
                      selectedDevice &&
                      commandMutation.mutate({ id: selectedDevice.id, command: 'REC_STOP' })
                    }
                    icon={<Square className="size-3.5 text-slate-600" aria-hidden />}
                  >
                    Dừng ghi
                  </Button>
                </>
              )}
              <Button
                type="button"
                size="xs"
                variant="primary"
                disabled={!selectedDevice}
                loading={captureSessionMutation.isPending}
                onClick={handleCaptureSession}
                icon={<Save className="size-3.5" aria-hidden />}
                className={isProfessional ? 'bg-slate-800 hover:bg-slate-900' : 'bg-teal-600 hover:bg-teal-700'}
              >
                {isProfessional ? 'Lưu phiên & Đọc qEEG' : 'Lưu bản đo'}
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* LIVE ALERTS & RECORDED SESSIONS — ALWAYS VISIBLE EVEN WHEN DEVICE IS OFFLINE (C6) */}
      {(devices.length > 0 || alerts.length > 0 || sessions.length > 0 || isSimulating) && (
        <div className="grid gap-4 lg:grid-cols-12 items-start">
          {/* Live Alerts */}
          <Card className={cn('lg:col-span-5 p-0 overflow-hidden min-w-0', theme.card)}>
            <div className={cn('px-4 py-3 border-b flex items-center justify-between gap-2', theme.subCard, theme.divider)}>
              <div className="flex items-center gap-1.5">
                <AlertTriangle className="size-4 text-teal-600 shrink-0" aria-hidden />
                <h3 className="text-sm font-bold">Cảnh báo phần cứng</h3>
              </div>
              <span className="rounded-full bg-white border border-slate-200 px-2 py-0.5 text-xs font-mono font-semibold text-slate-700 tabular-nums">
                {unackedAlertsCount} mới
              </span>
            </div>

            {deviceAlerts.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">
                Chưa có cảnh báo nào. Hệ thống hoạt động ổn định.
              </div>
            ) : (
              <div className={cn('divide-y max-h-80 overflow-y-auto', theme.divider)}>
                {deviceAlerts.slice(0, 12).map((alert) => {
                  const isDemoAlert = alert.id.startsWith('demo-');
                  return (
                    <div
                      key={alert.id}
                      className={cn(
                        'p-3 flex items-start justify-between gap-2.5 text-xs',
                        alert.acknowledged ? 'bg-white opacity-70' : 'bg-teal-50/30',
                      )}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              'rounded border px-1.5 py-0.5 text-[10px] font-bold',
                              isProfessional && 'font-mono',
                              formatAlertBadge(alert.severity),
                            )}
                          >
                            {formatAlertCodeLabel(alert.code, isProfessional)}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {formatDateTime(alert.createdAt)}
                          </span>
                        </div>
                        <p className="text-slate-800 leading-snug break-words">
                          {formatAlertMessageText(alert.message, isProfessional)}
                        </p>
                      </div>

                      {!alert.acknowledged && !isDemoAlert ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          loading={
                            ackAlertMutation.isPending &&
                            ackAlertMutation.variables?.alertId === alert.id
                          }
                          onClick={() =>
                            ackAlertMutation.mutate({
                              deviceId: alert.deviceId,
                              alertId: alert.id,
                            })
                          }
                          className="shrink-0"
                        >
                          Đã xem
                        </Button>
                      ) : (
                        <span className="text-[11px] font-medium text-teal-700 shrink-0">
                          {isDemoAlert ? 'Mô phỏng' : 'Đã xác nhận'}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Saved Hardware Sessions with qEEG Provenance Badges (C4) */}
          <Card className={cn('lg:col-span-7 p-0 overflow-hidden min-w-0', theme.card)}>
            <div className={cn('px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2', theme.subCard, theme.divider)}>
              <h3 className="text-sm font-bold">Phiên ghi đã lưu ({sessions.length})</h3>
              <span className="text-xs text-slate-600">
                {isProfessional ? 'Tự động phân tích qEEG & nguồn xử lý' : 'Sẵn sàng gửi bác sĩ'}
              </span>
            </div>

            {sessions.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">
                {isProfessional
                  ? 'Chưa có phiên ghi phần cứng. Bấm "Lưu phiên & Đọc qEEG" sau khi thu tín hiệu.'
                  : 'Chưa có bản đo nào được lưu từ thiết bị. Bấm "Lưu bản đo" sau khi đo.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table
                  className={cn(
                    'w-full text-left border-collapse text-xs',
                    isProfessional ? 'min-w-[560px] lg:min-w-full' : 'min-w-[520px] lg:min-w-full',
                  )}
                >
                  <thead>
                    <tr className={cn('text-[11px] font-semibold uppercase tracking-wider', theme.tableHeader)}>
                      <th className="py-2.5 px-2.5 min-w-[140px]">{isProfessional ? 'Phiên ghi' : 'Bản đo'}</th>
                      {isProfessional && <th className="py-2.5 px-2.5">Đạo trình</th>}
                      <th className="py-2.5 px-2.5 text-right">
                        {isProfessional ? 'Mẫu / Thời lượng' : 'Thời lượng'}
                      </th>
                      <th className="py-2.5 px-2.5">{isProfessional ? 'Kết quả & Nguồn qEEG' : 'Tình trạng'}</th>
                    </tr>
                  </thead>
                  <tbody className={cn('divide-y', theme.divider)}>
                    {sessions.slice(0, 12).map((session) => {
                      const summary = summarizeSessionQeeg(session);
                      const friendlyStatus =
                        summary.tone === 'red'
                          ? 'Nên gửi bác sĩ xem'
                          : summary.tone === 'amber'
                            ? 'Có biến động nhẹ'
                            : summary.tone === 'emerald'
                              ? 'Ổn định'
                              : 'Đã lưu';
                      return (
                        <tr key={session.id} className="hover:bg-slate-50/80">
                          <td className="py-2.5 px-2.5 align-top min-w-[140px]">
                            <div className="font-semibold text-slate-900">{session.title}</div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                              {formatDateTime(session.startedAt)}
                            </div>
                          </td>
                          {isProfessional && (
                            <td className="py-2.5 px-2.5 align-top font-mono text-slate-600 whitespace-nowrap">
                              {session.montage} · {session.sampleRateSps} Hz
                            </td>
                          )}
                          <td className="py-2.5 px-2.5 align-top text-right font-mono text-slate-800 tabular-nums whitespace-nowrap">
                            {isProfessional && (
                              <div>{session.sampleCount.toLocaleString('vi-VN')} mẫu</div>
                            )}
                            <div className={cn(isProfessional ? 'text-[11px] text-slate-500' : 'text-xs font-medium')}>
                              {session.durationSec.toFixed(1)}s
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 align-top space-y-1">
                            <div className="flex flex-wrap items-center gap-1">
                              <span
                                className={cn(
                                  'inline-block rounded border px-1.5 py-0.5 text-[11px] font-semibold',
                                  summary.tone === 'red'
                                    ? 'bg-red-50 text-red-700 border-red-200'
                                    : summary.tone === 'amber'
                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                      : summary.tone === 'emerald'
                                        ? 'bg-teal-50 text-teal-800 border-teal-200'
                                        : 'bg-slate-100 text-slate-700 border-slate-300',
                                )}
                              >
                                {isProfessional ? summary.label : friendlyStatus}
                              </span>
                              <span
                                className={cn(
                                  'inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold',
                                  summary.provenanceMeta.badgeClass,
                                )}
                                title={
                                  summary.provenanceMeta.engineSource
                                    ? `Engine: ${summary.provenanceMeta.engineSource}`
                                    : undefined
                                }
                              >
                                {summary.provenanceMeta.label}
                              </span>
                            </div>
                            {isProfessional && (
                              <div className="text-[11px] font-mono text-slate-600 tabular-nums">
                                {summary.metrics}
                                {summary.provenanceMeta.featureSchemaVersion
                                  ? ` · schema ${summary.provenanceMeta.featureSchemaVersion}`
                                  : ''}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* HARDWARE PROVISIONING & SECURITY ARCHITECTURE CENTER (Professional / Technical only — C1 & C2) */}
      {isProfessional && (isWorkspaceOpen || showRealSetup) && (
        <Card className={cn('p-0 overflow-hidden', theme.card)}>
          <button
            type="button"
            onClick={() => setShowGatewayCenter((v) => !v)}
            className={cn(
              'w-full px-4 py-3 flex items-center justify-between gap-2 text-left transition-colors hover:bg-slate-100/70',
              theme.subCard,
            )}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Wifi className="size-4 text-teal-600 shrink-0" aria-hidden />
              <span className="text-sm font-bold truncate">
                Cấu hình kỹ thuật &amp; Bảo mật thiết bị (ESP32 · ADS1299)
              </span>
            </div>
            {showGatewayCenter ? (
              <ChevronUp className="size-4 text-slate-600 shrink-0" aria-hidden />
            ) : (
              <ChevronDown className="size-4 text-slate-600 shrink-0" aria-hidden />
            )}
          </button>

          {showGatewayCenter && (
            <div className={cn('p-4 border-t space-y-3', theme.divider)}>
              <p className="text-xs text-slate-600">
                Thông số kết nối phần cứng mạch thu thập tín hiệu{' '}
                <strong className="text-slate-900">ESP32 &amp; TI ADS1299</strong> (24-bit ADC, 8 kênh, 500 Hz).
              </p>

              {/* C2 Security separation & GAP-01 transparency note */}
              <div className="rounded-lg border border-slate-300 bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                  <ShieldCheck className="size-4 text-teal-700 shrink-0" aria-hidden />
                  <span>Phân tách xác thực trình duyệt &amp; thiết bị</span>
                </div>
                <p>
                  • <strong>Phiên đăng nhập người dùng (Cookie + CSRF):</strong> Trình duyệt chỉ đọc luồng SSE và điều khiển thiết bị qua phiên HTTP-only cookie kèm mã <code>X-CSRF-Token</code>.
                </p>
                <p>
                  • <strong>Khóa xác thực thiết bị (Device Key):</strong> Thiết bị phần cứng xác thực qua header khóa riêng (hoặc <code>Authorization: Bearer &lt;apiKey&gt;</code>) do máy chủ cấp một lần; trình duyệt không lưu khóa thiết bị vào bộ nhớ trình duyệt.
                </p>
                <p className="text-slate-600">
                  • <strong>Xoay khóa thiết bị (<code>rotate-key</code>):</strong> Do quản trị viên hệ thống xử lý / được hoãn ngoài phạm vi DEP-3 (<code>GAP-01</code>).
                </p>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                {/* WebSocket Direct */}
                <div className={cn('rounded-lg border p-3 space-y-1.5 min-w-0', theme.subCard)}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">WebSocket trực tiếp</span>
                    <button
                      type="button"
                      onClick={() => handleCopy('ws-url', wsEndpointPreview)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline shrink-0"
                    >
                      {copiedKey === 'ws-url' ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                      {copiedKey === 'ws-url' ? 'Đã chép' : 'Sao chép'}
                    </button>
                  </div>
                  <code className="block rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 break-all">
                    {wsEndpointPreview}
                  </code>
                </div>

                {/* Ingestion API */}
                <div className={cn('rounded-lg border p-3 space-y-1.5 min-w-0', theme.subCard)}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">Ingestion API (HTTPS)</span>
                    <button
                      type="button"
                      onClick={() => handleCopy('ingest-api', `${ingestPath}/*`)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline shrink-0"
                    >
                      {copiedKey === 'ingest-api' ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                      {copiedKey === 'ingest-api' ? 'Đã chép' : 'Sao chép'}
                    </button>
                  </div>
                  <code className="block rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 break-all">
                    POST {ingestPath}/telemetry · /samples · /alert · /epoch
                  </code>
                </div>

                {/* ESP32 Serial CLI Command */}
                <div className={cn('md:col-span-2 rounded-lg border p-3 space-y-1.5 min-w-0', theme.subCard)}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      Lệnh Serial ESP32 (thay &lt;GATEWAY_HOST&gt; theo hạ tầng triển khai)
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy('wifi-cli', wifiSetCli)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline shrink-0"
                    >
                      {copiedKey === 'wifi-cli' ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                      {copiedKey === 'wifi-cli' ? 'Đã chép' : 'Sao chép'}
                    </button>
                  </div>
                  <code className="block rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 break-all">
                    {wifiSetCli}
                  </code>
                </div>
              </div>

              {/* Compact Collapsible Diagnostics Sub-panel (read-only, zero secrets) */}
              {selectedDevice && (
                <div className="rounded-lg border border-slate-300 bg-slate-50/80 overflow-hidden">
                  <div className="px-3 py-2 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowDiagnostics((v) => !v)}
                      className="flex items-center gap-2 text-left text-xs font-bold text-slate-900 hover:text-teal-800 min-w-0"
                    >
                      <Activity className="size-3.5 text-teal-700 shrink-0" aria-hidden />
                      <span className="truncate">Chẩn đoán kết nối &amp; gói tin</span>
                      {showDiagnostics ? (
                        <ChevronUp className="size-3.5 text-slate-600 shrink-0" aria-hidden />
                      ) : (
                        <ChevronDown className="size-3.5 text-slate-600 shrink-0" aria-hidden />
                      )}
                    </button>

                    {showDiagnostics && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        loading={diagnosticsQuery.isFetching}
                        onClick={() => void diagnosticsQuery.refetch()}
                        icon={<RefreshCw className="size-3" aria-hidden />}
                      >
                        Làm mới
                      </Button>
                    )}
                  </div>

                  {showDiagnostics && (
                    <div className="border-t border-slate-200 bg-white p-3 space-y-3 text-xs">
                      {diagnosticsQuery.isLoading ? (
                        <div className="flex items-center gap-2 text-slate-600 py-2">
                          <Spinner className="size-3.5 text-slate-700" />
                          <span>Đang tải chẩn đoán thiết bị...</span>
                        </div>
                      ) : diagnosticsQuery.isError ? (
                        <Alert tone="error">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs">
                              Không thể tải chẩn đoán: {errorMessage(diagnosticsQuery.error)}
                            </span>
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              onClick={() => void diagnosticsQuery.refetch()}
                            >
                              Thử lại
                            </Button>
                          </div>
                        </Alert>
                      ) : diagnosticsQuery.data ? (
                        (() => {
                          const diag = diagnosticsQuery.data;
                          const diagNominal = diag.device.sampleRateSps ?? selectedDevice.sampleRateSps;
                          const diagActual = diag.actualSps ?? diag.device.actualSps ?? selectedDevice.actualSps ?? actualSpsVal;
                          const diagProv = resolveQeegProvenanceMeta({
                            provenance:
                              diag.processingProvenance ??
                              diag.device.processingProvenance ??
                              selectedDevice.processingProvenance,
                            engineSource:
                              diag.processingEngineSource ??
                              diag.device.processingEngineSource ??
                              selectedDevice.processingEngineSource,
                            degraded:
                              diag.processingDegraded ??
                              diag.device.processingDegraded ??
                              selectedDevice.processingDegraded,
                          });
                          const diagCommands = diag.commands ?? [];
                          const diagReconnects = diag.packetDiagnostics?.reconnectHistory ?? [];
                          const lastHb =
                            diag.activeWsSession?.lastSeenAt ??
                            diag.device.lastSeenAt ??
                            selectedDevice.lastSeenAt;
                          const diagSessionSeq = diag.gatewayEpoch?.lastSeq ?? diag.gatewayEpoch?.scalarLastSeq;
                          const diagBootId = diag.gatewayEpoch?.currentBootId;

                          return (
                            <div className="space-y-3">
                              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 font-mono text-[11px]">
                                <div className="rounded border border-slate-200 bg-slate-50 p-2 space-y-0.5">
                                  <div className="font-sans text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                    Kết nối &amp; Heartbeat
                                  </div>
                                  <div className="font-semibold text-slate-900">
                                    {diag.device.status}
                                    {diag.device.connectionSource ? ` · ${diag.device.connectionSource}` : ''}
                                  </div>
                                  <div className="text-slate-600">
                                    Heartbeat: {formatRelativeLastSeen(lastHb, nowTickMs)}
                                    {lastHb ? ` (${formatDateTime(lastHb)})` : ''}
                                  </div>
                                </div>

                                <div className="rounded border border-slate-200 bg-slate-50 p-2 space-y-0.5">
                                  <div className="font-sans text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                    Gateway Epoch &amp; Phiên
                                  </div>
                                  <div className="text-slate-900">
                                    sessionSeq:{' '}
                                    <strong>
                                      {diagSessionSeq !== undefined && diagSessionSeq !== null
                                        ? diagSessionSeq
                                        : '—'}
                                    </strong>
                                  </div>
                                  <div className="text-slate-600 truncate" title={diagBootId ?? undefined}>
                                    bootId: {diagBootId ?? '—'}
                                  </div>
                                  {diag.activeWsSession && (
                                    <div className="text-slate-500 truncate" title={diag.activeWsSession.sessionId}>
                                      ws: {diag.activeWsSession.sessionId}
                                    </div>
                                  )}
                                </div>

                                <div className="rounded border border-slate-200 bg-slate-50 p-2 space-y-0.5">
                                  <div className="font-sans text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                    Tần số &amp; Xử lý qEEG
                                  </div>
                                  <div className="text-slate-900 tabular-nums">
                                    Danh định {diagNominal} Hz · Thực tế{' '}
                                    <strong>
                                      {diagActual !== undefined && diagActual !== null
                                        ? `${Math.round(diagActual)} Hz`
                                        : '—'}
                                    </strong>
                                  </div>
                                  <div className="flex items-center gap-1 pt-0.5 font-sans">
                                    <span
                                      className={cn(
                                        'rounded border px-1.5 py-0.5 text-[10px] font-semibold',
                                        diagProv.badgeClass,
                                      )}
                                    >
                                      {diagProv.label}
                                    </span>
                                    {diagProv.engineSource && (
                                      <span className="font-mono text-[10px] text-slate-500 truncate">
                                        {diagProv.engineSource}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className="rounded border border-slate-200 bg-slate-50 p-2 space-y-0.5">
                                  <div className="font-sans text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                    Lỗi gói tin &amp; Resync
                                  </div>
                                  <div className="text-slate-900 tabular-nums">
                                    Validation fail: <strong>{diag.packetDiagnostics.validationFailureCount}</strong>
                                  </div>
                                  <div className="text-slate-700 tabular-nums">
                                    Non-finite: <strong>{diag.packetDiagnostics.nonFiniteFrameCount}</strong> · Resync:{' '}
                                    <strong>{diag.packetDiagnostics.resyncCount}</strong>
                                  </div>
                                  {diag.packetDiagnostics.lastValidationFailureReason && (
                                    <div
                                      className="text-[10px] text-red-700 truncate"
                                      title={diag.packetDiagnostics.lastValidationFailureReason}
                                    >
                                      Last fail: {diag.packetDiagnostics.lastValidationFailureReason}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div className="grid gap-3 md:grid-cols-2">
                                {/* Command states & error codes */}
                                <div className="rounded border border-slate-200 p-2.5 space-y-1.5">
                                  <div className="text-[11px] font-semibold text-slate-800">
                                    Lệnh điều khiển gần đây ({diagCommands.length})
                                  </div>
                                  {diagCommands.length === 0 ? (
                                    <p className="text-[11px] text-slate-500">
                                      Chưa có lịch sử lệnh gần đây.
                                    </p>
                                  ) : (
                                    <div className="space-y-1 max-h-36 overflow-y-auto">
                                      {diagCommands.slice(0, 8).map((cmd) => {
                                        const badge = formatCommandStatusBadge(cmd.status);
                                        return (
                                          <div
                                            key={cmd.commandId}
                                            className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-slate-100 bg-slate-50 px-2 py-1 text-[11px]"
                                          >
                                            <div className="flex items-center gap-1.5 min-w-0">
                                              <span className="font-mono font-semibold text-slate-900">
                                                {cmd.command}
                                              </span>
                                              <span className={cn('rounded border px-1 py-0.5 text-[10px] font-semibold', badge.className)}>
                                                {badge.label}
                                              </span>
                                              {cmd.errorCode && (
                                                <span className="font-mono text-[10px] text-red-700">
                                                  [{cmd.errorCode}]
                                                </span>
                                              )}
                                            </div>
                                            <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                                              {formatDateTime(cmd.createdAt)}
                                            </span>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>

                                {/* Reconnect history */}
                                <div className="rounded border border-slate-200 p-2.5 space-y-1.5">
                                  <div className="text-[11px] font-semibold text-slate-800">
                                    Lịch sử kết nối lại ({diagReconnects.length})
                                  </div>
                                  {diagReconnects.length === 0 ? (
                                    <p className="text-[11px] text-slate-500">
                                      Chưa ghi nhận sự kiện kết nối lại.
                                    </p>
                                  ) : (
                                    <div className="space-y-1 max-h-36 overflow-y-auto">
                                      {diagReconnects.slice(0, 8).map((ev, idx) => (
                                        <div
                                          key={`${ev.timestamp}-${idx}`}
                                          className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-slate-100 bg-slate-50 px-2 py-1 text-[11px]"
                                        >
                                          <div className="flex flex-wrap items-center gap-1.5 min-w-0 font-mono">
                                            <span className="font-semibold text-slate-900">
                                              {ev.event}
                                            </span>
                                            {ev.detail && (
                                              <span className="text-slate-600">{ev.detail}</span>
                                            )}
                                            {ev.sessionSeq !== undefined && ev.sessionSeq !== null && (
                                              <span className="text-slate-500">seq={ev.sessionSeq}</span>
                                            )}
                                          </div>
                                          <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                                            {formatDateTime(ev.timestamp)}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })()
                      ) : null}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
