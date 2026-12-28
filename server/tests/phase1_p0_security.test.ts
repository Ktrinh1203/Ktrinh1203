import type { Request, Response } from 'express';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { prisma } from '../src/lib/prisma.js';
import { getApp, makeAdmin, registerUser, resetDatabase } from './helpers.js';

beforeEach(resetDatabase);
afterAll(() => prisma.$disconnect());

async function createVerifiedDoctor(username: string, displayName = 'BS. Thử nghiệm') {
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
      note: 'Verified for P0 security regression test',
    })
    .expect(200);

  return { doctor, admin, profileId: profileRes.body.profile.id as string };
}

function buildMinimalSamplePayload(subjectCode: string) {
  return {
    subjectCode,
    clinicalCategory: 'SLEEP_COGNITIVE' as const,
    groundTruthLabel: 'CONTROL' as const,
    split: 'TRAIN' as const,
    dar: 0.82,
    bsi: 0.04,
    tar: 0.91,
    pri: 0.5,
    wpli: 0.35,
    spectralBands: { delta: 0.2, theta: 0.2, alpha: 0.4, beta: 0.2 },
    featureVector: Array.from({ length: 80 }, (_, idx) => Number((idx * 0.01).toFixed(3))),
    waveformPreview: {
      time: [0, 0.004, 0.008],
      channels: ['F3', 'F4'],
      filtered: { F3: [1.1, 1.2, 1.3], F4: [0.9, 1.0, 1.1] },
    },
    deidentifiedConfirmed: true,
  };
}

function buildSyntheticCsv(rows = 300, sfreq = 250): string {
  const lines = ['F3,F4,C3,C4,O1,O2'];
  for (let i = 0; i < rows; i++) {
    const t = i / sfreq;
    const val = (12 * Math.sin(2 * Math.PI * 10 * t)).toFixed(3);
    lines.push(`${val},${val},${val},${val},${val},${val}`);
  }
  return lines.join('\n');
}

