import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../src/lib/errors.js';
import { prisma } from '../src/lib/prisma.js';
import {
  assertAuthorizedDatasetReference,
  assertDatasetOwnershipForListing,
  compensateCreatedPersonalDataset,
  DATASET_ID_FORMAT_REGEX,
  datasetIdSchema,
} from '../src/modules/eeg/eeg-access.service.js';
import {
  createNeuralSample,
  findRecentDuplicateNeuralSample,
} from '../src/modules/neural-db/neural-db.service.js';
import { createNeuralSampleSchema } from '../src/modules/neural-db/neural-db.schemas.js';
import { createConsultationSchema } from '../src/modules/consultations/consultations.schemas.js';
import { createConsultation } from '../src/modules/consultations/consultations.service.js';
import { createDataBankListingSchema } from '../src/modules/databank/databank.schemas.js';
import { createDataBankListing } from '../src/modules/databank/databank.service.js';
import {
  saveQeegAnalysisToPlatform,
  saveToPlatformSchema,
} from '../src/modules/qeeg/qeeg-save.service.js';
import type {
  CreateEegDatasetRepoInput,
  EegDatasetRecord,
  IEegDatasetRepository,
} from '../src/modules/state-store/eeg-dataset.repository.js';
import { JsonCommunityRepository } from '../src/modules/state-store/json-community.repository.js';
import { JsonEegDatasetRepository } from '../src/modules/state-store/json-eeg-dataset.repository.js';
import { PrismaEegDatasetRepository } from '../src/modules/state-store/prisma-eeg-dataset.repository.js';
import {
  ShadowVerificationTelemetry,
  ShadowVerifyingEegDatasetRepository,
  runWithCorrelationId,
} from '../src/modules/state-store/shadow-verifier.js';
import { setStateStoreBundleForTesting } from '../src/modules/state-store/state-store.registry.js';
import { registerUser, resetDatabase, type TestClient } from './helpers.js';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'phase5d-unit-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  setStateStoreBundleForTesting(null);
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

function makeCreateInput(id: string, ownerId = 'owner-1'): CreateEegDatasetRepoInput {
  return {
    id,
    owner: {
      id: ownerId,
      username: 'hoa_health',
      displayName: 'Nguyễn Thanh Hoa',
    },
    patientCode: 'BN-****99 (Ẩn danh)',
    title: `Bản ghi EEG ${id}`,
    date: '26/12/2026',
    recordedAt: new Date('2026-12-26T00:00:00.000Z'),
    duration: '15 phút 00 giây',
    samplingRate: '250 Hz',
    channelsCount: 8,
    montage: '10-20',
    filter: '0.5 - 70 Hz',
    status: 'RAW_RECORDING',
    clinicalNote: 'Ghi chú lâm sàng mẫu.',
    registrationNote: 'Đăng ký mẫu',
    registeredAt: new Date('2026-12-26T00:00:00.000Z'),
  };
}

function makeSampleSavePayload(overrides: Partial<{
  title: string;
  subjectCode: string;
  clinicalNote: string;
  dar: number;
  bsi: number;
  tar: number;
}> = {}) {
  return saveToPlatformSchema.parse({
    title: overrides.title ?? 'qEEG Epoch Test',
    clinicalCategory: 'VASCULAR_STROKE',
    groundTruthLabel: 'ISCHEMIC_STROKE',
    split: 'VALIDATION',
    ...(overrides.subjectCode ? { subjectCode: overrides.subjectCode } : {}),
    ...(overrides.clinicalNote ? { clinicalNote: overrides.clinicalNote } : {}),
    deidentifiedConfirmed: true,
    analysis: {
      samplingRateHz: 500,
      channelsCount: 6,
      montage: 'F3, F4, C3, C4, O1, O2',
      biomarkers: {
        meanDar: overrides.dar ?? 2.45,
        meanTar: overrides.tar ?? 1.32,
        meanBsi: overrides.bsi ?? 0.19,
        pri: 1.4,
        wpli: 0.35,
        signalQualityScore: 0.94,
        tpaLockoutTriggered: false,
      },
      bandPowers: { delta: 0.4, theta: 0.2, alpha: 0.25, beta: 0.15 },
      featureVector80: Array.from({ length: 80 }, (_, idx) => idx * 0.01),
      waveforms: {
        time: [0, 0.002],
        channels: ['F3', 'F4'],
        filtered: { F3: [1.1, 1.2], F4: [0.9, 1.0] },
      },
      engineSource: 'ts_dsp_fallback',
      featureSchemaVersion: 'ts_v1_6ch11_glob14',
    },
  });
}

function makeNeuralSampleInput(
  datasetId?: string | null,
  overrides: Partial<{ subjectCode: string; dar: number; bsi: number; tar: number }> = {},
) {
  return createNeuralSampleSchema.parse({
    ...(datasetId !== undefined ? { datasetId } : {}),
    subjectCode: overrides.subjectCode ?? 'BN-TEST-5D',
    clinicalCategory: 'VASCULAR_STROKE',
    groundTruthLabel: 'ISCHEMIC_STROKE',
    split: 'TRAIN',
    dar: overrides.dar ?? 2.45,
    bsi: overrides.bsi ?? 0.19,
    tar: overrides.tar ?? 1.32,
    spectralBands: { delta: 0.4, theta: 0.2, alpha: 0.25, beta: 0.15 },
    featureVector: Array.from({ length: 80 }, (_, idx) => idx * 0.01),
    waveformPreview: {
      time: [0, 0.002],
      channels: ['F3', 'F4'],
      filtered: { F3: [1.1, 1.2], F4: [0.9, 1.0] },
    },
    deidentifiedConfirmed: true,
  });
}

function makeNeuralSampleHttpPayload(
  datasetId?: unknown,
  overrides: Partial<{ subjectCode: string; dar: number; bsi: number; tar: number }> = {},
) {
  return {
    ...(datasetId !== undefined ? { datasetId } : {}),
    subjectCode: overrides.subjectCode ?? 'BN-HTTP-5D',
    clinicalCategory: 'VASCULAR_STROKE',
    groundTruthLabel: 'ISCHEMIC_STROKE',
    split: 'TRAIN',
    dar: overrides.dar ?? 2.45,
    bsi: overrides.bsi ?? 0.19,
    tar: overrides.tar ?? 1.32,
    spectralBands: { delta: 0.4, theta: 0.2, alpha: 0.25, beta: 0.15 },
    featureVector: Array.from({ length: 80 }, (_, idx) => idx * 0.01),
    waveformPreview: {
      time: [0, 0.002],
      channels: ['F3', 'F4'],
      filtered: { F3: [1.1, 1.2], F4: [0.9, 1.0] },
    },
    deidentifiedConfirmed: true,
  };
}

function makeConsultationHttpPayload(datasetId?: unknown) {
  return {
    ...(datasetId !== undefined ? { datasetId } : {}),
    title: 'Hội chẩn sóng não qEEG đột quỵ',
    symptomSummary: 'Đau đầu khởi phát cấp kèm giảm sóng Alpha vùng bán cầu trái.',
    clinicalCategory: 'VASCULAR_STROKE',
    bountyCredits: 0,
  };
}

