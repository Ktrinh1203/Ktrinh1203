# Phase 5D-DEP-2B Binary Frame Report (`DEFECT-5`)

**Final Gate:** `APPROVED WITH RESTRICTIONS`  
**Focus:** 197-Byte ADS1299 Binary Frame Sliding-Window Resync, Cross-Chunk Reconstruction, Non-Finite Float32 Guard, and Remainder Cap  
**Git Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` (`git diff --cached` empty, zero commits/pushes)

---

## 1. Verified Facts

### 1.1 Wire Format Contract
From [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L192-L202), each binary WebSocket frame is `197` bytes:
- Bytes `0..3`: Sync header `0xA5 0xC2 0x11 0xD3`
- Bytes `4..195`: `48` IEEE-754 `float32` little-endian values (`6` samples x `8` channels in uV)
- Byte `196`: Tail marker `0x5A`

### 1.2 Pre-DEP-2B Parser Defect
In the pre-DEP-2B [backup flows.json](file:///D:/Antigravity/Neurolink_V1.1_backups_dep2b_20261227T045011Z/node_red/flows.json#L70), `fn-decode-esp32` required `buf[0..3] === 0xA5 C2 11 D3`, `buf.length >= 197`, and `buf[196] === 0x5A` at offset `0`, stepping strictly by `offset += 197` and substituting `0` for `NaN`/`Infinity`. Any corrupted prefix byte, split WebSocket chunk (`<197` bytes), or trailing partial frame caused silent packet loss, and non-finite floats injected synthetic `0` spikes.

---

## 2. Implemented Changes (`fn-decode-esp32`)

In [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L66-L84), `fn-decode-esp32` implements a stateful sliding-window binary decoder backed by `flow.get("rxRemainder")`:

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
    IN["Incoming WS Buffer"] --> CAT["Concat rxRemainder + Buffer<br/>(cap <= 3940 B = 20 x 197 B)"]
    CAT --> SCAN["Scan 197B Frame<br/>0xA5 C2 11 D3 ... 0x5A"]
    SCAN -->|Header & Tail Match| F32["Read 48x Float32LE<br/>Check Number.isFinite"]
    SCAN -->|Mismatch| STEP["offset += 1 (Resync)"]
    F32 -->|All 48 Finite| OUT["Push 6x8 Samples<br/>offset += 197"]
    F32 -->|NaN / Infinity| DROP["Drop Frame & Warn<br/>offset += 1"]
    OUT --> TAIL["Preserve Partial Header Tail<br/>in flow.set('rxRemainder')"]
```

Key protections implemented in [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70):
1. **Cross-Chunk Reconstruction:** Prepends `flow.get("rxRemainder")` to incoming `Buffer` chunks (`Buffer.concat([remainder, buf])`) and saves trailing partial headers (`0xA5`, `0xA5 0xC2`, `0xA5 0xC2 0x11`, or partial frame starting at `0xA5 C2 11 D3`) back into `rxRemainder`.
2. **Prefix Corruption Resynchronization:** Advances `offset += 1` whenever the 4-byte header or byte `196` (`0x5A`) does not match, resyncing cleanly past stray `0xA5` or junk prefix bytes.
3. **Non-Finite Float32 Rejection:** Checks `Number.isFinite(val)` across all `48` floats in a frame; if any float is `NaN` or `±Infinity`, drops the entire frame (`offset += 1` to resync) instead of replacing values with `0`.
4. **Bounded Remainder Memory Cap:** Enforces `MAX_REMAINDER = FRAME_LEN * 20` (`3940` bytes) both before concatenation and before `flow.set("rxRemainder", nextRemainder)` so sustained garbage cannot leak memory.
5. **JSON-Over-Binary Guard:** Only parses a `Buffer` as UTF-8 JSON telemetry when `rxRemainder` is empty (`!hasPendingRem`) and trimmed text begins with `{` and ends with `}`, preventing JSON parsing from interfering with split binary frames.
6. **Non-Mutation Invariant:** Never mutates the incoming `msg.payload` `Buffer` in place.

---

## 3. Tests Actually Executed

| Check | Exact Command / Context | Verified Cases | Exit Code |
|---|---|---|---:|
| DEP-2B Binary Parser Unit Tests (`DEFECT-5`) | `npx vitest run --config vitest.dep2b.config.ts` ([test file](file:///D:/Antigravity/Neurolink_V1.1/server/tests/dep2b_nodered_reliability.unit.test.ts#L1040-L1155)) | Valid `197B` -> `6x8` samples; invalid header & `<197B` chunk dropped/buffered; `2` concatenated `197B` frames (`12x8`); `197B` split `100B + 97B` reconstructed; `5B` junk prefix resynced; `NaN` & `Infinity` frames rejected; `4 x 32 KiB` garbage capped (`<= 65,536 B`) followed by clean recovery | `0` |
| Live Node-RED Runtime (`node-red@5.0.12`) | Isolated Boot Run 1 via WebSocket `/ws/hardware` | `valid197B_6x8=true`, `corruptedPrefix13BWithStrayA5_resynced_6x8=true`, `concatenated2x197B_12x8=true`, `split80BPlus117B_reconstructed_6x8=true`, `nanFloat32_rejected=true` | `0` |
| DEP-1 + Typecheck + Build | `vitest.dep1.config.ts` (`16/16`), `npm run typecheck`, `npm run build` | All passed | `0` |

---

## 4. Tests Not Executed

- **Physical ESP32-ADS1299 Multi-Hour Binary Stream:** Long-duration live Wi-Fi streaming from physical hardware to `/ws/hardware` was not executed in this gate.
- **Docker Container Binary Throughput Test:** Not executed (`dockerAvailable=false`).

---

## 5. Known Limitations

- **Single Shared `rxRemainder` Stream Buffer:** `flow.get("rxRemainder")` is a single buffer on `tab-esp32-gateway` rather than keyed by WS `_session.id` (concurrent binary streams from multiple devices over the same `/ws/hardware` listener could interleave bytes until `DEFECT-6` adds per-session isolation in DEP-2C).
- **No CRC Checksum in Wire Format:** The ESP32 binary protocol ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L193-L200)) uses header `0xA5 C2 11 D3` + tail `0x5A` + `Number.isFinite` without a CRC16/CRC32 trailer; bit flips inside a valid finite float32 range cannot be detected at framing level.

---

## 6. Remaining Blockers

- **DEP-2C Per-Session Framing (`DEFECT-6` Deferred):** Concurrent multi-device binary streams require session-scoped `rxRemainder` keying.
- **Docker & PostgreSQL Offline:** Blocks full containerized end-to-end persistence soak testing of decoded waveforms.
