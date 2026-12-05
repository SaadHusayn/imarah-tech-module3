# Imarah.tech: Module 3 (Building Monitoring) handoff

Status as of **4 Dec 2026**: the hardware prototype works. One ESP32 reads 3 sensors (MPU6050, BME280, HW-390 moisture) and prints the readings over USB serial.
**Next job:** send the readings over WiFi to a backend, store them, and show them in the web app (PWA dashboard).

This file holds everything the next person or agent needs: project context, hardware, wiring, tested code, lessons learned, and the spec for the backend and connection work.

---

## 1. Project context

- **Project:** Imarah.tech, Final Year Project, BS CS/AI, FAST-NUCES Karachi (proposal dated 18 Sep 2026).
- **Team:** Hadi Abbas (AI/CV models), Saad Hussain (PWA: backend, database, UI, dashboards), Ayaan Moeen (data, VLM reports, IoT prototype, risk analysis).
- **Platform:** a Progressive Web App (PWA) with 4 modules:
  1. Building health assessment (crack detection with CV + VLM report)
  2. Construction site management
  3. **Building monitoring (this module):** an IoT sensor prototype + weather data, with analysis shown on a dashboard
  4. Urbanization analysis (satellite / geospatial data)
- **Module 3 scope (from the proposal):** a small-scale working prototype that collects structural and environmental readings, combines them with weather data, analyses the building's condition over time, and shows the results on the dashboard.
- **Timeline in the proposal:** Module 3 runs Mar–Apr 2027 (IoT prototype by Ayaan, analysis model by Hadi, dashboard by Saad). The hardware is already done, ahead of schedule.

## 2. What we measure and why

| Reading | Sensor | Unit | Why it matters |
|---|---|---|---|
| Tilt (roll, pitch) | MPU6050 | degrees | Slow leaning means the foundation may be sinking. This is the main structural signal. |
| Vibration | MPU6050 | g (deviation from 1 g) | Shaking from traffic, construction or tremors |
| Wall moisture | HW-390 capacitive | raw ADC 0–4095 (**higher = drier**) | Seepage and salt damage, very common in Karachi |
| Temperature | BME280 | °C | Cracks open and close with heat |
| Humidity | BME280 | %RH | Drives dampness |
| Air pressure | BME280 | hPa | Environmental context |

- **Outdoor weather** (rain, wind, outdoor temperature) is **not** measured by sensors. Get it from a free weather API, e.g. Open-Meteo, for Karachi (lat 24.86, lon 67.01).
- **Crack-width gauge:** dropped. Crack monitoring is handled by the Module 1 computer vision model instead.

## 3. Hardware (bought and tested)

| Part | Details | Notes |
|---|---|---|
| ESP32 dev board | 30-pin DevKit, ESP32-WROOM-32, **CP210x** USB-serial chip (`10c4:ea60`), Micro-USB | WiFi + Bluetooth. Works only on **2.4 GHz** WiFi. |
| MPU6050 | GY-521 board, I2C address **0x68** | Pins soldered. Uses only VCC, GND, SCL, SDA. |
| BME280 | Purple 4-pin board labelled "BME/BMP280" (VIN, GND, SCL, SDA), address **0x76** | **Verified genuine BME280** (chip ID `0x60`), so humidity works. Pins soldered. |
| Soil moisture sensor | Capacitive Soil Moisture Sensor **V2.0.0, HW-390**, pins GND / VCC / AOUT, 3-wire cable with a female end | Works on 3.3 V |
| Breadboard(s), jumper wires (M-M and M-F), **working data USB cable** | | The first cable was faulty; see lessons learned. |

Approximate cost of the parts (PKR, Dec 2026, Pakistani online stores): ESP32 ~1,050–1,250 · MPU6050 ~380–400 · BME280 ~750 · moisture sensor ~150–200, plus breadboard and wires. One complete sensor node costs about Rs 4,000–4,500.

## 4. Final wiring (tested and working)

All sensors share the ESP32's 3.3 V and GND. The MPU6050 and BME280 **share the same two I2C wires** (they have different addresses, 0x68 and 0x76).

| ESP32 pin | MPU6050 | BME280 | Moisture HW-390 |
|---|---|---|---|
| 3V3 | VCC | VIN | VCC |
| GND | GND | GND | GND |
| D21 (GPIO21, SDA) | SDA | SDA | – |
| D22 (GPIO22, SCL) | SCL | SCL | – |
| D34 (GPIO34, analog input) | – | – | AOUT |

