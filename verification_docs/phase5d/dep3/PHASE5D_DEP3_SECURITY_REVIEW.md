# PHASE 5D-DEP-3: Security Review & Threat Analysis

## Overview & Scope
This security review evaluates the implementation architecture, authentication boundaries, credential hygiene, and session isolation introduced in **Phase 5D-DEP-3**. The review covers both server-side modules (`server/src/modules/devices/`) and client-side integration components (`client/src/features/eeg/HardwareDevicePanel.tsx`, `client/src/api/client.ts`).

---

## Authentication & Authorization Boundaries (C1/C2 Separation)
1. **User Web Session (`pbl4_sid`)**:
   - Cookie attributes: `httpOnly`, `sameSite=lax`, secure transport flags enabled in production.
   - CSRF Protection: Validated via in-memory `X-CSRF-Token` headers for state-changing endpoints.
2. **Device Telemetry & Command API (`x-device-key` / `x-device-code`)**:
   - Device endpoints are isolated from standard user session cookies, requiring explicit hardware authorization headers (`x-device-key` and `x-device-code`) matching registered active device records in PostgreSQL.
3. **API Key Hygiene**:
   - `apiKey` values are retained exclusively in volatile client memory (React state / closure context) and are automatically cleared on route switch or component unmount. Zero persistence in `localStorage` or `sessionStorage`.

---

## Bundle Secret Scan Results (`client/dist/`)
A thorough static scan across all `31` files in `client/dist/` (covering `.js`, `.css`, and `.html` assets) plus post-polish bundles verified **zero hardcoded secrets or internal tokens**:
- `x-nodered-secret`: 0 matches
- `NODERED_INGEST_SECRET`: 0 matches
- `neurolink-nodered-dev-secret`: 0 matches
- `x-device-key`: 0 matches
- `x-qeeg-internal-token`: 0 matches
- `QEEG_INTERNAL_TOKEN`: 0 matches
- `127.0.0.1:1880` / `localhost:1880`: 0 matches
- `127.0.0.1:4000` / `localhost:4000`: 0 matches
- `NL-HOLTER-01`: 0 matches
- `new WebSocket` hardcoded URLs: 0 matches (all endpoints resolve dynamically via `client/src/api/config.ts`).

---

## Robust Error Handling & Attack Surface Defenses
1. **SSE Reconnection Circuit Breaker**:
   - Upon receiving an authentication failure (`HTTP 401`) on `/api/auth/me`, the client immediately terminates the SSE reconnection loop, preventing infinite retry storms against the backend.
2. **Device Binding Verification**:
   - Strict validation via `doesWaveformEventMatchDevice` ensures incoming WebSocket telemetry packets cannot be spoofed across active session boundaries.
3. **Mandatory Simulator Watermarking**:
   - The UI simulation banner (`SIM-DEP3.A` Simulator-only mode) is programmatically enforced and cannot be suppressed or hidden by user configuration.
4. **State Store Configuration Integrity**:
   - Core state store invariants (`server/src/modules/state-store/state-store.config.ts#L72-L88`) remain strictly untouched (`F-001` intact).
5. **Database Migration Boundary**:
   - Zero Prisma schema modifications or migration edits were performed during DEP-3, preserving data store stability.

---

## Deferred Security Items & Phase 6 Roadmaps
- **`GAP-01` (`rotate-key`)**: Key rotation endpoint and lifecycle management are formally deferred to Phase 6 production hardening.
- **Durable DeviceCommand Persistence**: Device command tracking currently operates over in-memory bus state with WebSocket ACK reconciliation; durable Prisma storage for command audits is scheduled for Phase 6.
