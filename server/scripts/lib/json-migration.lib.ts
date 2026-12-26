import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CommunityCategory,
  CommunityMemberRole,
  EegAuditAction,
  EegConsentScope,
  EegConsentStatus,
  EegDatasetStatus,
  PrismaClient,
} from '@prisma/client';
import { z } from 'zod';

// ---------------------------------------------------------------------------
// 1. DB Safety Guard
// ---------------------------------------------------------------------------

export function extractDatabaseName(databaseUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error('INVALID_DATABASE_URL: Could not parse database connection URL');
  }
  const dbName = parsed.pathname.replace(/^\/+/, '').split('/')[0]?.trim() ?? '';
  if (!dbName) {
    throw new Error('INVALID_DATABASE_URL: Database name missing from connection URL');
  }
  return dbName;
}

export function assertSafeTargetDatabase(opts: {
  databaseUrl: string;
  dryRun: boolean;
  confirmDb?: string;
  allowTestDbForUnitTests?: boolean;
}): { databaseName: string } {
  const databaseName = extractDatabaseName(opts.databaseUrl);
  const lower = databaseName.toLowerCase();

  if (lower === 'pbl4_web') {
    throw new Error(
      `FORBIDDEN_TARGET_DATABASE: Refusing to target protected primary database "${databaseName}"`,
    );
  }

  if (lower === 'pbl4_web_test' && opts.allowTestDbForUnitTests !== true) {
    throw new Error(
      `FORBIDDEN_TARGET_DATABASE: Refusing to target automated test database "${databaseName}" from CLI/non-unit-test context`,
    );
  }

  if (!opts.dryRun && opts.confirmDb !== databaseName) {
    throw new Error(
      `DB_CONFIRMATION_MISMATCH: Live execution requires --confirm-db "${databaseName}"`,
    );
  }

  return { databaseName };
}

// ---------------------------------------------------------------------------
// 2. Immutable Backup & SHA-256
// ---------------------------------------------------------------------------

export function sha256File(filePath: string): { sha256: string; bytes: number } {
  const buf = fs.readFileSync(filePath);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex').toUpperCase();
  return { sha256, bytes: buf.length };
}

export function sha256String(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex').toLowerCase();
}

export interface BackupFileRecord {
  sourcePath: string;
  backupPath: string;
  sha256: string;
  bytes: number;
}

export interface BackupManifest {
  createdAt: string;
  backupDir: string;
  manifestPath: string;
  files: {
    eegDatasets: BackupFileRecord;
    communities: BackupFileRecord;
  };
}

export function createImmutableJsonBackup(opts: {
  eegFilePath: string;
  communitiesFilePath: string;
  backupDir: string;
}): BackupManifest {
  const resolvedBackupDir = path.resolve(opts.backupDir);
  const resolvedEegSrc = path.resolve(opts.eegFilePath);
  const resolvedCommSrc = path.resolve(opts.communitiesFilePath);

  fs.mkdirSync(resolvedBackupDir, { recursive: true });

  const eegBackupPath = path.join(resolvedBackupDir, path.basename(resolvedEegSrc));
  const commBackupPath = path.join(resolvedBackupDir, path.basename(resolvedCommSrc));
  const manifestPath = path.join(resolvedBackupDir, 'backup_manifest.json');

  if (fs.existsSync(manifestPath)) {
    throw new Error(`BACKUP_ALREADY_EXISTS: Refusing to overwrite existing manifest at ${manifestPath}`);
  }

  const eegSrcDigest = sha256File(resolvedEegSrc);
  const commSrcDigest = sha256File(resolvedCommSrc);

  fs.copyFileSync(resolvedEegSrc, eegBackupPath, fs.constants.COPYFILE_EXCL);
  fs.copyFileSync(resolvedCommSrc, commBackupPath, fs.constants.COPYFILE_EXCL);

  const eegCopyDigest = sha256File(eegBackupPath);
  const commCopyDigest = sha256File(commBackupPath);

  if (eegCopyDigest.sha256 !== eegSrcDigest.sha256 || eegCopyDigest.bytes !== eegSrcDigest.bytes) {
    throw new Error('BACKUP_VERIFICATION_FAILED: SHA-256 mismatch on eeg_datasets backup');
  }
  if (commCopyDigest.sha256 !== commSrcDigest.sha256 || commCopyDigest.bytes !== commSrcDigest.bytes) {
    throw new Error('BACKUP_VERIFICATION_FAILED: SHA-256 mismatch on communities backup');
  }

  fs.chmodSync(eegBackupPath, 0o444);
  fs.chmodSync(commBackupPath, 0o444);

  const manifest: BackupManifest = {
    createdAt: new Date().toISOString(),
    backupDir: resolvedBackupDir,
    manifestPath,
    files: {
      eegDatasets: {
        sourcePath: resolvedEegSrc,
        backupPath: eegBackupPath,
        sha256: eegCopyDigest.sha256,
        bytes: eegCopyDigest.bytes,
      },
      communities: {
        sourcePath: resolvedCommSrc,
        backupPath: commBackupPath,
        sha256: commCopyDigest.sha256,
        bytes: commCopyDigest.bytes,
      },
    },
  };

  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, {
    encoding: 'utf8',
    flag: 'wx',
  });
  fs.chmodSync(manifestPath, 0o444);

  return manifest;
}

// ---------------------------------------------------------------------------
// 3. Strict Zod Validation
// ---------------------------------------------------------------------------

export const legacyConsentedProfessionalSchema = z.object({
  userId: z.string().min(1).optional(),
  username: z.string().min(1).optional(),
  displayName: z.string().min(1).max(160).optional(),
  title: z.string().max(120).optional(),
  specialty: z.string().max(160).optional(),
  grantedAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid ISO grantedAt'),
  scope: z
    .enum([
      'CLINICAL_REVIEW',
      'CONSULTATION',
      'RESEARCH_DEIDENTIFIED',
      'MARKETPLACE_LISTING',
      'AI_TRAINING',
    ])
    .optional(),
  purpose: z.string().max(500).optional(),
  expiresAt: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid ISO expiresAt')
    .optional(),
});

export const legacyAccessHistorySchema = z.object({
  id: z.string().min(1).max(80),
  action: z.enum([
    'DATASET_REGISTERED',
    'CONSENT_GRANTED',
    'CONSENT_REVOKED',
    'DATASET_ACCESSED',
  ]),
  actorUsername: z.string().min(1).max(80),
  actorDisplayName: z.string().min(1).max(160),
  targetProfessional: z.string().max(200).optional(),
  timestamp: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid ISO timestamp'),
  note: z.string().max(1000),
});

export const legacyEegDatasetSchema = z.object({
  id: z.string().min(1).max(80),
  ownerId: z.string().min(1),
  ownerUsername: z.string().min(1).max(80),
  patientCode: z.string().min(1).max(80),
  title: z.string().min(1).max(200),
  date: z.string().min(1).max(40),
  duration: z.string().min(1).max(60),
  samplingRate: z.string().min(1).max(40),
  channelsCount: z.number().int().positive(),
  montage: z.string().min(1).max(200),
  filter: z.string().min(1).max(160),
  status: z.enum(['RAW_RECORDING', 'REVIEW_PENDING', 'ANALYZED', 'ARCHIVED']),
  clinicalNote: z.string(),
  consentedProfessionals: z.array(legacyConsentedProfessionalSchema),
  accessHistory: z.array(legacyAccessHistorySchema),
});

export const legacyCommunitySchema = z.object({
  id: z.string().min(1).max(80),
  code: z.string().min(1).max(40),
  name: z.string().min(1).max(200),
  description: z.string(),
  category: z.enum(['clinical', 'research', 'patient', 'general']),
  specialtyLabel: z.string().max(160),
  baseMembersCount: z.number().int().min(0),
  discussionsCount: z.number().int().min(0),
  activeProtocolsCount: z.number().int().min(0),
  isVerifiedOnly: z.boolean(),
  leadInstitution: z.string().max(200),
  memberUsernames: z.array(z.string()),
  memberUserIds: z.array(z.string()),
});

export type LegacyConsentedProfessional = z.infer<typeof legacyConsentedProfessionalSchema>;
export type LegacyAccessHistory = z.infer<typeof legacyAccessHistorySchema>;
export type LegacyEegDataset = z.infer<typeof legacyEegDatasetSchema>;
export type LegacyCommunity = z.infer<typeof legacyCommunitySchema>;
export type LegacyCommunityCategory = LegacyCommunity['category'];

export interface SchemaValidationError {
  store: 'eeg_datasets' | 'communities';
  index: number;
  recordId: string | null;
  issues: { path: string; message: string }[];
}

export function validateRawJsonStores(
  rawEeg: unknown,
  rawCommunities: unknown,
): {
  validDatasets: LegacyEegDataset[];
  validCommunities: LegacyCommunity[];
  schemaErrors: SchemaValidationError[];
} {
  const validDatasets: LegacyEegDataset[] = [];
  const validCommunities: LegacyCommunity[] = [];
  const schemaErrors: SchemaValidationError[] = [];

  if (!Array.isArray(rawEeg)) {
    schemaErrors.push({
      store: 'eeg_datasets',
      index: -1,
      recordId: null,
      issues: [{ path: '$', message: 'Expected top-level JSON array for eeg_datasets' }],
    });
  } else {
    for (let i = 0; i < rawEeg.length; i++) {
      const item = rawEeg[i];
      const parsed = legacyEegDatasetSchema.safeParse(item);
      if (parsed.success) {
        validDatasets.push(parsed.data);
      } else {
        const recordId =
          typeof item === 'object' && item !== null && 'id' in item && typeof item.id === 'string'
            ? item.id
            : null;
        schemaErrors.push({
          store: 'eeg_datasets',
          index: i,
          recordId,
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join('.') || '$',
            message: issue.message,
          })),
        });
      }
    }
  }

  if (!Array.isArray(rawCommunities)) {
    schemaErrors.push({
      store: 'communities',
      index: -1,
      recordId: null,
      issues: [{ path: '$', message: 'Expected top-level JSON array for communities' }],
    });
  } else {
    for (let i = 0; i < rawCommunities.length; i++) {
      const item = rawCommunities[i];
      const parsed = legacyCommunitySchema.safeParse(item);
      if (parsed.success) {
        validCommunities.push(parsed.data);
      } else {
        const recordId =
          typeof item === 'object' && item !== null && 'id' in item && typeof item.id === 'string'
            ? item.id
            : null;
        schemaErrors.push({
          store: 'communities',
          index: i,
          recordId,
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join('.') || '$',
            message: issue.message,
          })),
        });
      }
    }
  }

  return { validDatasets, validCommunities, schemaErrors };
}

