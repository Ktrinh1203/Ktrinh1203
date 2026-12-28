# NeuroLink — EEG Consent & Data Governance Specification

> **Document Version:** `1.0.0` (Phase 3 Baseline — Proposal Only, No DB Migration Applied)  
> **Repository:** `D:\Antigravity\Neurolink_V1.1`  
> **Current State:** Documents actual Phase 3 gaps, safe guardrails added today, and the target relational governance model for Phase 4+.

---

## 1. Current State & Gaps (Verified)

| Control | Current Implementation | Gap / Risk |
| :--- | :--- | :--- |
| **Storage of Consent & Datasets** | `server/storage/state/eeg_datasets.json` (in-memory `Map` + `renameSync`) | Flat JSON outside PostgreSQL; no ACID tx with `NeuralTrainingSample`; silently swallows write errors. |
| **Communities State** | `server/storage/state/communities.json` | Flat JSON outside PostgreSQL; hardcoded default member counts. |
| **De-identification (`deidentifiedConfirmed`)** | Phase 3 changed Web UI defaults from `true` → **`false`** (Save modal, Patient handoff, DataBank publish) and updated copy. | **Self-attestation only** — zero automated PHI/PII scrubber, EDF header stripper, or subject-code pseudonymizer. |
| **Sharing & Ownership Checks** | `eeg-access.service.ts` checks owner + verified pro + `hasActiveConsent`. | `isDataOwner`/`hasActiveConsent` fall back to mutable `username` (required by non-UUID seed IDs); no `DOCTOR` vs `RESEARCHER` scope distinction. |
| **Expiration / Versioning / Purpose** | `ConsentedProfessionalEntry` holds `{ userId, username, displayName, title, specialty, grantedAt }` only. | Zero `expiresAt`, `version`, `scope`, `purpose`, or `irbProtocolId`. |
| **Audit Completeness** | `accessHistory` array in `eeg_datasets.json` capped at **`MAX_ACCESS_HISTORY_ENTRIES = 100`**. | Oldest `DATASET_REGISTERED` / `CONSENT_GRANTED` / `CONSENT_REVOKED` entries silently evicted. |
| **DataBank Commercial Resale** | Phase 3 added `assertDatasetOwnershipForListing()` blocking foreign `datasetId` (`403 DATA_OWNER_CONSENT_REQUIRED`) + mandatory UI checkbox. | Still lacks patient commercial-resale consent record when `datasetId` is omitted or raw CSV is pasted directly. |
| **Deletion / Retention** | Zero delete endpoints for `EegDataset`, `NeuralTrainingSample`, `DataBankListing`, or `DeviceRecordingSession`. | Cannot fulfill right-to-erasure or retention policies. |

---

## 2. Core Governance Principles

1. **A checkbox is NOT de-identification:** `deidentifiedConfirmed = true` records *user attestation* only. Automated server-side PHI scanning (names, national IDs, phones, emails, exact birthdates, raw EDF patient headers) must be introduced before any external research or commercial sharing.
2. **Explicit, Scoped, Purpose-Bound Consent:** Consent granted for clinical consultation **must not** implicitly authorize AI model training or DataBank commercial resale.
3. **Fail-Closed & UUID-Only Identity:** Ownership and consent checks must bind strictly to immutable UUID `userId` values (never mutable `username`).
4. **Revocation Stops Future Access:** Revoking a consent immediately blocks future reads/downloads/exports and triggers downstream dataset exclusion tags (noting historical immutable training artifacts require documented policy).
5. **Immutable Audit Trail:** Consent grants, revocations, views, downloads, exports, and deletion requests must append to an unbounded, trigger-protected PostgreSQL audit table (never truncated at 100 rows).

---

## 3. Consent Scopes & State Machine

### 3.1 Consent Scopes (Enum `ConsentScope`)
- `CLINICAL_REVIEW` — One-to-one clinical consultation / specialist reading.
- `LONGITUDINAL_CARE` — Ongoing monitoring by assigned clinician.
- `ACADEMIC_RESEARCH` — Non-commercial institutional research under IRB protocol.
- `AI_MODEL_TRAINING` — De-identified feature/waveform inclusion in internal ML training splits.
- `COMMERCIAL_LICENSING` — Paid DataBank marketplace listing or external licensing.

