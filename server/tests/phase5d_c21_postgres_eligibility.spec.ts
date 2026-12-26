import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma as appPrisma } from '../src/lib/prisma.js';
import { JsonCommunityRepository } from '../src/modules/state-store/json-community.repository.js';
import { JsonEegDatasetRepository } from '../src/modules/state-store/json-eeg-dataset.repository.js';
import { resolveStateStoreConfig } from '../src/modules/state-store/state-store.config.js';
import {
  createStateStoreBundle,
  setStateStoreBundleForTesting,
} from '../src/modules/state-store/state-store.registry.js';
import { ORIGIN, toClient, type TestClient } from './helpers.js';

const isolatedUrl = process.env.PHASE5C_ISOLATED_DATABASE_URL?.trim() ?? '';
if (!isolatedUrl) {
  throw new Error(
    'PHASE5C_ISOLATED_DATABASE_URL must be set to run isolated Phase 5D-C2.1 PostgreSQL specs.',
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
      email: `${overrides.username}_${userCounter}@isolated-5dc21.test`,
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
      specialty: 'Thần kinh học & qEEG',
      verificationStatus: 'VERIFIED',
      verifiedAt: new Date('2026-01-15T00:00:00.000Z'),
    },
  });
}

async function insertPolicyVersion(versionCode = 'v2026.1-ai-training') {
  const docSha = crypto
    .createHash('sha256')
    .update(`policy:${versionCode}`, 'utf8')
    .digest('hex');
  return isoPrisma.consentPolicyVersion.create({
    data: {
      versionCode,
      title: 'NeuroLink AI Training & Clinical Governance Policy',
      summary: 'Scoped explicit opt-in consent policy for de-identified ML training.',
      documentSha256: docSha,
      effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
      isActive: true,
    },
  });
}

function makeSampleHttpPayload(opts: {
  datasetId: string | null;
  subjectCode: string;
  clinicalCategory?: 'VASCULAR_STROKE' | 'EPILEPSY_ICU' | 'SLEEP_COGNITIVE' | 'HARDWARE_BCI';
  groundTruthLabel?:
    | 'CONTROL'
    | 'ISCHEMIC_STROKE'
    | 'HEMORRHAGIC_STROKE'
    | 'EPILEPTIFORM_SLOWING'
    | 'COGNITIVE_FATIGUE';
  split?: 'TRAIN' | 'VALIDATION' | 'TEST' | 'EXTERNAL_HOLDOUT';
  engineSource: 'python_qeeg_service' | 'ts_dsp_fallback';
  featureSchemaVersion: string;
  dar: number;
  bsi: number;
  tar: number;
}) {
  const channels = ['F3', 'F4', 'C3', 'C4', 'O1', 'O2'];
  return {
    datasetId: opts.datasetId,
    subjectCode: opts.subjectCode,
    clinicalCategory: opts.clinicalCategory ?? 'VASCULAR_STROKE',
    groundTruthLabel: opts.groundTruthLabel ?? 'ISCHEMIC_STROKE',
    split: opts.split ?? 'TRAIN',
    samplingRateHz: 500,
    channelsCount: 6,
    montage: 'F3, F4, C3, C4, O1, O2 (10-20)',
    signalQualityScore: 0.96,
    dar: opts.dar,
    bsi: opts.bsi,
    tar: opts.tar,
    pri: 1.25,
    wpli: 0.36,
    tpaLockoutTriggered: false,
    spectralBands: { delta: 0.4, theta: 0.2, alpha: 0.25, beta: 0.15 },
    featureVector: Array.from({ length: 80 }, (_, idx) => Number(((idx + 1) * 0.01).toFixed(3))),
    waveformPreview: {
      time: [0, 0.002, 0.004],
      channels,
      filtered: Object.fromEntries(channels.map((ch) => [ch, [1.1, 1.2, 1.3]])),
    },
    engineSource: opts.engineSource,
    featureSchemaVersion: opts.featureSchemaVersion,
    deidentifiedConfirmed: true,
  };
}

