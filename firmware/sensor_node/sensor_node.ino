// Imarah.tech - Module 3 sensor node: reads the sensors and sends them to the backend over WiFi.
//
// Based on sensor_test_v2 (same wiring):
//   MPU6050 : VCC->3V3, GND->GND, SDA->D21, SCL->D22
//   BME280  : VIN->3V3, GND->GND, SDA->D21, SCL->D22   (shares the I2C wires)
//   Moisture: VCC->3V3, GND->GND, AOUT->D34
//
// Setup:
//   1. Copy secrets.h.example to secrets.h and fill in WiFi, server URL and device key.
//   2. Libraries: "Adafruit BME280 Library" (+ Adafruit Unified Sensor, Adafruit BusIO). WiFi and
//      HTTPClient come with the ESP32 board package.
//   3. Board: ESP32 Dev Module. Serial Monitor: 115200 baud.
//
// How it works:
//   - The MPU6050 is sampled every 10 ms (100 Hz) all the time. Between two sends it keeps the
//     average acceleration (for a steady tilt angle) and the biggest shake.
//   - Every SEND_INTERVAL_MS (1 s) it reads moisture + BME280 and POSTs one JSON reading. The HTTP
//     connection is kept open between sends (keep-alive), so each send takes only a few ms.
//   - If WiFi drops it reconnects by itself; a failed send is logged and the loop carries on.
//   - The blue LED (GPIO2) blinks once after every successful send.
//
// Finding the laptop (its IP changes every time the hotspot restarts):
//   - The laptop is found by NAME with mDNS (e.g. "saad-pc" = saad-pc.local), looked up after
//     every WiFi connect and again after a few failed sends. No re-upload when the IP changes.
//   - Fallback if a hotspot blocks mDNS: type in Serial Monitor (115200, "Newline" line ending)
//       server 192.168.43.10    use this IP (saved in flash, survives power off)
//       server auto             go back to finding the laptop by name
//       status                  show WiFi, server and last send result

#include <WiFi.h>
#include <HTTPClient.h>
#include <ESPmDNS.h>
#include <Preferences.h>
#include <Wire.h>
#include <Adafruit_Sensor.h>
#include <Adafruit_BME280.h>
#include <math.h>

#include "secrets.h"

#define FW_VERSION "1.2"

const unsigned long SEND_INTERVAL_MS = 1000;     // 1 s = real-time dashboard; raise (e.g. 60000) to save data
const unsigned long SAMPLE_INTERVAL_MS = 10;     // MPU6050 sampling, 100 Hz
const unsigned long WIFI_RETRY_MS = 10000;       // how often to retry a lost WiFi connection
const int HTTP_TIMEOUT_MS = 2000;                // short, so a dead server doesn't stall sampling for long
const int FAILS_BEFORE_RELOOKUP = 3;             // failed sends in a row before looking up the laptop again

const int SDA_PIN = 21;
const int SCL_PIN = 22;
const int MOISTURE_PIN = 34;   // ADC1 pin: still works while WiFi is on
const int LED_PIN = 2;
const uint8_t MPU_ADDR = 0x68;

Adafruit_BME280 bme;
bool bmeOK = false;

// ---------- accumulated MPU6050 data between two sends ----------
struct MotionWindow {
  double sumX = 0, sumY = 0, sumZ = 0;  // for the average direction of gravity (tilt)
  double sumMag = 0;                     // for the average total acceleration
  float maxMag = 0, minMag = 100;        // extremes of total acceleration (shake)
  uint32_t n = 0;
  void reset() { *this = MotionWindow(); }
} win;

unsigned long lastSample = 0, lastSend = 0, lastWifiTry = 0;
bool wifiWasConnected = false;

// ---------- where the backend is ----------
Preferences prefs;
IPAddress manualIP;       // set with the "server <ip>" serial command; 0.0.0.0 = not set
IPAddress serverIP;       // the address actually used for sending
bool serverKnown = false;
int failedSends = 0;
int lastHttpCode = 0;
bool mdnsStarted = false;

