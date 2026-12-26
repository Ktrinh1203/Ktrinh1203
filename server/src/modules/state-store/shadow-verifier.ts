import { AsyncLocalStorage } from 'node:async_hooks';
import type {
  CommunityDomainRecord,
  ICommunityRepository,
} from './community.repository.js';
import type {
  CreateEegDatasetRepoInput,
  EegDatasetRecord,
  GrantEegConsentRepoInput,
  IEegDatasetRepository,
  RecordEegAccessRepoInput,
  RevokeEegConsentRepoInput,
} from './eeg-dataset.repository.js';

const correlationStore = new AsyncLocalStorage<string>();

export function runWithCorrelationId<T>(correlationId: string, fn: () => T): T {
  return correlationStore.run(correlationId, fn);
}

export function getCorrelationId(): string | undefined {
  return correlationStore.getStore();
}

export type ShadowMismatchCategory =
  | 'MISSING_IN_POSTGRES'
  | 'EXTRA_IN_POSTGRES'
  | 'OWNERSHIP_MISMATCH'
  | 'CONSENT_MISMATCH'
  | 'MEMBERSHIP_MISMATCH'
  | 'TIMESTAMP_MISMATCH'
  | 'METADATA_MISMATCH'
  | 'AUDIT_HISTORY_MISMATCH'
  | 'SHADOW_READ_ERROR';

export interface ShadowMismatch {
  category: ShadowMismatchCategory;
  entityType: 'eeg_dataset' | 'community';
  entityId: string;
  detail: string;
}

function normalizeIsoTimestamp(raw: string): string {
  const ms = Date.parse(raw);
  return Number.isNaN(ms) ? raw : new Date(ms).toISOString();
}

