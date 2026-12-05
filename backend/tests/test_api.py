from datetime import UTC, datetime, timedelta

from app.db import SessionLocal
from app.models import Reading
from app.weather import parse_response
from tests.conftest import post_reading

FULL = {
    "roll_deg": 1.2,
    "pitch_deg": -0.8,
    "vib_g": 0.004,
    "moisture_raw": 2850,
    "temp_c": 29.4,
    "humidity_pct": 61.2,
    "pressure_hpa": 1009.8,
    "fw_version": "0.3",
}


# ---------- auth ----------
def test_login_and_me(client):
    assert client.get("/api/auth/me").status_code == 401
    bad = client.post("/api/auth/login", json={"email": "admin@test.local", "password": "nope"})
    assert bad.status_code == 401
    ok = client.post(
        "/api/auth/login", json={"email": "ADMIN@test.local", "password": "admin-pass-123"}
    )
    assert ok.status_code == 200
    assert client.get("/api/auth/me").json()["email"] == "admin@test.local"
    client.post("/api/auth/logout")
    assert client.get("/api/auth/me").status_code == 401


def test_data_endpoints_need_login(client):
    for path in ["/api/readings/latest", "/api/readings", "/api/alerts", "/api/weather/latest"]:
        assert client.get(path).status_code == 401, path


def test_change_password(authed):
    r = authed.post(
        "/api/auth/change-password", json={"current_password": "x", "new_password": "newpass123"}
    )
    assert r.status_code == 400
    r = authed.post(
        "/api/auth/change-password",
        json={"current_password": "admin-pass-123", "new_password": "newpass123"},
    )
    assert r.status_code == 204
    authed.post("/api/auth/logout")
    r = authed.post("/api/auth/login", json={"email": "admin@test.local", "password": "newpass123"})
    assert r.status_code == 200


# ---------- ingest ----------
def test_ingest_requires_device_key(client):
    r = client.post("/api/readings", json={"device_id": "node-1", **FULL})
    assert r.status_code == 401
    r = client.post("/api/readings", json={"device_id": "node-1"}, headers={"X-Device-Key": "bad"})
    assert r.status_code == 401
    r = client.post(
        "/api/readings", json={"device_id": "ghost"}, headers={"X-Device-Key": "test-device-key"}
    )
    assert r.status_code == 401


def test_ingest_and_latest(authed):
    r = post_reading(authed, **FULL)
    assert r.status_code == 201
    latest = authed.get("/api/readings/latest").json()
    assert latest["device"]["online"] is True
    assert latest["device"]["fw_version"] == "0.3"
    assert latest["reading"]["moisture_raw"] == 2850
    assert latest["reading"]["tilt_change_deg"] is None  # no baseline yet


def test_ingest_accepts_partial_reading(authed):
    # BME280 failed: only the MPU and moisture values arrive.
    assert post_reading(authed, roll_deg=0.5, pitch_deg=0.1, moisture_raw=3000).status_code == 201
    assert post_reading(authed, temp_c=200).status_code == 422  # out of physical range


# ---------- baseline + tilt ----------
def test_baseline_from_latest_and_tilt_alert(authed):
    assert authed.post("/api/devices/node-1/baseline", json={}).status_code == 409  # no data yet
    post_reading(authed, roll_deg=1.0, pitch_deg=-1.0)
    dev = authed.post("/api/devices/node-1/baseline", json={}).json()
    assert dev["baseline_roll_deg"] == 1.0

    post_reading(authed, roll_deg=2.5, pitch_deg=-1.0)  # +1.5 deg -> warning
    alerts = authed.get("/api/alerts?state=open").json()
    assert [(a["kind"], a["severity"]) for a in alerts] == [("tilt", "warning")]

    post_reading(authed, roll_deg=4.5, pitch_deg=-1.0)  # +3.5 deg -> escalates
    alerts = authed.get("/api/alerts?state=open").json()
    assert len(alerts) == 1 and alerts[0]["severity"] == "critical"
    assert alerts[0]["peak_value"] == 3.5

    post_reading(authed, roll_deg=1.1, pitch_deg=-1.0)  # back to normal
    assert authed.get("/api/alerts?state=open").json() == []
    assert len(authed.get("/api/alerts?state=resolved").json()) == 1


def test_tilt_wraps_around_180(authed):
    post_reading(authed, roll_deg=179.5, pitch_deg=0)
    authed.post("/api/devices/node-1/baseline", json={})
    post_reading(authed, roll_deg=-179.8, pitch_deg=0)  # only 0.7 deg away
    assert authed.get("/api/readings/latest").json()["reading"]["tilt_change_deg"] < 1
    assert authed.get("/api/alerts?state=open").json() == []


# ---------- other alerts ----------
def test_moisture_alert_fires_below_threshold(authed):
    post_reading(authed, moisture_raw=2000)  # default warning 2200, critical 1800
    a = authed.get("/api/alerts?state=open").json()
    assert a[0]["kind"] == "moisture" and a[0]["severity"] == "warning"
    post_reading(authed, moisture_raw=1500)
    assert authed.get("/api/alerts?state=open").json()[0]["peak_value"] == 1500


def test_ack_and_escalation_clears_ack(authed):
    post_reading(authed, vib_g=0.08)
    alert = authed.get("/api/alerts?state=open").json()[0]
    acked = authed.post(f"/api/alerts/{alert['id']}/ack").json()
    assert acked["acknowledged_at"] is not None
    post_reading(authed, vib_g=0.2)
    again = authed.get("/api/alerts?state=open").json()[0]
    assert again["severity"] == "critical" and again["acknowledged_at"] is None