bool isZero(const IPAddress &ip) { return ip == IPAddress(0, 0, 0, 0); }

void loadManualIP() {
  String saved = prefs.getString("server_ip", "");
  if (!(saved.length() && manualIP.fromString(saved))) manualIP = IPAddress(0, 0, 0, 0);
}

// ---------- helpers ----------
int readReg(uint8_t addr, uint8_t reg) {
  Wire.beginTransmission(addr);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return -1;
  if (Wire.requestFrom(addr, (uint8_t)1) != 1) return -1;
  return Wire.read();
}

void mpuWrite(uint8_t reg, uint8_t val) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(reg);
  Wire.write(val);
  Wire.endTransmission();
}

bool mpuRead(float &ax, float &ay, float &az) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(MPU_ADDR, (uint8_t)6) != 6) return false;
  int16_t x = (Wire.read() << 8) | Wire.read();
  int16_t y = (Wire.read() << 8) | Wire.read();
  int16_t z = (Wire.read() << 8) | Wire.read();
  ax = x / 16384.0f;  // +/-2 g range: 16384 LSB per g
  ay = y / 16384.0f;
  az = z / 16384.0f;
  return true;
}

void setupBME() {
  uint8_t addrs[] = {0x76, 0x77};
  for (uint8_t addr : addrs) {
    int id = readReg(addr, 0xD0);
    if (id < 0) continue;
    if (id == 0x60) {
      bmeOK = bme.begin(addr, &Wire);
      Serial.printf("BME280 at 0x%02X: %s\n", addr, bmeOK ? "OK" : "failed to start");
    } else {
      Serial.printf("Chip at 0x%02X has ID 0x%02X: not a BME280 (0x58 = BMP280, no humidity)\n", addr, id);
    }
    return;
  }
  Serial.println("BME280 not found. Temperature, humidity and pressure will be sent as null.");
}

int readMoisture() {
  long sum = 0;
  for (int i = 0; i < 50; i++) {
    sum += analogRead(MOISTURE_PIN);
    delay(2);
  }
  return sum / 50;
}

// Appends ,"key":value  (or null when the value is missing / not a number).
void addFloat(String &json, const char *key, float v, int digits) {
  json += ",\"";
  json += key;
  json += "\":";
  if (isnan(v) || isinf(v)) json += "null";
  else json += String(v, digits);
}

void addInt(String &json, const char *key, long v, bool valid) {
  json += ",\"";
  json += key;
  json += "\":";
  if (valid) json += String(v);
  else json += "null";
}

// ---------- finding the backend ----------
bool findServer() {
  if (!isZero(manualIP)) {
    serverIP = manualIP;
    serverKnown = true;
    Serial.printf("Server: using manual IP %s (type \"server auto\" to find it by name)\n", serverIP.toString().c_str());
    return true;
  }
  if (!mdnsStarted) mdnsStarted = MDNS.begin(DEVICE_ID);
  if (!mdnsStarted) {
    Serial.println("Server: mDNS failed to start. Fallback: type \"server <laptop-ip>\"");
    serverKnown = false;
    return false;
  }
  Serial.printf("Server: looking up %s.local ...\n", SERVER_HOST);
  IPAddress ip = MDNS.queryHost(SERVER_HOST, 3000);
  if (isZero(ip)) {
    serverKnown = false;
    Serial.printf("Server: %s.local not found. Is the laptop on this hotspot? Fallback: type \"server <laptop-ip>\"\n",
                  SERVER_HOST);
    return false;
  }
  serverIP = ip;
  serverKnown = true;
  Serial.printf("Server: %s.local is %s\n", SERVER_HOST, serverIP.toString().c_str());
  return true;
}

String serverUrl() {
  return "http://" + serverIP.toString() + ":" + String(SERVER_PORT) + "/api/readings";
}