export function compareEegDatasetRecords(
  primary: EegDatasetRecord | null,
  shadow: EegDatasetRecord | null,
  datasetId: string,
): ShadowMismatch[] {
  if (!primary && !shadow) return [];
  if (primary && !shadow) {
    return [
      {
        category: 'MISSING_IN_POSTGRES',
        entityType: 'eeg_dataset',
        entityId: datasetId,
        detail: `Dataset "${datasetId}" present in JSON primary but missing in PostgreSQL shadow`,
      },
    ];
  }
  if (!primary && shadow) {
    return [
      {
        category: 'EXTRA_IN_POSTGRES',
        entityType: 'eeg_dataset',
        entityId: datasetId,
        detail: `Dataset "${datasetId}" present in PostgreSQL shadow but missing in JSON primary`,
      },
    ];
  }

  const p = primary!;
  const s = shadow!;
  const mismatches: ShadowMismatch[] = [];

  if (p.ownerUsername.toLowerCase() !== s.ownerUsername.toLowerCase()) {
    mismatches.push({
      category: 'OWNERSHIP_MISMATCH',
      entityType: 'eeg_dataset',
      entityId: datasetId,
      detail: `Owner username mismatch: json="${p.ownerUsername}" vs pg="${s.ownerUsername}"`,
    });
  }

  if (p.date !== s.date) {
    mismatches.push({
      category: 'TIMESTAMP_MISMATCH',
      entityType: 'eeg_dataset',
      entityId: datasetId,
      detail: `Display date mismatch: json="${p.date}" vs pg="${s.date}"`,
    });
  }

  const metadataFields: Array<
    readonly [
      string,
      string | number,
      string | number,
    ]
  > = [
    ['title', p.title, s.title],
    ['duration', p.duration, s.duration],
    ['samplingRate', p.samplingRate, s.samplingRate],
    ['channelsCount', p.channelsCount, s.channelsCount],
    ['montage', p.montage, s.montage],
    ['filter', p.filter, s.filter],
    ['status', p.status, s.status],
  ];

  const diffMetadata = metadataFields
    .filter(([, pv, sv]) => pv !== sv)
    .map(([field]) => field);

  if (diffMetadata.length > 0) {
    mismatches.push({
      category: 'METADATA_MISMATCH',
      entityType: 'eeg_dataset',
      entityId: datasetId,
      detail: `Dataset metadata differs on fields: ${diffMetadata.join(', ')}`,
    });
  }

  // Compare consents normalized by grantee username (ignoring synthetic seed-* userId vs UUID)
  const pConsents = new Map<string, string>();
  for (const c of p.consentedProfessionals) {
    pConsents.set(c.username.toLowerCase(), normalizeIsoTimestamp(c.grantedAt));
  }
  const sConsents = new Map<string, string>();
  for (const c of s.consentedProfessionals) {
    sConsents.set(c.username.toLowerCase(), normalizeIsoTimestamp(c.grantedAt));
  }

  const pGrantees = Array.from(pConsents.keys()).sort();
  const sGrantees = Array.from(sConsents.keys()).sort();
  if (
    pGrantees.length !== sGrantees.length ||
    pGrantees.some((u, idx) => u !== sGrantees[idx])
  ) {
    mismatches.push({
      category: 'CONSENT_MISMATCH',
      entityType: 'eeg_dataset',
      entityId: datasetId,
      detail: `Consented grantee usernames differ: json=[${pGrantees.join(',')}] vs pg=[${sGrantees.join(',')}]`,
    });
  } else {
    for (const uname of pGrantees) {
      const pTime = pConsents.get(uname);
      const sTime = sConsents.get(uname);
      if (pTime !== sTime) {
        mismatches.push({
          category: 'TIMESTAMP_MISMATCH',
          entityType: 'eeg_dataset',
          entityId: datasetId,
          detail: `Consent grantedAt mismatch for @${uname}: json="${pTime}" vs pg="${sTime}"`,
        });
      }
    }
  }

  // Compare audit history entries by id, action, actorUsername, and ISO timestamp
  const pHistory = new Map(
    p.accessHistory.map((h) => [
      h.id,
      {
        action: h.action,
        actorUsername: h.actorUsername.toLowerCase(),
        timestamp: normalizeIsoTimestamp(h.timestamp),
      },
    ]),
  );
  const sHistory = new Map(
    s.accessHistory.map((h) => [
      h.id,
      {
        action: h.action,
        actorUsername: h.actorUsername.toLowerCase(),
        timestamp: normalizeIsoTimestamp(h.timestamp),
      },
    ]),
  );

  const pHistoryIds = Array.from(pHistory.keys()).sort();
  const sHistoryIds = Array.from(sHistory.keys()).sort();
  if (
    pHistoryIds.length !== sHistoryIds.length ||
    pHistoryIds.some((id, idx) => id !== sHistoryIds[idx])
  ) {
    mismatches.push({
      category: 'AUDIT_HISTORY_MISMATCH',
      entityType: 'eeg_dataset',
      entityId: datasetId,
      detail: `Audit history entry IDs differ: jsonCount=${pHistoryIds.length} vs pgCount=${sHistoryIds.length}`,
    });
  } else {
    for (const hid of pHistoryIds) {
      const ph = pHistory.get(hid)!;
      const sh = sHistory.get(hid)!;
      if (ph.action !== sh.action || ph.actorUsername !== sh.actorUsername) {
        mismatches.push({
          category: 'AUDIT_HISTORY_MISMATCH',
          entityType: 'eeg_dataset',
          entityId: datasetId,
          detail: `Audit entry "${hid}" differs in action/actor: json=${ph.action}@${ph.actorUsername} vs pg=${sh.action}@${sh.actorUsername}`,
        });
      } else if (ph.timestamp !== sh.timestamp) {
        mismatches.push({
          category: 'TIMESTAMP_MISMATCH',
          entityType: 'eeg_dataset',
          entityId: datasetId,
          detail: `Audit entry "${hid}" timestamp mismatch: json="${ph.timestamp}" vs pg="${sh.timestamp}"`,
        });
      }
    }
  }

  return mismatches;
}

export function compareEegDatasetLists(
  primary: EegDatasetRecord[],
  shadow: EegDatasetRecord[],
): ShadowMismatch[] {
  const pMap = new Map(primary.map((r) => [r.id, r]));
  const sMap = new Map(shadow.map((r) => [r.id, r]));
  const mismatches: ShadowMismatch[] = [];

  for (const [id, pRec] of pMap.entries()) {
    const sRec = sMap.get(id) ?? null;
    mismatches.push(...compareEegDatasetRecords(pRec, sRec, id));
  }

  for (const [id, sRec] of sMap.entries()) {
    if (!pMap.has(id)) {
      mismatches.push(...compareEegDatasetRecords(null, sRec, id));
    }
  }

  return mismatches;
}