// ---------------------------------------------------------------------------
// 4. Deterministic Normalizers & Helpers
// ---------------------------------------------------------------------------

const LEGACY_POLICY_SUMMARY =
  'Baseline consent policy version representing clinical review consents migrated from server/storage/state/eeg_datasets.json.';

export const LEGACY_POLICY_VERSION = {
  versionCode: 'v1.0-legacy-json',
  title: 'Legacy JSON State Consent Policy (Pre-Phase 5 Migration)',
  summary: LEGACY_POLICY_SUMMARY,
  documentSha256: sha256String(
    `v1.0-legacy-json|Legacy JSON State Consent Policy (Pre-Phase 5 Migration)|${LEGACY_POLICY_SUMMARY}`,
  ),
  effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
  isActive: true,
} as const;

export function parseLegacyDisplayDateUtc(dateStr: string): Date | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;

  const dd = Number(match[1]);
  const mm = Number(match[2]);
  const yyyy = Number(match[3]);
  const hh = Number(match[4]);
  const min = Number(match[5]);

  if (
    !Number.isInteger(dd) ||
    !Number.isInteger(mm) ||
    !Number.isInteger(yyyy) ||
    !Number.isInteger(hh) ||
    !Number.isInteger(min)
  ) {
    return null;
  }
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || hh < 0 || hh > 23 || min < 0 || min > 59) {
    return null;
  }

  const dt = new Date(Date.UTC(yyyy, mm - 1, dd, hh, min, 0, 0));
  if (
    dt.getUTCFullYear() !== yyyy ||
    dt.getUTCMonth() !== mm - 1 ||
    dt.getUTCDate() !== dd ||
    dt.getUTCHours() !== hh ||
    dt.getUTCMinutes() !== min
  ) {
    return null;
  }
  return dt;
}

export function parseDurationSec(durationStr: string): number | null {
  const trimmed = durationStr.trim();
  const minsAndSecs = /^(\d+(?:\.\d+)?)\s*phút(?:\s+(\d+(?:\.\d+)?)\s*giây)?$/i.exec(trimmed);
  if (minsAndSecs && minsAndSecs[1]) {
    const mins = Number(minsAndSecs[1]);
    const secs = minsAndSecs[2] ? Number(minsAndSecs[2]) : 0;
    if (!Number.isFinite(mins) || !Number.isFinite(secs)) return null;
    return mins * 60 + secs;
  }

  const secsOnly = /^(\d+(?:\.\d+)?)\s*giây$/i.exec(trimmed);
  if (secsOnly && secsOnly[1]) {
    const secs = Number(secsOnly[1]);
    return Number.isFinite(secs) ? secs : null;
  }

  return null;
}

export function parseSamplingRateHz(rateStr: string): number | null {
  const match = /^\s*(\d+)\s*Hz\s*$/i.exec(rateStr);
  if (!match || !match[1]) return null;
  const hz = Number(match[1]);
  return Number.isInteger(hz) && hz > 0 ? hz : null;
}

export function extractUsernameFromTargetLabel(label?: string): string | null {
  if (!label) return null;
  const match = /\(@([a-zA-Z0-9_.-]+)\)/.exec(label);
  return match?.[1] ?? null;
}

const COMMUNITY_CATEGORY_MAP: Record<LegacyCommunityCategory, CommunityCategory> = {
  clinical: 'CLINICAL',
  research: 'RESEARCH',
  patient: 'PATIENT',
  general: 'GENERAL',
};

const INVERSE_COMMUNITY_CATEGORY_MAP: Record<CommunityCategory, LegacyCommunityCategory> = {
  CLINICAL: 'clinical',
  RESEARCH: 'research',
  PATIENT: 'patient',
  GENERAL: 'general',
};

export function mapCommunityCategory(cat: LegacyCommunityCategory): CommunityCategory {
  return COMMUNITY_CATEGORY_MAP[cat];
}

export function unmapCommunityCategory(cat: CommunityCategory): LegacyCommunityCategory {
  return INVERSE_COMMUNITY_CATEGORY_MAP[cat];
}

// ---------------------------------------------------------------------------
// 5. Planner, Duplicate Detector & Quarantine Collector
// ---------------------------------------------------------------------------

export interface UserLookupRow {
  id: string;
  username: string;
  displayName: string;
  isVerifiedProfessional: boolean;
}

export type QuarantineReason =
  | 'DUPLICATE_DATASET_ID'
  | 'UNRESOLVED_OWNER'
  | 'ORPHAN_CONSENT_UNRESOLVED_OWNER'
  | 'ORPHAN_AUDIT_UNRESOLVED_OWNER'
  | 'ORPHAN_CONSENT_DUPLICATE_DATASET'
  | 'ORPHAN_AUDIT_DUPLICATE_DATASET'
  | 'UNRESOLVED_GRANTEE'
  | 'SELF_GRANT_FORBIDDEN'
  | 'GRANTEE_NOT_VERIFIED_PROFESSIONAL'
  | 'DUPLICATE_ACTIVE_CONSENT_GRANT'
  | 'DUPLICATE_AUDIT_ENTRY_ID'
  | 'DUPLICATE_COMMUNITY_ID'
  | 'DUPLICATE_COMMUNITY_CODE'
  | 'UNRESOLVED_COMMUNITY_MEMBER'
  | 'UNVERIFIED_MEMBER_IN_RESTRICTED_COMMUNITY'
  | 'ORPHAN_MEMBER_DUPLICATE_COMMUNITY';

export interface QuarantineItem {
  entityType: 'dataset' | 'consent_grant' | 'audit_log' | 'community' | 'community_member';
  sourceId: string;
  parentId?: string;
  reason: QuarantineReason;
  detail: string;
}

export type MigrationWarningCode =
  | 'MISSING_GENESIS_REGISTRATION_EVENT'
  | 'UNRESOLVED_AUDIT_ACTOR';

export interface MigrationWarning {
  code: MigrationWarningCode;
  entityType: 'dataset' | 'audit_log';
  sourceId: string;
  detail: string;
}

export interface PlannedEegDataset {
  id: string;
  ownerId: string;
  ownerUsername: string;
  patientCode: string;
  title: string;
  recordedAt: Date | null;
  displayDate: string;
  durationLabel: string;
  durationSec: number | null;
  samplingRateLabel: string;
  samplingRateHz: number | null;
  channelsCount: number;
  montage: string;
  filterConfig: string;
  status: EegDatasetStatus;
  clinicalNote: string;
  sourceOrigin: string;
}

export interface PlannedConsentGrant {
  datasetId: string;
  ownerId: string;
  granteeUserId: string | null;
  granteeUsername: string | null;
  scope: EegConsentScope;
  purpose: string;
  status: EegConsentStatus;
  grantedAt: Date;
  expiresAt: Date | null;
  granteeTitleSnapshot: string | null;
  granteeSpecialtySnapshot: string | null;
}

export interface PlannedAccessAuditLog {
  legacyEntryId: string;
  datasetId: string;
  actorUserId: string | null;
  actorUsernameSnapshot: string;
  actorDisplayNameSnapshot: string;
  targetUserId: string | null;
  targetLabelSnapshot: string | null;
  action: EegAuditAction;
  note: string;
  occurredAt: Date;
}

export interface PlannedCommunity {
  id: string;
  code: string;
  name: string;
  description: string;
  category: CommunityCategory;
  specialtyLabel: string;
  baseMembersCount: number;
  discussionsCount: number;
  activeProtocolsCount: number;
  isVerifiedOnly: boolean;
  leadInstitution: string;
}

export interface PlannedCommunityMember {
  communityId: string;
  userId: string;
  username: string;
  role: CommunityMemberRole;
}

export interface MigrationPlan {
  datasets: PlannedEegDataset[];
  consentGrants: PlannedConsentGrant[];
  auditLogs: PlannedAccessAuditLog[];
  communities: PlannedCommunity[];
  communityMembers: PlannedCommunityMember[];
  quarantine: QuarantineItem[];
  warnings: MigrationWarning[];
  stats: {
    sourceDatasets: number;
    sourceConsentGrants: number;
    sourceAuditLogs: number;
    sourceCommunities: number;
    sourceCommunityMemberRefs: number;
    deduplicatedMemberRefs: number;
  };
}

const BROAD_CONSENT_SCOPES = new Set<EegConsentScope>([
  'RESEARCH_DEIDENTIFIED',
  'MARKETPLACE_LISTING',
  'AI_TRAINING',
]);