### 3.2 Consent Lifecycle Transitions
```mermaid
%%{init: {'theme': 'base', 'themeVariables': { 'primaryColor': '#ffffff', 'primaryTextColor': '#000000', 'primaryBorderColor': '#111827', 'lineColor': '#334155' }, 'flowchart': { 'curve': 'basis' }}}%%
graph LR
    classDef st fill:#ffffff,stroke:#0f172a,stroke-width:1.6px,color:#000000;
    DRAFT["DRAFT<br/>(Unconfirmed)"]:::st
    ACTIVE["ACTIVE<br/>(Signed · Scoped · Time-Bound)"]:::st
    EXPIRED["EXPIRED<br/>(now > expiresAt)"]:::st
    REVOKED["REVOKED<br/>(Owner Withdrawn)"]:::st
    SUP["SUPERSEDED<br/>(New Version Issued)"]:::st

    DRAFT -->|"Owner confirms scope & version"| ACTIVE
    ACTIVE -->|"TTL reached"| EXPIRED
    ACTIVE -->|"Owner revokes"| REVOKED
    ACTIVE -->|"Re-consent new terms"| SUP
    EXPIRED -->|"Fresh consent"| ACTIVE
```

---

## 4. Marketplace (`DataBank`) Authorization Rules (Target)
1. **Lineage Required:** Every listing referencing a patient recording **must** link to a verified `EegDataset` UUID (`datasetId` mandatory for human EEG data).
2. **Active Commercial Consent Required:** Server must verify an `ACTIVE`, non-expired `ConsentGrant` with scope `COMMERCIAL_LICENSING` signed by the data owner (not merely verified-professional status).
3. **De-identification Gate:** Mandatory server-side PHI scan (`phiScanStatus: 'PASSED'`) before `status = 'PUBLISHED'`.
4. **Revocation Handling:** If commercial consent is revoked, listing transitions to `SUSPENDED_BY_CONSENT` blocking new purchases.

---

## 5. Proposed Relational Database Model (For Future Approved Migration)

> *Proposal only — NOT applied to `server/prisma/schema.prisma` in Phase 3.*

1. **`EegDataset`**: `id` (UUID), `ownerUserId` (FK `User`, `Restrict`), `title`, `patientPseudonym` (vaulted mapping separate), `montageSpec`, `samplingRateHz`, `channelCount`, `physicalReference`, `impedanceAvailable`, `rawObjectKey`, `rawSha256`, `byteSize`, `durationSec`, `phiScanStatus` (`PENDING|PASSED|FLAGGED`), `retentionUntil`, `deletedAt`, `createdAt`.
2. **`ConsentPolicyVersion`**: `id` (UUID), `version` (unique string e.g. `2026.1`), `scope` (`ConsentScope`), `summaryVi`, `legalTextHash`, `effectiveAt`.
3. **`EegConsentGrant`**: `id` (UUID), `datasetId` (FK `EegDataset`), `grantorUserId` (FK `User`), `granteeUserId` (FK `User`, nullable for cohort scope), `institutionId` (nullable), `policyVersionId` (FK), `scope` (`ConsentScope`), `purposeText`, `irbProtocolId` (nullable), `status` (`ACTIVE|REVOKED|EXPIRED|SUPERSEDED`), `grantedAt`, `expiresAt`, `revokedAt`, `revocationReason`, `ipAddress`, `userAgent`.
4. **`EegAccessAuditLog`** *(append-only trigger blocking `UPDATE`/`DELETE`)*: `id` (UUID), `datasetId` (FK), `consentGrantId` (nullable FK), `actorUserId` (FK `User`, `Restrict`), `action` (`REGISTERED|VIEWED|DOWNLOADED|EXPORTED|CONSENT_GRANTED|CONSENT_REVOKED|LISTED|DELETION_REQUESTED|PURGED`), `scopeUsed`, `ipAddress`, `userAgent`, `metadata` (`JsonB`), `createdAt` (`TIMESTAMPTZ`).
5. **`Community` & `CommunityMember`**: Normalized replacements for `communities.json` with composite PK `(communityId, userId)`.
6. **Migration Strategy (Phase 4/6):** Back up `eeg_datasets.json` & `communities.json`, run additive Prisma migration, write idempotent import script mapping legacy `seed-owner-*` usernames to real `User.id` UUIDs (quarantining unmatched entries for admin review), flip reads behind feature flag, verify row counts & hashes, retire JSON writes.