- The MPU6050's XDA, XCL, AD0 and INT pins are left unconnected.
- **GPIO34** is an ADC1 pin, which is important: ADC2 pins stop working while WiFi is on. Any future analog sensor must use GPIO32–39 only.
- The ESP32 has two GND pins (one next to 3V3, one next to VIN). Both are the same ground.

## 5. Development setup

- **OS:** Ubuntu 26.04.1 LTS (laptop: HP, Intel AX211)
- **IDE:** Arduino IDE 2.3.11, AppImage
  - Run it with: `./arduino-ide_*.AppImage --no-sandbox` (it needed `sudo apt install libfuse2t64`)
  - USB permission: `sudo usermod -a -G dialout $USER`, then log out and log back in
- **Board package:** "esp32 by Espressif Systems" (Boards Manager). Board: **ESP32 Dev Module**. Port: **/dev/ttyUSB0**
- **Libraries:** Adafruit BME280 Library, plus its dependencies (Adafruit Unified Sensor, Adafruit BusIO)
- **Serial Monitor:** 115200 baud. Press **EN** on the board to restart it and see the output from the start.
- **Upload stuck on `Connecting.....`:** hold the **BOOT** button until the upload starts.

## 6. Firmware in this zip (`firmware/`)

Each sketch is in its own folder because Arduino requires the folder name to match the sketch name.

| Sketch | What it does | Status |
|---|---|---|
| `esp32_test/esp32_test.ino` | Bare-board test: chip info, WiFi scan, blinks the LED on GPIO2 | ✅ Tested |
| `sensor_test/sensor_test.ino` | MPU6050 + moisture. No libraries needed: raw I2C reads, I2C scanner, tilt and vibration maths | ✅ Tested |
| `sensor_test_v2/sensor_test_v2.ino` | **Latest.** All 3 sensors. Checks the BME280 chip ID (0x60 = BME280, 0x58 = BMP280). Prints one line per second. | ✅ Tested, all working |

**How the readings are calculated** (in `sensor_test_v2`):
- **Tilt:** MPU6050 accelerometer at ±2 g (16384 LSB per g).
  - `roll = atan2(ay, az)`
  - `pitch = atan2(-ax, sqrt(ay² + az²))`, in degrees
- **Vibration:** `|sqrt(ax² + ay² + az²) − 1 g|`, which is about 0 when the sensor is still.
- **Moisture:** average of 50 `analogRead(34)` samples, 12-bit. Raw value: **high in air (dry), drops clearly in water.** Not calibrated to % yet.
- **BME280:** Adafruit library, `begin(0x76, &Wire)`. Pressure is converted to hPa.

Example serial output line:
```
TILT    1.2 /   -0.8 deg | VIB 0.004 g | MOIST 2850 | TEMP 29.4 C | HUM 61.2 % | PRES 1009.8 hPa
```
These numbers are only an example of the format; your own readings will differ.

## 7. Lessons learned (read these before debugging)

1. **USB error -71 / board missing from `lsusb`:** the cause was a **bad cable**. The board's red LED was on, so it got power, but the data lines failed. Swapping the cable fixed it immediately. Always try another cable first.
2. **Check that a cable carries data:** if it lets a phone show its files on the laptop, it's a data cable. Charge-only cables are common.
3. **Unplug USB before changing any wire.** The code stays saved on the ESP32 after power is removed, so there's no need to upload it again.
4. **Breadboard rules:** each 5-hole column (A–E or F–J) is one connection, and the middle gap separates the two halves. Long breadboards often have their rails split in the middle; check with a multimeter.
5. **BME280 vs BMP280:** boards sold as "BME280" are often BMP280s, which have no humidity sensor. Verify with the chip ID (register `0xD0`). Ours is genuine.
6. **BME280 self-heating:** it can read 1–2 °C high if placed next to the ESP32. Keep it physically away from the board in the final build.
7. **Moisture sensor:** only the probe part may touch water or the wall; the electronics at the top must stay dry. Seal the PCB edges (nail polish or hot glue) before mounting it on a real wall.
8. **Cheap MEMS sensors are noisy.** They're fine for trends and event detection, not for engineering certification. Say this in the report.
9. **A real building barely changes over a few months.** For the demo, also build a test rig (a beam you can bend, a board you can tilt, a wall sample you can wet) to generate "damage" events.

---

## 8. NEXT TASK: backend + WiFi connection + dashboard

### 8.1 Architecture

```
ESP32  --WiFi, HTTP POST JSON-->  Backend API  -->  Database  -->  PWA dashboard (charts)
                                       ^
                       Weather API (Open-Meteo, Karachi) --+   (fetched by the backend, stored alongside)
```