export function buildMigrationPlan(opts: {
  datasets: LegacyEegDataset[];
  communities: LegacyCommunity[];
  users: UserLookupRow[];
}): MigrationPlan {
  const userById = new Map<string, UserLookupRow>();
  const userByLowerUsername = new Map<string, UserLookupRow>();

  for (const u of opts.users) {
    userById.set(u.id, u);
    userByLowerUsername.set(u.username.toLowerCase(), u);
  }

  const resolveUser = (id?: string, username?: string): UserLookupRow | null => {
    if (id) {
      const byId = userById.get(id);
      if (byId) return byId;
    }
    if (username) {
      const byName = userByLowerUsername.get(username.toLowerCase());
      if (byName) return byName;
    }
    return null;
  };

  const plannedDatasets: PlannedEegDataset[] = [];
  const plannedConsentGrants: PlannedConsentGrant[] = [];
  const plannedAuditLogs: PlannedAccessAuditLog[] = [];
  const plannedCommunities: PlannedCommunity[] = [];
  const plannedCommunityMembers: PlannedCommunityMember[] = [];
  const quarantine: QuarantineItem[] = [];
  const warnings: MigrationWarning[] = [];

  let sourceConsentGrants = 0;
  let sourceAuditLogs = 0;
  let sourceCommunityMemberRefs = 0;
  let deduplicatedMemberRefs = 0;

  const seenDatasetIds = new Set<string>();
  const seenAuditIds = new Set<string>();

  for (const ds of opts.datasets) {
    sourceConsentGrants += ds.consentedProfessionals.length;
    sourceAuditLogs += ds.accessHistory.length;

    if (seenDatasetIds.has(ds.id)) {
      quarantine.push({
        entityType: 'dataset',
        sourceId: ds.id,
        reason: 'DUPLICATE_DATASET_ID',
        detail: `Duplicate dataset id "${ds.id}" in eeg_datasets.json`,
      });
      for (let i = 0; i < ds.consentedProfessionals.length; i++) {
        const c = ds.consentedProfessionals[i]!;
        quarantine.push({
          entityType: 'consent_grant',
          sourceId: `${ds.id}#consent-${i}`,
          parentId: ds.id,
          reason: 'ORPHAN_CONSENT_DUPLICATE_DATASET',
          detail: `Consent entry skipped because parent dataset "${ds.id}" is a duplicate`,
        });
      }
      for (const h of ds.accessHistory) {
        quarantine.push({
          entityType: 'audit_log',
          sourceId: h.id,
          parentId: ds.id,
          reason: 'ORPHAN_AUDIT_DUPLICATE_DATASET',
          detail: `Audit entry "${h.id}" skipped because parent dataset "${ds.id}" is a duplicate`,
        });
      }
      continue;
    }
    seenDatasetIds.add(ds.id);

    const owner = resolveUser(ds.ownerId, ds.ownerUsername);
    if (!owner) {
      quarantine.push({
        entityType: 'dataset',
        sourceId: ds.id,
        reason: 'UNRESOLVED_OWNER',
        detail: `Could not resolve owner "${ds.ownerUsername}" for dataset "${ds.id}"`,
      });
      for (let i = 0; i < ds.consentedProfessionals.length; i++) {
        const c = ds.consentedProfessionals[i]!;
        quarantine.push({
          entityType: 'consent_grant',
          sourceId: c.username ?? c.userId ?? `${ds.id}#consent-${i}`,
          parentId: ds.id,
          reason: 'ORPHAN_CONSENT_UNRESOLVED_OWNER',
          detail: `Consent entry cascade-quarantined due to unresolved dataset owner on "${ds.id}"`,
        });
      }
      for (const h of ds.accessHistory) {
        quarantine.push({
          entityType: 'audit_log',
          sourceId: h.id,
          parentId: ds.id,
          reason: 'ORPHAN_AUDIT_UNRESOLVED_OWNER',
          detail: `Audit entry "${h.id}" cascade-quarantined due to unresolved dataset owner on "${ds.id}"`,
        });
      }
      continue;
    }

    if (!ds.accessHistory.some((h) => h.action === 'DATASET_REGISTERED')) {
      warnings.push({
        code: 'MISSING_GENESIS_REGISTRATION_EVENT',
        entityType: 'dataset',
        sourceId: ds.id,
        detail: `Dataset "${ds.id}" has no DATASET_REGISTERED entry in accessHistory; preserving history without fabrication`,
      });
    }

    plannedDatasets.push({
      id: ds.id,
      ownerId: owner.id,
      ownerUsername: owner.username,
      patientCode: ds.patientCode,
      title: ds.title,
      recordedAt: parseLegacyDisplayDateUtc(ds.date),
      displayDate: ds.date,
      durationLabel: ds.duration,
      durationSec: parseDurationSec(ds.duration),
      samplingRateLabel: ds.samplingRate,
      samplingRateHz: parseSamplingRateHz(ds.samplingRate),
      channelsCount: ds.channelsCount,
      montage: ds.montage,
      filterConfig: ds.filter,
      status: ds.status,
      clinicalNote: ds.clinicalNote,
      sourceOrigin: 'LEGACY_JSON',
    });

    // Consents
    const seenGrantKeys = new Set<string>();
    for (let i = 0; i < ds.consentedProfessionals.length; i++) {
      const c = ds.consentedProfessionals[i]!;
      const scope: EegConsentScope = c.scope ?? 'CLINICAL_REVIEW';
      const isBroad = BROAD_CONSENT_SCOPES.has(scope) && !c.userId && !c.username;

      if (isBroad) {
        const key = `${ds.id}::BROAD::${scope}`;
        if (seenGrantKeys.has(key)) {
          quarantine.push({
            entityType: 'consent_grant',
            sourceId: `${ds.id}:BROAD:${scope}#${i}`,
            parentId: ds.id,
            reason: 'DUPLICATE_ACTIVE_CONSENT_GRANT',
            detail: `Duplicate broad consent (${scope}) on dataset "${ds.id}"`,
          });
          continue;
        }
        seenGrantKeys.add(key);
        plannedConsentGrants.push({
          datasetId: ds.id,
          ownerId: owner.id,
          granteeUserId: null,
          granteeUsername: null,
          scope,
          purpose: c.purpose ?? `Migrated broad ${scope} consent from legacy JSON store`,
          status: 'ACTIVE',
          grantedAt: new Date(c.grantedAt),
          expiresAt: c.expiresAt ? new Date(c.expiresAt) : null,
          granteeTitleSnapshot: c.title ?? null,
          granteeSpecialtySnapshot: c.specialty ?? null,
        });
        continue;
      }

      const grantee = resolveUser(c.userId, c.username);
      const refLabel = c.username ?? c.userId ?? `consent-${i}`;

      if (!grantee) {
        quarantine.push({
          entityType: 'consent_grant',
          sourceId: refLabel,
          parentId: ds.id,
          reason: 'UNRESOLVED_GRANTEE',
          detail: `Could not resolve grantee "${refLabel}" on dataset "${ds.id}"`,
        });
        continue;
      }

      if (grantee.id === owner.id) {
        quarantine.push({
          entityType: 'consent_grant',
          sourceId: grantee.username,
          parentId: ds.id,
          reason: 'SELF_GRANT_FORBIDDEN',
          detail: `Owner "${owner.username}" cannot hold self-consent grant on "${ds.id}"`,
        });
        continue;
      }

      if (!grantee.isVerifiedProfessional) {
        quarantine.push({
          entityType: 'consent_grant',
          sourceId: grantee.username,
          parentId: ds.id,
          reason: 'GRANTEE_NOT_VERIFIED_PROFESSIONAL',
          detail: `Grantee "${grantee.username}" lacks a VERIFIED ProfessionalProfile on "${ds.id}"`,
        });
        continue;
      }

      const key = `${ds.id}::${grantee.id}::${scope}`;
      if (seenGrantKeys.has(key)) {
        quarantine.push({
          entityType: 'consent_grant',
          sourceId: `${grantee.username}:${scope}`,
          parentId: ds.id,
          reason: 'DUPLICATE_ACTIVE_CONSENT_GRANT',
          detail: `Duplicate active consent for "${grantee.username}" (${scope}) on "${ds.id}"`,
        });
        continue;
      }
      seenGrantKeys.add(key);

      plannedConsentGrants.push({
        datasetId: ds.id,
        ownerId: owner.id,
        granteeUserId: grantee.id,
        granteeUsername: grantee.username,
        scope,
        purpose:
          c.purpose ??
          (scope === 'CLINICAL_REVIEW'
            ? 'Clinical EEG review migrated from legacy JSON store'
            : `Migrated ${scope} consent from legacy JSON store`),
        status: 'ACTIVE',
        grantedAt: new Date(c.grantedAt),
        expiresAt: c.expiresAt ? new Date(c.expiresAt) : null,
        granteeTitleSnapshot: c.title ?? null,
        granteeSpecialtySnapshot: c.specialty ?? null,
      });
    }

    // Access History (preserve ALL entries — ZERO 100-entry truncation)
    for (const h of ds.accessHistory) {
      if (seenAuditIds.has(h.id)) {
        quarantine.push({
          entityType: 'audit_log',
          sourceId: h.id,
          parentId: ds.id,
          reason: 'DUPLICATE_AUDIT_ENTRY_ID',
          detail: `Duplicate audit log entry id "${h.id}"`,
        });
        continue;
      }
      seenAuditIds.add(h.id);

      const actor = userByLowerUsername.get(h.actorUsername.toLowerCase()) ?? null;
      if (!actor) {
        warnings.push({
          code: 'UNRESOLVED_AUDIT_ACTOR',
          entityType: 'audit_log',
          sourceId: h.id,
          detail: `Actor "${h.actorUsername}" not found in User table; preserving audit entry "${h.id}" with actorUserId = null`,
        });
      }

      const targetUsername = extractUsernameFromTargetLabel(h.targetProfessional);
      const targetUser = targetUsername
        ? (userByLowerUsername.get(targetUsername.toLowerCase()) ?? null)
        : null;

      plannedAuditLogs.push({
        legacyEntryId: h.id,
        datasetId: ds.id,
        actorUserId: actor?.id ?? null,
        actorUsernameSnapshot: h.actorUsername,
        actorDisplayNameSnapshot: h.actorDisplayName,
        targetUserId: targetUser?.id ?? null,
        targetLabelSnapshot: h.targetProfessional ?? null,
        action: h.action,
        note: h.note,
        occurredAt: new Date(h.timestamp),
      });
    }
  }

  // Communities
  const seenCommunityIds = new Set<string>();
  const seenCommunityCodes = new Set<string>();

  for (const comm of opts.communities) {
    const memberRefCount = comm.memberUsernames.length + comm.memberUserIds.length;
    sourceCommunityMemberRefs += memberRefCount;

    if (seenCommunityIds.has(comm.id)) {
      quarantine.push({
        entityType: 'community',
        sourceId: comm.id,
        reason: 'DUPLICATE_COMMUNITY_ID',
        detail: `Duplicate community id "${comm.id}"`,
      });
      for (const ref of [...comm.memberUsernames, ...comm.memberUserIds]) {
        quarantine.push({
          entityType: 'community_member',
          sourceId: ref,
          parentId: comm.id,
          reason: 'ORPHAN_MEMBER_DUPLICATE_COMMUNITY',
          detail: `Member ref "${ref}" skipped because community "${comm.id}" is a duplicate`,
        });
      }
      continue;
    }

    if (seenCommunityCodes.has(comm.code)) {
      quarantine.push({
        entityType: 'community',
        sourceId: comm.id,
        reason: 'DUPLICATE_COMMUNITY_CODE',
        detail: `Duplicate community code "${comm.code}" on community "${comm.id}"`,
      });
      for (const ref of [...comm.memberUsernames, ...comm.memberUserIds]) {
        quarantine.push({
          entityType: 'community_member',
          sourceId: ref,
          parentId: comm.id,
          reason: 'ORPHAN_MEMBER_DUPLICATE_COMMUNITY',
          detail: `Member ref "${ref}" skipped because community "${comm.id}" has duplicate code "${comm.code}"`,
        });
      }
      continue;
    }

    seenCommunityIds.add(comm.id);
    seenCommunityCodes.add(comm.code);

    plannedCommunities.push({
      id: comm.id,
      code: comm.code,
      name: comm.name,
      description: comm.description,
      category: mapCommunityCategory(comm.category),
      specialtyLabel: comm.specialtyLabel,
      baseMembersCount: comm.baseMembersCount,
      discussionsCount: comm.discussionsCount,
      activeProtocolsCount: comm.activeProtocolsCount,
      isVerifiedOnly: comm.isVerifiedOnly,
      leadInstitution: comm.leadInstitution,
    });

    const seenResolvedMemberUserIds = new Set<string>();

    const handleMemberRef = (user: UserLookupRow | undefined, rawRef: string) => {
      if (!user) {
        quarantine.push({
          entityType: 'community_member',
          sourceId: rawRef,
          parentId: comm.id,
          reason: 'UNRESOLVED_COMMUNITY_MEMBER',
          detail: `Could not resolve community member reference "${rawRef}" in "${comm.id}"`,
        });
        return;
      }
      if (seenResolvedMemberUserIds.has(user.id)) {
        deduplicatedMemberRefs += 1;
        return;
      }
      seenResolvedMemberUserIds.add(user.id);

      if (comm.isVerifiedOnly && !user.isVerifiedProfessional) {
        quarantine.push({
          entityType: 'community_member',
          sourceId: user.username,
          parentId: comm.id,
          reason: 'UNVERIFIED_MEMBER_IN_RESTRICTED_COMMUNITY',
          detail: `User "${user.username}" is not a verified professional for verified-only community "${comm.id}"`,
        });
        return;
      }

      plannedCommunityMembers.push({
        communityId: comm.id,
        userId: user.id,
        username: user.username,
        role: 'MEMBER',
      });
    };

    for (const uname of comm.memberUsernames) {
      handleMemberRef(userByLowerUsername.get(uname.toLowerCase()), uname);
    }
    for (const uid of comm.memberUserIds) {
      handleMemberRef(userById.get(uid), uid);
    }
  }

  return {
    datasets: plannedDatasets,
    consentGrants: plannedConsentGrants,
    auditLogs: plannedAuditLogs,
    communities: plannedCommunities,
    communityMembers: plannedCommunityMembers,
    quarantine,
    warnings,
    stats: {
      sourceDatasets: opts.datasets.length,
      sourceConsentGrants,
      sourceAuditLogs,
      sourceCommunities: opts.communities.length,
      sourceCommunityMemberRefs,
      deduplicatedMemberRefs,
    },
  };
}

