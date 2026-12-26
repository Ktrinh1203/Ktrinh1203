import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  LEGACY_POLICY_VERSION,
  assertSafeTargetDatabase,
  buildMigrationPlan,
  createImmutableJsonBackup,
  executeJsonToPgMigration,
  exportPgToJsonAndValidate,
  extractDatabaseName,
  extractUsernameFromTargetLabel,
  mapCommunityCategory,
  parseDurationSec,
  parseLegacyDisplayDateUtc,
  parseSamplingRateHz,
  reconcileJsonVsPg,
  sha256File,
  sha256String,
  unmapCommunityCategory,
  validateRawJsonStores,
  type LegacyCommunity,
  type LegacyEegDataset,
  type UserLookupRow,
} from '../scripts/lib/json-migration.lib.js';
import { prisma } from '../src/lib/prisma.js';
import { registerUser, resetDatabase } from './helpers.js';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, '../..');
const FIXTURES_DIR = path.join(TEST_DIR, 'fixtures', 'phase5b');
const FIXTURE_EEG_JSON = path.join(FIXTURES_DIR, 'eeg_datasets.json');
const FIXTURE_COMMUNITIES_JSON = path.join(FIXTURES_DIR, 'communities.json');
const PROTECTED_RUNTIME_STATE_DIR = path.join(REPO_ROOT, 'server', 'storage', 'state');

const tempDirs: string[] = [];

function resolveActiveTestConfirmDb(): string {
  const dbName = extractDatabaseName(process.env.TEST_DATABASE_URL || '');
  if (!dbName || dbName.toLowerCase() === 'pbl4_web') {
    throw new Error(
      `FORBIDDEN_TEST_DATABASE: Invalid active TEST_DATABASE_URL database "${dbName || '<empty>'}"`,
    );
  }
  return dbName;
}

function makeTempDir(prefix = 'phase5b-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeWritableTempCopy(dir: string): { eegFilePath: string; communitiesFilePath: string } {
  const eegFilePath = path.join(dir, 'eeg_datasets.json');
  const communitiesFilePath = path.join(dir, 'communities.json');
  fs.copyFileSync(FIXTURE_EEG_JSON, eegFilePath);
  fs.copyFileSync(FIXTURE_COMMUNITIES_JSON, communitiesFilePath);
  return { eegFilePath, communitiesFilePath };
}

async function verifyProfessional(userId: string, type: 'HEALTHCARE_PROFESSIONAL' | 'RESEARCHER' = 'HEALTHCARE_PROFESSIONAL') {
  await prisma.professionalProfile.create({
    data: {
      userId,
      type,
      title: type === 'HEALTHCARE_PROFESSIONAL' ? 'BS. CKII Thần kinh' : 'PGS. TS. BCI',
      specialty: type === 'HEALTHCARE_PROFESSIONAL' ? 'Thần kinh học lâm sàng' : 'Khoa học thần kinh tính toán',
      verificationStatus: 'VERIFIED',
      verifiedAt: new Date('2026-01-15T00:00:00.000Z'),
    },
  });
}

async function seedLegacyActorsInTestDb() {
  const hoa = await registerUser({ username: 'hoa_health', displayName: 'Nguyễn Thanh Hoa' });
  const tuan = await registerUser({ username: 'tuan_bme', displayName: 'Lê Quốc Tuấn' });
  const drMinh = await registerUser({ username: 'dr_minh', displayName: 'BS. CKII Nguyễn Văn Minh' });
  const profLan = await registerUser({ username: 'prof_lan', displayName: 'PGS. TS. Trần Mai Lan' });

  await verifyProfessional(drMinh.user.id, 'HEALTHCARE_PROFESSIONAL');
  await verifyProfessional(profLan.user.id, 'RESEARCHER');

  return { hoa, tuan, drMinh, profLan };
}

beforeEach(resetDatabase);

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (!dir || !fs.existsSync(dir)) continue;
    // Restore write permissions on read-only backup files before cleanup
    const stack = [dir];
    while (stack.length > 0) {
      const current = stack.pop();
      if (!current) continue;
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else {
          try {
            fs.chmodSync(full, 0o666);
          } catch {
            // ignore cleanup chmod error
          }
        }
      }
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

afterAll(() => prisma.$disconnect());