void handleSerial() {
  if (!Serial.available()) return;
  String line = Serial.readStringUntil('\n');
  line.trim();
  if (line.startsWith("server ")) {
    String arg = line.substring(7);
    arg.trim();
    if (arg == "auto") {
      manualIP = IPAddress(0, 0, 0, 0);
      prefs.putString("server_ip", "");
      Serial.println("Manual server IP cleared: finding the laptop by name again.");
    } else if (manualIP.fromString(arg)) {
      prefs.putString("server_ip", arg);
      Serial.printf("Saved: sending to %s from now on (also after power off).\n", arg.c_str());
    } else {
      loadManualIP();  // keep whatever was saved before
      Serial.println("Not an IP address. Example: server 192.168.43.10");
      return;
    }
    failedSends = 0;
    if (WiFi.status() == WL_CONNECTED) findServer();
  } else if (line == "status") {
    Serial.printf("WiFi: %s", WiFi.status() == WL_CONNECTED ? "connected" : "not connected");
    if (WiFi.status() == WL_CONNECTED) Serial.printf(", IP %s, %d dBm", WiFi.localIP().toString().c_str(), WiFi.RSSI());
    Serial.printf("\nServer: %s (%s)\nLast HTTP result: %d, failed sends in a row: %d\n",
                  serverKnown ? serverUrl().c_str() : "unknown",
                  !isZero(manualIP) ? "manual IP" : "found by name", lastHttpCode, failedSends);
  } else if (line.length()) {
    Serial.println("Commands: server <ip> | server auto | status");
  }
}

// ---------- WiFi ----------
void startWifi() {
  Serial.printf("WiFi: connecting to \"%s\"...\n", WIFI_SSID);
  WiFi.disconnect();
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  lastWifiTry = millis();
}

void checkWifi() {
  bool connected = WiFi.status() == WL_CONNECTED;
  if (connected && !wifiWasConnected) {
    Serial.printf("WiFi: connected, IP %s, signal %d dBm\n", WiFi.localIP().toString().c_str(), WiFi.RSSI());
    if (!mdnsStarted) mdnsStarted = MDNS.begin(DEVICE_ID);  // needed before lookups; node shows as node-1.local
    findServer();  // new network = the laptop may have a new IP
  } else if (!connected && wifiWasConnected) {
    Serial.println("WiFi: connection lost, will retry");
  }
  wifiWasConnected = connected;
  if (!connected && millis() - lastWifiTry >= WIFI_RETRY_MS) startWifi();
}

// ---------- sampling + sending ----------
void sampleMotion() {
  float ax, ay, az;
  if (!mpuRead(ax, ay, az)) return;
  float mag = sqrtf(ax * ax + ay * ay + az * az);
  win.sumX += ax;
  win.sumY += ay;
  win.sumZ += az;
  win.sumMag += mag;
  if (mag > win.maxMag) win.maxMag = mag;
  if (mag < win.minMag) win.minMag = mag;
  win.n++;
}

