# Phase 5D-DEP-4A: Final Gate Decision & Unlock Prerequisites

> **FINAL GATE VERDICT: `NOT READY`**  
> **Scope Status:**  
> - **`DEP-4B` (Firmware Compilation):** **BLOCKED** by 2 missing Arduino libraries (`Adafruit GFX Library`, `NimBLE-Arduino` 2.x) and un-PATH'd `arduino-cli 1.5.1`.  
> - **`DEP-4C` (Physical HIL):** **BLOCKED** by absent physical ESP32-WROOM-32 + ADS1299 USB-UART hardware and `CRITICAL` / `HIGH` hardware-protocol defects.  
> - **`PRODUCTION`:** **BLOCKED** by 4 `CRITICAL` and 14 `HIGH` findings (including zero `wss://` TLS, missing binary CRC/seq, missing epoch guard on telemetry/samples, and unverified medical safety specs).  
> **Authorization Notice:** **NO flashing, port opening, or physical HIL is authorized.**

---

## 1. Verified Read-Only Baseline & Safety Invariants

| Check | Verified Value | Evidence / Source |
| :--- | :--- | :--- |
| **Git Branch & HEAD** | `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` | Auditor C (`dep4a_toolchain.json`) |
| **Working Tree State** | Staged: `0` \| `(git status --short).Count = 147` (`32` modified, `115` untracked) | Auditor C (`dep4a_toolchain.json`) |
| **`DEP-3` Change Manifest** | **`28/28`** matched, **`HASH_MISMATCHES=0`** (`11` modified, `7` created, `4` backed-up, `6` protected baselines) | [PHASE5D_DEP3_CHANGE_MANIFEST.json](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep3/PHASE5D_DEP3_CHANGE_MANIFEST.json) |
| **`F-001` Safety Guard** | **Intact** | [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88) |
| **Runtime Daemons & Ports** | `PG_PROC=0`, `LISTEN_COUNT=0` (ports `1880, 4000, 8001, 5432, 11880, 14000, 18001, 15432, 15173`), `postmaster.pid=False`, `STATE_STORE_BACKEND` unset | Auditor C (`dep4a_toolchain.json`) |
| **Protected State Files** | `eeg_datasets.json` & `communities.json` SHA-256 unchanged | Auditor C (`dep4a_toolchain.json`) |
| **Discovered Toolchain (Un-PATH'd)** | `arduino-cli 1.5.1` (`C:\Users\kissk\AppData\Local\Programs\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe`), `esp32:esp32 3.3.12` (`esp32:esp32:esp32`), `xtensa-esp32-elf-gcc 14.2.0`, `esptool 5.3.1` | Auditor C (`dep4a_toolchain.json`) |
| **Empirical Preprocess Check** | Exit `1`: `st7735s_drv.h:5:10: fatal error: Adafruit_GFX.h: No such file or directory` | [st7735s_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L5) |
| **Connected Serial Ports** | `COM3, COM4, COM7, COM8, COM9, COM10` — all Bluetooth `BTHENUM` (`isUsbUart: false`); `physicalEsp32Connected: false`, `portOpeningPerformed: false` | Auditor C (`dep4a_toolchain.json`) |

---

## 2. Prerequisite Checklist to Unlock `DEP-4B` (Firmware Compilation Only)

Every item below must be satisfied before running `arduino-cli compile --fqbn esp32:esp32:esp32`:

- [ ] **Install `Adafruit GFX Library`** into `c:\Arduino\libraries` via the discovered un-PATH'd `arduino-cli.exe` (`1.5.1`) to resolve `<Adafruit_GFX.h>` in [st7735s_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L5) (`BLK-COMPILE-01`).
- [ ] **Install pinned `NimBLE-Arduino` `2.x`** (must be `2.x` to satisfy `NimBLEConnInfo&`, `setPower(3)`, `enableScanResponse(true)` in [ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L4), [L212-L222](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L212-L222), [L250](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L250), [L278](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L278)) (`BLK-COMPILE-01`).
- [ ] **Add `partitions.csv` / build manifest & verify Flash headroom:** Confirm total compiled binary size fits within app partition (`1,310,720 B` default vs `~1.11 MB` pre-BLE + `~180–250 KB` NimBLE) or specify an explicit `partitions.csv` / `huge_app` (`HIGH-01`).
- [ ] **Fix `St7735sDriver` C++11 ODR-use & GNU C99 compound literal portability:** Add out-of-class definitions or `inline constexpr` for `PRESETS[4]` and replace `(const uint8_t[]){...}` compound literals in [st7735s_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L25), [L59-L73](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L59-L73), [L104](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L104), [L131](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L131) (`HIGH-02`).

---

## 3. Prerequisite Checklist to Unlock `DEP-4C` (Physical HIL Benchtop Testing)

All `DEP-4B` items must pass first, **plus** every item below before connecting, flashing, or running HIL against `COM11` (never `COM10`):

- [ ] **Attach physical `ESP32-WROOM-32` + `ADS1299` USB-UART hardware** on a non-`COM10` USB-UART port (`COM10` is strictly blocked by [protocol_codec.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/protocol_codec.py#L14)) and confirm `isUsbUart: true`.
- [ ] **Verify physical schematic, `GPIO36` VBUS divider & `CLKSEL` strapping:** Confirm `GPIO36` resistor divider keeps `<= 3.3 V` at `5 V` USB VBUS, `GPIO34` MISO avoids `GPIO12` bootstrap, and `ADS1299` `CLKSEL` is tied HIGH (`HIGH-06`, [power_monitor.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/power_monitor.h#L70)).
- [ ] **Resolve channel montage conflict:** Align [tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L10) (`glasses`) and [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L970) / Node-RED / Express / Client (`neurolink6`) with the physical electrode harness (`HIGH-03`).
- [ ] **Fix `WIFI_SET` CLI preview & `384 B` firmware serial buffer:** Update [devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L1160) & [hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L534-L547) to include `|<device_code>|<device_key>` without `?deviceCode=`, and expand `MAX_ASCII_LINE_LEN` in [pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h#L20) from `384` to `>= 512` bytes (`CRIT-02`, `HIGH-08`).
- [ ] **Fix `session_replaced` / WS close `4001` / `auth_result ok:false` handling:** Update [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L721-L795) to stop infinite `3–10s` reconnect loops on session replacement or permanent auth failure (`CRIT-04`).
- [ ] **Fix sampling-rate ping-pong (`2000 <-> 500`) & client `actualSps` cap:** Separate `adcRateSps` vs effective WS `streamRateSps` across firmware, Node-RED, Express, and `OscilloscopeCanvas` (`50 Hz` notch / `0.5 Hz` HPF), and raise client `actualSps <= 4000` validation limit ([hardwareUtils.ts](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/hardwareUtils.ts#L101-L102)) (`CRIT-03`, `HIGH-11`).
- [ ] **Fix `IDEMPOTENT_COMMANDS` mismatch & command/ACK truncation:** Align [device-protocol.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/device-protocol.ts#L8-L15) with firmware commands and align `commandId` (`64` vs `120/128`), `command` (`47` vs `120/128`), and `detail` (`63` vs `500`) length limits (`HIGH-13`, `MED-09`).
- [ ] **Fix dead-battery (`< 2.50 V`) misclassification:** Ensure `power_monitor.h` does not report `usb_only=true` / `bat_pct=100` for a deeply discharged LiPo (`< 2.50 V`) ([power_monitor.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/power_monitor.h#L74-L86)) (`MED-01`).

---

## 4. Prerequisite Checklist to Unlock `PRODUCTION` Deployment

All `DEP-4B` and `DEP-4C` items must pass empirical HIL verification, **plus** every item below:

- [ ] **Implement `wss://` TLS (`WiFiClientSecure`):** Replace plaintext `WiFiClient` for production links with root CA / certificate validation so `x-device-key` and EEG data are encrypted in transit ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L397)) (`CRIT-01`).
- [ ] **Add payload CRC + sequence counter to 197B binary stream & fix Express resync:** Add CRC-16/32 and packet sequence counter to the binary protocol, add a per-socket remainder buffer (`<= 3940 B`) to `decodeEsp32BinaryFrames`, and reject `NaN`/`Inf` frames instead of coercing to `0` ([hardware.ws.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L379-L407)) (`HIGH-04`, `HIGH-05`).
- [ ] **Enforce `GatewayEpochTracker` on `/ingest/telemetry` & `/ingest/samples`:** Attach `gatewayBootId` + `sessionSeq` in Node-RED and validate epoch monotonicity in Express for all ingest endpoints ([devices.service.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L540), [L744](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts#L744)) (`HIGH-12`).
- [ ] **Bound `ai_dar` & harden firmware WS/BLE/Stack:** Clamp `ai_dar` in [tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L322) to `[0, 100]` (matching Zod [devices.schemas.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.schemas.ts#L88)); fix BLE `pending_cmd_` race & `500 B` JSON truncation ([ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L115-L120), [L187](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L187)); fix WS RX `1 ms` timeout & RFC 6455 fragmentation ([wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L669), [L810-L901](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L810-L901)); eliminate `4 KB` + `2 KB` `loopTask` stack allocations (`HIGH-07`, `HIGH-09`, `HIGH-10`, `MED-12`).
- [ ] **Complete clinical/hardware provenance & compliance:** Archive KiCad/Gerber/BOM/CAD sources, TinyML training/CV provenance, and empirical `50 Hz` CMRR / IEC 60601-1 Type BF (`< 10 uA`) leakage measurements (`HIGH-06`, `INFO-04`, `INFO-05`).

---

## 5. Hard Stop & Read-Only Attestation

- **`ZERO source files modified`** during Phase 5D-DEP-4A.
- **`NO hardware flashed or modified`** and **no serial ports opened**.
- **STOP — Do NOT begin `DEP-4B` without explicit user approval.**
