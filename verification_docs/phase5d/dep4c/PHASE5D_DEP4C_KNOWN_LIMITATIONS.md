# Phase 5D-DEP-4C: Known Limitations & Deferred Scope Register

> **Phase Gate:** `APPROVED WITH RESTRICTIONS`  
> **Mandatory Execution Flags:**  
> - **`PHYSICAL_HIL = NOT PERFORMED`**  
> - **`FIRMWARE_BUILD = DEFERRED`**  
> - **`PRODUCTION_READINESS = NOT APPROVED`**

---

## 1. Execution Scope Boundaries

Phase 5D-DEP-4C resolved all **Class A (software-layer)** cross-stack mismatches across Express, Node-RED, the React Web UI, and the Node.js hardware simulation/EEG replay suite, verified via `161/161` automated tests and a live `127.0.0.1` multi-service loopback run. The following domains remain **explicitly out of scope and unverified** in DEP-4C:

| Domain | Status | Reason & Impact |
| :--- | :--- | :--- |
| **Firmware Compilation (`DEP-4B`)** | **`DEFERRED`** | Zero `.ino` / `.h` / `.cpp` edits were permitted in DEP-4C; `Adafruit GFX Library` and `NimBLE-Arduino` `2.x` are not installed on host ([dep4a_toolchain.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep4a_toolchain.json)). |
| **Physical Hardware-in-the-Loop (HIL)** | **`NOT PERFORMED`** | No physical `ESP32-WROOM-32` or `ADS1299 V1.4` USB-UART board is attached (`physicalEsp32Connected: false`; only Bluetooth `BTHENUM` `COM3/4/7/8/9/10` present). |
| **Production Readiness** | **`NOT APPROVED`** | Blocked by unimplemented `wss://` TLS on firmware (`CRIT-01`), absent `4001`/`session_replaced` firmware stop-loop (`CRIT-04`), un-archived KiCad/BOM/CAD files, and unmeasured medical safety specs. |

---

## 2. Firmware-Side Limitations Deferred to Hardware Engineer (Class B / D)

Full remediation details are specified in [PHASE5D_DEP4C_FIRMWARE_HANDOFF.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep4c/PHASE5D_DEP4C_FIRMWARE_HANDOFF.md):

1. **No `wss://` TLS Encryption on ESP32 (`CRIT-01`):** [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L397) uses plaintext `WiFiClient`. Production TLS endpoints cannot be reached directly by the device without `WiFiClientSecure`.
2. **Firmware Reconnect Storm on Session Replacement / Auth Reject (`CRIT-04`):** [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L724-L742), [L878-L883](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L878-L883) ignores `session_replaced` JSON, ignores WS close code `4001`, and loops in `WLINK_BACKOFF` after `auth_result ok:false`.
3. **`197 B` Frame Lacks Payload CRC, Sequence Counter, Marker & LOFF (`HIGH-04`):** Header byte `0xD3` is static (`0xC2 ^ 0x11`). Bit-flips inside the 192-byte `float32` payload or silent frame drops cannot be detected at the wire layer.
4. **Serial `WIFI_SET` `384 B` Buffer Limit (`HIGH-08`):** [pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h#L20) rejects `WIFI_SET` commands longer than `384` chars (`SERIAL_LINE_TOO_LONG`), risking truncation of worst-case 7–9 field provisioning strings.
5. **Command/ACK Field Truncation (`MED-09`):** [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L634-L640) truncates `commandId` at `64 B`, `command` at `47 B`, and `detail` at `63 B`. Express currently generates `49 B` `cmd-<8hex>-<uuid>` IDs (safe), but external/longer IDs `> 64 B` fail correlation with `UNKNOWN_COMMAND_ID`.
6. **Dead-Battery `< 2.50 V` Misclassification (`MED-01`):** [power_monitor.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/power_monitor.h#L74-L86) classifies `< 2.50 V` LiPo ADC readings as `usb_only=true`, `bat_pct=100`, suppressing `3.42 V` critical SD-flush protection.
7. **Montage Mismatch (`HIGH-03`):** [tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L10) uses `glasses` (`FP1,FP2,F3,F4,F7,F8,T3,T4`) while [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L970) and the web/gateway stack label `neurolink6` (`F3,F4,C3,C4,O1,O2,T3,T4`).
8. **BLE Concurrency, `1 ms` WS RX Timeout, Stack & Flash Headroom (`FW-01`..`FW-09`):**
   - `84%` Flash pre-BLE (`1,106,607 / 1,310,720 B`) with no `partitions.csv` (`HIGH-01`).
   - `St7735sDriver::PRESETS` C++11 ODR-use & C99 compound literals ([st7735s_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L25), [L72](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L72)) plus `4096 B` stack `chunk` ([L153](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L153)) and `2048 B` FFT stack ([tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L221)).
   - Unsynchronized NimBLE `pending_cmd_` `String` race and `500 B` telemetry cap ([ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L115-L120), [L183](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L183)).
   - `client_.setTimeout(1)` (`1 ms` `readBytes`) and missing `FIN`/continuation handling ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L669), [L810-L901](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L810-L901)).
   - `applyRuntimeSettings()` forces `ADS_IN_EEG_SRB1` ([.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L274)), `NUM_UI_PAGES = 3` hides pages 4–6 ([.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L103)), `SampleRingBuffer<128>` vs doc-claimed `256` ([.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L65)), `loff_n` omitted from WS telemetry ([.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L582)), and un-debounced `status24` LOFF check ([tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L247-L249)).