// ---------------------------------------------------------------------------
// Shared JSON Loader & DB User/Orphan Helpers
// ---------------------------------------------------------------------------

function readAndValidateJsonFiles(eegFilePath: string, communitiesFilePath: string) {
  const resolvedEeg = path.resolve(eegFilePath);
  const resolvedComm = path.resolve(communitiesFilePath);

  const eegDigest = sha256File(resolvedEeg);
  const commDigest = sha256File(resolvedComm);

  const rawEeg: unknown = JSON.parse(fs.readFileSync(resolvedEeg, 'utf8'));
  const rawComm: unknown = JSON.parse(fs.readFileSync(resolvedComm, 'utf8'));

  const validation = validateRawJsonStores(rawEeg, rawComm);

  return {
    resolvedEeg,
    resolvedComm,
    eegDigest,
    commDigest,
    validation,
  };
}

async function loadUserLookupRows(prisma: PrismaClient): Promise<UserLookupRow[]> {
  const dbUsers = await prisma.user.findMany({
    select: {
      id: true,
      username: true,
      displayName: true,
      professionalProfiles: {
        where: { verificationStatus: 'VERIFIED' },
        select: { id: true },
      },
    },
  });

  return dbUsers.map((u) => ({
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    isVerifiedProfessional: u.professionalProfiles.length > 0,
  }));
}

async function findCrossTableOrphanDatasetIds(
  prisma: PrismaClient,
  knownDatasetIds: Set<string>,
): Promise<string[]> {
  const [samples, listings, tickets] = await Promise.all([
    prisma.neuralTrainingSample.findMany({
      where: { datasetId: { not: null } },
      select: { datasetId: true },
    }),
    prisma.dataBankListing.findMany({
      where: { datasetId: { not: null } },
      select: { datasetId: true },
    }),
    prisma.consultationTicket.findMany({
      where: { datasetId: { not: null } },
      select: { datasetId: true },
    }),
  ]);

  const orphans = new Set<string>();
  for (const row of [...samples, ...listings, ...tickets]) {
    if (row.datasetId && !knownDatasetIds.has(row.datasetId)) {
      orphans.add(row.datasetId);
    }
  }
  return Array.from(orphans).sort();
}

// ---------------------------------------------------------------------------
// 6. Transactional Idempotent Executor
// ---------------------------------------------------------------------------

export interface EntityMigrationCounts {
  planned: number;
  inserted: number;
  skippedExisting: number;
  quarantined: number;
}

export interface MigrationExecutionReport {
  executedAt: string;
  targetDatabaseName: string;
  dryRun: boolean;
  policyVersionCode: string;
  sourceFiles: {
    eegDatasets: { path: string; sha256: string; bytes: number };
    communities: { path: string; sha256: string; bytes: number };
  };
  schemaErrors: SchemaValidationError[];
  counts: {
    policyVersions: EntityMigrationCounts;
    datasets: EntityMigrationCounts;
    consentGrants: EntityMigrationCounts;
    auditLogs: EntityMigrationCounts;
    communities: EntityMigrationCounts;
    communityMembers: EntityMigrationCounts;
  };
  deduplicatedMemberRefs: number;
  quarantine: QuarantineItem[];
  warnings: MigrationWarning[];
  crossTableOrphanDatasetIds: string[];
}

