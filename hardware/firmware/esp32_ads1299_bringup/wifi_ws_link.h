#pragma once

#include <Arduino.h>
#include <WiFi.h>
#include <Preferences.h>
#include "ads1299_drv.h"

// ============================================================================
// Non-Blocking Wi-Fi + RFC 6455 WebSocket Telemetry/Stream Client
// - Mặc định TẮT lúc khởi động để giữ nhiễu nền ADS1299 đạt ~0.25 uVrms khi POST.
// - Khi bật (WIFI_ON hoặc qua Menu), tự kết nối Wi-Fi (Modem-Sleep giảm nhiễu RF)
//   và mở kết nối WebSocket chuẩn RFC 6455 tới NeuroLink Server (/ws/hardware).
// - Không phụ thuộc bất kỳ thư viện WebSocket bên thứ ba nào (0 external deps).
// ============================================================================

enum WifiLinkState : uint8_t {
  WLINK_OFF             = 0,
  WLINK_WIFI_CONNECTING = 1,
  WLINK_WS_CONNECTING   = 2,
  WLINK_WS_STREAMING    = 3,
  WLINK_BACKOFF         = 4
};

class WifiWsLink {
public:
  using CommandCallback = void (*)(const String &cmdLine);
  using CommandResultCallback = bool (*)(const String &cmdLine, String &outDetail);

  static constexpr uint32_t DEFAULT_HEARTBEAT_MS = 10000;
  static constexpr uint32_t MIN_HEARTBEAT_MS = 1000;
  static constexpr uint32_t MAX_HEARTBEAT_MS = 60000;
  static constexpr uint32_t DEFAULT_RX_IDLE_TIMEOUT_MS = 30000;
  static constexpr uint32_t MIN_RX_IDLE_TIMEOUT_MS = 3000;
  static constexpr uint32_t MAX_RX_IDLE_TIMEOUT_MS = 300000;
  static constexpr size_t MAX_WS_RX_PAYLOAD = 512;
  static constexpr size_t CMD_DEDUP_RING_SIZE = 8;

  static const char *stateName(WifiLinkState st) {
    switch (st) {
      case WLINK_OFF:             return "OFF";
      case WLINK_WIFI_CONNECTING: return "WIFI_WAIT";
      case WLINK_WS_CONNECTING:   return "WS_HANDSHAKE";
      case WLINK_WS_STREAMING:    return "WS_ONLINE";
      case WLINK_BACKOFF:         return "RETRY_WAIT";
      default:                    return "UNK";
    }
  }

  static bool isValidDeviceCode(const String &code) {
    const size_t n = code.length();
    if (n < 2 || n > 40) return false;
    auto isAlphaNum = [](char c) -> bool {
      return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9');
    };
    if (!isAlphaNum(code[0])) return false;
    for (size_t i = 1; i < n; ++i) {
      char c = code[i];
      if (!isAlphaNum(c) && c != '.' && c != '_' && c != '-') {
        return false;
      }
    }
    return true;
  }

  static bool isValidDeviceKey(const String &key) {
    const size_t n = key.length();
    if (n == 0 || n > 128) return false;
    for (size_t i = 0; i < n; ++i) {
      uint8_t c = static_cast<uint8_t>(key[i]);
      if (c < 0x20 || c == 0x7F) return false;
    }
    return true;
  }

  static uint32_t clampHeartbeatMs(uint32_t ms) {
    if (ms < MIN_HEARTBEAT_MS) return MIN_HEARTBEAT_MS;
    if (ms > MAX_HEARTBEAT_MS) return MAX_HEARTBEAT_MS;
    return ms;
  }

  static uint32_t clampRxIdleTimeoutMs(uint32_t ms) {
    if (ms < MIN_RX_IDLE_TIMEOUT_MS) return MIN_RX_IDLE_TIMEOUT_MS;
    if (ms > MAX_RX_IDLE_TIMEOUT_MS) return MAX_RX_IDLE_TIMEOUT_MS;
    return ms;
  }

  static String sanitizeWsPath(const String &rawPath) {
    String p = rawPath;
    p.trim();
    if (p.length() == 0) p = "/ws/hardware";
    if (!p.startsWith("/")) p = "/" + p;
    int qPos = p.indexOf('?');
    if (qPos >= 0) {
      String query = p.substring(qPos + 1);
      String qLower = query;
      qLower.toLowerCase();
      if (qLower.indexOf("key=") >= 0 || qLower.indexOf("apikey=") >= 0 || qLower.indexOf("token=") >= 0) {
        p = p.substring(0, qPos);
        if (p.length() == 0) p = "/ws/hardware";
      }
    }
    return p;
  }

