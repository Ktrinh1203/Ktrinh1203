# Phase 5D DEP-4A — Firmware & Cross-Layer Contract Audit

- **Audit Phase:** `PHASE5D-DEP-4A` (Auditor B — Firmware Static Analysis & Cross-Layer Contract Matrix)
- **Audit Date (UTC):** `2026-12-27T10:45:00Z`
- **Audit Mode:** Strictly `READ_ONLY` (zero source files modified; zero hardware flashed/opened)
- **Scope:** [esp32_ads1299_bringup/](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino), [hardware/src/](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py), [node_red/](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json), [server/src/modules/devices/](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts), [client/src/features/eeg/](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx)
- **Final Gate:** **`NOT READY`** *(compilation currently blocked by 2 missing libraries; physical HIL & production blocked by 4 CRITICAL + HIGH contract/hardware findings)*

---

## 1. Baseline & Cross-Auditor Reconciliation Note

- **Git & Safety State:** `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c`, `staged=0`, `(git status --short).Count=147`, `DEP-3` manifest `28/28` (`HASH_MISMATCHES=0`), `F-001` intact at [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88), `PG_PROC=0`, `LISTEN_COUNT=0`, `postmaster.pid=False`, `STATE_STORE_BACKEND` unset.
- **Cross-Auditor Toolchain Reconciliation:** While `pio`, `arduino-cli`, `idf.py`, `gcc`, `g++`, `clang`, `esptool`, and `docker` are **missing from `PATH`**, Auditor C confirmed an **un-PATH'd Arduino IDE toolchain is installed** (`arduino-cli.exe` `v1.5.1` + `esp32:esp32 3.3.12` + `xtensa-esp32-elf-gcc 14.2.0` + `esptool 5.3.1` + `openocd-esp32 v0.12.0`). Empirical `arduino-cli compile --preprocess` failed with exit code `1` specifically due to **2 missing third-party libraries**: `Adafruit GFX Library` (`<Adafruit_GFX.h>`) and `NimBLE-Arduino` (`<NimBLEDevice.h>`, 2.x API). See [PHASE5D_DEP4A_TOOLCHAIN_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep4a/PHASE5D_DEP4A_TOOLCHAIN_REPORT.md) for full details.

---

## 2. Firmware Module & Compile-Dependency Graph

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
    'nodeSpacing': 40,
    'rankSpacing': 60
  }
}}%%
flowchart LR
  subgraph ENTRY["Sketch & ISR"]
    INO["esp32_ads1299_bringup.ino<br/>(Main Sketch, 1541 L)"]
    ISR["ads1299_isr.cpp<br/>(IRAM_ATTR DRDY ISR)"]
  end

  subgraph LOCAL["Local Firmware Headers (10)"]
    PINS["pins_config.h"]
    ADS["ads1299_drv.h"]
    SDH["sd_holter.h"]
    PCB["pc_bridge.h"]
    PWR["power_monitor.h"]
    TML["tinyml_stroke_edge.h<br/>+ stroke_glasses_esp32.h"]
    TFT["st7735s_drv.h"]
    WIFI["wifi_ws_link.h"]
    BLE["ble_gatt_link.h"]
  end

  subgraph CORE["ESP32 Core 3.3.12 & Stdlib (INSTALLED)"]
    CORELIBS["Arduino.h, SPI.h, Preferences.h<br/>driver/gpio.h, FS.h, SD.h<br/>WiFi.h, math.h, pgmspace.h"]
  end

  subgraph MISSING["Unpinned 3rd-Party Blockers (NOT INSTALLED)"]
    GFX["Adafruit GFX Library<br/>&lt;Adafruit_GFX.h&gt;<br/>BLOCKER: preprocess exit 1"]
    NIM["NimBLE-Arduino (2.x API)<br/>&lt;NimBLEDevice.h&gt;<br/>BLOCKER: NimBLEConnInfo&amp;"]
  end

  INO --> PINS
  INO --> ADS
  INO --> SDH
  INO --> PCB
  INO --> PWR
  INO --> TML
  INO --> TFT
  INO --> WIFI
  INO --> BLE
  ISR --> PINS

  ADS --> CORELIBS
  SDH --> CORELIBS
  WIFI --> CORELIBS
  INO --> CORELIBS
  TFT -. "MISSING" .-> GFX
  BLE -. "MISSING" .-> NIM
