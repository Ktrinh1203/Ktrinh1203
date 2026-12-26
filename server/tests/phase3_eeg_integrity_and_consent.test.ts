import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { prisma } from '../src/lib/prisma.js';
import {
  PY_FEATURE_SCHEMA_VERSION,
  TS_ENGINE_SOURCE,
  TS_FEATURE_SCHEMA_VERSION,
} from '../src/modules/qeeg/qeeg-dsp.engine.js';
import { getApp, makeAdmin, registerUser, resetDatabase } from './helpers.js';

beforeEach(resetDatabase);
afterAll(() => prisma.$disconnect());

async function createVerifiedDoctor(username: string, displayName = 'BS. Thử nghiệm Phase 3') {
  const doctor = await registerUser({ username, displayName });
  const admin = await registerUser({ username: `admin_${username}` });
  await makeAdmin(admin.user.id);

  const profileRes = await doctor
    .post('/api/users/me/professional', {
      type: 'HEALTHCARE_PROFESSIONAL',
      title: displayName,
      specialty: 'Thần kinh học lâm sàng',
      institution: 'Bệnh viện Trung ương',
      licenseOrOrcidNumber: `BYT-${username}`,
      requestVerification: true,
    })
    .expect(200);

  await admin
    .patch(`/api/admin/verifications/${profileRes.body.profile.id}`, {
      status: 'VERIFIED',
      note: 'Verified for Phase 3 EEG integrity & consent test',
    })
    .expect(200);

  return { doctor, admin, profileId: profileRes.body.profile.id as string };
}

function buildOversizedCsv(rows = 15250, sfreq = 250): string {
  const lines = ['F3,F4,C3,C4,O1,O2'];
  for (let i = 0; i < rows; i++) {
    const t = i / sfreq;
    const v = (10 * Math.sin(2 * Math.PI * 10 * t)).toFixed(2);
    lines.push(`${v},${v},${v},${v},${v},${v}`);
  }
  return lines.join('\n');
}

function buildPartial8ChCsvWithDefects(rows = 300, sfreq = 250): string {
  const lines = ['time,F3,F4,C3,C4,T3,T4'];
  for (let i = 0; i < rows; i++) {
    const t = i / sfreq;
    const timeCell = i === 10 ? 'not_a_timestamp' : t.toFixed(5);
    const f3 = i === 25 ? 'NaN' : (10 * Math.sin(2 * Math.PI * 10 * t)).toFixed(3);
    const f4 = (10 * Math.sin(2 * Math.PI * 10 * t + 0.1)).toFixed(3);
    const c3 = (9 * Math.sin(2 * Math.PI * 10 * t + 0.2)).toFixed(3);
    const c4 = (9 * Math.sin(2 * Math.PI * 10 * t + 0.3)).toFixed(3);
    const t3 = (7 * Math.sin(2 * Math.PI * 9 * t)).toFixed(3);
    const t4 = (7 * Math.sin(2 * Math.PI * 9 * t + 0.1)).toFixed(3);
    lines.push(`${timeCell},${f3},${f4},${c3},${c4},${t3},${t4}`);
  }
  return lines.join('\n');
}

function buildNeuralSamplePayload(
  subjectCode: string,
  engineSource: 'python_qeeg_service' | 'ts_dsp_fallback',
  featureSchemaVersion: string,
  offset = 0,
) {
  return {
    subjectCode,
    clinicalCategory: 'SLEEP_COGNITIVE' as const,
    groundTruthLabel: 'CONTROL' as const,
    split: 'TRAIN' as const,
    dar: Number((0.75 + offset).toFixed(3)),
    bsi: Number((0.05 + offset * 0.1).toFixed(3)),
    tar: Number((0.88 + offset).toFixed(3)),
    pri: 0.48,
    wpli: 0.32,
    spectralBands: { delta: 0.2, theta: 0.2, alpha: 0.4, beta: 0.2 },
    featureVector: Array.from({ length: 80 }, (_, idx) => Number(((idx + 1) * 0.01).toFixed(3))),
    waveformPreview: {
      time: [0, 0.004, 0.008],
      channels: ['F3', 'F4'],
      filtered: { F3: [1.0, 1.2, 1.1], F4: [0.9, 1.1, 1.0] },
    },
    engineSource,
    featureSchemaVersion,
    deidentifiedConfirmed: true,
  };
}