describe('Phase 5B — JSON Data Migration Rehearsal', () => {
  // -------------------------------------------------------------------------
  // 1. DB Safety Guard & Immutable Backup
  // -------------------------------------------------------------------------
  describe('1. DB safety guard & immutable backup', () => {
    it('extracts database name cleanly and rejects pbl4_web unconditionally', () => {
      expect(extractDatabaseName('postgresql://pbl4:secret@localhost:5432/pbl4_web?schema=public')).toBe('pbl4_web');
      expect(() =>
        assertSafeTargetDatabase({
          databaseUrl: 'postgresql://pbl4:secret@localhost:5432/pbl4_web?schema=public',
          dryRun: true,
        }),
      ).toThrow(/FORBIDDEN_TARGET_DATABASE/);
      expect(() =>
        assertSafeTargetDatabase({
          databaseUrl: 'postgresql://pbl4:secret@localhost:5432/PBL4_WEB?schema=public',
          dryRun: false,
          confirmDb: 'PBL4_WEB',
          allowTestDbForUnitTests: true,
        }),
      ).toThrow(/FORBIDDEN_TARGET_DATABASE/);
    });

    it('rejects pbl4_web_test by default unless allowTestDbForUnitTests is true', () => {
      const testUrl = 'postgresql://pbl4:secret@localhost:5432/pbl4_web_test?schema=public';
      expect(() =>
        assertSafeTargetDatabase({
          databaseUrl: testUrl,
          dryRun: true,
        }),
      ).toThrow(/FORBIDDEN_TARGET_DATABASE/);

      expect(
        assertSafeTargetDatabase({
          databaseUrl: testUrl,
          dryRun: true,
          allowTestDbForUnitTests: true,
        }),
      ).toEqual({ databaseName: 'pbl4_web_test' });
    });

    it('requires exact confirmDb when dryRun is false and allows dryRun without confirmDb on staging DB', () => {
      const stagingUrl = 'postgresql://pbl4:secret@localhost:5432/pbl4_web_staging?schema=public';

      expect(
        assertSafeTargetDatabase({
          databaseUrl: stagingUrl,
          dryRun: true,
        }),
      ).toEqual({ databaseName: 'pbl4_web_staging' });

      expect(() =>
        assertSafeTargetDatabase({
          databaseUrl: stagingUrl,
          dryRun: false,
        }),
      ).toThrow(/DB_CONFIRMATION_MISMATCH/);

      expect(() =>
        assertSafeTargetDatabase({
          databaseUrl: stagingUrl,
          dryRun: false,
          confirmDb: 'wrong_db',
        }),
      ).toThrow(/DB_CONFIRMATION_MISMATCH/);

      expect(
        assertSafeTargetDatabase({
          databaseUrl: stagingUrl,
          dryRun: false,
          confirmDb: 'pbl4_web_staging',
        }),
      ).toEqual({ databaseName: 'pbl4_web_staging' });
    });

    it('creates immutable read-only backup with verified SHA-256 and refuses overwrite via COPYFILE_EXCL', () => {
      const backupDir = makeTempDir('phase5b-backup-');
      const eegSrc = sha256File(FIXTURE_EEG_JSON);
      const commSrc = sha256File(FIXTURE_COMMUNITIES_JSON);

      expect(eegSrc.sha256).toMatch(/^[A-F0-9]{64}$/);
      expect(commSrc.sha256).toMatch(/^[A-F0-9]{64}$/);
      expect(sha256String('abc')).toMatch(/^[a-f0-9]{64}$/);

      const manifest = createImmutableJsonBackup({
        eegFilePath: FIXTURE_EEG_JSON,
        communitiesFilePath: FIXTURE_COMMUNITIES_JSON,
        backupDir,
      });

      expect(manifest.files.eegDatasets.sha256).toBe(eegSrc.sha256);
      expect(manifest.files.eegDatasets.bytes).toBe(eegSrc.bytes);
      expect(manifest.files.communities.sha256).toBe(commSrc.sha256);
      expect(manifest.files.communities.bytes).toBe(commSrc.bytes);
      expect(fs.existsSync(path.join(backupDir, 'backup_manifest.json'))).toBe(true);

      // Re-running into the same backupDir must fail closed (COPYFILE_EXCL)
      expect(() =>
        createImmutableJsonBackup({
          eegFilePath: FIXTURE_EEG_JSON,
          communitiesFilePath: FIXTURE_COMMUNITIES_JSON,
          backupDir,
        }),
      ).toThrow();
    });
  });

  // -------------------------------------------------------------------------
  // 2. Strict Zod Validation
  // -------------------------------------------------------------------------
  describe('2. Strict Zod validation', () => {
    it('validates the synthetic phase5b fixture JSON stores with 0 schemaErrors', () => {
      const rawEeg = JSON.parse(fs.readFileSync(FIXTURE_EEG_JSON, 'utf8'));
      const rawComm = JSON.parse(fs.readFileSync(FIXTURE_COMMUNITIES_JSON, 'utf8'));
      const res = validateRawJsonStores(rawEeg, rawComm);

      expect(res.schemaErrors).toEqual([]);
      expect(res.validDatasets.length).toBeGreaterThanOrEqual(3);
      expect(res.validCommunities.length).toBeGreaterThanOrEqual(6);
    });

    it('reports invalid channelsCount, invalid ISO grantedAt, invalid status, negative count, and unknown category without silent drops', () => {
      const badEeg = [
        {
          id: 'rec-bad-1',
          ownerId: 'u1',
          ownerUsername: 'alice',
          patientCode: 'BN-01',
          title: 'Bad Channels',
          date: '04/11/2026 09:15',
          duration: '10 phút',
          samplingRate: '250 Hz',
          channelsCount: 0,
          montage: '10-20',
          filter: '0.5-70 Hz',
          status: 'INVALID_STATUS',
          clinicalNote: 'Secret note that must not leak',
          consentedProfessionals: [
            {
              username: 'dr_minh',
              grantedAt: 'not-an-iso-date',
            },
          ],
          accessHistory: [],
        },
      ];
      const badCommunities = [
        {
          id: 'comm-bad-1',
          code: 'BAD-01',
          name: 'Bad Community',
          description: 'Desc',
          category: 'unknown_cat',
          specialtyLabel: 'Neuro',
          baseMembersCount: -5,
          discussionsCount: 0,
          activeProtocolsCount: 0,
          isVerifiedOnly: false,
          leadInstitution: 'Inst',
          memberUsernames: [],
          memberUserIds: [],
        },
      ];

      const res = validateRawJsonStores(badEeg, badCommunities);
      expect(res.validDatasets).toHaveLength(0);
      expect(res.validCommunities).toHaveLength(0);
      expect(res.schemaErrors).toHaveLength(2);
      const serialized = JSON.stringify(res.schemaErrors);
      expect(serialized).not.toContain('Secret note that must not leak');
      expect(serialized).not.toContain('BN-01');
    });
  });

  // -------------------------------------------------------------------------
  // 3. Mapping & Normalization
  // -------------------------------------------------------------------------
  describe('3. Deterministic mapping & normalization', () => {
    it('parses UTC legacy display dates strictly and returns null for date-only or invalid calendar dates', () => {
      const parsed = parseLegacyDisplayDateUtc('04/11/2026 09:15');
      expect(parsed?.toISOString()).toBe('2026-11-04T09:15:00.000Z');

      expect(parseLegacyDisplayDateUtc('04/11/2026')).toBeNull();
      expect(parseLegacyDisplayDateUtc('31/02/2026 09:15')).toBeNull();
      expect(parseLegacyDisplayDateUtc('invalid')).toBeNull();
    });

    it('parses Vietnamese duration, sampling rate, target label username, and community categories', () => {
      expect(parseDurationSec('18 phút 42 giây')).toBe(1122);
      expect(parseDurationSec('45 phút')).toBe(2700);
      expect(parseDurationSec('30 giây')).toBe(30);
      expect(parseDurationSec('unknown')).toBeNull();

      expect(parseSamplingRateHz('250 Hz')).toBe(250);
      expect(parseSamplingRateHz('500 hz')).toBe(500);
      expect(parseSamplingRateHz('fast')).toBeNull();

      expect(extractUsernameFromTargetLabel('BS. CKII Nguyễn Văn Minh (@dr_minh)')).toBe('dr_minh');
      expect(extractUsernameFromTargetLabel('No username here')).toBeNull();
      expect(extractUsernameFromTargetLabel(undefined)).toBeNull();

      expect(mapCommunityCategory('clinical')).toBe('CLINICAL');
      expect(mapCommunityCategory('research')).toBe('RESEARCH');
      expect(mapCommunityCategory('patient')).toBe('PATIENT');
      expect(mapCommunityCategory('general')).toBe('GENERAL');

      expect(unmapCommunityCategory('CLINICAL')).toBe('clinical');
      expect(unmapCommunityCategory('RESEARCH')).toBe('research');
      expect(unmapCommunityCategory('PATIENT')).toBe('patient');
      expect(unmapCommunityCategory('GENERAL')).toBe('general');
    });

    it('handles broad vs named consent, missing DATASET_REGISTERED warning without fabrication, and member deduplication', () => {
      const users: UserLookupRow[] = [
        { id: 'u-owner', username: 'hoa_health', displayName: 'Hoa', isVerifiedProfessional: false },
        { id: 'u-doc', username: 'dr_minh', displayName: 'Dr Minh', isVerifiedProfessional: true },
      ];

      const datasets: LegacyEegDataset[] = [
        {
          id: 'rec-norm-1',
          ownerId: 'seed-owner-hoa',
          ownerUsername: 'HOA_HEALTH',
          patientCode: 'BN-****99',
          title: 'Normalization test',
          date: '31/10/2026',
          duration: '12 phút 10 giây',
          samplingRate: '250 Hz',
          channelsCount: 8,
          montage: '10-20',
          filter: '0.5-30 Hz',
          status: 'REVIEW_PENDING',
          clinicalNote: 'Test note',
          consentedProfessionals: [
            {
              userId: 'seed-dr-minh',
              username: 'dr_minh',
              displayName: 'Dr Minh',
              grantedAt: '2026-10-31T10:00:00.000Z',
            },
            {
              scope: 'RESEARCH_DEIDENTIFIED',
              purpose: 'Open de-identified EEG research',
              grantedAt: '2026-10-31T11:00:00.000Z',
            },
          ],
          accessHistory: [
            {
              id: 'hist-norm-1',
              action: 'CONSENT_GRANTED',
              actorUsername: 'hoa_health',
              actorDisplayName: 'Hoa',
              targetProfessional: 'Dr Minh (@dr_minh)',
              timestamp: '2026-10-31T10:00:00.000Z',
              note: 'Granted clinical review',
            },
          ],
        },
      ];

      const communities: LegacyCommunity[] = [
        {
          id: 'comm-norm-1',
          code: 'COM-NORM-01',
          name: 'Norm Community',
          description: 'Desc',
          category: 'clinical',
          specialtyLabel: 'Neuro',
          baseMembersCount: 10,
          discussionsCount: 2,
          activeProtocolsCount: 1,
          isVerifiedOnly: true,
          leadInstitution: 'Hospital',
          memberUsernames: ['dr_minh'],
          memberUserIds: ['u-doc'],
        },
      ];

      const plan = buildMigrationPlan({ datasets, communities, users });
      expect(plan.datasets).toHaveLength(1);
      expect(plan.datasets[0]?.recordedAt).toBeNull();
      expect(plan.datasets[0]?.durationSec).toBe(730);
      expect(plan.datasets[0]?.samplingRateHz).toBe(250);
      expect(plan.datasets[0]?.ownerId).toBe('u-owner');

      expect(plan.consentGrants).toHaveLength(2);
      expect(plan.consentGrants[0]?.granteeUserId).toBe('u-doc');
      expect(plan.consentGrants[0]?.scope).toBe('CLINICAL_REVIEW');
      expect(plan.consentGrants[1]?.granteeUserId).toBeNull();
      expect(plan.consentGrants[1]?.scope).toBe('RESEARCH_DEIDENTIFIED');

      // Missing DATASET_REGISTERED must emit warning, NEVER fabricate an audit log
      expect(plan.auditLogs).toHaveLength(1);
      expect(plan.warnings.some((w) => w.code === 'MISSING_GENESIS_REGISTRATION_EVENT')).toBe(true);

      // Member referenced by both username and userId must be deduplicated
      expect(plan.communityMembers).toHaveLength(1);
      expect(plan.stats.deduplicatedMemberRefs).toBe(1);
    });
  });

  // -------------------------------------------------------------------------
  // 4. Duplicate & Orphan Quarantine
  // -------------------------------------------------------------------------
  describe('4. Duplicate & orphan quarantine', () => {
    it('quarantines duplicate IDs, unresolved owners with cascade, invalid grantees, self-grants, and unverified community members', () => {
      const users: UserLookupRow[] = [
        { id: 'u-owner', username: 'owner_1', displayName: 'Owner 1', isVerifiedProfessional: true },
        { id: 'u-unverified', username: 'plain_user', displayName: 'Plain User', isVerifiedProfessional: false },
        { id: 'u-verified', username: 'doc_verified', displayName: 'Doc Verified', isVerifiedProfessional: true },
      ];

      const datasets: LegacyEegDataset[] = [
        {
          id: 'rec-dup',
          ownerId: 'u-owner',
          ownerUsername: 'owner_1',
          patientCode: 'BN-1',
          title: 'Primary',
          date: '04/11/2026 09:15',
          duration: '10 phút',
          samplingRate: '250 Hz',
          channelsCount: 8,
          montage: '10-20',
          filter: '0.5-70 Hz',
          status: 'ANALYZED',
          clinicalNote: 'note',
          consentedProfessionals: [
            { username: 'missing_doc', grantedAt: '2026-11-04T09:20:00.000Z' },
            { username: 'plain_user', grantedAt: '2026-11-04T09:21:00.000Z' },
            { username: 'owner_1', grantedAt: '2026-11-04T09:22:00.000Z' },
            { username: 'doc_verified', grantedAt: '2026-11-04T09:23:00.000Z' },
            { username: 'doc_verified', grantedAt: '2026-11-04T09:24:00.000Z' },
          ],
          accessHistory: [
            {
              id: 'hist-dup',
              action: 'DATASET_REGISTERED',
              actorUsername: 'deleted_actor',
              actorDisplayName: 'Deleted Actor',
              timestamp: '2026-11-04T09:15:00.000Z',
              note: 'Registered',
            },
            {
              id: 'hist-dup',
              action: 'DATASET_ACCESSED',
              actorUsername: 'doc_verified',
              actorDisplayName: 'Doc Verified',
              timestamp: '2026-11-04T09:30:00.000Z',
              note: 'Duplicate entry id',
            },
          ],
        },
        {
          id: 'rec-dup',
          ownerId: 'u-owner',
          ownerUsername: 'owner_1',
          patientCode: 'BN-2',
          title: 'Duplicate dataset',
          date: '04/11/2026 09:15',
          duration: '10 phút',
          samplingRate: '250 Hz',
          channelsCount: 8,
          montage: '10-20',
          filter: '0.5-70 Hz',
          status: 'ANALYZED',
          clinicalNote: 'note',
          consentedProfessionals: [],
          accessHistory: [],
        },
        {
          id: 'rec-orphan',
          ownerId: 'missing-id',
          ownerUsername: 'missing_owner',
          patientCode: 'BN-3',
          title: 'Orphan dataset',
          date: '04/11/2026 09:15',
          duration: '10 phút',
          samplingRate: '250 Hz',
          channelsCount: 8,
          montage: '10-20',
          filter: '0.5-70 Hz',
          status: 'RAW_RECORDING',
          clinicalNote: 'note',
          consentedProfessionals: [{ username: 'doc_verified', grantedAt: '2026-11-04T09:20:00.000Z' }],
          accessHistory: [
            {
              id: 'hist-orphan',
              action: 'DATASET_REGISTERED',
              actorUsername: 'missing_owner',
              actorDisplayName: 'Missing',
              timestamp: '2026-11-04T09:15:00.000Z',
              note: 'Reg',
            },
          ],
        },
      ];

      const communities: LegacyCommunity[] = [
        {
          id: 'comm-1',
          code: 'DUP-CODE',
          name: 'Comm 1',
          description: 'Desc',
          category: 'clinical',
          specialtyLabel: 'Neuro',
          baseMembersCount: 1,
          discussionsCount: 0,
          activeProtocolsCount: 0,
          isVerifiedOnly: true,
          leadInstitution: 'Hospital',
          memberUsernames: ['doc_verified', 'plain_user', 'ghost_user'],
          memberUserIds: [],
        },
        {
          id: 'comm-2',
          code: 'DUP-CODE',
          name: 'Comm 2',
          description: 'Desc',
          category: 'research',
          specialtyLabel: 'Neuro',
          baseMembersCount: 1,
          discussionsCount: 0,
          activeProtocolsCount: 0,
          isVerifiedOnly: false,
          leadInstitution: 'Hospital',
          memberUsernames: [],
          memberUserIds: [],
        },
      ];

      const plan = buildMigrationPlan({ datasets, communities, users });
      const reasons = plan.quarantine.map((q) => q.reason);

      expect(reasons).toContain('DUPLICATE_DATASET_ID');
      expect(reasons).toContain('UNRESOLVED_OWNER');
      expect(reasons).toContain('ORPHAN_CONSENT_UNRESOLVED_OWNER');
      expect(reasons).toContain('ORPHAN_AUDIT_UNRESOLVED_OWNER');
      expect(reasons).toContain('UNRESOLVED_GRANTEE');
      expect(reasons).toContain('GRANTEE_NOT_VERIFIED_PROFESSIONAL');
      expect(reasons).toContain('SELF_GRANT_FORBIDDEN');
      expect(reasons).toContain('DUPLICATE_ACTIVE_CONSENT_GRANT');
      expect(reasons).toContain('DUPLICATE_AUDIT_ENTRY_ID');
      expect(reasons).toContain('DUPLICATE_COMMUNITY_CODE');
      expect(reasons).toContain('UNRESOLVED_COMMUNITY_MEMBER');
      expect(reasons).toContain('UNVERIFIED_MEMBER_IN_RESTRICTED_COMMUNITY');

      // Deleted audit actor preserved with null actorUserId + warning
      expect(plan.auditLogs).toHaveLength(1);
      expect(plan.auditLogs[0]?.actorUserId).toBeNull();
      expect(plan.warnings.some((w) => w.code === 'UNRESOLVED_AUDIT_ACTOR')).toBe(true);

      // Only 1 valid consent grant and 1 valid community member
      expect(plan.consentGrants).toHaveLength(1);
      expect(plan.communities).toHaveLength(1);
      expect(plan.communityMembers).toHaveLength(1);
    });
  });

  // -------------------------------------------------------------------------
  // 5. Dry-Run & Idempotency DB Integration Tests
  // -------------------------------------------------------------------------
  describe('5. Dry-run & idempotent DB execution (including 105-entry accessHistory)', () => {
    it('executes dry-run with 0 writes, then executes idempotently with 105 accessHistory entries (0 truncation)', async () => {
      const { hoa, drMinh } = await seedLegacyActorsInTestDb();
      const workDir = makeTempDir('phase5b-exec-');
      const { eegFilePath, communitiesFilePath } = makeWritableTempCopy(workDir);

      // Inject a 105-entry accessHistory array on rec-01 to prove ZERO 100-entry truncation
      const rawEeg = JSON.parse(fs.readFileSync(eegFilePath, 'utf8')) as LegacyEegDataset[];
      const extraHistory = Array.from({ length: 103 }, (_, idx) => ({
        id: `hist-extra-${String(idx + 1).padStart(3, '0')}`,
        action: 'DATASET_ACCESSED' as const,
        actorUsername: drMinh.user.username,
        actorDisplayName: drMinh.user.displayName,
        timestamp: new Date(Date.UTC(2026, 10, 5, 0, idx, 0)).toISOString(),
        note: `Sequential access check #${idx + 1}`,
      }));
      rawEeg[0]!.accessHistory.push(...extraHistory);
      expect(rawEeg[0]!.accessHistory).toHaveLength(105);
      fs.writeFileSync(eegFilePath, JSON.stringify(rawEeg, null, 2));

      const dbUrl = process.env.DATABASE_URL!;

      // Dry-run: 0 writes
      const dryReport = await executeJsonToPgMigration({
        prisma,
        databaseUrl: dbUrl,
        dryRun: true,
        allowTestDbForUnitTests: true,
        eegFilePath,
        communitiesFilePath,
      });

      expect(dryReport.dryRun).toBe(true);
      expect(dryReport.counts.datasets.inserted).toBe(0);
      expect(await prisma.eegDataset.count()).toBe(0);
      expect(await prisma.eegAccessAuditLog.count()).toBe(0);
      expect(await prisma.community.count()).toBe(0);

      // Run 1: real execution
      const run1 = await executeJsonToPgMigration({
        prisma,
        databaseUrl: dbUrl,
        dryRun: false,
        confirmDb: resolveActiveTestConfirmDb(),
        allowTestDbForUnitTests: true,
        eegFilePath,
        communitiesFilePath,
      });

      expect(run1.dryRun).toBe(false);
      expect(run1.counts.policyVersions.inserted).toBe(1);
      expect(run1.counts.datasets.inserted).toBe(3);
      expect(run1.counts.consentGrants.inserted).toBe(4);
      expect(run1.counts.auditLogs.inserted).toBe(107); // 105 on rec-01 + 1 on rec-02 + 1 on rec-03
      expect(run1.counts.communities.inserted).toBe(6);
      expect(run1.counts.communityMembers.inserted).toBe(6);
      expect(run1.policyVersionCode).toBe(LEGACY_POLICY_VERSION.versionCode);

      expect(await prisma.eegDataset.count()).toBe(3);
      expect(await prisma.eegAccessAuditLog.count({ where: { datasetId: 'rec-01' } })).toBe(105);
      expect(await prisma.eegDataset.findUnique({ where: { id: 'rec-01' } })).toMatchObject({
        ownerId: hoa.user.id,
        channelsCount: 8,
      });

      // Run 2: strict idempotency (0 new inserts, all skippedExisting)
      const run2 = await executeJsonToPgMigration({
        prisma,
        databaseUrl: dbUrl,
        dryRun: false,
        confirmDb: resolveActiveTestConfirmDb(),
        allowTestDbForUnitTests: true,
        eegFilePath,
        communitiesFilePath,
      });

      expect(run2.counts.policyVersions.inserted).toBe(0);
      expect(run2.counts.policyVersions.skippedExisting).toBe(1);
      expect(run2.counts.datasets.inserted).toBe(0);
      expect(run2.counts.datasets.skippedExisting).toBe(3);
      expect(run2.counts.consentGrants.inserted).toBe(0);
      expect(run2.counts.consentGrants.skippedExisting).toBe(4);
      expect(run2.counts.auditLogs.inserted).toBe(0);
      expect(run2.counts.auditLogs.skippedExisting).toBe(107);
      expect(run2.counts.communities.inserted).toBe(0);
      expect(run2.counts.communities.skippedExisting).toBe(6);
      expect(run2.counts.communityMembers.inserted).toBe(0);
      expect(run2.counts.communityMembers.skippedExisting).toBe(6);
    });
  });

  // -------------------------------------------------------------------------
  // 6. Reconciliation DB Integration Tests
  // -------------------------------------------------------------------------
  describe('6. Reconciliation DB integration tests', () => {
    it('passes with 0 mismatches after migration and fails closed when a discrepancy is introduced', async () => {
      await seedLegacyActorsInTestDb();
      const workDir = makeTempDir('phase5b-recon-');
      const { eegFilePath, communitiesFilePath } = makeWritableTempCopy(workDir);
      const dbUrl = process.env.DATABASE_URL!;

      await executeJsonToPgMigration({
        prisma,
        databaseUrl: dbUrl,
        dryRun: false,
        confirmDb: resolveActiveTestConfirmDb(),
        allowTestDbForUnitTests: true,
        eegFilePath,
        communitiesFilePath,
      });

      const okReport = await reconcileJsonVsPg({
        prisma,
        databaseUrl: dbUrl,
        allowTestDbForUnitTests: true,
        eegFilePath,
        communitiesFilePath,
      });

      expect(okReport.passed).toBe(true);
      expect(okReport.mismatches).toEqual([]);

      // Introduce a DB discrepancy (modify title in PG) -> reconciliation MUST fail
      await prisma.eegDataset.update({
        where: { id: 'rec-01' },
        data: { title: 'Tampered Title' },
      });

      const failReport = await reconcileJsonVsPg({
        prisma,
        databaseUrl: dbUrl,
        allowTestDbForUnitTests: true,
        eegFilePath,
        communitiesFilePath,
      });

      expect(failReport.passed).toBe(false);
      expect(failReport.mismatches.length).toBeGreaterThan(0);
    });
  });

  // -------------------------------------------------------------------------
  // 7. Rollback Export DB Integration Tests
  // -------------------------------------------------------------------------
  describe('7. Rollback export DB integration tests', () => {
    it('refuses storage/state, exports to temp dir with exactSemanticParity === true, and leaves original JSON SHA-256 unchanged', async () => {
      await seedLegacyActorsInTestDb();
      const workDir = makeTempDir('phase5b-rollback-src-');
      const exportDir = makeTempDir('phase5b-rollback-out-');
      const { eegFilePath, communitiesFilePath } = makeWritableTempCopy(workDir);
      const dbUrl = process.env.DATABASE_URL!;

      const origEegHash = sha256File(FIXTURE_EEG_JSON).sha256;
      const origCommHash = sha256File(FIXTURE_COMMUNITIES_JSON).sha256;

      await executeJsonToPgMigration({
        prisma,
        databaseUrl: dbUrl,
        dryRun: false,
        confirmDb: resolveActiveTestConfirmDb(),
        allowTestDbForUnitTests: true,
        eegFilePath,
        communitiesFilePath,
      });

      // Must refuse writing into storage/state
      await expect(
        exportPgToJsonAndValidate({
          prisma,
          databaseUrl: dbUrl,
          allowTestDbForUnitTests: true,
          outputDir: PROTECTED_RUNTIME_STATE_DIR,
          eegFilePath,
          communitiesFilePath,
        }),
      ).rejects.toThrow(/ROLLBACK_OUTPUT_PROTECTED_PATH/);

      const exportReport = await exportPgToJsonAndValidate({
        prisma,
        databaseUrl: dbUrl,
        allowTestDbForUnitTests: true,
        outputDir: exportDir,
        eegFilePath,
        communitiesFilePath,
      });

      expect(exportReport.exactSemanticParity).toBe(true);
      expect(exportReport.diffs).toEqual([]);
      expect(exportReport.documentedTransformations.length).toBeGreaterThan(0);
      expect(fs.existsSync(path.join(exportDir, 'eeg_datasets.exported.json'))).toBe(true);
      expect(fs.existsSync(path.join(exportDir, 'communities.exported.json'))).toBe(true);
      expect(fs.existsSync(path.join(exportDir, 'rollback_diff_report.json'))).toBe(true);

      // Original fixture JSON stores untouched
      expect(sha256File(FIXTURE_EEG_JSON).sha256).toBe(origEegHash);
      expect(sha256File(FIXTURE_COMMUNITIES_JSON).sha256).toBe(origCommHash);
    });
  });

  // -------------------------------------------------------------------------
  // Bonus: verify CLI safety guard blocks pbl4_web_test when invoked as CLI
  // -------------------------------------------------------------------------
  describe('CLI safety guard enforcement', () => {
    it('reconcile-json-vs-pg CLI refuses pbl4_web_test via child process', () => {
      const cliPath = path.join(REPO_ROOT, 'server', 'scripts', 'reconcile-json-vs-pg.ts');
      if (!fs.existsSync(cliPath)) {
        throw new Error(`CLI script not found at expected path: ${cliPath}`);
      }

      const tsxBinName = process.platform === 'win32' ? 'tsx.cmd' : 'tsx';
      const tsxCandidates = [
        path.join(REPO_ROOT, 'server', 'node_modules', '.bin', tsxBinName),
        path.join(REPO_ROOT, 'node_modules', '.bin', tsxBinName),
      ];
      const tsxBin = tsxCandidates.find((candidate) => fs.existsSync(candidate));
      if (!tsxBin) {
        throw new Error(`tsx binary not found in: ${tsxCandidates.join(', ')}`);
      }

      const command = process.platform === 'win32' ? `"${tsxBin}"` : tsxBin;
      const args = [process.platform === 'win32' ? `"${cliPath}"` : cliPath];

      let caughtError: unknown;
      try {
        execFileSync(command, args, {
          cwd: REPO_ROOT,
          env: {
            ...process.env,
            DATABASE_URL: 'postgresql://pbl4:secret@localhost:5432/pbl4_web_test?schema=public',
          },
          shell: process.platform === 'win32',
          stdio: 'pipe',
        });
      } catch (err) {
        caughtError = err;
      }

      if (!caughtError) {
        throw new Error('Expected reconcile-json-vs-pg CLI to reject pbl4_web_test, but it exited 0');
      }
      const execErr = caughtError as {
        status?: number | null;
        stderr?: Buffer | string;
        stdout?: Buffer | string;
      };
      expect(execErr.status).toBe(1);
      const output = `${execErr.stderr?.toString() ?? ''}${execErr.stdout?.toString() ?? ''}`;
      expect(output).toContain('FORBIDDEN_TARGET_DATABASE');
    });
  });
});