  void begin(CommandCallback onRemoteCmd = nullptr, CommandResultCallback onRemoteCmdResult = nullptr) {
    on_cmd_ = onRemoteCmd;
    on_cmd_result_ = onRemoteCmdResult;
    prefs_.begin("holter_net", true);
    ssid_ = prefs_.getString("ssid", "");
    pass_ = prefs_.getString("pass", "");
    host_ = prefs_.getString("host", "192.168.1.100");
    port_ = prefs_.getUShort("port", 4000);
    path_ = sanitizeWsPath(prefs_.getString("path", "/ws/hardware"));
    device_code_ = prefs_.getString("device_code", "");
    device_code_.trim();
    device_code_.toUpperCase();
    device_key_ = prefs_.getString("device_key", "");
    heartbeat_ms_ = clampHeartbeatMs(prefs_.getUInt("heartbeat_ms", DEFAULT_HEARTBEAT_MS));
    rx_idle_timeout_ms_ = clampRxIdleTimeoutMs(prefs_.getUInt("idle_timeout_ms", DEFAULT_RX_IDLE_TIMEOUT_MS));
    prefs_.end();
    WiFi.mode(WIFI_OFF);
    state_ = WLINK_OFF;
    ws_auth_confirmed_ = false;
    last_error_ = "";
    clearCmdHistory();
  }

  void setCommandResultCallback(CommandResultCallback cb) {
    on_cmd_result_ = cb;
  }

  bool configure(const String &ssid, const String &pass, const String &host, uint16_t port, const String &path) {
    if (ssid.length() > 0) ssid_ = ssid;
    if (ssid.length() > 0) pass_ = pass;
    if (host.length() > 0) host_ = host;
    if (port > 0) port_ = port;
    if (path.length() > 0) path_ = sanitizeWsPath(path);

    prefs_.begin("holter_net", false);
    prefs_.putString("ssid", ssid_);
    prefs_.putString("pass", pass_);
    prefs_.putString("host", host_);
    prefs_.putUShort("port", port_);
    prefs_.putString("path", path_);
    prefs_.end();
    return true;
  }

  bool configureAuthAndTiming(const String &deviceCode,
                              bool updateDeviceCode,
                              const String &deviceKey,
                              bool updateDeviceKey,
                              uint32_t heartbeatMs = 0,
                              uint32_t rxIdleTimeoutMs = 0) {
    String nextCode = device_code_;
    String nextKey = device_key_;
    if (updateDeviceCode) {
      String trimmed = deviceCode;
      trimmed.trim();
      trimmed.toUpperCase();
      if (trimmed.length() > 0 && !isValidDeviceCode(trimmed)) {
        return false;
      }
      nextCode = trimmed;
    }
    if (updateDeviceKey) {
      if (deviceKey.length() > 0 && !isValidDeviceKey(deviceKey)) {
        return false;
      }
      nextKey = deviceKey;
    }
    uint32_t nextHb = (heartbeatMs > 0) ? clampHeartbeatMs(heartbeatMs) : heartbeat_ms_;
    uint32_t nextIdle = (rxIdleTimeoutMs > 0) ? clampRxIdleTimeoutMs(rxIdleTimeoutMs) : rx_idle_timeout_ms_;

    device_code_ = nextCode;
    device_key_ = nextKey;
    heartbeat_ms_ = nextHb;
    rx_idle_timeout_ms_ = nextIdle;
    auth_not_configured_logged_ = false;

    prefs_.begin("holter_net", false);
    prefs_.putString("device_code", device_code_);
    prefs_.putString("device_key", device_key_);
    prefs_.putUInt("heartbeat_ms", heartbeat_ms_);
    prefs_.putUInt("idle_timeout_ms", rx_idle_timeout_ms_);
    prefs_.end();
    return true;
  }

  bool isAuthConfigured() const {
    return isValidDeviceCode(device_code_) && isValidDeviceKey(device_key_);
  }