export async function executeJsonToPgMigration(opts: {
  prisma: PrismaClient;
  databaseUrl: string;
  dryRun: boolean;
  confirmDb?: string;
  allowTestDbForUnitTests?: boolean;
  eegFilePath: string;
  communitiesFilePath: string;
  failOnSchemaError?: boolean;
}): Promise<MigrationExecutionReport> {
  const { databaseName } = assertSafeTargetDatabase({
    databaseUrl: opts.databaseUrl,
    dryRun: opts.dryRun,
    confirmDb: opts.confirmDb,
    allowTestDbForUnitTests: opts.allowTestDbForUnitTests,
  });

  const { resolvedEeg, resolvedComm, eegDigest, commDigest, validation } =
    readAndValidateJsonFiles(opts.eegFilePath, opts.communitiesFilePath);

  if (validation.schemaErrors.length > 0 && opts.failOnSchemaError !== false) {
    throw new Error(
      `SCHEMA_VALIDATION_FAILED: Detected ${validation.schemaErrors.length} schema validation error(s) in source JSON stores`,
    );
  }

  const users = await loadUserLookupRows(opts.prisma);
  const plan = buildMigrationPlan({
    datasets: validation.validDatasets,
    communities: validation.validCommunities,
    users,
  });

  const existingDatasetsInDb = await opts.prisma.eegDataset.findMany({
    select: { id: true },
  });
  const knownDatasetIds = new Set<string>([
    ...existingDatasetsInDb.map((d) => d.id),
    ...plan.datasets.map((d) => d.id),
  ]);
  const crossTableOrphanDatasetIds = await findCrossTableOrphanDatasetIds(
    opts.prisma,
    knownDatasetIds,
  );

  const quarantineCountByType = {
    dataset: plan.quarantine.filter((q) => q.entityType === 'dataset').length,
    consent_grant: plan.quarantine.filter((q) => q.entityType === 'consent_grant').length,
    audit_log: plan.quarantine.filter((q) => q.entityType === 'audit_log').length,
    community: plan.quarantine.filter((q) => q.entityType === 'community').length,
    community_member: plan.quarantine.filter((q) => q.entityType === 'community_member').length,
  };

  const counts: MigrationExecutionReport['counts'] = {
    policyVersions: {
      planned: 1,
      inserted: 0,
      skippedExisting: 0,
      quarantined: 0,
    },
    datasets: {
      planned: plan.datasets.length,
      inserted: 0,
      skippedExisting: 0,
      quarantined: quarantineCountByType.dataset,
    },
    consentGrants: {
      planned: plan.consentGrants.length,
      inserted: 0,
      skippedExisting: 0,
      quarantined: quarantineCountByType.consent_grant,
    },
    auditLogs: {
      planned: plan.auditLogs.length,
      inserted: 0,
      skippedExisting: 0,
      quarantined: quarantineCountByType.audit_log,
    },
    communities: {
      planned: plan.communities.length,
      inserted: 0,
      skippedExisting: 0,
      quarantined: quarantineCountByType.community,
    },
    communityMembers: {
      planned: plan.communityMembers.length,
      inserted: 0,
      skippedExisting: 0,
      quarantined: quarantineCountByType.community_member,
    },
  };

  if (!opts.dryRun) {
    await opts.prisma.$transaction(
      async (tx) => {
        // 1. ConsentPolicyVersion (idempotent upsert)
        const existingPolicy = await tx.consentPolicyVersion.findUnique({
          where: { versionCode: LEGACY_POLICY_VERSION.versionCode },
          select: { id: true },
        });
        const policyVersion = await tx.consentPolicyVersion.upsert({
          where: { versionCode: LEGACY_POLICY_VERSION.versionCode },
          create: {
            versionCode: LEGACY_POLICY_VERSION.versionCode,
            title: LEGACY_POLICY_VERSION.title,
            summary: LEGACY_POLICY_VERSION.summary,
            documentSha256: LEGACY_POLICY_VERSION.documentSha256,
            effectiveFrom: LEGACY_POLICY_VERSION.effectiveFrom,
            isActive: LEGACY_POLICY_VERSION.isActive,
          },
          update: {},
        });
        if (existingPolicy) {
          counts.policyVersions.skippedExisting = 1;
        } else {
          counts.policyVersions.inserted = 1;
        }

        // 2. EegDataset (insert missing only; never update/delete)
        const plannedDatasetIds = plan.datasets.map((d) => d.id);
        const existingDatasets =
          plannedDatasetIds.length > 0
            ? await tx.eegDataset.findMany({
                where: { id: { in: plannedDatasetIds } },
                select: { id: true },
              })
            : [];
        const existingDatasetSet = new Set(existingDatasets.map((d) => d.id));

        for (const ds of plan.datasets) {
          if (existingDatasetSet.has(ds.id)) {
            counts.datasets.skippedExisting += 1;
            continue;
          }
          await tx.eegDataset.create({
            data: {
              id: ds.id,
              ownerId: ds.ownerId,
              patientCode: ds.patientCode,
              title: ds.title,
              recordedAt: ds.recordedAt,
              displayDate: ds.displayDate,
              durationLabel: ds.durationLabel,
              durationSec: ds.durationSec,
              samplingRateLabel: ds.samplingRateLabel,
              samplingRateHz: ds.samplingRateHz,
              channelsCount: ds.channelsCount,
              montage: ds.montage,
              filterConfig: ds.filterConfig,
              status: ds.status,
              clinicalNote: ds.clinicalNote,
              sourceOrigin: ds.sourceOrigin,
            },
          });
          counts.datasets.inserted += 1;
        }

        // 3. EegConsentGrant (dedupe against active grants)
        const existingGrants =
          plannedDatasetIds.length > 0
            ? await tx.eegConsentGrant.findMany({
                where: { datasetId: { in: plannedDatasetIds }, status: 'ACTIVE' },
                select: { id: true, datasetId: true, granteeUserId: true, scope: true },
              })
            : [];
        const grantIdByKey = new Map<string, string>();
        const grantIdByDatasetAndTarget = new Map<string, string>();
        for (const g of existingGrants) {
          const key = `${g.datasetId}::${g.granteeUserId ?? 'BROAD'}::${g.scope}`;
          grantIdByKey.set(key, g.id);
          if (g.granteeUserId) {
            const pairKey = `${g.datasetId}::${g.granteeUserId}`;
            if (!grantIdByDatasetAndTarget.has(pairKey)) {
              grantIdByDatasetAndTarget.set(pairKey, g.id);
            }
          }
        }

        for (const grant of plan.consentGrants) {
          const key = `${grant.datasetId}::${grant.granteeUserId ?? 'BROAD'}::${grant.scope}`;
          if (grantIdByKey.has(key)) {
            counts.consentGrants.skippedExisting += 1;
            continue;
          }
          const created = await tx.eegConsentGrant.create({
            data: {
              datasetId: grant.datasetId,
              ownerId: grant.ownerId,
              granteeUserId: grant.granteeUserId,
              policyVersionId: policyVersion.id,
              scope: grant.scope,
              purpose: grant.purpose,
              status: grant.status,
              grantedAt: grant.grantedAt,
              expiresAt: grant.expiresAt,
              granteeTitleSnapshot: grant.granteeTitleSnapshot,
              granteeSpecialtySnapshot: grant.granteeSpecialtySnapshot,
            },
          });
          grantIdByKey.set(key, created.id);
          if (grant.granteeUserId) {
            const pairKey = `${grant.datasetId}::${grant.granteeUserId}`;
            if (!grantIdByDatasetAndTarget.has(pairKey)) {
              grantIdByDatasetAndTarget.set(pairKey, created.id);
            }
          }
          counts.consentGrants.inserted += 1;
        }

        // 4. EegAccessAuditLog (insert missing by legacyEntryId; never update/delete)
        const plannedLegacyIds = plan.auditLogs.map((a) => a.legacyEntryId);
        const existingAudits =
          plannedLegacyIds.length > 0
            ? await tx.eegAccessAuditLog.findMany({
                where: { legacyEntryId: { in: plannedLegacyIds } },
                select: { legacyEntryId: true },
              })
            : [];
        const existingAuditSet = new Set(
          existingAudits.map((a) => a.legacyEntryId).filter((id): id is string => id !== null),
        );

        for (const audit of plan.auditLogs) {
          if (existingAuditSet.has(audit.legacyEntryId)) {
            counts.auditLogs.skippedExisting += 1;
            continue;
          }

          let consentGrantId: string | null = null;
          if (audit.action === 'CONSENT_GRANTED' && audit.targetUserId) {
            consentGrantId =
              grantIdByKey.get(`${audit.datasetId}::${audit.targetUserId}::CLINICAL_REVIEW`) ??
              grantIdByDatasetAndTarget.get(`${audit.datasetId}::${audit.targetUserId}`) ??
              null;
          }

          await tx.eegAccessAuditLog.create({
            data: {
              legacyEntryId: audit.legacyEntryId,
              datasetId: audit.datasetId,
              actorUserId: audit.actorUserId,
              actorUsernameSnapshot: audit.actorUsernameSnapshot,
              actorDisplayNameSnapshot: audit.actorDisplayNameSnapshot,
              targetUserId: audit.targetUserId,
              targetLabelSnapshot: audit.targetLabelSnapshot,
              consentGrantId,
              action: audit.action,
              note: audit.note,
              occurredAt: audit.occurredAt,
            },
          });
          counts.auditLogs.inserted += 1;
        }

        // 5. Community (insert missing by id)
        const plannedCommunityIds = plan.communities.map((c) => c.id);
        const existingCommunities =
          plannedCommunityIds.length > 0
            ? await tx.community.findMany({
                where: { id: { in: plannedCommunityIds } },
                select: { id: true },
              })
            : [];
        const existingCommunitySet = new Set(existingCommunities.map((c) => c.id));

        for (const comm of plan.communities) {
          if (existingCommunitySet.has(comm.id)) {
            counts.communities.skippedExisting += 1;
            continue;
          }
          await tx.community.create({
            data: {
              id: comm.id,
              code: comm.code,
              name: comm.name,
              description: comm.description,
              category: comm.category,
              specialtyLabel: comm.specialtyLabel,
              baseMembersCount: comm.baseMembersCount,
              discussionsCount: comm.discussionsCount,
              activeProtocolsCount: comm.activeProtocolsCount,
              isVerifiedOnly: comm.isVerifiedOnly,
              leadInstitution: comm.leadInstitution,
            },
          });
          counts.communities.inserted += 1;
        }

        // 6. CommunityMember (insert missing by composite key)
        const existingMembers =
          plannedCommunityIds.length > 0
            ? await tx.communityMember.findMany({
                where: { communityId: { in: plannedCommunityIds } },
                select: { communityId: true, userId: true },
              })
            : [];
        const existingMemberSet = new Set(
          existingMembers.map((m) => `${m.communityId}::${m.userId}`),
        );

        for (const member of plan.communityMembers) {
          const key = `${member.communityId}::${member.userId}`;
          if (existingMemberSet.has(key)) {
            counts.communityMembers.skippedExisting += 1;
            continue;
          }
          await tx.communityMember.create({
            data: {
              communityId: member.communityId,
              userId: member.userId,
              role: member.role,
            },
          });
          existingMemberSet.add(key);
          counts.communityMembers.inserted += 1;
        }
      },
      { timeout: 30_000 },
    );
  }

  return {
    executedAt: new Date().toISOString(),
    targetDatabaseName: databaseName,
    dryRun: opts.dryRun,
    policyVersionCode: LEGACY_POLICY_VERSION.versionCode,
    sourceFiles: {
      eegDatasets: { path: resolvedEeg, sha256: eegDigest.sha256, bytes: eegDigest.bytes },
      communities: { path: resolvedComm, sha256: commDigest.sha256, bytes: commDigest.bytes },
    },
    schemaErrors: validation.schemaErrors,
    counts,
    deduplicatedMemberRefs: plan.stats.deduplicatedMemberRefs,
    quarantine: plan.quarantine,
    warnings: plan.warnings,
    crossTableOrphanDatasetIds,
  };
}

// ---------------------------------------------------------------------------
// 7. Reconciliation Engine
// ---------------------------------------------------------------------------

export interface ReconciliationMismatch {
  table: string;
  recordId: string;
  field: string;
  detail: string;
}

export interface ReconciliationTableSummary {
  sourceTotal: number;
  planned: number;
  quarantined: number;
  dbCount: number;
  accountingMatched: boolean;
}

export interface ReconciliationReport {
  checkedAt: string;
  targetDatabaseName: string;
  passed: boolean;
  mismatches: ReconciliationMismatch[];
  tableSummaries: {
    policyVersions: ReconciliationTableSummary;
    datasets: ReconciliationTableSummary;
    consentGrants: ReconciliationTableSummary;
    auditLogs: ReconciliationTableSummary;
    communities: ReconciliationTableSummary;
    communityMembers: ReconciliationTableSummary & { deduplicatedRefs: number };
  };
  scopeDistribution: {
    expected: Record<string, number>;
    actual: Record<string, number>;
  };
  crossTableOrphanDatasetIds: string[];
  quarantineCounts: Record<QuarantineItem['entityType'], number>;
}