---

## 3. Software, Gateway & Python Bridge Remaining Caveats

1. **Express `WS_DIRECT` `type: "disconnect"` Text Frame & `sampleRateSps`:**
   - [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L1128-L1289) handles `auth`, `heartbeat`, `ack`, and `telemetry` JSON frames plus WS close opcode `0x08`, but does not yet parse `parsed.type === 'disconnect'` text notices before socket close (Node-RED [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70) handles `disconnect` explicitly).
   - `WS_DIRECT` binary `ingestSamples()` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L1108-L1114)) does not pass an effective decimated `sampleRateSps` override (unlike Node-RED `computeEffectiveWsRate`), relying on firmware telemetry `sps` (`actualSps`) to populate `DeviceTelemetryLog.actualSps`.
2. **`WS_REQUIRE_ORIGIN=true` Direct Device Restriction:** When `WS_REQUIRE_ORIGIN=true`, [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L566) rejects direct ESP32 WS upgrades (`403 WS_ORIGIN_REQUIRED`) because firmware omits `Origin`. Direct ESP32 connections require `WS_REQUIRE_ORIGIN=false` or routing through the Node-RED gateway.
3. **Node-RED Gateway TLS & Upgrade-Header Limitation:** Node-RED (`flows.json`, `settings.js`) terminates `ws://` only (TLS requires an external reverse proxy) and relies on first-frame `auth` JSON rather than HTTP upgrade headers or query-string `?key=` rejection.
4. **Python Bridge (`hardware/src/`) Limitations:** [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py) `HardwareWsServer` does not send `heartbeat_ack` or WS `Ping` frames (triggering ESP32 `30 s` `RX_IDLE_TIMEOUT` when idle), and [protocol_codec.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/protocol_codec.py#L167-L174) `decode_eeg_payload` does not filter `NaN`/`Infinity`. (DEP-4C did not modify `hardware/src/`.)
5. **Client Demo Simulator Label & Legacy Fallback:** Browser-local demo simulation in [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1302) emits local string `'STROKE_RISK'` in client-only demo mode (`#L341` handles both `STROKE_ALERT` and `STROKE_RISK`). All real backend/simulator/firmware flows use `'STROKE_ALERT'`.
6. **Pre-existing Working-Tree Baseline:** This repository contains pre-existing local modifications outside DEP-4C (`git status --short` had `147` entries at preflight); DEP-4C preserved `git diff --cached` empty (`0` staged files) and backed up all 14 touched pre-existing targets externally prior to editing.

---

## 4. Physical Hardware, CAD & Clinical Provenance Gaps (Class C)

- **Zero Hardware Design Sources in Repo:** `0` `.kicad_sch`, `0` `.kicad_pcb`, `0` Gerber, `0` BOM, and `0` STEP/STL CAD files exist in `D:\Antigravity\Neurolink_V1.1` ([dep4a_hardware.json](file:///C:/Users/kissk/.gemini/antigravity/brain/41533415-5fc8-44c8-b2ca-bd6b9535971e/scratch/dep4a_hardware.json#L13-L22), [HARDWARE_DESIGN_REVISION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/Paper/revised_manuscript/HARDWARE_DESIGN_REVISION_REPORT.md#L65-L75)).
- **Absent TinyML Training Provenance:** `stroke_glasses_esp32.h` embeds static `PROGMEM` Random Forest & Logistic Regression weights, but the training dataset, class balance, and cross-validation scripts are absent from `hardware/`.
- **Unverified Electrical & Medical Safety Specs:** `GPIO36` VBUS divider clamping (`<= 3.3 V`), `50 Hz` CMRR, electrode contact impedance, and **IEC 60601-1 Type BF** (`< 10 uA` DC patient leakage) remain **`[TBD — Pending Physical Measurement]`**.