```

---

## 3. Build Manifest & Dependency Inventory

| Artifact / Dependency | Status | Details & Evidence |
| :--- | :---: | :--- |
| `platformio.ini`, `sketch.json`, `Makefile`, `CMakeLists.txt`, `partitions.csv`, `sdkconfig*`, `libraries/` | **ABSENT** | No reproducible firmware build manifest or partition table exists in repository. |
| [hardware/requirements.txt](file:///D:/Antigravity/Neurolink_V1.1/hardware/requirements.txt) | **PRESENT** | Python host tools only (`pyserial>=3.5`, `numpy>=1.24`, `scipy>=1.11`, `pytest>=8.0`). |
| [hardware/pyproject.toml](file:///D:/Antigravity/Neurolink_V1.1/hardware/pyproject.toml) | **PRESENT** | Python `ruff` + `pytest` configuration only. |
| ESP32 Core & Stdlib (`<Arduino.h>`, `<SPI.h>`, `<Preferences.h>`, `<driver/gpio.h>`, `<FS.h>`, `<SD.h>`, `<WiFi.h>`, `<math.h>`, `<pgmspace.h>`) | **INSTALLED** | Provided by un-PATH'd `esp32:esp32 3.3.12`. |
| `Adafruit GFX Library` (`<Adafruit_GFX.h>`) | **MISSING / UNPINNED** | Required at [st7735s_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L5) (`GFXcanvas16`). Causes `arduino-cli compile --preprocess` exit `1`. |
| `NimBLE-Arduino` (`<NimBLEDevice.h>`) | **MISSING / UNPINNED** | Required at [ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L4). Uses 2.x API (`NimBLEConnInfo&` at `#L212-L222`, `setPower(3)` at `#L250`, `enableScanResponse(true)` at `#L278`); fails on NimBLE 1.x. |

---

## 4. Static C++ Compile & Firmware Risks (`FW-01` – `FW-09`)

