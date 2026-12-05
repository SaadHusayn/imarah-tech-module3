"""Fake sensor node, for working on the dashboard without the ESP32.

Live mode posts to the API exactly like the firmware does:
    uv run python scripts/simulate_device.py                      # every 1 s, like the firmware
    uv run python scripts/simulate_device.py --interval 2 --event tilt
Events (start after ~30 s): tilt (slow lean), shake (vibration bursts), wet (moisture drop).

Backfill mode writes past readings straight into the database (the API always stamps
readings with the arrival time, so history can't be sent through it):
    uv run python scripts/simulate_device.py --backfill-hours 48
"""

import argparse
import math
import random
import sys
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import get_settings


def reading(t: float, event: str | None, event_age: float) -> dict:
    """t: unix seconds (drives the daily cycle). event_age: seconds since the event started."""
    day = math.sin(2 * math.pi * ((t / 86400) % 1) - math.pi / 2)  # -1 at midnight, +1 at noon
    roll = 1.2 + random.gauss(0, 0.05)
    pitch = -0.8 + random.gauss(0, 0.05)
    vib = abs(random.gauss(0.004, 0.002))
    moist = 2850 + random.gauss(0, 15)
    if event == "tilt" and event_age > 0:
        roll += min(event_age / 60, 4.0)  # +1 deg per minute, up to 4 deg
    if event == "shake" and event_age > 0 and random.random() < 0.4:
        vib = random.uniform(0.06, 0.25)
    if event == "wet" and event_age > 0:
        moist -= min(event_age * 15, 1300)
    return {
        "device_id": get_settings().device_id,
        "roll_deg": round(roll, 2),
        "pitch_deg": round(pitch, 2),
        "vib_g": round(vib, 4),
        "moisture_raw": int(moist),
        "temp_c": round(29 + 3 * day + random.gauss(0, 0.1), 2),
        "humidity_pct": round(62 - 8 * day + random.gauss(0, 0.4), 1),
        "pressure_hpa": round(
            1009 + 1.5 * math.sin(t / 43200 * math.pi) + random.gauss(0, 0.05), 2
        ),
        "rssi_dbm": random.randint(-70, -55),
        "fw_version": "sim-0.1",
    }


def live(url: str, key: str, interval: float, event: str | None) -> None:
    print(f"Posting to {url}/api/readings every {interval}s (Ctrl+C to stop)")
    start = time.time()
    with httpx.Client(timeout=5) as client:
        while True:
            body = reading(time.time(), event, time.time() - start - 30)
            try:
                r = client.post(f"{url}/api/readings", json=body, headers={"X-Device-Key": key})
                print(
                    r.status_code,
                    {k: body[k] for k in ("roll_deg", "vib_g", "moisture_raw", "temp_c")},
                )
            except httpx.HTTPError as e:
                print("send failed:", e)
            time.sleep(interval)


def backfill(hours: float, step_s: int) -> None:
    from app.db import SessionLocal
    from app.models import Device, Reading

    s = get_settings()
    now = datetime.now(UTC)
    rows = []
    t = now - timedelta(hours=hours)
    while t < now:
        body = reading(t.timestamp(), None, 0)
        body.pop("device_id")
        rows.append(Reading(device_id=s.device_id, ts=t, **body))
        t += timedelta(seconds=step_s)
    with SessionLocal() as db:
        if db.get(Device, s.device_id) is None:
            sys.exit("Device not registered yet: start the API once first.")
        db.add_all(rows)
        db.commit()
    print(f"Inserted {len(rows)} readings over the last {hours} h.")


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--url", default="http://127.0.0.1:8003")
    p.add_argument("--interval", type=float, default=1)
    p.add_argument("--event", choices=["tilt", "shake", "wet"])
    p.add_argument("--backfill-hours", type=float)
    p.add_argument(
        "--backfill-step", type=int, default=60, help="seconds between backfilled readings"
    )
    a = p.parse_args()
    if a.backfill_hours:
        backfill(a.backfill_hours, a.backfill_step)
    else:
        live(a.url, get_settings().device_key, a.interval, a.event)


if __name__ == "__main__":
    main()