describe('Phase 1 P0 Security Regressions', () => {
  it('1. enforces consultations auth, default mine scope, sample ownership IDOR, and claimed-ticket reply lock', async () => {
    const patientA = await registerUser({ username: 'patient_a' });
    const patientB = await registerUser({ username: 'patient_b' });
    const { doctor: doctor1 } = await createVerifiedDoctor('doc_claim_1', 'BS. Một');
    const { doctor: doctor2 } = await createVerifiedDoctor('doc_claim_2', 'BS. Hai');

    // Patient A creates a neural sample and a consultation ticket
    const sampleA = (
      await patientA.post('/api/neural-db/samples', buildMinimalSamplePayload('SUB-PAT-A')).expect(201)
    ).body.sample;

    const ticketA = (
      await patientA
        .post('/api/consultations', {
          title: 'Phiếu tư vấn riêng của bệnh nhân A',
          symptomSummary: 'Kiểm tra cô lập danh sách tư vấn theo người gửi.',
          clinicalCategory: 'SLEEP_COGNITIVE',
          bountyCredits: 50,
          neuralSampleId: sampleA.id,
        })
        .expect(201)
    ).body.ticket;

    // General user GET /api/consultations (no scope) defaults to 'mine' and excludes Patient A's ticket
    const bList = (await patientB.get('/api/consultations').expect(200)).body.tickets;
    expect(bList.some((t: { id: string }) => t.id === ticketA.id)).toBe(false);

    // General user calling ?scope=queue or ?scope=all gets 403
    await patientB.get('/api/consultations?scope=queue').expect(403);
    await patientB.get('/api/consultations?scope=all').expect(403);

    // General user attaching another user's neuralSampleId gets 403
    await patientB
      .post('/api/consultations', {
        title: 'Thử đính kèm mẫu của người khác',
        symptomSummary: 'Kiểm tra chống IDOR khi đính kèm neuralSampleId không thuộc sở hữu.',
        clinicalCategory: 'SLEEP_COGNITIVE',
        bountyCredits: 20,
        neuralSampleId: sampleA.id,
      })
      .expect(403);

    // Doctor 1 claims ticketA; Doctor 2 attempting to reply gets 409 TICKET_CLAIMED_BY_OTHER
    await doctor1.post(`/api/consultations/${ticketA.id}/claim`).expect(200);
    const stolenReply = await doctor2
      .post(`/api/consultations/${ticketA.id}/replies`, {
        waveAnalysisText: 'Thử phản hồi khi ca đã có bác sĩ khác tiếp nhận.',
        clinicalGuidanceText: 'Hệ thống phải chặn xung đột tiếp nhận ca.',
        recommendedFollowUp: 'Kiểm tra lại trạng thái.',
      })
      .expect(409);
    expect(stolenReply.body.error.code).toBe('TICKET_CLAIMED_BY_OTHER');
  });

  it('2. enforces neural-db scoping, verified-only stats/export, and anti-self-verification', async () => {
    const userA = await registerUser({ username: 'ndb_user_a' });
    const userB = await registerUser({ username: 'ndb_user_b' });
    const { doctor } = await createVerifiedDoctor('ndb_doc', 'BS. Neural DB');

    const sampleA = (
      await userA.post('/api/neural-db/samples', buildMinimalSamplePayload('NDB-A-01')).expect(201)
    ).body.sample;
    const sampleB = (
      await userB.post('/api/neural-db/samples', buildMinimalSamplePayload('NDB-B-01')).expect(201)
    ).body.sample;

    // General user GET /api/neural-db/samples ONLY sees their own sample
    const userAList = (await userA.get('/api/neural-db/samples').expect(200)).body.samples;
    expect(userAList.some((s: { id: string }) => s.id === sampleA.id)).toBe(true);
    expect(userAList.some((s: { id: string }) => s.id === sampleB.id)).toBe(false);

    // General user calling /stats or /export gets 403
    await userA.get('/api/neural-db/stats').expect(403);
    await userA.get('/api/neural-db/export?format=csv').expect(403);

    // Verified doctor calling PATCH /api/neural-db/samples/:id/verify on own sample gets 403 SELF_VERIFICATION_PROHIBITED
    const docSample = (
      await doctor.post('/api/neural-db/samples', buildMinimalSamplePayload('NDB-DOC-SELF')).expect(201)
    ).body.sample;
    const selfVerifyRes = await doctor
      .patch(`/api/neural-db/samples/${docSample.id}/verify`, { split: 'TEST' })
      .expect(403);
    expect(selfVerifyRes.body.error.code).toBe('SELF_VERIFICATION_PROHIBITED');
  });

  it('3. enforces qeeg dual auth (session cookie OR valid x-nodered-secret, rejecting unauth & bogus secret)', async () => {
    const app = getApp();
    const csvPayload = {
      filename: 'p0_auth_check.csv',
      csvText: buildSyntheticCsv(),
      samplingRateHz: 250,
      clinicalCategory: 'HARDWARE_BCI',
    };

    // Unauthenticated calls return 401
    await request(app).get('/api/qeeg/cases').expect(401);
    await request(app).post('/api/qeeg/analyze-case').send({ caseId: 'case_healthy_alpha' }).expect(401);
    await request(app).post('/api/qeeg/analyze-csv').send(csvPayload).expect(401);
    await request(app).get('/api/qeeg/export-pdf-summary?caseId=case_healthy_alpha').expect(401);

    // Bogus x-nodered-secret returns 401
    await request(app)
      .post('/api/qeeg/analyze-csv')
      .set('x-nodered-secret', 'definitely-wrong-secret')
      .send(csvPayload)
      .expect(401);

    // Authenticated user succeeds (200)
    const user = await registerUser({ username: 'qeeg_auth_user' });
    await user.get('/api/qeeg/cases').expect(200);
    await user.post('/api/qeeg/analyze-case', { caseId: 'case_healthy_alpha' }).expect(200);
    await user.post('/api/qeeg/analyze-csv', csvPayload).expect(200);
    await user.get('/api/qeeg/export-pdf-summary?caseId=case_healthy_alpha').expect(200);

    // Valid Node-RED secret header succeeds (200)
    const nrRes = await request(app)
      .post('/api/qeeg/analyze-csv')
      .set('x-nodered-secret', env.NODERED_INGEST_SECRET)
      .send(csvPayload)
      .expect(200);
    expect(nrRes.body.status).toBe('SUCCESS');
  });

  it('4. records ADMIN_LEGACY_PROFILE_OVERRIDE in VerificationAuditLog on legacy PATCH /api/admin/verifications/:id', async () => {
    const candidate = await registerUser({ username: 'legacy_doc' });
    const admin = await registerUser({ username: 'legacy_admin' });
    await makeAdmin(admin.user.id);

    const profRes = await candidate
      .post('/api/users/me/professional', {
        type: 'RESEARCHER',
        title: 'TS. Khoa học Thần kinh',
        specialty: 'Neuroimaging',
        institution: 'Đại học Y Dược',
        licenseOrOrcidNumber: '0000-0001-2345-6789',
        requestVerification: true,
      })
      .expect(200);

    await admin
      .patch(`/api/admin/verifications/${profRes.body.profile.id}`, {
        status: 'VERIFIED',
        note: 'Legacy override audit check',
      })
      .expect(200);

    const auditLogs = await prisma.verificationAuditLog.findMany({
      where: {
        actorId: admin.user.id,
        action: 'ADMIN_LEGACY_PROFILE_OVERRIDE',
      },
    });
    expect(auditLogs.length).toBeGreaterThanOrEqual(1);
    expect(auditLogs[0]!.action).toBe('ADMIN_LEGACY_PROFILE_OVERRIDE');
    expect(auditLogs[0]!.newState).toBe('VERIFIED');
  });

  it('5. enforces rewards redemption FSM (reject -> fulfill blocked with 409) and anti-self-approval (403)', async () => {
    const member = await registerUser({ username: 'reward_member' });
    const admin = await registerUser({ username: 'reward_admin' });
    await makeAdmin(admin.user.id);

    const reward = (
      await admin
        .post('/api/admin/rewards/catalog', {
          name: 'Tài liệu chuyên khảo qEEG',
          description: 'Bộ tài liệu phân tích điện não đồ chuẩn lâm sàng.',
          category: 'ACADEMIC_RESOURCE',
          creditCost: 100,
        })
        .expect(201)
    ).body.reward;

    // Member redeems -> REQUESTED, then admin REJECTs -> REJECTED -> subsequent FULFILL returns 409
    const memberRedeem = (
      await member.post('/api/rewards/redeem', { rewardId: reward.id }).expect(201)
    ).body.redemption;

    await admin
      .post(`/api/admin/rewards/redemptions/${memberRedeem.id}/decision`, {
        action: 'REJECT',
        adminNote: 'Từ chối để kiểm tra chuyển trạng thái FSM',
      })
      .expect(200);

    const doubleFulfill = await admin
      .post(`/api/admin/rewards/redemptions/${memberRedeem.id}/decision`, {
        action: 'FULFILL',
        fulfillmentInfo: 'Không được phép giao thưởng lại',
      })
      .expect(409);
    expect(doubleFulfill.body.error.code).toBe('INVALID_REDEMPTION_TRANSITION');

    // Admin cannot approve or fulfill their own redemption -> 403 SELF_APPROVAL_PROHIBITED
    const adminRedeem = (
      await admin.post('/api/rewards/redeem', { rewardId: reward.id }).expect(201)
    ).body.redemption;

    const selfApprove = await admin
      .post(`/api/admin/rewards/redemptions/${adminRedeem.id}/decision`, {
        action: 'APPROVE',
      })
      .expect(403);
    expect(selfApprove.body.error.code).toBe('SELF_APPROVAL_PROHIBITED');

    const selfFulfill = await admin
      .post(`/api/admin/rewards/redemptions/${adminRedeem.id}/decision`, {
        action: 'FULFILL',
      })
      .expect(403);
    expect(selfFulfill.body.error.code).toBe('SELF_APPROVAL_PROHIBITED');
  });

  it('6. prevents SUBMITTED contributions from leaking in /api/contributions/publications until APPROVED', async () => {
    const { doctor, admin } = await createVerifiedDoctor('contrib_pub_doc', 'BS. Nghiên cứu');
    const viewer = await registerUser({ username: 'contrib_viewer' });

    const post = (
      await doctor
        .post('/api/posts', { content: 'Nghiên cứu phân tích sóng chậm Delta sau đột quỵ.' })
        .expect(201)
    ).body.post;

    const submitted = (
      await doctor
        .post('/api/contributions', {
          postId: post.id,
          category: 'RESEARCH_CONTRIBUTION',
          summary: 'Đóng góp nghiên cứu chỉ số DAR và BSI trên bệnh nhân đột quỵ.',
        })
        .expect(201)
    ).body.contribution;
    expect(submitted.status).toBe('SUBMITTED');

    const pubsBefore = (await viewer.get('/api/contributions/publications').expect(200)).body
      .contributions;
    expect(pubsBefore.some((c: { id: string }) => c.id === submitted.id)).toBe(false);

    // Admin claims & approves -> now appears in publications
    await admin.post(`/api/admin/rewards/contributions/${submitted.id}/claim`).expect(200);
    await admin
      .post(`/api/admin/rewards/contributions/${submitted.id}/review`, {
        decision: 'APPROVE',
        scoreAccuracy: 5,
        scoreRelevance: 5,
        scoreUsefulness: 5,
        scoreOriginality: 4,
        scoreImpact: 5,
        awardedCredits: 150,
        feedback: 'Đạt chuẩn xuất bản học thuật.',
      })
      .expect(200);

    const pubsAfter = (await viewer.get('/api/contributions/publications').expect(200)).body
      .contributions;
    expect(pubsAfter.some((c: { id: string }) => c.id === submitted.id)).toBe(true);
  });

  it('7. rejects dev tunnel origins and unlisted localhost in csrf.ts production mode while allowing explicit CORS_ORIGINS', async () => {
    const savedEnv = {
      NODE_ENV: process.env.NODE_ENV,
      CORS_ORIGINS: process.env.CORS_ORIGINS,
      LEDGER_HMAC_SECRET: process.env.LEDGER_HMAC_SECRET,
      PAYMENT_WEBHOOK_SECRET: process.env.PAYMENT_WEBHOOK_SECRET,
      NODERED_INGEST_SECRET: process.env.NODERED_INGEST_SECRET,
      QEEG_INTERNAL_TOKEN: process.env.QEEG_INTERNAL_TOKEN,
    };

    try {
      vi.resetModules();
      process.env.NODE_ENV = 'production';
      process.env.CORS_ORIGINS = 'https://app.neurolink.vn';
      process.env.LEDGER_HMAC_SECRET = 'prod-test-ledger-hmac-secret-32b!';
      process.env.PAYMENT_WEBHOOK_SECRET = 'prod-test-webhook-hmac-secret-32b!';
      process.env.NODERED_INGEST_SECRET = 'prod-test-nodered-ingest-secret-32b!';
      process.env.QEEG_INTERNAL_TOKEN = 'test-prod-qeeg-internal-token-32b';

      const { isAllowedOrigin, csrfProtection } = await import('../src/middleware/csrf.js');

      const blockedOrigins = [
        'https://evil.trycloudflare.com',
        'https://evil.loca.lt',
        'https://evil.ngrok-free.app',
        'http://localhost:5173',
      ];
      for (const origin of blockedOrigins) {
        expect(isAllowedOrigin(origin)).toBe(false);

        const req = {
          method: 'POST',
          path: '/api/posts',
          originalUrl: '/api/posts',
          get: (header: string) =>
            header.toLowerCase() === 'origin'
              ? origin
              : header.toLowerCase() === 'host'
                ? 'api.neurolink.vn'
                : undefined,
        } as unknown as Request;
        const nextErr = await new Promise<unknown>((resolve) => {
          csrfProtection(req, {} as Response, (err?: unknown) => resolve(err ?? null));
        });
        expect(nextErr).toMatchObject({ status: 403, code: 'CSRF_ORIGIN_REJECTED' });
      }

      // Explicit CORS_ORIGINS entry is allowed
      expect(isAllowedOrigin('https://app.neurolink.vn')).toBe(true);
      const allowedReq = {
        method: 'POST',
        path: '/api/posts',
        originalUrl: '/api/posts',
        get: (header: string) =>
          header.toLowerCase() === 'origin' ? 'https://app.neurolink.vn' : undefined,
      } as unknown as Request;
      const allowedNextErr = await new Promise<unknown>((resolve) => {
        csrfProtection(allowedReq, {} as Response, (err?: unknown) => resolve(err ?? null));
      });
      expect(allowedNextErr).toBeNull();
    } finally {
      vi.resetModules();
      for (const [k, v] of Object.entries(savedEnv)) {
        if (v === undefined) {
          delete process.env[k];
        } else {
          process.env[k] = v;
        }
      }
    }
  });
});
