# Phase 5D DEP-4A — Toolchain, Serial Port & Baseline Hygiene Report

- **Audit Phase:** `PHASE5D-DEP-4A` (Auditor C — Host Toolchain Preflight, Serial Ports & Baseline Hygiene)
- **Audit Date (UTC):** `2026-12-27T10:45:00Z`
- **Audit Mode:** Strictly `READ_ONLY` (zero source files modified; zero libraries installed; zero hardware flashed or serial ports opened)
- **Target Sketch:** [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino) (`esp32:esp32:esp32`)
- **Final Gate:** **`NOT READY`** *(compilation currently blocked by 2 missing libraries; physical HIL & production blocked by 4 CRITICAL + HIGH contract/hardware findings)*

---

## 1. Cross-Auditor Toolchain Reconciliation (`PATH` vs Un-PATH'd Discovery)

To resolve any ambiguity from `PATH`-only checks, this report distinguishes commands registered on the system `PATH` from the **un-PATH'd Arduino IDE bundled toolchain** verified on the host:

| Discovery Scope | Verified Status | Exact Details |
| :--- | :---: | :--- |
| **Missing on `PATH`** | **ABSENT** | `pio`, `platformio`, `arduino-cli`, `idf.py`, `gcc`, `g++`, `clang`, `make`, `cmake`, `ninja`, `esptool`, `esptool.py`, `xtensa-esp32s3-elf-gcc`, `xtensa-esp32-elf-gcc`, `riscv32-esp-elf-gcc`, `docker`, `avrdude`. |
| **Present on `PATH`** | **PRESENT** | `python` (`3.15.2`), `py` (`3.15.2`), `git` (`2.56.1.windows.1`), `node` (`v24.22.1`), `npm` (`11.19.1`), plus `.venv\Scripts\python.exe` (`Python 3.15.2`, `pyserial 3.5`, `esptool=null`, `platformio=null`). |
| **Present Un-PATH'd (Arduino IDE Bundled)** | **PRESENT** | `C:\Users\kissk\AppData\Local\Programs\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe` (`v1.5.1`, Commit `01f3d4f2b`, `2026-06-05T10:22:12Z`), **`esp32:esp32 3.3.12`** (`esp32:esp32:esp32` / `ESP32 Dev Module`), **`xtensa-esp32-elf-gcc 14.2.0`** (`esp-x32/2601`), **`esptool 5.3.1`** (`esptool_py/5.3.1`), **`openocd-esp32 v0.12.0`** (`v0.12.0-esp32-20260424`), `mklittlefs 4.0.2-db0513a`, `mkspiffs 0.2.3`, `arduino:avr 1.8.8`. |
| **Missing External Libraries (Exact Blocker)** | **MISSING** | **`Adafruit GFX Library`** (`<Adafruit_GFX.h>`, `arduino-cli compile --preprocess` exit **`1`**) and **`NimBLE-Arduino`** (`<NimBLEDevice.h>`, 2.x API `NimBLEConnInfo&`). |

---

## 2. Host Toolchain & Library Inventory

### 2.1 Un-PATH'd Arduino IDE Directories & Config

- **Present:**
  - `C:\Users\kissk\AppData\Local\Programs\Arduino IDE`
  - `C:\Users\kissk\AppData\Local\Programs\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe` (`v1.5.1`)
  - `C:\Users\kissk\AppData\Local\Arduino15` (`packages\esp32`)
  - `C:\Users\kissk\.arduinoIDE\arduino-cli.yaml` (user directory configured as `c:\Arduino`)
  - `C:\Users\kissk\OneDrive\Tài liệu\Arduino`
- **Absent Standard Paths:** `.platformio`, `C:\Program Files\Arduino IDE`, `C:\Program Files (x86)\Arduino`, `C:\Program Files\Arduino`, `C:\Espressif`, `C:\Users\kissk\esp`, `C:\Users\kissk\scoop`, `C:\ProgramData\chocolatey`, `C:\msys64`, `C:\MinGW`, `C:\TDM-GCC-64`, `.vscode\extensions`, `Documents\Arduino\libraries`.

### 2.2 Arduino Cores, Built-In & User Libraries

