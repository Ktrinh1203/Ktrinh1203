import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { prisma } from '../src/lib/prisma.js';
import { exportNeuralDataset } from '../src/modules/neural-db/neural-db.service.js';
import {
  ALLOWED_CATEGORY_LABELS,
  evaluateTrainingEligibility,
  resolveTrainingConsentContext,
  SUPPORTED_EEG_TRAINING_SCHEMAS,
  TRAINING_ELIGIBILITY_POLICY_VERSION,
  type ConsentEvaluationContext,
  type TrainingEligibilityCandidate,
} from '../src/modules/neural-db/training-eligibility.policy.js';
import { getApp, registerUser, resetDatabase, makeAdmin } from './helpers.js';

function makeValidCandidate(
  overrides: Partial<TrainingEligibilityCandidate> = {},
): TrainingEligibilityCandidate {
  const channels = ['F3', 'F4', 'C3', 'C4', 'O1', 'O2'];
  const time = [0, 0.002, 0.004];
  const filtered = Object.fromEntries(channels.map((ch) => [ch, [1.1, 1.2, 1.3]]));

  return {
    id: '00000000-0000-4000-8000-000000000001',
    datasetId: 'rec-valid-01',
    uploaderId: 'user-uploader-1',
    verifiedById: 'user-verifier-2',
    subjectCode: 'SUB-VALID-01',
    clinicalCategory: 'VASCULAR_STROKE',
    groundTruthLabel: 'ISCHEMIC_STROKE',
    samplingRateHz: 500,
    channelsCount: 6,
    montage: 'F3, F4, C3, C4, O1, O2 (10-20)',
    signalQualityScore: 0.94,
    dar: 2.8,
    bsi: 0.21,
    tar: 1.4,
    pri: 1.2,
    wpli: 0.35,
    spectralBandsJson: JSON.stringify({
      delta: 0.4,
      theta: 0.2,
      alpha: 0.25,
      beta: 0.15,
      _meta: {
        engineSource: 'python_qeeg_service',
        featureSchemaVersion: 'py_v1_6ch10_asym6_wpli6_glob8',
      },
    }),
    featureVectorJson: JSON.stringify(Array.from({ length: 80 }, (_, idx) => (idx + 1) * 0.01)),
    waveformPreviewJson: JSON.stringify({ time, channels, filtered }),
    deidentifiedConfirmed: true,
    ...overrides,
  };
}

const ACTIVE_CONSENT: ConsentEvaluationContext = {
  status: 'ACTIVE',
  scope: 'AI_TRAINING',
  expiresAt: null,
};

