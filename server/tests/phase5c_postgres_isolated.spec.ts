import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma as appPrisma } from '../src/lib/prisma.js';
import * as communitiesService from '../src/modules/communities/communities.service.js';
import * as eegAccessService from '../src/modules/eeg/eeg-access.service.js';
import type { ICommunityRepository } from '../src/modules/state-store/community.repository.js';
import type {
  EegDatasetRecord,
  IEegDatasetRepository,
} from '../src/modules/state-store/eeg-dataset.repository.js';
import { JsonCommunityRepository } from '../src/modules/state-store/json-community.repository.js';
import { JsonEegDatasetRepository } from '../src/modules/state-store/json-eeg-dataset.repository.js';
import { PrismaCommunityRepository } from '../src/modules/state-store/prisma-community.repository.js';
import { PrismaEegDatasetRepository } from '../src/modules/state-store/prisma-eeg-dataset.repository.js';
import {
  ShadowVerificationTelemetry,
  ShadowVerifyingCommunityRepository,
  ShadowVerifyingEegDatasetRepository,
  type ShadowLogEntry,
} from '../src/modules/state-store/shadow-verifier.js';
import {
  REQUIRED_PHASE5A_TABLES,
  resolveStateStoreConfig,
  validateStateStoreStartup,
} from '../src/modules/state-store/state-store.config.js';
import {
  createStateStoreBundle,
  setStateStoreBundleForTesting,
} from '../src/modules/state-store/state-store.registry.js';
import { ORIGIN, toClient } from './helpers.js';

const isolatedUrl = process.env.PHASE5C_ISOLATED_DATABASE_URL?.trim() ?? '';
if (!isolatedUrl) {
  throw new Error(
    'PHASE5C_ISOLATED_DATABASE_URL must be set to run isolated Phase 5C PostgreSQL specs.',
  );
}

const isolatedDbName = new URL(isolatedUrl).pathname.replace(/^\/+/, '').split('/')[0] ?? '';
if (
  !isolatedDbName ||
  isolatedDbName === 'pbl4_web' ||
  isolatedDbName === 'pbl4_web_test'
) {
  throw new Error(
    `FORBIDDEN_ISOLATED_DATABASE: Refusing to run isolated spec against "${isolatedDbName || '<empty>'}"`,
  );
}

const isoPrisma = new PrismaClient({ datasourceUrl: isolatedUrl });
const tempDirs: string[] = [];

