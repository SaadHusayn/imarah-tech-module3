"""Outdoor weather from Open-Meteo (free, no API key).

Each refresh stores the last 2 days of hourly values plus the current 15-minute value,
upserted by timestamp, so gaps fill themselves after the server was off.
"""

import asyncio
import logging
from datetime import UTC, datetime

import httpx
from sqlalchemy.dialects.postgresql import insert

from app.config import get_settings
from app.db import SessionLocal
from app.models import Weather

log = logging.getLogger("imarah.weather")

URL = "https://api.open-meteo.com/v1/forecast"
FIELDS = {
    "temperature_2m": "temp_c",
    "relative_humidity_2m": "humidity_pct",
    "precipitation": "rain_mm",
    "wind_speed_10m": "wind_kmh",
    "surface_pressure": "pressure_hpa",
    "weather_code": "weather_code",
}


def _parse_time(s: str) -> datetime:
    # timezone=GMT makes Open-Meteo return naive ISO times in UTC.
    return datetime.fromisoformat(s).replace(tzinfo=UTC)


def parse_response(data: dict, now: datetime) -> list[dict]:
    rows: dict[datetime, dict] = {}
    hourly = data.get("hourly") or {}
    for i, t in enumerate(hourly.get("time", [])):
        ts = _parse_time(t)
        if ts > now:
            continue  # forecast, not observed yet
        rows[ts] = {
            "ts": ts,
            **{col: hourly.get(src, [None] * (i + 1))[i] for src, col in FIELDS.items()},
        }
    current = data.get("current")
    if current and current.get("time"):
        ts = _parse_time(current["time"])
        rows[ts] = {"ts": ts, **{col: current.get(src) for src, col in FIELDS.items()}}
    return sorted(rows.values(), key=lambda r: r["ts"])


def fetch() -> dict:
    s = get_settings()
    params = {
        "latitude": s.weather_lat,
        "longitude": s.weather_lon,
        "current": ",".join(FIELDS),
        "hourly": ",".join(FIELDS),
        "past_days": 2,
        "forecast_days": 1,
        "timezone": "GMT",
        "wind_speed_unit": "kmh",
    }
    r = httpx.get(URL, params=params, timeout=15)
    r.raise_for_status()
    return r.json()


def store(rows: list[dict]) -> int:
    if not rows:
        return 0
    now = datetime.now(UTC)
    stmt = insert(Weather).values([{**r, "fetched_at": now} for r in rows])
    stmt = stmt.on_conflict_do_update(
        index_elements=[Weather.ts],
        set_={c: stmt.excluded[c] for c in [*FIELDS.values(), "fetched_at"]},
    )
    with SessionLocal() as db:
        db.execute(stmt)
        db.commit()
    return len(rows)


def refresh() -> int:
    rows = parse_response(fetch(), datetime.now(UTC))
    n = store(rows)
    log.info("weather: stored %d rows", n)
    return n


async def weather_loop() -> None:
    interval = max(5, get_settings().weather_interval_min) * 60
    while True:
        try:
            await asyncio.to_thread(refresh)
        except Exception as e:  # network down etc.: try again next round
            log.warning("weather refresh failed: %s", e)
        await asyncio.sleep(interval)