describe('Phase 5D-C2.1 — ML Training Eligibility Policy (Unit)', () => {
  it('accepts valid EEG samples for both canonical v1 schemas with active AI_TRAINING consent', () => {
    expect(TRAINING_ELIGIBILITY_POLICY_VERSION).toBe('nl-training-eligibility-v1');
    expect(Object.keys(SUPPORTED_EEG_TRAINING_SCHEMAS).sort()).toEqual([
      'py_v1_6ch10_asym6_wpli6_glob8',
      'ts_v1_6ch11_glob14',
    ]);

    const pyDecision = evaluateTrainingEligibility(makeValidCandidate(), ACTIVE_CONSENT, {
      datasetExists: true,
    });
    expect(pyDecision).toEqual({
      eligible: true,
      policyVersion: 'nl-training-eligibility-v1',
      engineSource: 'python_qeeg_service',
      featureSchemaVersion: 'py_v1_6ch10_asym6_wpli6_glob8',
      reasons: [],
    });

    const tsDecision = evaluateTrainingEligibility(
      makeValidCandidate({
        spectralBandsJson: JSON.stringify({
          delta: 0.3,
          theta: 0.2,
          alpha: 0.35,
          beta: 0.15,
          _meta: {
            engineSource: 'ts_dsp_fallback',
            featureSchemaVersion: 'ts_v1_6ch11_glob14',
          },
        }),
      }),
      { status: 'ACTIVE', scope: 'AI_TRAINING', expiresAt: new Date('2099-01-01T00:00:00.000Z') },
      { datasetExists: true, now: new Date('2026-12-26T00:00:00.000Z') },
    );
    expect(tsDecision.eligible).toBe(true);
    expect(tsDecision.reasons).toEqual([]);
  });

  it('rejects unsupported modality (ECG) fail-closed', () => {
    const decision = evaluateTrainingEligibility(
      makeValidCandidate({ modality: 'ECG' }),
      ACTIVE_CONSENT,
      { datasetExists: true },
    );
    expect(decision.eligible).toBe(false);
    expect(decision.reasons).toContain('UNSUPPORTED_MODALITY');
  });

  it('collects ALL exclusion reasons without short-circuiting across verification, provenance, schema, signal, label, deid, and consent', () => {
    const broken = makeValidCandidate({
      modality: 'ECG',
      datasetId: 'rec-missing',
      verifiedById: null,
      subjectCode: '   ',
      montage: '',
      clinicalCategory: 'EPILEPSY_ICU',
      groundTruthLabel: 'ISCHEMIC_STROKE',
      samplingRateHz: 0,
      channelsCount: 2,
      signalQualityScore: 0,
      dar: -1,
      bsi: 1.5,
      wpli: -0.1,
      spectralBandsJson: '{bad-json',
      featureVectorJson: '[]',
      waveformPreviewJson: JSON.stringify({ time: [], channels: ['F3'], filtered: {} }),
      deidentifiedConfirmed: false,
    });

    const decision = evaluateTrainingEligibility(broken, { status: 'MISSING' }, { datasetExists: false });
    expect(decision.eligible).toBe(false);
    expect(decision.reasons).toEqual(
      expect.arrayContaining([
        'UNSUPPORTED_MODALITY',
        'UNVERIFIED_SAMPLE',
        'MISSING_PROVENANCE',
        'MISSING_DATASET_PROVENANCE',
        'CORRUPTED_SIGNAL_JSON',
        'MISSING_SCHEMA_VERSION',
        'INCOMPLETE_FEATURE_VECTOR',
        'INVALID_SPECTRAL_BANDS',
        'INVALID_BIOMARKERS',
        'INVALID_SIGNAL_METADATA',
        'CORRUPTED_WAVEFORM_PREVIEW',
        'INVALID_CATEGORY_LABEL_PAIR',
        'DEIDENTIFICATION_NOT_CONFIRMED',
        'CONSENT_NOT_GRANTED',
      ]),
    );
  });

  it('detects self-verified samples, unknown engines, incompatible schemas, engine/schema mismatches, and all consent failure states', () => {
    const selfVerified = evaluateTrainingEligibility(
      makeValidCandidate({ uploaderId: 'u-1', verifiedById: 'u-1' }),
      ACTIVE_CONSENT,
    );
    expect(selfVerified.reasons).toContain('SELF_VERIFIED_SAMPLE');

    const badEngine = evaluateTrainingEligibility(
      makeValidCandidate({
        spectralBandsJson: JSON.stringify({
          delta: 0.4,
          theta: 0.2,
          alpha: 0.25,
          beta: 0.15,
          _meta: {
            engineSource: 'unknown_vendor_engine',
            featureSchemaVersion: 'py_v1_6ch10_asym6_wpli6_glob8',
          },
        }),
      }),
      ACTIVE_CONSENT,
    );
    expect(badEngine.reasons).toContain('INVALID_ENGINE_SOURCE');

    const badSchema = evaluateTrainingEligibility(
      makeValidCandidate({
        spectralBandsJson: JSON.stringify({
          delta: 0.4,
          theta: 0.2,
          alpha: 0.25,
          beta: 0.15,
          _meta: {
            engineSource: 'python_qeeg_service',
            featureSchemaVersion: 'py_v2_experimental',
          },
        }),
      }),
      ACTIVE_CONSENT,
    );
    expect(badSchema.reasons).toContain('INCOMPATIBLE_SCHEMA_VERSION');

    const pairMismatch = evaluateTrainingEligibility(
      makeValidCandidate({
        spectralBandsJson: JSON.stringify({
          delta: 0.4,
          theta: 0.2,
          alpha: 0.25,
          beta: 0.15,
          _meta: {
            engineSource: 'python_qeeg_service',
            featureSchemaVersion: 'ts_v1_6ch11_glob14',
          },
        }),
      }),
      ACTIVE_CONSENT,
    );
    expect(pairMismatch.reasons).toContain('INCOMPATIBLE_ENGINE_SCHEMA_PAIR');

    const shortVectorWithValidSchema = evaluateTrainingEligibility(
      makeValidCandidate({ featureVectorJson: JSON.stringify([0.1, 0.2]) }),
      ACTIVE_CONSENT,
    );
    expect(shortVectorWithValidSchema.reasons).toContain('INCOMPLETE_FEATURE_VECTOR');

    const nonNumericVector = evaluateTrainingEligibility(
      makeValidCandidate({
        featureVectorJson: JSON.stringify([
          ...Array.from({ length: 79 }, (_, idx) => idx * 0.01),
          'bad',
        ]),
      }),
      ACTIVE_CONSENT,
    );
    expect(nonNumericVector.reasons).toContain('INCOMPLETE_FEATURE_VECTOR');

    const wrongLengthVector = evaluateTrainingEligibility(
      makeValidCandidate({
        featureVectorJson: JSON.stringify(Array.from({ length: 81 }, (_, idx) => idx * 0.01)),
      }),
      ACTIVE_CONSENT,
    );
    expect(wrongLengthVector.reasons).toContain('INCOMPLETE_FEATURE_VECTOR');

    const missingFilteredChannel = evaluateTrainingEligibility(
      makeValidCandidate({
        waveformPreviewJson: JSON.stringify({
          time: [0, 0.002],
          channels: ['F3', 'F4', 'C3', 'C4', 'O1', 'O2'],
          filtered: { F3: [1, 2], F4: [1, 2], C3: [1, 2], C4: [1, 2], O1: [1, 2] },
        }),
      }),
      ACTIVE_CONSENT,
    );
    expect(missingFilteredChannel.reasons).toContain('CORRUPTED_WAVEFORM_PREVIEW');

    const mismatchedWaveformLength = evaluateTrainingEligibility(
      makeValidCandidate({
        waveformPreviewJson: JSON.stringify({
          time: [0, 0.002],
          channels: ['F3', 'F4', 'C3', 'C4', 'O1', 'O2'],
          filtered: Object.fromEntries(
            ['F3', 'F4', 'C3', 'C4', 'O1', 'O2'].map((ch) => [ch, [1]]),
          ),
        }),
      }),
      ACTIVE_CONSENT,
    );
    expect(mismatchedWaveformLength.reasons).toContain('CORRUPTED_WAVEFORM_PREVIEW');

    const nullDatasetNoMissingProv = evaluateTrainingEligibility(
      makeValidCandidate({ datasetId: null }),
      { status: 'UNAVAILABLE', reason: 'NO_LINKED_DATASET_CONSENT_RECORD' },
    );
    expect(nullDatasetNoMissingProv.reasons).toEqual(['CONSENT_METADATA_UNAVAILABLE']);

    expect(
      evaluateTrainingEligibility(makeValidCandidate(), { status: 'REVOKED' }).reasons,
    ).toContain('CONSENT_REVOKED');
    expect(
      evaluateTrainingEligibility(makeValidCandidate(), { status: 'EXPIRED' }).reasons,
    ).toContain('CONSENT_EXPIRED');
    expect(
      evaluateTrainingEligibility(
        makeValidCandidate(),
        { status: 'ACTIVE', scope: 'AI_TRAINING', expiresAt: new Date('2026-01-01T00:00:00Z') },
        { now: new Date('2026-12-26T00:00:00Z') },
      ).reasons,
    ).toContain('CONSENT_EXPIRED');
    expect(
      evaluateTrainingEligibility(
        makeValidCandidate(),
        { status: 'ACTIVE', scope: 'AI_TRAINING', expiresAt: new Date('2026-12-26T00:00:00Z') },
        { now: new Date('2026-12-26T00:00:00Z') },
      ).reasons,
    ).toContain('CONSENT_EXPIRED');
    expect(
      evaluateTrainingEligibility(
        makeValidCandidate(),
        {
          status: 'ACTIVE',
          scope: 'CLINICAL_REVIEW' as unknown as 'AI_TRAINING',
          expiresAt: null,
        },
      ).reasons,
    ).toContain('CONSENT_EXPIRED');
    expect(
      evaluateTrainingEligibility(makeValidCandidate(), {
        status: 'UNAVAILABLE',
        reason: 'NO_LINKED_DATASET_CONSENT_RECORD',
      }).reasons,
    ).toContain('CONSENT_METADATA_UNAVAILABLE');
  });

  it('enforces ALLOWED_CATEGORY_LABELS matrix accurately', () => {
    for (const [category, labels] of Object.entries(ALLOWED_CATEGORY_LABELS)) {
      for (const label of labels) {
        const d = evaluateTrainingEligibility(
          makeValidCandidate({ clinicalCategory: category, groundTruthLabel: label }),
          ACTIVE_CONSENT,
        );
        expect(d.reasons).not.toContain('INVALID_CATEGORY_LABEL_PAIR');
      }
    }
    const invalidPair = evaluateTrainingEligibility(
      makeValidCandidate({ clinicalCategory: 'HARDWARE_BCI', groundTruthLabel: 'HEMORRHAGIC_STROKE' }),
      ACTIVE_CONSENT,
    );
    expect(invalidPair.reasons).toContain('INVALID_CATEGORY_LABEL_PAIR');
  });

  it('resolves consent context fail-closed for null datasetId, json, shadow_verify, and postgres modes', async () => {
    const fakePrisma = {} as unknown as PrismaClient;

    const noDataset = await resolveTrainingConsentContext(
      { datasetId: null },
      { backend: 'postgres', prismaClient: fakePrisma },
    );
    expect(noDataset.consent).toEqual({
      status: 'UNAVAILABLE',
      reason: 'NO_LINKED_DATASET_CONSENT_RECORD',
    });

    const findByIdSpy = vi.fn(async () => ({ id: 'rec-1' }) as never);
    const jsonRes = await resolveTrainingConsentContext(
      { datasetId: 'rec-1' },
      { backend: 'json', prismaClient: fakePrisma, datasetRepo: { findById: findByIdSpy } },
    );
    expect(jsonRes).toEqual({
      datasetExists: true,
      consent: { status: 'UNAVAILABLE', reason: 'JSON_MODE_LACKS_AI_TRAINING_CONSENT_SCOPE' },
    });

    const shadowRes = await resolveTrainingConsentContext(
      { datasetId: 'rec-missing' },
      {
        backend: 'shadow_verify',
        prismaClient: fakePrisma,
        datasetRepo: { findById: vi.fn(async () => null) },
      },
    );
    expect(shadowRes).toEqual({
      datasetExists: false,
      consent: { status: 'UNAVAILABLE', reason: 'JSON_MODE_LACKS_AI_TRAINING_CONSENT_SCOPE' },
    });

    const pgMock = {
      eegDataset: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'rec-pg-1' })
          .mockResolvedValueOnce({ id: 'rec-pg-1' })
          .mockResolvedValueOnce({ id: 'rec-pg-1' })
          .mockResolvedValueOnce({ id: 'rec-pg-1' })
          .mockResolvedValueOnce({ id: 'rec-pg-1' }),
      },
      eegConsentGrant: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([{ status: 'ACTIVE', expiresAt: null }])
          .mockResolvedValueOnce([{ status: 'REVOKED', expiresAt: null }])
          .mockResolvedValueOnce([{ status: 'ACTIVE', expiresAt: new Date('2025-01-01T00:00:00Z') }])
          .mockResolvedValueOnce([{ status: 'EXPIRED', expiresAt: new Date('2025-01-01T00:00:00Z') }])
          .mockResolvedValueOnce([]),
      },
    } as unknown as PrismaClient;

    const now = new Date('2026-12-26T00:00:00Z');
    expect(
      await resolveTrainingConsentContext({ datasetId: 'rec-missing' }, { backend: 'postgres', prismaClient: pgMock, now }),
    ).toEqual({ datasetExists: false, consent: { status: 'MISSING' } });

    expect(
      await resolveTrainingConsentContext({ datasetId: 'rec-pg-1' }, { backend: 'postgres', prismaClient: pgMock, now }),
    ).toEqual({ datasetExists: true, consent: { status: 'ACTIVE', scope: 'AI_TRAINING', expiresAt: null } });

    expect(
      await resolveTrainingConsentContext({ datasetId: 'rec-pg-1' }, { backend: 'postgres', prismaClient: pgMock, now }),
    ).toEqual({ datasetExists: true, consent: { status: 'REVOKED' } });

    expect(
      await resolveTrainingConsentContext({ datasetId: 'rec-pg-1' }, { backend: 'postgres', prismaClient: pgMock, now }),
    ).toEqual({ datasetExists: true, consent: { status: 'EXPIRED' } });

    expect(
      await resolveTrainingConsentContext({ datasetId: 'rec-pg-1' }, { backend: 'postgres', prismaClient: pgMock, now }),
    ).toEqual({ datasetExists: true, consent: { status: 'EXPIRED' } });

    expect(
      await resolveTrainingConsentContext({ datasetId: 'rec-pg-1' }, { backend: 'postgres', prismaClient: pgMock, now }),
    ).toEqual({ datasetExists: true, consent: { status: 'MISSING' } });
  });

  it('exportNeuralDataset filters ineligible rows in PG mode, aggregates non-PII exclusion counts, and applies schemaVersion filter among eligible rows', async () => {
    const eligiblePyRow = {
      ...makeValidCandidate({ id: 'sample-py-ok', datasetId: 'rec-ok', subjectCode: 'SUB-PY-OK' }),
      split: 'TRAIN',
      tpaLockoutTriggered: false,
      createdAt: new Date('2026-12-26T00:00:00Z'),
      uploader: { id: 'user-uploader-1', username: 'up1', displayName: 'Up 1', avatarUrl: null, professionalProfiles: [] },
      verifiedBy: { id: 'user-verifier-2', username: 'ver2', displayName: 'Ver 2', avatarUrl: null, professionalProfiles: [] },
    };
    const eligibleTsRow = {
      ...makeValidCandidate({
        id: 'sample-ts-ok',
        datasetId: 'rec-ok',
        subjectCode: 'SUB-TS-OK',
        spectralBandsJson: JSON.stringify({
          delta: 0.3,
          theta: 0.2,
          alpha: 0.35,
          beta: 0.15,
          _meta: { engineSource: 'ts_dsp_fallback', featureSchemaVersion: 'ts_v1_6ch11_glob14' },
        }),
      }),
      split: 'TEST',
      tpaLockoutTriggered: false,
      createdAt: new Date('2026-12-26T01:00:00Z'),
      uploader: { id: 'user-uploader-1', username: 'up1', displayName: 'Up 1', avatarUrl: null, professionalProfiles: [] },
      verifiedBy: { id: 'user-verifier-2', username: 'ver2', displayName: 'Ver 2', avatarUrl: null, professionalProfiles: [] },
    };
    const ineligibleUnverifiedRow = {
      ...makeValidCandidate({
        id: 'sample-bad',
        datasetId: 'rec-revoked',
        verifiedById: null,
        subjectCode: 'SUB-SECRET-PII-CHECK',
      }),
      split: 'TRAIN',
      tpaLockoutTriggered: false,
      createdAt: new Date('2026-12-26T02:00:00Z'),
      uploader: { id: 'user-uploader-1', username: 'up1', displayName: 'Up 1', avatarUrl: null, professionalProfiles: [] },
      verifiedBy: null,
    };

    const mockPrisma = {
      neuralTrainingSample: {
        findMany: vi.fn(async () => [eligiblePyRow, eligibleTsRow, ineligibleUnverifiedRow]),
      },
      eegDataset: {
        findFirst: vi.fn(async ({ where }: { where: { id: string } }) => ({ id: where.id })),
      },
      eegConsentGrant: {
        findMany: vi.fn(async ({ where }: { where: { datasetId: string } }) =>
          where.datasetId === 'rec-ok'
            ? [{ status: 'ACTIVE', expiresAt: null }]
            : [{ status: 'REVOKED', expiresAt: null }],
        ),
      },
    } as unknown as PrismaClient;

    const unfiltered = await exportNeuralDataset(
      'admin-1',
      'ADMIN',
      { format: 'jsonl' },
      { backend: 'postgres', prismaClient: mockPrisma, now: new Date('2026-12-26T03:00:00Z') },
    );
    expect(unfiltered.hasMixedSchemas).toBe(true);
    expect(unfiltered.distinctSchemas).toEqual([
      'py_v1_6ch10_asym6_wpli6_glob8',
      'ts_v1_6ch11_glob14',
    ]);
    expect(unfiltered.eligibilityMeta).toEqual({
      policyVersion: TRAINING_ELIGIBILITY_POLICY_VERSION,
      enforced: true,
      eligibleCount: 2,
      excludedCount: 1,
      exclusionSummary: 'CONSENT_REVOKED:1,UNVERIFIED_SAMPLE:1',
    });
    expect(unfiltered.body).not.toContain('SUB-SECRET-PII-CHECK');

    const filtered = await exportNeuralDataset(
      'admin-1',
      'ADMIN',
      { format: 'csv', schemaVersion: 'ts_v1_6ch11_glob14' },
      { backend: 'postgres', prismaClient: mockPrisma, now: new Date('2026-12-26T03:00:00Z') },
    );
    expect(filtered.hasMixedSchemas).toBe(false);
    expect(filtered.distinctSchemas).toEqual(['ts_v1_6ch11_glob14']);
    expect(filtered.eligibilityMeta.eligibleCount).toBe(1);
    expect(filtered.eligibilityMeta.excludedCount).toBe(1);
    const csvLines = filtered.body.trim().split('\n');
    expect(csvLines).toHaveLength(2);
    expect(csvLines[0]).toContain('tpa_lockout,engine_source,feature_schema_version,f0');
    expect(csvLines[0]).toContain('f79');
    expect(csvLines[1]).toContain('SUB-TS-OK');

    // Fails closed in json & shadow_verify modes even for verified samples
    const datasetRepoMock = { findById: vi.fn(async () => ({ id: 'rec-ok' }) as never) };
    for (const nonPgBackend of ['json', 'shadow_verify'] as const) {
      const nonPgExport = await exportNeuralDataset(
        'admin-1',
        'ADMIN',
        { format: 'csv' },
        {
          backend: nonPgBackend,
          prismaClient: mockPrisma,
          datasetRepo: datasetRepoMock,
          now: new Date('2026-12-26T03:00:00Z'),
        },
      );
      expect(nonPgExport.eligibilityMeta.eligibleCount).toBe(0);
      expect(nonPgExport.eligibilityMeta.excludedCount).toBe(3);
      expect(nonPgExport.eligibilityMeta.exclusionSummary).toContain('CONSENT_METADATA_UNAVAILABLE:3');
      expect(nonPgExport.body.trim().split('\n')).toHaveLength(1);
    }

    // Unverified non-admin rejected 403 PROFESSIONAL_VERIFICATION_REQUIRED
    const unverifiedPrisma = {
      professionalProfile: { findFirst: vi.fn(async () => null) },
    } as unknown as PrismaClient;
    await expect(
      exportNeuralDataset('user-unverified', 'USER', { format: 'csv' }, { prismaClient: unverifiedPrisma }),
    ).rejects.toMatchObject({ status: 403, code: 'PROFESSIONAL_VERIFICATION_REQUIRED' });
  });
});