export function compareCommunityRecords(
  primary: CommunityDomainRecord | null,
  shadow: CommunityDomainRecord | null,
  communityId: string,
): ShadowMismatch[] {
  if (!primary && !shadow) return [];
  if (primary && !shadow) {
    return [
      {
        category: 'MISSING_IN_POSTGRES',
        entityType: 'community',
        entityId: communityId,
        detail: `Community "${communityId}" present in JSON primary but missing in PostgreSQL shadow`,
      },
    ];
  }
  if (!primary && shadow) {
    return [
      {
        category: 'EXTRA_IN_POSTGRES',
        entityType: 'community',
        entityId: communityId,
        detail: `Community "${communityId}" present in PostgreSQL shadow but missing in JSON primary`,
      },
    ];
  }

  const p = primary!;
  const s = shadow!;
  const mismatches: ShadowMismatch[] = [];

  const metadataFields: Array<
    readonly [string, string | number | boolean, string | number | boolean]
  > = [
    ['code', p.code, s.code],
    ['name', p.name, s.name],
    ['category', p.category, s.category],
    ['specialtyLabel', p.specialtyLabel, s.specialtyLabel],
    ['baseMembersCount', p.baseMembersCount, s.baseMembersCount],
    ['discussionsCount', p.discussionsCount, s.discussionsCount],
    ['activeProtocolsCount', p.activeProtocolsCount, s.activeProtocolsCount],
    ['isVerifiedOnly', p.isVerifiedOnly, s.isVerifiedOnly],
    ['leadInstitution', p.leadInstitution, s.leadInstitution],
  ];

  const diffMetadata = metadataFields
    .filter(([, pv, sv]) => pv !== sv)
    .map(([field]) => field);

  if (diffMetadata.length > 0) {
    mismatches.push({
      category: 'METADATA_MISMATCH',
      entityType: 'community',
      entityId: communityId,
      detail: `Community metadata differs on fields: ${diffMetadata.join(', ')}`,
    });
  }

  // Compare normalized username sets (ignoring order and empty legacy memberUserIds)
  const pUsers = Array.from(
    new Set(p.memberUsernames.map((u) => u.toLowerCase())),
  ).sort();
  const sUsers = Array.from(
    new Set(s.memberUsernames.map((u) => u.toLowerCase())),
  ).sort();
  const pTotal = p.baseMembersCount + p.dynamicMembersCount;
  const sTotal = s.baseMembersCount + s.dynamicMembersCount;

  if (
    pUsers.length !== sUsers.length ||
    pUsers.some((u, idx) => u !== sUsers[idx]) ||
    pTotal !== sTotal
  ) {
    mismatches.push({
      category: 'MEMBERSHIP_MISMATCH',
      entityType: 'community',
      entityId: communityId,
      detail: `Membership differs: jsonUsers=[${pUsers.join(',')}] total=${pTotal} vs pgUsers=[${sUsers.join(',')}] total=${sTotal}`,
    });
  }

  return mismatches;
}

export function compareCommunityLists(
  primary: CommunityDomainRecord[],
  shadow: CommunityDomainRecord[],
): ShadowMismatch[] {
  const pMap = new Map(primary.map((r) => [r.id, r]));
  const sMap = new Map(shadow.map((r) => [r.id, r]));
  const mismatches: ShadowMismatch[] = [];

  for (const [id, pRec] of pMap.entries()) {
    const sRec = sMap.get(id) ?? null;
    mismatches.push(...compareCommunityRecords(pRec, sRec, id));
  }

  for (const [id, sRec] of sMap.entries()) {
    if (!pMap.has(id)) {
      mismatches.push(...compareCommunityRecords(null, sRec, id));
    }
  }

  return mismatches;
}

export interface ShadowLogEntry {
  event: 'state_store_shadow_mismatch' | 'state_store_shadow_error';
  correlationId: string | null;
  operation: string;
  mismatches: ShadowMismatch[];
  timestamp: string;
}

export interface ShadowTelemetrySnapshot {
  totalComparisons: number;
  matchedComparisons: number;
  mismatchedComparisons: number;
  shadowErrors: number;
  suppressedLogs: number;
  byCategory: Record<ShadowMismatchCategory, number>;
}