| ID | Severity | Finding | Technical Impact & Evidence |
| :--- | :---: | :--- | :--- |
| **FW-01** | **HIGH** | Unpinned build & probable Flash partition overflow with NimBLE-Arduino | Pre-BLE build consumed `1,106,607 / 1,310,720` B (`84%`) Flash on default `esp32:esp32:esp32` partition ([PROJECT_CONTEXT.md](file:///D:/Antigravity/Neurolink_V1.1/hardware/docs/PROJECT_CONTEXT.md#L6)). Adding NimBLE-Arduino (`~180–250 KB`) with no `partitions.csv` risks exceeding the `1.25 MB` OTA `app0` limit ([ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L4)). |
| **FW-02** | **HIGH** | C++11/14 `static constexpr` ODR-use linkage & C99 compound literal risks | `St7735sDriver::PRESETS[4]` is ODR-used by reference (`const PanelPreset &p = PRESETS[preset_idx_]`) without an out-of-class definition, risking undefined-reference linker failures on `-std=gnu++11`; also uses GNU C99 compound literals `(const uint8_t[]){...}` in C++ ([st7735s_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L25), [st7735s_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L59-L73), [st7735s_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L104), [tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L178)). |
| **FW-03** | **CRITICAL** | Plaintext `ws://` only — `WiFiClient` cannot perform `wss://` TLS | Uses plaintext `WiFiClient client_` rather than `WiFiClientSecure`; `x-device-key`, `auth` JSON credentials, commands, and EEG waveforms travel unencrypted and cannot reach TLS-terminated `wss://` servers ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L397), [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L670-L686)). |
| **FW-04** | **HIGH** | WS RX parser `1 ms` `readBytes` timeout, missing FIN/fragmentation & non-RFC6455 close | `client_.setTimeout(1)` grants only `1 ms` to read remaining TCP payload bytes; partial reads trigger `client_.stop()` + backoff. Ignores `FIN` bit and opcode `0x00` continuation frames, omits Close echo on `0x08`, and drops if payload `> 512 B` ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L669), [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L810-L901)). |
| **FW-05** | **HIGH** | `WIFI_SET` `384`-byte Serial line buffer truncates worst-case credentials | `MAX_ASCII_LINE_LEN = 384` overflows (`SERIAL_LINE_TOO_LONG`) when SSID (`<=32`) + PASS (`<=63`) + host (`<=64+`) + port (`5`) + path (`<=64`) + device_code (`<=40`) + device_key (`<=128`) + intervals exceed `384` bytes (worst-case `>420` B) ([pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h#L20), [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1169)). |
| **FW-06** | **HIGH** | BLE GATT `String pending_cmd_` cross-task data race & `500 B` JSON truncation | `CmdCallbacks::onWrite` writes Arduino `String pending_cmd_` from NimBLE host task without a mutex/critical section while `poll()` reads/clears it on Core 0. `sendJsonTelemetry` truncates at `500 B`, cutting closing JSON braces ([ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L115-L120), [ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L222-L226), [ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L295)). |
| **FW-07** | **MEDIUM** | Manual JSON parser edge cases & Arduino `String` heap fragmentation | `extractJsonStringField` does not decode `\uXXXX`; `extractJsonBoolField` accepts prefix matches like `true_abc`; char-by-char `hs_buf_` appends fragment heap ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L286), [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L461-L571)). |
| **FW-08** | **MEDIUM** | Heavy `loopTask` stack allocations (`4 KB` TFT + `2 KB` FFT) | `St7735sDriver::flush()` allocates `4096 B` on Arduino's `8 KB` `loopTask` stack; `evaluateNow()` allocates `2048 B` (`re[256] + im[256]`) ([st7735s_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L153), [tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L223-L224)). |
| **FW-09** | **LOW** | ISR verified safe, but RingBuffer (`128` vs `256`), HMI pages (`3` vs `6`) & IP defaults diverge | DRDY ISR properly uses `IRAM_ATTR`, `volatile`, and `vTaskNotifyGiveFromISR` ([ads1299_isr.cpp](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ads1299_isr.cpp#L8-L18)). However `.ino` allocates `128` slots (README claims `256`), sets `NUM_UI_PAGES=3`, and hardcodes `192.168.1.100` ([esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L65), [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L111)). |

---

## 5. Cross-Layer Contract Matrix (Firmware ↔ Bridge ↔ Node-RED ↔ Express ↔ Client)

### 5.1 Consolidated Cross-Layer Defect Summary

| Domain | Severity | Contract Mismatch | Evidence |
| :--- | :---: | :--- | :--- |
| **Device Auth** | **CRITICAL** | Client & Express `WIFI_SET` CLI preview omits `\|<device_code>\|<device_key>` and appends `?deviceCode=` to path, causing `AUTH_NOT_CONFIGURED` on firmware NVS provisioning. | [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1160), [hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L546), [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1169-L1213), [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L190-L192) |
| **Device Auth** | **CRITICAL** | Firmware `WiFiClient` has zero TLS (`wss://`) support, whereas Client previews `wss://` on HTTPS and production requires TLS. | [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L397), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1251-L1256) |
| **Sampling Rate** | **CRITICAL** | Sampling rate ping-pong & DSP notch corruption: at `1000`/`2000`/`4000` SPS, telemetry reports raw `rate_sps` (`2000`) while WS binary streams decimate to `500` SPS. `ingestTelemetry` sets `sampleRateSps=2000`, Node-RED `/ingest/samples` overwrites `500`, and UI `OscilloscopeCanvas` mistunes its `50 Hz` notch / `0.5 Hz` HPF whenever `sampleRateSps=2000`. | [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L574-L576), [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L357), [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70), [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L623), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1302) |
| **Reconnect** | **CRITICAL** | Firmware ignores `session_replaced` JSON (Node-RED) and WS close `4001` (Express), entering `WLINK_BACKOFF` and reconnecting every `3–10 s` in an infinite loop (`auth_result ok:false` also retries forever every `10 s`). | [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L721-L795), [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1200), [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L657-L662) |
| **Binary Framing** | **HIGH** | Express `decodeEsp32BinaryFrames` has no cross-WS-message remainder buffer (`gwRxBySession` equivalent), dropping split `197 B` frames, and coerces `NaN`/`Inf` to `0` instead of rejecting/resyncing. | [hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L379-L407), [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70) |
| **Binary Framing** | **HIGH** | `197 B` packet lacks payload CRC/checksum and packet sequence counter (`0xD3` is constant `0xC2^0x11`); silent payload bit-flips or frame drops are undetectable. | [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L367-L375), [protocol_codec.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/protocol_codec.py#L71-L77) |
| **Telemetry** | **HIGH** | `tinyml_stroke_edge.h` can emit `ai_dar > 100` (up to `~1e12` when alpha ~0), failing Express `rawTelemetryFieldsSchema` `ai_dar.max(100)` with HTTP `400`. | [tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L322), [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L88) |
| **Telemetry** | **HIGH** | Client `validateTelemetryPayload` caps `actualSps` at `4000` while Express allows `16000`; ADC jitter at `4000 SPS` (e.g., `4001.5`) triggers UI corruption banner and drops telemetry display. | [hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L101-L102), [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L63-L68), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1270-L1275) |
| **Heartbeat/Epoch** | **HIGH** | `GatewayEpochTracker` is enforced on `/ingest/heartbeat` and `/ingest/command-ack`, but NOT on `/ingest/telemetry` or `/ingest/samples` (nor does Node-RED attach `gatewayBootId`/`sessionSeq`), letting delayed packets flip `OFFLINE` back to `STREAMING`/`ONLINE`. | [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L540), [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L744), [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L70) |
| **Command ACK** | **HIGH** | Express `IDEMPOTENT_COMMANDS` (`STATUS, PING, HEARTBEAT, LED_ON, LED_OFF, INFO`) are all `UNKNOWN_COMMAND` on ESP32 (`I, AI, PWR, SD_LIST, WIFI_STATUS, BLE_STATUS, POWER_STATUS`), while firmware's 8-slot ring deduplicates any identical `commandId`+`command`. | [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L8-L15), [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1089-L1312) |