def test_alert_waits_before_resolving(authed):
    from app.config import get_settings

    s = get_settings()
    s.alert_clear_after_s = 60
    try:
        post_reading(authed, vib_g=0.2)
        post_reading(authed, vib_g=0.001)  # normal again, but only for a moment
        post_reading(authed, vib_g=0.1)  # another burst: same alert, not a new one
        post_reading(authed, vib_g=0.001)
        alerts = authed.get("/api/alerts").json()
        assert len(alerts) == 1 and alerts[0]["resolved_at"] is None
        assert alerts[0]["peak_value"] == 0.2
    finally:
        s.alert_clear_after_s = 0


def test_missing_value_keeps_alert_open(authed):
    post_reading(authed, humidity_pct=95)
    post_reading(authed, roll_deg=0, pitch_deg=0)  # no humidity this time
    assert len(authed.get("/api/alerts?state=open").json()) == 1


def test_thresholds_update_and_validation(authed):
    rules = authed.get("/api/devices/node-1/thresholds").json()
    assert {r["kind"] for r in rules} == {
        "tilt",
        "vibration",
        "moisture",
        "humidity",
        "temperature",
    }

    bad = authed.put(
        "/api/devices/node-1/thresholds",
        json={"rules": {"moisture": {"enabled": True, "warning": 1800, "critical": 2200}}},
    )
    assert bad.status_code == 422  # for "below" rules critical must be lower

    ok = authed.put(
        "/api/devices/node-1/thresholds",
        json={"rules": {"temperature": {"enabled": True, "warning": 30, "critical": 35}}},
    )
    assert ok.status_code == 200
    post_reading(authed, temp_c=31)
    assert authed.get("/api/alerts?state=open").json()[0]["kind"] == "temperature"

    authed.put(
        "/api/devices/node-1/thresholds",
        json={"rules": {"temperature": {"enabled": False, "warning": 30, "critical": 35}}},
    )
    post_reading(authed, temp_c=33)
    assert authed.get("/api/alerts?state=open").json() == []  # disabled rule resolves


# ---------- history ----------
def _insert_history(n: int, step_s: int) -> None:
    now = datetime.now(UTC)
    with SessionLocal() as db:
        db.add_all(
            Reading(
                device_id="node-1",
                ts=now - timedelta(seconds=step_s * i),
                roll_deg=1.0,
                pitch_deg=0.0,
                vib_g=0.3 if i == 5 else 0.01,
                temp_c=30.0,
            )
            for i in range(n)
        )
        db.commit()


def test_history_raw_when_small(authed):
    _insert_history(50, 60)
    h = authed.get("/api/readings").json()
    assert h["bucket_s"] == 0 and len(h["points"]) == 50


def test_history_buckets_keep_vibration_peak(authed):
    _insert_history(2000, 30)  # ~16.7 h of 30-s data
    h = authed.get("/api/readings").json()
    assert h["bucket_s"] > 0
    assert len(h["points"]) <= 600
    assert max(p["vib_g"] for p in h["points"]) == 0.3
    assert sum(p["samples"] for p in h["points"]) == 2000


def test_history_range_validation(authed):
    now = datetime.now(UTC)
    params = {"from": now.isoformat(), "to": (now - timedelta(hours=1)).isoformat()}
    assert authed.get("/api/readings", params=params).status_code == 422


# ---------- weather ----------
def test_weather_parse_skips_forecast():
    now = datetime(2026, 12, 5, 10, 20, tzinfo=UTC)
    data = {
        "hourly": {
            "time": ["2026-12-05T09:00", "2026-12-05T10:00", "2026-12-05T11:00"],
            "temperature_2m": [25.0, 26.0, 27.0],
            "relative_humidity_2m": [60, 61, 62],
            "precipitation": [0, 0.4, 0],
            "wind_speed_10m": [5, 6, 7],
            "surface_pressure": [1010, 1010, 1010],
            "weather_code": [1, 61, 1],
        },
        "current": {"time": "2026-12-05T10:15", "temperature_2m": 26.3, "precipitation": 0.1},
    }
    rows = parse_response(data, now)
    assert [r["ts"].hour for r in rows] == [9, 10, 10]
    assert rows[1]["rain_mm"] == 0.4
    assert rows[2]["temp_c"] == 26.3


# ---------- live stream ----------
def test_stream_requires_login(client):
    assert client.get("/api/stream").status_code == 401


def test_hub_delivers_from_worker_thread():
    import asyncio
    import threading

    from app.live import Hub

    async def run():
        hub = Hub()
        hub.loop = asyncio.get_running_loop()
        q = hub.subscribe()
        threading.Thread(target=hub.publish, args=("reading", {"x": 1})).start()
        msg = await asyncio.wait_for(q.get(), timeout=2)
        hub.unsubscribe(q)
        return msg

    assert asyncio.run(run()) == 'event: reading\ndata: {"x": 1}\n\n'


def test_ingest_publishes_reading_and_alert_events(authed, monkeypatch):
    from app.routers import readings

    sent = []
    monkeypatch.setattr(readings.hub, "publish", lambda event, data: sent.append((event, data)))
    post_reading(authed, vib_g=0.2, temp_c=29)
    assert [e for e, _ in sent] == ["reading", "alerts"]
    assert sent[0][1]["reading"]["temp_c"] == 29 and sent[0][1]["open_alerts"] == 1
    sent.clear()
    post_reading(authed, vib_g=0.2)  # same open alert, nothing changed
    assert [e for e, _ in sent] == ["reading"]
