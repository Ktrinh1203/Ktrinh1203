import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma.js';
import * as communitiesService from '../src/modules/communities/communities.service.js';
import * as eegAccessService from '../src/modules/eeg/eeg-access.service.js';
import type {
  CommunityDomainRecord,
  ICommunityRepository,
} from '../src/modules/state-store/community.repository.js';
import type {
  CreateEegDatasetRepoInput,
  EegDatasetRecord,
  GrantEegConsentRepoInput,
  IEegDatasetRepository,
  RecordEegAccessRepoInput,
  RevokeEegConsentRepoInput,
} from '../src/modules/state-store/eeg-dataset.repository.js';
import { JsonCommunityRepository } from '../src/modules/state-store/json-community.repository.js';
import { JsonEegDatasetRepository } from '../src/modules/state-store/json-eeg-dataset.repository.js';
import {
  ShadowVerificationTelemetry,
  ShadowVerifyingCommunityRepository,
  ShadowVerifyingEegDatasetRepository,
  runWithCorrelationId,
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
import { registerUser, resetDatabase } from './helpers.js';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'phase5c-unit-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  setStateStoreBundleForTesting(null);
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

afterAll(() => prisma.$disconnect());

function makeCreateInput(
  id: string,
  owner = { id: 'owner-1', username: 'hoa_health', displayName: 'Nguyễn Thanh Hoa' },
): CreateEegDatasetRepoInput {
  return {
    id,
    owner,
    patientCode: 'BN-****99 (Ẩn danh)',
    title: `Bản ghi EEG ${id}`,
    date: '25/12/2026 10:00',
    recordedAt: new Date('2026-12-25T10:00:00.000Z'),
    duration: '15 phút 00 giây',
    samplingRate: '250 Hz',
    channelsCount: 8,
    montage: '10-20 Standard',
    filter: '0.5 - 70 Hz',
    status: 'RAW_RECORDING',
    clinicalNote: 'Ghi chú lâm sàng mẫu cho kiểm thử Phase 5C.',
    registrationNote: 'Đăng ký bản ghi mẫu',
    registeredAt: new Date('2026-12-25T10:00:00.000Z'),
  };
}

function makeMockEegShadowRepo(
  overrides: Partial<IEegDatasetRepository> = {},
): IEegDatasetRepository & {
  createSpy: ReturnType<typeof vi.fn>;
  recordProfessionalAccessSpy: ReturnType<typeof vi.fn>;
  grantConsentSpy: ReturnType<typeof vi.fn>;
  revokeConsentSpy: ReturnType<typeof vi.fn>;
} {
  const createSpy = vi.fn(async (input: CreateEegDatasetRepoInput) =>
    makeSampleDataset(input.id),
  );
  const recordProfessionalAccessSpy = vi.fn(async (input: RecordEegAccessRepoInput) =>
    makeSampleDataset(input.datasetId),
  );
  const grantConsentSpy = vi.fn(async (input: GrantEegConsentRepoInput) =>
    makeSampleDataset(input.datasetId),
  );
  const revokeConsentSpy = vi.fn(async (input: RevokeEegConsentRepoInput) =>
    makeSampleDataset(input.datasetId),
  );

  return {
    adapterName: 'mock-shadow',
    listByOwner: overrides.listByOwner ?? (async () => []),
    listAccessibleByProfessional:
      overrides.listAccessibleByProfessional ?? (async () => []),
    findById: overrides.findById ?? (async () => null),
    create: overrides.create ?? createSpy,
    recordProfessionalAccess:
      overrides.recordProfessionalAccess ?? recordProfessionalAccessSpy,
    grantConsent: overrides.grantConsent ?? grantConsentSpy,
    revokeConsent: overrides.revokeConsent ?? revokeConsentSpy,
    createSpy,
    recordProfessionalAccessSpy,
    grantConsentSpy,
    revokeConsentSpy,
  };
}

function makeMockCommunityShadowRepo(
  overrides: Partial<ICommunityRepository> = {},
): ICommunityRepository & {
  addMemberSpy: ReturnType<typeof vi.fn>;
  removeMemberSpy: ReturnType<typeof vi.fn>;
} {
  const addMemberSpy = vi.fn(async (communityId: string) =>
    makeSampleCommunity(communityId),
  );
  const removeMemberSpy = vi.fn(async (communityId: string) =>
    makeSampleCommunity(communityId),
  );

  return {
    adapterName: 'mock-shadow',
    listAll: overrides.listAll ?? (async () => []),
    findById: overrides.findById ?? (async () => null),
    addMember: overrides.addMember ?? addMemberSpy,
    removeMember: overrides.removeMember ?? removeMemberSpy,
    addMemberSpy,
    removeMemberSpy,
  };
}

function makeSampleDataset(id = 'rec-01'): EegDatasetRecord {
  return {
    id,
    ownerId: 'seed-owner-hoa',
    ownerUsername: 'hoa_health',
    patientCode: 'BN-****84 (Ẩn danh)',
    title: 'Baseline Motor Imagery EEG',
    date: '04/11/2026 09:15',
    duration: '18 phút 42 giây',
    samplingRate: '250 Hz',
    channelsCount: 8,
    montage: '10-20',
    filter: '0.5 - 70 Hz',
    status: 'ANALYZED',
    clinicalNote: 'SENSITIVE_CLINICAL_NOTE_DO_NOT_LOG',
    consentedProfessionals: [
      {
        userId: 'seed-dr-minh',
        username: 'dr_minh',
        displayName: 'BS. CKII Nguyễn Văn Minh',
        title: 'Bác sĩ Chuyên khoa II Thần kinh',
        specialty: 'Thần kinh học lâm sàng',
        grantedAt: '2026-11-04T09:20:00.000Z',
      },
    ],
    accessHistory: [
      {
        id: 'hist-01',
        action: 'DATASET_REGISTERED',
        actorUsername: 'hoa_health',
        actorDisplayName: 'Nguyễn Thanh Hoa',
        timestamp: '2026-11-04T09:15:00.000Z',
        note: 'Initial upload',
      },
    ],
  };
}

function makeSampleCommunity(id = 'comm-01'): CommunityDomainRecord {
  return {
    id,
    code: 'BRD-NEURO-01',
    name: 'Hội Thần kinh học Lâm sàng',
    description: 'Clinical neurology consortium',
    category: 'clinical',
    specialtyLabel: 'Thần kinh Lâm sàng',
    baseMembersCount: 410,
    discussionsCount: 185,
    activeProtocolsCount: 6,
    isVerifiedOnly: true,
    leadInstitution: 'BV Bạch Mai',
    memberUsernames: ['dr_minh', 'prof_lan'],
    memberUserIds: [],
    dynamicMembersCount: 2,
  };
}

describe('Phase 5C — 1. Feature Selector, Startup Validation & Zero Silent Fallback', () => {
  it('defaults backend to json when STATE_STORE_BACKEND is unset or whitespace', () => {
    expect(resolveStateStoreConfig({})).toMatchObject({
      backend: 'json',
      postgresOptIn: false,
      shadowLogLimitPerMinute: 50,
    });
    expect(resolveStateStoreConfig({ STATE_STORE_BACKEND: '   ' })).toMatchObject({
      backend: 'json',
    });
  });

  it('accepts valid json, shadow_verify, and postgres configurations', () => {
    const dbUrl = 'postgresql://user:pass@localhost:5432/pbl4_web_phase5c_iso';

    expect(
      resolveStateStoreConfig({
        STATE_STORE_BACKEND: 'json',
      }).backend,
    ).toBe('json');

    expect(
      resolveStateStoreConfig({
        STATE_STORE_BACKEND: 'shadow_verify',
        DATABASE_URL: dbUrl,
        STATE_STORE_SHADOW_LOG_LIMIT: '120',
      }),
    ).toMatchObject({
      backend: 'shadow_verify',
      databaseUrl: dbUrl,
      shadowLogLimitPerMinute: 120,
    });

    expect(
      resolveStateStoreConfig({
        STATE_STORE_BACKEND: 'postgres',
        STATE_STORE_POSTGRES_OPT_IN: 'true',
        NODE_ENV: 'test',
        DATABASE_URL: dbUrl,
      }),
    ).toMatchObject({
      backend: 'postgres',
      postgresOptIn: true,
      nodeEnv: 'test',
      databaseUrl: dbUrl,
    });
  });

  it('rejects unsupported STATE_STORE_BACKEND values', () => {
    for (const invalid of ['sqlite', 'dual', 'POSTGRES']) {
      expect(() =>
        resolveStateStoreConfig({ STATE_STORE_BACKEND: invalid }),
      ).toThrow(/INVALID_STATE_STORE_BACKEND/);
    }
  });

  it('rejects invalid STATE_STORE_POSTGRES_OPT_IN and STATE_STORE_SHADOW_LOG_LIMIT', () => {
    expect(() =>
      resolveStateStoreConfig({ STATE_STORE_POSTGRES_OPT_IN: 'yes' }),
    ).toThrow(/INVALID_STATE_STORE_POSTGRES_OPT_IN/);

    expect(() =>
      resolveStateStoreConfig({ STATE_STORE_SHADOW_LOG_LIMIT: '0' }),
    ).toThrow(/INVALID_STATE_STORE_SHADOW_LOG_LIMIT/);
  });

  it('rejects postgres without explicit opt-in, in production, or with empty DATABASE_URL', () => {
    expect(() =>
      resolveStateStoreConfig({
        STATE_STORE_BACKEND: 'postgres',
        NODE_ENV: 'test',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/iso',
      }),
    ).toThrow(/POSTGRES_BACKEND_OPT_IN_REQUIRED/);

    expect(() =>
      resolveStateStoreConfig({
        STATE_STORE_BACKEND: 'postgres',
        STATE_STORE_POSTGRES_OPT_IN: 'false',
        NODE_ENV: 'test',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/iso',
      }),
    ).toThrow(/POSTGRES_BACKEND_OPT_IN_REQUIRED/);

    expect(() =>
      resolveStateStoreConfig({
        STATE_STORE_BACKEND: 'postgres',
        STATE_STORE_POSTGRES_OPT_IN: 'true',
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/iso',
      }),
    ).toThrow(/POSTGRES_BACKEND_BLOCKED_IN_PHASE5C_PRODUCTION/);

    expect(() =>
      resolveStateStoreConfig({
        STATE_STORE_BACKEND: 'postgres',
        STATE_STORE_POSTGRES_OPT_IN: 'true',
        NODE_ENV: 'test',
        DATABASE_URL: '',
      }),
    ).toThrow(/POSTGRES_DATABASE_URL_REQUIRED/);

    expect(() =>
      resolveStateStoreConfig({
        STATE_STORE_BACKEND: 'shadow_verify',
        DATABASE_URL: '',
      }),
    ).toThrow(/SHADOW_VERIFY_DATABASE_URL_REQUIRED/);
  });

  it('validateStateStoreStartup is a no-op in json mode and fails closed when Phase 5A tables are missing', async () => {
    const queryMock = vi.fn();
    const mockPrisma = { $queryRawUnsafe: queryMock } as unknown as PrismaClient;

    const jsonRes = await validateStateStoreStartup(
      mockPrisma,
      resolveStateStoreConfig({ STATE_STORE_BACKEND: 'json' }),
    );
    expect(jsonRes).toEqual({ backend: 'json', verifiedTables: [] });
    expect(queryMock).not.toHaveBeenCalled();

    // Missing CommunityMember table in postgres mode -> fail closed
    queryMock.mockResolvedValueOnce(
      REQUIRED_PHASE5A_TABLES.filter((t) => t !== 'CommunityMember').map((tablename) => ({
        tablename,
      })),
    );
    await expect(
      validateStateStoreStartup(
        mockPrisma,
        resolveStateStoreConfig({
          STATE_STORE_BACKEND: 'postgres',
          STATE_STORE_POSTGRES_OPT_IN: 'true',
          NODE_ENV: 'test',
          DATABASE_URL: 'postgresql://u:p@localhost:5432/iso',
        }),
      ),
    ).rejects.toThrow(/STATE_STORE_SCHEMA_MISSING.*CommunityMember/);

    // Query error in shadow_verify mode -> fail closed
    queryMock.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    await expect(
      validateStateStoreStartup(
        mockPrisma,
        resolveStateStoreConfig({
          STATE_STORE_BACKEND: 'shadow_verify',
          DATABASE_URL: 'postgresql://u:p@localhost:5432/iso',
        }),
      ),
    ).rejects.toThrow(/STATE_STORE_SCHEMA_MISSING.*ECONNREFUSED/);

    // All 6 tables present -> succeeds
    queryMock.mockResolvedValueOnce(
      REQUIRED_PHASE5A_TABLES.map((tablename) => ({ tablename })),
    );
    const pgRes = await validateStateStoreStartup(
      mockPrisma,
      resolveStateStoreConfig({
        STATE_STORE_BACKEND: 'postgres',
        STATE_STORE_POSTGRES_OPT_IN: 'true',
        NODE_ENV: 'test',
        DATABASE_URL: 'postgresql://u:p@localhost:5432/iso',
      }),
    );
    expect(pgRes.backend).toBe('postgres');
    expect(pgRes.verifiedTables).toEqual([...REQUIRED_PHASE5A_TABLES]);
  });

  describe('Zero silent fallback in postgres mode through application services', () => {
    beforeEach(resetDatabase);

    it('rejects getMyPersonalDatasets and listCommunities with runtime DB error instead of falling back to JSON', async () => {
      const user = await registerUser({ username: 'hoa_health' });

      const failingPrisma = {
        eegDataset: {
          findMany: vi.fn().mockRejectedValue(new Error('PG_ECONNREFUSED_EEG')),
        },
        community: {
          findMany: vi.fn().mockRejectedValue(new Error('PG_ECONNREFUSED_COMM')),
        },
      } as unknown as PrismaClient;

      const bundle = createStateStoreBundle({
        config: resolveStateStoreConfig({
          STATE_STORE_BACKEND: 'postgres',
          STATE_STORE_POSTGRES_OPT_IN: 'true',
          NODE_ENV: 'test',
          DATABASE_URL: 'postgresql://u:p@localhost:5432/iso',
        }),
        prismaClient: failingPrisma,
        jsonEegRepo: new JsonEegDatasetRepository({ persistenceEnabled: false }),
        jsonCommunityRepo: new JsonCommunityRepository({ persistenceEnabled: false }),
      });
      setStateStoreBundleForTesting(bundle);

      await expect(eegAccessService.getMyPersonalDatasets(user.user.id)).rejects.toThrow(
        /PG_ECONNREFUSED_EEG/,
      );
      await expect(communitiesService.listCommunities(user.user.id)).rejects.toThrow(
        /PG_ECONNREFUSED_COMM/,
      );
    });
  });
});

describe('Phase 5C — 2. JSON Adapter Contract, Atomic Write & Malformed-Record Handling', () => {
  it('executes full JsonEegDatasetRepository contract against isolated temp file', async () => {
    const dir = makeTempDir();
    const stateFilePath = path.join(dir, 'eeg_datasets.json');
    const repo = new JsonEegDatasetRepository({
      stateFilePath,
      persistenceEnabled: true,
      throwOnPersistError: true,
    });

    // Preserves default seeded IDs rec-01..03
    const rec01 = await repo.findById('rec-01');
    const rec02 = await repo.findById('rec-02');
    const rec03 = await repo.findById('rec-03');
    expect(rec01?.id).toBe('rec-01');
    expect(rec02?.id).toBe('rec-02');
    expect(rec03?.id).toBe('rec-03');

    // Create preserves custom rec-<8hex> ID
    const created = await repo.create(
      makeCreateInput('rec-a1b2c3d4', {
        id: 'u-custom-1',
        username: 'custom_owner',
        displayName: 'Custom Owner',
      }),
    );
    expect(created.id).toBe('rec-a1b2c3d4');
    expect(created.consentedProfessionals).toEqual([]);
    expect(created.accessHistory).toHaveLength(1);
    expect(created.accessHistory[0]?.action).toBe('DATASET_REGISTERED');

    const byOwner = await repo.listByOwner({ id: 'u-custom-1', username: 'custom_owner' });
    expect(byOwner.map((d) => d.id)).toEqual(['rec-a1b2c3d4']);

    // Before consent, professional cannot see custom dataset
    const doc = {
      id: 'u-doc-1',
      username: 'dr_neuro_test',
      displayName: 'BS. Neuro Test',
      title: 'BS. CKI Thần kinh',
      specialty: 'Động kinh',
    };
    const beforeGrant = await repo.listAccessibleByProfessional(doc);
    expect(beforeGrant.some((d) => d.id === 'rec-a1b2c3d4')).toBe(false);

    // Grant consent + idempotent repeat grant
    const granted1 = await repo.grantConsent({
      datasetId: 'rec-a1b2c3d4',
      actor: { id: 'u-custom-1', username: 'custom_owner', displayName: 'Custom Owner' },
      grantee: doc,
      grantedAt: new Date('2026-12-25T10:05:00.000Z'),
      note: 'Grant 1',
    });
    expect(granted1.consentedProfessionals).toHaveLength(1);
    expect(granted1.accessHistory).toHaveLength(2);

    const granted2 = await repo.grantConsent({
      datasetId: 'rec-a1b2c3d4',
      actor: { id: 'u-custom-1', username: 'custom_owner', displayName: 'Custom Owner' },
      grantee: doc,
      grantedAt: new Date('2026-12-25T10:06:00.000Z'),
      note: 'Duplicate grant should be no-op',
    });
    expect(granted2.consentedProfessionals).toHaveLength(1);
    expect(granted2.accessHistory).toHaveLength(2);

    const afterGrant = await repo.listAccessibleByProfessional(doc);
    expect(afterGrant.some((d) => d.id === 'rec-a1b2c3d4')).toBe(true);

    // Record professional access
    const accessed = await repo.recordProfessionalAccess({
      datasetId: 'rec-a1b2c3d4',
      actor: { id: doc.id, username: doc.username, displayName: doc.displayName },
      occurredAt: new Date('2026-12-25T10:10:00.000Z'),
      note: 'Doctor viewed EEG',
    });
    expect(accessed.accessHistory[0]?.action).toBe('DATASET_ACCESSED');
    expect(accessed.accessHistory).toHaveLength(3);

    // Revoke consent
    const revoked = await repo.revokeConsent({
      datasetId: 'rec-a1b2c3d4',
      actor: { id: 'u-custom-1', username: 'custom_owner', displayName: 'Custom Owner' },
      professionalIdOrUsername: doc.username,
      revokedAt: new Date('2026-12-25T10:15:00.000Z'),
      note: 'Revoked after consult',
    });
    expect(revoked.consentedProfessionals).toEqual([]);
    expect(revoked.accessHistory[0]?.action).toBe('CONSENT_REVOKED');
    expect(revoked.accessHistory).toHaveLength(4);

    const afterRevoke = await repo.listAccessibleByProfessional(doc);
    expect(afterRevoke.some((d) => d.id === 'rec-a1b2c3d4')).toBe(false);
  });

  it('executes full JsonCommunityRepository contract including filtering and membership', async () => {
    const dir = makeTempDir();
    const stateFilePath = path.join(dir, 'communities.json');
    const repo = new JsonCommunityRepository({
      stateFilePath,
      persistenceEnabled: true,
      throwOnPersistError: true,
    });

    const all = await repo.listAll();
    expect(all.map((c) => c.id)).toEqual([
      'comm-01',
      'comm-02',
      'comm-03',
      'comm-04',
      'comm-05',
      'comm-06',
    ]);

    const clinical = await repo.listAll({ category: 'clinical' });
    expect(clinical.map((c) => c.id)).toEqual(['comm-01', 'comm-03']);

    const searched = await repo.listAll({ q: 'P300' });
    expect(searched.map((c) => c.id)).toEqual(['comm-02']);

    const found = await repo.findById('comm-03');
    expect(found?.dynamicMembersCount).toBe(0);

    const joined = await repo.addMember('comm-03', { id: 'u-1', username: 'Dr_Alice' });
    expect(joined.memberUsernames).toContain('dr_alice');
    expect(joined.dynamicMembersCount).toBe(1);

    const left = await repo.removeMember('comm-03', { id: 'u-1', username: 'dr_alice' });
    expect(left.memberUsernames).not.toContain('dr_alice');
    expect(left.dynamicMembersCount).toBe(0);
  });

  it('serializes 10 parallel create / addMember writes cleanly with zero leftover .tmp files', async () => {
    const dir = makeTempDir();
    const eegPath = path.join(dir, 'eeg_datasets.json');
    const commPath = path.join(dir, 'communities.json');

    const eegRepo = new JsonEegDatasetRepository({
      stateFilePath: eegPath,
      persistenceEnabled: true,
      throwOnPersistError: true,
    });
    const commRepo = new JsonCommunityRepository({
      stateFilePath: commPath,
      persistenceEnabled: true,
      throwOnPersistError: true,
    });

    await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        eegRepo.create(makeCreateInput(`rec-conc-${idx.toString().padStart(2, '0')}`)),
      ),
    );
    await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        commRepo.addMember('comm-03', {
          id: `user-conc-${idx}`,
          username: `member_${idx}`,
        }),
      ),
    );

    const eegRaw = JSON.parse(fs.readFileSync(eegPath, 'utf8')) as unknown[];
    expect(eegRaw).toHaveLength(13); // 3 seeded + 10 parallel creates

    const commRaw = JSON.parse(fs.readFileSync(commPath, 'utf8')) as Array<{
      id: string;
      memberUsernames: string[];
    }>;
    const comm03 = commRaw.find((c) => c.id === 'comm-03');
    expect(comm03?.memberUsernames).toHaveLength(10);

    const leftoverTmp = fs.readdirSync(dir).filter((name) => name.endsWith('.tmp'));
    expect(leftoverTmp).toEqual([]);
  });

  it('invokes onMalformedRecord with structured reason instead of silently discarding', async () => {
    const dir = makeTempDir();
    const eegPath = path.join(dir, 'malformed_eeg.json');
    const commPath = path.join(dir, 'malformed_comm.json');

    fs.writeFileSync(
      eegPath,
      JSON.stringify([
        makeSampleDataset('rec-valid-1'),
        {
          id: 'rec-bad-channels',
          ownerId: 'owner-1',
          ownerUsername: 'hoa_health',
          title: 'Broken channels',
          channelsCount: 0,
          consentedProfessionals: [],
          accessHistory: [],
        },
      ]),
      'utf8',
    );

    fs.writeFileSync(
      commPath,
      JSON.stringify([
        {
          id: 'comm-valid-1',
          code: 'COM-1',
          name: 'Valid Community',
          category: 'general',
          baseMembersCount: 10,
          memberUsernames: [],
          memberUserIds: [],
        },
        {
          id: 'comm-bad-cat',
          code: 'COM-2',
          name: 'Invalid Category',
          category: 'invalid_cat',
          baseMembersCount: 10,
        },
      ]),
      'utf8',
    );

    const eegWarnings: Array<{ index: number; id?: string; reason: string }> = [];
    const eegRepo = new JsonEegDatasetRepository({
      stateFilePath: eegPath,
      persistenceEnabled: true,
      onMalformedRecord: (info) => eegWarnings.push(info),
    });
    expect(eegWarnings).toEqual([
      { index: 1, id: 'rec-bad-channels', reason: 'invalid_channelsCount' },
    ]);
    expect(await eegRepo.findById('rec-valid-1')).not.toBeNull();
    expect(await eegRepo.findById('rec-bad-channels')).toBeNull();

    const commWarnings: Array<{ index: number; id?: string; reason: string }> = [];
    const commRepo = new JsonCommunityRepository({
      stateFilePath: commPath,
      persistenceEnabled: true,
      onMalformedRecord: (info) => commWarnings.push(info),
    });
    expect(commWarnings).toEqual([
      { index: 1, id: 'comm-bad-cat', reason: 'invalid_category' },
    ]);
    expect(await commRepo.findById('comm-valid-1')).not.toBeNull();
    expect(await commRepo.findById('comm-bad-cat')).toBeNull();
  });
});

