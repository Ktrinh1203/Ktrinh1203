# Phase 5D-DEP-2D.1 — Command Lifecycle & Startup Device Reconciliation Report (`G2`, Doc 5)

> **FINAL GATE:** `APPROVED WITH RESTRICTIONS`
> **Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, `0` commits, `0` pushes)
> **External Backup:** `D:\Antigravity\Neurolink_V1.1_backups_dep2d1_20261227T073845Z` (`icacls` exit `0`, `21/21` verified match, `DEP2C_MATCH=17/17`)
> **Skill Applied:** `🛠️ [Sử dụng Kỹ năng: mermaid-expert] — Clean white-background, high-contrast Mermaid diagram for EXPRESS_BOOT_TAG and reconcileDevicesOnStartup`

---

## 1. Execution Status Taxonomy

| Status Category | Observed Scope for `G2` |
| :--- | :--- |
| **`PASS`** | Live Express (`14000`) restart verification (`dep2d1_live_results.json`): `postRestartStatus="OFFLINE"`, `postRestartConnectionSource="NONE"`, `unackedAlertsBefore=1` -> `unackedAlertsAfter=1` (preserved), pre-restart command query returned `404 COMMAND_LOST_AFTER_RESTART`, late pre-restart ACK rejected with `UNKNOWN_OR_LOST_AFTER_RESTART`, and subsequent heartbeat cleanly restored `ONLINE`. |
| **`FAIL`** | `0` failures. |
| **`NOT EXECUTED`** | `PHYSICAL HARDWARE HIL: NOT PERFORMED` · `FIRMWARE COMPILATION: NOT PERFORMED` · `DOCKER BUILD: NOT PERFORMED`. |
| **`BLOCKED`** | `0` software blockers (`G2` zero-migration remediation passed live; full DB-backed command persistence remains a documented **future** schema blueprint — **NOT implemented in DEP-2D.1**). |

---

## 2. Root Cause Recap & Zero-Migration Remediation (`G2`)

In DEP-2D Stage G Scenario 2, restarting Express (`14000`) cleared `CommandTracker` (`maxRecords: 500`) and `sampleRingBuffers`, creating two hazards:
1. **Ambiguous Command Loss:** Polling `GET /api/devices/:id/commands/:commandId` returned a generic `404`, and device ACKs returned `UNKNOWN_COMMAND_ID`, masking that a server restart caused the state loss.
2. **False-Online Device Status:** PostgreSQL `HardwareDevice` retained `status: "STREAMING"` / `"ONLINE"` and `connectionSource: "WS_DIRECT"` / `"NODERED_HTTP"` even though Express had dropped all direct WS connections on restart.

DEP-2D.1 resolves both hazards **without adding any Prisma schema migration**:

1. **Boot-Tagged Command IDs ([device-protocol.ts#L5-L6](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L5-L6), [#L121-L126](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L121-L126), [#L191](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L191)):**
   - `EXPRESS_BOOT_TAG = randomUUID().slice(0, 8)` is generated once per Express boot.
   - `CommandTracker.create()` mints `cmd-${EXPRESS_BOOT_TAG}-${randomUUID()}`.
   - `isFromPreviousBoot(commandId)` matches `BOOT_TAGGED_COMMAND_ID_REGEX = /^cmd-([0-9a-f]{8})-[0-9a-f]{8}-/i` and checks `match[1].toLowerCase() !== EXPRESS_BOOT_TAG.toLowerCase()`.
2. **Explicit Restart-Loss Classification ([device-protocol.ts#L271-L280](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L271-L280), [devices.service.ts#L1296-L1316](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1296-L1316)):**
   - `CommandTracker.applyAck()` returns `{ accepted: false, reason: 'UNKNOWN_OR_LOST_AFTER_RESTART' }` when a command ID matches a prior boot tag.
   - `getDeviceCommandStatus()` throws `AppError(404, 'COMMAND_LOST_AFTER_RESTART', ...)` when `!record && isFromPreviousBoot(commandId)`.
3. **Startup Device Reconciliation Preserving Alerts ([devices.service.ts#L972-L983](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L972-L983), [index.ts#L29-L43](file:///D:/Antigravity/Neurolink_V1.1/server/src/index.ts#L29-L43)):**
   - `boot()` executes `reconcileDevicesOnStartup()`, resetting any `HardwareDevice` where `status IN ['ONLINE', 'STREAMING']` or `connectionSource !== 'NONE'` to `status: 'OFFLINE'` and `connectionSource: 'NONE'`.
   - `DeviceAlert` rows (including unacknowledged alerts) are **never** altered or cleared by startup reconciliation.
   - If PostgreSQL is down during `boot()`, `index.ts` catches `isPrismaConnectionError(err)`, logs a warning, and triggers background `ensureDbRecovery()`.

---

## 3. Boot-Tag & Reconciliation Lifecycle Diagram

```mermaid
%%{init: {
  'theme': 'base',
  'themeVariables': {
    'primaryColor': '#ffffff',
    'primaryTextColor': '#000000',
    'primaryBorderColor': '#111827',
    'lineColor': '#1f2937',
    'secondaryColor': '#f9fafb',
    'tertiaryColor': '#ffffff',
    'mainBkg': '#ffffff',
    'nodeTextColor': '#000000',
    'clusterBkg': '#f8fafc',
    'clusterBorder': '#94a3b8',
    'textColor': '#000000',
    'edgeLabelBackground': '#ffffff'
  },
  'flowchart': {
    'curve': 'basis',
    'nodeSpacing': 50,
    'rankSpacing': 60
  }
}}%%
flowchart LR
    B1["Express Boot #1\nEXPRESS_BOOT_TAG = tag_1"] -->|"Create Command"| CMD["cmd-tag_1-<uuid>\nPG Device = STREAMING\n1 Unacked Alert"]
    CMD -->|"Express Restart\nNew EXPRESS_BOOT_TAG = tag_2"| BOOT2["boot() Startup\nreconcileDevicesOnStartup()"]
    BOOT2 -->|"Update HardwareDevice"| PG_OFF["PG Status = OFFLINE\nconnectionSource = NONE\nUnacked Alert Preserved (1)"]
    BOOT2 -->|"Query cmd-tag_1-..."| Q404["404 COMMAND_LOST_AFTER_RESTART"]
    BOOT2 -->|"ACK cmd-tag_1-..."| ACK_REJ["UNKNOWN_OR_LOST_AFTER_RESTART"]
    PG_OFF -->|"Next Device Heartbeat"| PG_ON["PG Status Restored -> ONLINE"]
```

---

## 4. Live Express Restart Evidence (`dep2d1_live_results.json`)

| Check Item (`remediations.G2`) | Observed Live Value | Verdict |
| :--- | :--- | :---: |
| `pass` | `true` | **`PASS`** |
| `postRestartStatus` | `"OFFLINE"` (eliminated false-online) | **`PASS`** |
| `postRestartConnectionSource` | `"NONE"` | **`PASS`** |
| `unackedAlertsBefore` -> `unackedAlertsAfter` | `1` -> `1` (zero alert loss) | **`PASS`** |
| `oldCommandQueryStatus` / `oldCommandQueryCode` | `404` / `"COMMAND_LOST_AFTER_RESTART"` | **`PASS`** |
| `oldAckReason` | `"UNKNOWN_OR_LOST_AFTER_RESTART"` | **`PASS`** |
| `restoredStatusAfterHb` | `"ONLINE"` | **`PASS`** |

---

## 5. Documented Future `DeviceCommand` Prisma Schema Blueprint (NOT IMPLEMENTED)

> **CRITICAL IMPLEMENTATION NOTICE:** The Prisma schema below is a **PROPOSED BLUEPRINT ONLY — NOT IMPLEMENTED** in Phase 5D-DEP-2D.1.
> In DEP-2D.1, [schema.prisma](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L999-L1094) remained **100% untouched** (`51,284` bytes, SHA-256 `552cbce9bea5aa6a0b8d645b9909274e2cb28ced311c280e8cd7e9c5cfd4c40c`), with **`0` new migrations** (`9` applied migrations, `43` public tables).

If full durable cross-restart command tracking (preserving `ACKNOWLEDGED` transitions like `sdRecording` across Express restarts) is authorized in a future release (e.g., Phase 6 / DEP-3+), the following additive schema blueprint aligns directly with `CommandRecord` ([device-protocol.ts#L39-L61](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L39-L61)) and `HardwareDevice` ([schema.prisma#L999-L1033](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L999-L1033)):

```prisma
// PROPOSED BLUEPRINT ONLY — NOT IMPLEMENTED IN DEP-2D.1
enum DeviceCommandStatus {
  PENDING
  SENT
  ACKNOWLEDGED
  FAILED
  TIMEOUT
}

model DeviceCommand {
  id             String              @id @default(uuid()) @db.Uuid
  commandId      String              @unique @db.VarChar(120)
  deviceId       String              @db.Uuid
  device         HardwareDevice      @relation(fields: [deviceId], references: [id], onDelete: Cascade)
  deviceCode     String              @db.VarChar(40)
  ownerId        String?             @db.Uuid
  command        String              @db.VarChar(120)
  idempotent     Boolean             @default(false)
  status         DeviceCommandStatus @default(PENDING)
  via            String              @db.VarChar(30)
  sessionId      String?             @db.VarChar(64)
  attempts       Int                 @default(0)
  maxRetries     Int                 @default(0)
  timeoutMs      Int
  createdAt      DateTime            @default(now())
  expiresAt      DateTime
  sentAt         DateTime?
  acknowledgedAt DateTime?
  failedAt       DateTime?
  timedOutAt     DateTime?
  lateAckAt      DateTime?
  errorCode      String?             @db.VarChar(60)
  detail         String?             @db.VarChar(500)

  @@index([deviceId, createdAt(sort: Desc)])
  @@index([status, expiresAt])
}
```

---

## 6. Backward Compatibility, Migration Risk & Rollback

| Dimension | Assessment |
| :--- | :--- |
| **Backward Compatibility** | **Preserved.** Command IDs retain the `cmd-` prefix and length (`49` chars, well within `max(120)` in `commandIdParamSchema` and `ingestCommandAckSchema`). Legacy non-boot-tagged IDs fail `BOOT_TAGGED_COMMAND_ID_REGEX` and continue returning `UNKNOWN_COMMAND_ID` / standard `404`. |
| **Migration Risk (DEP-2D.1)** | **Zero DDL risk.** Choosing `EXPRESS_BOOT_TAG` + `reconcileDevicesOnStartup()` eliminated production schema migration risk while closing silent false-online hazards and explicit restart-loss signaling. |
| **Operational Restriction** | In-flight commands dispatched immediately prior to an Express restart still cannot update `sdRecording` automatically upon post-restart ACK (`UNKNOWN_OR_LOST_AFTER_RESTART`), and volatile `sampleRingBuffers` (`2,000` samples/device) are cleared on Express restart. Operators/UI should treat `COMMAND_LOST_AFTER_RESTART` as indeterminate for non-idempotent commands (`REC_START`/`REC_STOP`) and verify device telemetry before retrying. |
| **Rollback** | Restore `server/src/modules/devices/device-protocol.ts`, `server/src/modules/devices/devices.service.ts`, and `server/src/index.ts` from `D:\Antigravity\Neurolink_V1.1_backups_dep2d1_20261227T073845Z`. No database rollback required. |
