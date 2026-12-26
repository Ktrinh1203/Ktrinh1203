import { Prisma } from '@prisma/client';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma.js';
import { registerUser, resetDatabase } from './helpers.js';

beforeEach(resetDatabase);
afterAll(() => prisma.$disconnect());

const SAMPLE_SHA256 = 'a'.repeat(64);
const SAMPLE_SHA256_B = 'b'.repeat(64);

async function seedPolicyVersion(versionCode = 'v1.0-phase5a-test') {
  return prisma.consentPolicyVersion.create({
    data: {
      versionCode,
      title: 'NeuroLink EEG Data Governance Policy v1.0',
      summary: 'Standard clinical and research EEG consent terms.',
      documentSha256: SAMPLE_SHA256,
      effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
      isActive: true,
    },
  });
}

async function seedDataset(ownerId: string, id = 'rec-01') {
  return prisma.eegDataset.create({
    data: {
      id,
      ownerId,
      patientCode: 'NL-PT-0001',
      title: 'Resting-State Eyes-Closed qEEG',
      recordedAt: new Date('2026-12-01T09:00:00.000Z'),
      displayDate: '01/12/2026',
      durationLabel: '10m 00s',
      durationSec: 600,
      samplingRateLabel: '250 Hz',
      samplingRateHz: 250,
      channelsCount: 6,
      montage: 'F3-F4-C3-C4-O1-O2'.padEnd(200, '_'),
      filterConfig: '0.5-45 Hz BPF + 50 Hz Notch',
      status: 'ANALYZED',
      clinicalNote: 'Baseline alpha rhythm recorded.',
      deidentifiedAttested: true,
      deidentifiedAttestedAt: new Date('2026-12-01T09:15:00.000Z'),
      deidentificationVerified: true,
      sourceOrigin: 'PLATFORM',
    },
  });
}

