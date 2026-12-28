# Phase 5D-DEP-3 Test & Verification Report

**Project:** NeuroLink (`D:\Antigravity\Neurolink_V1.1`)  
**Phase:** `5D-DEP-3` (Regression, Live E2E, Bundle Scan & Post-Polish Verification)  
**Final Gate:** `APPROVED WITH RESTRICTIONS`  
**Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, `0` commits/pushes)  
**External Backup:** `D:\Antigravity\Neurolink_V1.1_backups_dep3_20261227T092218Z` (`icacls` exit `0`, `14/14` matched)  

---

## 1. Stage D Full Regression Summary (`141/141` Passed)

Ground truth source: `dep3_stage_d_regression.json` (`2026-12-27T09:34:10Z`).

| Suite / Check | Working Directory / Target | Command | Result | Exit Code |
| :--- | :--- | :--- | :--- | :--- |
| **Client Vitest** | `client/` | `npx vitest run` | `12/12` PASS | `0` |
| **Server DEP-1** | `server/` (`vitest.dep1.config.ts`) | `npx vitest run --config vitest.dep1.config.ts` | `16/16` PASS | `0` |
| **Server DEP-2B** | `server/` (`vitest.dep2b.config.ts`) | `npx vitest run --config vitest.dep2b.config.ts` | `32/32` PASS | `0` |
| **Server DEP-2C** | `server/` (`vitest.dep2c.config.ts`) | `npx vitest run --config vitest.dep2c.config.ts` | `30/30` PASS | `0` |
| **Server DEP-2D.1** | `server/` (`vitest.dep2d1.config.ts`) | `npx vitest run --config vitest.dep2d1.config.ts` | `20/20` PASS | `0` |
| **Server DEP-3** | `server/` (`vitest.dep3.config.ts`) | `npx vitest run --config vitest.dep3.config.ts` | `7/7` PASS | `0` |
| **Hardware Pytest** | `Neurolink_V1.1/` | `.\.venv\Scripts\python.exe -m pytest hardware/tests/test_v3_studio_and_bridge.py -q` *(ephemeral synthetic `NODERED_INGEST_SECRET`)* | `24/24` PASS | `0` |
| **Total Automated Tests** | All 7 suites | — | **`141/141` PASS** | **`0`** |
| **TypeScript Typecheck** | `Neurolink_V1.1/` | `npm run typecheck` | PASS | `0` |
| **Production Build** | `Neurolink_V1.1/` | `npm run build` | PASS | `0` |
| **Python Bridge Compile** | `hardware/src/neurolink_bridge.py` | `python -m py_compile D:\Antigravity\Neurolink_V1.1\hardware\src\neurolink_bridge.py` | PASS | `0` |

### 1.1 Transparent `dep2b` `L827-877` Test Alignment Note (Old vs. New)