- **Installed Cores:** `esp32:esp32` (`3.3.12`, latest `3.3.12`), `arduino:avr` (`1.8.8`, latest `1.8.8`). Target board `esp32:esp32:esp32` (`ESP32 Dev Module`) matches `ESP32-WROOM-32 38P` in [pins_config.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pins_config.h#L4).
- **ESP32 Core Libraries:** `44` bundled libraries present (`Arduino.h`, `SPI.h`, `Preferences.h`, `driver/gpio.h`, `FS.h`, `SD.h`, `WiFi.h`, etc.).
- **Built-in IDE Libraries (10):** `Arduino_BuiltIn`, `Ethernet`, `Firmata`, `Keyboard`, `LiquidCrystal`, `Mouse`, `SD`, `Servo`, `Stepper`, `TFT`.
- **User Libraries Installed:** Only `PubSubClient` (`2.8` at `C:\Arduino\libraries\PubSubClient`).
- **Required External Libraries:**

| Library | Header | Firmware Location | Installed? | In Arduino Index? |
| :--- | :--- | :--- | :---: | :---: |
| `Adafruit GFX Library` | `<Adafruit_GFX.h>` | [st7735s_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L5) | **False** | True |
| `NimBLE-Arduino` | `<NimBLEDevice.h>` | [ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L4) | **False** | True |

---

## 3. Empirical Compilation Feasibility Check

- **Verdict:** **`BLOCKED_MISSING_LIBRARIES`** (`canCompileRightNow = false`)
- **Command Tested:** `arduino-cli compile --preprocess` targeting `esp32:esp32:esp32` on [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino)
- **Exit Code:** **`1`**
- **Observed Error Output:**
  `D:\Antigravity\Neurolink_V1.1\hardware\firmware\esp32_ads1299_bringup\st7735s_drv.h:5:10: fatal error: Adafruit_GFX.h: No such file or directory`

---

## 4. Serial Ports & Physical USB-UART Inspection

- **Physical ESP32 Connected:** **`False`** (`portOpeningPerformed = false`)
- **USB-UART / ESP32 Devices Present:** `0` (`[]`)
- **PCI UART Host Controller:** `Intel(R) Serial IO UART Host Controller - 51A8` (`PCI\VEN_8086&DEV_51A8`)
- **Present Host COM Ports (6 Bluetooth-Only Virtual Ports):**

| Port | Friendly Name | Manufacturer | Bus | USB-UART? | Notes |
| :--- | :--- | :--- | :---: | :---: | :--- |
| `COM3` | Standard Serial over Bluetooth link (COM3) | Microsoft | `BTHENUM` | False | Non-USB Bluetooth link |
| `COM4` | Standard Serial over Bluetooth link (COM4) | Microsoft | `BTHENUM` | False | Non-USB Bluetooth link |
| `COM7` | Standard Serial over Bluetooth link (COM7) | Microsoft | `BTHENUM` | False | Non-USB Bluetooth link |
| `COM8` | Standard Serial over Bluetooth link (COM8) | Microsoft | `BTHENUM` | False | Non-USB Bluetooth link |
| `COM9` | Standard Serial over Bluetooth link (COM9) | Microsoft | `BTHENUM` | False | Non-USB Bluetooth link |
| `COM10` | Standard Serial over Bluetooth link (COM10) | Microsoft | `BTHENUM` | False | Strictly blocked in [protocol_codec.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/protocol_codec.py#L14) |

> [!NOTE]
> The prior `v2` benchtop report ([last_hw_report.json](file:///D:/Antigravity/Neurolink_V1.1/hardware/docs/last_hw_report.json)) ran against `COM11`, which is currently absent (`usbUartOrEsp32DevicesPresent = []`).

---

## 5. Git Baseline, DEP-3 Manifest & Runtime Safety Verification

| Verification Item | Observed Value | Status |
| :--- | :--- | :---: |
| Git Branch / HEAD | `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` | Verified |
| Staged / Working Tree | `staged=0`, `(git status --short).Count=147` (`32` modified, `115` untracked, `0` other) | Verified |
| DEP-3 Manifest ([PHASE5D_DEP3_CHANGE_MANIFEST.json](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep3/PHASE5D_DEP3_CHANGE_MANIFEST.json)) | **`28/28`** matched, `HASH_MISMATCHES=0` (`11` modified, `7` created, `4` backed up, `6` untouched baselines) | Pass |
| F-001 Guard ([state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88)) | `f001Intact=true`, `STATE_STORE_BACKEND` unset (`null`) | Intact |
| Protected JSON State SHA-256 | [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) (`f7debc6e7c1f885c9260a2feece545baf085e72867e61f31d9718cd83d81ebaa`), [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) (`681d1865d3d8c8798ff889c8a03b59d106879bb47d98ea1fcd3ca907692f056e`) | Unchanged |
| Processes & Listening Sockets | `PG_PROC=0`, `LISTEN_COUNT=0` (checked `1880, 4000, 8001, 5432, 11880, 14000, 18001, 15432, 15173`), `postmaster.pid=False` | Clean |

---

## 6. Gate Remediation Checklist

### 6.1 Required to Unblock Firmware Compilation
1. Install **`Adafruit GFX Library`** and **`NimBLE-Arduino` (2.x API)** into Arduino's user library directory (`c:\Arduino\libraries`) and pin exact library versions plus `partitions.csv` / `sketch.json` (or `platformio.ini`).
2. Invoke `arduino-cli.exe` via its full bundled path (or add it to `PATH`) and verify full compile/link size against the `esp32:esp32:esp32` partition (`FW-01`, `FW-02`).

### 6.2 Required Before Physical HIL & Production Gate
1. Resolve the **4 CRITICAL + HIGH contract/hardware blockers** documented in [PHASE5D_DEP4A_FIRMWARE_AUDIT.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep4a/PHASE5D_DEP4A_FIRMWARE_AUDIT.md) and [PHASE5D_DEP4A_HARDWARE_INVENTORY.md](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep4a/PHASE5D_DEP4A_HARDWARE_INVENTORY.md) (TLS/`wss://` capability, `WIFI_SET` CLI credential string, `sampleRateSps` ping-pong & DSP notch mismatch, `session_replaced`/`4001` reconnect loop, `ai_dar` & `actualSps` bounds, `197 B` CRC/seq, montage alignment, and hardware schematic/divider verification).
2. Connect physical ESP32-WROOM-32 + ADS1299 hardware over USB-UART (`COM11` / non-Bluetooth port) and execute `v3` benchtop HIL verification.