describe('Phase 5C — 3. Shadow Verification Telemetry, Mismatch Matrix & PII Redaction', () => {
  it('1. records matchedComparisons=1 and emits 0 logs when matching (ignoring benign seed-* vs UUID diffs)', async () => {
    const dir = makeTempDir();
    const jsonEeg = new JsonEegDatasetRepository({
      stateFilePath: path.join(dir, 'eeg.json'),
      persistenceEnabled: true,
    });
    const jsonComm = new JsonCommunityRepository({
      stateFilePath: path.join(dir, 'comm.json'),
      persistenceEnabled: true,
    });

    const primaryRec = await jsonEeg.findById('rec-01');
    expect(primaryRec).not.toBeNull();
    const pgLikeRec: EegDatasetRecord = {
      ...structuredClone(primaryRec!),
      ownerId: '11111111-1111-4111-8111-111111111111',
      consentedProfessionals: primaryRec!.consentedProfessionals.map((c, i) => ({
        ...c,
        userId: `22222222-2222-4222-8222-22222222222${i}`,
      })),
    };

    const primaryComm = await jsonComm.findById('comm-01');
    expect(primaryComm).not.toBeNull();
    const pgLikeComm: CommunityDomainRecord = {
      ...structuredClone(primaryComm!),
      memberUserIds: [
        '33333333-3333-4333-8333-333333333331',
        '33333333-3333-4333-8333-333333333332',
      ],
    };

    const logs: ShadowLogEntry[] = [];
    const telemetry = new ShadowVerificationTelemetry({ logger: (e) => logs.push(e) });
    const eegShadow = makeMockEegShadowRepo({
      findById: async () => pgLikeRec,
    });
    const commShadow = makeMockCommunityShadowRepo({
      findById: async () => pgLikeComm,
    });

    const shadowEegRepo = new ShadowVerifyingEegDatasetRepository(jsonEeg, eegShadow, telemetry);
    const shadowCommRepo = new ShadowVerifyingCommunityRepository(jsonComm, commShadow, telemetry);

    const eegResult = await shadowEegRepo.findById('rec-01');
    expect(eegResult).toEqual(primaryRec);
    expect(telemetry.getSnapshot().matchedComparisons).toBe(1);
    expect(telemetry.getSnapshot().mismatchedComparisons).toBe(0);
    expect(logs).toHaveLength(0);

    const commResult = await shadowCommRepo.findById('comm-01');
    expect(commResult).toEqual(primaryComm);
    expect(telemetry.getSnapshot().matchedComparisons).toBe(2);
    expect(telemetry.getSnapshot().mismatchedComparisons).toBe(0);
    expect(logs).toHaveLength(0);
  });

  it('2-8. classifies all mismatch categories and shadow read errors accurately', async () => {
    const primaryRec = makeSampleDataset('rec-01');
    const primaryComm = makeSampleCommunity('comm-01');

    const cases: Array<{
      name: string;
      run: (
        eegShadowOverrides: Partial<IEegDatasetRepository>,
        commShadowOverrides: Partial<ICommunityRepository>,
        telemetry: ShadowVerificationTelemetry,
      ) => Promise<unknown>;
      expectedCategory: ShadowLogEntry['mismatches'][number]['category'];
      expectedPrimaryReturn: unknown;
    }> = [
      {
        name: 'MISSING_IN_POSTGRES',
        run: async (_e, _c, t) => {
          const primary = {
            adapterName: 'json',
            listByOwner: async () => [primaryRec],
            listAccessibleByProfessional: async () => [],
            findById: async () => primaryRec,
            create: async () => primaryRec,
            recordProfessionalAccess: async () => primaryRec,
            grantConsent: async () => primaryRec,
            revokeConsent: async () => primaryRec,
          } satisfies IEegDatasetRepository;
          const repo = new ShadowVerifyingEegDatasetRepository(
            primary,
            makeMockEegShadowRepo({ findById: async () => null }),
            t,
          );
          return repo.findById('rec-01');
        },
        expectedCategory: 'MISSING_IN_POSTGRES',
        expectedPrimaryReturn: primaryRec,
      },
      {
        name: 'EXTRA_IN_POSTGRES',
        run: async (_e, _c, t) => {
          const primary = {
            adapterName: 'json',
            listByOwner: async () => [],
            listAccessibleByProfessional: async () => [],
            findById: async () => null,
            create: async () => primaryRec,
            recordProfessionalAccess: async () => primaryRec,
            grantConsent: async () => primaryRec,
            revokeConsent: async () => primaryRec,
          } satisfies IEegDatasetRepository;
          const repo = new ShadowVerifyingEegDatasetRepository(
            primary,
            makeMockEegShadowRepo({ findById: async () => primaryRec }),
            t,
          );
          return repo.findById('rec-01');
        },
        expectedCategory: 'EXTRA_IN_POSTGRES',
        expectedPrimaryReturn: null,
      },
      {
        name: 'OWNERSHIP_MISMATCH',
        run: async (_e, _c, t) => {
          const primary = {
            adapterName: 'json',
            listByOwner: async () => [primaryRec],
            listAccessibleByProfessional: async () => [],
            findById: async () => primaryRec,
            create: async () => primaryRec,
            recordProfessionalAccess: async () => primaryRec,
            grantConsent: async () => primaryRec,
            revokeConsent: async () => primaryRec,
          } satisfies IEegDatasetRepository;
          const repo = new ShadowVerifyingEegDatasetRepository(
            primary,
            makeMockEegShadowRepo({
              findById: async () => ({ ...structuredClone(primaryRec), ownerUsername: 'other_user' }),
            }),
            t,
          );
          return repo.findById('rec-01');
        },
        expectedCategory: 'OWNERSHIP_MISMATCH',
        expectedPrimaryReturn: primaryRec,
      },
      {
        name: 'CONSENT_MISMATCH',
        run: async (_e, _c, t) => {
          const primary = {
            adapterName: 'json',
            listByOwner: async () => [primaryRec],
            listAccessibleByProfessional: async () => [],
            findById: async () => primaryRec,
            create: async () => primaryRec,
            recordProfessionalAccess: async () => primaryRec,
            grantConsent: async () => primaryRec,
            revokeConsent: async () => primaryRec,
          } satisfies IEegDatasetRepository;
          const repo = new ShadowVerifyingEegDatasetRepository(
            primary,
            makeMockEegShadowRepo({
              findById: async () => ({ ...structuredClone(primaryRec), consentedProfessionals: [] }),
            }),
            t,
          );
          return repo.findById('rec-01');
        },
        expectedCategory: 'CONSENT_MISMATCH',
        expectedPrimaryReturn: primaryRec,
      },
      {
        name: 'MEMBERSHIP_MISMATCH',
        run: async (_e, _c, t) => {
          const primary = {
            adapterName: 'json',
            listAll: async () => [primaryComm],
            findById: async () => primaryComm,
            addMember: async () => primaryComm,
            removeMember: async () => primaryComm,
          } satisfies ICommunityRepository;
          const repo = new ShadowVerifyingCommunityRepository(
            primary,
            makeMockCommunityShadowRepo({
              findById: async () => ({
                ...structuredClone(primaryComm),
                memberUsernames: ['dr_minh'],
                dynamicMembersCount: 1,
              }),
            }),
            t,
          );
          return repo.findById('comm-01');
        },
        expectedCategory: 'MEMBERSHIP_MISMATCH',
        expectedPrimaryReturn: primaryComm,
      },
      {
        name: 'TIMESTAMP_MISMATCH',
        run: async (_e, _c, t) => {
          const primary = {
            adapterName: 'json',
            listByOwner: async () => [primaryRec],
            listAccessibleByProfessional: async () => [],
            findById: async () => primaryRec,
            create: async () => primaryRec,
            recordProfessionalAccess: async () => primaryRec,
            grantConsent: async () => primaryRec,
            revokeConsent: async () => primaryRec,
          } satisfies IEegDatasetRepository;
          const diverging = structuredClone(primaryRec);
          diverging.consentedProfessionals[0]!.grantedAt = '2026-12-25T00:00:00.000Z';
          const repo = new ShadowVerifyingEegDatasetRepository(
            primary,
            makeMockEegShadowRepo({ findById: async () => diverging }),
            t,
          );
          return repo.findById('rec-01');
        },
        expectedCategory: 'TIMESTAMP_MISMATCH',
        expectedPrimaryReturn: primaryRec,
      },
      {
        name: 'SHADOW_READ_ERROR',
        run: async (_e, _c, t) => {
          const primary = {
            adapterName: 'json',
            listByOwner: async () => [primaryRec],
            listAccessibleByProfessional: async () => [],
            findById: async () => primaryRec,
            create: async () => primaryRec,
            recordProfessionalAccess: async () => primaryRec,
            grantConsent: async () => primaryRec,
            revokeConsent: async () => primaryRec,
          } satisfies IEegDatasetRepository;
          const repo = new ShadowVerifyingEegDatasetRepository(
            primary,
            makeMockEegShadowRepo({
              findById: async () => {
                throw new Error('PG_TIMEOUT patient@secret.test');
              },
            }),
            t,
          );
          return repo.findById('rec-01');
        },
        expectedCategory: 'SHADOW_READ_ERROR',
        expectedPrimaryReturn: primaryRec,
      },
    ];

    for (const c of cases) {
      const logs: ShadowLogEntry[] = [];
      const telemetry = new ShadowVerificationTelemetry({ logger: (e) => logs.push(e) });
      const returned = await c.run({}, {}, telemetry);
      expect(returned, c.name).toEqual(c.expectedPrimaryReturn);
      expect(logs, c.name).toHaveLength(1);
      expect(logs[0]?.mismatches[0]?.category, c.name).toBe(c.expectedCategory);
    }
  });

  it('9-11. enforces bounded logging cap, correlationId + PII redaction, zero mutation, and zero shadow writes', async () => {
    const dir = makeTempDir();
    const jsonEeg = new JsonEegDatasetRepository({
      stateFilePath: path.join(dir, 'eeg.json'),
      persistenceEnabled: true,
    });
    const jsonComm = new JsonCommunityRepository({
      stateFilePath: path.join(dir, 'comm.json'),
      persistenceEnabled: true,
    });

    // Seed dataset containing distinctive PII sentinels that must NEVER appear in shadow logs
    await jsonEeg.create({
      ...makeCreateInput('rec-pii-01'),
      patientCode: 'BN-SECRET-PII-999',
      clinicalNote: 'RAW_EEG_SECRET_NOTE_patient@secret.test_SuperSecretPassword123',
    });

    const logs: ShadowLogEntry[] = [];
    const telemetry = new ShadowVerificationTelemetry({
      maxLogsPerMinute: 2,
      logger: (e) => logs.push(e),
    });

    const eegShadow = makeMockEegShadowRepo({
      findById: async () => null, // triggers MISSING_IN_POSTGRES
      listByOwner: async () => [],
    });
    const commShadow = makeMockCommunityShadowRepo({
      findById: async () => null, // triggers MISSING_IN_POSTGRES
    });

    const shadowEegRepo = new ShadowVerifyingEegDatasetRepository(jsonEeg, eegShadow, telemetry);
    const shadowCommRepo = new ShadowVerifyingCommunityRepository(jsonComm, commShadow, telemetry);

    await runWithCorrelationId('req-test-5c-001', async () => {
      // 1st log emitted
      const res1 = await shadowEegRepo.findById('rec-pii-01');
      expect(res1?.clinicalNote).toBe(
        'RAW_EEG_SECRET_NOTE_patient@secret.test_SuperSecretPassword123',
      );

      // 2nd log emitted
      await shadowCommRepo.findById('comm-01');

      // 3rd..5th suppressed due to maxLogsPerMinute: 2
      await shadowEegRepo.findById('rec-01');
      await shadowEegRepo.findById('rec-02');
      await shadowCommRepo.findById('comm-02');
    });

    expect(logs).toHaveLength(2);
    expect(telemetry.getSnapshot().suppressedLogs).toBe(3);
    expect(logs[0]?.correlationId).toBe('req-test-5c-001');
    expect(logs[1]?.correlationId).toBe('req-test-5c-001');

    // PII redaction check
    const serializedLogs = JSON.stringify(logs);
    expect(serializedLogs).not.toContain('RAW_EEG_SECRET_NOTE');
    expect(serializedLogs).not.toContain('BN-SECRET-PII-999');
    expect(serializedLogs).not.toContain('patient@secret.test');
    expect(serializedLogs).not.toContain('SuperSecretPassword123');

    // Zero shadow writes on both read AND write operations
    await shadowEegRepo.create(makeCreateInput('rec-write-01'));
    await shadowEegRepo.grantConsent({
      datasetId: 'rec-write-01',
      actor: { id: 'owner-1', username: 'hoa_health', displayName: 'Nguyễn Thanh Hoa' },
      grantee: {
        id: 'dr-1',
        username: 'dr_minh',
        displayName: 'BS. Minh',
        title: 'BS. CKII',
        specialty: 'Thần kinh',
      },
      grantedAt: new Date('2026-12-25T10:30:00.000Z'),
      note: 'Grant in shadow_verify',
    });
    await shadowEegRepo.recordProfessionalAccess({
      datasetId: 'rec-write-01',
      actor: { id: 'dr-1', username: 'dr_minh', displayName: 'BS. Minh' },
      occurredAt: new Date('2026-12-25T10:31:00.000Z'),
      note: 'Access in shadow_verify',
    });
    await shadowEegRepo.revokeConsent({
      datasetId: 'rec-write-01',
      actor: { id: 'owner-1', username: 'hoa_health', displayName: 'Nguyễn Thanh Hoa' },
      professionalIdOrUsername: 'dr_minh',
      revokedAt: new Date('2026-12-25T10:32:00.000Z'),
      note: 'Revoke in shadow_verify',
    });
    await shadowCommRepo.addMember('comm-01', { id: 'u-shadow-1', username: 'dr_minh' });
    await shadowCommRepo.removeMember('comm-01', { id: 'u-shadow-1', username: 'dr_minh' });

    expect(eegShadow.createSpy).not.toHaveBeenCalled();
    expect(eegShadow.grantConsentSpy).not.toHaveBeenCalled();
    expect(eegShadow.recordProfessionalAccessSpy).not.toHaveBeenCalled();
    expect(eegShadow.revokeConsentSpy).not.toHaveBeenCalled();
    expect(commShadow.addMemberSpy).not.toHaveBeenCalled();
    expect(commShadow.removeMemberSpy).not.toHaveBeenCalled();
  });
});

