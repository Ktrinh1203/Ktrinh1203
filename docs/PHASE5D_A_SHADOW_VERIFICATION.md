# Phase 5D-A — Shadow Verification Report

**Document ID:** `NL-ARCH-P5D-A-SHADOW-001`  
**Target Staging Database:** `pbl4_web_phase5d_staging` (`PostgreSQL 16.14`, `UTF8` / `C`)  
**Shadow Verifier Implementation:** [shadow-verifier.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/shadow-verifier.ts)  
**Primary Evidence Artifact:** [shadow_verification_report.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/backups/phase5d_a_20261226/shadow_verification_report.json) (`executedAt: 2026-12-25T21:59:06.788Z`)

---

## 1. Executive Summary

Phase 5C `shadow_verify` mode was executed against the live migrated staging database `pbl4_web_phase5d_staging` in two phases:
1. **Part A — Clean Reconciled Parity:** `18/18` read comparisons between the JSON primary store and PostgreSQL shadow store matched with **`0` mismatches**, **`0` shadow errors**, **`0` emitted logs**, **`0` PostgreSQL writes**, and **`0` response mutations** (`passed: true`).
2. **Part B — Controlled Synthetic Divergence & Safety Controls:** All `6` targeted divergence scenarios triggered their exact expected mismatch categories (`1` each) with **`0` PostgreSQL writes**, **`0` response mutations**, verified **bounded logging** (`maxLogsPerMinute: 3` -> `3` emitted / `2` suppressed out of `5` triggered), and **`0` PII/secret leaks** across all `10` sensitive token probes.

---

## 2. Part A — Clean Reconciled Parity (`18/18` Matched)

| Telemetry Metric | Observed Value | Expected Gate |
| :--- | ---: | :--- |
| **`totalComparisons`** | `18` | `>= 1` |
| **`matchedComparisons`** | `18` | `== totalComparisons` |
| **`mismatchedComparisons`** | `0` | `0` |
| **`shadowErrors`** | `0` | `0` |
| **`suppressedLogs`** | `0` | `0` |
| **`emittedLogsCount`** | `0` | `0` |
| **`pgWrites`** | `0` | `0` (strictly read-only shadow) |
| **`responseMutations`** | `0` | `0` (JSON primary response untouched) |
| **`passed`** | `true` | `true` |

All `9` mismatch category counters in `partA_cleanReconciledParity.telemetry.byCategory` remained `0`:
`MISSING_IN_POSTGRES: 0`, `EXTRA_IN_POSTGRES: 0`, `OWNERSHIP_MISMATCH: 0`, `CONSENT_MISMATCH: 0`, `MEMBERSHIP_MISMATCH: 0`, `TIMESTAMP_MISMATCH: 0`, `METADATA_MISMATCH: 0`, `AUDIT_HISTORY_MISMATCH: 0`, `SHADOW_READ_ERROR: 0`.

---

## 3. Part B — Controlled Synthetic Divergence Matrix (`6/6` Categories)

In Part B (`correlationId: "phase5d-a-part-b-divergence"`), six synthetic divergence cases were exercised against `pbl4_web_phase5d_staging` (`totalComparisons: 6`, `matchedComparisons: 0`, `mismatchedComparisons: 6`, `shadowErrors: 0`, `pgWrites: 0`, `responseMutations: 0`):

| # | Test Case Name | Operation | Entity Type / ID | Expected Category | Observed Category | Redacted Log Detail |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `1_OWNERSHIP_MISMATCH` | `eeg.findById` | `eeg_dataset` / `rec-01` | `OWNERSHIP_MISMATCH` | `OWNERSHIP_MISMATCH` | `Owner username mismatch: json="tuan_bme" vs pg="hoa_health"` |
| 2 | `2_CONSENT_MISMATCH` | `eeg.findById` | `eeg_dataset` / `rec-02` | `CONSENT_MISMATCH` | `CONSENT_MISMATCH` | `Consented grantee usernames differ: json=[] vs pg=[dr_minh]` |
| 3 | `3_MISSING_IN_POSTGRES` | `eeg.findById` | `eeg_dataset` / `rec-synthetic-missing` | `MISSING_IN_POSTGRES` | `MISSING_IN_POSTGRES` | `Dataset "rec-synthetic-missing" present in JSON primary but missing in PostgreSQL shadow` |
| 4 | `4_EXTRA_IN_POSTGRES` | `eeg.listByOwner` | `eeg_dataset` / `rec-03` | `EXTRA_IN_POSTGRES` | `EXTRA_IN_POSTGRES` | `Dataset "rec-03" present in PostgreSQL shadow but missing in JSON primary` |
| 5 | `5_MEMBERSHIP_MISMATCH` | `community.findById` | `community` / `comm-01` | `MEMBERSHIP_MISMATCH` | `MEMBERSHIP_MISMATCH` | `Membership differs: jsonUsers=[dr_minh,hoa_health,prof_lan] total=413 vs pgUsers=[dr_minh,prof_lan] total=412` |
| 6 | `6_AUDIT_HISTORY_MISMATCH` | `eeg.findById` | `eeg_dataset` / `rec-01` | `AUDIT_HISTORY_MISMATCH` | `AUDIT_HISTORY_MISMATCH` | `Audit history entry IDs differ: jsonCount=3 vs pgCount=2` |

Aggregate Part B category counts (`partB_syntheticDivergence.telemetry.byCategory`):
- `MISSING_IN_POSTGRES: 1`
- `EXTRA_IN_POSTGRES: 1`
- `OWNERSHIP_MISMATCH: 1`
- `CONSENT_MISMATCH: 1`
- `MEMBERSHIP_MISMATCH: 1`
- `AUDIT_HISTORY_MISMATCH: 1`
- `TIMESTAMP_MISMATCH: 0`, `METADATA_MISMATCH: 0`, `SHADOW_READ_ERROR: 0`

---

## 4. Bounded Logging & Privacy / PII Redaction Proofs

### 4.1 Bounded Logging Enforcement (`boundedLoggingCheck`)

| Parameter | Observed Value | Gate Requirement |
| :--- | ---: | :--- |
| **`maxLogsPerMinute`** | `3` | Configurable cap (`STATE_STORE_SHADOW_LOG_LIMIT`) |
| **`triggeredMismatches`** | `5` | Burst exceeding cap |
| **`emittedLogs`** | `3` | `<= maxLogsPerMinute` |
| **`suppressedLogs`** | `2` | `triggeredMismatches - emittedLogs` |
| **`passed`** | `true` | `true` |

### 4.2 Privacy, Clinical Data & Secret Redaction Proof (`piiLeakCheck`)

All `10` sensitive tokens were scanned across every emitted shadow log entry (`emittedLogsSample` + bounded burst logs); **`leakedTokens: []`** (`passed: true`):

- **Clinical / Patient Identifiers:** `clinicalNote`, `patientCode`, `BN-****`, `ERD`, `P300`, `thùy thái dương` — **`0` leaks**
- **Credentials & Connection Strings:** `Password123`, `password`, `postgresql://`, `DATABASE_URL` — **`0` leaks**

### 4.3 Non-Mutation of Active JSON Sources (`jsonFilesUntouched`)

| Source File | SHA-256 Before Shadow Run | SHA-256 After Shadow Run | Matched |
| :--- | :--- | :--- | :---: |
| `eeg_datasets.json` | `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA` | `F7DEBC6E7C1F885C9260A2FEECE545BAF085E72867E61F31D9718CD83D81EBAA` | `true` |
| `communities.json` | `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E` | `681D1865D3D8C8798FF889C8A03B59D106879BB47D98EA1FCD3CA907692F056E` | `true` |