function makeTempDir(prefix = 'phase5c-iso-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function truncateIsolatedDatabase() {
  const tables = await isoPrisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;
  const list = tables.map((t) => `"public"."${t.tablename}"`).join(', ');
  await isoPrisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} CASCADE`);
}

let userCounter = 0;

async function createIsolatedUser(overrides: {
  username: string;
  displayName: string;
  verifiedTitle?: string;
  verifiedSpecialty?: string;
  professionalType?: 'HEALTHCARE_PROFESSIONAL' | 'RESEARCHER';
}) {
  userCounter += 1;
  const user = await isoPrisma.user.create({
    data: {
      email: `${overrides.username}_${userCounter}@isolated.test`,
      username: overrides.username,
      displayName: overrides.displayName,
      passwordHash: '$2b$04$invalidhashplaceholderforisolatedrepositorytests000000',
    },
  });

  if (overrides.verifiedTitle && overrides.verifiedSpecialty) {
    await isoPrisma.professionalProfile.create({
      data: {
        userId: user.id,
        type: overrides.professionalType ?? 'HEALTHCARE_PROFESSIONAL',
        title: overrides.verifiedTitle,
        specialty: overrides.verifiedSpecialty,
        verificationStatus: 'VERIFIED',
        verifiedAt: new Date('2026-01-15T00:00:00.000Z'),
      },
    });
  }

  return user;
}

async function seedStandardCommunitiesInIsoPg() {
  await isoPrisma.community.createMany({
    data: [
      {
        id: 'comm-01',
        code: 'BRD-NEURO-01',
        name: 'Hội Thần kinh học Lâm sàng & Đọc Bản đồ Não',
        description:
          'Diễn đàn hội chẩn ca bệnh thần kinh phức tạp, phân tích Video-EEG đa đạo trình và cập nhật phác đồ điều trị động kinh kháng thuốc.',
        category: 'CLINICAL',
        specialtyLabel: 'Thần kinh Lâm sàng · Video-EEG',
        baseMembersCount: 410,
        discussionsCount: 185,
        activeProtocolsCount: 6,
        isVerifiedOnly: true,
        leadInstitution: 'BV Bạch Mai & ĐH Y Hà Nội',
      },
      {
        id: 'comm-02',
        code: 'LAB-BCI-02',
        name: 'BCI & Neural Signal Processing Consortium',
        description:
          'Nhóm nghiên cứu liên viện tập trung giải mã tín hiệu điện não đồ (ERD/ERS, P300, SSVEP), lọc nhiễu ICA và mô hình hóa giao diện não - máy tính.',
        category: 'RESEARCH',
        specialtyLabel: 'Kỹ thuật Y sinh · DSP / BCI',
        baseMembersCount: 288,
        discussionsCount: 94,
        activeProtocolsCount: 9,
        isVerifiedOnly: true,
        leadInstitution: 'Phòng thí nghiệm Trọng điểm BCI & AI',
      },
      {
        id: 'comm-03',
        code: 'BRD-PNES-03',
        name: 'Hội đồng Thẩm định Ca Co giật & Tâm thần kinh (PNES vs Epilepsy)',
        description:
          'Chuyên trang thảo luận phân biệt cơn co giật nguồn gốc tâm lý (PNES) và động kinh thực tổn, hạn chế lạm dụng thuốc chống động kinh.',
        category: 'CLINICAL',
        specialtyLabel: 'Tâm thần kinh · Chẩn đoán Phân biệt',
        baseMembersCount: 178,
        discussionsCount: 62,
        activeProtocolsCount: 4,
        isVerifiedOnly: true,
        leadInstitution: 'BV Chợ Rẫy & BV Đại học Y Dược',
      },
      {
        id: 'comm-04',
        code: 'COM-CARE-04',
        name: 'Đồng hành cùng Bệnh nhân Động kinh & Người nhà',
        description:
          'Không gian chia sẻ kinh nghiệm sống khỏe, tuân thủ dùng thuốc, phòng ngừa chấn thương khi co giật và hỗ trợ tâm lý từ cộng đồng.',
        category: 'PATIENT',
        specialtyLabel: 'Chăm sóc & Hỗ trợ Người bệnh',
        baseMembersCount: 1238,
        discussionsCount: 420,
        activeProtocolsCount: 2,
        isVerifiedOnly: false,
        leadInstitution: 'Mạng lưới Hỗ trợ Bệnh nhân NeuroLink',
      },
      {
        id: 'comm-05',
        code: 'COM-SLEEP-05',
        name: 'Tối ưu Giấc ngủ & Nhịp Sóng Não Tự nhiên',
        description:
          'Cộng đồng trao đổi kiến thức khoa học dễ hiểu về cải thiện pha ngủ sâu N3, giảm mất ngủ kinh niên và tăng cường sự tỉnh táo ban ngày.',
        category: 'GENERAL',
        specialtyLabel: 'Giấc ngủ & Sức khỏe Thường thức',
        baseMembersCount: 890,
        discussionsCount: 230,
        activeProtocolsCount: 3,
        isVerifiedOnly: false,
        leadInstitution: 'Chuyên mục Sức khỏe Giấc ngủ',
      },
      {
        id: 'comm-06',
        code: 'COM-BRAIN-06',
        name: 'Khám phá Não bộ & Sóng não cho Người mới bắt đầu',
        description:
          'Dành cho người yêu thích khoa học thần kinh, tìm hiểu nguyên lý đo điện não bề mặt và cách đọc các chỉ số sóng Alpha, Beta, Theta.',
        category: 'GENERAL',
        specialtyLabel: 'Khoa học Thần kinh Phổ thông',
        baseMembersCount: 649,
        discussionsCount: 115,
        activeProtocolsCount: 1,
        isVerifiedOnly: false,
        leadInstitution: 'Cộng đồng Khoa học Mở NeuroLink',
      },
    ],
  });
}

async function registerAppClient(
  app: ReturnType<typeof createApp>,
  overrides: { username: string; displayName: string },
) {
  userCounter += 1;
  const agent = request.agent(app);
  const res = await agent
    .post('/api/auth/register')
    .set('Origin', ORIGIN)
    .send({
      email: `${overrides.username}_${userCounter}@isolated.test`,
      username: overrides.username,
      displayName: overrides.displayName,
      password: 'Password123',
    });
  if (res.status !== 201) {
    throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return toClient(agent, res.body.csrfToken, res.body.user);
}

function normalizeEegForParity(rec: EegDatasetRecord) {
  return {
    id: rec.id,
    ownerId: rec.ownerId,
    ownerUsername: rec.ownerUsername,
    patientCode: rec.patientCode,
    title: rec.title,
    date: rec.date,
    duration: rec.duration,
    samplingRate: rec.samplingRate,
    channelsCount: rec.channelsCount,
    montage: rec.montage,
    filter: rec.filter,
    status: rec.status,
    clinicalNote: rec.clinicalNote,
    consentedProfessionals: rec.consentedProfessionals,
    accessHistory: rec.accessHistory.map((h) => ({
      action: h.action,
      actorUsername: h.actorUsername,
      actorDisplayName: h.actorDisplayName,
      targetProfessional: h.targetProfessional,
      timestamp: h.timestamp,
      note: h.note,
    })),
  };
}

beforeEach(async () => {
  setStateStoreBundleForTesting(null);
  await truncateIsolatedDatabase();
});

afterEach(() => {
  setStateStoreBundleForTesting(null);
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

afterAll(async () => {
  await isoPrisma.$disconnect();
  await appPrisma.$disconnect();
});

describe('Phase 5C — Isolated PostgreSQL Repository & API Integration', () => {
  it('1. validateStateStoreStartup passes in postgres and shadow_verify modes against isolated DB', async () => {
    const pgCheck = await validateStateStoreStartup(
      isoPrisma,
      resolveStateStoreConfig({
        STATE_STORE_BACKEND: 'postgres',
        STATE_STORE_POSTGRES_OPT_IN: 'true',
        NODE_ENV: 'test',
        DATABASE_URL: isolatedUrl,
      }),
    );
    expect(pgCheck.backend).toBe('postgres');
    expect(pgCheck.verifiedTables).toEqual([...REQUIRED_PHASE5A_TABLES]);

    const shadowCheck = await validateStateStoreStartup(
      isoPrisma,
      resolveStateStoreConfig({
        STATE_STORE_BACKEND: 'shadow_verify',
        DATABASE_URL: isolatedUrl,
      }),
    );
    expect(shadowCheck.backend).toBe('shadow_verify');
    expect(shadowCheck.verifiedTables).toEqual([...REQUIRED_PHASE5A_TABLES]);
  });

  it('2. executes shared repository contract suite identically on Json*Repository and Prisma*Repository', async () => {
    const owner = await createIsolatedUser({
      username: 'hoa_health',
      displayName: 'Nguyễn Thanh Hoa',
    });
    const doctor = await createIsolatedUser({
      username: 'dr_minh',
      displayName: 'BS. CKII Nguyễn Văn Minh',
      verifiedTitle: 'Bác sĩ Chuyên khoa II Thần kinh',
      verifiedSpecialty: 'Thần kinh học lâm sàng',
    });
    await seedStandardCommunitiesInIsoPg();

    async function runEegContract(repo: IEegDatasetRepository) {
      const createdSeedId = await repo.create({
        id: 'rec-01',
        owner: { id: owner.id, username: owner.username, displayName: owner.displayName },
        patientCode: 'BN-****84 (Ẩn danh)',
        title: 'Motor Imagery Trial',
        date: '25/12/2026 09:15',
        recordedAt: new Date('2026-12-25T09:15:00.000Z'),
        duration: '18 phút 42 giây',
        samplingRate: '250 Hz',
        channelsCount: 8,
        montage: '10-20',
        filter: '0.5 - 70 Hz',
        status: 'ANALYZED',
        clinicalNote: 'Normal Mu ERD',
        registrationNote: 'Registered rec-01',
        registeredAt: new Date('2026-12-25T09:15:00.000Z'),
      });
      const createdCustomId = await repo.create({
        id: 'rec-1a2b3c4d',
        owner: { id: owner.id, username: owner.username, displayName: owner.displayName },
        patientCode: 'BN-****99 (Ẩn danh)',
        title: 'Custom P300 Speller',
        date: '25/12/2026 09:20',
        recordedAt: new Date('2026-12-25T09:20:00.000Z'),
        duration: '10 phút',
        samplingRate: '250 Hz',
        channelsCount: 16,
        montage: '10-20',
        filter: '0.5 - 30 Hz',
        status: 'RAW_RECORDING',
        clinicalNote: 'P300 peak at Pz',
        registrationNote: 'Registered rec-1a2b3c4d',
        registeredAt: new Date('2026-12-25T09:20:00.000Z'),
      });

      const found01 = await repo.findById('rec-01');
      const byOwner = await repo.listByOwner({ id: owner.id, username: owner.username });
      const beforeConsent = await repo.listAccessibleByProfessional({
        id: doctor.id,
        username: doctor.username,
      });

      const afterGrant = await repo.grantConsent({
        datasetId: 'rec-01',
        actor: { id: owner.id, username: owner.username, displayName: owner.displayName },
        grantee: {
          id: doctor.id,
          username: doctor.username,
          displayName: doctor.displayName,
          title: 'Bác sĩ Chuyên khoa II Thần kinh',
          specialty: 'Thần kinh học lâm sàng',
        },
        grantedAt: new Date('2026-12-25T09:25:00.000Z'),
        note: 'Grant clinical review',
      });
      const afterAccess = await repo.recordProfessionalAccess({
        datasetId: 'rec-01',
        actor: { id: doctor.id, username: doctor.username, displayName: doctor.displayName },
        occurredAt: new Date('2026-12-25T09:30:00.000Z'),
        note: 'Doctor inspected EEG',
      });
      const whileConsented = await repo.listAccessibleByProfessional({
        id: doctor.id,
        username: doctor.username,
      });
      const afterRevoke = await repo.revokeConsent({
        datasetId: 'rec-01',
        actor: { id: owner.id, username: owner.username, displayName: owner.displayName },
        professionalIdOrUsername: doctor.username,
        revokedAt: new Date('2026-12-25T09:35:00.000Z'),
        note: 'Revoked clinical review',
      });
      const afterRevokeAccessible = await repo.listAccessibleByProfessional({
        id: doctor.id,
        username: doctor.username,
      });

      return {
        createdSeedId: normalizeEegForParity(createdSeedId),
        createdCustomId: normalizeEegForParity(createdCustomId),
        found01: found01 ? normalizeEegForParity(found01) : null,
        byOwnerIds: byOwner.map((d) => d.id).sort(),
        beforeConsentIds: beforeConsent.map((d) => d.id).sort(),
        afterGrant: normalizeEegForParity(afterGrant),
        afterAccess: normalizeEegForParity(afterAccess),
        whileConsentedIds: whileConsented.map((d) => d.id).sort(),
        afterRevoke: normalizeEegForParity(afterRevoke),
        afterRevokeAccessibleIds: afterRevokeAccessible.map((d) => d.id).sort(),
      };
    }

    const dir = makeTempDir();
    // Start JSON EEG file empty array? JsonEegDatasetRepository seeds defaults if empty/missing,
    // so seed a file with a placeholder that isn't queried or compare the created records directly:
    const jsonEegPath = path.join(dir, 'eeg.json');
    fs.writeFileSync(
      jsonEegPath,
      JSON.stringify([
        {
          id: 'rec-placeholder',
          ownerId: 'seed-placeholder',
          ownerUsername: 'placeholder_user',
          patientCode: 'BN-0000',
          title: 'Placeholder',
          date: '01/01/2026',
          duration: '1 phút',
          samplingRate: '250 Hz',
          channelsCount: 1,
          montage: 'Cz',
          filter: '0.5-30Hz',
          status: 'RAW_RECORDING',
          clinicalNote: 'placeholder',
          consentedProfessionals: [],
          accessHistory: [],
        },
      ]),
      'utf8',
    );
    const jsonEegRepo = new JsonEegDatasetRepository({
      stateFilePath: jsonEegPath,
      persistenceEnabled: true,
    });
    const prismaEegRepo = new PrismaEegDatasetRepository(isoPrisma);

    const jsonEegOut = await runEegContract(jsonEegRepo);
    const prismaEegOut = await runEegContract(prismaEegRepo);
    expect(prismaEegOut).toEqual(jsonEegOut);

    // Community contract parity
    async function runCommunityContract(repo: ICommunityRepository) {
      // Normalize comm-01 initial seeded members if JSON has pre-seeded usernames
      const all = await repo.listAll();
      const clinical = await repo.listAll({ category: 'clinical' });
      const search = await repo.listAll({ q: 'P300' });
      const found = await repo.findById('comm-03');
      const joined = await repo.addMember('comm-03', {
        id: doctor.id,
        username: doctor.username,
      });
      const left = await repo.removeMember('comm-03', {
        id: doctor.id,
        username: doctor.username,
      });

      return {
        allIds: all.map((c) => c.id),
        clinicalIds: clinical.map((c) => c.id),
        searchIds: search.map((c) => c.id),
        foundId: found?.id ?? null,
        joinedMembersCount: joined.baseMembersCount + joined.dynamicMembersCount,
        joinedHasDoctor: joined.memberUsernames.includes(doctor.username.toLowerCase()),
        leftMembersCount: left.baseMembersCount + left.dynamicMembersCount,
        leftHasDoctor: left.memberUsernames.includes(doctor.username.toLowerCase()),
      };
    }

    const jsonCommRepo = new JsonCommunityRepository({
      stateFilePath: path.join(dir, 'comm.json'),
      persistenceEnabled: true,
    });
    const prismaCommRepo = new PrismaCommunityRepository(isoPrisma);

    const jsonCommOut = await runCommunityContract(jsonCommRepo);
    const prismaCommOut = await runCommunityContract(prismaCommRepo);
    expect(prismaCommOut).toEqual(jsonCommOut);
    expect(prismaCommOut.joinedMembersCount).toBe(179);
    expect(prismaCommOut.leftMembersCount).toBe(178);
  });

  it('3. preserves append-only EegAccessAuditLog, retains REVOKED grant row, and blocks raw UPDATE/DELETE', async () => {
    const owner = await createIsolatedUser({
      username: 'audit_owner',
      displayName: 'Audit Owner',
    });
    const doctor = await createIsolatedUser({
      username: 'audit_doctor',
      displayName: 'BS. Audit',
      verifiedTitle: 'BS. CKI',
      verifiedSpecialty: 'Thần kinh',
    });
    const repo = new PrismaEegDatasetRepository(isoPrisma);

    await repo.create({
      id: 'rec-audit-5c',
      owner: { id: owner.id, username: owner.username, displayName: owner.displayName },
      patientCode: 'BN-****77',
      title: 'Audit Trail Verification',
      date: '25/12/2026 11:00',
      recordedAt: new Date('2026-12-25T11:00:00.000Z'),
      duration: '12 phút',
      samplingRate: '250 Hz',
      channelsCount: 8,
      montage: '10-20',
      filter: '0.5 - 70 Hz',
      status: 'ANALYZED',
      clinicalNote: 'Audit test note',
      registrationNote: 'Registered',
      registeredAt: new Date('2026-12-25T11:00:00.000Z'),
    });

    await repo.grantConsent({
      datasetId: 'rec-audit-5c',
      actor: { id: owner.id, username: owner.username, displayName: owner.displayName },
      grantee: {
        id: doctor.id,
        username: doctor.username,
        displayName: doctor.displayName,
        title: 'BS. CKI',
        specialty: 'Thần kinh',
      },
      grantedAt: new Date('2026-12-25T11:01:00.000Z'),
      note: 'Consent granted',
    });

    await repo.recordProfessionalAccess({
      datasetId: 'rec-audit-5c',
      actor: { id: doctor.id, username: doctor.username, displayName: doctor.displayName },
      occurredAt: new Date('2026-12-25T11:02:00.000Z'),
      note: 'Consent accessed',
    });

    const afterRevoke = await repo.revokeConsent({
      datasetId: 'rec-audit-5c',
      actor: { id: owner.id, username: owner.username, displayName: owner.displayName },
      professionalIdOrUsername: doctor.username,
      revokedAt: new Date('2026-12-25T11:03:00.000Z'),
      note: 'Consent revoked',
    });

    expect(afterRevoke.consentedProfessionals).toEqual([]);

    const auditRows = await isoPrisma.eegAccessAuditLog.findMany({
      where: { datasetId: 'rec-audit-5c' },
      orderBy: { occurredAt: 'asc' },
    });
    expect(auditRows.map((r) => r.action)).toEqual([
      'DATASET_REGISTERED',
      'CONSENT_GRANTED',
      'DATASET_ACCESSED',
      'CONSENT_REVOKED',
    ]);

    const grantRows = await isoPrisma.eegConsentGrant.findMany({
      where: { datasetId: 'rec-audit-5c' },
    });
    expect(grantRows).toHaveLength(1);
    expect(grantRows[0]?.status).toBe('REVOKED');
    expect(grantRows[0]?.revokedAt).not.toBeNull();

    const firstAuditId = auditRows[0]?.id;
    expect(firstAuditId).toBeDefined();

    await expect(
      isoPrisma.$executeRawUnsafe(
        `UPDATE "EegAccessAuditLog" SET "note" = 'tampered' WHERE "id" = '${firstAuditId}'::uuid`,
      ),
    ).rejects.toThrow(/IMMUTABLE_EEG_AUDIT_VIOLATION/);

    await expect(
      isoPrisma.$executeRawUnsafe(
        `DELETE FROM "EegAccessAuditLog" WHERE "id" = '${firstAuditId}'::uuid`,
      ),
    ).rejects.toThrow(/IMMUTABLE_EEG_AUDIT_VIOLATION/);
  });

  it('4. rolls back transactions atomically on CHECK constraint violations with 0 orphaned rows', async () => {
    const owner = await createIsolatedUser({
      username: 'tx_owner',
      displayName: 'Tx Owner',
    });
    const repo = new PrismaEegDatasetRepository(isoPrisma);

    // Invalid channelsCount: 0 violates eeg_dataset_positive_dimensions
    await expect(
      repo.create({
        id: 'rec-tx-fail',
        owner: { id: owner.id, username: owner.username, displayName: owner.displayName },
        patientCode: 'BN-****00',
        title: 'Invalid Dataset',
        date: '25/12/2026',
        recordedAt: new Date('2026-12-25T12:00:00.000Z'),
        duration: '5 phút',
        samplingRate: '250 Hz',
        channelsCount: 0,
        montage: '10-20',
        filter: '0.5 - 70 Hz',
        status: 'RAW_RECORDING',
        clinicalNote: 'Should roll back',
        registrationNote: 'Should roll back',
        registeredAt: new Date('2026-12-25T12:00:00.000Z'),
      }),
    ).rejects.toThrow(/eeg_dataset_positive_dimensions/);

    expect(await isoPrisma.eegDataset.count()).toBe(0);
    expect(await isoPrisma.eegAccessAuditLog.count()).toBe(0);

    // Valid dataset, then invalid self-grant violating eeg_consent_no_self_grant
    await repo.create({
      id: 'rec-tx-valid',
      owner: { id: owner.id, username: owner.username, displayName: owner.displayName },
      patientCode: 'BN-****01',
      title: 'Valid Dataset',
      date: '25/12/2026',
      recordedAt: new Date('2026-12-25T12:00:00.000Z'),
      duration: '5 phút',
      samplingRate: '250 Hz',
      channelsCount: 8,
      montage: '10-20',
      filter: '0.5 - 70 Hz',
      status: 'RAW_RECORDING',
      clinicalNote: 'Valid',
      registrationNote: 'Created',
      registeredAt: new Date('2026-12-25T12:00:00.000Z'),
    });

    await expect(
      repo.grantConsent({
        datasetId: 'rec-tx-valid',
        actor: { id: owner.id, username: owner.username, displayName: owner.displayName },
        grantee: {
          id: owner.id,
          username: owner.username,
          displayName: owner.displayName,
          title: 'Owner',
          specialty: 'None',
        },
        grantedAt: new Date('2026-12-25T12:05:00.000Z'),
        note: 'Self grant must roll back',
      }),
    ).rejects.toThrow(/eeg_consent_no_self_grant/);

    expect(await isoPrisma.eegConsentGrant.count()).toBe(0);
    expect(await isoPrisma.eegAccessAuditLog.count()).toBe(1); // Only initial DATASET_REGISTERED
  });

  it('5. runs live shadow_verify against isolated PostgreSQL without mutating PG on writes or altering JSON output', async () => {
    const hoa = await createIsolatedUser({
      username: 'hoa_health',
      displayName: 'Nguyễn Thanh Hoa',
    });
    const tuan = await createIsolatedUser({
      username: 'tuan_bme',
      displayName: 'Lê Quốc Tuấn',
    });
    const drMinh = await createIsolatedUser({
      username: 'dr_minh',
      displayName: 'BS. CKII Nguyễn Văn Minh',
      verifiedTitle: 'Bác sĩ Chuyên khoa II Thần kinh',
      verifiedSpecialty: 'Thần kinh học lâm sàng',
    });
    const profLan = await createIsolatedUser({
      username: 'prof_lan',
      displayName: 'PGS. TS. Trần Mai Lan',
      verifiedTitle: 'Phó Giáo sư, Trưởng phòng thí nghiệm BCI',
      verifiedSpecialty: 'Khoa học thần kinh tính toán',
      professionalType: 'RESEARCHER',
    });
    await seedStandardCommunitiesInIsoPg();
    await isoPrisma.communityMember.createMany({
      data: [
        { communityId: 'comm-01', userId: drMinh.id },
        { communityId: 'comm-01', userId: profLan.id },
        { communityId: 'comm-02', userId: profLan.id },
        { communityId: 'comm-04', userId: hoa.id },
        { communityId: 'comm-04', userId: drMinh.id },
        { communityId: 'comm-06', userId: tuan.id },
      ],
    });

    const dir = makeTempDir();
    const jsonEeg = new JsonEegDatasetRepository({
      stateFilePath: path.join(dir, 'eeg.json'),
      persistenceEnabled: true,
    });
    const jsonComm = new JsonCommunityRepository({
      stateFilePath: path.join(dir, 'comm.json'),
      persistenceEnabled: true,
    });
    const prismaEeg = new PrismaEegDatasetRepository(isoPrisma);
    const prismaComm = new PrismaCommunityRepository(isoPrisma);

    // Seed matching rec-01 in PG (via direct prisma rows matching JSON rec-01)
    const jsonRec01 = await jsonEeg.findById('rec-01');
    expect(jsonRec01).not.toBeNull();
    const policy = await isoPrisma.consentPolicyVersion.create({
      data: {
        versionCode: 'v1.0-legacy-json',
        title: 'Legacy Policy',
        summary: 'Legacy',
        documentSha256: 'a'.repeat(64),
        effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
        isActive: true,
      },
    });
    await isoPrisma.eegDataset.create({
      data: {
        id: 'rec-01',
        ownerId: hoa.id,
        patientCode: jsonRec01!.patientCode,
        title: jsonRec01!.title,
        displayDate: jsonRec01!.date,
        durationLabel: jsonRec01!.duration,
        samplingRateLabel: jsonRec01!.samplingRate,
        channelsCount: jsonRec01!.channelsCount,
        montage: jsonRec01!.montage,
        filterConfig: jsonRec01!.filter,
        status: jsonRec01!.status,
        clinicalNote: jsonRec01!.clinicalNote,
      },
    });
    await isoPrisma.eegConsentGrant.createMany({
      data: [
        {
          datasetId: 'rec-01',
          ownerId: hoa.id,
          granteeUserId: drMinh.id,
          policyVersionId: policy.id,
          scope: 'CLINICAL_REVIEW',
          purpose: 'Review',
          grantedAt: new Date('2026-11-04T09:20:00.000Z'),
          granteeTitleSnapshot: 'Bác sĩ Chuyên khoa II Thần kinh',
          granteeSpecialtySnapshot: 'Thần kinh học lâm sàng',
        },
        {
          datasetId: 'rec-01',
          ownerId: hoa.id,
          granteeUserId: profLan.id,
          policyVersionId: policy.id,
          scope: 'CLINICAL_REVIEW',
          purpose: 'Review',
          grantedAt: new Date('2026-11-04T09:25:00.000Z'),
          granteeTitleSnapshot: 'Phó Giáo sư, Trưởng phòng thí nghiệm BCI',
          granteeSpecialtySnapshot: 'Khoa học thần kinh tính toán',
        },
      ],
    });
    await isoPrisma.eegAccessAuditLog.createMany({
      data: [
        {
          legacyEntryId: 'hist-01',
          datasetId: 'rec-01',
          actorUserId: hoa.id,
          actorUsernameSnapshot: 'hoa_health',
          actorDisplayNameSnapshot: 'Nguyễn Thanh Hoa',
          action: 'DATASET_REGISTERED',
          note: 'Tải lên bản ghi điện não đồ cá nhân (8 kênh, 250 Hz)',
          occurredAt: new Date('2026-11-04T09:15:00.000Z'),
        },
        {
          legacyEntryId: 'hist-02',
          datasetId: 'rec-01',
          actorUserId: hoa.id,
          actorUsernameSnapshot: 'hoa_health',
          actorDisplayNameSnapshot: 'Nguyễn Thanh Hoa',
          targetUserId: drMinh.id,
          targetLabelSnapshot: 'BS. CKII Nguyễn Văn Minh (@dr_minh)',
          action: 'CONSENT_GRANTED',
          note: 'Chủ sở hữu dữ liệu cấp quyền đọc bản ghi lâm sàng',
          occurredAt: new Date('2026-11-04T09:20:00.000Z'),
        },
      ],
    });

    const logs: ShadowLogEntry[] = [];
    const telemetry = new ShadowVerificationTelemetry({ logger: (e) => logs.push(e) });
    const shadowEeg = new ShadowVerifyingEegDatasetRepository(jsonEeg, prismaEeg, telemetry);
    const shadowComm = new ShadowVerifyingCommunityRepository(jsonComm, prismaComm, telemetry);

    // Matching reads -> 0 mismatches
    const matchedRec = await shadowEeg.findById('rec-01');
    const matchedComms = await shadowComm.listAll();
    expect(matchedRec).toEqual(jsonRec01);
    expect(matchedComms).toEqual(await jsonComm.listAll());
    expect(telemetry.getSnapshot().matchedComparisons).toBe(2);
    expect(telemetry.getSnapshot().mismatchedComparisons).toBe(0);
    expect(logs).toHaveLength(0);

    // Diverging read: rec-02 exists in JSON but NOT in PG -> MISSING_IN_POSTGRES
    const rec02FromShadow = await shadowEeg.findById('rec-02');
    expect(rec02FromShadow).toEqual(await jsonEeg.findById('rec-02'));
    expect(logs).toHaveLength(1);
    expect(logs[0]?.mismatches[0]?.category).toBe('MISSING_IN_POSTGRES');

    // Diverging community: add member to PG only -> MEMBERSHIP_MISMATCH
    await isoPrisma.communityMember.create({
      data: { communityId: 'comm-03', userId: drMinh.id },
    });
    const comm03 = await shadowComm.findById('comm-03');
    expect(comm03?.memberUsernames).toEqual([]); // Unmodified JSON primary
    expect(logs).toHaveLength(2);
    expect(logs[1]?.mismatches[0]?.category).toBe('MEMBERSHIP_MISMATCH');

    // Writes go ONLY to JSON; PG counts stay strictly unchanged
    const pgCountsBefore = {
      datasets: await isoPrisma.eegDataset.count(),
      grants: await isoPrisma.eegConsentGrant.count(),
      audits: await isoPrisma.eegAccessAuditLog.count(),
      members: await isoPrisma.communityMember.count(),
    };

    await shadowEeg.create({
      id: 'rec-json-only',
      owner: { id: hoa.id, username: hoa.username, displayName: hoa.displayName },
      patientCode: 'BN-****55',
      title: 'Shadow Write Guard',
      date: '25/12/2026',
      recordedAt: new Date('2026-12-25T13:00:00.000Z'),
      duration: '10 phút',
      samplingRate: '250 Hz',
      channelsCount: 8,
      montage: '10-20',
      filter: '0.5 - 70 Hz',
      status: 'RAW_RECORDING',
      clinicalNote: 'Only in JSON',
      registrationNote: 'Only in JSON',
      registeredAt: new Date('2026-12-25T13:00:00.000Z'),
    });
    await shadowComm.addMember('comm-05', { id: hoa.id, username: hoa.username });

    const pgCountsAfter = {
      datasets: await isoPrisma.eegDataset.count(),
      grants: await isoPrisma.eegConsentGrant.count(),
      audits: await isoPrisma.eegAccessAuditLog.count(),
      members: await isoPrisma.communityMember.count(),
    };
    expect(pgCountsAfter).toEqual(pgCountsBefore);
  });

  it('6. enforces zero silent fallback in postgres mode when injected PrismaClient fails', async () => {
    const user = await createIsolatedUser({
      username: 'fallback_guard_user',
      displayName: 'Fallback Guard User',
    });

    const brokenPrisma = {
      eegDataset: {
        findMany: vi.fn().mockRejectedValue(new Error('P1001: Can not reach database server')),
      },
      community: {
        findMany: vi.fn().mockRejectedValue(new Error('P1001: Can not reach database server')),
      },
    } as unknown as PrismaClient;

    const bundle = createStateStoreBundle({
      config: resolveStateStoreConfig({
        STATE_STORE_BACKEND: 'postgres',
        STATE_STORE_POSTGRES_OPT_IN: 'true',
        NODE_ENV: 'test',
        DATABASE_URL: isolatedUrl,
      }),
      prismaClient: brokenPrisma,
      jsonEegRepo: new JsonEegDatasetRepository({ persistenceEnabled: false }),
      jsonCommunityRepo: new JsonCommunityRepository({ persistenceEnabled: false }),
    });
    setStateStoreBundleForTesting(bundle);

    await expect(eegAccessService.getMyPersonalDatasets(user.id)).rejects.toThrow(/P1001/);
    await expect(communitiesService.listCommunities(user.id)).rejects.toThrow(/P1001/);
  });

  it('7. runs end-to-end Express HTTP integration in postgres mode via supertest(createApp())', async () => {
    const app = createApp();
    const bundle = createStateStoreBundle({
      config: resolveStateStoreConfig({
        STATE_STORE_BACKEND: 'postgres',
        STATE_STORE_POSTGRES_OPT_IN: 'true',
        NODE_ENV: 'test',
        DATABASE_URL: isolatedUrl,
      }),
      prismaClient: isoPrisma,
    });
    setStateStoreBundleForTesting(bundle);

    await seedStandardCommunitiesInIsoPg();
    const owner = await registerAppClient(app, {
      username: 'e2e_owner',
      displayName: 'E2E Owner',
    });
    const doctor = await registerAppClient(app, {
      username: 'e2e_doctor',
      displayName: 'BS. E2E Doctor',
    });
    await isoPrisma.professionalProfile.create({
      data: {
        userId: doctor.user.id,
        type: 'HEALTHCARE_PROFESSIONAL',
        title: 'BS. CKII Thần kinh',
        specialty: 'Thần kinh học lâm sàng',
        verificationStatus: 'VERIFIED',
        verifiedAt: new Date('2026-01-15T00:00:00.000Z'),
      },
    });

    // 1. Owner creates EEG dataset -> 201
    const createRes = await owner
      .post('/api/eeg-datasets', {
        title: 'Isolated PG E2E qEEG Recording',
        channelsCount: 16,
      })
      .expect(201);
    const datasetId = createRes.body.dataset.id as string;
    expect(datasetId).toMatch(/^rec-/);

    // 2. Unconsented doctor gets 403 EEG_CONSENT_REQUIRED
    const deniedBefore = await doctor.get(`/api/eeg-datasets/${datasetId}`).expect(403);
    expect(deniedBefore.body.error?.code).toBe('EEG_CONSENT_REQUIRED');

    // 3. Owner grants consent -> 200
    const grantRes = await owner
      .post(`/api/eeg-datasets/${datasetId}/consent`, {
        professionalUsernameOrId: doctor.user.username,
      })
      .expect(200);
    expect(grantRes.body.dataset.consentedProfessionals).toHaveLength(1);

    // 4. Consented doctor views dataset -> 200 and DATASET_ACCESSED logged
    const viewedRes = await doctor.get(`/api/eeg-datasets/${datasetId}`).expect(200);
    expect(viewedRes.body.dataset.accessHistory[0]?.action).toBe('DATASET_ACCESSED');

    const dbAccessLogs = await isoPrisma.eegAccessAuditLog.findMany({
      where: { datasetId, action: 'DATASET_ACCESSED' },
    });
    expect(dbAccessLogs).toHaveLength(1);
    expect(dbAccessLogs[0]?.actorUserId).toBe(doctor.user.id);

    // 5. Owner revokes consent -> 200
    const revokeRes = await owner
      .del(`/api/eeg-datasets/${datasetId}/consent/${doctor.user.username}`)
      .expect(200);
    expect(revokeRes.body.dataset.consentedProfessionals).toEqual([]);

    // 6. Doctor gets 403 again
    const deniedAfter = await doctor.get(`/api/eeg-datasets/${datasetId}`).expect(403);
    expect(deniedAfter.body.error?.code).toBe('EEG_CONSENT_REQUIRED');

    // 7. Community join/leave (verified-only comm-01)
    const generalJoin = await owner.post('/api/communities/comm-01/join').expect(403);
    expect(generalJoin.body.error?.code).toBe('PROFESSIONAL_VERIFICATION_REQUIRED');

    const doctorJoin = await doctor.post('/api/communities/comm-01/join').expect(200);
    expect(doctorJoin.body.community.isMember).toBe(true);
    expect(doctorJoin.body.community.membersCount).toBe(411);

    const doctorLeave = await doctor.del('/api/communities/comm-01/join').expect(200);
    expect(doctorLeave.body.community.isMember).toBe(false);
    expect(doctorLeave.body.community.membersCount).toBe(410);
  });
});