function createEmptyCategoryCounters(): Record<ShadowMismatchCategory, number> {
  return {
    MISSING_IN_POSTGRES: 0,
    EXTRA_IN_POSTGRES: 0,
    OWNERSHIP_MISMATCH: 0,
    CONSENT_MISMATCH: 0,
    MEMBERSHIP_MISMATCH: 0,
    TIMESTAMP_MISMATCH: 0,
    METADATA_MISMATCH: 0,
    AUDIT_HISTORY_MISMATCH: 0,
    SHADOW_READ_ERROR: 0,
  };
}

export class ShadowVerificationTelemetry {
  private totalComparisons = 0;
  private matchedComparisons = 0;
  private mismatchedComparisons = 0;
  private shadowErrors = 0;
  private suppressedLogs = 0;
  private byCategory: Record<ShadowMismatchCategory, number> = createEmptyCategoryCounters();
  private windowStartedAtMs = Date.now();
  private logsInCurrentWindow = 0;
  private readonly maxLogsPerMinute: number;
  private readonly logger: (entry: ShadowLogEntry) => void;

  constructor(options?: {
    maxLogsPerMinute?: number;
    logger?: (entry: ShadowLogEntry) => void;
  }) {
    this.maxLogsPerMinute = options?.maxLogsPerMinute ?? 50;
    this.logger =
      options?.logger ??
      ((entry) => {
        console.warn(JSON.stringify(entry));
      });
  }

  private emitBoundedLog(entry: ShadowLogEntry): void {
    const now = Date.now();
    if (now - this.windowStartedAtMs >= 60_000) {
      this.windowStartedAtMs = now;
      this.logsInCurrentWindow = 0;
    }

    if (this.logsInCurrentWindow >= this.maxLogsPerMinute) {
      this.suppressedLogs += 1;
      return;
    }

    this.logsInCurrentWindow += 1;
    this.logger(entry);
  }

  recordComparison(operation: string, mismatches: ShadowMismatch[]): void {
    this.totalComparisons += 1;
    if (mismatches.length === 0) {
      this.matchedComparisons += 1;
      return;
    }

    this.mismatchedComparisons += 1;
    for (const m of mismatches) {
      this.byCategory[m.category] += 1;
    }

    this.emitBoundedLog({
      event: 'state_store_shadow_mismatch',
      correlationId: getCorrelationId() ?? null,
      operation,
      mismatches,
      timestamp: new Date().toISOString(),
    });
  }

  recordShadowError(
    operation: string,
    entityType: 'eeg_dataset' | 'community',
    entityId: string,
    err: unknown,
  ): void {
    this.totalComparisons += 1;
    this.shadowErrors += 1;
    this.byCategory.SHADOW_READ_ERROR += 1;

    const safeMessage = err instanceof Error ? err.name : 'UnknownError';
    const mismatch: ShadowMismatch = {
      category: 'SHADOW_READ_ERROR',
      entityType,
      entityId,
      detail: `Shadow read failed during ${operation}: ${safeMessage}`,
    };

    this.emitBoundedLog({
      event: 'state_store_shadow_error',
      correlationId: getCorrelationId() ?? null,
      operation,
      mismatches: [mismatch],
      timestamp: new Date().toISOString(),
    });
  }

  getSnapshot(): ShadowTelemetrySnapshot {
    return {
      totalComparisons: this.totalComparisons,
      matchedComparisons: this.matchedComparisons,
      mismatchedComparisons: this.mismatchedComparisons,
      shadowErrors: this.shadowErrors,
      suppressedLogs: this.suppressedLogs,
      byCategory: { ...this.byCategory },
    };
  }
}

export class ShadowVerifyingEegDatasetRepository implements IEegDatasetRepository {
  readonly adapterName = 'shadow_verify';

  constructor(
    private readonly primary: IEegDatasetRepository,
    private readonly shadow: IEegDatasetRepository,
    private readonly telemetry: ShadowVerificationTelemetry,
  ) {}

  resetForTesting(): void {
    this.primary.resetForTesting?.();
  }

  async listByOwner(owner: { id: string; username: string }): Promise<EegDatasetRecord[]> {
    const primaryResult = await this.primary.listByOwner(owner);
    const snapshot = structuredClone(primaryResult);

    try {
      const shadowResult = await this.shadow.listByOwner(owner);
      const mismatches = compareEegDatasetLists(snapshot, shadowResult);
      this.telemetry.recordComparison('eeg.listByOwner', mismatches);
    } catch (err) {
      this.telemetry.recordShadowError('eeg.listByOwner', 'eeg_dataset', owner.username, err);
    }

    return primaryResult;
  }

