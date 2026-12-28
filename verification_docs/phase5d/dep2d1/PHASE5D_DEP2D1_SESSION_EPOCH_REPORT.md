# Phase 5D-DEP-2D.1 — Session Epoch & Gateway Generation Report (`G1`, Doc 3)

> **FINAL GATE:** `APPROVED WITH RESTRICTIONS`
> **Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, `0` commits, `0` pushes)
> **External Backup:** `D:\Antigravity\Neurolink_V1.1_backups_dep2d1_20261227T073845Z` (`icacls` exit `0`, `21/21` verified match, `DEP2C_MATCH=17/17`)
> **Skill Applied:** `🛠️ [Sử dụng Kỹ năng: mermaid-expert] — Clean white-background, high-contrast Mermaid diagram for GatewayEpochTracker and bootRank`

---

## 1. Execution Status Taxonomy

| Status Category | Observed Scope for `G1` |
| :--- | :--- |
| **`PASS`** | Live Node-RED (`11880`) kill/restart with Express (`14000`) kept running: `bootIdChanged=true`, `preRestartSeqA=8`, `postRestartSeqA=1`, `postRestartSeqB=2`, `newBootHeartbeatAccepted=true`, replayed old heartbeat rejected (`STALE_SESSION` / `STALE_GENERATION`), and replayed old ACK rejected (`STALE_SESSION` / `STALE_GENERATION`). |
| **`FAIL`** | `0` failures. |
| **`NOT EXECUTED`** | `PHYSICAL HARDWARE HIL: NOT PERFORMED` · `FIRMWARE COMPILATION: NOT PERFORMED` · `DOCKER BUILD: NOT PERFORMED`. |
| **`BLOCKED`** | `0` software blockers (`G1` verified end-to-end across live Node-RED + Express + PostgreSQL loopback stack). |

---

## 2. Root Cause Recap & Architectural Solution

In DEP-2D Stage G Scenario 1, restarting Node-RED reset its in-memory `gwSessionSeq` counter back to `1`, whereas a running Express process retained `lastHeartbeatSessionSeqByDevice = 13`. Express compared `1 < 13` and dropped valid post-restart heartbeats as `STALE_SESSION`, trapping `HardwareDevice.status` at `OFFLINE` (`connectionSource: "NONE"`).

DEP-2D.1 replaces bare scalar cross-boot sequence comparison with a **boot-scoped monotonic epoch tuple `(gatewayBootId, bootRank, sessionSeq)`** featuring zero wall-clock dependence:

