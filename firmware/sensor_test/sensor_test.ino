// Imarah.tech - Module 3 sensor test
// Tests: MPU6050 (tilt + vibration) and HW-390 moisture sensor
// Wiring: MPU6050 SDA->GPIO21, SCL->GPIO22, VCC->3V3, GND->GND
//         Moisture AOUT->GPIO34, VCC->3V3, GND->GND
// No extra libraries needed. Serial Monitor: 115200 baud.

#include <Wire.h>

const int SDA_PIN = 21;
const int SCL_PIN = 22;
const int MOISTURE_PIN = 34;
const uint8_t MPU_ADDR = 0x68;

// ---------- I2C scanner: lists every device found on the bus ----------
void scanI2C() {
  Serial.println("Scanning I2C bus...");
  int found = 0;
  for (uint8_t addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.printf("  Device found at 0x%02X", addr);
      if (addr == 0x68 || addr == 0x69) Serial.print("  <- MPU6050");
      if (addr == 0x76 || addr == 0x77) Serial.print("  <- BME/BMP280");
      Serial.println();
      found++;
    }
  }
  if (found == 0) Serial.println("  Nothing found! Check SDA/SCL wires and soldering.");
  Serial.println();
}

// ---------- MPU6050 helpers ----------
void mpuWrite(uint8_t reg, uint8_t val) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(reg);
  Wire.write(val);
  Wire.endTransmission();
}

bool mpuRead(int16_t &ax, int16_t &ay, int16_t &az) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B);                       // start of accelerometer data
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(MPU_ADDR, (uint8_t)6) != 6) return false;
  ax = (Wire.read() << 8) | Wire.read();
  ay = (Wire.read() << 8) | Wire.read();
  az = (Wire.read() << 8) | Wire.read();
  return true;
}

// ---------- Moisture: average many readings (ESP32 ADC is noisy) ----------
int readMoisture() {
  long sum = 0;
  for (int i = 0; i < 50; i++) {
    sum += analogRead(MOISTURE_PIN);
    delay(2);
  }
  return sum / 50;
}

void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println("\n=== Imarah.tech sensor test ===");

  Wire.begin(SDA_PIN, SCL_PIN);
  scanI2C();

  // Wake up MPU6050 (it starts in sleep mode)
  mpuWrite(0x6B, 0x00);
  // Accelerometer range +/-2g (most sensitive, best for tilt)
  mpuWrite(0x1C, 0x00);

  // Read chip ID (genuine = 0x68; clones may show 0x70/0x72/0x98 and still work)
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x75);
  Wire.endTransmission(false);
  Wire.requestFrom(MPU_ADDR, (uint8_t)1);
  if (Wire.available()) Serial.printf("MPU6050 WHO_AM_I = 0x%02X\n\n", Wire.read());

  analogReadResolution(12);               // 0 - 4095
  Serial.println("Readings every 0.5 s. Tilt the MPU, tap the table, dip the moisture probe.\n");
}

void loop() {
  int16_t rawX, rawY, rawZ;
  if (mpuRead(rawX, rawY, rawZ)) {
    // Convert to g (at +/-2g range, 16384 = 1g)
    float ax = rawX / 16384.0;
    float ay = rawY / 16384.0;
    float az = rawZ / 16384.0;

    // Tilt angles in degrees
    float roll  = atan2(ay, az) * 180.0 / PI;
    float pitch = atan2(-ax, sqrt(ay * ay + az * az)) * 180.0 / PI;

    // Vibration: how far total acceleration is from 1g (still = about 0)
    float total = sqrt(ax * ax + ay * ay + az * az);
    float vibration = fabs(total - 1.0);

    Serial.printf("TILT  roll: %6.1f deg   pitch: %6.1f deg   |  VIBRATION: %.3f g", roll, pitch, vibration);
  } else {
    Serial.print("MPU6050 not responding - check wiring/soldering");
  }

  int moisture = readMoisture();
  Serial.printf("   |  MOISTURE raw: %4d\n", moisture);

  delay(500);
}
