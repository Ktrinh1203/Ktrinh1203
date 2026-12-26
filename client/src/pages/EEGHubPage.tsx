import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  Activity,
  ChevronDown,
  Download,
  Plus,
  ShieldCheck,
  Stethoscope,
  UserX,
  X,
} from 'lucide-react';
import { eegDatasetsApi } from '../api/endpoints';
import { ApiError } from '../api/client';
import type { EegDatasetRecord } from '../api/types';
import { Alert, Button, Card, Input, cn } from '../components/ui';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';
import { useMode } from '../context/ModeContext';
import { useAuth } from '../features/auth/AuthContext';
import { BrainWaveformViewer } from '../features/eeg/BrainWaveformViewer';
import { DataBankMarketplacePanel } from '../features/eeg/DataBankMarketplacePanel';
import { HardwareDevicePanel } from '../features/eeg/HardwareDevicePanel';
import { NeuralDatabasePanel } from '../features/eeg/NeuralDatabasePanel';
import { QeegStudioPanel } from '../features/eeg/QeegStudioPanel';
import { formatEegAccessAction, triggerCsvDownload } from '../features/eeg/eegLabels';

type HubTab = 'qeeg' | 'personal' | 'device' | 'databank' | 'neural-db';

// Deduplicates concurrent dataset list fetches (e.g. React <StrictMode> double-effect)
const inFlightDatasetLoaders = new Map<string, Promise<{ datasets: EegDatasetRecord[] }>>();

function fetchDatasetsDeduplicated(userId: string, isWorkspaceView: boolean) {
  const key = `${userId}:${isWorkspaceView ? 'workspace' : 'my'}`;
  const existing = inFlightDatasetLoaders.get(key);
  if (existing) return existing;

  const promise = (
    isWorkspaceView ? eegDatasetsApi.getWorkspaceDatasets() : eegDatasetsApi.getMyDatasets()
  ).finally(() => {
    inFlightDatasetLoaders.delete(key);
  });

  inFlightDatasetLoaders.set(key, promise);
  return promise;
}

const FALLBACK_RECORDINGS: EegDatasetRecord[] = [
  {
    id: 'rec-01',
    ownerId: 'seed-owner-hoa',
    ownerUsername: 'hoa_health',
    patientCode: 'BN-****84 (Ẩn danh)',
    title: 'Thử nghiệm vận động tay phải',
    date: '04/11/2026 09:15',
    duration: '18 phút 42 giây',
    samplingRate: '250 Hz',
    channelsCount: 8,
    montage: '10-20 (F3, F4, C3, C4, Cz, Fz, Pz, Oz)',
    filter: '0.5 - 70 Hz · Notch 50 Hz',
    status: 'ANALYZED',
    clinicalNote: 'ERD rõ tại C3 (Mu 8–12 Hz, Beta 18–24 Hz) khi nắm tay phải.',
    consentedProfessionals: [
      {
        userId: 'seed-dr-minh',
        username: 'dr_minh',
        displayName: 'BS. CKII Nguyễn Văn Minh',
        title: 'Bác sĩ Chuyên khoa II Thần kinh',
        specialty: 'Thần kinh học lâm sàng',
        grantedAt: '2026-11-04T09:20:00.000Z',
      },
      {
        userId: 'seed-prof-lan',
        username: 'prof_lan',
        displayName: 'PGS. TS. Trần Mai Lan',
        title: 'Phó Giáo sư, Trưởng phòng thí nghiệm BCI',
        specialty: 'Khoa học thần kinh tính toán',
        grantedAt: '2026-11-04T09:25:00.000Z',
      },
    ],
    accessHistory: [
      {
        id: 'hist-01',
        action: 'DATASET_REGISTERED',
        actorUsername: 'hoa_health',
        actorDisplayName: 'Nguyễn Thanh Hoa',
        timestamp: '2026-11-04T09:15:00.000Z',
        note: 'Tải lên bản ghi điện não đồ cá nhân (8 kênh, 250 Hz)',
      },
      {
        id: 'hist-02',
        action: 'CONSENT_GRANTED',
        actorUsername: 'hoa_health',
        actorDisplayName: 'Nguyễn Thanh Hoa',
        targetProfessional: 'BS. CKII Nguyễn Văn Minh (@dr_minh)',
        timestamp: '2026-11-04T09:20:00.000Z',
        note: 'Chủ sở hữu dữ liệu cấp quyền đọc bản ghi lâm sàng',
      },
    ],
  },
  {
    id: 'rec-02',
    ownerId: 'seed-owner-hoa',
    ownerUsername: 'hoa_health',
    patientCode: 'BN-****29 (Ẩn danh)',
    title: 'Theo dõi sóng chậm ban đêm',
    date: '31/10/2026 22:40',
    duration: '45 phút',
    samplingRate: '500 Hz',
    channelsCount: 16,
    montage: '10-20 lưỡng cực',
    filter: '0.1 - 100 Hz · Notch 50 Hz',
    status: 'REVIEW_PENDING',
    clinicalNote:
      'Ghi nhận biến động biên độ sóng chậm rải rác trong bản ghi ban đêm — cần bác sĩ đối chiếu lâm sàng.',
    consentedProfessionals: [
      {
        userId: 'seed-dr-minh',
        username: 'dr_minh',
        displayName: 'BS. CKII Nguyễn Văn Minh',
        title: 'Bác sĩ Chuyên khoa II Thần kinh',
        specialty: 'Thần kinh học lâm sàng',
        grantedAt: '2026-10-31T22:45:00.000Z',
      },
    ],
    accessHistory: [
      {
        id: 'hist-03',
        action: 'CONSENT_GRANTED',
        actorUsername: 'hoa_health',
        actorDisplayName: 'Nguyễn Thanh Hoa',
        targetProfessional: 'BS. CKII Nguyễn Văn Minh (@dr_minh)',
        timestamp: '2026-10-31T22:45:00.000Z',
        note: 'Cấp quyền riêng cho BS. Nguyễn Văn Minh xem và đánh giá bản ghi ban đêm',
      },
    ],
  },
];