function makeDataBankHttpPayload(datasetId?: unknown) {
  return {
    ...(datasetId !== undefined ? { datasetId } : {}),
    title: 'Bộ dữ liệu qEEG chuẩn hóa 6 kênh',
    summary: 'Tập dữ liệu qEEG đã khử danh tính và chuẩn hóa phổ tần số.',
    clinicalCategory: 'HARDWARE_BCI',
    methodologyNote: 'Ghi nhận ở tần số lấy mẫu 500 Hz với lọc thông dải 0.5-45 Hz.',
    sampleCount: 12,
    channelsSpec: '6 kênh (F3, F4, C3, C4, O1, O2)',
    samplingRateHz: 500,
    priceCredits: 0,
    previewMetrics: {
      meanDar: 1.45,
      meanBsi: 0.12,
      meanTar: 1.18,
      meanWpli: 0.34,
      dominantBand: 'Alpha',
    },
    payloadCsv: 'F3,F4,C3,C4,O1,O2\n1.1,1.2,0.9,1.0,1.4,1.3',
  };
}

async function verifyProfessionalInDb(userId: string, title = 'BS. CKII Thần kinh') {
  await prisma.professionalProfile.create({
    data: {
      userId,
      type: 'HEALTHCARE_PROFESSIONAL',
      title,
      specialty: 'Thần kinh học lâm sàng',
      verificationStatus: 'VERIFIED',
      verifiedAt: new Date('2026-01-15T00:00:00.000Z'),
    },
  });
}

async function createDatasetViaHttp(client: TestClient, title = 'Bản ghi EEG cá nhân') {
  const res = await client
    .post('/api/eeg-datasets', {
      title,
      channelsCount: 8,
    })
    .expect(201);
  return res.body.dataset as EegDatasetRecord;
}