describe('Phase 5D-C2.1 — HTTP /api/neural-db/export Hardening (JSON Mode)', () => {
  beforeEach(resetDatabase);
  afterAll(() => prisma.$disconnect());

  it('rejects bypass query parameters/body, blocks general users 403, and always sets eligibility metadata headers on GET /api/neural-db/export', async () => {
    const app = getApp();
    const general = await registerUser({ username: 'c21_gen', displayName: 'General C21' });
    const doctor = await registerUser({ username: 'c21_doc', displayName: 'BS C21' });
    const admin = await registerUser({ username: 'c21_adm', displayName: 'Admin C21' });
    await makeAdmin(admin.user.id);

    await general.get('/api/neural-db/export?format=csv').expect(403);

    const profRes = await doctor
      .post('/api/users/me/professional', {
        type: 'HEALTHCARE_PROFESSIONAL',
        title: 'BS. Thần kinh',
        specialty: 'qEEG',
        institution: 'BV Test',
        licenseOrOrcidNumber: 'BYT-C21',
        requestVerification: true,
      })
      .expect(200);
    await admin
      .patch(`/api/admin/verifications/${profRes.body.profile.id}`, {
        status: 'VERIFIED',
        note: 'Verified C21',
      })
      .expect(200);

    const channels = ['F3', 'F4', 'C3', 'C4', 'O1', 'O2'];
    await doctor
      .post('/api/neural-db/samples', {
        subjectCode: 'SUB-BYPASS-CHECK',
        clinicalCategory: 'SLEEP_COGNITIVE',
        groundTruthLabel: 'CONTROL',
        split: 'TRAIN',
        dar: 0.75,
        bsi: 0.05,
        tar: 0.88,
        pri: 0.48,
        wpli: 0.32,
        spectralBands: { delta: 0.2, theta: 0.2, alpha: 0.4, beta: 0.2 },
        featureVector: Array.from({ length: 80 }, (_, idx) => Number(((idx + 1) * 0.01).toFixed(3))),
        waveformPreview: {
          time: [0, 0.004, 0.008],
          channels,
          filtered: Object.fromEntries(channels.map((ch) => [ch, [1.0, 1.1, 1.2]])),
        },
        engineSource: 'ts_dsp_fallback',
        featureSchemaVersion: 'ts_v1_6ch11_glob14',
        deidentifiedConfirmed: true,
      })
      .expect(201);

    const res = await doctor
      .get('/api/neural-db/export?format=csv&verifiedOnly=false&includeUnverified=true&skipConsentCheck=true&bypassEligibility=true')
      .send({ verifiedOnly: false })
      .expect(200);

    expect(res.headers['x-neurolink-eligibility-policy']).toBe('nl-training-eligibility-v1');
    expect(res.headers['x-neurolink-eligibility-enforced']).toBe('true');
    expect(res.headers['x-neurolink-eligible-count']).toBe('0');
    expect(res.headers['x-neurolink-excluded-count']).toBe('1');
    expect(res.headers['x-neurolink-exclusion-summary']).toContain('UNVERIFIED_SAMPLE:1');
    expect(res.headers['x-neurolink-exclusion-summary']).toContain('CONSENT_METADATA_UNAVAILABLE:1');
    const lines = res.text.trim().split(/\r?\n/).filter(Boolean);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('f79');
    void request(app);
  });
});
