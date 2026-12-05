// Imarah.tech - Module 3 sensor test v2
// Tests: MPU6050 (tilt + vibration), HW-390 moisture, BME280 (temp, humidity, pressure)
// Wiring:
//   MPU6050 : VCC->3V3, GND->GND, SDA->D21, SCL->D22
//   BME280  : VIN->3V3, GND->GND, SDA->D21, SCL->D22   (shares the I2C wires with MPU6050)
//   Moisture: VCC->3V3, GND->GND, AOUT->D34
// Libraries needed: "Adafruit BME280 Library" (+ the dependencies the IDE offers to install)
// Serial Monitor: 115200 baud.

#include <Wire.h>
#include <Adafruit_Sensor.h>
#include <Adafruit_BME280.h>

const int SDA_PIN = 21;
const int SCL_PIN = 22;
const int MOISTURE_PIN = 34;
const uint8_t MPU_ADDR = 0x68;

Adafruit_BME280 bme;
bool bmeOK = false;

// ---------- I2C scanner ----------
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

// ---------- read one register (used for chip IDs) ----------
int readReg(uint8_t addr, uint8_t reg) {
  Wire.beginTransmission(addr);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return -1;
  if (Wire.requestFrom(addr, (uint8_t)1) != 1) return -1;
  return Wire.read();
}

// ---------- BME280: find it and check it is really a BME280 ----------
void setupBME() {
  uint8_t addrs[] = {0x76, 0x77};
  for (uint8_t addr : addrs) {
    int id = readReg(addr, 0xD0);          // chip ID register
    if (id < 0) continue;                  // nothing at this address
    Serial.printf("Pressure sensor at 0x%02X, chip ID = 0x%02X -> ", addr, id);
    if (id == 0x60) {
      Serial.println("genuine BME280 (temp + humidity + pressure). Good!");
      bmeOK = bme.begin(addr, &Wire);
      if (!bmeOK) Serial.println("  ...but it failed to start. Check soldering.");
    } else if (id == 0x58) {
      Serial.println("this is a BMP280 - it has NO humidity sensor. Exchange it at the shop.");
    } else {
      Serial.println("unknown chip.");
    }
    Serial.println();
    return;
  }
  Serial.println("BME280 not found at 0x76 or 0x77. Check its 4 wires and soldering.\n");
}

// ---------- MPU6050 ----------
void mpuWrite(uint8_t reg, uint8_t val) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(reg);
  Wire.write(val);
  Wire.endTransmission();
}

bool mpuRead(int16_t &ax, int16_t &ay, int16_t &az) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(MPU_ADDR, (uint8_t)6) != 6) return false;
  ax = (Wire.read() << 8) | Wire.read();
  ay = (Wire.read() << 8) | Wire.read();
  az = (Wire.read() << 8) | Wire.read();
  return true;
}

// ---------- Moisture (average of 50 readings) ----------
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
  Serial.println("\n=== Imarah.tech sensor test v2 ===");

  Wire.begin(SDA_PIN, SCL_PIN);
  scanI2C();

  mpuWrite(0x6B, 0x00);   // wake MPU6050
  mpuWrite(0x1C, 0x00);   // +/-2g range

  setupBME();

  analogReadResolution(12);
  Serial.println("Readings every 1 s.\n");
}

void loop() {
  // MPU6050
  int16_t rawX, rawY, rawZ;
  if (mpuRead(rawX, rawY, rawZ)) {
    float ax = rawX / 16384.0, ay = rawY / 16384.0, az = rawZ / 16384.0;
    float roll  = atan2(ay, az) * 180.0 / PI;
    float pitch = atan2(-ax, sqrt(ay * ay + az * az)) * 180.0 / PI;
    float vibration = fabs(sqrt(ax * ax + ay * ay + az * az) - 1.0);
    Serial.printf("TILT %6.1f / %6.1f deg | VIB %.3f g", roll, pitch, vibration);
  } else {
    Serial.print("MPU6050: no response");
  }

  // Moisture
  Serial.printf(" | MOIST %4d", readMoisture());

  // BME280
  if (bmeOK) {
    Serial.printf(" | TEMP %.1f C | HUM %.1f %% | PRES %.1f hPa",
                  bme.readTemperature(), bme.readHumidity(), bme.readPressure() / 100.0);
  } else {
    Serial.print(" | BME280: not running");
  }
  Serial.println();

  delay(1000);
}