export async function reconcileJsonVsPg(opts: {
  prisma: PrismaClient;
  databaseUrl: string;
  allowTestDbForUnitTests?: boolean;
  eegFilePath: string;
  communitiesFilePath: string;
}): Promise<ReconciliationReport> {
  const { databaseName } = assertSafeTargetDatabase({
    databaseUrl: opts.databaseUrl,
    dryRun: true,
    allowTestDbForUnitTests: opts.allowTestDbForUnitTests,
  });

  const { validation } = readAndValidateJsonFiles(opts.eegFilePath, opts.communitiesFilePath);
  const mismatches: ReconciliationMismatch[] = [];

  if (validation.schemaErrors.length > 0) {
    mismatches.push({
      table: 'source_json',
      recordId: 'schema',
      field: 'schemaErrors',
      detail: `Found ${validation.schemaErrors.length} Zod schema validation error(s)`,
    });
  }

  const users = await loadUserLookupRows(opts.prisma);
  const plan = buildMigrationPlan({
    datasets: validation.validDatasets,
    communities: validation.validCommunities,
    users,
  });

  const quarantineCounts: Record<QuarantineItem['entityType'], number> = {
    dataset: plan.quarantine.filter((q) => q.entityType === 'dataset').length,
    consent_grant: plan.quarantine.filter((q) => q.entityType === 'consent_grant').length,
    audit_log: plan.quarantine.filter((q) => q.entityType === 'audit_log').length,
    community: plan.quarantine.filter((q) => q.entityType === 'community').length,
    community_member: plan.quarantine.filter((q) => q.entityType === 'community_member').length,
  };

  // Query all 6 live tables independently
  const [dbPolicy, dbDatasets, dbGrants, dbAudits, dbCommunities, dbMembers] = await Promise.all([
    opts.prisma.consentPolicyVersion.findUnique({
      where: { versionCode: LEGACY_POLICY_VERSION.versionCode },
    }),
    opts.prisma.eegDataset.findMany({ orderBy: { id: 'asc' } }),
    opts.prisma.eegConsentGrant.findMany({ where: { status: 'ACTIVE' } }),
    opts.prisma.eegAccessAuditLog.findMany(),
    opts.prisma.community.findMany({ orderBy: { id: 'asc' } }),
    opts.prisma.communityMember.findMany({
      include: { user: { select: { username: true } } },
    }),
  ]);

  // 1. ConsentPolicyVersion
  if (!dbPolicy) {
    mismatches.push({
      table: 'ConsentPolicyVersion',
      recordId: LEGACY_POLICY_VERSION.versionCode,
      field: 'exists',
      detail: 'Legacy policy version row missing from PostgreSQL',
    });
  } else {
    if (dbPolicy.documentSha256 !== LEGACY_POLICY_VERSION.documentSha256) {
      mismatches.push({
        table: 'ConsentPolicyVersion',
        recordId: dbPolicy.versionCode,
        field: 'documentSha256',
        detail: 'Policy documentSha256 mismatch',
      });
    }
    if (dbPolicy.title !== LEGACY_POLICY_VERSION.title) {
      mismatches.push({
        table: 'ConsentPolicyVersion',
        recordId: dbPolicy.versionCode,
        field: 'title',
        detail: 'Policy title mismatch',
      });
    }
  }

  // 2. EegDataset
  const dbDatasetMap = new Map(dbDatasets.map((d) => [d.id, d]));
  const plannedDatasetMap = new Map(plan.datasets.map((d) => [d.id, d]));

  if (dbDatasets.length !== plan.datasets.length) {
    mismatches.push({
      table: 'EegDataset',
      recordId: '*',
      field: 'count',
      detail: `Expected ${plan.datasets.length} datasets, found ${dbDatasets.length}`,
    });
  }

  for (const planned of plan.datasets) {
    const actual = dbDatasetMap.get(planned.id);
    if (!actual) {
      mismatches.push({
        table: 'EegDataset',
        recordId: planned.id,
        field: 'exists',
        detail: `Dataset "${planned.id}" missing in PostgreSQL`,
      });
      continue;
    }

    const checks: Array<[string, unknown, unknown]> = [
      ['ownerId', planned.ownerId, actual.ownerId],
      ['patientCode', planned.patientCode, actual.patientCode],
      ['title', planned.title, actual.title],
      ['displayDate', planned.displayDate, actual.displayDate],
      ['recordedAt', planned.recordedAt?.toISOString() ?? null, actual.recordedAt?.toISOString() ?? null],
      ['durationLabel', planned.durationLabel, actual.durationLabel],
      ['durationSec', planned.durationSec, actual.durationSec],
      ['samplingRateLabel', planned.samplingRateLabel, actual.samplingRateLabel],
      ['samplingRateHz', planned.samplingRateHz, actual.samplingRateHz],
      ['channelsCount', planned.channelsCount, actual.channelsCount],
      ['montage', planned.montage, actual.montage],
      ['filterConfig', planned.filterConfig, actual.filterConfig],
      ['status', planned.status, actual.status],
      ['clinicalNote', planned.clinicalNote, actual.clinicalNote],
    ];
    for (const [field, expected, got] of checks) {
      if (expected !== got) {
        mismatches.push({
          table: 'EegDataset',
          recordId: planned.id,
          field,
          detail: `Field "${field}" mismatch on dataset "${planned.id}"`,
        });
      }
    }
  }

  for (const actual of dbDatasets) {
    if (!plannedDatasetMap.has(actual.id)) {
      mismatches.push({
        table: 'EegDataset',
        recordId: actual.id,
        field: 'unexpectedRow',
        detail: `Unexpected dataset "${actual.id}" present in PostgreSQL`,
      });
    }
  }

  // 3. EegConsentGrant
  const grantKey = (g: { datasetId: string; granteeUserId: string | null; scope: string }) =>
    `${g.datasetId}::${g.granteeUserId ?? 'BROAD'}::${g.scope}`;
  const dbGrantMap = new Map(dbGrants.map((g) => [grantKey(g), g]));
  const plannedGrantMap = new Map(plan.consentGrants.map((g) => [grantKey(g), g]));

  const expectedScopeDist: Record<string, number> = {};
  const actualScopeDist: Record<string, number> = {};
  for (const g of plan.consentGrants) {
    expectedScopeDist[g.scope] = (expectedScopeDist[g.scope] ?? 0) + 1;
  }
  for (const g of dbGrants) {
    actualScopeDist[g.scope] = (actualScopeDist[g.scope] ?? 0) + 1;
  }

  if (dbGrants.length !== plan.consentGrants.length) {
    mismatches.push({
      table: 'EegConsentGrant',
      recordId: '*',
      field: 'count',
      detail: `Expected ${plan.consentGrants.length} active consent grants, found ${dbGrants.length}`,
    });
  }

  for (const [key, planned] of plannedGrantMap) {
    const actual = dbGrantMap.get(key);
    if (!actual) {
      mismatches.push({
        table: 'EegConsentGrant',
        recordId: key,
        field: 'exists',
        detail: `Consent grant "${key}" missing in PostgreSQL`,
      });
      continue;
    }

    const checks: Array<[string, unknown, unknown]> = [
      ['ownerId', planned.ownerId, actual.ownerId],
      ['grantedAt', planned.grantedAt.toISOString(), actual.grantedAt.toISOString()],
      ['expiresAt', planned.expiresAt?.toISOString() ?? null, actual.expiresAt?.toISOString() ?? null],
      ['purpose', planned.purpose, actual.purpose],
      ['granteeTitleSnapshot', planned.granteeTitleSnapshot, actual.granteeTitleSnapshot],
      ['granteeSpecialtySnapshot', planned.granteeSpecialtySnapshot, actual.granteeSpecialtySnapshot],
    ];
    for (const [field, expected, got] of checks) {
      if (expected !== got) {
        mismatches.push({
          table: 'EegConsentGrant',
          recordId: key,
          field,
          detail: `Field "${field}" mismatch on consent grant "${key}"`,
        });
      }
    }
  }

  for (const key of dbGrantMap.keys()) {
    if (!plannedGrantMap.has(key)) {
      mismatches.push({
        table: 'EegConsentGrant',
        recordId: key,
        field: 'unexpectedRow',
        detail: `Unexpected consent grant "${key}" present in PostgreSQL`,
      });
    }
  }

  // 4. EegAccessAuditLog (also verifies ZERO fabricated audit rows)
  const plannedAuditMap = new Map(plan.auditLogs.map((a) => [a.legacyEntryId, a]));
  const dbAuditMap = new Map<string, (typeof dbAudits)[number]>();

  for (const actual of dbAudits) {
    if (!actual.legacyEntryId) {
      mismatches.push({
        table: 'EegAccessAuditLog',
        recordId: actual.id,
        field: 'legacyEntryId',
        detail: `Found audit log row "${actual.id}" with null legacyEntryId (possible fabricated row)`,
      });
      continue;
    }
    dbAuditMap.set(actual.legacyEntryId, actual);
    if (!plannedAuditMap.has(actual.legacyEntryId)) {
      mismatches.push({
        table: 'EegAccessAuditLog',
        recordId: actual.legacyEntryId,
        field: 'unexpectedRow',
        detail: `Unexpected audit log "${actual.legacyEntryId}" present in PostgreSQL`,
      });
    }
  }

  if (dbAudits.length !== plan.auditLogs.length) {
    mismatches.push({
      table: 'EegAccessAuditLog',
      recordId: '*',
      field: 'count',
      detail: `Expected ${plan.auditLogs.length} audit logs, found ${dbAudits.length}`,
    });
  }

  for (const planned of plan.auditLogs) {
    const actual = dbAuditMap.get(planned.legacyEntryId);
    if (!actual) {
      mismatches.push({
        table: 'EegAccessAuditLog',
        recordId: planned.legacyEntryId,
        field: 'exists',
        detail: `Audit log "${planned.legacyEntryId}" missing in PostgreSQL`,
      });
      continue;
    }

    const checks: Array<[string, unknown, unknown]> = [
      ['datasetId', planned.datasetId, actual.datasetId],
      ['actorUserId', planned.actorUserId, actual.actorUserId],
      ['actorUsernameSnapshot', planned.actorUsernameSnapshot, actual.actorUsernameSnapshot],
      ['actorDisplayNameSnapshot', planned.actorDisplayNameSnapshot, actual.actorDisplayNameSnapshot],
      ['targetUserId', planned.targetUserId, actual.targetUserId],
      ['targetLabelSnapshot', planned.targetLabelSnapshot, actual.targetLabelSnapshot],
      ['action', planned.action, actual.action],
      ['note', planned.note, actual.note],
      ['occurredAt', planned.occurredAt.toISOString(), actual.occurredAt.toISOString()],
    ];
    for (const [field, expected, got] of checks) {
      if (expected !== got) {
        mismatches.push({
          table: 'EegAccessAuditLog',
          recordId: planned.legacyEntryId,
          field,
          detail: `Field "${field}" mismatch on audit log "${planned.legacyEntryId}"`,
        });
      }
    }
  }

  // 5. Community
  const dbCommunityMap = new Map(dbCommunities.map((c) => [c.id, c]));
  const plannedCommunityMap = new Map(plan.communities.map((c) => [c.id, c]));

  if (dbCommunities.length !== plan.communities.length) {
    mismatches.push({
      table: 'Community',
      recordId: '*',
      field: 'count',
      detail: `Expected ${plan.communities.length} communities, found ${dbCommunities.length}`,
    });
  }

  for (const planned of plan.communities) {
    const actual = dbCommunityMap.get(planned.id);
    if (!actual) {
      mismatches.push({
        table: 'Community',
        recordId: planned.id,
        field: 'exists',
        detail: `Community "${planned.id}" missing in PostgreSQL`,
      });
      continue;
    }
    const checks: Array<[string, unknown, unknown]> = [
      ['code', planned.code, actual.code],
      ['name', planned.name, actual.name],
      ['description', planned.description, actual.description],
      ['category', planned.category, actual.category],
      ['specialtyLabel', planned.specialtyLabel, actual.specialtyLabel],
      ['baseMembersCount', planned.baseMembersCount, actual.baseMembersCount],
      ['discussionsCount', planned.discussionsCount, actual.discussionsCount],
      ['activeProtocolsCount', planned.activeProtocolsCount, actual.activeProtocolsCount],
      ['isVerifiedOnly', planned.isVerifiedOnly, actual.isVerifiedOnly],
      ['leadInstitution', planned.leadInstitution, actual.leadInstitution],
    ];
    for (const [field, expected, got] of checks) {
      if (expected !== got) {
        mismatches.push({
          table: 'Community',
          recordId: planned.id,
          field,
          detail: `Field "${field}" mismatch on community "${planned.id}"`,
        });
      }
    }
  }

  for (const actual of dbCommunities) {
    if (!plannedCommunityMap.has(actual.id)) {
      mismatches.push({
        table: 'Community',
        recordId: actual.id,
        field: 'unexpectedRow',
        detail: `Unexpected community "${actual.id}" present in PostgreSQL`,
      });
    }
  }

  // 6. CommunityMember & resolved username sets + membersCount parity
  if (dbMembers.length !== plan.communityMembers.length) {
    mismatches.push({
      table: 'CommunityMember',
      recordId: '*',
      field: 'count',
      detail: `Expected ${plan.communityMembers.length} community members, found ${dbMembers.length}`,
    });
  }

  const plannedUsernamesByComm = new Map<string, string[]>();
  for (const m of plan.communityMembers) {
    const arr = plannedUsernamesByComm.get(m.communityId) ?? [];
    arr.push(m.username);
    plannedUsernamesByComm.set(m.communityId, arr);
  }
  const actualUsernamesByComm = new Map<string, string[]>();
  for (const m of dbMembers) {
    const arr = actualUsernamesByComm.get(m.communityId) ?? [];
    arr.push(m.user.username);
    actualUsernamesByComm.set(m.communityId, arr);
  }

  for (const comm of plan.communities) {
    const expectedList = [...(plannedUsernamesByComm.get(comm.id) ?? [])].sort();
    const actualList = [...(actualUsernamesByComm.get(comm.id) ?? [])].sort();
    if (expectedList.join(',') !== actualList.join(',')) {
      mismatches.push({
        table: 'CommunityMember',
        recordId: comm.id,
        field: 'memberUsernames',
        detail: `Resolved member set mismatch on community "${comm.id}"`,
      });
    }
    const dbComm = dbCommunityMap.get(comm.id);
    if (dbComm) {
      const expectedMembersCount = comm.baseMembersCount + expectedList.length;
      const actualMembersCount = dbComm.baseMembersCount + actualList.length;
      if (expectedMembersCount !== actualMembersCount) {
        mismatches.push({
          table: 'Community',
          recordId: comm.id,
          field: 'membersCount',
          detail: `Effective membersCount mismatch on community "${comm.id}"`,
        });
      }
    }
  }

  // 7. Cross-table datasetId referential check
  const liveDatasetIds = new Set(dbDatasets.map((d) => d.id));
  const crossTableOrphanDatasetIds = await findCrossTableOrphanDatasetIds(
    opts.prisma,
    liveDatasetIds,
  );
  for (const orphanId of crossTableOrphanDatasetIds) {
    mismatches.push({
      table: 'CrossTableDatasetRef',
      recordId: orphanId,
      field: 'datasetId',
      detail: `Cross-table datasetId "${orphanId}" has no matching EegDataset row`,
    });
  }

  // Accounting invariants (imported + quarantined === sourceTotal)
  const datasetAccounting =
    dbDatasets.length + quarantineCounts.dataset === plan.stats.sourceDatasets;
  const grantAccounting =
    dbGrants.length + quarantineCounts.consent_grant === plan.stats.sourceConsentGrants;
  const auditAccounting =
    dbAudits.length + quarantineCounts.audit_log === plan.stats.sourceAuditLogs;
  const communityAccounting =
    dbCommunities.length + quarantineCounts.community === plan.stats.sourceCommunities;
  const memberAccounting =
    dbMembers.length + quarantineCounts.community_member + plan.stats.deduplicatedMemberRefs ===
    plan.stats.sourceCommunityMemberRefs;

  if (!datasetAccounting) {
    mismatches.push({
      table: 'EegDataset',
      recordId: '*',
      field: 'accounting',
      detail: 'imported + quarantined !== sourceDatasets',
    });
  }
  if (!grantAccounting) {
    mismatches.push({
      table: 'EegConsentGrant',
      recordId: '*',
      field: 'accounting',
      detail: 'imported + quarantined !== sourceConsentGrants',
    });
  }
  if (!auditAccounting) {
    mismatches.push({
      table: 'EegAccessAuditLog',
      recordId: '*',
      field: 'accounting',
      detail: 'imported + quarantined !== sourceAuditLogs',
    });
  }
  if (!communityAccounting) {
    mismatches.push({
      table: 'Community',
      recordId: '*',
      field: 'accounting',
      detail: 'imported + quarantined !== sourceCommunities',
    });
  }
  if (!memberAccounting) {
    mismatches.push({
      table: 'CommunityMember',
      recordId: '*',
      field: 'accounting',
      detail: 'imported + quarantined + deduplicated !== sourceCommunityMemberRefs',
    });
  }

  return {
    checkedAt: new Date().toISOString(),
    targetDatabaseName: databaseName,
    passed: mismatches.length === 0,
    mismatches,
    tableSummaries: {
      policyVersions: {
        sourceTotal: 1,
        planned: 1,
        quarantined: 0,
        dbCount: dbPolicy ? 1 : 0,
        accountingMatched: Boolean(dbPolicy),
      },
      datasets: {
        sourceTotal: plan.stats.sourceDatasets,
        planned: plan.datasets.length,
        quarantined: quarantineCounts.dataset,
        dbCount: dbDatasets.length,
        accountingMatched: datasetAccounting,
      },
      consentGrants: {
        sourceTotal: plan.stats.sourceConsentGrants,
        planned: plan.consentGrants.length,
        quarantined: quarantineCounts.consent_grant,
        dbCount: dbGrants.length,
        accountingMatched: grantAccounting,
      },
      auditLogs: {
        sourceTotal: plan.stats.sourceAuditLogs,
        planned: plan.auditLogs.length,
        quarantined: quarantineCounts.audit_log,
        dbCount: dbAudits.length,
        accountingMatched: auditAccounting,
      },
      communities: {
        sourceTotal: plan.stats.sourceCommunities,
        planned: plan.communities.length,
        quarantined: quarantineCounts.community,
        dbCount: dbCommunities.length,
        accountingMatched: communityAccounting,
      },
      communityMembers: {
        sourceTotal: plan.stats.sourceCommunityMemberRefs,
        planned: plan.communityMembers.length,
        quarantined: quarantineCounts.community_member,
        dbCount: dbMembers.length,
        deduplicatedRefs: plan.stats.deduplicatedMemberRefs,
        accountingMatched: memberAccounting,
      },
    },
    scopeDistribution: {
      expected: expectedScopeDist,
      actual: actualScopeDist,
    },
    crossTableOrphanDatasetIds,
    quarantineCounts,
  };
}

