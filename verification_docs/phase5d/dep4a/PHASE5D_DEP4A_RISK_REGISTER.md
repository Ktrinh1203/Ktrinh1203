# Phase 5D-DEP-4A: Unified Hardware, Firmware & Cross-Layer Risk Register

> **Audit Mode:** Strictly Read-Only (`ZERO source files modified`, `NO hardware flashed or modified`)  
> **Gate Verdict:** **`NOT READY`**  
> **Baseline:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` | Staged: `0` | `(git status --short).Count = 147` | `DEP-3`: **`28/28`** (`HASH_MISMATCHES=0`) | `F-001`: intact ([state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88)) | `PG_PROC=0` | `LISTEN_COUNT=0` | `postmaster.pid=False` | `STATE_STORE_BACKEND` unset.

---

## 1. Risk Summary by Severity & Blocking Scope

| Severity | Count | Compilation (`DEP-4B`) | Physical HIL (`DEP-4C`) | Production |
| :--- | :---: | :---: | :---: | :---: |
| **`CRITICAL`** | **4** | — | 3 | 4 |
| **`HIGH`** | **14** (incl. `BLK-COMPILE-01`) | 3 | 11 | 14 |
| **`MEDIUM`** | **13** | 1 | 6 | 12 |
| **`LOW`** | **6** | — | 2 | 6 |
| **`INFORMATIONAL`** | **5** | — | 2 | 2 |

*(Note: `INFO-03` has `None` blocking scope — safety guard working; `INFO-01`/`INFO-02` are scoped to `PHYSICAL HIL`, and `INFO-04`/`INFO-05` are scoped to `PRODUCTION`.)*

---

## 2. CRITICAL Findings (4)

### `CRIT-01` — Plaintext `ws://` Only (`WiFiClient` Has Zero `wss://` TLS Capability)
- **Severity:** `CRITICAL`
- **Blocking Scope:** `PRODUCTION`
- **Location:** [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L4), [L397](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L397), [L670-L686](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L670-L686); [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1251-L1256)
- **Evidence:** Firmware uses plaintext `WiFiClient client_` rather than `WiFiClientSecure`. Meanwhile, the React client generates `wss://` preview URLs when served over HTTPS.
- **Impact:** `x-device-key`, `auth` JSON credentials, remote commands, and raw EEG waveforms are transmitted unencrypted over Wi-Fi, and firmware cannot connect to TLS-terminated `wss://` production servers.
- **Recommended Remediation:** Add `WiFiClientSecure` transport option with root CA / certificate verification in `wifi_ws_link.h` (conditional on port `443` or explicit TLS flag) while retaining `ws://` only for isolated local benchtop HIL.

### `CRIT-02` — `WIFI_SET` CLI Preview Omits Auth Credentials & Injects `?deviceCode=`
- **Severity:** `CRITICAL`
- **Blocking Scope:** `PHYSICAL HIL` / `PRODUCTION`
- **Location:** [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1160); [hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L534-L547); [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1169-L1213); [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L190-L192), [L657](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L657)
- **Evidence:** Express and React `WIFI_SET` CLI command previews omit `|<device_code>|<device_key>` and append `?deviceCode=` to the WS path, whereas firmware NVS requires all 7 pipe-delimited fields and fails with `AUTH_NOT_CONFIGURED` without `device_code` and `device_key`.
- **Impact:** Users provisioning an ESP32 from the web UI or backend preview cannot authenticate over WebSocket.
- **Recommended Remediation:** Update both Express `devices.service.ts` and Client `hardwareUtils.ts` CLI previews to emit `WIFI_SET <ssid>|<pass>|<host>|<port>|<path>|<device_code>|<device_key>` without `?deviceCode=`.