describe('Phase 5C — 4. Express API Regression Under shadow_verify Mode', () => {
  beforeEach(resetDatabase);

  it('serves identical HTTP 200 DTOs and records x-request-id correlationId in shadow telemetry', async () => {
    const hoa = await registerUser({ username: 'hoa_health', displayName: 'Nguyễn Thanh Hoa' });

    // Baseline JSON mode responses
    const dir = makeTempDir();
    const jsonEegBaseline = new JsonEegDatasetRepository({
      stateFilePath: path.join(dir, 'eeg.json'),
      persistenceEnabled: true,
    });
    const jsonCommBaseline = new JsonCommunityRepository({
      stateFilePath: path.join(dir, 'comm.json'),
      persistenceEnabled: true,
    });

    setStateStoreBundleForTesting({
      mode: 'json',
      eegRepo: jsonEegBaseline,
      communityRepo: jsonCommBaseline,
      shadowTelemetry: new ShadowVerificationTelemetry(),
    });
    const baselineEegRes = await hoa.get('/api/eeg-datasets/my').expect(200);
    const baselineCommRes = await hoa.get('/api/communities').expect(200);

    // Swap to shadow_verify mode with diverging shadow (so mismatch log is emitted with correlationId)
    const logs: ShadowLogEntry[] = [];
    const telemetry = new ShadowVerificationTelemetry({ logger: (e) => logs.push(e) });
    const shadowEegRepo = new ShadowVerifyingEegDatasetRepository(
      jsonEegBaseline,
      makeMockEegShadowRepo({ listByOwner: async () => [] }),
      telemetry,
    );
    const shadowCommRepo = new ShadowVerifyingCommunityRepository(
      jsonCommBaseline,
      makeMockCommunityShadowRepo({ listAll: async () => [] }),
      telemetry,
    );

    setStateStoreBundleForTesting({
      mode: 'shadow_verify',
      eegRepo: shadowEegRepo,
      communityRepo: shadowCommRepo,
      shadowTelemetry: telemetry,
    });

    const shadowEegRes = await hoa.agent
      .get('/api/eeg-datasets/my')
      .set('x-request-id', 'corr-5c-api-test')
      .expect(200);
    const shadowCommRes = await hoa.agent
      .get('/api/communities')
      .set('x-request-id', 'corr-5c-api-test')
      .expect(200);

    expect(shadowEegRes.body).toEqual(baselineEegRes.body);
    expect(shadowCommRes.body).toEqual(baselineCommRes.body);

    expect(logs).toHaveLength(2);
    expect(logs.every((entry) => entry.correlationId === 'corr-5c-api-test')).toBe(true);
    expect(logs.map((entry) => entry.operation)).toEqual([
      'eeg.listByOwner',
      'community.listAll',
    ]);
  });
});