// ---------------------------------------------------------------------------
// 8. Rollback Exporter & Parity Validator
// ---------------------------------------------------------------------------

export interface DocumentedTransformation {
  field: string;
  category: 'LOSSLESS' | 'NORMALIZATION' | 'NON_REVERSIBLE_ENRICHMENT';
  description: string;
}

export interface RollbackSemanticDiff {
  entityType: 'dataset' | 'community';
  recordId: string;
  field: string;
  detail: string;
}

export interface RollbackExportReport {
  exportedAt: string;
  targetDatabaseName: string;
  outputDir: string;
  exactSemanticParity: boolean;
  diffs: RollbackSemanticDiff[];
  documentedTransformations: DocumentedTransformation[];
  outputFiles: {
    eegDatasetsExportedPath: string;
    communitiesExportedPath: string;
    rollbackDiffReportPath: string;
  };
  sourceSha256: {
    eegDatasets: string;
    communities: string;
  };
  exportedCounts: {
    datasets: number;
    communities: number;
  };
}

function assertSafeRollbackOutputDir(outputDir: string, eegFilePath: string, communitiesFilePath: string): string {
  const resolvedOut = path.resolve(outputDir);
  const eegDir = path.resolve(path.dirname(eegFilePath));
  const commDir = path.resolve(path.dirname(communitiesFilePath));

  const isInside = (candidate: string, parent: string) =>
    candidate.toLowerCase() === parent.toLowerCase() ||
    candidate.toLowerCase().startsWith(`${parent.toLowerCase()}${path.sep}`);

  if (
    /(?:^|[\\/])storage[\\/]state(?:[\\/]|$)/i.test(resolvedOut) ||
    isInside(resolvedOut, eegDir) ||
    isInside(resolvedOut, commDir)
  ) {
    throw new Error(
      `ROLLBACK_OUTPUT_PROTECTED_PATH: Refusing to export rollback JSON into protected state directory "${resolvedOut}"`,
    );
  }
  return resolvedOut;
}