describe('Phase 5D-C1 Step B — Referential Integrity Hardening (Unit & Repository)', () => {
  it('1. validates datasetId format regex and rejects malformed IDs across schemas', () => {
    expect(DATASET_ID_FORMAT_REGEX.test('rec-01')).toBe(true);
    expect(DATASET_ID_FORMAT_REGEX.test('rec-37783a0a')).toBe(true);
    expect(DATASET_ID_FORMAT_REGEX.test('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
    expect(DATASET_ID_FORMAT_REGEX.test('rec_alpha_09')).toBe(true);

    for (const bad of ['', '   ', '../etc', 'rec/01', 'rec 01', '-leading', '_leading', 'a'.repeat(81), 'rec.01']) {
      expect(datasetIdSchema.safeParse(bad).success).toBe(false);
    }

    expect(
      createNeuralSampleSchema.safeParse({
        ...makeNeuralSampleInput(null),
        datasetId: '../escape',
      }).success,
    ).toBe(false);

    expect(
      createConsultationSchema.safeParse({
        title: 'Hội chẩn qEEG đột quỵ',
        symptomSummary: 'Đau đầu và yếu nửa người phải khởi phát cấp.',
        clinicalCategory: 'VASCULAR_STROKE',
        datasetId: 'bad/id',
      }).success,
    ).toBe(false);

    expect(
      createDataBankListingSchema.safeParse({
        datasetId: 'bad id with spaces',
        title: 'Dataset Data Bank hợp lệ',
        summary: 'Tóm tắt dữ liệu sóng não chuẩn hóa 6 kênh.',
        clinicalCategory: 'HARDWARE_BCI',
        methodologyNote: 'Ghi nhận ở 500Hz với lọc thông dải.',
        sampleCount: 10,
        channelsSpec: '6 kênh',
        samplingRateHz: 500,
        priceCredits: 0,
        previewMetrics: { meanDar: 1, meanBsi: 0.1, meanTar: 1, meanWpli: 0.3, dominantBand: 'Alpha' },
        payloadCsv: 'F3,F4\n1,2',
      }).success,
    ).toBe(false);
  });

  it('2. rolls back JsonEegDatasetRepository in-memory state when strictPersist disk write fails & guards duplicate IDs', async () => {
    const dir = makeTempDir();
    const stateFilePath = path.join(dir, 'eeg_datasets.json');
    const repo = new JsonEegDatasetRepository({
      stateFilePath,
      persistenceEnabled: true,
      throwOnPersistError: false,
    });

    await expect(
      repo.create({ ...makeCreateInput('rec-01'), strictPersist: false }),
    ).rejects.toMatchObject({ code: 'DATASET_ID_ALREADY_EXISTS' });

    const writeSpy = vi
      .spyOn(fs.promises, 'writeFile')
      .mockRejectedValueOnce(new Error('ENOSPC: no space left on device'));

    await expect(
      repo.create({ ...makeCreateInput('rec-fail-strict'), strictPersist: true }),
    ).rejects.toThrow('ENOSPC');

    writeSpy.mockRestore();

    // Ghost entry must NOT remain in RAM or disk
    expect(await repo.findById('rec-fail-strict')).toBeNull();
  });

  it('3. JsonEegDatasetRepository.removeUnreferencedForCompensation is idempotent, checks owner & consent, and restores RAM on persist failure', async () => {
    const dir = makeTempDir();
    const stateFilePath = path.join(dir, 'eeg_datasets.json');
    const repo = new JsonEegDatasetRepository({
      stateFilePath,
      persistenceEnabled: true,
      throwOnPersistError: true,
    });

    await repo.create(makeCreateInput('rec-comp-1', 'owner-1'));
    expect(await repo.removeUnreferencedForCompensation({ datasetId: 'rec-comp-1', ownerId: 'other-owner' })).toBe(false);
    expect(await repo.findById('rec-comp-1')).not.toBeNull();

    // With consented professional, compensation refuses to delete
    await repo.create(makeCreateInput('rec-comp-2', 'owner-1'));
    await repo.grantConsent({
      datasetId: 'rec-comp-2',
      actor: { id: 'owner-1', username: 'hoa_health', displayName: 'Hoa' },
      grantee: {
        id: 'dr-1',
        username: 'dr_minh',
        displayName: 'BS. Minh',
        title: 'BS',
        specialty: 'Thần kinh',
      },
      grantedAt: new Date(),
      note: 'Grant',
    });
    expect(await repo.removeUnreferencedForCompensation({ datasetId: 'rec-comp-2', ownerId: 'owner-1' })).toBe(false);

    // If disk persist fails during compensation, record is restored in RAM & error thrown
    const writeSpy = vi
      .spyOn(fs.promises, 'writeFile')
      .mockRejectedValueOnce(new Error('EIO: disk failure'));
    await expect(
      repo.removeUnreferencedForCompensation({ datasetId: 'rec-comp-1', ownerId: 'owner-1' }),
    ).rejects.toThrow('EIO');
    expect(await repo.findById('rec-comp-1')).not.toBeNull();
    writeSpy.mockRestore();

    // Successful compensation removes and becomes idempotent on repeat
    expect(await repo.removeUnreferencedForCompensation({ datasetId: 'rec-comp-1', ownerId: 'owner-1' })).toBe(true);
    expect(await repo.findById('rec-comp-1')).toBeNull();
    expect(await repo.removeUnreferencedForCompensation({ datasetId: 'rec-comp-1', ownerId: 'owner-1' })).toBe(false);
  });

  it('4. ShadowVerifyingEegDatasetRepository forwards compensation EXCLUSIVELY to primary (never shadow)', async () => {
    const dir = makeTempDir();
    const jsonRepo = new JsonEegDatasetRepository({
      stateFilePath: path.join(dir, 'eeg_datasets.json'),
      persistenceEnabled: true,
    });
    await jsonRepo.create(makeCreateInput('rec-shadow-comp', 'owner-1'));

    const shadowCompSpy = vi.fn(async () => true);
    const shadowRepo: IEegDatasetRepository = {
      adapterName: 'mock-shadow',
      listByOwner: async () => [],
      listAccessibleByProfessional: async () => [],
      findById: async () => null,
      create: async (i) => jsonRepo.create(i),
      recordProfessionalAccess: async (i) => jsonRepo.recordProfessionalAccess(i),
      grantConsent: async (i) => jsonRepo.grantConsent(i),
      revokeConsent: async (i) => jsonRepo.revokeConsent(i),
      removeUnreferencedForCompensation: shadowCompSpy,
    };

    const verifying = new ShadowVerifyingEegDatasetRepository(
      jsonRepo,
      shadowRepo,
      new ShadowVerificationTelemetry(),
    );

    const removed = await verifying.removeUnreferencedForCompensation({
      datasetId: 'rec-shadow-comp',
      ownerId: 'owner-1',
    });
    expect(removed).toBe(true);
    expect(shadowCompSpy).not.toHaveBeenCalled();
    expect(await jsonRepo.findById('rec-shadow-comp')).toBeNull();
  });

  it('5. PrismaEegDatasetRepository acquires FOR SHARE lock in findByIdWithTransaction and omits compensation method', async () => {
    const queryRawSpy = vi.fn(
      async (_strings: TemplateStringsArray, ..._values: unknown[]) => [{ id: 'rec-pg-1' }],
    );
    const findFirstSpy = vi.fn(async () => null);
    const fakeTx = {
      $queryRaw: queryRawSpy,
      eegDataset: { findFirst: findFirstSpy },
    };
    const pgRepo = new PrismaEegDatasetRepository({} as unknown as PrismaClient);

    expect('removeUnreferencedForCompensation' in pgRepo).toBe(false);

    await pgRepo.findByIdWithTransaction(
      fakeTx as unknown as Parameters<PrismaEegDatasetRepository['findByIdWithTransaction']>[0],
      'rec-pg-1',
      { lockForShare: true },
    );

    expect(queryRawSpy).toHaveBeenCalledTimes(1);
    const sqlSegments = queryRawSpy.mock.calls[0]?.[0];
    expect(sqlSegments).toBeDefined();
    expect(Array.from(sqlSegments!).join('?')).toContain('FOR SHARE');
    expect(findFirstSpy).toHaveBeenCalledTimes(1);
  });

  it('6. assertAuthorizedDatasetReference enforces malformed 400, anti-enumeration 403, OWNER_ONLY, and OWNER_OR_CONSENTED_VERIFIED_PRO', async () => {
    const dir = makeTempDir();
    const jsonRepo = new JsonEegDatasetRepository({
      stateFilePath: path.join(dir, 'eeg_datasets.json'),
      persistenceEnabled: true,
    });
    await jsonRepo.create(makeCreateInput('rec-owned-1', 'u-owner'));
    await jsonRepo.grantConsent({
      datasetId: 'rec-owned-1',
      actor: { id: 'u-owner', username: 'hoa_health', displayName: 'Hoa' },
      grantee: {
        id: 'u-doc',
        username: 'dr_minh',
        displayName: 'BS. Minh',
        title: 'BS',
        specialty: 'Thần kinh',
      },
      grantedAt: new Date(),
      note: 'Grant',
    });

    setStateStoreBundleForTesting({
      mode: 'json',
      eegRepo: jsonRepo,
      communityRepo: new JsonCommunityRepository({ persistenceEnabled: false }),
      shadowTelemetry: new ShadowVerificationTelemetry(),
    });

    await expect(
      assertAuthorizedDatasetReference({ datasetId: '../bad', actorUserId: 'u-owner' }),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_DATASET_ID' });

    vi.spyOn(prisma.user, 'findUnique').mockImplementation((async (args: { where: { id: string } }) => {
      if (args.where.id === 'u-owner') return { id: 'u-owner', username: 'hoa_health' } as never;
      if (args.where.id === 'u-other') return { id: 'u-other', username: 'other_user' } as never;
      if (args.where.id === 'u-doc') return { id: 'u-doc', username: 'dr_minh' } as never;
      return null;
    }) as never);

    // Nonexistent dataset vs unauthorized dataset produce identical 403 anti-enumeration error
    let errNonExistent: AppError | undefined;
    let errUnauthorized: AppError | undefined;
    try {
      await assertAuthorizedDatasetReference({ datasetId: 'rec-does-not-exist', actorUserId: 'u-other' });
    } catch (e) {
      errNonExistent = e as AppError;
    }
    try {
      await assertAuthorizedDatasetReference({ datasetId: 'rec-owned-1', actorUserId: 'u-other' });
    } catch (e) {
      errUnauthorized = e as AppError;
    }
    expect(errNonExistent?.status).toBe(403);
    expect(errUnauthorized?.status).toBe(403);
    expect(errNonExistent?.code).toBe(errUnauthorized?.code);
    expect(errNonExistent?.message).toBe(errUnauthorized?.message);

    // OWNER_ONLY rejects consented doctor
    await expect(
      assertAuthorizedDatasetReference({
        datasetId: 'rec-owned-1',
        actorUserId: 'u-doc',
        policy: 'OWNER_ONLY',
      }),
    ).rejects.toMatchObject({ status: 403, code: 'DATASET_REFERENCE_FORBIDDEN' });

    // OWNER_OR_CONSENTED_VERIFIED_PRO allows consented verified doctor, blocks unverified
    const profFindSpy = vi
      .spyOn(prisma.professionalProfile, 'findFirst')
      .mockResolvedValueOnce({ id: 'prof-1' } as never)
      .mockResolvedValueOnce(null as never);

    const allowed = await assertAuthorizedDatasetReference({
      datasetId: 'rec-owned-1',
      actorUserId: 'u-doc',
      policy: 'OWNER_OR_CONSENTED_VERIFIED_PRO',
    });
    expect(allowed.id).toBe('rec-owned-1');

    await expect(
      assertAuthorizedDatasetReference({
        datasetId: 'rec-owned-1',
        actorUserId: 'u-doc',
        policy: 'OWNER_OR_CONSENTED_VERIFIED_PRO',
      }),
    ).rejects.toMatchObject({ status: 403, code: 'DATASET_REFERENCE_FORBIDDEN' });
    expect(profFindSpy).toHaveBeenCalledTimes(2);

    // assertDatasetOwnershipForListing preserves DATA_OWNER_CONSENT_REQUIRED
    await expect(assertDatasetOwnershipForListing('rec-owned-1', 'u-other')).rejects.toMatchObject({
      status: 403,
      code: 'DATA_OWNER_CONSENT_REQUIRED',
    });
  });

  it('7. createNeuralSample, createConsultation, and createDataBankListing block unauthorized/missing datasetId before insert', async () => {
    const dir = makeTempDir();
    const jsonRepo = new JsonEegDatasetRepository({
      stateFilePath: path.join(dir, 'eeg_datasets.json'),
      persistenceEnabled: true,
    });
    await jsonRepo.create(makeCreateInput('rec-other-owner', 'u-owner'));

    setStateStoreBundleForTesting({
      mode: 'json',
      eegRepo: jsonRepo,
      communityRepo: new JsonCommunityRepository({ persistenceEnabled: false }),
      shadowTelemetry: new ShadowVerificationTelemetry(),
    });

    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue({
      id: 'u-intruder',
      username: 'intruder',
    } as never);
    vi.spyOn(prisma.professionalProfile, 'findFirst').mockResolvedValue({ id: 'prof-1' } as never);

    const sampleCreateSpy = vi.spyOn(prisma.neuralTrainingSample, 'create');
    await expect(
      createNeuralSample('u-intruder', makeNeuralSampleInput('rec-other-owner')),
    ).rejects.toMatchObject({ status: 403, code: 'DATASET_REFERENCE_FORBIDDEN' });
    expect(sampleCreateSpy).not.toHaveBeenCalled();

    const txSpy = vi.spyOn(prisma, '$transaction').mockImplementation((async (fn: (tx: unknown) => Promise<unknown>) => {
      const fakeTx = {
        user: {
          findUnique: async () => ({ id: 'u-intruder', username: 'intruder' }),
        },
        consultationTicket: {
          create: vi.fn(),
        },
      };
      return fn(fakeTx);
    }) as never);

    await expect(
      createConsultation('u-intruder', {
        title: 'Hội chẩn qEEG với dataset lạ',
        symptomSummary: 'Kiểm tra từ chối tham chiếu trái phép datasetId.',
        clinicalCategory: 'VASCULAR_STROKE',
        bountyCredits: 0,
        datasetId: 'rec-other-owner',
      }),
    ).rejects.toMatchObject({ status: 403, code: 'DATASET_REFERENCE_FORBIDDEN' });
    expect(txSpy).toHaveBeenCalledTimes(1);

    // Null datasetId preserves null cleanly without calling dataset repository
    vi.spyOn(prisma.neuralTrainingSample, 'findMany').mockResolvedValueOnce([] as never);
    const nullCreateSpy = vi
      .spyOn(prisma.neuralTrainingSample, 'create')
      .mockResolvedValueOnce({
        id: 'sample-null-ds',
        datasetId: null,
        uploaderId: 'u-intruder',
        subjectCode: 'BN-TEST-5D',
        clinicalCategory: 'VASCULAR_STROKE',
        groundTruthLabel: 'ISCHEMIC_STROKE',
        split: 'TRAIN',
        samplingRateHz: 500,
        channelsCount: 6,
        montage: 'F3, F4',
        signalQualityScore: 0.95,
        dar: 2.45,
        bsi: 0.19,
        tar: 1.32,
        pri: 0,
        wpli: 0.3,
        tpaLockoutTriggered: false,
        spectralBandsJson: JSON.stringify({ delta: 0.4, theta: 0.2, alpha: 0.25, beta: 0.15 }),
        featureVectorJson: JSON.stringify([0.1]),
        waveformPreviewJson: JSON.stringify({ time: [0], channels: ['F3'], filtered: { F3: [1] } }),
        verifiedById: null,
        deidentifiedConfirmed: true,
        createdAt: new Date('2026-12-26T00:00:00.000Z'),
        uploader: { id: 'u-intruder', username: 'intruder', displayName: 'Intruder', avatarUrl: null, professionalProfiles: [] },
        verifiedBy: null,
      } as never);
    const nullRes = await createNeuralSample('u-intruder', makeNeuralSampleInput(null));
    expect(nullRes.datasetId).toBeNull();
    expect(nullCreateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ datasetId: null }),
      }),
    );

    const listingCreateSpy = vi.spyOn(prisma.dataBankListing, 'create');
    await expect(
      createDataBankListing('u-intruder', {
        datasetId: 'rec-other-owner',
        title: 'Rao bán dataset người khác',
        summary: 'Phải bị chặn trước khi tạo listing.',
        clinicalCategory: 'HARDWARE_BCI',
        methodologyNote: 'Ghi ở 500 Hz, lọc thông dải.',
        sampleCount: 10,
        channelsSpec: '6 kênh',
        samplingRateHz: 500,
        priceCredits: 0,
        previewMetrics: { meanDar: 1, meanBsi: 0.1, meanTar: 1, meanWpli: 0.3, dominantBand: 'Alpha' },
        payloadCsv: 'F3,F4\n1,2',
      }),
    ).rejects.toMatchObject({ status: 403, code: 'DATA_OWNER_CONSENT_REQUIRED' });
    expect(listingCreateSpy).not.toHaveBeenCalled();
  });

  it('8. saveQeegAnalysisToPlatform handles 24h dedup without orphan dataset, PG atomic tx, strictPersist abort, and JSON compensation', async () => {
    const body = makeSampleSavePayload();
    const datasetRec: EegDatasetRecord = {
      id: 'rec-save-1',
      ownerId: 'u-1',
      ownerUsername: 'hoa_health',
      patientCode: 'BN-****11 (Ẩn danh)',
      title: body.title,
      date: '26/12/2026',
      duration: '10 giây (qEEG Epoch)',
      samplingRate: '500 Hz',
      channelsCount: 6,
      montage: body.analysis.montage,
      filter: '0.5 - 45 Hz · Notch 50 Hz · CAR',
      status: 'RAW_RECORDING',
      clinicalNote: 'Note',
      consentedProfessionals: [],
      accessHistory: [],
    };
    const fakeSampleRow = {
      id: 'sample-uuid-1',
      datasetId: 'rec-save-1',
      uploaderId: 'u-1',
      subjectCode: 'BN-****11 (Ẩn danh)',
      clinicalCategory: body.clinicalCategory,
      groundTruthLabel: body.groundTruthLabel,
      split: body.split,
      samplingRateHz: 500,
      channelsCount: 6,
      montage: body.analysis.montage,
      signalQualityScore: 0.94,
      dar: 2.45,
      bsi: 0.19,
      tar: 1.32,
      pri: 1.4,
      wpli: 0.35,
      tpaLockoutTriggered: false,
      spectralBandsJson: JSON.stringify({ ...body.analysis.bandPowers, _meta: { engineSource: 'ts_dsp_fallback', featureSchemaVersion: 'ts_v1_6ch11_glob14' } }),
      featureVectorJson: JSON.stringify(body.analysis.featureVector80),
      waveformPreviewJson: JSON.stringify(body.analysis.waveforms),
      verifiedById: null,
      deidentifiedConfirmed: true,
      createdAt: new Date('2026-12-26T00:00:00.000Z'),
      uploader: { id: 'u-1', username: 'hoa_health', displayName: 'Hoa', avatarUrl: null, professionalProfiles: [] },
      verifiedBy: null,
    };

    // A) 24h dedup retry with live owned dataset creates ZERO new dataset
    const createDatasetSpy = vi.fn();
    const dedupRes = await saveQeegAnalysisToPlatform('u-1', body, {
      getBackendMode: () => 'json',
      findRecentDuplicate: async () => fakeSampleRow as never,
      findDatasetById: async () => datasetRec,
      createDataset: createDatasetSpy,
    });
    expect(dedupRes.deduplicated).toBe(true);
    expect(dedupRes.dataset.id).toBe('rec-save-1');
    expect(dedupRes.sample.datasetId).toBe('rec-save-1');
    expect(createDatasetSpy).not.toHaveBeenCalled();

    // B) JSON strictPersist disk failure aborts BEFORE createSample is called
    const createSampleOnPersistFail = vi.fn();
    await expect(
      saveQeegAnalysisToPlatform('u-1', body, {
        getBackendMode: () => 'json',
        findRecentDuplicate: async () => null,
        createDataset: async () => {
          throw new Error('DISK_FULL');
        },
        createSample: createSampleOnPersistFail,
      }),
    ).rejects.toThrow('DISK_FULL');
    expect(createSampleOnPersistFail).not.toHaveBeenCalled();

    // B2) 24h dedup when existing duplicate has null datasetId passes skipDedup: true so dataset.id === sample.datasetId
    const orphanDupSample = { ...fakeSampleRow, datasetId: null };
    const createSampleOnNullDup = vi.fn(async () => ({
      ...fakeSampleRow,
      datasetId: 'rec-save-1',
      featureVector: [],
      spectralBands: { delta: 0, theta: 0, alpha: 0, beta: 0 },
      waveformPreview: { time: [], channels: [], filtered: {} },
      engineSource: 'ts_dsp_fallback' as const,
      featureSchemaVersion: 'ts_v1_6ch11_glob14',
    }));
    const nullDupRes = await saveQeegAnalysisToPlatform('u-1', body, {
      getBackendMode: () => 'json',
      findRecentDuplicate: async () => orphanDupSample as never,
      createDataset: async () => datasetRec,
      createSample: createSampleOnNullDup as never,
    });
    expect(nullDupRes.deduplicated).toBe(false);
    expect(createSampleOnNullDup).toHaveBeenCalledWith(
      'u-1',
      expect.objectContaining({ datasetId: 'rec-save-1' }),
      expect.objectContaining({ validatedDataset: datasetRec, skipDedup: true }),
    );

    // C) JSON sample failure triggers idempotent compensation and rethrows original error
    const compensateSpy = vi.fn(async () => true);
    await expect(
      saveQeegAnalysisToPlatform('u-1', body, {
        getBackendMode: () => 'json',
        findRecentDuplicate: async () => null,
        createDataset: async () => datasetRec,
        createSample: async () => {
          throw new AppError(500, 'SAMPLE_INSERT_FAILED', 'Simulated PG sample failure');
        },
        compensateDataset: compensateSpy,
      }),
    ).rejects.toMatchObject({ code: 'SAMPLE_INSERT_FAILED' });
    expect(compensateSpy).toHaveBeenCalledWith('rec-save-1', 'u-1');

    // D) Compensation failure emits PII-free structured error log & rethrows original sample error
    const compLogs: unknown[] = [];
    await runWithCorrelationId('corr-5d-comp-fail', async () => {
      await expect(
        saveQeegAnalysisToPlatform('u-1', body, {
          getBackendMode: () => 'json',
          findRecentDuplicate: async () => null,
          createDataset: async () => datasetRec,
          createSample: async () => {
            throw new AppError(500, 'SAMPLE_INSERT_FAILED', 'Original error');
          },
          compensateDataset: async () => {
            throw new Error('COMP_DISK_ERROR_SENSITIVE_clinicalNote_ignored');
          },
          logCompensationError: (entry) => compLogs.push(entry),
        }),
      ).rejects.toMatchObject({ code: 'SAMPLE_INSERT_FAILED', message: 'Original error' });
    });
    expect(compLogs).toEqual([
      {
        event: 'save_to_platform_compensation_failed',
        datasetId: 'rec-save-1',
        correlationId: 'corr-5d-comp-fail',
        errorName: 'Error',
      },
    ]);

    // E) PG mode executes single atomic $transaction
    const fakeTx = {} as never;
    const txRunSpy = vi.fn(async (fn: (tx: never) => Promise<unknown>) => fn(fakeTx));
    const createInTxSpy = vi.fn(async () => datasetRec);
    const createSamplePgSpy = vi.fn(async () => ({ ...fakeSampleRow, featureVector: [], spectralBands: { delta: 0, theta: 0, alpha: 0, beta: 0 }, waveformPreview: { time: [], channels: [], filtered: {} }, engineSource: 'ts_dsp_fallback' as const, featureSchemaVersion: 'ts_v1_6ch11_glob14' }));
    await saveQeegAnalysisToPlatform('u-1', body, {
      db: { $transaction: txRunSpy } as unknown as PrismaClient,
      getBackendMode: () => 'postgres',
      findRecentDuplicate: async () => null,
      prepareDatasetInput: async () => makeCreateInput('rec-save-1', 'u-1'),
      createDatasetInTx: createInTxSpy,
      createSample: createSamplePgSpy as never,
    });
    expect(txRunSpy).toHaveBeenCalledTimes(1);
    expect(createInTxSpy).toHaveBeenCalledWith(fakeTx, expect.objectContaining({ id: 'rec-save-1' }));
    expect(createSamplePgSpy).toHaveBeenCalledWith(
      'u-1',
      expect.objectContaining({ datasetId: 'rec-save-1' }),
      expect.objectContaining({ tx: fakeTx, validatedDataset: datasetRec, skipDedup: false }),
    );
    void findRecentDuplicateNeuralSample;
  });
});