  bool setEnabled(bool en) {
    if (!en) {
      if (client_.connected()) {
        sendDisconnectNotice();
        sendWsFrame(0x08, nullptr, 0);
      }
      client_.stop();
      WiFi.disconnect(true);
      WiFi.mode(WIFI_OFF);
      state_ = WLINK_OFF;
      ws_auth_confirmed_ = false;
      batch_idx_ = 0;
      last_error_ = "";
      return true;
    }
    if (ssid_.length() == 0) {
      last_error_ = "NO_WIFI_SSID";
      return false;
    }
    WiFi.mode(WIFI_STA);
    WiFi.setSleep(true); // Giảm dòng đỉnh RF bảo vệ nền nhiễu analog ADS1299
    WiFi.begin(ssid_.c_str(), pass_.c_str());
    state_ = WLINK_WIFI_CONNECTING;
    state_ts_ms_ = millis();
    ws_auth_confirmed_ = false;
    auth_not_configured_logged_ = false;
    auth_backoff_ms_ = 3000;
    last_error_ = isAuthConfigured() ? "" : "AUTH_NOT_CONFIGURED";
    batch_idx_ = 0;
    return true;
  }

  bool isEnabled() const { return state_ != WLINK_OFF; }
  bool isStreaming() const { return state_ == WLINK_WS_STREAMING && ws_auth_confirmed_; }
  bool isWsConnected() const { return state_ == WLINK_WS_STREAMING; }
  bool isAuthConfirmed() const { return state_ == WLINK_WS_STREAMING && ws_auth_confirmed_; }
  WifiLinkState state() const { return state_; }
  const String &ssid() const { return ssid_; }
  const String &host() const { return host_; }
  uint16_t port() const { return port_; }
  const String &path() const { return path_; }
  const String &deviceCode() const { return device_code_; }
  uint32_t heartbeatMs() const { return heartbeat_ms_; }
  uint32_t rxIdleTimeoutMs() const { return rx_idle_timeout_ms_; }
  const String &lastError() const { return last_error_; }

  String ipString() const {
    if (WiFi.status() == WL_CONNECTED) {
      return WiFi.localIP().toString();
    }
    return "0.0.0.0";
  }

  void poll() {
    if (state_ == WLINK_OFF) return;
    uint32_t now = millis();

    if (state_ == WLINK_WIFI_CONNECTING) {
      if (WiFi.status() == WL_CONNECTED) {
        startWsConnect();
      } else if (now - state_ts_ms_ > 15000) {
        WiFi.disconnect();
        WiFi.begin(ssid_.c_str(), pass_.c_str());
        state_ts_ms_ = now;
      }
      return;
    }

    if (WiFi.status() != WL_CONNECTED) {
      client_.stop();
      ws_auth_confirmed_ = false;
      state_ = WLINK_WIFI_CONNECTING;
      state_ts_ms_ = now;
      return;
    }

    if (state_ == WLINK_BACKOFF) {
      if (now - state_ts_ms_ >= auth_backoff_ms_) {
        startWsConnect();
      }
      return;
    }

    if (state_ == WLINK_WS_CONNECTING) {
      if (!client_.connected()) {
        ws_auth_confirmed_ = false;
        state_ = WLINK_BACKOFF;
        state_ts_ms_ = now;
        return;
      }
      while (client_.available()) {
        char c = static_cast<char>(client_.read());
        hs_buf_ += c;
        if (hs_buf_.endsWith("\r\n\r\n")) {
          if (hs_buf_.indexOf(" 101 ") >= 0) {
            state_ = WLINK_WS_STREAMING;
            ws_auth_confirmed_ = false;
            state_ts_ms_ = now;
            last_rx_ms_ = now;
            last_heartbeat_ms_ = now;
            hs_buf_ = "";
            batch_idx_ = 0;
            sendAuthHandshake();
          } else {
            client_.stop();
            ws_auth_confirmed_ = false;
            state_ = WLINK_BACKOFF;
            state_ts_ms_ = now;
          }
          return;
        }
        if (hs_buf_.length() > 1024) {
          client_.stop();
          ws_auth_confirmed_ = false;
          state_ = WLINK_BACKOFF;
          state_ts_ms_ = now;
          return;
        }
      }
      if (now - state_ts_ms_ > 4000) {
        client_.stop();
        ws_auth_confirmed_ = false;
        state_ = WLINK_BACKOFF;
        state_ts_ms_ = now;
      }
      return;
    }

    if (state_ == WLINK_WS_STREAMING) {
      if (!client_.connected()) {
        client_.stop();
        ws_auth_confirmed_ = false;
        state_ = WLINK_BACKOFF;
        state_ts_ms_ = now;
        return;
      }
      pollIncomingWsFrames();
      if (state_ != WLINK_WS_STREAMING) {
        return;
      }
      now = millis();
      if (static_cast<uint32_t>(now - last_rx_ms_) > rx_idle_timeout_ms_) {
        sendDisconnectNotice();
        sendWsFrame(0x08, nullptr, 0);
        client_.stop();
        ws_auth_confirmed_ = false;
        state_ = WLINK_BACKOFF;
        state_ts_ms_ = now;
        auth_backoff_ms_ = 3000;
        last_error_ = "RX_IDLE_TIMEOUT";
        Serial.println("[WS] RX idle timeout -> reconnecting");
        return;
      }
      if (ws_auth_confirmed_ && static_cast<uint32_t>(now - last_heartbeat_ms_) >= heartbeat_ms_) {
        last_heartbeat_ms_ = now;
        sendHeartbeatFrame(now);
      }
    }
  }