  async listAccessibleByProfessional(professional: {
    id: string;
    username: string;
  }): Promise<EegDatasetRecord[]> {
    const primaryResult = await this.primary.listAccessibleByProfessional(professional);
    const snapshot = structuredClone(primaryResult);

    try {
      const shadowResult = await this.shadow.listAccessibleByProfessional(professional);
      const mismatches = compareEegDatasetLists(snapshot, shadowResult);
      this.telemetry.recordComparison('eeg.listAccessibleByProfessional', mismatches);
    } catch (err) {
      this.telemetry.recordShadowError(
        'eeg.listAccessibleByProfessional',
        'eeg_dataset',
        professional.username,
        err,
      );
    }

    return primaryResult;
  }

  async findById(datasetId: string): Promise<EegDatasetRecord | null> {
    const primaryResult = await this.primary.findById(datasetId);
    const snapshot = structuredClone(primaryResult);

    try {
      const shadowResult = await this.shadow.findById(datasetId);
      const mismatches = compareEegDatasetRecords(snapshot, shadowResult, datasetId);
      this.telemetry.recordComparison('eeg.findById', mismatches);
    } catch (err) {
      this.telemetry.recordShadowError('eeg.findById', 'eeg_dataset', datasetId, err);
    }

    return primaryResult;
  }

  // Write methods delegate EXCLUSIVELY to primary (NO dual-write)
  async create(input: CreateEegDatasetRepoInput): Promise<EegDatasetRecord> {
    return this.primary.create(input);
  }

  async recordProfessionalAccess(input: RecordEegAccessRepoInput): Promise<EegDatasetRecord> {
    return this.primary.recordProfessionalAccess(input);
  }

  async grantConsent(input: GrantEegConsentRepoInput): Promise<EegDatasetRecord> {
    return this.primary.grantConsent(input);
  }

  async revokeConsent(input: RevokeEegConsentRepoInput): Promise<EegDatasetRecord> {
    return this.primary.revokeConsent(input);
  }

  async removeUnreferencedForCompensation(input: {
    datasetId: string;
    ownerId: string;
  }): Promise<boolean> {
    return (await this.primary.removeUnreferencedForCompensation?.(input)) ?? false;
  }
}

export class ShadowVerifyingCommunityRepository implements ICommunityRepository {
  readonly adapterName = 'shadow_verify';

  constructor(
    private readonly primary: ICommunityRepository,
    private readonly shadow: ICommunityRepository,
    private readonly telemetry: ShadowVerificationTelemetry,
  ) {}

  resetForTesting(): void {
    this.primary.resetForTesting?.();
  }

  async listAll(query?: { category?: string; q?: string }): Promise<CommunityDomainRecord[]> {
    const primaryResult = await this.primary.listAll(query);
    const snapshot = structuredClone(primaryResult);

    try {
      const shadowResult = await this.shadow.listAll(query);
      const mismatches = compareCommunityLists(snapshot, shadowResult);
      this.telemetry.recordComparison('community.listAll', mismatches);
    } catch (err) {
      this.telemetry.recordShadowError('community.listAll', 'community', 'list', err);
    }

    return primaryResult;
  }

  async findById(communityId: string): Promise<CommunityDomainRecord | null> {
    const primaryResult = await this.primary.findById(communityId);
    const snapshot = structuredClone(primaryResult);

    try {
      const shadowResult = await this.shadow.findById(communityId);
      const mismatches = compareCommunityRecords(snapshot, shadowResult, communityId);
      this.telemetry.recordComparison('community.findById', mismatches);
    } catch (err) {
      this.telemetry.recordShadowError('community.findById', 'community', communityId, err);
    }

    return primaryResult;
  }

  // Write methods delegate EXCLUSIVELY to primary (NO dual-write)
  async addMember(
    communityId: string,
    user: { id: string; username: string },
  ): Promise<CommunityDomainRecord> {
    return this.primary.addMember(communityId, user);
  }

  async removeMember(
    communityId: string,
    user: { id: string; username: string },
  ): Promise<CommunityDomainRecord> {
    return this.primary.removeMember(communityId, user);
  }
}