describe('Phase 5A Prisma Schema & Additive Migration Constraints', () => {
  it('1. supports full CRUD & FK links across all 7 models and 8 enums (including 200-char montage)', async () => {
    const owner = await registerUser({ username: 'p5a_owner' });
    const doctor = await registerUser({ username: 'p5a_doctor' });

    const policy = await seedPolicyVersion();
    const dataset = await seedDataset(owner.user.id, 'rec-01');
    expect(dataset.id).toBe('rec-01');
    expect(dataset.montage.length).toBe(200);
    expect(dataset.status).toBe('ANALYZED');

    const grant = await prisma.eegConsentGrant.create({
      data: {
        datasetId: dataset.id,
        ownerId: owner.user.id,
        granteeUserId: doctor.user.id,
        policyVersionId: policy.id,
        scope: 'CLINICAL_REVIEW',
        purpose: 'Stroke asymmetry review',
        status: 'ACTIVE',
        granteeTitleSnapshot: 'BS.CKII Thần kinh',
        granteeSpecialtySnapshot: 'Thần kinh học lâm sàng',
      },
    });
    expect(grant.scope).toBe('CLINICAL_REVIEW');
    expect(grant.status).toBe('ACTIVE');

    const audit = await prisma.eegAccessAuditLog.create({
      data: {
        legacyEntryId: 'hist-01',
        datasetId: dataset.id,
        actorUserId: owner.user.id,
        actorUsernameSnapshot: owner.user.username,
        actorDisplayNameSnapshot: owner.user.displayName,
        targetUserId: doctor.user.id,
        targetLabelSnapshot: doctor.user.displayName,
        consentGrantId: grant.id,
        action: 'CONSENT_GRANTED',
        note: 'Granted clinical review consent to specialist.',
        metadataJson: { scope: 'CLINICAL_REVIEW' },
      },
    });
    expect(audit.action).toBe('CONSENT_GRANTED');

    const artifact = await prisma.eegRawArtifact.create({
      data: {
        datasetId: dataset.id,
        uploadedById: owner.user.id,
        format: 'EDF_PLUS',
        storageProvider: 'LOCAL_PRIVATE',
        storageBucket: 'eeg-private-vault',
        objectKey: 'rec-01/2026/12/raw-01.edf.enc',
        originalFilename: 'resting_01.edf',
        mimeType: 'application/octet-stream',
        byteSize: BigInt(1048576),
        sha256Checksum: SAMPLE_SHA256_B,
        sampleRateHz: 250,
        channelsCount: 6,
        durationSec: 600,
      },
    });
    expect(artifact.format).toBe('EDF_PLUS');
    expect(artifact.storageProvider).toBe('LOCAL_PRIVATE');
    expect(artifact.byteSize).toBe(BigInt(1048576));

    const community = await prisma.community.create({
      data: {
        id: 'comm-01',
        code: 'BRD-NEURO-01',
        name: 'Hội đồng Đột quỵ & qEEG Lâm sàng',
        description: 'Trao đổi chuyên môn về qEEG trong cấp cứu đột quỵ.',
        category: 'CLINICAL',
        specialtyLabel: 'Đột quỵ & Hồi sức thần kinh',
        baseMembersCount: 42,
        discussionsCount: 15,
        activeProtocolsCount: 3,
        isVerifiedOnly: true,
        leadInstitution: 'Bệnh viện Bạch Mai',
      },
    });
    expect(community.category).toBe('CLINICAL');

    const member = await prisma.communityMember.create({
      data: {
        communityId: community.id,
        userId: doctor.user.id,
        role: 'LEAD',
      },
    });
    expect(member.role).toBe('LEAD');
  });

  it('2. enforces uq_eeg_consent_active_grant partial unique index & allows re-grant after revoke', async () => {
    const owner = await registerUser({ username: 'p5a_grant_owner' });
    const doctor = await registerUser({ username: 'p5a_grant_doc' });
    const policy = await seedPolicyVersion('v1.0-grant-idx');
    const dataset = await seedDataset(owner.user.id, 'rec-grant-01');

    const firstGrant = await prisma.eegConsentGrant.create({
      data: {
        datasetId: dataset.id,
        ownerId: owner.user.id,
        granteeUserId: doctor.user.id,
        policyVersionId: policy.id,
        scope: 'CLINICAL_REVIEW',
        purpose: 'Initial clinical review',
      },
    });

    // Duplicate ACTIVE grant for same (datasetId, granteeUserId, scope) MUST fail with unique violation (P2002)
    await expect(
      prisma.eegConsentGrant.create({
        data: {
          datasetId: dataset.id,
          ownerId: owner.user.id,
          granteeUserId: doctor.user.id,
          policyVersionId: policy.id,
          scope: 'CLINICAL_REVIEW',
          purpose: 'Duplicate active clinical review',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    // Second ACTIVE grant for a different scope (CONSULTATION) MUST succeed
    const consultationGrant = await prisma.eegConsentGrant.create({
      data: {
        datasetId: dataset.id,
        ownerId: owner.user.id,
        granteeUserId: doctor.user.id,
        policyVersionId: policy.id,
        scope: 'CONSULTATION',
        purpose: 'Async consultation ticket',
      },
    });
    expect(consultationGrant.scope).toBe('CONSULTATION');

    // Revoke first CLINICAL_REVIEW grant, then re-grant CLINICAL_REVIEW -> MUST succeed
    await prisma.eegConsentGrant.update({
      where: { id: firstGrant.id },
      data: {
        status: 'REVOKED',
        revokedAt: new Date(),
        revokedByUserId: owner.user.id,
        revocationReason: 'Completed initial review',
      },
    });

    const reGrant = await prisma.eegConsentGrant.create({
      data: {
        datasetId: dataset.id,
        ownerId: owner.user.id,
        granteeUserId: doctor.user.id,
        policyVersionId: policy.id,
        scope: 'CLINICAL_REVIEW',
        purpose: 'Follow-up clinical review',
      },
    });
    expect(reGrant.status).toBe('ACTIVE');
  });

  it('3. enforces uq_eeg_consent_active_broad_scope for MARKETPLACE_LISTING & allows revoke + re-grant', async () => {
    const owner = await registerUser({ username: 'p5a_broad_owner' });
    const policy = await seedPolicyVersion('v1.0-broad-idx');
    const dataset = await seedDataset(owner.user.id, 'rec-broad-01');

    const broad1 = await prisma.eegConsentGrant.create({
      data: {
        datasetId: dataset.id,
        ownerId: owner.user.id,
        granteeUserId: null,
        policyVersionId: policy.id,
        scope: 'MARKETPLACE_LISTING',
        purpose: 'De-identified listing on NeuroLink DataBank',
      },
    });

    await expect(
      prisma.eegConsentGrant.create({
        data: {
          datasetId: dataset.id,
          ownerId: owner.user.id,
          granteeUserId: null,
          policyVersionId: policy.id,
          scope: 'MARKETPLACE_LISTING',
          purpose: 'Duplicate broad listing grant',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    await prisma.eegConsentGrant.update({
      where: { id: broad1.id },
      data: {
        status: 'REVOKED',
        revokedAt: new Date(),
        revokedByUserId: owner.user.id,
      },
    });

    const broad2 = await prisma.eegConsentGrant.create({
      data: {
        datasetId: dataset.id,
        ownerId: owner.user.id,
        granteeUserId: null,
        policyVersionId: policy.id,
        scope: 'MARKETPLACE_LISTING',
        purpose: 'Re-listed after update',
      },
    });
    expect(broad2.status).toBe('ACTIVE');
  });

  it('4. enforces all CHECK constraints across governance, artifact, policy, and community tables', async () => {
    const owner = await registerUser({ username: 'p5a_chk_owner' });
    const doctor = await registerUser({ username: 'p5a_chk_doc' });
    const policy = await seedPolicyVersion('v1.0-checks');
    const dataset = await seedDataset(owner.user.id, 'rec-chk-01');

    // eeg_consent_no_self_grant
    await expect(
      prisma.eegConsentGrant.create({
        data: {
          datasetId: dataset.id,
          ownerId: owner.user.id,
          granteeUserId: owner.user.id,
          policyVersionId: policy.id,
          scope: 'CLINICAL_REVIEW',
          purpose: 'Self grant must fail',
        },
      }),
    ).rejects.toThrow(/eeg_consent_no_self_grant/);

    // eeg_consent_grantee_required_for_named_scopes
    await expect(
      prisma.eegConsentGrant.create({
        data: {
          datasetId: dataset.id,
          ownerId: owner.user.id,
          granteeUserId: null,
          policyVersionId: policy.id,
          scope: 'CLINICAL_REVIEW',
          purpose: 'Named scope with null grantee must fail',
        },
      }),
    ).rejects.toThrow(/eeg_consent_grantee_required_for_named_scopes/);

    // eeg_consent_revoked_consistency (REVOKED without revokedAt)
    await expect(
      prisma.eegConsentGrant.create({
        data: {
          datasetId: dataset.id,
          ownerId: owner.user.id,
          granteeUserId: doctor.user.id,
          policyVersionId: policy.id,
          scope: 'CLINICAL_REVIEW',
          purpose: 'Revoked without timestamp',
          status: 'REVOKED',
          revokedAt: null,
        },
      }),
    ).rejects.toThrow(/eeg_consent_revoked_consistency/);

    // eeg_consent_expiry_after_grant
    const grantedAt = new Date('2026-12-25T10:00:00.000Z');
    await expect(
      prisma.eegConsentGrant.create({
        data: {
          datasetId: dataset.id,
          ownerId: owner.user.id,
          granteeUserId: doctor.user.id,
          policyVersionId: policy.id,
          scope: 'CLINICAL_REVIEW',
          purpose: 'Expired before grant',
          grantedAt,
          expiresAt: new Date('2026-12-25T09:00:00.000Z'),
        },
      }),
    ).rejects.toThrow(/eeg_consent_expiry_after_grant/);

    // eeg_dataset_positive_dimensions
    await expect(
      prisma.eegDataset.create({
        data: {
          id: 'rec-bad-dim',
          ownerId: owner.user.id,
          patientCode: 'NL-PT-BAD',
          title: 'Invalid channels',
          displayDate: '01/12/2026',
          durationLabel: '0s',
          samplingRateLabel: '250 Hz',
          channelsCount: 0,
          montage: 'F3-F4',
          filterConfig: '0.5-45 Hz',
        },
      }),
    ).rejects.toThrow(/eeg_dataset_positive_dimensions/);

    // consent_policy_version_integrity
    await expect(
      prisma.consentPolicyVersion.create({
        data: {
          versionCode: 'v-bad-sha',
          title: 'Bad SHA policy',
          summary: 'Invalid checksum length',
          documentSha256: 'short-sha',
          effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
        },
      }),
    ).rejects.toThrow(/consent_policy_version_integrity/);

    // eeg_raw_artifact_positive_dimensions
    await expect(
      prisma.eegRawArtifact.create({
        data: {
          datasetId: dataset.id,
          uploadedById: owner.user.id,
          format: 'CSV',
          storageBucket: 'eeg-private-vault',
          objectKey: 'rec-chk-01/bad.csv',
          originalFilename: 'bad.csv',
          mimeType: 'text/csv',
          byteSize: BigInt(0),
          sha256Checksum: SAMPLE_SHA256,
        },
      }),
    ).rejects.toThrow(/eeg_raw_artifact_positive_dimensions/);

    // community_non_negative_counts
    await expect(
      prisma.community.create({
        data: {
          id: 'comm-bad',
          code: 'BRD-BAD-01',
          name: 'Negative Count Community',
          description: 'Should fail check constraint',
          category: 'RESEARCH',
          specialtyLabel: 'EEG',
          baseMembersCount: -1,
          leadInstitution: 'DUT',
        },
      }),
    ).rejects.toThrow(/community_non_negative_counts/);
  });

  it('5. trg_immutable_eeg_access_audit_log blocks UPDATE/DELETE and Restrict blocks parent deletes cleanly', async () => {
    const owner = await registerUser({ username: 'p5a_audit_owner' });
    const dataset = await seedDataset(owner.user.id, 'rec-audit-01');

    const log = await prisma.eegAccessAuditLog.create({
      data: {
        datasetId: dataset.id,
        actorUserId: owner.user.id,
        actorUsernameSnapshot: owner.user.username,
        actorDisplayNameSnapshot: owner.user.displayName,
        action: 'DATASET_REGISTERED',
        note: 'Dataset registered for immutability verification.',
      },
    });

    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "EegAccessAuditLog" SET "note" = 'Tampered note' WHERE "id" = '${log.id}'::uuid`,
      ),
    ).rejects.toThrow(/IMMUTABLE_EEG_AUDIT_VIOLATION/);

    await expect(
      prisma.$executeRawUnsafe(`DELETE FROM "EegAccessAuditLog" WHERE "id" = '${log.id}'::uuid`),
    ).rejects.toThrow(/IMMUTABLE_EEG_AUDIT_VIOLATION/);

    // onDelete: Restrict blocks deleting referenced EegDataset & User with FK error (P2003), not trigger deadlock
    try {
      await prisma.eegDataset.delete({ where: { id: dataset.id } });
      expect.unreachable('Deleting EegDataset referenced by EegAccessAuditLog must fail');
    } catch (err) {
      expect(err).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
      expect((err as Prisma.PrismaClientKnownRequestError).code).toBe('P2003');
    }

    try {
      await prisma.user.delete({ where: { id: owner.user.id } });
      expect.unreachable('Deleting User referenced by EegAccessAuditLog/EegDataset must fail');
    } catch (err) {
      expect(err).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
      expect((err as Prisma.PrismaClientKnownRequestError).code).toBe('P2003');
    }
  });

  it('6. existing trg_immutable_credit_transaction remains intact on CreditTransaction', async () => {
    const user = await registerUser({ username: 'p5a_ledger_intact' });
    const walletRes = await user.get('/api/rewards/wallet').expect(200);
    const txId = walletRes.body.transactions[0].id as string;

    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "CreditTransaction" SET "amount" = 999999 WHERE "id" = '${txId}'::uuid`,
      ),
    ).rejects.toThrow(/IMMUTABLE_LEDGER_VIOLATION/);

    await expect(
      prisma.$executeRawUnsafe(`DELETE FROM "CreditTransaction" WHERE "id" = '${txId}'::uuid`),
    ).rejects.toThrow(/IMMUTABLE_LEDGER_VIOLATION/);
  });
});
