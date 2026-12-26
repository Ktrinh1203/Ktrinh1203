import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { conflict, notFound } from '../../lib/errors.js';
import type {
  ConsentedProfessionalEntry,
  CreateEegDatasetRepoInput,
  EegAccessHistoryEntry,
  EegDatasetRecord,
  GrantEegConsentRepoInput,
  IEegDatasetRepository,
  RecordEegAccessRepoInput,
  RevokeEegConsentRepoInput,
} from './eeg-dataset.repository.js';

const MAX_ACCESS_HISTORY_ENTRIES = 100;

function defaultEegStateFilePath(): string {
  const stateDir = fs.existsSync(path.resolve('server/src'))
    ? path.resolve('server/storage/state')
    : path.resolve('storage/state');
  return path.join(stateDir, 'eeg_datasets.json');
}

function capAccessHistory(dataset: EegDatasetRecord): void {
  if (dataset.accessHistory.length > MAX_ACCESS_HISTORY_ENTRIES) {
    dataset.accessHistory.length = MAX_ACCESS_HISTORY_ENTRIES;
  }
}

function appendAccessHistory(dataset: EegDatasetRecord, entry: EegAccessHistoryEntry): void {
  dataset.accessHistory.unshift(entry);
  capAccessHistory(dataset);
}

function cloneDatasetRecord(rec: EegDatasetRecord): EegDatasetRecord {
  return {
    ...rec,
    consentedProfessionals: rec.consentedProfessionals.map((c) => ({ ...c })),
    accessHistory: rec.accessHistory.map((h) => ({ ...h })),
  };
}

function buildDefaultDatasets(): EegDatasetRecord[] {
  return [
    {
      id: 'rec-01',
      ownerId: 'seed-owner-hoa',
      ownerUsername: 'hoa_health',
      patientCode: 'BN-****84 (Ẩn danh)',
      title: 'Ghi điện não đồ bề mặt: Thử nghiệm kích thích vận động tinh tay phải (Motor Imagery)',
      date: '04/11/2026 09:15',
      duration: '18 phút 42 giây',
      samplingRate: '250 Hz',
      channelsCount: 8,
      montage: 'Hệ thống quốc tế 10-20 (C3, C4, Cz, Fz, Pz, F3, F4, Oz)',
      filter: 'Dải thông 0.5 - 70 Hz · Bộ lọc khuyết 50 Hz Notch',
      status: 'ANALYZED',
      clinicalNote:
        'Phát hiện sự giảm đồng bộ liên quan đến sự kiện (ERD) rõ rệt tại đạo trình C3 trong dải sóng Mu (8-12 Hz) và Beta (18-24 Hz) khi bệnh nhân tưởng tượng nắm bàn tay phải.',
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
      title: 'Đánh giá hoạt động điện não giấc ngủ ban đêm & Động kinh thùy thái dương',
      date: '31/10/2026 22:40',
      duration: '45 phút',
      samplingRate: '500 Hz',
      channelsCount: 16,
      montage: 'Hệ thống quốc tế 10-20 chuẩn lưỡng cực',
      filter: '0.1 - 100 Hz · Notch 50 Hz',
      status: 'REVIEW_PENDING',
      clinicalNote:
        'Xuất hiện rải rác phức hợp nhọn - sóng chậm đồng thì vùng thái dương - đỉnh bán cầu trái trong pha ngủ sâu N3.',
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
          note: 'Cấp quyền riêng cho BS. Nguyễn Văn Minh hội chẩn giấc ngủ N3',
        },
      ],
    },
    {
      id: 'rec-03',
      ownerId: 'seed-owner-tuan',
      ownerUsername: 'tuan_bme',
      patientCode: 'BN-****12 (Ẩn danh)',
      title: 'Tập dữ liệu EEG thô: Giao diện Não - Máy tính (BCI P300 Speller Trial)',
      date: '28/10/2026 14:20',
      duration: '12 phút 10 giây',
      samplingRate: '250 Hz',
      channelsCount: 8,
      montage: 'Fz, Cz, P3, Pz, P4, Oz, O1, O2',
      filter: '0.5 - 30 Hz',
      status: 'RAW_RECORDING',
      clinicalNote:
        'Sóng dương P300 xuất hiện biên độ đỉnh ~12 µV sau kích thích thị giác 320ms tại điện cực Pz.',
      consentedProfessionals: [
        {
          userId: 'seed-prof-lan',
          username: 'prof_lan',
          displayName: 'PGS. TS. Trần Mai Lan',
          title: 'Phó Giáo sư, Trưởng phòng thí nghiệm BCI',
          specialty: 'Khoa học thần kinh tính toán',
          grantedAt: '2026-10-28T14:25:00.000Z',
        },
      ],
      accessHistory: [
        {
          id: 'hist-04',
          action: 'CONSENT_GRANTED',
          actorUsername: 'tuan_bme',
          actorDisplayName: 'Lê Quốc Tuấn',
          targetProfessional: 'PGS. TS. Trần Mai Lan (@prof_lan)',
          timestamp: '2026-10-28T14:25:00.000Z',
          note: 'Chia sẻ tập dữ liệu thử nghiệm P300 cho giảng viên hướng dẫn',
        },
      ],
    },
  ];
}