In `GAP-02`, [`ingestAlert`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L856-L879) was enhanced to emit `device:status` in addition to `device:alert` when a `CRITICAL` alert transitions a device from `ONLINE` to `ALERT`. Accordingly, [dep2b_nodered_reliability.unit.test.ts](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts#L827-L877) (`L827-877`) was aligned (`0` other files touched):

- **SHA-256 Before:** `E04193199AEC4928932D522C901AF7E8E94E12D08796994E1BF93247400A0C5E`
- **SHA-256 After:** `D8E0941E949D7BDBB0B29EC24AB7B01D94CFD92EEDFBC8986F5C28235B167E0D`
- **Old Behavior:** Checked total `emitSpy` calls assuming only `device:alert` was emitted on initial `CRITICAL` alert.
- **New Aligned Assertions (All Original Deduplication Invariants Preserved):**
  1. Initial `CRITICAL` alert emits `device:alert` length `== 1` and `device:status` length `== 1` (`previousStatus: 'ONLINE'`, `status: 'ALERT'`, `deviceCode: 'NL-HOLTER-01'`).
  2. Within the `30s` debounce window (`+15s`), duplicate alert is suppressed (`deduplicated: true`, `emitsByEvent('device:alert')` length `== 1`, total `emitSpy` calls `== 2`, `0` extra emits).
  3. After the `30s` window (`+16s`), a new alert is created and `emitsByEvent('device:alert')` length `== 2`.

---

## 2. Production Bundle Secret Scan (`client/dist/`)

Scanned `31` `.js`, `.css`, and `.html` files in `D:\Antigravity\Neurolink_V1.1\client\dist` (`totalMatches: 0` across all 12 patterns, both exact and case-insensitive):
- `x-nodered-secret`: `0` · `NODERED_INGEST_SECRET`: `0` · default dev ingest secret pattern: `0`
- `x-device-key`: `0` · `x-qeeg-internal-token`: `0` · `QEEG_INTERNAL_TOKEN`: `0`
- `127.0.0.1:1880`: `0` · `localhost:1880`: `0` · `127.0.0.1:4000`: `0` · `localhost:4000`: `0`
- `NL-HOLTER-01`: `0` · `new WebSocket`: `0`

---

## 3. Stage E Live E2E Verification (`10/10` Scenarios — Pre-Polish Baseline)

Ground truth source: `dep3_stage_e_live.json` (`2026-12-27T09:52:40.946Z` – `2026-12-27T09:54:33.646Z`).  
Isolated ephemeral stack (`aclLocked: true`): PostgreSQL `15432` (`pbl4_web_dep3_test`, `9` migrations, `42` public tables), QEEG `18001`, Express `14000`, Node-RED `11880`, Frontend Proxy `15173`.

> [!NOTE]
> **Pre-Polish Timing Disclosure:** All 10 live E2E scenarios below ran against the **pre-polish** `HardwareDevicePanel.tsx`. After screenshot review, 3 UI layout/label polish fixes were applied to `HardwareDevicePanel.tsx` and re-verified in Section 4.

| Scenario | Outcome | Key Measured Assertions |
| :--- | :--- | :--- |
| `s1_authAndNavigation` | PASS | Route `/eeg (Thiết bị đo)`, `localStorageKeys: ["nl_session_hint"]`, `sessionStorageKeys: []`, `hasForbiddenKey: false`, `hasSecretVal: false`, `dataMode: "general"`. |
| `s2_sseConnected` | PASS | `sseStreamStatus: 200`, badge `"SSE Trực tiếp"`. |
| `s3_liveDeviceAnd8Ch` | PASS | `hasActualSps500: true`, `hasBattery3920mV: true`, `has8Channels: true`. |
| `s4_provenanceBadges` | PASS | `pythonQeegBadgeCount: 1`, `tsDspFallbackBadgeCount: 2`. |
| `s5_commandAckLifecycle` | PASS | `preAckSdStillOff: true`, `postAckStatus: "ACKNOWLEDGED"`, `postAckSdActive: true`. |
| `s6_failureDeviceDisconnected` | PASS | `alertsStillVisible: true`, `sessionsStillVisible: true` when offline/disconnected. |
| `s7_simulatorBanner` | PASS | Persistent simulator warning banner verified. |
| `s8_expressRestartAndProResponsive` | PASS | `sawDisconnectState: true`, `recoveredToConnected: true`, `apiStatusAfterRestart: "OFFLINE"`, `reconciledOfflineInUi: true` (`8326 ms`), `totalWsCommandsReceived: 2`, `proHeaderPresent: true`, `allViewportsZeroOverflow: true`. |
| `s9_authExpired401` | PASS | `noInfinite401Loop: true`, `negative401HitsDuringWait: 0`. |
| `s10_gapLiveContracts` | PASS | `GET /api/devices` `200` (`actualSps: 500`, `processingProvenance: "TS_DSP_FALLBACK"`, `processingDegraded: true`, `processingEngineSource: "ts_dsp_fallback"`); `POST /capture` `201` (`provenance: "TS_DSP_FALLBACK"`, `degraded: true`, `engineSource: "ts_dsp_fallback"`). |

- **Browser & Hygiene Checks:** `consoleErrors: []`, `pageErrors: []`, `unexpectedHttpFailures: []` (only expected `502` restart downtime and `401` auth-expiry negative-test entries), `SECRET_LEAKS_IN_LOGS: 0`, `TEMP_DIR_EXISTS: false` (`tempDeleted: true`).
- **Pre-Polish Viewports (`scrollWidth === clientWidth`):** Desktop `1440` (`noOverflow: true`), Tablet `768` (`noOverflow: true`), Mobile `375` (`noOverflow: true`).

---

## 4. Post-Polish Re-Verification (`HardwareDevicePanel.tsx`)

After applying the 3 UI polish fixes in [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx) (`SHA-256: B439B5486813FD7DCE0605CC7AC3948D000F84DD6FFA254796C046B805C5A2D5`):

| Verification Check | Command / Target | Result |
| :--- | :--- | :--- |
| **Client Unit Tests** | `npx vitest run` (`client/`) | **`12/12` PASS** (`exitCode: 0`) |
| **TypeScript Typecheck** | `npm run typecheck` (`Neurolink_V1.1/`) | **PASS** (`exitCode: 0`) |
| **Production Build** | `npm run build` (`Neurolink_V1.1/`) | **PASS** (`exitCode: 0`) |
| **Bundle Secret Scan** | `client/dist/` | **`0` secret matches** |
| **3-Viewport Mock UI Screenshots** | `1440px`, `768px`, `375px` | Visually verified: [desktop](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/dep3_polish_desktop_1440.png), [tablet](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/dep3_polish_tablet_768.png), [mobile](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/dep3_polish_mobile_375.png) |

---

## 5. Non-Performed Gates & Deferred Scope

- **Physical Hardware HIL:** `PHYSICAL HARDWARE HIL: NOT PERFORMED`
- **Firmware Compilation:** `FIRMWARE COMPILATION: NOT PERFORMED`
- **Docker Build:** `DOCKER BUILD: NOT PERFORMED`
- **Key Rotation (`GAP-01`):** `rotate-key` explicitly deferred outside DEP-3 scope (`GAP-02`, `GAP-03`, `GAP-06` implemented & verified).
- **Database & Security Baseline:** `0` Prisma schema/migration changes; `F-001` intact.