### `CRIT-03` — Sampling Rate Ping-Pong (`2000 <-> 500 SPS`) Corrupts Client DSP Notch Filter
- **Severity:** `CRITICAL`
- **Blocking Scope:** `PHYSICAL HIL` / `PRODUCTION`
- **Location:** [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L574-L576), [L615](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L615), [L1522-L1523](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1522-L1523); [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L357); [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70); [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L623), [L786](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L786); [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1302), [L2154](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L2154)
- **Evidence:** At `RATE 1000/2000/4000`, firmware telemetry reports raw `rate_sps` (e.g., `2000`) and raw DRDY `sps`, while `wifi_ws_link.h` decimates the WS stream to `<= 500 SPS`. Express `ingestTelemetry` sets `device.sampleRateSps = 2000` while Node-RED `/ingest/samples` overwrites it to `500`. `OscilloscopeCanvas` computes its `50 Hz` notch and `0.5 Hz` HPF from `selectedDevice.sampleRateSps`.
- **Impact:** Every telemetry/sample cycle flips `sampleRateSps`, mistuning the `50 Hz` mains notch (e.g., to `12.5 Hz` when `2000` is read for a `500 SPS` stream) and distorting EEG visualizations.
- **Recommended Remediation:** Separate `adcRateSps` (hardware/SD rate) from `streamRateSps` (effective WS rate `<= 500`) across firmware telemetry, Node-RED, Express, and Client `OscilloscopeCanvas`.

### `CRIT-04` — Firmware Ignores `session_replaced` & Close Code `4001` (Infinite Reconnect Storm)
- **Severity:** `CRITICAL`
- **Blocking Scope:** `PHYSICAL HIL` / `PRODUCTION`
- **Location:** [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L721-L795), [L878-L883](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L878-L883); [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1200); [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L657-L662)
- **Evidence:** Node-RED sends `type: 'session_replaced'` JSON and Express closes the old socket with WS close code `4001 SESSION_REPLACED`. Firmware handles neither signal and unconditionally enters `WLINK_BACKOFF`, reconnecting every `3–10s`. Similarly, `auth_result ok:false` retries every `10s` indefinitely.
- **Impact:** Two devices or duplicate sessions sharing credentials enter an infinite `3–10s` reconnect ping-pong loop, thrashing sessions and logs.
- **Recommended Remediation:** Handle `type: 'session_replaced'`, WS close `4001`, and permanent auth rejections (`auth_result ok:false`) in `wifi_ws_link.h` by halting automatic reconnect (or applying long exponential backoff / latching `WLINK_AUTH_ERROR` / `WLINK_REPLACED` state until explicit user action).

---

## 3. HIGH Findings (14, Including Compile Blocker)

### `BLK-COMPILE-01` — Compilation Blocked by Missing `Adafruit GFX Library` & `NimBLE-Arduino` 2.x (Un-PATH'd `arduino-cli 1.5.1`)
- **Severity:** `HIGH`
- **Blocking Scope:** `COMPILATION` / `PHYSICAL HIL` / `PRODUCTION`
- **Location:** [st7735s_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L5); [ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L4)
- **Evidence:** Toolchain discovery confirmed un-PATH'd `arduino-cli.exe 1.5.1`, `esp32:esp32 3.3.12` (`xtensa-esp32-elf-gcc 14.2.0`, `esptool 5.3.1`), but only `PubSubClient 2.8` is installed in `C:\Arduino\libraries\`. Empirical `arduino-cli compile --preprocess --fqbn esp32:esp32:esp32` failed with exit code `1`: `st7735s_drv.h:5:10: fatal error: Adafruit_GFX.h: No such file or directory`. `NimBLEDevice.h` (`NimBLE-Arduino` 2.x API) is also absent.
- **Impact:** Firmware cannot preprocess or compile in `DEP-4B` until both libraries are installed.
- **Recommended Remediation:** Install `Adafruit GFX Library` and pinned `NimBLE-Arduino` (`2.x`, matching `NimBLEConnInfo&` callbacks) using the full path to `arduino-cli.exe`, and invoke `arduino-cli` explicitly in `DEP-4B`.