function validateDatasetRecordStructure(raw: unknown): { ok: true; record: EegDatasetRecord } | { ok: false; id?: string; reason: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, reason: 'record_not_object' };
  }
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id : undefined;

  if (typeof obj.id !== 'string' || obj.id.trim() === '') {
    return { ok: false, id, reason: 'missing_or_invalid_id' };
  }
  if (typeof obj.ownerId !== 'string' || obj.ownerId.trim() === '') {
    return { ok: false, id, reason: 'missing_or_invalid_ownerId' };
  }
  if (typeof obj.ownerUsername !== 'string' || obj.ownerUsername.trim() === '') {
    return { ok: false, id, reason: 'missing_or_invalid_ownerUsername' };
  }
  if (typeof obj.title !== 'string' || obj.title.trim() === '') {
    return { ok: false, id, reason: 'missing_or_invalid_title' };
  }
  if (
    typeof obj.channelsCount !== 'number' ||
    !Number.isFinite(obj.channelsCount) ||
    obj.channelsCount <= 0
  ) {
    return { ok: false, id, reason: 'invalid_channelsCount' };
  }
  if (!Array.isArray(obj.consentedProfessionals)) {
    return { ok: false, id, reason: 'consentedProfessionals_not_array' };
  }
  if (!Array.isArray(obj.accessHistory)) {
    return { ok: false, id, reason: 'accessHistory_not_array' };
  }

  const record = cloneDatasetRecord(obj as unknown as EegDatasetRecord);
  capAccessHistory(record);
  return { ok: true, record };
}

export interface JsonEegDatasetRepositoryOptions {
  stateFilePath?: string;
  persistenceEnabled?: boolean;
  throwOnPersistError?: boolean;
  onMalformedRecord?: (info: { index: number; id?: string; reason: string }) => void;
}

export class JsonEegDatasetRepository implements IEegDatasetRepository {
  readonly adapterName = 'json';
  private readonly stateFilePath: string;
  private readonly persistenceEnabled: boolean;
  private readonly throwOnPersistError: boolean;
  private readonly onMalformedRecord?: (info: {
    index: number;
    id?: string;
    reason: string;
  }) => void;
  private readonly store = new Map<string, EegDatasetRecord>();
  private seeded = false;
  private persistQueue: Promise<void> = Promise.resolve();

  constructor(options: JsonEegDatasetRepositoryOptions = {}) {
    this.stateFilePath = options.stateFilePath ?? defaultEegStateFilePath();
    this.persistenceEnabled =
      options.persistenceEnabled ?? process.env.NODE_ENV !== 'test';
    this.throwOnPersistError = options.throwOnPersistError ?? false;
    this.onMalformedRecord = options.onMalformedRecord;

    if (this.persistenceEnabled) {
      this.ensureSeeded();
    }
  }

  private emitMalformedWarning(info: { index: number; id?: string; reason: string }): void {
    if (this.onMalformedRecord) {
      this.onMalformedRecord(info);
    }
    console.warn(
      JSON.stringify({
        event: 'json_eeg_repo_malformed_record',
        index: info.index,
        id: info.id ?? null,
        reason: info.reason,
      }),
    );
  }

  private ensureSeeded(): void {
    if (this.seeded) return;

    let loadedFromDisk = false;
    if (this.persistenceEnabled && fs.existsSync(this.stateFilePath)) {
      try {
        const raw = fs.readFileSync(this.stateFilePath, 'utf8');
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) {
          this.emitMalformedWarning({ index: -1, reason: 'root_not_array' });
        } else if (parsed.length > 0) {
          for (let i = 0; i < parsed.length; i++) {
            const checked = validateDatasetRecordStructure(parsed[i]);
            if (checked.ok) {
              this.store.set(checked.record.id, checked.record);
            } else {
              this.emitMalformedWarning({
                index: i,
                id: checked.id,
                reason: checked.reason,
              });
            }
          }
          loadedFromDisk = this.store.size > 0;
        }
      } catch (err) {
        this.store.clear();
        const reason = err instanceof Error ? err.message : 'json_parse_failed';
        this.emitMalformedWarning({ index: -1, reason });
      }
    }