### 5.2 Medium & Low Cross-Layer Findings

- **MEDIUM — `WS_REQUIRE_ORIGIN=true` Blocks Direct Firmware WS:** Express rejects missing `Origin` (`403 WS_ORIGIN_REQUIRED`), whereas firmware sends no `Origin` header; Node-RED ignores upgrade headers and cannot enforce `?key=` ban ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L477-L489), [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L678-L685)).
- **MEDIUM — Internal Montage Conflict:** `tinyml_stroke_edge.h` uses `glasses` vs `.ino`/Node-RED/Express/Client `neurolink6` ([tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L10), [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L51)).
- **MEDIUM — `usb_only` UI Display Bug:** `usb_only=true, vbat_mv=0, bat_pct=100` is not forwarded to `HardwareDevice`; UI renders `100% (0mV)` ([power_monitor.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/power_monitor.h#L76-L80), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1713-L1715)).
- **MEDIUM — Stripped Telemetry Fields:** Firmware omits `loff_n` in WS telemetry; Express Zod strips `ble_id`, `ble_mode`, `ble_burst`, `low_power`; Node-RED `fn-eval-alerts` checks snake_case keys only ([esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L570-L582), [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L58-L94), [flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L292)).
- **MEDIUM — Python Bridge Idle Disconnects & Uncoupled Clamps:** `HardwareWsServer` in [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py#L944-L948) never emits `heartbeat_ack` or WS `Ping`, tripping ESP32 `30 s` `rx_idle_timeout_ms_` ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L335-L345)). Firmware clamps `heartbeat_ms_` (`1–60 s`) and `rx_idle_timeout_ms_` (`3–300 s`) independently of Express's `offlineTtlMs >= 2 * heartbeatIntervalMs`; Node-RED `fn-ws-status` waits for `clientCount === 0` ([flows.json](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1364)).
- **MEDIUM — Command Field Truncation & Missing `WS_DIRECT` Disconnect Notice:** Firmware truncates `commandId` to `64`, `command` to `47`, `detail` to `63` (Express/Node-RED allow `120`/`128` and `500`), breaking ACK correlation (`UNKNOWN_COMMAND_ID`) ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L389-L392), [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L159-L166)). Express `WS_DIRECT` ignores firmware `type: 'disconnect'` notices ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L991-L1163)).
- **MEDIUM — `WS_DIRECT` Rate & UI Add-Device Form:** Express `WS_DIRECT` omits `sampleRateSps` on `ingestSamples`; UI Add-Device offers only `250/500/1000 Hz` and defaults `PGA=24` vs firmware `PGA=12` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L974-L979), [HardwareDevicePanel.tsx](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L1994-L1997)).
- **LOW — Query Token Ban, AI State Label & Identity Split:** Express `extractWsDeviceApiKey` omits `?token=` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L498)); UI simulator uses `STROKE_RISK` instead of `STROKE_ALERT` and `HardwareDeviceItem` omits `actualSps` ([types.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/types.ts#L949-L978)); BLE uses MAC-based `NL-XXXXXX` while Wi-Fi uses NVS `deviceCode`, and Express `isValidDeviceCode` omits `.trim()` ([ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L239), [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L112-L114)).