  // Đẩy mẫu EEG qua WebSocket Binary (tự hạ tần xuống <= 500 SPS để không nghẽn TCP Wi-Fi)
  void pushSample(const AdsSample &s, uint16_t sampleRateSps) {
    if (state_ != WLINK_WS_STREAMING || !ws_auth_confirmed_) return;
    uint16_t decim = (sampleRateSps > 500) ? (sampleRateSps / 500) : 1;
    decim_cnt_++;
    if (decim_cnt_ < decim) return;
    decim_cnt_ = 0;

    for (int ch = 0; ch < 8; ++ch) {
      batch_floats_[batch_idx_ * 8 + ch] = s.ch_uV[ch];
    }
    batch_idx_++;
    if (batch_idx_ >= 6) {
      uint8_t frame[197];
      frame[0] = 0xA5;
      frame[1] = 0xC2;
      frame[2] = 0x11;
      frame[3] = 0xD3;
      memcpy(frame + 4, batch_floats_, 192);
      frame[196] = 0x5A;
      sendBinaryFrame(frame, sizeof(frame));
      batch_idx_ = 0;
    }
  }

  void sendJsonTelemetry(const char *jsonStr) {
    if (state_ != WLINK_WS_STREAMING || !ws_auth_confirmed_ || jsonStr == nullptr) return;
    size_t n = strlen(jsonStr);
    if (n > 0 && n <= 1400) {
      sendWsFrame(0x01, reinterpret_cast<const uint8_t *>(jsonStr), n);
    }
  }

private:
  struct CmdHistoryEntry {
    char commandId[65];
    char command[48];
    char status[16];
    char detail[64];
    bool used;
  };

  Preferences prefs_;
  WiFiClient client_;
  CommandCallback on_cmd_ = nullptr;
  CommandResultCallback on_cmd_result_ = nullptr;
  WifiLinkState state_ = WLINK_OFF;
  uint32_t state_ts_ms_ = 0;
  uint32_t last_rx_ms_ = 0;
  uint32_t last_heartbeat_ms_ = 0;
  uint32_t hb_seq_ = 0;
  uint32_t heartbeat_ms_ = DEFAULT_HEARTBEAT_MS;
  uint32_t rx_idle_timeout_ms_ = DEFAULT_RX_IDLE_TIMEOUT_MS;
  uint32_t auth_backoff_ms_ = 3000;
  bool ws_auth_confirmed_ = false;
  bool auth_not_configured_logged_ = false;

  String ssid_;
  String pass_;
  String host_ = "192.168.1.100";
  uint16_t port_ = 4000;
  String path_ = "/ws/hardware";
  String device_code_;
  String device_key_;
  String last_error_;
  String hs_buf_;

  float batch_floats_[48] = {0};
  uint8_t batch_idx_ = 0;
  uint16_t decim_cnt_ = 0;

  CmdHistoryEntry cmd_history_[CMD_DEDUP_RING_SIZE] = {};
  size_t cmd_history_head_ = 0;

  void clearCmdHistory() {
    memset(cmd_history_, 0, sizeof(cmd_history_));
    cmd_history_head_ = 0;
  }

  static String headerSafe(const String &in) {
    String out;
    out.reserve(in.length());
    for (size_t i = 0; i < in.length(); ++i) {
      uint8_t c = static_cast<uint8_t>(in[i]);
      if (c >= 0x20 && c != 0x7F) {
        out += static_cast<char>(c);
      }
    }
    return out;
  }

