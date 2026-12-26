import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { notFound } from '../../lib/errors.js';
import type {
  CommunityCategory,
  CommunityDomainRecord,
  ICommunityRepository,
} from './community.repository.js';

interface StoredCommunityRecord {
  id: string;
  code: string;
  name: string;
  description: string;
  category: CommunityCategory;
  specialtyLabel: string;
  baseMembersCount: number;
  discussionsCount: number;
  activeProtocolsCount: number;
  isVerifiedOnly: boolean;
  leadInstitution: string;
  memberUsernames: string[];
  memberUserIds: string[];
}

const VALID_CATEGORIES = new Set<string>(['clinical', 'research', 'patient', 'general']);

function defaultCommunitiesStateFilePath(): string {
  const stateDir = fs.existsSync(path.resolve('server/src'))
    ? path.resolve('server/storage/state')
    : path.resolve('storage/state');
  return path.join(stateDir, 'communities.json');
}

function computeDynamicMembersCount(memberUsernames: string[], memberUserIds: string[]): number {
  return new Set<string>([...memberUsernames, ...memberUserIds]).size;
}

function toDomainRecord(rec: StoredCommunityRecord): CommunityDomainRecord {
  const memberUsernames = [...rec.memberUsernames];
  const memberUserIds = [...rec.memberUserIds];
  return {
    id: rec.id,
    code: rec.code,
    name: rec.name,
    description: rec.description,
    category: rec.category,
    specialtyLabel: rec.specialtyLabel,
    baseMembersCount: rec.baseMembersCount,
    discussionsCount: rec.discussionsCount,
    activeProtocolsCount: rec.activeProtocolsCount,
    isVerifiedOnly: rec.isVerifiedOnly,
    leadInstitution: rec.leadInstitution,
    memberUsernames,
    memberUserIds,
    dynamicMembersCount: computeDynamicMembersCount(memberUsernames, memberUserIds),
  };
}

function cloneStoredRecord(rec: StoredCommunityRecord): StoredCommunityRecord {
  return {
    ...rec,
    memberUsernames: [...rec.memberUsernames],
    memberUserIds: [...rec.memberUserIds],
  };
}