describe('Phase 3 EEG Data Integrity, Schema Provenance & Consent Guards', () => {
  it('1. flags oversized CSV (>15,000 rows) with ROW_COUNT_LIMIT truncation metadata', async () => {
    const app = getApp();
    const res = await request(app)
      .post('/api/qeeg/analyze-csv')
      .set('x-nodered-secret', env.NODERED_INGEST_SECRET)
      .send({
        filename: 'oversized_15250_rows.csv',
        csvText: buildOversizedCsv(15250, 250),
        samplingRateHz: 250,
        clinicalCategory: 'HARDWARE_BCI',
      })
      .expect(200);

    expect(res.body.status).toBe('SUCCESS');
    expect(res.body.dataIntegrity).toBeDefined();
    expect(res.body.dataIntegrity.isTruncated).toBe(true);
    expect(res.body.dataIntegrity.limitType).toBe('ROW_COUNT_LIMIT');
    expect(res.body.dataIntegrity.originalRowCount).toBeGreaterThan(15000);
    expect(res.body.dataIntegrity.analyzedRowCount).toBe(15000);
  });

  it('2. drops non-canonical T3/T4 without misassigning into O1/O2 and counts NaN + invalid timestamps', async () => {
    const user = await registerUser({ username: 'csv_integrity_user' });
    const res = await user
      .post('/api/qeeg/analyze-csv', {
        filename: 'partial_8ch_defects.csv',
        csvText: buildPartial8ChCsvWithDefects(300, 250),
        clinicalCategory: 'HARDWARE_BCI',
      })
      .expect(200);

    expect(res.body.status).toBe('SUCCESS');
    expect(res.body.channelMapping).toBeDefined();
    expect(res.body.channelMapping.droppedChannels).toEqual(expect.arrayContaining(['T3', 'T4']));
    expect(res.body.channelMapping.missingPrimaryChannels).toEqual(
      expect.arrayContaining(['O1', 'O2']),
    );
    expect(res.body.channelMapping.processedChannels).not.toContain('O1');
    expect(res.body.channelMapping.processedChannels).not.toContain('O2');

    expect(res.body.dataIntegrity).toBeDefined();
    expect(res.body.dataIntegrity.missingValueCount).toBeGreaterThanOrEqual(1);
    expect(res.body.dataIntegrity.invalidTimestampCount).toBeGreaterThanOrEqual(1);
  });

  it('3. tags engineSource & matching featureSchemaVersion on case_healthy_alpha', async () => {
    const user = await registerUser({ username: 'qeeg_schema_user' });
    const res = await user
      .post('/api/qeeg/analyze-case', {
        caseId: 'case_healthy_alpha',
        timeWindowSec: 6,
      })
      .expect(200);

    expect(res.body.status).toBe('SUCCESS');
    if (res.body.engineSource === 'python_qeeg_service') {
      expect(res.body.featureSchemaVersion).toBe(PY_FEATURE_SCHEMA_VERSION);
    } else {
      expect(res.body.engineSource).toBe(TS_ENGINE_SOURCE);
      expect(res.body.featureSchemaVersion).toBe(TS_FEATURE_SCHEMA_VERSION);
    }
  });

  it('4. preserves engineSource & featureSchemaVersion round-trip and guards mixed-schema exports', async () => {
    const { doctor } = await createVerifiedDoctor('schema_doc', 'BS. Schema Export');

    const pySampleRes = await doctor
      .post(
        '/api/neural-db/samples',
        buildNeuralSamplePayload(
          'SUB-PY-01',
          'python_qeeg_service',
          'py_v1_6ch10_asym6_wpli6_glob8',
          0.0,
        ),
      )
      .expect(201);
    expect(pySampleRes.body.sample.engineSource).toBe('python_qeeg_service');
    expect(pySampleRes.body.sample.featureSchemaVersion).toBe('py_v1_6ch10_asym6_wpli6_glob8');

    const tsSampleRes = await doctor
      .post(
        '/api/neural-db/samples',
        buildNeuralSamplePayload(
          'SUB-TS-01',
          'ts_dsp_fallback',
          'ts_v1_6ch11_glob14',
          0.25,
        ),
      )
      .expect(201);
    expect(tsSampleRes.body.sample.engineSource).toBe('ts_dsp_fallback');
    expect(tsSampleRes.body.sample.featureSchemaVersion).toBe('ts_v1_6ch11_glob14');

    // Phase 5D-C2.1: Fail-closed ML training eligibility in default JSON mode excludes unverified/unconsented samples
    // (Full mixed-schema eligible export is verified end-to-end in phase5d_c21_postgres_eligibility.spec.ts with real AI_TRAINING consent grants.)
    const csvRes = await doctor.get('/api/neural-db/export?format=csv').expect(200);
    expect(csvRes.headers['x-neurolink-eligibility-enforced']).toBe('true');
    expect(csvRes.headers['x-neurolink-eligible-count']).toBe('0');
    expect(csvRes.headers['x-neurolink-excluded-count']).toBe('2');
    expect(csvRes.headers['x-neurolink-mixed-schemas']).toBeUndefined();
    const csvLines = csvRes.text.trim().split(/\r?\n/).filter(Boolean);
    expect(csvLines).toHaveLength(1);
    const headerLine = csvLines[0] ?? '';
    expect(headerLine).toContain('tpa_lockout,engine_source,feature_schema_version');

    // Filtered JSONL export also fails closed with empty body and eligibility metadata headers in JSON mode
    const jsonlRes = await doctor
      .get('/api/neural-db/export?format=jsonl&schemaVersion=ts_v1_6ch11_glob14')
      .expect(200);
    expect(jsonlRes.headers['x-neurolink-eligibility-enforced']).toBe('true');
    expect(jsonlRes.headers['x-neurolink-eligible-count']).toBe('0');
    expect(jsonlRes.headers['x-neurolink-excluded-count']).toBe('2');
    expect(jsonlRes.headers['x-neurolink-mixed-schemas']).toBeUndefined();
    const lines = jsonlRes.text.trim().split(/\r?\n/).filter(Boolean);
    expect(lines).toHaveLength(0);
  });

  it('5. blocks unauthorized DataBank resale of another user personal dataset with 403 DATA_OWNER_CONSENT_REQUIRED', async () => {
    const hoa = await registerUser({ username: 'hoa', displayName: 'Nguyễn Thanh Hoa' });
    const { doctor: doctorB } = await createVerifiedDoctor('doc_resale_b', 'BS. Resale Guard');

    const datasetRes = await hoa
      .post('/api/eeg-datasets', {
        title: 'Bản ghi EEG giấc ngủ cá nhân của Hoa',
        duration: '12 phút',
        samplingRate: '250 Hz',
        channelsCount: 6,
      })
      .expect(201);
    const hoaDatasetId = datasetRes.body.dataset.id as string;

    const resaleAttempt = await doctorB
      .post('/api/databank', {
        datasetId: hoaDatasetId,
        title: 'Gói dữ liệu rao bán trái phép',
        summary: 'Thử đăng bán dataset thuộc sở hữu của bệnh nhân Hoa.',
        clinicalCategory: 'SLEEP_COGNITIVE',
        methodologyNote: 'Ghi chú thử nghiệm kiểm soát quyền sở hữu Data Bank.',
        sampleCount: 10,
        channelsSpec: 'F3, F4, C3, C4, O1, O2',
        samplingRateHz: 250,
        priceCredits: 100,
        previewMetrics: {
          meanDar: 0.85,
          meanBsi: 0.04,
          meanTar: 0.92,
          meanWpli: 0.31,
          dominantBand: 'Alpha',
        },
        payloadCsv: 'F3,F4\n1.0,1.2\n1.1,1.3\n',
      })
      .expect(403);

    expect(resaleAttempt.body.error.code).toBe('DATA_OWNER_CONSENT_REQUIRED');
  });
});
