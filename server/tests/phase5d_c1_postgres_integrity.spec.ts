import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { AppError } from '../src/lib/errors.js';
import { prisma as appPrisma } from '../src/lib/prisma.js';
import { assertAuthorizedDatasetReference } from '../src/modules/eeg/eeg-access.service.js';
import { createNeuralSample } from '../src/modules/neural-db/neural-db.service.js';
import { createNeuralSampleSchema } from '../src/modules/neural-db/neural-db.schemas.js';
import {
  saveQeegAnalysisToPlatform,
  saveToPlatformSchema,
} from '../src/modules/qeeg/qeeg-save.service.js';
import { JsonCommunityRepository } from '../src/modules/state-store/json-community.repository.js';
import { JsonEegDatasetRepository } from '../src/modules/state-store/json-eeg-dataset.repository.js';
import { PrismaEegDatasetRepository } from '../src/modules/state-store/prisma-eeg-dataset.repository.js';
import { resolveStateStoreConfig } from '../src/modules/state-store/state-store.config.js';
import {
  createStateStoreBundle,
  setStateStoreBundleForTesting,
} from '../src/modules/state-store/state-store.registry.js';
import { ORIGIN, toClient, type TestClient } from './helpers.js';

const isolatedUrl = process.env.PHASE5C_ISOLATED_DATABASE_URL?.trim() ?? '';
if (!isolatedUrl) {
  throw new Error(
    'PHASE5C_ISOLATED_DATABASE_URL must be set to run isolated Phase 5D-C1 PostgreSQL specs.',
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
let userCounter = 0;

async function truncateIsolatedDatabase() {
  const tables = await isoPrisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length === 0) return;
  const list = tables.map((t) => `"public"."${t.tablename}"`).join(', ');
  await isoPrisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} CASCADE`);
}

async function registerAppClient(
  app: ReturnType<typeof createApp>,
  overrides: { username: string; displayName: string },
): Promise<TestClient> {
  userCounter += 1;
  const agent = request.agent(app);
  const res = await agent
    .post('/api/auth/register')
    .set('Origin', ORIGIN)
    .send({
      email: `${overrides.username}_${userCounter}@isolated-5dc1.test`,
      username: overrides.username,
      displayName: overrides.displayName,
      password: 'Password123',
    });
  if (res.status !== 201) {
    throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return toClient(agent, res.body.csrfToken, res.body.user);
}

async function verifyProfessionalInIsoDb(userId: string, title = 'BS. CKII Thần kinh') {
  await isoPrisma.professionalProfile.create({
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

function makeNeuralSampleHttpPayload(
  datasetId?: unknown,
  overrides: Partial<{ subjectCode: string; dar: number; bsi: number; tar: number }> = {},
) {
  return {
    ...(datasetId !== undefined ? { datasetId } : {}),
    subjectCode: overrides.subjectCode ?? 'BN-PG-5D',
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
    title: 'Hội chẩn sóng não qEEG đột quỵ PG',
    symptomSummary: 'Đau đầu khởi phát cấp kèm giảm sóng Alpha bán cầu trái.',
    clinicalCategory: 'VASCULAR_STROKE',
    bountyCredits: 0,
  };
}

function makeDataBankHttpPayload(datasetId?: unknown) {
  return {
    ...(datasetId !== undefined ? { datasetId } : {}),
    title: 'Bộ dữ liệu qEEG chuẩn hóa PG',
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

function makeSampleSavePayload() {
  return saveToPlatformSchema.parse({
    title: 'Isolated PG qEEG Epoch',
    clinicalCategory: 'VASCULAR_STROKE',
    groundTruthLabel: 'ISCHEMIC_STROKE',
    split: 'VALIDATION',
    subjectCode: 'BN-PG-SAVE-01',
    deidentifiedConfirmed: true,
    analysis: {
      samplingRateHz: 500,
      channelsCount: 6,
      montage: 'F3, F4, C3, C4, O1, O2',
      biomarkers: {
        meanDar: 2.65,
        meanTar: 1.42,
        meanBsi: 0.21,
        pri: 1.5,
        wpli: 0.38,
        signalQualityScore: 0.96,
        tpaLockoutTriggered: false,
      },
      bandPowers: { delta: 0.42, theta: 0.21, alpha: 0.22, beta: 0.15 },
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

function makePgStateBundle(prismaClient: PrismaClient, jsonEegRepo?: JsonEegDatasetRepository) {
  return createStateStoreBundle({
    config: resolveStateStoreConfig({
      STATE_STORE_BACKEND: 'postgres',
      STATE_STORE_POSTGRES_OPT_IN: 'true',
      NODE_ENV: 'test',
      DATABASE_URL: isolatedUrl,
    }),
    prismaClient,
    ...(jsonEegRepo ? { jsonEegRepo } : {}),
    jsonCommunityRepo: new JsonCommunityRepository({ persistenceEnabled: false }),
  });
}

beforeEach(async () => {
  vi.restoreAllMocks();
  setStateStoreBundleForTesting(null);
  await truncateIsolatedDatabase();
  setStateStoreBundleForTesting(makePgStateBundle(isoPrisma));
});

afterEach(() => {
  vi.restoreAllMocks();
  setStateStoreBundleForTesting(null);
});

afterAll(async () => {
  await isoPrisma.$disconnect();
  await appPrisma.$disconnect();
});

describe('Phase 5D-C1 — Isolated PostgreSQL Referential Integrity Suite', () => {
  it('1. POST /api/neural-db/samples enforces owned 201, nonexistent/unauthorized/soft-deleted 403, null 201, and malformed 400', async () => {
    const app = createApp();
    const owner = await registerAppClient(app, { username: 'pg_ndb_owner', displayName: 'PG NDB Owner' });
    const other = await registerAppClient(app, { username: 'pg_ndb_other', displayName: 'PG NDB Other' });

    const dsRes = await owner.post('/api/eeg-datasets', { title: 'PG Owned EEG', channelsCount: 8 }).expect(201);
    const ownedDatasetId = dsRes.body.dataset.id as string;

    const softDelRes = await owner.post('/api/eeg-datasets', { title: 'PG SoftDeleted EEG', channelsCount: 8 }).expect(201);
    const softDeletedId = softDelRes.body.dataset.id as string;
    await isoPrisma.eegDataset.update({
      where: { id: softDeletedId },
      data: { deletedAt: new Date() },
    });

    // Valid owned dataset -> 201
    const okRes = await owner
      .post('/api/neural-db/samples', makeNeuralSampleHttpPayload(ownedDatasetId, { subjectCode: 'BN-PG-OK', dar: 2.1 }))
      .expect(201);
    expect(okRes.body.sample.datasetId).toBe(ownedDatasetId);

    // Nonexistent -> 403
    const nonExistRes = await other
      .post('/api/neural-db/samples', makeNeuralSampleHttpPayload('rec-doesnotexist', { subjectCode: 'BN-PG-NE', dar: 2.2 }))
      .expect(403);
    expect(nonExistRes.body.error.code).toBe('DATASET_REFERENCE_FORBIDDEN');

    // Unauthorized -> identical 403
    const unauthRes = await other
      .post('/api/neural-db/samples', makeNeuralSampleHttpPayload(ownedDatasetId, { subjectCode: 'BN-PG-UA', dar: 2.3 }))
      .expect(403);
    expect(unauthRes.body.error.code).toBe('DATASET_REFERENCE_FORBIDDEN');
    expect(unauthRes.body.error.message).toBe(nonExistRes.body.error.message);

    // Soft-deleted -> identical 403
    const deletedRes = await owner
      .post('/api/neural-db/samples', makeNeuralSampleHttpPayload(softDeletedId, { subjectCode: 'BN-PG-SD', dar: 2.4 }))
      .expect(403);
    expect(deletedRes.body.error.code).toBe('DATASET_REFERENCE_FORBIDDEN');
    expect(deletedRes.body.error.message).toBe(nonExistRes.body.error.message);

    // null -> 201
    const nullRes = await owner
      .post('/api/neural-db/samples', makeNeuralSampleHttpPayload(null, { subjectCode: 'BN-PG-NULL', dar: 2.5 }))
      .expect(201);
    expect(nullRes.body.sample.datasetId).toBeNull();

    // malformed -> 400
    for (const bad of ['', '   ', '../evil', 'rec 01']) {
      const badRes = await owner
        .post('/api/neural-db/samples', makeNeuralSampleHttpPayload(bad, { subjectCode: 'BN-PG-BAD', dar: 2.6 }))
        .expect(400);
      expect(badRes.body.error.code).toBe('VALIDATION_ERROR');
    }

    expect(await isoPrisma.neuralTrainingSample.count()).toBe(2);
  });

  it('2. POST /api/consultations enforces owned 201, nonexistent/unauthorized/soft-deleted 403, null 201, and malformed 400', async () => {
    const app = createApp();
    const owner = await registerAppClient(app, { username: 'pg_cons_owner', displayName: 'PG Cons Owner' });
    const other = await registerAppClient(app, { username: 'pg_cons_other', displayName: 'PG Cons Other' });

    const dsRes = await owner.post('/api/eeg-datasets', { title: 'PG Cons EEG', channelsCount: 8 }).expect(201);
    const ownedDatasetId = dsRes.body.dataset.id as string;

    const softDelRes = await owner.post('/api/eeg-datasets', { title: 'PG Cons SoftDeleted EEG', channelsCount: 8 }).expect(201);
    const softDeletedId = softDelRes.body.dataset.id as string;
    await isoPrisma.eegDataset.update({
      where: { id: softDeletedId },
      data: { deletedAt: new Date() },
    });

    // Valid owned -> 201
    const okRes = await owner
      .post('/api/consultations', makeConsultationHttpPayload(ownedDatasetId))
      .expect(201);
    expect(okRes.body.ticket.datasetId).toBe(ownedDatasetId);

    // Nonexistent -> 403
    const nonExistRes = await other
      .post('/api/consultations', makeConsultationHttpPayload('rec-doesnotexist'))
      .expect(403);
    expect(nonExistRes.body.error.code).toBe('DATASET_REFERENCE_FORBIDDEN');

    // Unauthorized -> identical 403
    const unauthRes = await other
      .post('/api/consultations', makeConsultationHttpPayload(ownedDatasetId))
      .expect(403);
    expect(unauthRes.body.error.code).toBe('DATASET_REFERENCE_FORBIDDEN');
    expect(unauthRes.body.error.message).toBe(nonExistRes.body.error.message);

    // Soft-deleted -> identical 403
    const deletedRes = await owner
      .post('/api/consultations', makeConsultationHttpPayload(softDeletedId))
      .expect(403);
    expect(deletedRes.body.error.code).toBe('DATASET_REFERENCE_FORBIDDEN');
    expect(deletedRes.body.error.message).toBe(nonExistRes.body.error.message);

    // null -> 201
    const nullRes = await owner
      .post('/api/consultations', makeConsultationHttpPayload(null))
      .expect(201);
    expect(nullRes.body.ticket.datasetId).toBeNull();

    // malformed -> 400
    for (const bad of ['../etc', 'rec-01;--']) {
      const badRes = await owner
        .post('/api/consultations', makeConsultationHttpPayload(bad))
        .expect(400);
      expect(badRes.body.error.code).toBe('VALIDATION_ERROR');
    }

    expect(await isoPrisma.consultationTicket.count()).toBe(2);
  });

  it('3. POST /api/databank enforces valid owned 201 and nonexistent/unauthorized/soft-deleted 403 DATA_OWNER_CONSENT_REQUIRED', async () => {
    const app = createApp();
    const ownerPro = await registerAppClient(app, { username: 'pg_db_owner', displayName: 'PG DB Owner' });
    const otherPro = await registerAppClient(app, { username: 'pg_db_other', displayName: 'PG DB Other' });
    await verifyProfessionalInIsoDb(ownerPro.user.id);
    await verifyProfessionalInIsoDb(otherPro.user.id);

    const dsRes = await ownerPro.post('/api/eeg-datasets', { title: 'PG DataBank EEG', channelsCount: 8 }).expect(201);
    const ownedDatasetId = dsRes.body.dataset.id as string;

    const softDelRes = await ownerPro.post('/api/eeg-datasets', { title: 'PG DataBank SoftDeleted EEG', channelsCount: 8 }).expect(201);
    const softDeletedId = softDelRes.body.dataset.id as string;
    await isoPrisma.eegDataset.update({
      where: { id: softDeletedId },
      data: { deletedAt: new Date() },
    });

    // Valid owned -> 201
    const okRes = await ownerPro
      .post('/api/databank', makeDataBankHttpPayload(ownedDatasetId))
      .expect(201);
    expect(okRes.body.listing.datasetId).toBe(ownedDatasetId);

    // Nonexistent -> 403 DATA_OWNER_CONSENT_REQUIRED
    const nonExistRes = await otherPro
      .post('/api/databank', makeDataBankHttpPayload('rec-doesnotexist'))
      .expect(403);
    expect(nonExistRes.body.error.code).toBe('DATA_OWNER_CONSENT_REQUIRED');

    // Unauthorized -> identical 403 DATA_OWNER_CONSENT_REQUIRED
    const unauthRes = await otherPro
      .post('/api/databank', makeDataBankHttpPayload(ownedDatasetId))
      .expect(403);
    expect(unauthRes.body.error.code).toBe('DATA_OWNER_CONSENT_REQUIRED');
    expect(unauthRes.body.error.message).toBe(nonExistRes.body.error.message);

    // Soft-deleted -> identical 403 DATA_OWNER_CONSENT_REQUIRED
    const deletedRes = await ownerPro
      .post('/api/databank', makeDataBankHttpPayload(softDeletedId))
      .expect(403);
    expect(deletedRes.body.error.code).toBe('DATA_OWNER_CONSENT_REQUIRED');
    expect(deletedRes.body.error.message).toBe(nonExistRes.body.error.message);

    expect(await isoPrisma.dataBankListing.count()).toBe(1);
  });

  it('4. POST /api/qeeg/save-to-platform executes atomic single $transaction, deduplicates retries, and rolls back 0 rows across all 3 tables on failure', async () => {
    const app = createApp();
    const owner = await registerAppClient(app, { username: 'pg_qeeg_owner', displayName: 'PG qEEG Owner' });
    const payload = makeSampleSavePayload();

    // A) Valid save -> creates EegDataset + EegAccessAuditLog (DATASET_REGISTERED) + NeuralTrainingSample
    const firstRes = await owner.post('/api/qeeg/save-to-platform', payload).expect(201);
    const datasetId = firstRes.body.dataset.id as string;
    const sampleId = firstRes.body.sample.id as string;
    expect(firstRes.body.sample.datasetId).toBe(datasetId);

    expect(await isoPrisma.eegDataset.count()).toBe(1);
    expect(await isoPrisma.neuralTrainingSample.count()).toBe(1);
    const audits = await isoPrisma.eegAccessAuditLog.findMany({ where: { datasetId } });
    expect(audits).toHaveLength(1);
    expect(audits[0]?.action).toBe('DATASET_REGISTERED');

    // B) Duplicate retry -> reuses existing linked dataset & sample; counts stay 1 across all 3 tables
    const retryRes = await owner.post('/api/qeeg/save-to-platform', payload).expect(201);
    expect(retryRes.body.dataset.id).toBe(datasetId);
    expect(retryRes.body.sample.id).toBe(sampleId);
    expect(retryRes.body.sample.datasetId).toBe(datasetId);

    expect(await isoPrisma.eegDataset.count()).toBe(1);
    expect(await isoPrisma.neuralTrainingSample.count()).toBe(1);
    expect(await isoPrisma.eegAccessAuditLog.count()).toBe(1);

    // Clean DB before atomic failure injection tests so 0-row assertions are exact
    await isoPrisma.neuralTrainingSample.deleteMany();
    await isoPrisma.$executeRawUnsafe('TRUNCATE TABLE "public"."EegDataset" CASCADE');

    // C) Sample persistence failure inside atomic $transaction -> throws original error AND leaves 0 rows in all 3 tables
    const sampleErr = new AppError(500, 'INJECTED_PG_SAMPLE_TX_FAIL', 'Simulated sample failure inside PG tx');
    await expect(
      saveQeegAnalysisToPlatform(owner.user.id, payload, {
        db: isoPrisma,
        createSample: async () => {
          throw sampleErr;
        },
      }),
    ).rejects.toBe(sampleErr);

    expect(await isoPrisma.eegDataset.count()).toBe(0);
    expect(await isoPrisma.eegAccessAuditLog.count()).toBe(0);
    expect(await isoPrisma.neuralTrainingSample.count()).toBe(0);

    // D) Dataset persistence failure inside atomic $transaction (CHECK constraint eeg_dataset_positive_dimensions) ->
    //    leaves 0 rows across all 3 tables and never invokes createSample
    const createSampleNotCalled = vi.fn(createNeuralSample);
    await expect(
      saveQeegAnalysisToPlatform(owner.user.id, payload, {
        db: isoPrisma,
        prepareDatasetInput: async (uid, arg, opts) => {
          const { preparePersonalDatasetCreateInput } = await import('../src/modules/eeg/eeg-access.service.js');
          const built = await preparePersonalDatasetCreateInput(uid, arg, opts);
          return { ...built, channelsCount: 0 };
        },
        createSample: createSampleNotCalled,
      }),
    ).rejects.toThrow(/eeg_dataset_positive_dimensions/);

    expect(createSampleNotCalled).not.toHaveBeenCalled();
    expect(await isoPrisma.eegDataset.count()).toBe(0);
    expect(await isoPrisma.eegAccessAuditLog.count()).toBe(0);
    expect(await isoPrisma.neuralTrainingSample.count()).toBe(0);
  });

  it('5. FOR SHARE lock serializes concurrent soft-delete (T2 blocks until T1 commits), then subsequent child write is rejected 403', async () => {
    const app = createApp();
    const owner = await registerAppClient(app, { username: 'pg_lock_owner', displayName: 'PG Lock Owner' });
    const repo = new PrismaEegDatasetRepository(isoPrisma);

    await repo.create({
      id: 'rec-lock-5d',
      owner: {
        id: owner.user.id,
        username: owner.user.username,
        displayName: owner.user.displayName,
      },
      patientCode: 'BN-****55 (Ẩn danh)',
      title: 'Concurrency FOR SHARE Target',
      date: '26/12/2026',
      recordedAt: new Date('2026-12-26T00:00:00.000Z'),
      duration: '10 phút',
      samplingRate: '250 Hz',
      channelsCount: 8,
      montage: '10-20',
      filter: '0.5 - 70 Hz',
      status: 'RAW_RECORDING',
      clinicalNote: 'FOR SHARE serialization test',
      registrationNote: 'Registered for concurrency test',
      registeredAt: new Date('2026-12-26T00:00:00.000Z'),
    });

    let resolveT1Locked!: () => void;
    const t1LockedPromise = new Promise<void>((resolve) => {
      resolveT1Locked = resolve;
    });
    let resolveReleaseT1!: () => void;
    const releaseT1Promise = new Promise<void>((resolve) => {
      resolveReleaseT1 = resolve;
    });

    const events: string[] = [];
    let t2Completed = false;

    const sampleInput = createNeuralSampleSchema.parse(
      makeNeuralSampleHttpPayload('rec-lock-5d', { subjectCode: 'BN-LOCK-1', dar: 2.55 }),
    );

    const t1Promise = isoPrisma.$transaction(async (tx1) => {
      const lockedDataset = await assertAuthorizedDatasetReference({
        datasetId: 'rec-lock-5d',
        actorUserId: owner.user.id,
        tx: tx1,
        lockForShare: true,
      });
      events.push('t1_locked');
      resolveT1Locked();

      await releaseT1Promise;

      const inserted = await createNeuralSample(owner.user.id, sampleInput, {
        tx: tx1,
        validatedDataset: lockedDataset,
        skipDedup: true,
      });
      events.push('t1_inserted_committing');
      return inserted;
    });

    await t1LockedPromise;

    const t2Promise = isoPrisma.$transaction(async (tx2) => {
      events.push('t2_started');
      await tx2.$executeRaw`
        UPDATE "EegDataset" SET "deletedAt" = NOW() WHERE id = ${'rec-lock-5d'}
      `;
      t2Completed = true;
      events.push('t2_updated');
    });

    // While T1 holds FOR SHARE lock, T2's UPDATE MUST remain blocked
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(t2Completed).toBe(false);
    expect(events).toEqual(['t1_locked', 't2_started']);

    // Release T1 -> T1 inserts child NeuralTrainingSample & commits -> T2 unblocks & soft-deletes
    resolveReleaseT1();
    const [t1Sample] = await Promise.all([t1Promise, t2Promise]);

    expect(t1Sample.datasetId).toBe('rec-lock-5d');
    expect(t2Completed).toBe(true);
    expect(events).toEqual([
      't1_locked',
      't2_started',
      't1_inserted_committing',
      't2_updated',
    ]);

    // Subsequent createNeuralSample after T2 commits MUST be rejected with 403 DATASET_REFERENCE_FORBIDDEN
    await expect(
      createNeuralSample(
        owner.user.id,
        createNeuralSampleSchema.parse(
          makeNeuralSampleHttpPayload('rec-lock-5d', { subjectCode: 'BN-LOCK-2', dar: 2.88 }),
        ),
      ),
    ).rejects.toMatchObject({ status: 403, code: 'DATASET_REFERENCE_FORBIDDEN' });

    expect(await isoPrisma.neuralTrainingSample.count()).toBe(1);
  });

  it('6. enforces zero silent fallback when PostgreSQL bundle is backed by an unreachable DB client', async () => {
    const app = createApp();
    const owner = await registerAppClient(app, {
      username: 'pg_nofallback',
      displayName: 'PG No Fallback',
    });

    // Seed a JSON repo containing 'rec-trap-01' owned by this user — must NEVER be used as fallback in postgres mode
    const jsonWithOwned = new JsonEegDatasetRepository({ persistenceEnabled: false });
    await jsonWithOwned.create({
      id: 'rec-trap-01',
      owner: {
        id: owner.user.id,
        username: owner.user.username,
        displayName: owner.user.displayName,
      },
      patientCode: 'BN-****01',
      title: 'JSON Trap Dataset',
      date: '26/12/2026',
      recordedAt: new Date('2026-12-26T00:00:00.000Z'),
      duration: '10 phút',
      samplingRate: '250 Hz',
      channelsCount: 8,
      montage: '10-20',
      filter: '0.5 - 70 Hz',
      status: 'RAW_RECORDING',
      clinicalNote: 'Should never be read in postgres mode',
      registrationNote: 'Trap',
      registeredAt: new Date('2026-12-26T00:00:00.000Z'),
    });
    const jsonFindSpy = vi.spyOn(jsonWithOwned, 'findById');
    const jsonCreateSpy = vi.spyOn(jsonWithOwned, 'create');

    const dbDownErr = () => new Error('P1001: Can not reach database server');
    const brokenPrisma = {
      eegDataset: {
        findFirst: vi.fn().mockRejectedValue(dbDownErr()),
        findMany: vi.fn().mockRejectedValue(dbDownErr()),
      },
      neuralTrainingSample: {
        findMany: vi.fn().mockRejectedValue(dbDownErr()),
      },
      $transaction: vi.fn().mockRejectedValue(dbDownErr()),
    } as unknown as PrismaClient;

    setStateStoreBundleForTesting(makePgStateBundle(brokenPrisma, jsonWithOwned));

    await expect(
      assertAuthorizedDatasetReference({
        datasetId: 'rec-trap-01',
        actorUserId: owner.user.id,
      }),
    ).rejects.toThrow(/P1001/);

    await expect(
      saveQeegAnalysisToPlatform(owner.user.id, makeSampleSavePayload(), {
        db: brokenPrisma,
      }),
    ).rejects.toThrow(/P1001/);

    vi.spyOn(appPrisma, '$transaction').mockRejectedValueOnce(dbDownErr());
    await expect(
      createNeuralSample(
        owner.user.id,
        createNeuralSampleSchema.parse(makeNeuralSampleHttpPayload('rec-trap-01', { dar: 1.99 })),
      ),
    ).rejects.toThrow(/P1001/);

    expect(jsonFindSpy).not.toHaveBeenCalled();
    expect(jsonCreateSpy).not.toHaveBeenCalled();
    expect(await isoPrisma.neuralTrainingSample.count()).toBe(0);
  });
});