export async function exportPgToJsonAndValidate(opts: {
  prisma: PrismaClient;
  databaseUrl: string;
  allowTestDbForUnitTests?: boolean;
  outputDir: string;
  eegFilePath: string;
  communitiesFilePath: string;
}): Promise<RollbackExportReport> {
  const { databaseName } = assertSafeTargetDatabase({
    databaseUrl: opts.databaseUrl,
    dryRun: true,
    allowTestDbForUnitTests: opts.allowTestDbForUnitTests,
  });

  const resolvedOutputDir = assertSafeRollbackOutputDir(
    opts.outputDir,
    opts.eegFilePath,
    opts.communitiesFilePath,
  );
  fs.mkdirSync(resolvedOutputDir, { recursive: true });

  const { eegDigest, commDigest, validation } = readAndValidateJsonFiles(
    opts.eegFilePath,
    opts.communitiesFilePath,
  );
  const users = await loadUserLookupRows(opts.prisma);
  const plan = buildMigrationPlan({
    datasets: validation.validDatasets,
    communities: validation.validCommunities,
    users,
  });

  const [dbDatasets, dbCommunities] = await Promise.all([
    opts.prisma.eegDataset.findMany({
      orderBy: { id: 'asc' },
      include: {
        owner: { select: { username: true } },
        consentGrants: {
          where: { status: 'ACTIVE' },
          orderBy: { grantedAt: 'asc' },
          include: {
            granteeUser: { select: { username: true, displayName: true } },
          },
        },
        accessAuditLogs: {
          orderBy: { occurredAt: 'asc' },
        },
      },
    }),
    opts.prisma.community.findMany({
      orderBy: { id: 'asc' },
      include: {
        members: {
          include: { user: { select: { id: true, username: true } } },
        },
      },
    }),
  ]);

  const exportedDatasets: LegacyEegDataset[] = dbDatasets.map((ds) => ({
    id: ds.id,
    ownerId: ds.ownerId,
    ownerUsername: ds.owner.username,
    patientCode: ds.patientCode,
    title: ds.title,
    date: ds.displayDate,
    duration: ds.durationLabel,
    samplingRate: ds.samplingRateLabel,
    channelsCount: ds.channelsCount,
    montage: ds.montage,
    filter: ds.filterConfig,
    status: ds.status,
    clinicalNote: ds.clinicalNote,
    consentedProfessionals: ds.consentGrants.map((g) => ({
      ...(g.granteeUserId ? { userId: g.granteeUserId } : {}),
      ...(g.granteeUser
        ? { username: g.granteeUser.username, displayName: g.granteeUser.displayName }
        : {}),
      ...(g.granteeTitleSnapshot !== null ? { title: g.granteeTitleSnapshot } : {}),
      ...(g.granteeSpecialtySnapshot !== null ? { specialty: g.granteeSpecialtySnapshot } : {}),
      grantedAt: g.grantedAt.toISOString(),
      scope: g.scope,
      purpose: g.purpose,
      ...(g.expiresAt ? { expiresAt: g.expiresAt.toISOString() } : {}),
    })),
    accessHistory: ds.accessAuditLogs.map((a) => ({
      id: a.legacyEntryId ?? a.id,
      action: a.action as LegacyAccessHistory['action'],
      actorUsername: a.actorUsernameSnapshot,
      actorDisplayName: a.actorDisplayNameSnapshot,
      ...(a.targetLabelSnapshot !== null ? { targetProfessional: a.targetLabelSnapshot } : {}),
      timestamp: a.occurredAt.toISOString(),
      note: a.note,
    })),
  }));

  const exportedCommunities: LegacyCommunity[] = dbCommunities.map((c) => ({
    id: c.id,
    code: c.code,
    name: c.name,
    description: c.description,
    category: unmapCommunityCategory(c.category),
    specialtyLabel: c.specialtyLabel,
    baseMembersCount: c.baseMembersCount,
    discussionsCount: c.discussionsCount,
    activeProtocolsCount: c.activeProtocolsCount,
    isVerifiedOnly: c.isVerifiedOnly,
    leadInstitution: c.leadInstitution,
    memberUsernames: c.members.map((m) => m.user.username).sort(),
    memberUserIds: c.members.map((m) => m.user.id).sort(),
  }));

  // Semantic parity validation against normalized source plan
  const diffs: RollbackSemanticDiff[] = [];

  const exportedDsMap = new Map(exportedDatasets.map((d) => [d.id, d]));
  const plannedConsentsByDs = new Map<string, PlannedConsentGrant[]>();
  for (const g of plan.consentGrants) {
    const arr = plannedConsentsByDs.get(g.datasetId) ?? [];
    arr.push(g);
    plannedConsentsByDs.set(g.datasetId, arr);
  }
  const plannedAuditsByDs = new Map<string, PlannedAccessAuditLog[]>();
  for (const a of plan.auditLogs) {
    const arr = plannedAuditsByDs.get(a.datasetId) ?? [];
    arr.push(a);
    plannedAuditsByDs.set(a.datasetId, arr);
  }

  if (exportedDatasets.length !== plan.datasets.length) {
    diffs.push({
      entityType: 'dataset',
      recordId: '*',
      field: 'count',
      detail: `Exported ${exportedDatasets.length} datasets vs expected ${plan.datasets.length}`,
    });
  }

  for (const expected of plan.datasets) {
    const actual = exportedDsMap.get(expected.id);
    if (!actual) {
      diffs.push({
        entityType: 'dataset',
        recordId: expected.id,
        field: 'exists',
        detail: `Dataset "${expected.id}" missing in export`,
      });
      continue;
    }

    const scalarChecks: Array<[string, unknown, unknown]> = [
      ['ownerId', expected.ownerId, actual.ownerId],
      ['ownerUsername', expected.ownerUsername, actual.ownerUsername],
      ['patientCode', expected.patientCode, actual.patientCode],
      ['title', expected.title, actual.title],
      ['date', expected.displayDate, actual.date],
      ['duration', expected.durationLabel, actual.duration],
      ['samplingRate', expected.samplingRateLabel, actual.samplingRate],
      ['channelsCount', expected.channelsCount, actual.channelsCount],
      ['montage', expected.montage, actual.montage],
      ['filter', expected.filterConfig, actual.filter],
      ['status', expected.status, actual.status],
      ['clinicalNote', expected.clinicalNote, actual.clinicalNote],
    ];
    for (const [field, expVal, actVal] of scalarChecks) {
      if (expVal !== actVal) {
        diffs.push({
          entityType: 'dataset',
          recordId: expected.id,
          field,
          detail: `Semantic diff on dataset "${expected.id}" field "${field}"`,
        });
      }
    }

    // Consents semantic set parity
    const expConsents = [...(plannedConsentsByDs.get(expected.id) ?? [])]
      .map((g) => ({
        username: g.granteeUsername ?? null,
        userId: g.granteeUserId ?? null,
        scope: g.scope,
        grantedAt: g.grantedAt.toISOString(),
        expiresAt: g.expiresAt?.toISOString() ?? null,
        title: g.granteeTitleSnapshot ?? null,
        specialty: g.granteeSpecialtySnapshot ?? null,
      }))
      .sort((a, b) => `${a.username}:${a.scope}`.localeCompare(`${b.username}:${b.scope}`));

    const actConsents = [...actual.consentedProfessionals]
      .map((g) => ({
        username: g.username ?? null,
        userId: g.userId ?? null,
        scope: g.scope ?? 'CLINICAL_REVIEW',
        grantedAt: new Date(g.grantedAt).toISOString(),
        expiresAt: g.expiresAt ? new Date(g.expiresAt).toISOString() : null,
        title: g.title ?? null,
        specialty: g.specialty ?? null,
      }))
      .sort((a, b) => `${a.username}:${a.scope}`.localeCompare(`${b.username}:${b.scope}`));

    if (JSON.stringify(expConsents) !== JSON.stringify(actConsents)) {
      diffs.push({
        entityType: 'dataset',
        recordId: expected.id,
        field: 'consentedProfessionals',
        detail: `Consent grants semantic diff on dataset "${expected.id}"`,
      });
    }

    // Access history semantic set parity
    const expAudits = [...(plannedAuditsByDs.get(expected.id) ?? [])]
      .map((a) => ({
        id: a.legacyEntryId,
        action: a.action,
        actorUsername: a.actorUsernameSnapshot,
        actorDisplayName: a.actorDisplayNameSnapshot,
        targetProfessional: a.targetLabelSnapshot ?? null,
        timestamp: a.occurredAt.toISOString(),
        note: a.note,
      }))
      .sort((a, b) => a.id.localeCompare(b.id));

    const actAudits = [...actual.accessHistory]
      .map((a) => ({
        id: a.id,
        action: a.action,
        actorUsername: a.actorUsername,
        actorDisplayName: a.actorDisplayName,
        targetProfessional: a.targetProfessional ?? null,
        timestamp: new Date(a.timestamp).toISOString(),
        note: a.note,
      }))
      .sort((a, b) => a.id.localeCompare(b.id));

    if (JSON.stringify(expAudits) !== JSON.stringify(actAudits)) {
      diffs.push({
        entityType: 'dataset',
        recordId: expected.id,
        field: 'accessHistory',
        detail: `Access history semantic diff on dataset "${expected.id}"`,
      });
    }
  }

  const exportedCommMap = new Map(exportedCommunities.map((c) => [c.id, c]));
  const plannedMembersByComm = new Map<string, PlannedCommunityMember[]>();
  for (const m of plan.communityMembers) {
    const arr = plannedMembersByComm.get(m.communityId) ?? [];
    arr.push(m);
    plannedMembersByComm.set(m.communityId, arr);
  }

  if (exportedCommunities.length !== plan.communities.length) {
    diffs.push({
      entityType: 'community',
      recordId: '*',
      field: 'count',
      detail: `Exported ${exportedCommunities.length} communities vs expected ${plan.communities.length}`,
    });
  }

  for (const expected of plan.communities) {
    const actual = exportedCommMap.get(expected.id);
    if (!actual) {
      diffs.push({
        entityType: 'community',
        recordId: expected.id,
        field: 'exists',
        detail: `Community "${expected.id}" missing in export`,
      });
      continue;
    }

    const expMembers = (plannedMembersByComm.get(expected.id) ?? []).map((m) => m.username).sort();
    const expMemberIds = (plannedMembersByComm.get(expected.id) ?? []).map((m) => m.userId).sort();

    const scalarChecks: Array<[string, unknown, unknown]> = [
      ['code', expected.code, actual.code],
      ['name', expected.name, actual.name],
      ['description', expected.description, actual.description],
      ['category', unmapCommunityCategory(expected.category), actual.category],
      ['specialtyLabel', expected.specialtyLabel, actual.specialtyLabel],
      ['baseMembersCount', expected.baseMembersCount, actual.baseMembersCount],
      ['discussionsCount', expected.discussionsCount, actual.discussionsCount],
      ['activeProtocolsCount', expected.activeProtocolsCount, actual.activeProtocolsCount],
      ['isVerifiedOnly', expected.isVerifiedOnly, actual.isVerifiedOnly],
      ['leadInstitution', expected.leadInstitution, actual.leadInstitution],
      ['memberUsernames', expMembers.join(','), [...actual.memberUsernames].sort().join(',')],
      ['memberUserIds', expMemberIds.join(','), [...actual.memberUserIds].sort().join(',')],
    ];
    for (const [field, expVal, actVal] of scalarChecks) {
      if (expVal !== actVal) {
        diffs.push({
          entityType: 'community',
          recordId: expected.id,
          field,
          detail: `Semantic diff on community "${expected.id}" field "${field}"`,
        });
      }
    }
  }

  const documentedTransformations: DocumentedTransformation[] = [
    {
      field: 'EegDataset.ownerId',
      category: 'NON_REVERSIBLE_ENRICHMENT',
      description: 'Legacy synthetic "seed-*" ownerId is replaced by the resolved PostgreSQL User UUID.',
    },
    {
      field: 'EegConsentGrant.granteeUserId',
      category: 'NON_REVERSIBLE_ENRICHMENT',
      description: 'Legacy synthetic "seed-*" grantee userId is replaced by the resolved PostgreSQL User UUID.',
    },
    {
      field: 'EegConsentGrant.scope & purpose',
      category: 'NORMALIZATION',
      description: 'Default scope CLINICAL_REVIEW and normalized purpose are explicitly materialized on export.',
    },
    {
      field: 'Community.memberUserIds',
      category: 'NON_REVERSIBLE_ENRICHMENT',
      description: 'Legacy empty memberUserIds arrays are enriched with real PostgreSQL User UUIDs of resolved members.',
    },
    {
      field: 'Community.memberUsernames & memberUserIds',
      category: 'NORMALIZATION',
      description: 'Arrays are deduplicated and sorted lexicographically for deterministic parity comparison.',
    },
    {
      field: 'EegDataset scalar fields, EegAccessAuditLog history, Community metadata',
      category: 'LOSSLESS',
      description: 'All display strings, clinical notes, timestamps, and >100 audit history entries round-trip losslessly.',
    },
  ];

  const eegDatasetsExportedPath = path.join(resolvedOutputDir, 'eeg_datasets.exported.json');
  const communitiesExportedPath = path.join(resolvedOutputDir, 'communities.exported.json');
  const rollbackDiffReportPath = path.join(resolvedOutputDir, 'rollback_diff_report.json');

  const report: RollbackExportReport = {
    exportedAt: new Date().toISOString(),
    targetDatabaseName: databaseName,
    outputDir: resolvedOutputDir,
    exactSemanticParity: diffs.length === 0,
    diffs,
    documentedTransformations,
    outputFiles: {
      eegDatasetsExportedPath,
      communitiesExportedPath,
      rollbackDiffReportPath,
    },
    sourceSha256: {
      eegDatasets: eegDigest.sha256,
      communities: commDigest.sha256,
    },
    exportedCounts: {
      datasets: exportedDatasets.length,
      communities: exportedCommunities.length,
    },
  };

  fs.writeFileSync(eegDatasetsExportedPath, `${JSON.stringify(exportedDatasets, null, 2)}\n`, 'utf8');
  fs.writeFileSync(communitiesExportedPath, `${JSON.stringify(exportedCommunities, null, 2)}\n`, 'utf8');
  fs.writeFileSync(rollbackDiffReportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  return report;
}