  static String jsonEscape(const String &in) {
    String out;
    out.reserve(in.length() + 8);
    for (size_t i = 0; i < in.length(); ++i) {
      char c = in[i];
      uint8_t uc = static_cast<uint8_t>(c);
      if (c == '\\') out += "\\\\";
      else if (c == '"') out += "\\\"";
      else if (c == '\r') out += "\\r";
      else if (c == '\n') out += "\\n";
      else if (c == '\t') out += "\\t";
      else if (uc >= 0x20 && uc != 0x7F) out += c;
    }
    return out;
  }

  static bool findTopLevelJsonValueStart(const String &json, const char *key, int &valStartOut) {
    const int n = static_cast<int>(json.length());
    const size_t keyLen = strlen(key);
    int depth = 0;
    bool inStr = false;
    bool escaped = false;

    for (int i = 0; i < n; ++i) {
      char c = json[i];
      if (inStr) {
        if (escaped) {
          escaped = false;
        } else if (c == '\\') {
          escaped = true;
        } else if (c == '"') {
          inStr = false;
        }
        continue;
      }

      if (c == '{' || c == '[') {
        depth++;
      } else if (c == '}' || c == ']') {
        depth--;
      } else if (c == '"') {
        if (depth == 1) {
          int kStart = i + 1;
          int kEnd = kStart;
          bool kEsc = false;
          while (kEnd < n) {
            char kc = json[kEnd];
            if (kEsc) {
              kEsc = false;
            } else if (kc == '\\') {
              kEsc = true;
            } else if (kc == '"') {
              break;
            }
            kEnd++;
          }
          if (kEnd >= n) return false;
          bool match = (static_cast<size_t>(kEnd - kStart) == keyLen);
          if (match) {
            for (size_t j = 0; j < keyLen; ++j) {
              if (json[kStart + static_cast<int>(j)] != key[j]) {
                match = false;
                break;
              }
            }
          }
          int pos = kEnd + 1;
          while (pos < n && (json[pos] == ' ' || json[pos] == '\t' || json[pos] == '\r' || json[pos] == '\n')) {
            pos++;
          }
          if (match && pos < n && json[pos] == ':') {
            pos++;
            while (pos < n && (json[pos] == ' ' || json[pos] == '\t' || json[pos] == '\r' || json[pos] == '\n')) {
              pos++;
            }
            valStartOut = pos;
            return pos < n;
          }
          i = kEnd;
          continue;
        }
        inStr = true;
      }
    }
    return false;
  }

  static String extractJsonStringField(const String &json, const char *key) {
    int pos = 0;
    if (!findTopLevelJsonValueStart(json, key, pos)) return "";
    if (pos >= static_cast<int>(json.length()) || json[pos] != '"') return "";
    pos++;
    String out;
    bool escaped = false;
    const int n = static_cast<int>(json.length());
    while (pos < n) {
      char c = json[pos++];
      if (escaped) {
        if (c == 'n') out += '\n';
        else if (c == 'r') out += '\r';
        else if (c == 't') out += '\t';
        else out += c;
        escaped = false;
      } else if (c == '\\') {
        escaped = true;
      } else if (c == '"') {
        return out;
      } else {
        out += c;
      }
    }
    return "";
  }

  static bool extractJsonBoolField(const String &json, const char *key, bool &valOut) {
    int pos = 0;
    if (!findTopLevelJsonValueStart(json, key, pos)) return false;
    if (json.substring(pos).startsWith("true")) {
      valOut = true;
      return true;
    }
    if (json.substring(pos).startsWith("false")) {
      valOut = false;
      return true;
    }
    return false;
  }

  static bool isNonIdempotentCommand(const String &cmd) {
    return cmd == "MKR" || cmd == "REC_START" || cmd == "REC_STOP" ||
           cmd == "BLE_BURST" || cmd == "CFG_RESET" || cmd == "RECOVER";
  }

  const CmdHistoryEntry *findCmdHistory(const String &commandId) const {
    if (commandId.length() == 0) return nullptr;
    for (size_t i = 0; i < CMD_DEDUP_RING_SIZE; ++i) {
      if (cmd_history_[i].used && strncmp(cmd_history_[i].commandId, commandId.c_str(), 64) == 0) {
        return &cmd_history_[i];
      }
    }
    return nullptr;
  }