function buildDefaultCommunities(): StoredCommunityRecord[] {
  return [
    {
      id: 'comm-01',
      code: 'BRD-NEURO-01',
      name: 'Hội Thần kinh học Lâm sàng & Đọc Bản đồ Não',
      description:
        'Diễn đàn hội chẩn ca bệnh thần kinh phức tạp, phân tích Video-EEG đa đạo trình và cập nhật phác đồ điều trị động kinh kháng thuốc.',
      category: 'clinical',
      specialtyLabel: 'Thần kinh Lâm sàng · Video-EEG',
      baseMembersCount: 410,
      discussionsCount: 185,
      activeProtocolsCount: 6,
      isVerifiedOnly: true,
      leadInstitution: 'BV Bạch Mai & ĐH Y Hà Nội',
      memberUsernames: ['dr_minh', 'prof_lan'],
      memberUserIds: [],
    },
    {
      id: 'comm-02',
      code: 'LAB-BCI-02',
      name: 'BCI & Neural Signal Processing Consortium',
      description:
        'Nhóm nghiên cứu liên viện tập trung giải mã tín hiệu điện não đồ (ERD/ERS, P300, SSVEP), lọc nhiễu ICA và mô hình hóa giao diện não - máy tính.',
      category: 'research',
      specialtyLabel: 'Kỹ thuật Y sinh · DSP / BCI',
      baseMembersCount: 288,
      discussionsCount: 94,
      activeProtocolsCount: 9,
      isVerifiedOnly: true,
      leadInstitution: 'Phòng thí nghiệm Trọng điểm BCI & AI',
      memberUsernames: ['prof_lan'],
      memberUserIds: [],
    },
    {
      id: 'comm-03',
      code: 'BRD-PNES-03',
      name: 'Hội đồng Thẩm định Ca Co giật & Tâm thần kinh (PNES vs Epilepsy)',
      description:
        'Chuyên trang thảo luận phân biệt cơn co giật nguồn gốc tâm lý (PNES) và động kinh thực tổn, hạn chế lạm dụng thuốc chống động kinh.',
      category: 'clinical',
      specialtyLabel: 'Tâm thần kinh · Chẩn đoán Phân biệt',
      baseMembersCount: 178,
      discussionsCount: 62,
      activeProtocolsCount: 4,
      isVerifiedOnly: true,
      leadInstitution: 'BV Chợ Rẫy & BV Đại học Y Dược',
      memberUsernames: [],
      memberUserIds: [],
    },
    {
      id: 'comm-04',
      code: 'COM-CARE-04',
      name: 'Đồng hành cùng Bệnh nhân Động kinh & Người nhà',
      description:
        'Không gian chia sẻ kinh nghiệm sống khỏe, tuân thủ dùng thuốc, phòng ngừa chấn thương khi co giật và hỗ trợ tâm lý từ cộng đồng.',
      category: 'patient',
      specialtyLabel: 'Chăm sóc & Hỗ trợ Người bệnh',
      baseMembersCount: 1238,
      discussionsCount: 420,
      activeProtocolsCount: 2,
      isVerifiedOnly: false,
      leadInstitution: 'Mạng lưới Hỗ trợ Bệnh nhân NeuroLink',
      memberUsernames: ['hoa_health', 'dr_minh'],
      memberUserIds: [],
    },
    {
      id: 'comm-05',
      code: 'COM-SLEEP-05',
      name: 'Tối ưu Giấc ngủ & Nhịp Sóng Não Tự nhiên',
      description:
        'Cộng đồng trao đổi kiến thức khoa học dễ hiểu về cải thiện pha ngủ sâu N3, giảm mất ngủ kinh niên và tăng cường sự tỉnh táo ban ngày.',
      category: 'general',
      specialtyLabel: 'Giấc ngủ & Sức khỏe Thường thức',
      baseMembersCount: 890,
      discussionsCount: 230,
      activeProtocolsCount: 3,
      isVerifiedOnly: false,
      leadInstitution: 'Chuyên mục Sức khỏe Giấc ngủ',
      memberUsernames: [],
      memberUserIds: [],
    },
    {
      id: 'comm-06',
      code: 'COM-BRAIN-06',
      name: 'Khám phá Não bộ & Sóng não cho Người mới bắt đầu',
      description:
        'Dành cho người yêu thích khoa học thần kinh, tìm hiểu nguyên lý đo điện não bề mặt và cách đọc các chỉ số sóng Alpha, Beta, Theta.',
      category: 'general',
      specialtyLabel: 'Khoa học Thần kinh Phổ thông',
      baseMembersCount: 649,
      discussionsCount: 115,
      activeProtocolsCount: 1,
      isVerifiedOnly: false,
      leadInstitution: 'Cộng đồng Khoa học Mở NeuroLink',
      memberUsernames: ['tuan_bme'],
      memberUserIds: [],
    },
  ];
}

function validateCommunityRecordStructure(
  raw: unknown,
): { ok: true; record: StoredCommunityRecord } | { ok: false; id?: string; reason: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, reason: 'record_not_object' };
  }
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id : undefined;

  if (typeof obj.id !== 'string' || obj.id.trim() === '') {
    return { ok: false, id, reason: 'missing_or_invalid_id' };
  }
  if (typeof obj.code !== 'string' || obj.code.trim() === '') {
    return { ok: false, id, reason: 'missing_or_invalid_code' };
  }
  if (typeof obj.name !== 'string' || obj.name.trim() === '') {
    return { ok: false, id, reason: 'missing_or_invalid_name' };
  }
  if (typeof obj.category !== 'string' || !VALID_CATEGORIES.has(obj.category)) {
    return { ok: false, id, reason: 'invalid_category' };
  }
  if (typeof obj.baseMembersCount !== 'number' || !Number.isFinite(obj.baseMembersCount)) {
    return { ok: false, id, reason: 'invalid_baseMembersCount' };
  }

  return {
    ok: true,
    record: {
      id: obj.id,
      code: obj.code,
      name: obj.name,
      description: typeof obj.description === 'string' ? obj.description : '',
      category: obj.category as CommunityCategory,
      specialtyLabel: typeof obj.specialtyLabel === 'string' ? obj.specialtyLabel : '',
      baseMembersCount: obj.baseMembersCount,
      discussionsCount:
        typeof obj.discussionsCount === 'number' && Number.isFinite(obj.discussionsCount)
          ? obj.discussionsCount
          : 0,
      activeProtocolsCount:
        typeof obj.activeProtocolsCount === 'number' && Number.isFinite(obj.activeProtocolsCount)
          ? obj.activeProtocolsCount
          : 0,
      isVerifiedOnly: Boolean(obj.isVerifiedOnly),
      leadInstitution: typeof obj.leadInstitution === 'string' ? obj.leadInstitution : '',
      memberUsernames: Array.isArray(obj.memberUsernames)
        ? obj.memberUsernames.filter((x): x is string => typeof x === 'string')
        : [],
      memberUserIds: Array.isArray(obj.memberUserIds)
        ? obj.memberUserIds.filter((x): x is string => typeof x === 'string')
        : [],
    },
  };
}