    if (!loadedFromDisk) {
      for (const rec of buildDefaultDatasets()) {
        const cloned = cloneDatasetRecord(rec);
        capAccessHistory(cloned);
        this.store.set(cloned.id, cloned);
      }
      if (this.persistenceEnabled) {
        this.writeSnapshotSyncBestEffort();
      }
    }

    this.seeded = true;
  }

  private writeSnapshotSyncBestEffort(): void {
    const tempFile = `${this.stateFilePath}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
    try {
      fs.mkdirSync(path.dirname(this.stateFilePath), { recursive: true });
      const payload = JSON.stringify(Array.from(this.store.values()), null, 2);
      fs.writeFileSync(tempFile, payload, 'utf8');
      fs.renameSync(tempFile, this.stateFilePath);
    } catch (err) {
      try {
        if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
      } catch {
        // Ignore temp cleanup failure
      }
      console.error(
        JSON.stringify({
          event: 'json_eeg_repo_persist_failed',
          reason: err instanceof Error ? err.message : 'unknown_error',
        }),
      );
      if (this.throwOnPersistError) {
        throw err;
      }
    }
  }

  private enqueuePersist(strictPersist = false): Promise<void> {
    if (!this.persistenceEnabled) {
      return Promise.resolve();
    }

    const payload = JSON.stringify(
      Array.from(this.store.values()).map(cloneDatasetRecord),
      null,
      2,
    );

    const next = this.persistQueue.then(async () => {
      const tempFile = `${this.stateFilePath}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
      try {
        await fs.promises.mkdir(path.dirname(this.stateFilePath), { recursive: true });
        await fs.promises.writeFile(tempFile, payload, 'utf8');
        await fs.promises.rename(tempFile, this.stateFilePath);
      } catch (err) {
        try {
          if (fs.existsSync(tempFile)) {
            await fs.promises.unlink(tempFile);
          }
        } catch {
          // Ignore temp cleanup failure
        }
        console.error(
          JSON.stringify({
            event: 'json_eeg_repo_persist_failed',
            reason: err instanceof Error ? err.message : 'unknown_error',
          }),
        );
        if (strictPersist || this.throwOnPersistError) {
          throw err;
        }
      }
    });

    this.persistQueue = next.catch(() => undefined);
    return next;
  }

  resetForTesting(): void {
    this.store.clear();
    for (const rec of buildDefaultDatasets()) {
      const cloned = cloneDatasetRecord(rec);
      capAccessHistory(cloned);
      this.store.set(cloned.id, cloned);
    }
    this.seeded = true;
    if (this.persistenceEnabled) {
      this.writeSnapshotSyncBestEffort();
    }
  }

  async listByOwner(owner: { id: string; username: string }): Promise<EegDatasetRecord[]> {
    this.ensureSeeded();
    return Array.from(this.store.values())
      .filter((d) => d.ownerId === owner.id || d.ownerUsername === owner.username)
      .map(cloneDatasetRecord);
  }

  async listAccessibleByProfessional(professional: {
    id: string;
    username: string;
  }): Promise<EegDatasetRecord[]> {
    this.ensureSeeded();
    return Array.from(this.store.values())
      .filter((d) => {
        const isOwner =
          d.ownerId === professional.id || d.ownerUsername === professional.username;
        const hasConsent = d.consentedProfessionals.some(
          (c) => c.userId === professional.id || c.username === professional.username,
        );
        return isOwner || hasConsent;
      })
      .map(cloneDatasetRecord);
  }

  async findById(datasetId: string): Promise<EegDatasetRecord | null> {
    this.ensureSeeded();
    const found = this.store.get(datasetId);
    return found ? cloneDatasetRecord(found) : null;
  }

  async create(input: CreateEegDatasetRepoInput): Promise<EegDatasetRecord> {
    this.ensureSeeded();
    if (this.store.has(input.id)) {
      throw conflict('Mã bản ghi EEG đã tồn tại.', 'DATASET_ID_ALREADY_EXISTS');
    }

    const record: EegDatasetRecord = {
      id: input.id,
      ownerId: input.owner.id,
      ownerUsername: input.owner.username,
      patientCode: input.patientCode,
      title: input.title,
      date: input.date,
      duration: input.duration,
      samplingRate: input.samplingRate,
      channelsCount: input.channelsCount,
      montage: input.montage,
      filter: input.filter,
      status: input.status,
      clinicalNote: input.clinicalNote,
      consentedProfessionals: [],
      accessHistory: [
        {
          id: `hist-${randomUUID().slice(0, 8)}`,
          action: 'DATASET_REGISTERED',
          actorUsername: input.owner.username,
          actorDisplayName: input.owner.displayName,
          timestamp: input.registeredAt.toISOString(),
          note: input.registrationNote,
        },
      ],
    };

    this.store.set(record.id, record);
    try {
      await this.enqueuePersist(input.strictPersist === true);
    } catch (err) {
      this.store.delete(record.id);
      throw err;
    }
    return cloneDatasetRecord(record);
  }

  async removeUnreferencedForCompensation(input: {
    datasetId: string;
    ownerId: string;
  }): Promise<boolean> {
    this.ensureSeeded();
    const record = this.store.get(input.datasetId);
    if (!record) {
      return false;
    }
    if (record.ownerId !== input.ownerId || record.consentedProfessionals.length > 0) {
      return false;
    }

    this.store.delete(input.datasetId);
    if (this.persistenceEnabled) {
      try {
        await this.enqueuePersist(true);
      } catch (err) {
        this.store.set(input.datasetId, record);
        throw err;
      }
    }
    return true;
  }

  async recordProfessionalAccess(input: RecordEegAccessRepoInput): Promise<EegDatasetRecord> {
    this.ensureSeeded();
    const dataset = this.store.get(input.datasetId);
    if (!dataset) {
      throw notFound('Bản ghi EEG không tồn tại');
    }

    appendAccessHistory(dataset, {
      id: `hist-${randomUUID().slice(0, 8)}`,
      action: 'DATASET_ACCESSED',
      actorUsername: input.actor.username,
      actorDisplayName: input.actor.displayName,
      timestamp: input.occurredAt.toISOString(),
      note: input.note,
    });
    await this.enqueuePersist();
    return cloneDatasetRecord(dataset);
  }

  async grantConsent(input: GrantEegConsentRepoInput): Promise<EegDatasetRecord> {
    this.ensureSeeded();
    const dataset = this.store.get(input.datasetId);
    if (!dataset) {
      throw notFound('Bản ghi EEG không tồn tại');
    }

    const alreadyConsented = dataset.consentedProfessionals.some(
      (c) => c.userId === input.grantee.id || c.username === input.grantee.username,
    );

    if (!alreadyConsented) {
      const entry: ConsentedProfessionalEntry = {
        userId: input.grantee.id,
        username: input.grantee.username,
        displayName: input.grantee.displayName,
        title: input.grantee.title,
        specialty: input.grantee.specialty,
        grantedAt: input.grantedAt.toISOString(),
      };
      dataset.consentedProfessionals.push(entry);

      appendAccessHistory(dataset, {
        id: `hist-${randomUUID().slice(0, 8)}`,
        action: 'CONSENT_GRANTED',
        actorUsername: input.actor.username,
        actorDisplayName: input.actor.displayName,
        targetProfessional: `${input.grantee.displayName} (@${input.grantee.username})`,
        timestamp: input.grantedAt.toISOString(),
        note: input.note,
      });
      await this.enqueuePersist();
    }

    return cloneDatasetRecord(dataset);
  }

  async revokeConsent(input: RevokeEegConsentRepoInput): Promise<EegDatasetRecord> {
    this.ensureSeeded();
    const dataset = this.store.get(input.datasetId);
    if (!dataset) {
      throw notFound('Bản ghi EEG không tồn tại');
    }

    const targetLower = input.professionalIdOrUsername.toLowerCase();
    const beforeCount = dataset.consentedProfessionals.length;
    const removedTarget = dataset.consentedProfessionals.find(
      (c) =>
        c.userId === input.professionalIdOrUsername ||
        c.username.toLowerCase() === targetLower,
    );

    dataset.consentedProfessionals = dataset.consentedProfessionals.filter(
      (c) =>
        c.userId !== input.professionalIdOrUsername &&
        c.username.toLowerCase() !== targetLower,
    );

    if (dataset.consentedProfessionals.length < beforeCount && removedTarget) {
      appendAccessHistory(dataset, {
        id: `hist-${randomUUID().slice(0, 8)}`,
        action: 'CONSENT_REVOKED',
        actorUsername: input.actor.username,
        actorDisplayName: input.actor.displayName,
        targetProfessional: `${removedTarget.displayName} (@${removedTarget.username})`,
        timestamp: input.revokedAt.toISOString(),
        note: input.note,
      });
      await this.enqueuePersist();
    }

    return cloneDatasetRecord(dataset);
  }
}