const EEG_CHANNELS = [
  {
    name: 'F3',
    region: 'Trán trái',
    impedance: 'Chưa có dữ liệu trở kháng',
    measurementStatus: 'Mở trên Trạm qEEG để tính phổ',
  },
  {
    name: 'F4',
    region: 'Trán phải',
    impedance: 'Chưa có dữ liệu trở kháng',
    measurementStatus: 'Mở trên Trạm qEEG để tính phổ',
  },
  {
    name: 'C3',
    region: 'Trung tâm trái',
    impedance: 'Chưa có dữ liệu trở kháng',
    measurementStatus: 'Mở trên Trạm qEEG để tính phổ',
  },
  {
    name: 'C4',
    region: 'Trung tâm phải',
    impedance: 'Chưa có dữ liệu trở kháng',
    measurementStatus: 'Mở trên Trạm qEEG để tính phổ',
  },
  {
    name: 'O1',
    region: 'Chẩm trái',
    impedance: 'Chưa có dữ liệu trở kháng',
    measurementStatus: 'Mở trên Trạm qEEG để tính phổ',
  },
  {
    name: 'O2',
    region: 'Chẩm phải',
    impedance: 'Chưa có dữ liệu trở kháng',
    measurementStatus: 'Mở trên Trạm qEEG để tính phổ',
  },
  {
    name: 'T3',
    region: 'Thái dương trái (tham chiếu mở rộng)',
    impedance: 'Chưa có dữ liệu trở kháng',
    measurementStatus: 'Không có trong cấu hình 6 kênh mặc định',
  },
  {
    name: 'T4',
    region: 'Thái dương phải (tham chiếu mở rộng)',
    impedance: 'Chưa có dữ liệu trở kháng',
    measurementStatus: 'Không có trong cấu hình 6 kênh mặc định',
  },
];

/** Builds deterministic 8-channel [Sóng xem trước minh họa] waveforms for a personal EEG record. */
function buildPreviewWaveformForDataset(rec: EegDatasetRecord) {
  const nPts = 300; // 5 seconds at 60 Hz display
  const time = Array.from({ length: nPts }, (_, i) => Number(((i / (nPts - 1)) * 5).toFixed(3)));
  const channels = ['F3', 'F4', 'C3', 'C4', 'O1', 'O2', 'T3', 'T4'];
  const isSleepOrPending = rec.status === 'REVIEW_PENDING' || /giấc ngủ|động kinh/i.test(rec.title);
  const seedShift = rec.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % 7;

  const filtered: Record<string, number[]> = {};
  const raw: Record<string, number[]> = {};

  channels.forEach((ch, chIdx) => {
    const fArr: number[] = [];
    const rArr: number[] = [];
    for (let i = 0; i < nPts; i++) {
      const t = time[i]!;
      const alphaAmp = ch.startsWith('O') ? 26 : ch.startsWith('C') ? 14 : 9;
      const slowAmp = isSleepOrPending ? (chIdx % 2 === 0 ? 34 : 20) : 7;
      const clean =
        slowAmp * Math.sin(2 * Math.PI * (isSleepOrPending ? 2.1 : 1.4) * t + chIdx * 0.7 + seedShift) +
        alphaAmp * Math.sin(2 * Math.PI * 10.1 * t + chIdx * 0.4) +
        8 * Math.sin(2 * Math.PI * 18.5 * t + chIdx * 1.1);
      const powerline = 6.5 * Math.sin(2 * Math.PI * 50 * t + chIdx);
      fArr.push(Number(clean.toFixed(2)));
      rArr.push(Number((clean + powerline).toFixed(2)));
    }
    filtered[ch] = fArr;
    raw[ch] = rArr;
  });

  return { time, channels, raw, filtered };
}

function resolveInitialTab(searchParams: URLSearchParams, isProfessional: boolean): HubTab {
  const tab = searchParams.get('tab');
  if (tab === 'qeeg' || tab === 'personal' || tab === 'device') {
    return tab;
  }
  if (isProfessional && (tab === 'databank' || tab === 'neural-db')) {
    return tab;
  }
  const view = searchParams.get('view');
  const rec = searchParams.get('rec');
  if (rec || view === 'personal') return 'personal';
  return 'qeeg';
}