void sendReading() {
  float roll = NAN, pitch = NAN, vib = NAN;
  if (win.n > 0) {
    float ax = win.sumX / win.n, ay = win.sumY / win.n, az = win.sumZ / win.n;
    roll = atan2f(ay, az) * 180.0f / PI;
    pitch = atan2f(-ax, sqrtf(ay * ay + az * az)) * 180.0f / PI;
    // Biggest shake in the window: how far total acceleration moved from its own average.
    // Using the average instead of exactly 1 g cancels the sensor's small calibration offset.
    float avgMag = win.sumMag / win.n;
    vib = fmaxf(win.maxMag - avgMag, avgMag - win.minMag);
  }
  uint32_t samples = win.n;
  win.reset();

  int moisture = readMoisture();
  float temp = NAN, hum = NAN, pres = NAN;
  if (bmeOK) {
    temp = bme.readTemperature();
    hum = bme.readHumidity();
    pres = bme.readPressure() / 100.0f;
  }
  bool wifiOk = WiFi.status() == WL_CONNECTED;

  String json = "{\"device_id\":\"" DEVICE_ID "\"";
  addFloat(json, "roll_deg", roll, 2);
  addFloat(json, "pitch_deg", pitch, 2);
  addFloat(json, "vib_g", vib, 4);
  addInt(json, "moisture_raw", moisture, true);
  addFloat(json, "temp_c", temp, 2);
  addFloat(json, "humidity_pct", hum, 1);
  addFloat(json, "pressure_hpa", pres, 2);
  addInt(json, "rssi_dbm", WiFi.RSSI(), wifiOk);
  json += ",\"fw_version\":\"" FW_VERSION "\"}";

  Serial.printf("TILT %6.2f / %6.2f deg | VIB %.4f g (%u samples) | MOIST %4d | TEMP %.1f C | HUM %.1f %% | PRES %.1f hPa\n",
                roll, pitch, vib, (unsigned)samples, moisture, temp, hum, pres);

  if (!wifiOk) {
    Serial.println("  -> not sent: no WiFi");
    return;
  }
  if (!serverKnown && !findServer()) {
    Serial.println("  -> not sent: laptop not found");
    return;
  }

  static HTTPClient http;  // kept between sends so the TCP connection is reused
  http.setReuse(true);
  http.setTimeout(HTTP_TIMEOUT_MS);
  http.setConnectTimeout(HTTP_TIMEOUT_MS);
  if (!http.begin(serverUrl())) {
    Serial.println("  -> not sent: could not build the server URL");
    return;
  }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", DEVICE_KEY);
  int code = http.POST(json);
  lastHttpCode = code;
  failedSends = code > 0 ? 0 : failedSends + 1;
  if (code == 201) {
    Serial.println("  -> sent (201)");
    digitalWrite(LED_PIN, HIGH);
    delay(40);
    digitalWrite(LED_PIN, LOW);
  } else if (code > 0) {
    Serial.printf("  -> server answered %d: %s\n", code, http.getString().c_str());
    if (code == 401) Serial.println("     (check DEVICE_ID / DEVICE_KEY match backend/.env)");
  } else {
    Serial.printf("  -> send failed: %s (is the backend running on 0.0.0.0, same hotspot, port open?)\n",
                  http.errorToString(code).c_str());
    if (failedSends >= FAILS_BEFORE_RELOOKUP) {
      failedSends = 0;
      Serial.println("     several failures in a row: looking up the laptop again");
      serverKnown = false;  // next send runs findServer() first
    }
  }
  http.end();
}

void setup() {
  Serial.begin(115200);
  Serial.setTimeout(100);  // serial commands: don't block the loop waiting for a line ending
  delay(1000);
  Serial.println("\n=== Imarah.tech sensor node v" FW_VERSION " ===");
  pinMode(LED_PIN, OUTPUT);

  Wire.begin(SDA_PIN, SCL_PIN);
  mpuWrite(0x6B, 0x00);  // wake MPU6050
  mpuWrite(0x1C, 0x00);  // +/-2 g range
  mpuWrite(0x1A, 0x03);  // digital low-pass filter ~44 Hz: removes high-frequency noise
  if (readReg(MPU_ADDR, 0x75) < 0) Serial.println("MPU6050 not responding: tilt and vibration will be null.");
  setupBME();
  analogReadResolution(12);

  prefs.begin("imarah", false);
  loadManualIP();
  if (!isZero(manualIP)) Serial.printf("Manual server IP from flash: %s\n", manualIP.toString().c_str());

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  startWifi();
  Serial.printf("Backend: %s.local port %d, sending every %lu s. Type \"status\" for details.\n", SERVER_HOST, SERVER_PORT,
                SEND_INTERVAL_MS / 1000);
  lastSend = millis();
}

void loop() {
  unsigned long now = millis();
  if (now - lastSample >= SAMPLE_INTERVAL_MS) {
    lastSample = now;
    sampleMotion();
  }
  checkWifi();
  handleSerial();
  if (now - lastSend >= SEND_INTERVAL_MS) {
    lastSend = now;
    sendReading();
  }
}
