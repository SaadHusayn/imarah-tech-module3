// Imarah.tech - bare ESP32 test (nothing else connected)
// Checks: upload works, Serial Monitor works, chip info, onboard LED, WiFi radio.
// Serial Monitor: 115200 baud.

#include <WiFi.h>

const int LED_PIN = 2;   // blue onboard LED on most ESP32 DevKit boards

void setup() {
  Serial.begin(115200);
  delay(1000);
  pinMode(LED_PIN, OUTPUT);

  Serial.println("\n=== ESP32 is alive! ===");
  Serial.printf("Chip model : %s (revision %d)\n", ESP.getChipModel(), ESP.getChipRevision());
  Serial.printf("CPU cores  : %d @ %d MHz\n", ESP.getChipCores(), ESP.getCpuFreqMHz());
  Serial.printf("Flash size : %d MB\n", ESP.getFlashChipSize() / (1024 * 1024));
  Serial.printf("MAC address: %s\n", WiFi.macAddress().c_str());

  // WiFi test: scan nearby networks (no password needed)
  Serial.println("\nScanning WiFi networks...");
  WiFi.mode(WIFI_STA);
  int n = WiFi.scanNetworks();
  if (n <= 0) {
    Serial.println("No networks found (WiFi may be faulty, or none nearby).");
  } else {
    Serial.printf("%d networks found:\n", n);
    for (int i = 0; i < n; i++) {
      Serial.printf("  %2d. %-25s signal: %d dBm\n", i + 1, WiFi.SSID(i).c_str(), WiFi.RSSI(i));
    }
  }
  Serial.println("\nNow blinking the blue LED every second...\n");
}

void loop() {
  digitalWrite(LED_PIN, HIGH);
  Serial.println("LED ON");
  delay(1000);
  digitalWrite(LED_PIN, LOW);
  Serial.println("LED OFF");
  delay(1000);
}
