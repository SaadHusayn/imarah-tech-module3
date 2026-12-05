# Imarah.Tech — Module 3: Building Monitoring

An ESP32 sensor node measures tilt, vibration, wall moisture, temperature, humidity and air
pressure, and sends a reading over WiFi every 10 s. A FastAPI backend stores the readings in
Postgres, pulls outdoor weather for Karachi from Open-Meteo, and raises threshold alerts. A
Next.js dashboard shows live values, history charts (sensor next to outdoor weather) and alerts,
behind a login.

```
ESP32 ──WiFi, HTTP POST JSON every 10 s──▶ FastAPI :8003 ──▶ Postgres :5433
                                              ▲   │
                       Open-Meteo (every 30 min)┘   └──▶ Next.js dashboard :3003 (polls every 5 s)
```

| Folder | What |
|---|---|
| `firmware/sensor_node/` | **The sender sketch** (WiFi, auto-reconnect, 100 Hz motion sampling, POST) |
| `firmware/sensor_test*/`, `esp32_test/` | Earlier hardware test sketches |
| `backend/` | FastAPI + SQLAlchemy + Alembic, tests, device simulator |
| `frontend/` | Next.js + TypeScript + Tailwind; UI kit and fonts shared with Module 2 |
| `docs/hardware-handoff.md` | Hardware, wiring, lessons learned |

Ports are chosen so Module 2 (5432 / 8000 / 3000) can run at the same time.

## Run it (Ubuntu)

Needs Docker, [uv](https://docs.astral.sh/uv/) and Node 20+.

```bash
make setup          # once: env files, deps, database
make api            # terminal 1: backend on http://0.0.0.0:8003  (docs: /docs)
make web            # terminal 2: dashboard on http://localhost:3003
```

Sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD` from `backend/.env` (the admin is created on the
first start when there are no users), then change the password under **Settings**.

**Before the ESP32 exists or while it's off:** `make sim` posts fake readings like the firmware
does (`make sim EVENT=tilt`, `shake` or `wet` to trigger an alert after 30 s), and
`make sim-backfill` writes 48 h of fake history so the charts have something to show.

More users: `cd backend && uv run python -m app.cli create-user someone@example.com "Full Name"`.

## Connect the ESP32

1. Laptop and ESP32 on the **same phone hotspot, 2.4 GHz** (university WiFi has a login page the ESP32 can't pass).
2. `make ip` prints the laptop's IP.
3. Copy `firmware/sensor_node/secrets.h.example` to `secrets.h`, fill in:
   - hotspot name and password
   - `SERVER_URL` = `http://<laptop-ip>:8003/api/readings`
   - `DEVICE_KEY` = the `DEVICE_KEY` value in `backend/.env`
4. Open `firmware/sensor_node/sensor_node.ino` in Arduino IDE, board **ESP32 Dev Module**, upload.
5. Serial Monitor (115200) shows `-> sent (201)` every 10 s, the blue LED blinks, and the
   dashboard shows **Online**.

If it fails: `send failed: connection refused/timeout` → backend not running, different network,
or firewall (`sudo ufw allow 8003`). `401` → `DEVICE_KEY`/`DEVICE_ID` don't match `backend/.env`.
Test the backend without the board:

```bash
curl -X POST http://<laptop-ip>:8003/api/readings -H "Content-Type: application/json" \
  -H "X-Device-Key: <DEVICE_KEY>" -d '{"device_id":"node-1","temp_c":29.4}'
```

## What the readings mean

| Reading | Sensor | Notes |
|---|---|---|
| Roll / pitch (°) | MPU6050 | Averaged over each 10 s window. Alerts use the **change from the baseline** (Settings → Tilt baseline). |
| Vibration (g) | MPU6050 | Biggest shake in each 10 s window, sampled at 100 Hz, so knocks between sends are caught. |
| Moisture (raw 0–4095) | HW-390 | **Lower = wetter.** Not calibrated yet (see below). |
| Temperature, humidity, pressure | BME280 | Keep the BME280 away from the ESP32: it warms up 1–2 °C. |
| Outdoor temp, humidity, rain, wind, pressure | Open-Meteo | Hourly, Karachi (24.86, 67.01), stored every 30 min. |

**Moisture calibration (later):** note the raw value with the probe in dry air (e.g. 3200 = 0 %)
and in water (e.g. 1400 = 100 %); every value in between maps linearly to a percentage.
Send those two numbers and the dashboard can show %.

**Alerts:** each rule has a warning and a critical level (Settings → Alert thresholds). An alert
opens when a reading crosses a level, escalates to critical if it gets worse, and resolves once the
value has stayed normal for `ALERT_CLEAR_AFTER_S` (60 s), so a series of shakes is one alert,
not dozens. The default levels are rough: tune them on the test rig.

## API

Full interactive docs at `http://localhost:8003/docs`.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/readings` | `X-Device-Key` | ESP32 sends one reading → `201` |
| GET | `/api/readings/latest` | login | Device status + latest reading |
| GET | `/api/readings?from=&to=` | login | History; long ranges averaged to ≤ 600 points (vibration keeps the peak) |
| GET | `/api/weather/latest`, `/api/weather?from=&to=` | login | Outdoor weather |
| GET | `/api/alerts?state=open\|resolved\|all` | login | Alerts |
| POST | `/api/alerts/{id}/ack` | login | Acknowledge |
| GET/PUT | `/api/devices/{id}/thresholds` | login | Alert levels |
| POST | `/api/devices/{id}/baseline` | login | Save the current tilt as the baseline |
| POST | `/api/auth/login`, `/logout`, `/change-password`; GET `/api/auth/me` | | Session in an httpOnly cookie |

The dashboard calls the API through Next.js (`/api/*` is proxied), so the login cookie is
first-party and no CORS setup is needed.

## Checks

```bash
make test   # backend tests (uses the imarah_m3_test database in the same container)
make lint   # ruff + eslint + TypeScript
```

## Linking from the main Imarah.Tech site

Point the main site's Module 3 link at this dashboard's URL. The sidebar's "Imarah.Tech home"
link goes back to `NEXT_PUBLIC_MAIN_SITE_URL` (`frontend/.env.local`).