  void recordCmdHistory(const String &commandId, const String &command, const char *status, const String &detail) {
    if (commandId.length() == 0) return;
    CmdHistoryEntry &slot = cmd_history_[cmd_history_head_];
    memset(&slot, 0, sizeof(slot));
    strncpy(slot.commandId, commandId.c_str(), sizeof(slot.commandId) - 1);
    strncpy(slot.command, command.c_str(), sizeof(slot.command) - 1);
    strncpy(slot.status, status, sizeof(slot.status) - 1);
    strncpy(slot.detail, detail.c_str(), sizeof(slot.detail) - 1);
    slot.used = true;
    cmd_history_head_ = (cmd_history_head_ + 1) % CMD_DEDUP_RING_SIZE;
  }

  void sendBinaryFrame(const uint8_t *payload, size_t len) {
    if (state_ != WLINK_WS_STREAMING || !ws_auth_confirmed_) return;
    sendWsFrame(0x02, payload, len);
  }

  void sendAuthHandshake() {
    String authMsg = String("{\"type\":\"auth\",\"deviceCode\":\"") + jsonEscape(device_code_) +
                     "\",\"deviceKey\":\"" + jsonEscape(device_key_) + "\"}";
    sendWsFrame(0x01, reinterpret_cast<const uint8_t *>(authMsg.c_str()), authMsg.length());
  }

  void sendDisconnectNotice() {
    if (!client_.connected() || !ws_auth_confirmed_) return;
    String msg = String("{\"type\":\"disconnect\",\"deviceCode\":\"") +
                 jsonEscape(device_code_) + "\"}";
    if (msg.length() <= 1400) {
      sendWsFrame(0x01, reinterpret_cast<const uint8_t *>(msg.c_str()), msg.length());
    }
  }

  void sendHeartbeatFrame(uint32_t nowMs) {
    if (state_ != WLINK_WS_STREAMING || !ws_auth_confirmed_) return;
    hb_seq_++;
    char buf[192];
    snprintf(buf, sizeof(buf),
             "{\"type\":\"heartbeat\",\"deviceCode\":\"%s\",\"seq\":%lu,\"uptimeMs\":%lu}",
             jsonEscape(device_code_).c_str(),
             static_cast<unsigned long>(hb_seq_),
             static_cast<unsigned long>(nowMs));
    sendWsFrame(0x01, reinterpret_cast<const uint8_t *>(buf), strlen(buf));
  }

  void sendCommandAck(const String &commandId, const String &command, const char *status, const String &detail) {
    if (!client_.connected()) return;
    String safeDetail = detail;
    if (safeDetail.length() > 63) safeDetail = safeDetail.substring(0, 63);
    String safeCmd = command;
    if (safeCmd.length() > 47) safeCmd = safeCmd.substring(0, 47);
    String safeId = commandId;
    if (safeId.length() > 64) safeId = safeId.substring(0, 64);

    String ack = String("{\"type\":\"ack\",\"commandId\":\"") + jsonEscape(safeId) +
                 "\",\"deviceCode\":\"" + jsonEscape(device_code_) +
                 "\",\"command\":\"" + jsonEscape(safeCmd) +
                 "\",\"status\":\"" + String(status ? status : "FAILED") +
                 "\",\"detail\":\"" + jsonEscape(safeDetail) +
                 "\",\"ts\":" + String(static_cast<unsigned long>(millis())) + "}";
    if (ack.length() <= 1400) {
      sendWsFrame(0x01, reinterpret_cast<const uint8_t *>(ack.c_str()), ack.length());
    }
  }

  void startWsConnect() {
    client_.stop();
    hs_buf_ = "";
    ws_auth_confirmed_ = false;

    if (!isAuthConfigured()) {
      state_ = WLINK_BACKOFF;
      state_ts_ms_ = millis();
      auth_backoff_ms_ = 10000;
      last_error_ = "AUTH_NOT_CONFIGURED";
      if (!auth_not_configured_logged_) {
        auth_not_configured_logged_ = true;
        Serial.println("[WS] AUTH_NOT_CONFIGURED");
      }
      return;
    }

    client_.setTimeout(1);
    if (!client_.connect(host_.c_str(), port_, 350)) {
      state_ = WLINK_BACKOFF;
      state_ts_ms_ = millis();
      auth_backoff_ms_ = 3000;
      return;
    }
    client_.setNoDelay(true);
    String safePath = sanitizeWsPath(path_);
    String req = String("GET ") + safePath + " HTTP/1.1\r\n" +
                 "Host: " + host_ + ":" + String(port_) + "\r\n" +
                 "Upgrade: websocket\r\n" +
                 "Connection: Upgrade\r\n" +
                 "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n" +
                 "Sec-WebSocket-Version: 13\r\n" +
                 "x-device-code: " + headerSafe(device_code_) + "\r\n" +
                 "x-device-key: " + headerSafe(device_key_) + "\r\n\r\n";
    client_.print(req);
    state_ = WLINK_WS_CONNECTING;
    state_ts_ms_ = millis();
  }