### `HIGH-01` — Unpinned Build Manifest & Probable Flash Partition Overflow (`84%` Pre-BLE + `NimBLE`)
- **Severity:** `HIGH`
- **Blocking Scope:** `COMPILATION` / `PHYSICAL HIL` / `PRODUCTION`
- **Location:** [PROJECT_CONTEXT.md](file:///D:/Antigravity/Neurolink_V1.1/hardware/docs/PROJECT_CONTEXT.md#L6); [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L13); [ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L4)
- **Evidence:** Zero `platformio.ini`, `sketch.json`, `partitions.csv`, or `sdkconfig` files exist in the repo. Pre-BLE build already used `1,106,607 / 1,310,720 B` (`84%`) Flash on default `esp32:esp32:esp32`.
- **Impact:** Adding `NimBLE-Arduino` (~`180–250 KB`) risks overflowing the default `1.25 MB` OTA app partition during `DEP-4B` linking, and unpinned library versions risk breaking `NimBLE 2.x` API calls (`NimBLEConnInfo&`, `setPower(3)`, `enableScanResponse(true)`).
- **Recommended Remediation:** Add a version-pinned `sketch.json` / `platformio.ini` and custom `partitions.csv` (e.g., `huge_app.csv` or enlarged `app0`) if compiled binary exceeds `1,310,720 B`.

### `HIGH-02` — C++11/14 `static constexpr` ODR-Use Linkage & C99 Compound Literal Portability
- **Severity:** `HIGH`
- **Blocking Scope:** `COMPILATION` / `PHYSICAL HIL` / `PRODUCTION`
- **Location:** [st7735s_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L25), [L59-L73](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L59-L73), [L104](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L104), [L131](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L131); [tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L178)
- **Evidence:** `St7735sDriver::PRESETS[4]` is ODR-used by reference (`const PanelPreset &p = PRESETS[preset_idx_]`) without an out-of-class definition (fails `-std=gnu++11` / Arduino ESP32 core 2.x; also triggers GNU C99 compound literal `(const uint8_t[]){...}` warnings/errors under stricter flags).
- **Impact:** Linker `undefined reference` risk depending on C++ standard flag, and non-portable C++ extensions.
- **Recommended Remediation:** Replace GNU compound literals with `static const uint8_t` arrays and make `PRESETS` `inline constexpr` (C++17+) or provide out-of-class definitions / value lookup helper.

### `HIGH-03` — Internal Channel Montage Conflict (`glasses` TinyML vs `neurolink6` TFT/Web)
- **Severity:** `HIGH`
- **Blocking Scope:** `PHYSICAL HIL` / `PRODUCTION`
- **Location:** [tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L10), [L175-L178](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L175-L178); [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L970); [protocol_codec.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/protocol_codec.py#L20-L24); [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70); [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L51)
- **Evidence:** `tinyml_stroke_edge.h` assumes physical `CH1..CH8 = [FP1,FP2,F3,F4,F7,F8,T3,T4]` (`glasses`), whereas `.ino` TFT, Node-RED, Express, and Client assume `[F3,F4,C3,C4,O1,O2,T3,T4]` (`neurolink6`).
- **Impact:** Either on-chip TinyML stroke triage evaluates wrong anatomical hemispheres/electrodes, or clinical TFT/Web exports mislabel channels.
- **Recommended Remediation:** Standardize physical harness montage and introduce an explicit runtime/compile-time montage mapping selector shared between TinyML, TFT UI, and Web/Bridge metadata.

### `HIGH-04` — 197-Byte EEG Binary Frame Lacks Payload CRC, Sequence Counter, Marker & Status/LOFF
- **Severity:** `HIGH`
- **Blocking Scope:** `PRODUCTION`
- **Location:** [pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h#L50-L57); [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L367-L374); [ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L198-L206); [protocol_codec.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/protocol_codec.py#L71-L77)
- **Evidence:** Header byte `0xD3` is a constant (`0xC2 ^ 0x11`). The `192 B` float32 payload has no CRC/checksum, no packet sequence number, and strips hardware markers and `status24` LOFF flags.
- **Impact:** Bit-flips over UART (`921600 bps`), BLE, or Wi-Fi and dropped packets cannot be detected, and live streams lose hardware marker/lead-off synchronization.
- **Recommended Remediation:** Introduce a versioned v2 binary frame (e.g., `addr=0x12`) carrying `seq(u32)`, payload `CRC-16/32`, and optional `loff`/`marker` summary while keeping `0x11` fallback during migration.

### `HIGH-05` — Express `decodeEsp32BinaryFrames` Lacks Cross-Frame Resync & Masks `NaN`/`Inf` as `0`
- **Severity:** `HIGH`
- **Blocking Scope:** `PRODUCTION`
- **Location:** [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L379-L407), [L969-L985](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L969-L985); [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70)
- **Evidence:** Express `WS_DIRECT` parses each incoming WS binary buffer independently without a per-socket remainder buffer (unlike Node-RED `gwRxBySession`) and coerces non-finite `float32` values to `0` instead of rejecting/resyncing.
- **Impact:** Fragmented WS binary messages cause silent frame loss, and corrupted float payloads inject zero-spikes into EEG signals.
- **Recommended Remediation:** Add a bounded per-connection remainder buffer (`<= 3940 B`) with `0xA5 C2 11 D3 ... 0x5A` resync and reject frames containing `NaN`/`Inf` identically to Node-RED.

### `HIGH-06` — Absent Hardware Schematics/KiCad/BOM/CAD & Unverified V3 Physical Bring-Up
- **Severity:** `HIGH`
- **Blocking Scope:** `PHYSICAL HIL` / `PRODUCTION`
- **Location:** [last_hw_report.json](file:///D:/Antigravity/Neurolink_V1.1/hardware/docs/last_hw_report.json#L3); [HARDWARE_DESIGN_REVISION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/Paper/revised_manuscript/HARDWARE_DESIGN_REVISION_REPORT.md#L65-L75); [power_monitor.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/power_monitor.h#L70)
- **Evidence:** `0` `.kicad_sch`, `.kicad_pcb`, Gerber, BOM, or STEP/STL files exist in the repository; `last_hw_report.json` is from v2 (`esp32_ads1299_holter_v2`) prior to v3 BLE/TinyML/Wi-Fi WS/PowerMonitor additions.
- **Impact:** Cannot verify hardware safety against schematics (e.g., `GPIO36` VBUS divider <= `3.3 V`, `CLKSEL` strapping, analog protection, IEC 60601-1 Type BF isolation).
- **Recommended Remediation:** Perform visual/multimeter inspection of `GPIO36` VBUS divider & `ADS1299` strapping prior to `DEP-4C` power-on, archive KiCad/BOM sources, and run full v3 HIL POST.

### `HIGH-07` — Firmware WS RX Parser `1 ms` `readBytes` Timeout & Missing RFC 6455 Fragmentation/Close
- **Severity:** `HIGH`
- **Blocking Scope:** `PHYSICAL HIL` / `PRODUCTION`
- **Location:** [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L35), [L669](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L669), [L810-L901](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L810-L901)
- **Evidence:** `client_.setTimeout(1)` gives `client_.readBytes(..., len)` only `1 ms` to finish receiving remaining bytes of a WS frame; partial TCP segment arrival immediately triggers `client_.stop(); state_ = WLINK_BACKOFF`. Also ignores `FIN` bit / continuation opcode `0x00`, fails to reply to `0x08` Close frames, and drops connections if payload `> 512 B`.
- **Impact:** Spurious disconnects under normal Wi-Fi latency or larger JSON server messages.
- **Recommended Remediation:** Implement a non-blocking stateful WS RX frame accumulator (`rx_buf_`) with incremental reads, `FIN`/continuation support, and RFC 6455 Close echo (`0x88`).

### `HIGH-08` — `WIFI_SET` `384 B` Serial Line Buffer Truncates Worst-Case Credentials
- **Severity:** `HIGH`
- **Blocking Scope:** `PHYSICAL HIL` / `PRODUCTION`
- **Location:** [pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h#L20), [L141-L160](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h#L141-L160); [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1169)
- **Evidence:** `MAX_ASCII_LINE_LEN = 384` fails with `SERIAL_LINE_TOO_LONG` when SSID (`<=32`) + PASS (`<=63`) + host (`<=64+`) + port (`5`) + path (`<=64`) + `device_code` (`<=40`) + `device_key` (`<=128`) + intervals exceed `384 B` (worst case `> 420 B`).
- **Impact:** Valid long Wi-Fi credentials or 128-char device keys fail serial provisioning.
- **Recommended Remediation:** Increase `MAX_ASCII_LINE_LEN` in `pc_bridge.h` to `>= 512` (or `640`) bytes.

### `HIGH-09` — BLE GATT `String pending_cmd_` Cross-Core Data Race & `500 B` Telemetry Truncation
- **Severity:** `HIGH`
- **Blocking Scope:** `PHYSICAL HIL` / `PRODUCTION`
- **Location:** [ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L115-L120), [L187](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L187), [L222-L226](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L222-L226), [L295](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L295)
- **Evidence:** `CmdCallbacks::onWrite` mutates Arduino `String pending_cmd_` from the NimBLE host task without synchronization while `poll()` reads and clears it on Core 0. Additionally, `sendJsonTelemetry` truncates payloads at `500 B`.
- **Impact:** Heap corruption / Guru Meditation crash under concurrent BLE writes, and invalid truncated JSON (`}` stripped) when telemetry exceeds `500 B`.
- **Recommended Remediation:** Guard `pending_cmd_` with a `portMUX_TYPE` spinlock or FreeRTOS queue (`xQueueCreate`) using fixed char buffers, and bound/paginate BLE telemetry JSON cleanly under MTU/500B.

### `HIGH-10` — Unbounded `ai_dar` (> `100`) Rejected by Express Zod Schema (`HTTP 400`)
- **Severity:** `HIGH`
- **Blocking Scope:** `PHYSICAL HIL` / `PRODUCTION`
- **Location:** [tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L322); [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L88)
- **Evidence:** Firmware `ai_dar` (`delta / (alpha + 1e-12f)`) can reach `~1e12` when alpha power is near zero, while Express `rawTelemetryFieldsSchema` enforces `ai_dar.max(100)`.
- **Impact:** Express rejects legitimate telemetry packets with `HTTP 400` whenever alpha power dips near zero (e.g., flat/artifact epochs or electrode settling).
- **Recommended Remediation:** Clamp `ai_dar` in `tinyml_stroke_edge.h` (or telemetry serializer) to `[0, 100]` or align Zod upper bound with documented clinical DAR range.

### `HIGH-11` — Client `actualSps <= 4000` Validation Rejects Jittered 4000 SPS Telemetry
- **Severity:** `HIGH`
- **Blocking Scope:** `PHYSICAL HIL` / `PRODUCTION`
- **Location:** [hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L101-L102); [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L63-L68); [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1270-L1275), [L1860](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1860)
- **Evidence:** Express allows `actualSps <= 16000`, whereas client `validateTelemetryPayload` rejects `actualSps > 4000`.
- **Impact:** At `4000 SPS` mode, normal ADS1299 internal oscillator jitter (e.g., `4001.5 SPS`) triggers the UI corruption banner and drops live telemetry display.
- **Recommended Remediation:** Align client `validateTelemetryPayload` upper limit with Express (`16000` or `4500+` tolerance).

### `HIGH-12` — `GatewayEpochTracker` Missing on `/ingest/telemetry` and `/ingest/samples`
- **Severity:** `HIGH`
- **Blocking Scope:** `PRODUCTION`
- **Location:** [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L540), [L744](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L744), [L1381](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1381), [L1433](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1433); [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70)
- **Evidence:** `GatewayEpochTracker` guards `/ingest/heartbeat` and `/ingest/command-ack`, but neither Node-RED nor Express checks `gatewayBootId`/`sessionSeq` on `/ingest/telemetry` or `/ingest/samples`.
- **Impact:** Delayed or reordered HTTP telemetry/sample batches from a superseded session can revert an `OFFLINE` device back to `STREAMING`/`ONLINE`.
- **Recommended Remediation:** Attach `gatewayBootId` and `sessionSeq` in Node-RED and enforce `GatewayEpochTracker` on both `/ingest/telemetry` and `/ingest/samples`.

### `HIGH-13` — Express `IDEMPOTENT_COMMANDS` All Return `UNKNOWN_COMMAND` on ESP32 Firmware
- **Severity:** `HIGH`
- **Blocking Scope:** `PHYSICAL HIL` / `PRODUCTION`
- **Location:** [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L8-L15); [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1089-L1312); [pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h#L240-L300); [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L573-L576)
- **Evidence:** Express defines `IDEMPOTENT_COMMANDS` as `{STATUS, PING, HEARTBEAT, LED_ON, LED_OFF, INFO}` — none of which exist in firmware (`I`, `AI`, `PWR`, `SD_LIST`, `WIFI_STATUS`, `BLE_STATUS`, `POWER_STATUS`), while firmware's 8-slot dedup ring actually deduplicates any identical `commandId`+`command` pair.
- **Impact:** Backend idempotent probe/status commands fail with `UNKNOWN_COMMAND`, and real firmware diagnostic commands lack idempotency recognition on the server.
- **Recommended Remediation:** Align `IDEMPOTENT_COMMANDS` (and firmware command aliases) across `device-protocol.ts` and `esp32_ads1299_bringup.ino`.

---

## 4. MEDIUM Findings (13)

| ID | File:Line | Evidence & Impact | Remediation | Blocking Scope |
| :--- | :--- | :--- | :--- | :--- |
| **`MED-01`** | [power_monitor.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/power_monitor.h#L74-L86) | Dead LiPo (`< 2.50 V`, `avg_adc_mv < 1250`) fails `valid_divider`, reporting `usb_only=true`, `bat_pct=100`, `low_bat=false`, `crit_bat=false`, bypassing SD flush protection. | Add explicit `< 2.50 V` fault check when VBUS is absent or VBAT drops from a prior valid state. | `PHYSICAL HIL` / `PRODUCTION` |
| **`MED-02`** | [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L102-L104), [L273-L274](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L273-L274), [L715-L915](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L715-L915), [L1028-L1030](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1028-L1030) | `applyRuntimeSettings()` forces `inputMode = ADS_IN_EEG_SRB1` (silencing `M1/M2/M3/0x10` mode changes), and `NUM_UI_PAGES = 3` disables Pages 4–6 (`LOFF`, `Config`, `AI Triage`) & `handleMenuNavigation()` vs README 6-page claim. | Honor requested `inputMode` in `applyRuntimeSettings()` and restore/document active HMI page count. | `PHYSICAL HIL` / `PRODUCTION` |
| **`MED-03`** | [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L65); [README.md](file:///D:/Antigravity/Neurolink_V1.1/hardware/README.md#L6); [tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L247-L248) | `SampleRingBuffer<128>` (`32 ms` @ `4000 SPS`) vs documented `<256>`; LOFF defaults OFF and uses single-sample un-debounced `status24` in Edge AI. | Increase ring buffer to `256` if DRAM allows and add multi-sample LOFF hysteresis/debounce. | `PHYSICAL HIL` / `PRODUCTION` |
| **`MED-04`** | [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L477-L489); [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L678-L685); [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L35-L38) | Express `WS_REQUIRE_ORIGIN=true` blocks firmware direct WS (`403 WS_ORIGIN_REQUIRED`); Node-RED cannot enforce upgrade header or `?key=` checks. | Exempt authenticated hardware WS upgrades from browser `Origin` checks (or send configured `Origin` on firmware). | `PRODUCTION` |
| **`MED-05`** | [power_monitor.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/power_monitor.h#L76-L80); [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L233-L265); [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1713-L1715) | `usb_only: true` (`vbat_mv: 0, bat_pct: 100`) is omitted from `HardwareDevice`, causing UI to render `100% (0mV)`. | Forward `usbOnly` in `HardwareDevice` and display `USB Power` badge when `usbOnly === true`. | `PRODUCTION` |
| **`MED-06`** | [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L515-L516), [L570](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L570), [L582](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L582); [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L58-L94); [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L292) | WS telemetry omits `loff_n`; Express Zod strips `ble_id`, `ble_mode`, `ble_burst`, `low_power`; `fn-eval-alerts` checks snake_case keys only. | Emit `loff_n` in WS telemetry and add optional BLE/power fields to Express Zod schema. | `PRODUCTION` |
| **`MED-07`** | [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L944-L948); [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L335-L345) | `HardwareWsServer` never sends `heartbeat_ack` or WS `Ping`, causing ESP32 `rx_idle_timeout_ms_` (`30s`) to drop/reconnect every 30s when idle. | Send RFC 6455 `heartbeat_ack` JSON and/or WS `Ping` frames in `HardwareWsServer`. | `PHYSICAL HIL` / `PRODUCTION` |
| **`MED-08`** | [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L75-L85); [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L137); [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1364) | Firmware clamps `heartbeat_ms_` (`1–60s`) & `rx_idle_timeout_ms_` (`3–300s`) independently without `>= 2*hb` floor; Node-RED `fn-ws-status` marks offline only when `clientCount === 0`. | Enforce `rx_idle_timeout_ms >= 2 * heartbeat_ms` in firmware and per-device disconnect tracking in Node-RED. | `PRODUCTION` |
| **`MED-09`** | [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L40), [L159](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L159), [L166](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L166); [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L389-L392), [L592-L595](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L592-L595), [L634-L639](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L634-L639) | Firmware silently truncates `commandId` (`64` vs `120/128`), `command` (`47` vs `120/128`), `detail` (`63` vs `500`); `commandId > 64` breaks ACK matching (`UNKNOWN_COMMAND_ID`). | Expand firmware `commandId` buffer to `>= 128 B` and `command` to `>= 128 B`, or enforce `<= 64` on server. | `PHYSICAL HIL` / `PRODUCTION` |
| **`MED-10`** | [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L974-L979), [L991-L1163](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L991-L1163); [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L725), [L1994-L1997](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1994-L1997) | Express `WS_DIRECT` ignores firmware `type: 'disconnect'` JSON and omits `sampleRateSps` on `ingestSamples`; Client Add Device omits `2000/4000` Hz and defaults `PGA=24` vs firmware `12`. | Handle `disconnect` JSON + effective rate in `WS_DIRECT`; align Add Device rates & default PGA (`12`). | `PRODUCTION` |
| **`MED-11`** | [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L286), [L461-L571](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L461-L571) | Manual JSON parser does not decode `\uXXXX` escapes, `extractJsonBoolField` accepts prefix `true_abc`, and char-by-char `String` append fragments heap. | Add delimiter boundary check in bool parser, pre-reserve `String` buffers, or adopt `ArduinoJson`. | `PRODUCTION` |
| **`MED-12`** | [st7735s_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L153); [tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L223-L224); [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1530) | `St7735sDriver::flush()` allocates `4096 B` and `TinyMlStrokeEdge::evaluateNow()` allocates `2048 B` on `loopTask`'s `8 KB` stack. | Move `chunk` and FFT buffers to static/class storage (`3072 B`+ stack headroom saved). | `PHYSICAL HIL` / `PRODUCTION` |
| **`MED-13`** | [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1-L13); [PHASE5D_DEP4A_TOOLCHAIN_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep4a/PHASE5D_DEP4A_TOOLCHAIN_REPORT.md#L17-L20), [L51-L57](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep4a/PHASE5D_DEP4A_TOOLCHAIN_REPORT.md#L51-L57) | Compilation depends on un-PATH'd `arduino-cli` (`C:\Users\...\arduino-cli.exe`); `.ino` lacks explicit build script or `compile_commands`. | Add reproducible build helper / `sketch.json` referencing required core & pinned libs. | `COMPILATION` |

---

## 5. LOW Findings (6)

| ID | File:Line | Evidence & Impact | Remediation | Blocking Scope |
| :--- | :--- | :--- | :--- | :--- |
| **`LOW-01`** | [ads1299_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ads1299_drv.h#L321); [st7735s_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L116-L121) | LSB denominator uses `8388607.0f` (`2^23-1`) instead of `8388608.0f` (`0.12 ppm` diff); ST7735S backlight is hardwired to `3.3 V` (full LED draw during sleep). | Use `8388608.0f` (`2^23`) per ADS1299 datasheet; gate backlight via GPIO/MOSFET in next PCB rev. | `PRODUCTION` |
| **`LOW-02`** | [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L498) | `extractWsDeviceApiKey` bans `?key=` and `?apiKey=` but omits `?token=` (unlike firmware & bridge). | Add `token` to query-secret rejection list in `hardware.ws.ts`. | `PRODUCTION` |
| **`LOW-03`** | [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1293); [types.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/types.ts#L949-L978); [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L259), [L298](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L298) | Client simulator fallback emits `STROKE_RISK` instead of `STROKE_ALERT`; `HardwareDeviceItem` TS interface omits `actualSps` returned by `serializeDevice`. | Align simulator enum (`STROKE_ALERT`) and add `actualSps?: number \| null` to `HardwareDeviceItem`. | `PRODUCTION` |
| **`LOW-04`** | [ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L239); [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L112-L114); [hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L15-L17) | Device identity splits between NVS `deviceCode` (Wi-Fi WS) and EfuseMAC `NL-XXXXXX` (`ble_id`); Express `isValidDeviceCode` omits `.trim()`. | Trim in `isValidDeviceCode` and map `ble_id` as secondary device attribute. | `PRODUCTION` |
| **`LOW-05`** | [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L111), [L413](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L413); [protocol_codec.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/protocol_codec.py#L50); [pc_eeg_studio.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/pc_eeg_studio.py#L171), [L311](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/pc_eeg_studio.py#L311) | Hardcoded default host `192.168.1.100` across firmware NVS fallback and Python host CLI. | Require explicit `--host` or surface unconfigured host clearly during `WIFI_SET`. | `PHYSICAL HIL` / `PRODUCTION` |
| **`LOW-06`** | [ads1299_isr.cpp](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ads1299_isr.cpp#L8-L18) | DRDY ISR is `IRAM_ATTR`-safe and uses `vTaskNotifyGiveFromISR`, though `CLKSEL` GPIO wiring is not software-verified (assumed tied HIGH). | Verify `CLKSEL` tie-off during `DEP-4C` bring-up (`ID=0x3E` + `drdy_boot_hz`). | `PHYSICAL HIL` / `PRODUCTION` |

---

## 6. INFORMATIONAL Findings (5)

| ID | File:Line | Observation & Impact | Blocking Scope |
| :--- | :--- | :--- | :--- |
| **`INFO-01`** | [pins_config.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pins_config.h#L10), [L27](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pins_config.h#L27) | Clone DevKitC silkscreen mislabels `GPIO33` as `G23`; `GPIO34` is used for `ADS1299` `MISO` to avoid `GPIO12` boot-strapping flash-voltage conflict. | `PHYSICAL HIL` (verify wiring) |
| **`INFO-02`** | [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1351-L1354) | `VSPI_SCK` (`GPIO18`) and `VSPI_MOSI` (`GPIO23`) configured to `GPIO_DRIVE_CAP_1` per SPICE signal-integrity damping for `178.95 mm` traces. | `PHYSICAL HIL` (verify SPI waves) |
| **`INFO-03`** | [protocol_codec.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/protocol_codec.py#L14) | `COM10` (`COM10`, `com10`, `\\.\COM10`) is hard-blocked with `PermissionError` across all Python serial tools; `COM3/4/7/8/9/10` on this host are Microsoft Bluetooth `BTHENUM` links. | None (safety guard working) |
| **`INFO-04`** | [stroke_glasses_esp32.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/stroke_glasses_esp32.h#L1-L145) | TinyML RF (`16` trees) & LR (`98` weights) PROGMEM header claims AUROC `0.9508` / `0.9173`, but training dataset, class balance, and CV scripts are absent from `hardware/`. | `PRODUCTION` (clinical provenance) |
| **`INFO-05`** | [HARDWARE_DESIGN_REVISION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/Paper/revised_manuscript/HARDWARE_DESIGN_REVISION_REPORT.md#L65-L75) | `50 Hz` CMRR, electrode contact impedance, and IEC 60601-1 Type BF (`< 10 uA` DC patient leakage) remain unverified `[TBD]`. | `PRODUCTION` (regulatory/safety) |

---

## 7. Read-Only & Safety Attestation

- **ZERO source files modified**; **NO hardware flashed or opened**.
