# Phase 5D-DEP-4D: Frontend Acceptance Report (Scope D)

> **Final Gate Verdict:** `APPROVED WITH RESTRICTIONS`  
> **Mandatory Explicit Status Flags:**
> - **`SOFTWARE_E2E = PASS`** *(verified across Scopes A–F)*
> - **`SIMULATOR = USED`** *(`tools/dep4c/hardware_simulator.mjs` + `eeg_replay.mjs`)*
> - **`PHYSICAL_HIL = NOT PERFORMED`**
> - **`FIRMWARE_BUILD = DEFERRED`**
> - **`PRODUCTION_READINESS = NOT APPROVED`**

---

## 1. Browser & Runtime Acceptance Summary

Scope **D** verified the React client (`client/dist` served on `127.0.0.1:15173` via zero-buffering SSE proxy) in headless **Google Chrome** driven by **Playwright `^1.64.1`** across Desktop (`1440x900`), Tablet (`768x1024`), and Mobile (`375x812`) viewports. Data source: [dep4d_results.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep4d_results.json#L63-L88) and [dep4d_runner.mjs](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep4d_runner.mjs#L1064-L1251).

| Check | Measured Result | Status |
| :--- | :--- | :--- |
| **Diagnostics RBAC Isolation (`dep4d_other`)** | `otherUserDiagnosticsStatus: 403` | **PASS** |
| **Diagnostics Payload Secret Hygiene** | `zeroSecretsInDiagnostics: true` (`0` secret values in JSON) | **PASS** |
| **Runtime Browser Errors** | `consoleErrors: []`, `pageErrors: []`, `httpFailures: []` | **PASS** |
| **Desktop Viewport (`1440x900`) Overflow** | `scrollWidth: 1440` / `clientWidth: 1440` (`0 px` overflow) | **PASS** |
| **Tablet Viewport (`768x1024`) Overflow** | `scrollWidth: 768` / `clientWidth: 768` (`0 px` overflow) | **PASS** |
| **Mobile Viewport (`375x812`) Overflow** | `scrollWidth: 375` / `clientWidth: 375` (`0 px` overflow) | **PASS** |

---

## 2. Live Diagnostics Panel & Waveform Verification

Direct visual inspection of the captured full-page screenshots confirmed live rendering in [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx):

1. **Live Streaming (`SIM-DEP4D.A` via Node-RED):**
   - Header badges: `SSE Trực tiếp`, `Đang phát trực tiếp`, `88% (3980mV)`, `Không ghi SD`, `500 Hz (Thực tế)`, `AI: NORMAL`.
   - 8-channel oscilloscope (`F3, F4, C3, C4, O1, O2, T3, T4`) plotting live simulated waveforms, `8/8 điện cực bám tốt`, `DAR: 1.42`, `BSI: 0.08`, and `STROKE_ALERT` card (`RF=0.95, BSI=0.65, DAR=250.50`).
   - Clicking `Đánh dấu sự kiện` (`MKR`) transitioned live status to `Đã xác nhận (ACK)`.
   - Expanded **Chẩn đoán kết nối & gói tin** panel displayed:
     - `KẾT NỐI & HEARTBEAT`: `STREAMING · NODERED`
     - `GATEWAY EPOCH & PHIÊN`: `sessionSeq: 4`, `bootId: a1015884-9322-4926-8bec-cad560261f1b`
     - `TẦN SỐ & XỬ LÝ QEEG`: `Danh định 2000 Hz · Thực tế 500 Hz`
     - `Lệnh điều khiển gần đây (6)` (`REC_START`, `REC_STOP`, `MKR` history) and `Lịch sử kết nối lại (4)` (`WS_CONNECTED`, `SESSION_REPLACED`, `WS_DISCONNECTED`).

2. **Resync & Non-Finite Frame Proof (`SIM-DEP4D.B` + Demo Simulator):**
   - Switching to `SIM-DEP4D.B` and activating `Bật mô phỏng (Demo)` rendered the unambiguous simulator disclosure banner (`DỮ LIỆU MÔ PHỎNG / SIMULATOR` — `Không phải dữ liệu thiết bị thật (kịch bản: Bình thường).`).
   - Expanded Diagnostics for `SIM-DEP4D.B` proved live persistence of Scope C.3 anomalies: `Validation fail: 1`, **`Non-finite: 1 · Resync: 1`**, and **`Last fail: NON_FINITE_FLOAT32`**, alongside `MKR Thất bại [DISPATCH_FAILED]`.

---

## 3. Empirical Screenshot Evidence (`4/4` Captured & Visually Inspected)

| Viewport / State | Artifact Link | Visual Verification Notes |
| :--- | :--- | :--- |
| **Desktop `1440x900` — Live Diagnostics (`SIM-DEP4D.A`)** | [dep4d_desktop_diagnostics_1440.png](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/dep4d_desktop_diagnostics_1440.png) | Verified live 8-ch waveform, `MKR` ACK bar, `sessionSeq: 4`, `bootId`, `Danh định 2000 Hz · Thực tế 500 Hz`, recent commands (`6`), and reconnect history (`4`). |
| **Desktop `1440x900` — Demo Simulator & Resync (`SIM-DEP4D.B`)** | [dep4d_desktop_simulator_1440.png](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/dep4d_desktop_simulator_1440.png) | Verified `DỮ LIỆU MÔ PHỎNG / SIMULATOR` warning banner, `STREAMING · SIMULATOR`, `Non-finite: 1 · Resync: 1`, `Last fail: NON_FINITE_FLOAT32`, and `[DISPATCH_FAILED]`. |
| **Tablet `768x1024` — Live (`SIM-DEP4D.A`)** | [dep4d_tablet_768.png](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/dep4d_tablet_768.png) | Verified clean responsive layout, readable diagnostics grid, and `0 px` horizontal overflow (`768 / 768`). |
| **Mobile `375x812` — Live (`SIM-DEP4D.A`)** | [dep4d_mobile_375.png](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/dep4d_mobile_375.png) | Verified single-column stacking of EEG canvas, diagnostics cards, and reconnect log with `0 px` horizontal overflow (`375 / 375`). |

---

## 4. Minor Non-Blocking Cosmetic Observations

Visual inspection of the 4 screenshots identified two minor, non-blocking UI notes (zero functional, security, or layout-overflow impact):

1. **Identifier-Only WebSocket Preview Label (`ws://<GATEWAY_HOST>/ws/hardware?deviceCode=...`):**  
   In [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1264-L1265), the `WebSocket trực tiếp` read-only preview card renders `ws://<GATEWAY_HOST>/ws/hardware?deviceCode=SIM-DEP4D.A`. This is an **identifier-only** display string containing zero key/token parameters (`?token=`, `?key=`, and `?apiKey=` remain strictly disabled HTTP `401` on the WS server), and the canonical pipe-delimited `WIFI_SET <SSID>|<PASS>|<GATEWAY_HOST>|<GATEWAY_PORT>|/ws/hardware|SIM-DEP4D.A|<DEVICE_KEY_PLACEHOLDER>` command card immediately below (`L2641`) matches [protocol_contract.json](file:///D:/Antigravity/Neurolink_V1.1/tools/dep4c/protocol_contract.json).
2. **`375px` Mobile Accordion Title Ellipsis:**  
   In [dep4d_mobile_375.png](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/dep4d_mobile_375.png), narrow `375px` card headers apply `truncate` ellipsis (`Cấu hình kỹ thuật & Bảo mật thiết bị (...` and `Chẩn đoán kết nối & gó...`) at [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L2566-L2668). All expandable body content and diagnostic values remain fully legible with zero horizontal overflow.
