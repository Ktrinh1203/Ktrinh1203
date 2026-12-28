# Phase 5D DEP-4A — Hardware Inventory & Architecture Verification

- **Audit Phase:** `PHASE5D-DEP-4A` (Auditor A — Hardware & Physical Subsystem Inventory)
- **Audit Date (UTC):** `2026-12-27T10:45:00Z`
- **Audit Mode:** Strictly `READ_ONLY` (zero source files modified; zero hardware flashed or serial ports opened)
- **Scope:** [hardware/](file:///D:/Antigravity/Neurolink_V1.1/hardware/README.md) (`50` total files: `33` source/doc files, `17` cache files)
- **Final Gate:** **`NOT READY`** *(compilation currently blocked by 2 missing libraries; physical HIL & production blocked by 4 CRITICAL + HIGH contract/hardware findings)*

---

## 1. Baseline & Safety Invariants

| Check | Verified Value | Evidence |
| :--- | :--- | :--- |
| Git Branch & HEAD | `main` @ `9ae97f7bc4b7fb0b759187d41dc72749df7bcb8c` | Auditor C baseline check |
| Staged / Working Tree | `staged=0`, `(git status --short).Count=147` (`32` modified, `115` untracked) | Auditor C baseline check |
| DEP-3 Change Manifest | `28/28` matched (`HASH_MISMATCHES=0`: `11` modified, `7` created, `4` backed up, `6` untouched baselines) | [PHASE5D_DEP3_CHANGE_MANIFEST.json](file:///D:/Antigravity/Neurolink_V1.1/verification_docs/phase5d/dep3/PHASE5D_DEP3_CHANGE_MANIFEST.json#L1-L248) |
| F-001 State Store Guard | Intact (`STATE_STORE_BACKEND` unset / `null`) | [state-store.config.ts](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/state-store/state-store.config.ts#L72-L88) |
| Runtime Processes & Ports | `PG_PROC=0`, `LISTEN_COUNT=0` (checked `1880, 4000, 8001, 5432, 11880, 14000, 18001, 15432, 15173`), `postmaster.pid=False` | Auditor C safety check |
| Protected State Baselines | `eeg_datasets.json` & `communities.json` SHA-256 unchanged | [eeg_datasets.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/eeg_datasets.json) / [communities.json](file:///D:/Antigravity/Neurolink_V1.1/server/storage/state/communities.json) |
| Physical Hardware State | `physicalEsp32Connected=False`, `portOpeningPerformed=False` | Auditor C serial preflight |

---

## 2. Confirmed Hardware Block Diagram

The diagram below reflects **confirmed GPIO assignments, SPI buses, ADC dividers, and transport interfaces** observed in [pins_config.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pins_config.h#L1-L37) and supporting firmware headers.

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
    'nodeSpacing': 45,
    'rankSpacing': 65
  }
}}%%
flowchart LR
  subgraph AFE["Analog Front-End (HSPI / SPI2, Core 1)"]
    ADS["ADS1299 V1.4<br/>8-Ch 24-bit EEG AFE<br/>VREF=4.5V, SRB1 / BIAS"]
  end

  subgraph PWR["Power & Battery Sensing (ADC1)"]
    VBAT["VBAT Divider<br/>100k/100k + 100nF (2.0x)<br/>GPIO39 (ADC1_CH3)"]
    VBUS["VBUS / Charger Sense<br/>Optional Divider<br/>GPIO36 (ADC1_CH0)"]
  end

  subgraph MCU["Compute Core"]
    ESP["ESP32-WROOM-32 (38-pin)<br/>Dual-Core 240/80 MHz<br/>No PSRAM | Flash App 1.31 MB"]
  end

  subgraph VSPI["Shared VSPI Bus (SPI3, Core 0, g_vspiMutex)"]
    SD["MicroSD Holter<br/>CS=GPIO5 | 10 MHz<br/>/EEG_0001..9999.BIN"]
    TFT["ST7735S 128x160 TFT<br/>CS=16, DC=17, RES=4 | 20 MHz<br/>SCK=18, MISO=19, MOSI=23 (CAP_1)"]
  end

  subgraph HMI["User Controls & Transports"]
    BTN["6x Tactile Buttons (Active-LOW)<br/>UP=33, DWN=32, LET=21<br/>RHT=22, MID=15, BOOT=0"]
    TX["Transports<br/>UART 921600 bps (1:1)<br/>Wi-Fi WS (ws://, <=500 SPS)<br/>BLE GATT (NimBLE, <=250 SPS)"]
  end

  ADS -- "SCLK=14, MOSI=13, MISO=34, CS=27<br/>DRDY=35, START=26, RST=25, PWDN=2" --> ESP
  VBAT -- "12-bit ADC_11db<br/>EMA alpha=0.20" --> ESP
  VBUS -- "12-bit ADC_11db<br/>Threshold >=1500mV" --> ESP
  ESP -- "SPI Mode 0 (10 MHz)" --> SD
  ESP -- "SPI Mode 0 (20 MHz)" --> TFT
  BTN -- "25ms Debounce / 800ms Hold" --> ESP
  ESP -- "197B Frames + JSON Telemetry" --> TX
```

---

## 3. Repository Hardware File Inventory

`D:/Antigravity/Neurolink_V1.1/hardware` contains **`50` total files** (`33` source/documentation/data files and `17` cache files: `5` `.pytest_cache` files, `7` `src/__pycache__` files, and `5` `tests/__pycache__` files).

### 3.1 CAD / KiCad / Gerber / BOM Presence Check

- **`.kicad_pcb` files:** `0`
- **`.kicad_sch` files:** `0`
- **Gerber files:** `0`
- **Hardware BOM files:** `0` *(only 3rd-party `.venv` pip `bom.cdx.json` and exported PNG renders under `Paper/Assets/Hardware/` and `Paper/revised_manuscript/figures/` exist)*
- **CAD `.step` / `.stl` files:** `0`

Evidence: [HARDWARE_DESIGN_REVISION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/Paper/revised_manuscript/HARDWARE_DESIGN_REVISION_REPORT.md#L65-L75).

### 3.2 Source, Firmware, Host Tool & Test Files (`33` Files)

| Category | File | Size (Bytes) |
| :--- | :--- | :---: |
| Root Config & Docs | [pyproject.toml](file:///D:/Antigravity/Neurolink_V1.1/hardware/pyproject.toml) | 205 |
| Root Config & Docs | [README.md](file:///D:/Antigravity/Neurolink_V1.1/hardware/README.md) | 5,786 |
| Root Config & Docs | [requirements.txt](file:///D:/Antigravity/Neurolink_V1.1/hardware/requirements.txt) | 54 |
| Hardware Docs & Captures | [last_hw_report.json](file:///D:/Antigravity/Neurolink_V1.1/hardware/docs/last_hw_report.json) | 2,217 |
| Hardware Docs & Captures | [live_2ksps_short.csv](file:///D:/Antigravity/Neurolink_V1.1/hardware/docs/live_2ksps_short.csv) | 302,797 |
| Hardware Docs & Captures | [live_capture_test.csv](file:///D:/Antigravity/Neurolink_V1.1/hardware/docs/live_capture_test.csv) | 141,101 |
| Hardware Docs & Captures | [MENTAL_MODEL.md](file:///D:/Antigravity/Neurolink_V1.1/hardware/docs/MENTAL_MODEL.md) | 314 |
| Hardware Docs & Captures | [PROJECT_CONTEXT.md](file:///D:/Antigravity/Neurolink_V1.1/hardware/docs/PROJECT_CONTEXT.md) | 4,228 |
| Hardware Docs & Captures | [SESSION_HANDOFF.md](file:///D:/Antigravity/Neurolink_V1.1/hardware/docs/SESSION_HANDOFF.md) | 3,275 |
| ESP32 Firmware | [ads1299_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ads1299_drv.h) | 14,901 |
| ESP32 Firmware | [ads1299_isr.cpp](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ads1299_isr.cpp) | 489 |
| ESP32 Firmware | [ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h) | 10,012 |
| ESP32 Firmware | [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino) | 55,250 |
| ESP32 Firmware | [pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h) | 10,265 |
| ESP32 Firmware | [pins_config.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pins_config.h) | 2,347 |
| ESP32 Firmware | [power_monitor.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/power_monitor.h) | 4,793 |
| ESP32 Firmware | [sd_holter.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/sd_holter.h) | 7,793 |
| ESP32 Firmware | [st7735s_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h) | 6,774 |
| ESP32 Firmware | [stroke_glasses_esp32.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/stroke_glasses_esp32.h) | 314,369 |
| ESP32 Firmware | [tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h) | 14,133 |
| ESP32 Firmware | [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h) | 30,213 |
| Python Host Tools | [__init__.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/__init__.py) | 41 |
| Python Host Tools | [dsp_filters.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/dsp_filters.py) | 3,311 |
| Python Host Tools | [hw_test_runner.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/hw_test_runner.py) | 13,931 |
| Python Host Tools | [main.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/main.py) | 113 |
| Python Host Tools | [neurolink_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/neurolink_bridge.py) | 47,979 |
| Python Host Tools | [pc_eeg_studio.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/pc_eeg_studio.py) | 17,210 |
| Python Host Tools | [protocol_codec.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/protocol_codec.py) | 10,005 |
| Host Unit Tests | [__init__.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/tests/__init__.py) | 0 |
| Host Unit Tests | [test_main.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/tests/test_main.py) | 100 |
| Host Unit Tests | [test_parser.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/tests/test_parser.py) | 2,251 |
| Host Unit Tests | [test_protocol_and_dsp.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/tests/test_protocol_and_dsp.py) | 3,885 |
| Host Unit Tests | [test_v3_studio_and_bridge.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/tests/test_v3_studio_and_bridge.py) | 25,465 |

---

## 4. Confirmed Hardware Facts (Evidence-Anchored)

### 4.1 MCU, Clocking & Memory Footprint

- **Board & Target:** `ESP32-WROOM-32` 38-pin dual-core MCU; confirmed FQBN `esp32:esp32:esp32` ([pins_config.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pins_config.h#L4), [README.md](file:///D:/Antigravity/Neurolink_V1.1/hardware/README.md#L3)).
- **CPU Frequency Scaling:** Active `240 MHz`; `enterLowPowerMode()` drops to `80 MHz` only when `!g_wifi.isStreaming() && !g_bridge.isBinaryStreaming()` ([esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L131-L139)).
- **PSRAM:** None used or referenced in firmware.
- **Documented Pre-BLE Memory Budget:** Flash used `1,106,607 / 1,310,720` bytes (`84%` of app partition); static DRAM used `82,092 / 327,680` bytes; free dynamic RAM `245,588` bytes ([PROJECT_CONTEXT.md](file:///D:/Antigravity/Neurolink_V1.1/hardware/docs/PROJECT_CONTEXT.md#L4-L6)).

### 4.2 ADS1299 Analog Front-End (`ADS1299 V1.4`)

- **SPI Bus & Timing:** `HSPI` (`SPI2`, Core 1), `SPI_MODE1` (`CPOL=0, CPHA=1`), `MSBFIRST`; `1 MHz` for register R/W and `SDATAC`, `4 MHz` for `RDATAC` and 27-byte `readFrame` ([ads1299_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ads1299_drv.h#L28-L35)).
- **GPIO Mapping:** `SCLK=14`, `MOSI/DIN=13`, `MISO/DOUT=34`, `CS=27`, `DRDY=35`, `START=26`, `RESET=25`, `PWDN=2` ([pins_config.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pins_config.h#L7-L15), [ads1299_isr.cpp](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ads1299_isr.cpp#L1-L18)). `CLKSEL` is not wired to an ESP32 GPIO (assumed tied HIGH for the internal `2.048 MHz` oscillator; `CONFIG1 CLK_EN=0`).
- **Reference & Bias:** `CONFIG3` (`0x03`) = `0xEC` (`PD_REFBUF=1` -> internal `VREF=4.5V`, `BIASREF_INT=1`, `PD_BIAS=1`); `MISC1` (`0x15`) = `0x20` (`SRB1=1`) for `ADS_IN_EEG_SRB1` and `0x00` for `TEST`/`SHORT`/`EMG_DIFF`; `SRB2=0` in all `CHnSET` writes; `BIAS_SENSP` (`0x0D`) & `BIAS_SENSN` (`0x0E`) = `chMask` when `biasAllCh && isElectrodeMode`, else `0x00` ([ads1299_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ads1299_drv.h#L114-L333)).
- **Sample Rates (`CONFIG1` `0x01`):** `0` -> `250 SPS` (`0x96`), `1` -> `500 SPS` default (`0x95`), `2` -> `1000 SPS` (`0x94`), `3` -> `2000 SPS` (`0x93`), `4` -> `4000 SPS` (`0x92`).
- **PGA & Conversion:** PGA gain table `[1, 2, 4, 6, 8, 12, 24]`, default index `5` (`12x`); active `CHnSET` (`0x05..0x0C`) = `((pIdx & 0x07) << 4) | (mux & 0x07)`, disabled = `0x81` (`PDn=1, MUX=001` shorted). Conversion formula: `4500000.0f / ((float)gain_ * 8388607.0f)` ([ads1299_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ads1299_drv.h#L321)).
- **Lead-Off Detection:** Disabled by default (`false`); `LOFF` (`0x04`) = `0x00` (`6 nA` DC pull-up/down, `95%/5%`), `LOFF_SENSP` (`0x0F`) = `chMask` when enabled in electrode mode, `LOFF_SENSN` (`0x10`) = `0x00` in `ADS_IN_EEG_SRB1` or `chMask` in `ADS_IN_EMG_DIFF`, `CONFIG4` (`0x17`) = `0x02` (`PD_LOFF_COMP=1`) when enabled else `0x00`. Extraction uses `(status24 >> 12) & 0xFF` (`loff_stat_p`) and `(status24 >> 4) & 0xFF` (`loff_stat_n`) with **no firmware debounce** (single-sample instantaneous `status24`) ([esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L515-L516), [tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L247-L249)).

### 4.3 Shared VSPI Bus (MicroSD Holter & ST7735S TFT)

- **Bus & Pins:** `VSPI` (`SPI3`, Core 0, `SPI Mode 0`), guarded by `g_vspiMutex`: `SCK=18`, `MISO=19`, `MOSI=23`, `SD_CS=5` (`10 MHz`), `TFT_CS=16`, `TFT_DC=17`, `TFT_RES=4` (`20 MHz`) ([pins_config.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pins_config.h#L17-L24), [st7735s_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L113-L168)).
- **SI Ringing Mitigation:** `GPIO_DRIVE_CAP_1` applied on `VSPI_SCK` (`GPIO18`) and `VSPI_MOSI` (`GPIO23`) per Deck 15 SPICE signal-integrity ringing fix ([esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1351-L1354)).
- **Holter Binary Format:** Files `/EEG_0001.BIN` .. `/EEG_9999.BIN`; `64`-byte header (`EEGHOLT1` magic, version `1`); `44`-byte records (`sync=0xEE61` u16, `marker` u16, `seq` u32, `status24` u32, `raw24[8]` as `8 x int32 LE`); `24`-sample write batch and `2000 ms` periodic flush ([sd_holter.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/sd_holter.h#L15-L63)).

### 4.4 Power Monitor & Battery ADC

- **ADC Channels:** `VBAT` on `GPIO39` (`ADC1_CH3`, input-only) via `100k/100k` divider + `100 nF` cap (`2.0x` multiplier); optional `VBUS` / charger sense on `GPIO36` (`ADC1_CH0`, input-only) ([pins_config.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pins_config.h#L35-L37), [power_monitor.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/power_monitor.h#L10-L130)).
- **Filtering & Detection Logic:** `12-bit`, `ADC_11db` attenuation, `analogReadMilliVolts()` averaged over `8` samples (`VBAT`) / `4` samples (`VBUS`), EMA `alpha=0.20`.
  - `valid_divider = (avg_adc_mv in [1250, 2350] && spread_mv <= 110)` (determines battery vs `usb_only`).
  - `vbus_detected = vbus_avg >= 1500 && (vbus_max - vbus_min) <= 120`.
  - `charging = vbus_detected || (vbat_mv >= 4195)`.
- **SOC Lookup & Cutoff:** 9-point piecewise curve `3300 mV (0%)`, `3450 (8%)`, `3600 (20%)`, `3700 (35%)`, `3780 (50%)`, `3880 (68%)`, `3980 (82%)`, `4080 (92%)`, `4180 (100%)`. Critical battery protection triggers `g_sd.stopRecording()` after `2` consecutive 1-second polls `< 3420 mV` (hysteresis reset `> 3460 mV`) ([esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1406-L1412)).

### 4.5 HMI Buttons, Channel Montages, Packet Framing & Edge AI

- **Buttons (Active-LOW Pull-up):** `UP=33`, `DWN=32`, `LET=21`, `RHT=22`, `MID_OK=15`, `SET_BOOT=0`; `25 ms` debounce, `800 ms` long-press SD toggle ([pins_config.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pins_config.h#L26-L33), [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L664-L712)).
- **Montage Divergence:** [tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L10) uses `glasses` `[FP1, FP2, F3, F4, F7, F8, T3, T4]`, whereas [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L970) and [protocol_codec.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/protocol_codec.py#L20-L24) use `neurolink6` `[F3, F4, C3, C4, O1, O2, T3, T4]`.
- **Ring Buffer & Stream Decimation:** Firmware instantiates `SampleRingBuffer<128>` ([esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L65)) while [README.md](file:///D:/Antigravity/Neurolink_V1.1/hardware/README.md#L6) claims `256`. UART bridge runs `1:1` (capped at `2000 SPS` at `921,600 bps`); Wi-Fi WS decimates to `<= 500 SPS`; BLE GATT decimates to `<= 250 SPS`; Edge AI boxcar-averages to `250 Hz`.
- **197-Byte Binary Packet:** `0xA5` (`SOF`), `0xC2` (len `194`), `0x11` (SampleData), `0xD3` (`0xC2 ^ 0x11` constant header XOR), `192` bytes (`48 x float32 IEEE-754 LE` = 6 samples x 8 ch in uV), `0x5A` (`EOF`). Contains **no payload CRC/checksum, no sequence counter, and no marker/status24** ([pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h#L43-L60), [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L355-L377), [ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L145-L207)).
- **On-Device Edge AI (Real Implementation, Not a Stub):** Boxcar `250 Hz` -> 1st-order `0.5 Hz` DC HPF (`alpha=0.98759`) -> 2nd-order `50 Hz` Biquad Notch (`Q=20`) -> `256`-pt Radix-2 FFT (`df=0.9765625 Hz`) + Hjorth Mobility/Complexity + Spectral Entropy + 5 bandpowers + DAR/DTABR/TAR + 4 hemispheric asymmetry pairs (`98` features) -> PROGMEM 16-tree Random Forest (`esp32_stroke_predict_rf`, max depth 7, header claims AUROC `0.9508`) and Z-score Logistic Regression (`esp32_stroke_predict_linear`, header claims AUROC `0.9173`). States: `AI_SIM_MODE`, `AI_WARMING_UP` (`< 256` samples / `~1.024 s`), `AI_SQI_ABSTAIN` (`usable_ch < 6`), `AI_NORMAL` (`< 0.40`), `AI_BORDERLINE` (`0.40..0.55`), `AI_STROKE_ALERT` (`>= 0.55`, triggers wake + TFT toast + `7 s` BLE burst) ([tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L17-L400), [stroke_glasses_esp32.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/stroke_glasses_esp32.h#L7652-L7705)).
- **Empirical Bring-Up History & Errata:** [last_hw_report.json](file:///D:/Antigravity/Neurolink_V1.1/hardware/docs/last_hw_report.json#L1-L122) records `esp32_ads1299_holter_v2` passing `8/8` checks on `COM11` (`ID=0x3E`, `drdy_boot_hz=230.0`, `short_rms=0.22-0.30 uV`, `test_pp=3768.77-3787.28 uV`, `500` & `2000 SPS` `0` dropped). Firmware `v3` (`V3.0.0` / `esp32_ads1299_holter_v3`) compiled previously per [SESSION_HANDOFF.md](file:///D:/Antigravity/Neurolink_V1.1/hardware/docs/SESSION_HANDOFF.md#L5), with physical HIL on `COM11` still pending. Code comments also document clone DevKitC silkscreen mislabeling `GPIO33` as `G23` ([pins_config.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pins_config.h#L27)), `GPIO34` MISO avoiding `GPIO12` strap ([pins_config.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pins_config.h#L10)), and `COM10` strict block in [protocol_codec.py](file:///D:/Antigravity/Neurolink_V1.1/hardware/src/protocol_codec.py#L14).

---

## 5. Assumptions & Unverified Hardware Items

> [!WARNING]
> Because **zero** editable KiCad schematics, PCB layouts, Gerbers, BOMs, or 3D CAD files exist in this repository, every item below remains **UNVERIFIED** against physical/CAD design artifacts:

1. **Unverified Physical Schematics & Analog Protection:** Absence of `.kicad_sch`, `.kicad_pcb`, Gerber, BOM, and `.step`/`.stl` files leaves all external circuitry beyond firmware comments (e.g., `TP4056`/`DW01A`, `AP2112K-3.3`, `SRV05-4` ESD, ADS1299 front-end RC filters, `GPIO36` VBUS divider safety against 5V, `CLKSEL` tie-off) **UNVERIFIED**.
2. **Silicon Revision & Flash Chip Size:** Only the `1,310,720`-byte app partition and `ESP32-WROOM-32 38P` label are confirmed; silicon revision and total physical Flash size are unverified.
3. **Physical Electrode Harness Montage:** Firmware alone cannot confirm whether the physical electrode cable is wired for `glasses` (`FP1..T4`) or `neurolink6` (`F3..T4`).
4. **V3 Physical Bring-Up Pending:** [last_hw_report.json](file:///D:/Antigravity/Neurolink_V1.1/hardware/docs/last_hw_report.json#L3) tests `v2` only; `v3` additions (`NimBLE`, `TinyML`, `PowerMonitor`, `WiFi WS`) have **no empirical COM-port POST evidence** in the repo.
5. **TinyML Training Provenance:** Training dataset, class balance, and cross-validation scripts for [stroke_glasses_esp32.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/stroke_glasses_esp32.h#L1-L145) are absent from `hardware/`.
6. **Electrical Safety & Analog Bench Metrics:** `50 Hz` CMRR, electrode contact impedance, and IEC 60601-1 Type BF `< 10 uA` DC leakage remain `[TBD]` ([HARDWARE_DESIGN_REVISION_REPORT.md](file:///D:/Antigravity/Neurolink_V1.1/Paper/revised_manuscript/HARDWARE_DESIGN_REVISION_REPORT.md#L65-L75)).

---

## 6. Hardware Risk Register

| Severity | Finding | Hardware / Operational Impact | Evidence |
| :---: | :--- | :--- | :--- |
| **HIGH** | Channel Montage Mismatch (`glasses` vs `neurolink6`) | Edge AI evaluates `[FP1,FP2,F3,F4,F7,F8,T3,T4]` while TFT & `neurolink6` label `[F3,F4,C3,C4,O1,O2,T3,T4]`; one path is anatomically mislabeled. | [tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L175-L178), [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L970) |
| **HIGH** | 197B Binary Packet Lacks Payload CRC, Sequence & Status24/Marker | `0xD3` is constant (`0xC2^0x11`); silent payload corruption, undetected frame drops, and stripped live LOFF/marker metadata. | [pc_bridge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pc_bridge.h#L50-L57), [wifi_ws_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/wifi_ws_link.h#L367-L374), [ble_gatt_link.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ble_gatt_link.h#L198-L206) |
| **HIGH** | Absent Schematics/KiCad/BOM & Unverified V3 Physical Bring-Up | Cannot verify `GPIO36` 5V divider safety, `CLKSEL` strap, or IEC protection; empirical POST is `v2`-only. | [last_hw_report.json](file:///D:/Antigravity/Neurolink_V1.1/hardware/docs/last_hw_report.json#L3), [power_monitor.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/power_monitor.h#L70) |
| **MEDIUM** | Dead-Battery Misclassified as `usb_only` (`100%` SOC) | `avg_adc_mv < 1250` (`VBAT < 2.50 V`) fails `valid_divider`, reporting `usb_only=true, bat_pct=100, crit_bat=false` instead of protecting SD. | [power_monitor.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/power_monitor.h#L74-L86) |
| **MEDIUM** | `applyRuntimeSettings()` Overrides Mode & Disables HMI Pages 4–6 | Forces `inputMode=ADS_IN_EEG_SRB1` on runtime config calls; `NUM_UI_PAGES=3` leaves P4–P6 and `handleMenuNavigation()` unused. | [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L102-L104), [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L273-L274) |
| **MEDIUM** | RingBuffer (`128` vs `256`) & Un-Debounced Single-Sample LOFF | `SampleRingBuffer<128>` provides `32 ms` buffer at `4000 SPS` (docs claim `256`); LOFF defaults OFF and uses instantaneous `status24`. | [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L65), [tinyml_stroke_edge.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/tinyml_stroke_edge.h#L247-L248) |
| **LOW** | `8388607.0f` LSB Divisor & Always-On ST7735S Backlight | `0.12 ppm` gain scale difference vs `2^23`; TFT LED hardwired to `3.3V` draws full backlight current during sleep. | [ads1299_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/ads1299_drv.h#L321), [st7735s_drv.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/st7735s_drv.h#L116-L121) |
| **INFO** | Documented DevKitC Silkscreen & Boot-Strap Errata | Clone `G23` silkscreen actually `GPIO33`; `GPIO34` MISO avoids `GPIO12` boot strap; `CAP_1` dampens `178.95mm` trace ringing. | [pins_config.h](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/pins_config.h#L10-L27), [esp32_ads1299_bringup.ino](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino#L1351-L1354) |