**Decision pending:** the backend stack for the PWA (Node/Express, Django, FastAPI or Firebase) has not been chosen yet. Module 3 should plug into the **same backend as the main PWA**. For quick local testing, a small FastAPI or Express server on the laptop is fine and can be merged into the main backend later.

### 8.2 Data contract: what the ESP32 sends (proposed)

`POST /api/readings` with header `Content-Type: application/json` and `X-Device-Key: <secret per device>`

```json
{
  "device_id": "node-1",
  "roll_deg": 1.2,
  "pitch_deg": -0.8,
  "vib_g": 0.004,
  "moisture_raw": 2850,
  "temp_c": 29.4,
  "humidity_pct": 61.2,
  "pressure_hpa": 1009.8,
  "fw_version": "0.3"
}
```
These values are only an example of the format.

- The **server adds the timestamp** when it receives the reading, so the ESP32 doesn't need a clock. Optionally, the ESP32 can also send an NTP time as `ts_device`.
- The response should be `201 Created`. Any other status means the ESP32 logs the failure and carries on; it must never stop running.
- **Vibration:** one sample per POST is only a snapshot. Later, the firmware should take a short fast burst (100–200 Hz for a few seconds) and send **RMS and peak vibration plus the dominant frequency**, rather than every sample.

### 8.3 API endpoints the dashboard needs (proposed)

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/readings` | ESP32 sends one reading (requires the device key) |
| GET | `/api/readings/latest?device_id=node-1` | The latest reading, for the live cards |
| GET | `/api/readings?device_id=node-1&from=<ISO>&to=<ISO>` | History, for the charts |
| GET | `/api/weather/latest` | The latest outdoor weather from Open-Meteo, to plot next to the sensor data |

### 8.4 Suggested database table

`readings`:

| Column | Type |
|---|---|
| id | PK |
| device_id | text |
| ts | timestamp, set by the server |
| roll_deg, pitch_deg, vib_g | float |
| moisture_raw | int |
| temp_c, humidity_pct, pressure_hpa | float |
| fw_version | text |

Add an index on `(device_id, ts)`. A separate `weather` table (ts, outdoor_temp_c, outdoor_humidity_pct, rain_mm, wind_kmh) can be filled by a scheduled job every 15–60 min.

### 8.5 ESP32 firmware requirements for the sender (to build next)

Start from `sensor_test_v2.ino` and add:
- **WiFi:** connect with `WiFi.begin(ssid, pass)`, and **reconnect automatically** if the connection drops.
- **Sending:** HTTP POST using `HTTPClient` with a timeout (about 5 s). Build the JSON with ArduinoJson or `snprintf`.
- **Send interval:** **10 s while developing**, **5–15 min in real use**, because slow readings don't need more.
- **Secrets:** keep the WiFi name and password, server URL and device key in a separate `secrets.h` file that is **not committed** to git.
- **Server URL:** use the laptop's LAN IP (e.g. `http://192.168.x.x:8000`), **never `localhost`**. On the ESP32, `localhost` means the ESP32 itself.
- **Status messages:** keep printing to Serial so it's easy to debug.

### 8.6 Testing tips for the connection

- **Use a phone hotspot set to 2.4 GHz.** University WiFi usually has a login page that the ESP32 can't get through.
- **Same network:** the laptop running the server and the ESP32 must be on the same hotspot.
- **Server settings:** bind the server to `0.0.0.0`, not `127.0.0.1`. Open the port on Ubuntu if the firewall is on, e.g. `sudo ufw allow 8000`.
- **Test without the ESP32 first:**
  ```
  curl -X POST http://<laptop-ip>:8000/api/readings -H "Content-Type: application/json" -d '{"device_id":"node-1","temp_c":29.4}'
  ```

### 8.7 Later work (not now)

- **Moisture calibration:** record the raw value in air and in water, and map it to 0–100 %.
- **Analysis model (Hadi's task):** combine the sensor history with weather data, detect trends and anomalies (tilt drift, moisture spikes after rain), and produce a building condition score for the dashboard.
- **Hosting:** deploy the backend online (cloud) so the device works from anywhere, not only on the same hotspot.
- **Final build:** a proper enclosure, power from a 5V phone charger, and the sensors mounted on a wall or test rig.

---

## 9. Reference

- Sensor plan doc (sensor choices, prices, sampling plan): https://claude.ai/artifact/DpqCoteRVwE1nDcaTadhmi
  - Its wiring diagram still includes the crack gauge, which we have since dropped. **The wiring in section 4 of this file is the final version.**