function makePgStateBundle(prismaClient: PrismaClient) {
  return createStateStoreBundle({
    config: resolveStateStoreConfig({
      STATE_STORE_BACKEND: 'postgres',
      STATE_STORE_POSTGRES_OPT_IN: 'true',
      NODE_ENV: 'test',
      DATABASE_URL: isolatedUrl,
    }),
    prismaClient,
    jsonCommunityRepo: new JsonCommunityRepository({ persistenceEnabled: false }),
  });
}

function makeShadowVerifyBundle(prismaClient: PrismaClient, jsonEegRepo: JsonEegDatasetRepository) {
  return createStateStoreBundle({
    config: resolveStateStoreConfig({
      STATE_STORE_BACKEND: 'shadow_verify',
      STATE_STORE_POSTGRES_OPT_IN: 'true',
      NODE_ENV: 'test',
      DATABASE_URL: isolatedUrl,
    }),
    prismaClient,
    jsonEegRepo,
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

describe('Phase 5D-C2.1 — Isolated PostgreSQL ML Training Eligibility Suite', () => {
  it('1. verifies isolated DB guard & end-to-end eligible export with mixed-schema and single-schema headers', async () => {
    expect(isolatedDbName).not.toBe('pbl4_web');
    expect(isolatedDbName).not.toBe('pbl4_web_test');

    const app = createApp();
    const hoa = await registerAppClient(app, { username: 'hoa', displayName: 'Nguyễn Thanh Hoa' });
    const drVerifier = await registerAppClient(app, {
      username: 'dr_verifier',
      displayName: 'BS. Nguyễn Minh Xác Minh',
    });
    await verifyProfessionalInIsoDb(drVerifier.user.id);

    const dsPyRes = await hoa
      .post('/api/eeg-datasets', { title: 'rec-py', channelsCount: 6, samplingRate: '500 Hz' })
      .expect(201);
    const dsTsRes = await hoa
      .post('/api/eeg-datasets', { title: 'rec-ts', channelsCount: 6, samplingRate: '500 Hz' })
      .expect(201);

    const recPyId = dsPyRes.body.dataset.id as string;
    const recTsId = dsTsRes.body.dataset.id as string;

    const samplePyRes = await hoa
      .post(
        '/api/neural-db/samples',
        makeSampleHttpPayload({
          datasetId: recPyId,
          subjectCode: 'SUB-PG-PY-01',
          engineSource: 'python_qeeg_service',
          featureSchemaVersion: 'py_v1_6ch10_asym6_wpli6_glob8',
          dar: 2.85,
          bsi: 0.21,
          tar: 1.45,
        }),
      )
      .expect(201);

    const sampleTsRes = await hoa
      .post(
        '/api/neural-db/samples',
        makeSampleHttpPayload({
          datasetId: recTsId,
          subjectCode: 'SUB-PG-TS-01',
          clinicalCategory: 'SLEEP_COGNITIVE',
          groundTruthLabel: 'CONTROL',
          engineSource: 'ts_dsp_fallback',
          featureSchemaVersion: 'ts_v1_6ch11_glob14',
          dar: 0.72,
          bsi: 0.04,
          tar: 0.85,
        }),
      )
      .expect(201);

    await drVerifier
      .patch(`/api/neural-db/samples/${samplePyRes.body.sample.id}/verify`, {})
      .expect(200);
    await drVerifier
      .patch(`/api/neural-db/samples/${sampleTsRes.body.sample.id}/verify`, {})
      .expect(200);

    const policy = await insertPolicyVersion();
    await isoPrisma.eegConsentGrant.createMany({
      data: [
        {
          datasetId: recPyId,
          ownerId: hoa.user.id,
          granteeUserId: null,
          policyVersionId: policy.id,
          scope: 'AI_TRAINING',
          purpose: 'De-identified qEEG AI model training',
          status: 'ACTIVE',
          expiresAt: null,
        },
        {
          datasetId: recTsId,
          ownerId: hoa.user.id,
          granteeUserId: null,
          policyVersionId: policy.id,
          scope: 'AI_TRAINING',
          purpose: 'De-identified qEEG AI model training',
          status: 'ACTIVE',
          expiresAt: null,
        },
      ],
    });

    const csvRes = await drVerifier.get('/api/neural-db/export?format=csv').expect(200);
    expect(csvRes.headers['x-neurolink-eligibility-policy']).toBe('nl-training-eligibility-v1');
    expect(csvRes.headers['x-neurolink-eligibility-enforced']).toBe('true');
    expect(csvRes.headers['x-neurolink-eligible-count']).toBe('2');
    expect(csvRes.headers['x-neurolink-excluded-count']).toBe('0');
    expect(csvRes.headers['x-neurolink-mixed-schemas']).toBe('true');
    expect(csvRes.headers['x-neurolink-schemas']).toContain('py_v1_6ch10_asym6_wpli6_glob8');
    expect(csvRes.headers['x-neurolink-schemas']).toContain('ts_v1_6ch11_glob14');

    const csvLines = csvRes.text.trim().split(/\r?\n/).filter(Boolean);
    expect(csvLines).toHaveLength(3);
    expect(csvLines[0]).toContain('tpa_lockout,engine_source,feature_schema_version');
    expect(csvLines[0]).toContain('f79');
    expect(csvRes.text).toContain('SUB-PG-PY-01');
    expect(csvRes.text).toContain('SUB-PG-TS-01');

    const jsonlRes = await drVerifier
      .get('/api/neural-db/export?format=jsonl&schemaVersion=ts_v1_6ch11_glob14')
      .expect(200);
    expect(jsonlRes.headers['x-neurolink-eligibility-enforced']).toBe('true');
    expect(jsonlRes.headers['x-neurolink-eligible-count']).toBe('1');
    expect(jsonlRes.headers['x-neurolink-excluded-count']).toBe('0');
    expect(jsonlRes.headers['x-neurolink-mixed-schemas']).toBeUndefined();

    const jsonlLines = jsonlRes.text.trim().split(/\r?\n/).filter(Boolean);
    expect(jsonlLines).toHaveLength(1);
    const parsedRow = JSON.parse(jsonlLines[0] ?? '{}') as {
      subjectCode: string;
      labelId: number;
      featureVector: number[];
      engineSource: string;
      featureSchemaVersion: string;
    };
    expect(parsedRow.subjectCode).toBe('SUB-PG-TS-01');
    expect(parsedRow.labelId).toBe(0);
    expect(parsedRow.featureVector).toHaveLength(80);
    expect(parsedRow.engineSource).toBe('ts_dsp_fallback');
    expect(parsedRow.featureSchemaVersion).toBe('ts_v1_6ch11_glob14');
  });

  it('2. rejects consent lifecycle failures fail-closed (CLINICAL_REVIEW wrong scope, REVOKED, EXPIRED, datasetId=null)', async () => {
    const app = createApp();
    const hoa = await registerAppClient(app, { username: 'hoa_c', displayName: 'Hoa Consent' });
    const drVerifier = await registerAppClient(app, {
      username: 'dr_c',
      displayName: 'BS. Consent Verifier',
    });
    await verifyProfessionalInIsoDb(drVerifier.user.id);

    const dsClinical = (
      await hoa.post('/api/eeg-datasets', { title: 'Clinical Only DS', channelsCount: 6 }).expect(201)
    ).body.dataset.id as string;
    const dsRevoked = (
      await hoa.post('/api/eeg-datasets', { title: 'Revoked AI DS', channelsCount: 6 }).expect(201)
    ).body.dataset.id as string;
    const dsExpired = (
      await hoa.post('/api/eeg-datasets', { title: 'Expired AI DS', channelsCount: 6 }).expect(201)
    ).body.dataset.id as string;

    const specs = [
      { datasetId: dsClinical, subjectCode: 'SUB-CLINICAL-ONLY', dar: 1.11, bsi: 0.11, tar: 1.01 },
      { datasetId: dsRevoked, subjectCode: 'SUB-REVOKED', dar: 1.22, bsi: 0.12, tar: 1.02 },
      { datasetId: dsExpired, subjectCode: 'SUB-EXPIRED', dar: 1.33, bsi: 0.13, tar: 1.03 },
      { datasetId: null, subjectCode: 'SUB-NULL-DS', dar: 1.44, bsi: 0.14, tar: 1.04 },
    ];

    for (const spec of specs) {
      const created = await hoa
        .post(
          '/api/neural-db/samples',
          makeSampleHttpPayload({
            ...spec,
            engineSource: 'python_qeeg_service',
            featureSchemaVersion: 'py_v1_6ch10_asym6_wpli6_glob8',
          }),
        )
        .expect(201);
      await drVerifier
        .patch(`/api/neural-db/samples/${created.body.sample.id}/verify`, {})
        .expect(200);
    }

    const policy = await insertPolicyVersion('v2026.2-consent-lifecycle');
    await isoPrisma.eegConsentGrant.createMany({
      data: [
        {
          datasetId: dsClinical,
          ownerId: hoa.user.id,
          granteeUserId: drVerifier.user.id,
          policyVersionId: policy.id,
          scope: 'CLINICAL_REVIEW',
          purpose: 'Clinical review only (no AI_TRAINING grant)',
          status: 'ACTIVE',
          expiresAt: null,
        },
        {
          datasetId: dsRevoked,
          ownerId: hoa.user.id,
          granteeUserId: null,
          policyVersionId: policy.id,
          scope: 'AI_TRAINING',
          purpose: 'Revoked training consent',
          status: 'REVOKED',
          revokedAt: new Date('2026-06-01T00:00:00.000Z'),
          revocationReason: 'Patient withdrew training consent',
          expiresAt: null,
        },
        {
          datasetId: dsExpired,
          ownerId: hoa.user.id,
          granteeUserId: null,
          policyVersionId: policy.id,
          scope: 'AI_TRAINING',
          purpose: 'Expired training consent',
          status: 'ACTIVE',
          grantedAt: new Date('2024-01-01T00:00:00.000Z'),
          expiresAt: new Date('2025-01-01T00:00:00.000Z'),
        },
      ],
    });

    const csvRes = await drVerifier.get('/api/neural-db/export?format=csv').expect(200);
    expect(csvRes.headers['x-neurolink-eligibility-enforced']).toBe('true');
    expect(csvRes.headers['x-neurolink-eligible-count']).toBe('0');
    expect(csvRes.headers['x-neurolink-excluded-count']).toBe('4');
    expect(csvRes.headers['x-neurolink-exclusion-summary']).toBe(
      'CONSENT_EXPIRED:1,CONSENT_METADATA_UNAVAILABLE:1,CONSENT_NOT_GRANTED:1,CONSENT_REVOKED:1',
    );
    const csvLines = csvRes.text.trim().split(/\r?\n/).filter(Boolean);
    expect(csvLines).toHaveLength(1);
  });

  it('3. excludes all 4 historical unverified TRAIN record shapes (3 Phase 5D-B orphans + ADS1299-FTG-12) including bypass attempts', async () => {
    const app = createApp();
    const hoa = await registerAppClient(app, { username: 'hoa_hist', displayName: 'Hoa Hist' });
    const drMinh = await registerAppClient(app, { username: 'dr_minh_hist', displayName: 'BS. Minh' });
    await verifyProfessionalInIsoDb(drMinh.user.id);

    const channels = ['F3', 'F4', 'C3', 'C4', 'O1', 'O2'];
    const commonVec = JSON.stringify(Array.from({ length: 80 }, (_, idx) => Number(((idx + 1) * 0.01).toFixed(3))));
    const commonWave = JSON.stringify({
      time: [0, 0.002, 0.004],
      channels,
      filtered: Object.fromEntries(channels.map((ch) => [ch, [1.0, 1.1, 1.2]])),
    });

    await isoPrisma.neuralTrainingSample.createMany({
      data: [
        {
          id: '6f517cf1-9c6b-4272-892e-9b4e886634ad',
          datasetId: 'rec-48ea768e',
          uploaderId: drMinh.user.id,
          subjectCode: 'NL-_LVO',
          clinicalCategory: 'VASCULAR_STROKE',
          groundTruthLabel: 'ISCHEMIC_STROKE',
          split: 'TRAIN',
          samplingRateHz: 500,
          channelsCount: 6,
          montage: 'F3, F4, C3, C4, O1, O2 -> 19 vị trí Spherical Geodesic',
          signalQualityScore: 0.985,
          dar: 11.47,
          bsi: 0.3901,
          tar: 1.031,
          pri: 11.177,
          wpli: 0.5385,
          tpaLockoutTriggered: false,
          spectralBandsJson: JSON.stringify({ delta: 0.65, theta: 0.15, alpha: 0.12, beta: 0.08 }),
          featureVectorJson: commonVec,
          waveformPreviewJson: commonWave,
          verifiedById: null,
          deidentifiedConfirmed: true,
        },
        {
          id: 'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d',
          datasetId: 'rec-60c42a5e',
          uploaderId: hoa.user.id,
          subjectCode: 'SIM-VASC-01',
          clinicalCategory: 'VASCULAR_STROKE',
          groundTruthLabel: 'COGNITIVE_FATIGUE',
          split: 'TRAIN',
          samplingRateHz: 500,
          channelsCount: 6,
          montage: 'F3, F4, C3, C4, O1, O2 -> 19 vị trí Spline',
          signalQualityScore: 0.99,
          dar: 4.841,
          bsi: 0.257,
          tar: 0.581,
          pri: 5.354,
          wpli: 0.801,
          tpaLockoutTriggered: false,
          spectralBandsJson: JSON.stringify({ delta: 0.52, theta: 0.18, alpha: 0.18, beta: 0.12 }),
          featureVectorJson: commonVec,
          waveformPreviewJson: commonWave,
          verifiedById: null,
          deidentifiedConfirmed: true,
        },
        {
          id: '4e5e8efd-0036-491f-95dd-7fe0f32e205e',
          datasetId: 'rec-37783a0a',
          uploaderId: hoa.user.id,
          subjectCode: 'NL-LPHA',
          clinicalCategory: 'SLEEP_COGNITIVE',
          groundTruthLabel: 'CONTROL',
          split: 'TRAIN',
          samplingRateHz: 500,
          channelsCount: 6,
          montage: 'F3, F4, C3, C4, O1, O2 -> 19 vị trí Spline',
          signalQualityScore: 0.977,
          dar: 0.049,
          bsi: 0.012,
          tar: 0.004,
          pri: 0.044,
          wpli: 0.654,
          tpaLockoutTriggered: false,
          spectralBandsJson: JSON.stringify({ delta: 0.05, theta: 0.12, alpha: 0.68, beta: 0.15 }),
          featureVectorJson: commonVec,
          waveformPreviewJson: commonWave,
          verifiedById: null,
          deidentifiedConfirmed: true,
        },
        {
          datasetId: null,
          uploaderId: hoa.user.id,
          subjectCode: 'ADS1299-FTG-12',
          clinicalCategory: 'HARDWARE_BCI',
          groundTruthLabel: 'COGNITIVE_FATIGUE',
          split: 'TRAIN',
          samplingRateHz: 500,
          channelsCount: 6,
          montage: 'F3, F4, C3, C4, O1, O2 (10-20)',
          signalQualityScore: 0.95,
          dar: 1.54,
          bsi: 0.067,
          tar: 1.76,
          pri: 1.1,
          wpli: 0.34,
          tpaLockoutTriggered: false,
          spectralBandsJson: JSON.stringify({ delta: 0.32, theta: 0.34, alpha: 0.19, beta: 0.15 }),
          featureVectorJson: commonVec,
          waveformPreviewJson: commonWave,
          verifiedById: null,
          deidentifiedConfirmed: true,
        },
      ],
    });

    const preNullUrls = [
      '/api/neural-db/export?format=csv',
      '/api/neural-db/export?format=jsonl',
      '/api/neural-db/export?format=csv&verifiedOnly=false&includeUnverified=true&skipConsentCheck=true',
    ];

    for (const url of preNullUrls) {
      const res = await drMinh.get(url).send({ verifiedOnly: false }).expect(200);
      expect(res.headers['x-neurolink-eligibility-enforced']).toBe('true');
      expect(res.headers['x-neurolink-eligible-count']).toBe('0');
      expect(res.headers['x-neurolink-excluded-count']).toBe('4');
      expect(res.headers['x-neurolink-exclusion-summary']).toContain('UNVERIFIED_SAMPLE:4');
      expect(res.headers['x-neurolink-exclusion-summary']).toContain('INVALID_CATEGORY_LABEL_PAIR:1');
      expect(res.headers['x-neurolink-exclusion-summary']).toContain('MISSING_SCHEMA_VERSION:4');
      expect(res.headers['x-neurolink-exclusion-summary']).toContain('CONSENT_NOT_GRANTED:3');
      expect(res.headers['x-neurolink-exclusion-summary']).toContain('CONSENT_METADATA_UNAVAILABLE:1');
      if (url.includes('format=jsonl')) {
        expect(res.text.trim()).toBe('');
      } else {
        expect(res.text.trim().split(/\r?\n/).filter(Boolean)).toHaveLength(1);
      }
    }

    // Simulate Option 2 nullification (datasetId -> null on the 3 historical orphan rows)
    await isoPrisma.neuralTrainingSample.updateMany({
      where: {
        id: {
          in: [
            '6f517cf1-9c6b-4272-892e-9b4e886634ad',
            'ecfecca8-2cd0-4b31-bf01-3c832c56ed3d',
            '4e5e8efd-0036-491f-95dd-7fe0f32e205e',
          ],
        },
      },
      data: { datasetId: null },
    });

    const postNullRes = await drMinh
      .get('/api/neural-db/export?format=csv&verifiedOnly=false&includeUnverified=true&skipConsentCheck=true')
      .send({ verifiedOnly: false })
      .expect(200);
    expect(postNullRes.headers['x-neurolink-eligible-count']).toBe('0');
    expect(postNullRes.headers['x-neurolink-excluded-count']).toBe('4');
    expect(postNullRes.headers['x-neurolink-exclusion-summary']).toContain('UNVERIFIED_SAMPLE:4');
    expect(postNullRes.headers['x-neurolink-exclusion-summary']).toContain('INVALID_CATEGORY_LABEL_PAIR:1');
    expect(postNullRes.headers['x-neurolink-exclusion-summary']).toContain('MISSING_SCHEMA_VERSION:4');
    expect(postNullRes.headers['x-neurolink-exclusion-summary']).toContain('CONSENT_METADATA_UNAVAILABLE:4');
    expect(postNullRes.text.trim().split(/\r?\n/).filter(Boolean)).toHaveLength(1);
  });

  it('4. shadow_verify performs ZERO writes to shadow PostgreSQL tables and fails closed on export', async () => {
    const app = createApp();
    const hoa = await registerAppClient(app, { username: 'hoa_shd', displayName: 'Hoa Shadow' });
    const drVerifier = await registerAppClient(app, {
      username: 'dr_shd',
      displayName: 'BS. Shadow',
    });
    await verifyProfessionalInIsoDb(drVerifier.user.id);

    const dsRes = await hoa
      .post('/api/eeg-datasets', { title: 'Shadow Target EEG', channelsCount: 6 })
      .expect(201);
    const datasetId = dsRes.body.dataset.id as string;

    const sampleRes = await hoa
      .post(
        '/api/neural-db/samples',
        makeSampleHttpPayload({
          datasetId,
          subjectCode: 'SUB-SHADOW-01',
          engineSource: 'python_qeeg_service',
          featureSchemaVersion: 'py_v1_6ch10_asym6_wpli6_glob8',
          dar: 2.31,
          bsi: 0.18,
          tar: 1.29,
        }),
      )
      .expect(201);
    await drVerifier
      .patch(`/api/neural-db/samples/${sampleRes.body.sample.id}/verify`, {})
      .expect(200);

    const policy = await insertPolicyVersion('v2026.3-shadow-test');
    await isoPrisma.eegConsentGrant.create({
      data: {
        datasetId,
        ownerId: hoa.user.id,
        granteeUserId: null,
        policyVersionId: policy.id,
        scope: 'AI_TRAINING',
        purpose: 'Active PG grant that shadow_verify must NOT trust when JSON is primary',
        status: 'ACTIVE',
        expiresAt: null,
      },
    });

    // Switch bundle to shadow_verify (JsonEegDatasetRepository primary + PrismaEegDatasetRepository shadow)
    const jsonRepo = new JsonEegDatasetRepository({ persistenceEnabled: false });
    await jsonRepo.create({
      id: datasetId,
      owner: {
        id: hoa.user.id,
        username: hoa.user.username,
        displayName: hoa.user.displayName,
      },
      patientCode: 'BN-****01',
      title: 'Shadow Target EEG',
      date: '26/12/2026',
      recordedAt: new Date('2026-12-26T00:00:00.000Z'),
      duration: '15 phút 00 giây',
      samplingRate: '250 Hz',
      channelsCount: 6,
      montage: '10-20',
      filter: '0.5 - 70 Hz',
      status: 'RAW_RECORDING',
      clinicalNote: 'Shadow test',
      registrationNote: 'Shadow test',
      registeredAt: new Date('2026-12-26T00:00:00.000Z'),
    });
    setStateStoreBundleForTesting(makeShadowVerifyBundle(isoPrisma, jsonRepo));

    const beforeCounts = {
      eegDataset: await isoPrisma.eegDataset.count(),
      eegConsentGrant: await isoPrisma.eegConsentGrant.count(),
      eegAccessAuditLog: await isoPrisma.eegAccessAuditLog.count(),
    };
    expect(beforeCounts.eegDataset).toBe(1);
    expect(beforeCounts.eegConsentGrant).toBe(1);
    expect(beforeCounts.eegAccessAuditLog).toBe(1);

    const exportRes = await drVerifier.get('/api/neural-db/export?format=csv').expect(200);
    expect(exportRes.headers['x-neurolink-eligibility-enforced']).toBe('true');
    expect(exportRes.headers['x-neurolink-eligible-count']).toBe('0');
    expect(exportRes.headers['x-neurolink-excluded-count']).toBe('1');
    expect(exportRes.headers['x-neurolink-exclusion-summary']).toContain(
      'CONSENT_METADATA_UNAVAILABLE:1',
    );
    expect(exportRes.text.trim().split(/\r?\n/).filter(Boolean)).toHaveLength(1);

    expect(await isoPrisma.eegDataset.count()).toBe(beforeCounts.eegDataset);
    expect(await isoPrisma.eegConsentGrant.count()).toBe(beforeCounts.eegConsentGrant);
    expect(await isoPrisma.eegAccessAuditLog.count()).toBe(beforeCounts.eegAccessAuditLog);
  });

  it('5. enforces authorization boundaries and preserves exact /stats & /samples response shapes', async () => {
    const app = createApp();
    const hoa = await registerAppClient(app, { username: 'hoa_auth', displayName: 'Hoa Auth' });
    const drAuth = await registerAppClient(app, { username: 'dr_auth', displayName: 'BS. Auth' });
    await verifyProfessionalInIsoDb(drAuth.user.id);

    // General user calling GET /api/neural-db/export -> 403
    await hoa.get('/api/neural-db/export?format=csv').expect(403);

    // Verified doctor attempting self-verification -> 403 SELF_VERIFICATION_PROHIBITED
    const docOwnSample = await drAuth
      .post(
        '/api/neural-db/samples',
        makeSampleHttpPayload({
          datasetId: null,
          subjectCode: 'SUB-DOC-SELF',
          engineSource: 'ts_dsp_fallback',
          featureSchemaVersion: 'ts_v1_6ch11_glob14',
          dar: 1.88,
          bsi: 0.11,
          tar: 1.12,
        }),
      )
      .expect(201);

    const selfVerifyRes = await drAuth
      .patch(`/api/neural-db/samples/${docOwnSample.body.sample.id}/verify`, {})
      .expect(403);
    expect(selfVerifyRes.body.error.code).toBe('SELF_VERIFICATION_PROHIBITED');

    // General user uploads own sample
    await hoa
      .post(
        '/api/neural-db/samples',
        makeSampleHttpPayload({
          datasetId: null,
          subjectCode: 'SUB-HOA-OWN',
          clinicalCategory: 'SLEEP_COGNITIVE',
          groundTruthLabel: 'CONTROL',
          engineSource: 'ts_dsp_fallback',
          featureSchemaVersion: 'ts_v1_6ch11_glob14',
          dar: 0.68,
          bsi: 0.04,
          tar: 0.79,
        }),
      )
      .expect(201);

    // GET /api/neural-db/stats preserves exact existing shape
    await hoa.get('/api/neural-db/stats').expect(403);
    const statsRes = await drAuth.get('/api/neural-db/stats').expect(200);
    expect(statsRes.body).toEqual({
      totalSamples: 2,
      verifiedSamples: 0,
      byLabel: {
        CONTROL: 1,
        ISCHEMIC_STROKE: 1,
        HEMORRHAGIC_STROKE: 0,
        EPILEPTIFORM_SLOWING: 0,
        COGNITIVE_FATIGUE: 0,
      },
      byCategory: {
        VASCULAR_STROKE: 1,
        EPILEPSY_ICU: 0,
        SLEEP_COGNITIVE: 1,
        HARDWARE_BCI: 0,
      },
      bySplit: {
        TRAIN: 2,
        VALIDATION: 0,
        TEST: 0,
        EXTERNAL_HOLDOUT: 0,
      },
      averages: {
        dar: 1.28,
        bsi: 0.075,
        tar: 0.955,
        wpli: 0.36,
      },
    });

    // GET /api/neural-db/samples preserves exact existing shape & scope
    const hoaListRes = await hoa.get('/api/neural-db/samples').expect(200);
    expect(Array.isArray(hoaListRes.body.samples)).toBe(true);
    expect(hoaListRes.body.samples).toHaveLength(1);
    expect(hoaListRes.body.samples[0].subjectCode).toBe('SUB-HOA-OWN');

    const drListRes = await drAuth.get('/api/neural-db/samples').expect(200);
    expect(Array.isArray(drListRes.body.samples)).toBe(true);
    expect(drListRes.body.samples).toHaveLength(2);
    expect(drListRes.body.samples[0]).toMatchObject({
      id: expect.any(String),
      datasetId: null,
      uploaderId: expect.any(String),
      subjectCode: expect.any(String),
      clinicalCategory: expect.any(String),
      groundTruthLabel: expect.any(String),
      split: expect.any(String),
      samplingRateHz: 500,
      channelsCount: 6,
      engineSource: 'ts_dsp_fallback',
      featureSchemaVersion: 'ts_v1_6ch11_glob14',
      spectralBands: {
        delta: expect.any(Number),
        theta: expect.any(Number),
        alpha: expect.any(Number),
        beta: expect.any(Number),
      },
      featureVector: expect.any(Array),
      waveformPreview: {
        time: expect.any(Array),
        channels: expect.any(Array),
        filtered: expect.any(Object),
      },
      verifiedById: null,
      deidentifiedConfirmed: true,
    });
  });
});