  void sendWsFrame(uint8_t opcode, const uint8_t *payload, size_t len) {
    if (!client_.connected() || len > 1500) return;
    uint8_t hdr[10];
    size_t hlen = 0;
    hdr[hlen++] = static_cast<uint8_t>(0x80 | (opcode & 0x0F));
    if (len < 126) {
      hdr[hlen++] = static_cast<uint8_t>(0x80 | len); // Client -> Server bắt buộc bật bit MASK
    } else {
      hdr[hlen++] = static_cast<uint8_t>(0x80 | 126);
      hdr[hlen++] = static_cast<uint8_t>((len >> 8) & 0xFF);
      hdr[hlen++] = static_cast<uint8_t>(len & 0xFF);
    }
    uint32_t m = esp_random();
    uint8_t mask[4] = {
      static_cast<uint8_t>(m & 0xFF),
      static_cast<uint8_t>((m >> 8) & 0xFF),
      static_cast<uint8_t>((m >> 16) & 0xFF),
      static_cast<uint8_t>((m >> 24) & 0xFF)
    };
    memcpy(hdr + hlen, mask, 4);
    hlen += 4;

    uint8_t out[1514];
    memcpy(out, hdr, hlen);
    for (size_t i = 0; i < len; ++i) {
      out[hlen + i] = payload[i] ^ mask[i & 3];
    }
    client_.write(out, hlen + len);
  }

  void handleIncomingTextMessage(const String &msg) {
    if (msg.startsWith("{")) {
      String msgType = extractJsonStringField(msg, "type");
      if (msgType == "auth_result") {
        bool authOk = false;
        if (extractJsonBoolField(msg, "ok", authOk) && authOk) {
          ws_auth_confirmed_ = true;
          auth_backoff_ms_ = 3000;
          last_error_ = "";
          last_heartbeat_ms_ = millis();
        } else {
          ws_auth_confirmed_ = false;
          last_error_ = "AUTH_REJECTED";
          auth_backoff_ms_ = 10000;
          sendWsFrame(0x08, nullptr, 0);
          client_.stop();
          state_ = WLINK_BACKOFF;
          state_ts_ms_ = millis();
          Serial.println("[WS] Auth rejected -> closed socket");
        }
        return;
      }

      if (msgType == "heartbeat_ack" || msgType == "pong" || msgType == "ack") {
        return;
      }

      String cmdText = extractJsonStringField(msg, "command");
      cmdText.trim();
      if (msgType == "cmd" || cmdText.length() > 0) {
        String cmdId = extractJsonStringField(msg, "commandId");
        cmdId.trim();
        String cmdDeviceCode = extractJsonStringField(msg, "deviceCode");
        cmdDeviceCode.trim();

        if (!ws_auth_confirmed_) {
          sendCommandAck(cmdId, cmdText, "FAILED", "AUTH_REQUIRED");
          return;
        }
        if (cmdDeviceCode.length() > 0 && !cmdDeviceCode.equalsIgnoreCase(device_code_)) {
          sendCommandAck(cmdId, cmdText, "FAILED", "DEVICE_IDENTITY_MISMATCH");
          return;
        }
        if (cmdText.length() == 0) {
          sendCommandAck(cmdId, cmdText, "FAILED", "EMPTY_COMMAND");
          return;
        }

        const CmdHistoryEntry *prior = findCmdHistory(cmdId);
        if (prior != nullptr && isNonIdempotentCommand(cmdText)) {
          sendCommandAck(cmdId, cmdText, prior->status, prior->detail);
          return;
        }
        if (prior != nullptr && strncmp(prior->command, cmdText.c_str(), 47) == 0) {
          sendCommandAck(cmdId, cmdText, prior->status, prior->detail);
          return;
        }

        String detail = "OK";
        bool ok = false;
        if (on_cmd_result_ != nullptr) {
          ok = on_cmd_result_(cmdText, detail);
        } else if (on_cmd_ != nullptr) {
          on_cmd_(cmdText);
          ok = true;
        } else {
          detail = "NO_COMMAND_HANDLER";
        }
        const char *statusStr = ok ? "ACKNOWLEDGED" : "FAILED";
        recordCmdHistory(cmdId, cmdText, statusStr, detail);
        sendCommandAck(cmdId, cmdText, statusStr, detail);
        return;
      }
      return;
    }

    if (!ws_auth_confirmed_) {
      return;
    }
    String detail = "OK";
    bool ok = false;
    if (on_cmd_result_ != nullptr) {
      ok = on_cmd_result_(msg, detail);
      sendCommandAck("", msg, ok ? "ACKNOWLEDGED" : "FAILED", detail);
    } else if (on_cmd_ != nullptr) {
      on_cmd_(msg);
    }
  }