export function EEGHubPage() {
  const { user } = useAuth();
  const { isProfessional } = useMode();
  const [searchParams, setSearchParams] = useSearchParams();
  const viewParam = searchParams.get('view');
  const recParam = searchParams.get('rec');

  const [activeTab, setActiveTab] = useState<HubTab>(() =>
    resolveInitialTab(searchParams, isProfessional),
  );
  const [datasetScope, setDatasetScope] = useState<'my' | 'workspace'>(() =>
    isProfessional && viewParam === 'workspace' ? 'workspace' : 'my',
  );

  // Personal EEG Datasets & Consent state (Tab 2)
  const [recordings, setRecordings] = useState<EegDatasetRecord[]>(FALLBACK_RECORDINGS);
  const [selectedRecId, setSelectedRecId] = useState<string>(recParam || 'rec-01');
  const [consentTargetUsername, setConsentTargetUsername] = useState('');
  const [consentBusy, setConsentBusy] = useState(false);
  const [consentFeedback, setConsentFeedback] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSamplingRate, setNewSamplingRate] = useState('250 Hz');
  const [newChannelsCount, setNewChannelsCount] = useState('8');
  const [newDuration, setNewDuration] = useState('15 phút 00 giây');
  const [newClinicalNote, setNewClinicalNote] = useState('');
  const [createBusy, setCreateBusy] = useState(false);

  useEffect(() => {
    if (!showCreateForm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowCreateForm(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [showCreateForm]);

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam === 'qeeg' || tabParam === 'personal' || tabParam === 'device') {
      setActiveTab(tabParam);
    } else if (isProfessional && (tabParam === 'databank' || tabParam === 'neural-db')) {
      setActiveTab(tabParam);
    } else if (!isProfessional && (tabParam === 'databank' || tabParam === 'neural-db')) {
      setActiveTab('qeeg');
      const next = new URLSearchParams(searchParams);
      next.delete('tab');
      setSearchParams(next, { replace: true });
    } else if (recParam || viewParam === 'personal') {
      setActiveTab('personal');
      setDatasetScope('my');
    } else if (viewParam === 'workspace' && isProfessional) {
      setDatasetScope('workspace');
    }
    if (recParam) {
      setSelectedRecId(recParam);
    }
  }, [searchParams, recParam, viewParam, isProfessional, setSearchParams]);

  // Clamp specialist-only tabs immediately when a verified user toggles back to General Mode
  useEffect(() => {
    if (!isProfessional && (activeTab === 'databank' || activeTab === 'neural-db')) {
      setActiveTab('qeeg');
    }
  }, [isProfessional, activeTab]);

  const isWorkspaceView = isProfessional && datasetScope === 'workspace';

  useEffect(() => {
    if (!user) return;
    let active = true;

    fetchDatasetsDeduplicated(user.id, isWorkspaceView)
      .then((res) => {
        if (!active) return;
        setRecordings(res.datasets);
        if (res.datasets.length > 0) {
          setSelectedRecId((prev) =>
            res.datasets.some((d) => d.id === prev) ? prev : res.datasets[0]!.id,
          );
        }
      })
      .catch(() => {
        // Retain fallback records when offline
      });

    return () => {
      active = false;
    };
  }, [user, isWorkspaceView]);

  const switchTab = (nextTab: HubTab) => {
    setActiveTab(nextTab);
    const next = new URLSearchParams(searchParams);
    next.set('tab', nextTab);
    setSearchParams(next, { replace: true });
  };

  const selectedRec =
    recordings.find((r) => r.id === selectedRecId) ?? recordings[0] ?? FALLBACK_RECORDINGS[0]!;
  const isOwnerOfSelected = Boolean(
    user && (selectedRec.ownerId === user.id || selectedRec.ownerUsername === user.username),
  );
  const previewWaveform = useMemo(() => buildPreviewWaveformForDataset(selectedRec), [selectedRec]);

  const handleCreateDataset = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || newTitle.trim().length < 3) {
      setConsentFeedback({
        tone: 'error',
        text: isProfessional
          ? 'Vui lòng nhập tiêu đề bản ghi EEG tối thiểu 3 ký tự.'
          : 'Vui lòng nhập tên bản ghi tối thiểu 3 ký tự.',
      });
      return;
    }
    setCreateBusy(true);
    setConsentFeedback(null);
    try {
      const res = await eegDatasetsApi.create({
        title: newTitle.trim(),
        samplingRate: newSamplingRate.trim() || '250 Hz',
        channelsCount: Number(newChannelsCount) || 8,
        duration: newDuration.trim() || '15 phút 00 giây',
        clinicalNote: newClinicalNote.trim() || 'Bản ghi sóng não cá nhân.',
      });
      setRecordings((prev) => [res.dataset, ...prev]);
      setSelectedRecId(res.dataset.id);
      setShowCreateForm(false);
      setNewTitle('');
      setNewClinicalNote('');
      setActiveTab('personal');
      setConsentFeedback({
        tone: 'success',
        text: isProfessional
          ? `Đã tạo bản ghi "${res.dataset.title}" (${res.dataset.patientCode}).`
          : `Đã lưu bản ghi "${res.dataset.title}" vào lịch sử của bạn.`,
      });
    } catch (err) {
      setConsentFeedback({
        tone: 'error',
        text: err instanceof ApiError ? err.message : 'Không thể tạo bản ghi EEG mới',
      });
    } finally {
      setCreateBusy(false);
    }
  };

  const handleExportDataset = () => {
    const csvRows = [
      ['Dataset ID', 'Patient Code', 'Title', 'Sampling Rate', 'Channels', 'Owner', 'Status'],
      [
        selectedRec.id,
        selectedRec.patientCode,
        `"${selectedRec.title.replace(/"/g, '""')}"`,
        selectedRec.samplingRate,
        String(selectedRec.channelsCount),
        selectedRec.ownerUsername,
        selectedRec.status,
      ],
      [],
      ['Channel', 'Region', 'Impedance', 'Measurement Status'],
      ...EEG_CHANNELS.map((ch) => [
        ch.name,
        ch.region,
        ch.impedance,
        ch.measurementStatus,
      ]),
    ];
    triggerCsvDownload(`neurolink-eeg-${selectedRec.id}.csv`, csvRows.map((r) => r.join(',')).join('\n'));
    setConsentFeedback({
      tone: 'success',
      text: isProfessional
        ? `Đã xuất tệp dữ liệu ${selectedRec.id} (CSV chuẩn 10-20) thành công.`
        : `Đã tải xuống tệp dữ liệu "${selectedRec.title}" để gửi bác sĩ.`,
    });
  };

  const handleGrantConsent = async (usernameToGrant: string) => {
    const clean = usernameToGrant.trim().replace(/^@/, '');
    if (!clean) return;
    setConsentBusy(true);
    setConsentFeedback(null);
    try {
      const res = await eegDatasetsApi.grantConsent(selectedRec.id, clean);
      setRecordings((prev) => prev.map((r) => (r.id === res.dataset.id ? res.dataset : r)));
      setConsentTargetUsername('');
      setConsentFeedback({
        tone: 'success',
        text: isProfessional
          ? `Đã cấp quyền truy cập EEG cho chuyên gia @${clean}`
          : `Đã chia sẻ bản ghi sóng gốc cho bác sĩ @${clean}.`,
      });
    } catch (e) {
      setConsentFeedback({
        tone: 'error',
        text: e instanceof ApiError ? e.message : 'Không thể cấp quyền truy cập',
      });
    } finally {
      setConsentBusy(false);
    }
  };

  const handleRevokeConsent = async (usernameToRevoke: string) => {
    setConsentBusy(true);
    setConsentFeedback(null);
    try {
      const res = await eegDatasetsApi.revokeConsent(selectedRec.id, usernameToRevoke);
      setRecordings((prev) => prev.map((r) => (r.id === res.dataset.id ? res.dataset : r)));
      setConsentFeedback({
        tone: 'success',
        text: `Đã thu hồi quyền truy cập của @${usernameToRevoke}`,
      });
    } catch (e) {
      setConsentFeedback({
        tone: 'error',
        text: e instanceof ApiError ? e.message : 'Không thể thu hồi quyền truy cập',
      });
    } finally {
      setConsentBusy(false);
    }
  };

  const allTabs: { id: HubTab; label: string }[] = isProfessional
    ? [
        { id: 'qeeg', label: 'Đo & Đọc kết quả' },
        { id: 'personal', label: 'Hồ sơ đã lưu' },
        { id: 'device', label: 'Thiết bị' },
        { id: 'databank', label: 'Kho Dữ liệu' },
        { id: 'neural-db', label: 'Mẫu chuẩn AI' },
      ]
    : [
        { id: 'qeeg', label: 'Kiểm tra sóng não' },
        { id: 'personal', label: 'Lịch sử đã lưu' },
        { id: 'device', label: 'Thiết bị đo' },
      ];
  const visibleTabs = allTabs;

  return (
    <div className={isProfessional ? 'space-y-4' : 'mx-auto max-w-6xl space-y-4'}>
      {/* Header & Navigation */}
      <header className="space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h1
            className={cn(
              'font-bold tracking-tight text-[#141413]',
              isProfessional ? 'text-base sm:text-lg' : 'text-lg sm:text-xl',
            )}
          >
            Đo sóng não
          </h1>

          {activeTab === 'personal' && (
            <div className="flex items-center gap-2 flex-wrap shrink-0">
              {isProfessional && (
                <div className="inline-flex rounded-lg border border-[#DCE6DF] bg-[#F5FAF7] p-0.5 text-xs font-medium">
                  <button
                    type="button"
                    aria-pressed={datasetScope === 'my'}
                    onClick={() => setDatasetScope('my')}
                    className={cn(
                      'rounded-md px-2.5 py-1 transition-colors',
                      datasetScope === 'my'
                        ? 'bg-[#16A34A] text-white font-semibold'
                        : 'text-[#6E6D68] hover:text-[#15803D]',
                    )}
                  >
                    Của tôi
                  </button>
                  <button
                    type="button"
                    aria-pressed={datasetScope === 'workspace'}
                    onClick={() => setDatasetScope('workspace')}
                    className={cn(
                      'rounded-md px-2.5 py-1 transition-colors',
                      datasetScope === 'workspace'
                        ? 'bg-[#16A34A] text-white font-semibold'
                        : 'text-[#6E6D68] hover:text-[#15803D]',
                    )}
                  >
                    Bệnh nhân
                  </button>
                </div>
              )}
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={handleExportDataset}
                className="border-[#DCE6DF] text-[#262624] hover:bg-[#F5FAF7] text-xs"
                icon={<Download className="size-3.5 text-[#575652]" aria-hidden />}
              >
                {isProfessional ? 'Xuất CSV' : 'Tải tệp gửi bác sĩ'}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="primary"
                onClick={() => setShowCreateForm((v) => !v)}
                className="text-xs"
                icon={<Plus className="size-3.5" aria-hidden />}
              >
                Thêm bản ghi
              </Button>
            </div>
          )}
        </div>

        <nav
          aria-label="Điều hướng Đo sóng não"
          className="border-b border-[#DCE6DF] flex items-center gap-4 sm:gap-6 overflow-x-auto"
        >
          {visibleTabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => switchTab(tab.id)}
                className={cn(
                  'border-b-2 pb-2.5 text-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16A34A]',
                  isActive
                    ? 'border-[#16A34A] font-bold text-[#15803D]'
                    : 'border-transparent font-normal text-[#6E6D68] hover:text-[#15803D]',
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      <ErrorBoundary compact resetKey={activeTab} label="Khu vực hiển thị EEG">
        {/* TAB 1: qEEG Studio (Physician) / Abstracted Patient View (General User) */}
      {activeTab === 'qeeg' && (
        <QeegStudioPanel
          isProfessional={isProfessional}
          onSavedToPlatform={(dataset) => {
            setRecordings((prev) => [dataset, ...prev]);
            setSelectedRecId(dataset.id);
          }}
          onDatasetUpdated={(updated) => {
            setRecordings((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
          }}
          onSwitchTab={(tab) => switchTab(tab)}
        />
      )}

      {/* TAB 2: Personal EEG Datasets & Data-Owner Doctor Consent */}
      {activeTab === 'personal' && (
        <div className="space-y-4">
          {consentFeedback && <Alert tone={consentFeedback.tone}>{consentFeedback.text}</Alert>}

          {/* Create Dataset Pop-up Modal */}
          {showCreateForm && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
              onClick={() => setShowCreateForm(false)}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="create-eeg-modal-title"
                className="w-full max-w-lg rounded-2xl border border-[#DCE6DF] bg-white shadow-xl overflow-hidden text-[#141413]"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between gap-4 border-b border-[#DCE6DF] bg-[#F5FAF7] px-5 py-3.5">
                  <h2 id="create-eeg-modal-title" className="text-sm font-bold text-[#141413]">
                    Thêm bản ghi vào Hồ sơ
                  </h2>
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(false)}
                    aria-label="Đóng hộp thoại thêm bản ghi"
                    className="flex size-7 shrink-0 items-center justify-center rounded-md text-[#6E6D68] hover:bg-[#E2EFE6] hover:text-[#141413] transition-colors"
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </div>

                <form onSubmit={handleCreateDataset} className="p-5 grid gap-3 sm:grid-cols-2 text-xs">
                  <div className="sm:col-span-2 space-y-1">
                    <label htmlFor="personal-eeg-title" className="font-semibold text-[#262624] block">
                      {isProfessional ? 'Tiêu đề *' : 'Tên bản ghi *'}
                    </label>
                    <Input
                      id="personal-eeg-title"
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder={
                        isProfessional
                          ? 'Nhập tên bản ghi...'
                          : 'VD: Đo sóng não trước khi đi ngủ...'
                      }
                      className="bg-white"
                    />
                  </div>
                  {isProfessional && (
                    <>
                      <div className="space-y-1">
                        <label htmlFor="personal-eeg-rate" className="font-semibold text-[#262624] block">
                          Tần số
                        </label>
                        <Input
                          id="personal-eeg-rate"
                          value={newSamplingRate}
                          onChange={(e) => setNewSamplingRate(e.target.value)}
                          placeholder="250 Hz"
                          className="bg-white"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="personal-eeg-ch" className="font-semibold text-[#262624] block">
                          Số kênh
                        </label>
                        <Input
                          id="personal-eeg-ch"
                          type="number"
                          value={newChannelsCount}
                          onChange={(e) => setNewChannelsCount(e.target.value)}
                          placeholder="8"
                          className="bg-white"
                        />
                      </div>
                    </>
                  )}
                  <div className="space-y-1">
                    <label htmlFor="personal-eeg-dur" className="font-semibold text-[#262624] block">
                      Thời lượng
                    </label>
                    <Input
                      id="personal-eeg-dur"
                      value={newDuration}
                      onChange={(e) => setNewDuration(e.target.value)}
                      placeholder="15 phút 00 giây"
                      className="bg-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="personal-eeg-note" className="font-semibold text-[#262624] block">
                      {isProfessional ? 'Ghi chú' : 'Ghi chú cảm giác của bạn'}
                    </label>
                    <Input
                      id="personal-eeg-note"
                      value={newClinicalNote}
                      onChange={(e) => setNewClinicalNote(e.target.value)}
                      placeholder={
                        isProfessional
                          ? 'Ghi chú ngắn gọn...'
                          : 'VD: Hơi mệt, đau đầu nhẹ...'
                      }
                      className="bg-white"
                    />
                  </div>
                  <div className="sm:col-span-2 flex justify-end gap-2 pt-3 border-t border-[#DCE6DF]">
                    <Button type="button" size="sm" variant="outline" onClick={() => setShowCreateForm(false)}>
                      Hủy
                    </Button>
                    <Button type="submit" size="sm" variant="primary" loading={createBusy} icon={<Plus className="size-3.5" aria-hidden />}>
                      Lưu ngay
                    </Button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Recordings List / Table */}
          {isProfessional ? (
            <Card className="p-0 overflow-hidden border-[#DCE6DF]">
              <div className="px-4 py-2.5 bg-[#F5FAF7] border-b border-[#DCE6DF] flex items-center justify-between">
                <h2 className="font-semibold text-[#141413] text-xs sm:text-sm">
                  Bản ghi EEG ({recordings.length})
                </h2>
              </div>

              <div
                tabIndex={0}
                role="region"
                aria-label="Bảng danh mục tập dữ liệu EEG cá nhân và được ủy quyền"
                className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-[#16A34A]"
              >
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#DCE6DF] bg-[#F5FAF7] text-[11px] font-semibold uppercase tracking-wider text-[#6E6D68]">
                      <th className="py-2.5 px-3.5">Mã hồ sơ</th>
                      <th className="py-2.5 px-3.5">Tiêu đề</th>
                      <th className="py-2.5 px-3.5">Đạo trình</th>
                      <th className="py-2.5 px-3.5">Tần số / Thời lượng</th>
                      <th className="py-2.5 px-3.5">Quyền xem</th>
                      <th className="py-2.5 px-3.5 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE6DF]">
                    {recordings.map((rec) => (
                      <tr
                        key={rec.id}
                        className={cn(
                          'hover:bg-[#F5FAF7]/80',
                          selectedRecId === rec.id && 'bg-[#ECFDF3]/70',
                        )}
                      >
                        <td className="py-3 px-3.5 font-mono font-semibold text-[#141413] whitespace-nowrap align-top">
                          {rec.patientCode}
                        </td>
                        <td className="py-3 px-3.5 align-top max-w-md">
                          <div className="font-semibold text-[#141413]">{rec.title}</div>
                          <div className="text-[11px] text-[#6E6D68] mt-0.5">
                            {rec.date} · @{rec.ownerUsername}
                          </div>
                        </td>
                        <td className="py-3 px-3.5 text-[#575652] align-top">
                          {rec.channelsCount} kênh · {rec.montage}
                        </td>
                        <td className="py-3 px-3.5 font-mono text-[#575652] whitespace-nowrap align-top tabular-nums">
                          {rec.samplingRate} · {rec.duration}
                        </td>
                        <td className="py-3 px-3.5 align-top">
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#15803D]">
                            <ShieldCheck className="size-3.5 text-[#16A34A] shrink-0" aria-hidden />
                            {rec.consentedProfessionals.length} bác sĩ
                          </span>
                        </td>
                        <td className="py-3 px-3.5 text-right whitespace-nowrap align-top">
                          <Button
                            type="button"
                            size="xs"
                            variant={selectedRecId === rec.id ? 'primary' : 'outline'}
                            onClick={() => setSelectedRecId(rec.id)}
                          >
                            {selectedRecId === rec.id ? 'Đang mở' : 'Xem'}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {recordings.map((rec) => {
                const isSelected = selectedRecId === rec.id;
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => setSelectedRecId(rec.id)}
                    className={cn(
                      'p-3.5 text-left rounded-xl border transition-colors',
                      isSelected
                        ? 'border-[#86EFAC] bg-[#ECFDF3]'
                        : 'border-[#DCE6DF] bg-white hover:border-[#86EFAC]',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-[#141413] line-clamp-1">{rec.title}</span>
                      <span className="shrink-0 inline-flex items-center gap-1.5 text-[11px] font-medium text-[#6E6D68]">
                        <span
                          className={cn(
                            'size-1.5 rounded-full',
                            rec.status === 'ANALYZED' ? 'bg-[#16A34A]' : 'bg-amber-500',
                          )}
                          aria-hidden
                        />
                        {rec.status === 'ANALYZED' ? 'Bác sĩ đã xem' : 'Chờ bác sĩ xem'}
                      </span>
                    </div>
                    <p className="text-xs text-[#6E6D68] mt-1">
                      {rec.date} · {rec.duration.replace(/\s*\(qEEG Epoch\)/gi, '')} · {rec.consentedProfessionals.length > 0 ? `Đã chia sẻ ${rec.consentedProfessionals.length} bác sĩ` : 'Riêng tư'}
                    </p>
                  </button>
                );
              })}
            </div>
          )}

          {/* Selected Record Grid */}
          <div className="grid gap-4 lg:grid-cols-12 items-start">
            <div className="lg:col-span-8 min-w-0 space-y-3">
              {isProfessional ? (
                <>
                  <BrainWaveformViewer
                    waveforms={previewWaveform}
                    samplingRateHz={parseInt(selectedRec.samplingRate, 10) || 250}
                    isProfessional={true}
                    title={`${selectedRec.patientCode} · [Sóng xem trước minh họa]`}
                    subtitle={`[Sóng xem trước minh họa] · ${selectedRec.channelsCount} kênh · ${selectedRec.samplingRate} · ${selectedRec.montage}`}
                  />

                  <div className="rounded-xl border border-[#DCE6DF] bg-[#F5FAF7] px-4 py-3 text-xs sm:text-sm text-[#262624]">
                    <span className="font-semibold text-[#141413] mr-1.5">Nhận xét:</span>
                    {selectedRec.clinicalNote}
                  </div>
                </>
              ) : (
                <>
                  <Card className="p-5 rounded-2xl border-[#DCE6DF] bg-white space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <h2 className="text-base font-bold text-[#141413]">{selectedRec.title}</h2>
                        <p className="text-xs text-[#6E6D68]">
                          Ghi nhận lúc {selectedRec.date} · Thời lượng {selectedRec.duration.replace(/\s*\(qEEG Epoch\)/gi, '')}
                        </p>
                      </div>
                      <Link
                        to={`/consultations?datasetId=${encodeURIComponent(selectedRec.id)}&ask=1`}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white transition-colors shrink-0"
                      >
                        <Stethoscope className="size-3.5" aria-hidden />
                        <span>Gửi hỏi Bác sĩ về bản ghi này</span>
                      </Link>
                    </div>

                    <div className="rounded-xl border border-[#DCE6DF] bg-[#F5FAF7] px-4 py-3 text-xs sm:text-sm text-[#262624]">
                      <span className="font-semibold text-[#141413] mr-1.5">Ghi chú &amp; Nhận xét:</span>
                      {selectedRec.clinicalNote}
                    </div>
                  </Card>

                  <details className="group rounded-2xl border border-[#DCE6DF] bg-white overflow-hidden">
                    <summary className="list-none cursor-pointer px-4 py-3 flex items-center justify-between gap-2 hover:bg-[#F5FAF7] transition-colors text-xs font-semibold text-[#141413]">
                      <span className="inline-flex items-center gap-2">
                        <Activity className="size-4 text-[#15803D]" aria-hidden />
                        <span>Xem hình ảnh sóng não minh họa (không bắt buộc)</span>
                      </span>
                      <ChevronDown className="size-4 text-[#6E6D68] transition-transform group-open:rotate-180" aria-hidden />
                    </summary>
                    <div className="border-t border-[#DCE6DF] p-3.5 bg-[#FAFDFB]">
                      <BrainWaveformViewer
                        waveforms={previewWaveform}
                        samplingRateHz={parseInt(selectedRec.samplingRate, 10) || 250}
                        isProfessional={false}
                        hideInternalHeader={true}
                        title={selectedRec.title}
                        subtitle="Hình ảnh tham khảo — bác sĩ sẽ xem dữ liệu gốc chi tiết"
                      />
                    </div>
                  </details>
                </>
              )}

              {isProfessional && (
                <details className="rounded-xl border border-[#DCE6DF] bg-white">
                  <summary className="cursor-pointer px-4 py-2.5 text-xs font-semibold text-[#141413]">
                    Thông tin đạo trình &amp; trở kháng ({selectedRec.channelsCount} kênh · {selectedRec.montage}) ▾
                  </summary>
                  <div
                    tabIndex={0}
                    role="region"
                    aria-label="Bảng thông tin đạo trình và trạng thái trở kháng"
                    className="overflow-x-auto border-t border-[#DCE6DF] focus-visible:outline-2 focus-visible:outline-[#16A34A]"
                  >
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#DCE6DF] bg-[#F5FAF7] text-[11px] font-semibold uppercase tracking-wider text-[#6E6D68]">
                          <th className="py-2 px-3">Đạo trình</th>
                          <th className="py-2 px-3">Vùng giải phẫu</th>
                          <th className="py-2 px-3">Trở kháng</th>
                          <th className="py-2 px-3">Trạng thái dữ liệu</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DCE6DF]">
                        {EEG_CHANNELS.map((ch) => (
                          <tr key={ch.name} className="hover:bg-[#F5FAF7]">
                            <td className="py-2 px-3 font-mono font-semibold text-[#141413]">{ch.name}</td>
                            <td className="py-2 px-3 text-[#575652]">{ch.region}</td>
                            <td className="py-2 px-3 text-[#6E6D68]">{ch.impedance}</td>
                            <td className="py-2 px-3 text-[#575652]">{ch.measurementStatus}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
            </div>

            {/* Right Sidebar: Single Consent & Info Card + Collapsed PSD & History */}
            <div className="lg:col-span-4 min-w-0 space-y-3">
              <Card className="p-4 border-[#DCE6DF] space-y-3">
                <div className="text-xs text-[#6E6D68] flex flex-wrap gap-x-2.5 gap-y-1 border-b border-[#DCE6DF] pb-2.5">
                  <span>{selectedRec.duration}</span>
                  {isProfessional ? (
                    <>
                      <span>·</span>
                      <span className="font-mono">{selectedRec.samplingRate}</span>
                      <span>·</span>
                      <span className="font-mono">@{selectedRec.ownerUsername}</span>
                    </>
                  ) : (
                    <>
                      <span>·</span>
                      <span>{selectedRec.date}</span>
                    </>
                  )}
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[#141413]">
                    Bác sĩ được xem ({selectedRec.consentedProfessionals.length})
                  </h3>

                  {selectedRec.consentedProfessionals.length === 0 ? (
                    <p className="text-xs text-[#6E6D68]">Chưa chia sẻ (Riêng tư)</p>
                  ) : (
                    <div className="space-y-1.5">
                      {selectedRec.consentedProfessionals.map((prof) => (
                        <div
                          key={prof.username}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[#DCE6DF] bg-[#F5FAF7] px-2.5 py-1.5 text-xs"
                        >
                          <span className="font-medium text-[#141413] truncate">{prof.displayName}</span>
                          {isOwnerOfSelected && (
                            <button
                              type="button"
                              disabled={consentBusy}
                              onClick={() => handleRevokeConsent(prof.username)}
                              className="inline-flex items-center gap-1 shrink-0 rounded border border-[#DCE6DF] bg-white px-2 py-0.5 text-[11px] font-medium text-[#575652] hover:text-red-700 hover:border-red-200 transition-colors"
                            >
                              <UserX className="size-3" aria-hidden />
                              <span>Thu hồi</span>
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {isOwnerOfSelected && (
                  <div className="pt-2 border-t border-[#DCE6DF] space-y-2">
                    <div className="flex items-center gap-1.5">
                      <div className="flex-1 min-w-0">
                        <Input
                          id="consent-target-username"
                          value={consentTargetUsername}
                          onChange={(e) => setConsentTargetUsername(e.target.value)}
                          placeholder={
                            isProfessional
                              ? 'Username bác sĩ...'
                              : 'Nhập tài khoản bác sĩ (vd: dr_minh)...'
                          }
                          className="bg-white text-xs h-8"
                        />
                      </div>
                      <Button
                        type="button"
                        size="xs"
                        variant="primary"
                        loading={consentBusy}
                        onClick={() => handleGrantConsent(consentTargetUsername)}
                        className="h-8 px-3 whitespace-nowrap shrink-0"
                      >
                        Chia sẻ
                      </Button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      {(
                        [
                          { uname: 'dr_minh', label: isProfessional ? '+dr_minh' : '+ BS. Nguyễn Văn Minh' },
                          { uname: 'prof_lan', label: isProfessional ? '+prof_lan' : '+ PGS. Trần Mai Lan' },
                          { uname: 'bs_noitru_khang', label: isProfessional ? '+bs_noitru_khang' : '+ BS. Lê Minh Khang' },
                        ] as const
                      ).map((doc) => (
                        <button
                          key={doc.uname}
                          type="button"
                          onClick={() => handleGrantConsent(doc.uname)}
                          disabled={consentBusy}
                          className="rounded-md bg-[#EFF6F1] border border-[#DCE6DF] px-2 py-0.5 font-medium text-[#374151] hover:text-[#15803D] hover:bg-[#E2EFE6] transition-colors cursor-pointer"
                        >
                          {doc.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </Card>

              <details className="rounded-xl border border-[#DCE6DF] bg-white">
                <summary className="list-none cursor-pointer px-4 py-2.5 text-xs font-medium text-[#575652] hover:text-[#141413] flex items-center justify-between">
                  <span>
                    {isProfessional
                      ? `Phổ tần số & Lịch sử truy cập (${selectedRec.accessHistory.length})`
                      : `Lịch sử chia sẻ với bác sĩ (${selectedRec.accessHistory.length})`}
                  </span>
                  <span aria-hidden>▾</span>
                </summary>
                <div className="px-4 pb-4 pt-2 border-t border-[#DCE6DF] space-y-4">
                  {isProfessional && (
                    <div className="rounded-lg border border-[#DCE6DF] bg-[#F5FAF7] p-3 text-xs text-[#575652] space-y-2">
                      <p className="font-medium text-[#262624]">
                        Chưa có dữ liệu phổ lưu trữ — Mở trên Trạm qEEG để phân tích
                      </p>
                      <button
                        type="button"
                        onClick={() => switchTab('qeeg')}
                        className="inline-flex items-center gap-1 rounded-md border border-[#DCE6DF] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#15803D] hover:bg-[#ECFDF3] transition-colors"
                      >
                        Mở Trạm qEEG để phân tích phổ →
                      </button>
                    </div>
                  )}

                  <div className={cn('space-y-1.5', isProfessional && 'border-t border-[#DCE6DF] pt-3')}>
                    {selectedRec.accessHistory.map((entry) => (
                      <div
                        key={entry.id}
                        className="rounded-lg border border-[#DCE6DF] bg-[#F5FAF7] px-2.5 py-1.5 text-[11px] space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#141413]">
                            {formatEegAccessAction(entry.action)}
                          </span>
                          <span className="font-mono text-[10px] text-[#6E6D68] tabular-nums">
                            {new Date(entry.timestamp).toLocaleString('vi-VN')}
                          </span>
                        </div>
                        <p className="text-[#575652]">{entry.note}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </details>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Live Hardware Devices & Node-RED Center */}
      {activeTab === 'device' && (
        <HardwareDevicePanel isProfessional={isProfessional} />
      )}

      {/* TAB 4: Data Bank Marketplace (Professional only) */}
      {isProfessional && activeTab === 'databank' && (
        <DataBankMarketplacePanel isProfessional={isProfessional} />
      )}

      {/* TAB 5: Neural Network Training DB (Professional only) */}
      {isProfessional && activeTab === 'neural-db' && (
        <NeuralDatabasePanel isProfessional={isProfessional} />
      )}
      </ErrorBoundary>
    </div>
  );
}