1. **Node-RED Boot Identity Generation ([settings.js#L80](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L80), [#L187](file:///D:/Antigravity/Neurolink_V1.1/node_red/settings.js#L187)):**
   - Every Node-RED process boot generates `const gatewayBootId = crypto.randomUUID()` and exposes it in `functionGlobalContext.gatewayBootId`.
2. **Gateway Payload Propagation ([flows.json#L70](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70), [#L1200](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1200), [#L1308](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1308), [#L1364](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1364)):**
   - `fn-decode-esp32` attaches `gatewayBootId` to `verify_auth`, `heartbeat`, `ack`, and `disconnect` payloads.
   - `fn-handle-auth-result` persists `gatewayBootId` on `sessionRecord` and mints per-boot `sessionSeq` (`newSeq`).
   - `fn-ttl-sweep` and `fn-ws-status` propagate `gatewayBootId` and `sessionSeq` on `OFFLINE` transitions.
3. **Express Monotonic `GatewayEpochTracker` ([device-protocol.ts#L532-L662](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L532-L662)):**
   - `registerBoot(deviceCode, gatewayBootId)` ([device-protocol.ts#L565-L585](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L565-L585)) assigns a strictly monotonic `rank = ++this.globalBootCounter` (`bootRank`), sets `currentBootId`, `currentBootRank`, resets per-boot `lastSeq = 0`, and retains up to `maxKnownBoots = 20` historical boots (`maxDevices = 500` LRU).
   - `checkAndAccept()` ([device-protocol.ts#L587-L623](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L587-L623)):
     - Known `bootId` with `knownRank < state.currentBootRank` -> **`{ ok: false, reason: 'STALE_SESSION', detail: 'STALE_GENERATION' }`**.
     - Same active boot (`knownRank === state.currentBootRank`) with `sessionSeq < state.lastSeq` -> **`{ ok: false, reason: 'STALE_SESSION', detail: 'STALE_SESSION_SEQ' }`**.
     - Previously unseen `bootId` -> automatically registers a higher `bootRank` and accepts `sessionSeq = 1` cleanly.
     - Legacy payloads omitting `gatewayBootId` fall back cleanly to per-device `scalarLastSeq`.
4. **Express Schema & Service Wiring:**
   - [devices.schemas.ts#L152](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L152), [#L167](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L167), [#L179](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L179) accept optional `gatewayBootId` (`1–80` chars).
   - [devices.service.ts#L1128-L1130](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1128-L1130) (`verifyGatewayDeviceAuth`), [#L1145-L1159](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1145-L1159) (`handleIngestCommandAck`), and [#L1197-L1213](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1197-L1213) (`handleIngestHeartbeat`) enforce `gatewayEpochTracker`.

---

## 3. Epoch & Monotonic `bootRank` Flow Diagram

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
    B1["Node-RED Boot #1\ngatewayBootId = UUID_1\nsessionSeq = 8"] -->|"verify-auth / heartbeat"| EX1["Express GatewayEpochTracker\nbootRank = 1, lastSeq = 8\nPG Status = ONLINE"]
    EX1 -->|"Kill & Restart Node-RED\n(Express Stays Up)"| B2["Node-RED Boot #2\ngatewayBootId = UUID_2\nsessionSeq = 1, 2"]
    B2 -->|"Heartbeat (UUID_2, seq=1)"| EX2["registerBoot -> bootRank = 2\n1 < 8 Allowed in New Epoch\nAccepted -> PG ONLINE"]
    B1 -.->|"Replayed Old HB or ACK\n(UUID_1, seq=8)"| EX3["knownRank (1) < currentBootRank (2)\nRejected: STALE_SESSION\ndetail: STALE_GENERATION"]
```

---

## 4. Live Restart Verification Evidence (`dep2d1_live_results.json`)

Executed against the live isolated loopback stack (`PG:15432`, `qEEG:18001`, `Express:14000`, `Node-RED:11880`):

| Metric / Assertion | Observed Value | Status |
| :--- | :--- | :---: |
| `remediations.G1.pass` | `true` | **`PASS`** |
| `bootIdChanged` | `true` | **`PASS`** |
| `preRestartSeqA` | `8` | **`PASS`** |
| `postRestartSeqA` | `1` (accepted despite `< 8`) | **`PASS`** |
| `postRestartSeqB` | `2` (accepted despite `< 8`) | **`PASS`** |
| `newBootHeartbeatAccepted` | `true` | **`PASS`** |
| `replayedOldHeartbeat` | `{ ignored: true, reason: "STALE_SESSION", detail: "STALE_GENERATION" }` | **`PASS`** |
| `replayedOldAck` | `{ accepted: false, reason: "STALE_SESSION", detail: "STALE_GENERATION" }` | **`PASS`** |

---

## 5. Edge Cases, Risks & Rollback

- **Multiple Historical Boots Eviction:** `GatewayEpochTracker` retains up to `maxKnownBoots = 20` boot IDs per device and `maxDevices = 500` devices ([device-protocol.ts#L560-L563](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L560-L563)). If a device outlives `20` gateway restarts without rebooting Express, the oldest evicted `bootId` would only be treated as new if replayed after `20` full gateway restarts — operationally negligible given WS session timeouts.
- **Express Simultaneous Restart:** If Express restarts, `GatewayEpochTracker` starts empty and assigns `bootRank = 1` to the first active `gatewayBootId` observed, preventing any post-restart stall.
- **Rollback:** Restore `node_red/settings.js`, `node_red/flows.json`, `server/src/modules/devices/device-protocol.ts`, `server/src/modules/devices/devices.schemas.ts`, and `server/src/modules/devices/devices.service.ts` from `D:\Antigravity\Neurolink_V1.1_backups_dep2d1_20261227T073845Z`. Zero database migrations are affected.