  void pollIncomingWsFrames() {
    while (client_.available() >= 2) {
      int b0 = client_.read();
      int b1 = client_.read();
      if (b0 < 0 || b1 < 0) break;

      uint8_t opcode = static_cast<uint8_t>(b0 & 0x0F);
      bool masked = (b1 & 0x80) != 0;
      size_t len = static_cast<size_t>(b1 & 0x7F);
      if (len == 126) {
        uint8_t extLen[2] = {0};
        if (client_.readBytes(extLen, 2) < 2) {
          client_.stop();
          ws_auth_confirmed_ = false;
          state_ = WLINK_BACKOFF;
          state_ts_ms_ = millis();
          return;
        }
        len = (static_cast<size_t>(extLen[0]) << 8) | static_cast<size_t>(extLen[1]);
      } else if (len == 127) {
        if (ws_auth_confirmed_) {
          sendCommandAck("", "", "FAILED", "FRAME_TOO_LARGE");
        }
        sendWsFrame(0x08, nullptr, 0);
        client_.stop();
        ws_auth_confirmed_ = false;
        state_ = WLINK_BACKOFF;
        state_ts_ms_ = millis();
        return;
      }

      if (len > MAX_WS_RX_PAYLOAD) {
        if (opcode == 0x01 && ws_auth_confirmed_) {
          sendCommandAck("", "", "FAILED", "PAYLOAD_TOO_LARGE");
        }
        sendWsFrame(0x08, nullptr, 0);
        client_.stop();
        ws_auth_confirmed_ = false;
        state_ = WLINK_BACKOFF;
        state_ts_ms_ = millis();
        return;
      }

      uint8_t mask[4] = {0};
      if (masked) {
        if (client_.readBytes(mask, 4) < 4) {
          client_.stop();
          ws_auth_confirmed_ = false;
          state_ = WLINK_BACKOFF;
          state_ts_ms_ = millis();
          return;
        }
      }

      char payload[MAX_WS_RX_PAYLOAD + 1] = {0};
      size_t got = (len > 0) ? client_.readBytes(reinterpret_cast<uint8_t *>(payload), len) : 0;
      if (got < len) {
        client_.stop();
        ws_auth_confirmed_ = false;
        state_ = WLINK_BACKOFF;
        state_ts_ms_ = millis();
        return;
      }
      if (masked) {
        for (size_t i = 0; i < got; ++i) payload[i] ^= mask[i & 3];
      }
      payload[got] = '\0';

      if (opcode == 0x08) { // Close
        client_.stop();
        ws_auth_confirmed_ = false;
        state_ = WLINK_BACKOFF;
        state_ts_ms_ = millis();
        return;
      } else if (opcode == 0x09) { // Ping -> Pong
        last_rx_ms_ = millis();
        sendWsFrame(0x0A, reinterpret_cast<const uint8_t *>(payload), got);
      } else if (opcode == 0x0A) { // Pong
        last_rx_ms_ = millis();
      } else if (opcode == 0x01) { // Text frame
        last_rx_ms_ = millis();
        if (got > 0) {
          String msg(payload);
          msg.trim();
          if (msg.length() > 0) {
            handleIncomingTextMessage(msg);
            if (state_ != WLINK_WS_STREAMING) return;
          }
        }
      }
    }
  }
};