export interface JsonCommunityRepositoryOptions {
  stateFilePath?: string;
  persistenceEnabled?: boolean;
  throwOnPersistError?: boolean;
  onMalformedRecord?: (info: { index: number; id?: string; reason: string }) => void;
}

export class JsonCommunityRepository implements ICommunityRepository {
  readonly adapterName = 'json';
  private readonly stateFilePath: string;
  private readonly persistenceEnabled: boolean;
  private readonly throwOnPersistError: boolean;
  private readonly onMalformedRecord?: (info: {
    index: number;
    id?: string;
    reason: string;
  }) => void;
  private readonly store = new Map<string, StoredCommunityRecord>();
  private seeded = false;
  private persistQueue: Promise<void> = Promise.resolve();

  constructor(options: JsonCommunityRepositoryOptions = {}) {
    this.stateFilePath = options.stateFilePath ?? defaultCommunitiesStateFilePath();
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
        event: 'json_community_repo_malformed_record',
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
            const checked = validateCommunityRecordStructure(parsed[i]);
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
      for (const rec of buildDefaultCommunities()) {
        this.store.set(rec.id, cloneStoredRecord(rec));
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
          event: 'json_community_repo_persist_failed',
          reason: err instanceof Error ? err.message : 'unknown_error',
        }),
      );
      if (this.throwOnPersistError) {
        throw err;
      }
    }
  }

  private enqueuePersist(): Promise<void> {
    if (!this.persistenceEnabled) {
      return Promise.resolve();
    }

    const payload = JSON.stringify(
      Array.from(this.store.values()).map(cloneStoredRecord),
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
            event: 'json_community_repo_persist_failed',
            reason: err instanceof Error ? err.message : 'unknown_error',
          }),
        );
        if (this.throwOnPersistError) {
          throw err;
        }
      }
    });

    this.persistQueue = next.catch(() => undefined);
    return next;
  }

  resetForTesting(): void {
    this.store.clear();
    for (const rec of buildDefaultCommunities()) {
      this.store.set(rec.id, cloneStoredRecord(rec));
    }
    this.seeded = true;
    if (this.persistenceEnabled) {
      this.writeSnapshotSyncBestEffort();
    }
  }

  async listAll(query?: { category?: string; q?: string }): Promise<CommunityDomainRecord[]> {
    this.ensureSeeded();
    let items = Array.from(this.store.values()).map(toDomainRecord);

    if (query?.category && query.category !== 'all') {
      items = items.filter((c) => c.category === query.category);
    }

    if (query?.q?.trim()) {
      const q = query.q.trim().toLowerCase();
      items = items.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.description.toLowerCase().includes(q) ||
          c.specialtyLabel.toLowerCase().includes(q) ||
          c.code.toLowerCase().includes(q),
      );
    }

    return items;
  }

  async findById(communityId: string): Promise<CommunityDomainRecord | null> {
    this.ensureSeeded();
    const rec = this.store.get(communityId);
    return rec ? toDomainRecord(rec) : null;
  }

  async addMember(
    communityId: string,
    user: { id: string; username: string },
  ): Promise<CommunityDomainRecord> {
    this.ensureSeeded();
    const rec = this.store.get(communityId);
    if (!rec) {
      throw notFound('Cộng đồng / Hội đồng không tồn tại');
    }

    const usernames = new Set(rec.memberUsernames);
    const userIds = new Set(rec.memberUserIds);
    usernames.add(user.username.toLowerCase());
    userIds.delete(user.id);

    rec.memberUsernames = Array.from(usernames);
    rec.memberUserIds = Array.from(userIds);
    await this.enqueuePersist();

    return toDomainRecord(rec);
  }

  async removeMember(
    communityId: string,
    user: { id: string; username: string },
  ): Promise<CommunityDomainRecord> {
    this.ensureSeeded();
    const rec = this.store.get(communityId);
    if (!rec) {
      throw notFound('Cộng đồng / Hội đồng không tồn tại');
    }

    const usernames = new Set(rec.memberUsernames);
    const userIds = new Set(rec.memberUserIds);
    usernames.delete(user.username.toLowerCase());
    userIds.delete(user.id);

    rec.memberUsernames = Array.from(usernames);
    rec.memberUserIds = Array.from(userIds);
    await this.enqueuePersist();

    return toDomainRecord(rec);
  }
}