describe('Phase 5D-C1 — Real Supertest HTTP Integration & Failure Injection (JSON Mode)', () => {
  let activeTempDir = '';
  let eegStatePath = '';
  let commStatePath = '';
  let jsonEegRepo: JsonEegDatasetRepository;

  beforeEach(async () => {
    await resetDatabase();
    activeTempDir = makeTempDir('phase5d-http-');
    eegStatePath = path.join(activeTempDir, 'eeg_datasets.json');
    commStatePath = path.join(activeTempDir, 'communities.json');
    jsonEegRepo = new JsonEegDatasetRepository({
      stateFilePath: eegStatePath,
      persistenceEnabled: true,
      throwOnPersistError: true,
    });
    setStateStoreBundleForTesting({
      mode: 'json',
      eegRepo: jsonEegRepo,
      communityRepo: new JsonCommunityRepository({
        stateFilePath: commStatePath,
        persistenceEnabled: true,
      }),
      shadowTelemetry: new ShadowVerificationTelemetry(),
    });
  });

  it('HTTP 1: POST /api/neural-db/samples enforces owned, anti-enumeration 403, null/omitted, malformed 400, and retry/dedup guards', async () => {
    const owner = await registerUser({ username: 'ndb_owner' });
    const other = await registerUser({ username: 'ndb_other' });
    const ownedDs = await createDatasetViaHttp(owner, 'Owned Neural DB Dataset');

    // 1. Existing authorized owned dataset -> 201
    const okRes = await owner
      .post('/api/neural-db/samples', makeNeuralSampleHttpPayload(ownedDs.id, { subjectCode: 'BN-HTTP-OK', dar: 2.11 }))
      .expect(201);
    expect(okRes.body.sample.datasetId).toBe(ownedDs.id);
    expect(await prisma.neuralTrainingSample.count()).toBe(1);

    // 2. Nonexistent dataset vs unauthorized dataset -> identical 403 DATASET_REFERENCE_FORBIDDEN & 0 rows added
    const nonExistRes = await other
      .post('/api/neural-db/samples', makeNeuralSampleHttpPayload('rec-doesnotexist', { subjectCode: 'BN-NE', dar: 3.11 }))
      .expect(403);
    expect(nonExistRes.body.error.code).toBe('DATASET_REFERENCE_FORBIDDEN');

    const unauthRes = await other
      .post('/api/neural-db/samples', makeNeuralSampleHttpPayload(ownedDs.id, { subjectCode: 'BN-UNAUTH', dar: 3.22 }))
      .expect(403);
    expect(unauthRes.body.error.code).toBe('DATASET_REFERENCE_FORBIDDEN');
    expect(unauthRes.body.error.message).toBe(nonExistRes.body.error.message);
    expect(await prisma.neuralTrainingSample.count()).toBe(1);

    // 3. null dataset & omitted dataset -> 201, datasetId === null
    const nullRes = await owner
      .post('/api/neural-db/samples', makeNeuralSampleHttpPayload(null, { subjectCode: 'BN-NULL', dar: 4.11 }))
      .expect(201);
    expect(nullRes.body.sample.datasetId).toBeNull();

    const omittedRes = await owner
      .post('/api/neural-db/samples', makeNeuralSampleHttpPayload(undefined, { subjectCode: 'BN-OMIT', dar: 4.22 }))
      .expect(201);
    expect(omittedRes.body.sample.datasetId).toBeNull();
    expect(await prisma.neuralTrainingSample.count()).toBe(3);

    // 4. Malformed dataset IDs -> 400, 0 rows added
    for (const bad of ['', '   ', '../evil', 'rec 01', 'a'.repeat(81)]) {
      const badRes = await owner
        .post('/api/neural-db/samples', makeNeuralSampleHttpPayload(bad, { subjectCode: 'BN-BAD', dar: 5.11 }))
        .expect(400);
      expect(badRes.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await prisma.neuralTrainingSample.count()).toBe(3);

    // 5. Duplicate/retry with valid owned dataset -> returns existing sample cleanly without duplicate
    const retryValidRes = await owner
      .post('/api/neural-db/samples', makeNeuralSampleHttpPayload(ownedDs.id, { subjectCode: 'BN-HTTP-OK', dar: 2.11 }))
      .expect(201);
    expect(retryValidRes.body.sample.id).toBe(okRes.body.sample.id);
    expect(retryValidRes.body.sample.datasetId).toBe(ownedDs.id);
    expect(await prisma.neuralTrainingSample.count()).toBe(3);

    // 6. Duplicate/retry matching existing sample payload but passing nonexistent or unauthorized datasetId -> STILL 403!
    const otherDs = await createDatasetViaHttp(other, 'Other User Dataset');
    const retryNonExist = await owner
      .post('/api/neural-db/samples', makeNeuralSampleHttpPayload('rec-doesnotexist', { subjectCode: 'BN-HTTP-OK', dar: 2.11 }))
      .expect(403);
    expect(retryNonExist.body.error.code).toBe('DATASET_REFERENCE_FORBIDDEN');

    const retryUnauth = await owner
      .post('/api/neural-db/samples', makeNeuralSampleHttpPayload(otherDs.id, { subjectCode: 'BN-HTTP-OK', dar: 2.11 }))
      .expect(403);
    expect(retryUnauth.body.error.code).toBe('DATASET_REFERENCE_FORBIDDEN');
    expect(await prisma.neuralTrainingSample.count()).toBe(3);
  });

  it('HTTP 2: POST /api/consultations enforces owned 201, anti-enumeration 403, null/omitted 201, and malformed 400', async () => {
    const owner = await registerUser({ username: 'cons_owner' });
    const other = await registerUser({ username: 'cons_other' });
    const ownedDs = await createDatasetViaHttp(owner, 'Consultation Owned EEG');

    // 1. Existing authorized owned dataset -> 201
    const okRes = await owner
      .post('/api/consultations', makeConsultationHttpPayload(ownedDs.id))
      .expect(201);
    expect(okRes.body.ticket.datasetId).toBe(ownedDs.id);
    expect(await prisma.consultationTicket.count()).toBe(1);

    // 2. Nonexistent dataset -> 403 DATASET_REFERENCE_FORBIDDEN (0 tickets added)
    const nonExistRes = await other
      .post('/api/consultations', makeConsultationHttpPayload('rec-doesnotexist'))
      .expect(403);
    expect(nonExistRes.body.error.code).toBe('DATASET_REFERENCE_FORBIDDEN');

    // 3. Unauthorized dataset (another user's EEG) -> identical 403 DATASET_REFERENCE_FORBIDDEN (0 tickets added)
    const unauthRes = await other
      .post('/api/consultations', makeConsultationHttpPayload(ownedDs.id))
      .expect(403);
    expect(unauthRes.body.error.code).toBe('DATASET_REFERENCE_FORBIDDEN');
    expect(unauthRes.body.error.message).toBe(nonExistRes.body.error.message);
    expect(await prisma.consultationTicket.count()).toBe(1);

    // 4. null & omitted dataset -> 201, datasetId === null
    const nullRes = await owner
      .post('/api/consultations', makeConsultationHttpPayload(null))
      .expect(201);
    expect(nullRes.body.ticket.datasetId).toBeNull();

    const omittedRes = await owner
      .post('/api/consultations', makeConsultationHttpPayload(undefined))
      .expect(201);
    expect(omittedRes.body.ticket.datasetId).toBeNull();
    expect(await prisma.consultationTicket.count()).toBe(3);

    // 5. Malformed dataset IDs -> 400 (0 tickets added)
    for (const bad of ['../etc', 'rec-01;--']) {
      const badRes = await owner
        .post('/api/consultations', makeConsultationHttpPayload(bad))
        .expect(400);
      expect(badRes.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await prisma.consultationTicket.count()).toBe(3);
  });

  it('HTTP 3: POST /api/databank enforces verified owner 201, anti-enumeration 403 DATA_OWNER_CONSENT_REQUIRED, malformed 400, and null 201', async () => {
    const ownerPro = await registerUser({ username: 'db_owner_pro' });
    const otherPro = await registerUser({ username: 'db_other_pro' });
    await verifyProfessionalInDb(ownerPro.user.id, 'BS. Chủ sở hữu DataBank');
    await verifyProfessionalInDb(otherPro.user.id, 'BS. Người ngoài DataBank');

    const ownedDs = await createDatasetViaHttp(ownerPro, 'DataBank Owned Dataset');

    // 1. Verified owner with owned dataset -> 201
    const okRes = await ownerPro
      .post('/api/databank', makeDataBankHttpPayload(ownedDs.id))
      .expect(201);
    expect(okRes.body.listing.datasetId).toBe(ownedDs.id);
    expect(await prisma.dataBankListing.count()).toBe(1);

    // 2. Verified non-owner with another user's dataset -> 403 DATA_OWNER_CONSENT_REQUIRED
    const unauthRes = await otherPro
      .post('/api/databank', makeDataBankHttpPayload(ownedDs.id))
      .expect(403);
    expect(unauthRes.body.error.code).toBe('DATA_OWNER_CONSENT_REQUIRED');

    // 3. Nonexistent dataset -> identical 403 DATA_OWNER_CONSENT_REQUIRED (anti-enumeration)
    const nonExistRes = await otherPro
      .post('/api/databank', makeDataBankHttpPayload('rec-doesnotexist'))
      .expect(403);
    expect(nonExistRes.body.error.code).toBe('DATA_OWNER_CONSENT_REQUIRED');
    expect(nonExistRes.body.error.message).toBe(unauthRes.body.error.message);
    expect(await prisma.dataBankListing.count()).toBe(1);

    // 4. Malformed dataset ID -> 400
    const badRes = await ownerPro
      .post('/api/databank', makeDataBankHttpPayload('../bad-id'))
      .expect(400);
    expect(badRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(await prisma.dataBankListing.count()).toBe(1);

    // 5. null dataset -> 201, datasetId === null
    const nullRes = await ownerPro
      .post('/api/databank', makeDataBankHttpPayload(null))
      .expect(201);
    expect(nullRes.body.listing.datasetId).toBeNull();
    expect(await prisma.dataBankListing.count()).toBe(2);
  });

  it('HTTP 4: POST /api/qeeg/save-to-platform (JSON mode) creates linked dataset+sample and avoids orphan datasets on duplicate retry', async () => {
    const owner = await registerUser({ username: 'qeeg_json_owner' });
    const payload = makeSampleSavePayload({ title: 'qEEG JSON Save Integration', subjectCode: 'BN-QEEG-01' });

    const firstRes = await owner.post('/api/qeeg/save-to-platform', payload).expect(201);
    const datasetId1 = firstRes.body.dataset.id as string;
    const sampleId1 = firstRes.body.sample.id as string;
    expect(firstRes.body.sample.datasetId).toBe(datasetId1);

    // Both exist in repo (RAM + disk JSON) & PostgreSQL
    const repoRec = await jsonEegRepo.findById(datasetId1);
    expect(repoRec?.id).toBe(datasetId1);
    const diskRecords = JSON.parse(fs.readFileSync(eegStatePath, 'utf8')) as EegDatasetRecord[];
    expect(diskRecords.filter((r) => r.ownerId === owner.user.id)).toHaveLength(1);

    const pgSample = await prisma.neuralTrainingSample.findUnique({ where: { id: sampleId1 } });
    expect(pgSample?.datasetId).toBe(datasetId1);

    // Duplicate request / retry -> does NOT create a second dangling/orphan EegDataset
    const secondRes = await owner.post('/api/qeeg/save-to-platform', payload).expect(201);
    expect(secondRes.body.dataset.id).toBe(datasetId1);
    expect(secondRes.body.sample.id).toBe(sampleId1);
    expect(secondRes.body.sample.datasetId).toBe(datasetId1);

    const ownedDatasets = await jsonEegRepo.listByOwner({
      id: owner.user.id,
      username: owner.user.username,
    });
    expect(ownedDatasets).toHaveLength(1);
    const diskRecordsAfter = JSON.parse(fs.readFileSync(eegStatePath, 'utf8')) as EegDatasetRecord[];
    expect(diskRecordsAfter.filter((r) => r.ownerId === owner.user.id)).toHaveLength(1);
    expect(await prisma.neuralTrainingSample.count()).toBe(1);
  });

  it('HTTP 5: Failure injections at every boundary of saveQeegAnalysisToPlatform (real persistenceEnabled: true in os.tmpdir())', async () => {
    const owner = await registerUser({ username: 'fail_inj_owner' });
    const other = await registerUser({ username: 'fail_inj_other' });
    const doctor = await registerUser({ username: 'fail_inj_doc' });
    await verifyProfessionalInDb(doctor.user.id);

    const payload = makeSampleSavePayload({
      title: 'Failure Injection Epoch',
      subjectCode: 'BN-INJ-777',
      clinicalNote: 'CONFIDENTIAL_CLINICAL_NOTE_DO_NOT_LEAK',
    });

    // A1) Dataset persistence failure via target path being a directory -> rename fails, RAM rolled back, createNeuralSample NEVER invoked
    const dirAsTarget = path.join(activeTempDir, 'dir_as_target_state');
    fs.mkdirSync(dirAsTarget, { recursive: true });
    const dirTargetRepo = new JsonEegDatasetRepository({
      stateFilePath: dirAsTarget,
      persistenceEnabled: true,
      throwOnPersistError: false,
    });
    setStateStoreBundleForTesting({
      mode: 'json',
      eegRepo: dirTargetRepo,
      communityRepo: new JsonCommunityRepository({ persistenceEnabled: false }),
      shadowTelemetry: new ShadowVerificationTelemetry(),
    });
    const dirRepoCreateSpy = vi.spyOn(dirTargetRepo, 'create');
    const createSampleSpyA1 = vi.fn(createNeuralSample);

    await expect(
      saveQeegAnalysisToPlatform(owner.user.id, payload, {
        createSample: createSampleSpyA1,
      }),
    ).rejects.toThrow();

    const attemptedIdA1 = dirRepoCreateSpy.mock.calls[0]?.[0]?.id;
    expect(attemptedIdA1).toBeTruthy();
    expect(await dirTargetRepo.findById(attemptedIdA1!)).toBeNull();
    expect(createSampleSpyA1).not.toHaveBeenCalled();
    expect(await prisma.neuralTrainingSample.count()).toBe(0);
    expect(fs.readdirSync(dirAsTarget)).toEqual([]);

    // A2) Dataset persistence failure with existing JSON file -> RAM rolled back, createNeuralSample NEVER invoked, JSON file untouched
    setStateStoreBundleForTesting({
      mode: 'json',
      eegRepo: jsonEegRepo,
      communityRepo: new JsonCommunityRepository({ persistenceEnabled: false }),
      shadowTelemetry: new ShadowVerificationTelemetry(),
    });
    const jsonBefore = fs.readFileSync(eegStatePath, 'utf8');
    const repoCreateSpyA2 = vi.spyOn(jsonEegRepo, 'create');
    const renameSpy = vi
      .spyOn(fs.promises, 'rename')
      .mockRejectedValueOnce(new Error('EACCES: simulated rename failure'));
    const createSampleSpyA2 = vi.fn(createNeuralSample);

    await expect(
      saveQeegAnalysisToPlatform(owner.user.id, payload, {
        createSample: createSampleSpyA2,
      }),
    ).rejects.toThrow('EACCES');

    renameSpy.mockRestore();
    const attemptedIdA2 = repoCreateSpyA2.mock.calls[0]?.[0]?.id;
    expect(attemptedIdA2).toBeTruthy();
    expect(await jsonEegRepo.findById(attemptedIdA2!)).toBeNull();
    expect(createSampleSpyA2).not.toHaveBeenCalled();
    expect(await prisma.neuralTrainingSample.count()).toBe(0);
    expect(fs.readFileSync(eegStatePath, 'utf8')).toBe(jsonBefore);

    // B) Sample persistence failure after strict JSON dataset write succeeded -> original sample error re-thrown verbatim,
    //    real compensation removes newly created dataset from BOTH memory AND JSON file (0 orphan dataset left!)
    const sampleErr = new AppError(500, 'INJECTED_SAMPLE_FAIL', 'Simulated sample persistence error');
    await expect(
      saveQeegAnalysisToPlatform(owner.user.id, payload, {
        createSample: async () => {
          throw sampleErr;
        },
      }),
    ).rejects.toBe(sampleErr);

    expect(await jsonEegRepo.listByOwner({ id: owner.user.id, username: owner.user.username })).toHaveLength(0);
    const diskAfterComp = JSON.parse(fs.readFileSync(eegStatePath, 'utf8')) as EegDatasetRecord[];
    expect(diskAfterComp.filter((r) => r.ownerId === owner.user.id)).toHaveLength(0);
    expect(await prisma.neuralTrainingSample.count()).toBe(0);

    // C) Compensation failure (createSample throws AND compensate throws) ->
    //    PII-free structured error log emitted, original sample error STILL re-thrown verbatim!
    const consoleErrSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const compFailErr = new AppError(500, 'SAMPLE_FAIL_WITH_COMP_FAIL', 'Original sample error verbatim');
    const compLogs: Array<{ event: string; datasetId: string; correlationId: string | null; errorName: string }> = [];

    await runWithCorrelationId('corr-http5-comp', async () => {
      await expect(
        saveQeegAnalysisToPlatform(owner.user.id, payload, {
          createSample: async () => {
            throw compFailErr;
          },
          compensateDataset: async () => {
            throw new Error(
              `COMP_DISK_ERROR patientCode=BN-SECRET-999 clinicalNote=CONFIDENTIAL_CLINICAL_NOTE_DO_NOT_LEAK email=${owner.user.email}`,
            );
          },
        }),
      ).rejects.toBe(compFailErr);
    });

    const structuredLines = consoleErrSpy.mock.calls
      .map((args) => String(args[0] ?? ''))
      .filter((s) => s.includes('save_to_platform_compensation_failed'));
    expect(structuredLines).toHaveLength(1);
    const parsedLog = JSON.parse(structuredLines[0]!) as (typeof compLogs)[number];
    expect(parsedLog).toEqual({
      event: 'save_to_platform_compensation_failed',
      datasetId: expect.stringMatching(/^rec-/),
      correlationId: 'corr-http5-comp',
      errorName: 'Error',
    });
    expect(structuredLines[0]).not.toContain('clinicalNote');
    expect(structuredLines[0]).not.toContain('CONFIDENTIAL_CLINICAL_NOTE_DO_NOT_LEAK');
    expect(structuredLines[0]).not.toContain('patientCode');
    expect(structuredLines[0]).not.toContain('BN-SECRET-999');
    expect(structuredLines[0]).not.toContain(owner.user.email);
    consoleErrSpy.mockRestore();

    // D) Idempotent double-compensation call -> first returns true, second returns false, zero errors
    const dsIdempotent = await createDatasetViaHttp(owner, 'Idempotent Comp Dataset');
    expect(await compensateCreatedPersonalDataset(dsIdempotent.id, owner.user.id)).toBe(true);
    expect(await jsonEegRepo.findById(dsIdempotent.id)).toBeNull();
    expect(await compensateCreatedPersonalDataset(dsIdempotent.id, owner.user.id)).toBe(false);

    // E) Compensation safety guard -> refuses to delete dataset with wrong ownerId OR non-empty consentedProfessionals
    const dsGuarded = await createDatasetViaHttp(owner, 'Guarded Comp Dataset');
    expect(await compensateCreatedPersonalDataset(dsGuarded.id, other.user.id)).toBe(false);
    expect(await jsonEegRepo.findById(dsGuarded.id)).not.toBeNull();

    await owner
      .post(`/api/eeg-datasets/${dsGuarded.id}/consent`, {
        professionalUsernameOrId: doctor.user.username,
      })
      .expect(200);
    expect(await compensateCreatedPersonalDataset(dsGuarded.id, owner.user.id)).toBe(false);
    expect(await jsonEegRepo.findById(dsGuarded.id)).not.toBeNull();

    // F) Zero sensitive EEG/patient data in validation error responses or logs
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const sensitiveSubject = 'BN-SENSITIVE-PATIENT-42';
    const sensitiveNote = 'SENSITIVE_EEG_CLINICAL_NOTE_XYZ';
    const sensitiveSymptom = 'SENSITIVE_PATIENT_SYMPTOM_ABC';

    const invalidNdbRes = await owner
      .post('/api/neural-db/samples', {
        ...makeNeuralSampleHttpPayload('../evil', { subjectCode: sensitiveSubject }),
        clinicalNote: sensitiveNote,
      })
      .expect(400);
    const invalidConsRes = await owner
      .post('/api/consultations', {
        ...makeConsultationHttpPayload('rec-01;--'),
        symptomSummary: sensitiveSymptom,
      })
      .expect(400);
    const invalidQeegRes = await owner
      .post('/api/qeeg/save-to-platform', {
        ...payload,
        subjectCode: sensitiveSubject,
        clinicalNote: sensitiveNote,
        deidentifiedConfirmed: false,
      })
      .expect(400);

    for (const respBody of [invalidNdbRes.body, invalidConsRes.body, invalidQeegRes.body]) {
      const serialized = JSON.stringify(respBody);
      expect(serialized).not.toContain(sensitiveSubject);
      expect(serialized).not.toContain(sensitiveNote);
      expect(serialized).not.toContain(sensitiveSymptom);
      expect(serialized).not.toContain(owner.user.email);
      expect(serialized).not.toContain('featureVector');
    }

    const allLogOutput = [...errSpy.mock.calls, ...warnSpy.mock.calls]
      .flat()
      .map((v) => String(v))
      .join('\n');
    expect(allLogOutput).not.toContain(sensitiveSubject);
    expect(allLogOutput).not.toContain(sensitiveNote);
    expect(allLogOutput).not.toContain(sensitiveSymptom);
    expect(allLogOutput).not.toContain(owner.user.email);
  });
});
