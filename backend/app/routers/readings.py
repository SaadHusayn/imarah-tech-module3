import math
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import func, literal_column, select, text

from app.alerts import evaluate_reading, tilt_change
from app.config import get_settings
from app.deps import DB, CurrentUser, DeviceKey, authenticate_device, get_device_or_404
from app.live import hub
from app.models import Alert, Device, Reading
from app.schemas import (
    DeviceOut,
    HistoryOut,
    HistoryPoint,
    LatestOut,
    ReadingAck,
    ReadingIn,
    ReadingOut,
)

router = APIRouter(prefix="/api/readings", tags=["readings"])

MAX_POINTS = 600
MAX_RANGE = timedelta(days=90)
# Averaging windows the history endpoint may pick, in seconds.
NICE_BUCKETS = [30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400]


def device_out(device: Device, now: datetime | None = None) -> DeviceOut:
    s = get_settings()
    now = now or datetime.now(UTC)
    online = (
        device.last_seen_at is not None
        and (now - device.last_seen_at).total_seconds() <= s.offline_after_s
    )
    return DeviceOut.model_validate(
        {**device.__dict__, "online": online, "offline_after_s": s.offline_after_s}
    )


@router.post("", response_model=ReadingAck, status_code=status.HTTP_201_CREATED)
def ingest(body: ReadingIn, db: DB, x_device_key: DeviceKey = None) -> ReadingAck:
    """Called by the ESP32. Authenticated by the X-Device-Key header, not a user login."""
    device = authenticate_device(db, body.device_id, x_device_key)
    now = datetime.now(UTC)
    reading = Reading(**body.model_dump(), ts=now)
    db.add(reading)
    device.last_seen_at = now
    if body.fw_version:
        device.fw_version = body.fw_version
    db.flush()
    alerts_changed = evaluate_reading(db, device, reading, now)
    db.commit()
    # Push to open dashboards right away (Server-Sent Events, see routers/stream.py).
    hub.publish("reading", build_latest(db, device, reading).model_dump(mode="json"))
    if alerts_changed:
        hub.publish("alerts", {"device_id": device.id})
    return ReadingAck(id=reading.id, ts=reading.ts)


def build_latest(db: DB, device: Device, reading: Reading | None) -> LatestOut:
    open_alerts = db.scalar(
        select(func.count())
        .select_from(Alert)
        .where(Alert.device_id == device.id, Alert.resolved_at.is_(None))
    )
    out = None
    if reading is not None:
        out = ReadingOut.model_validate(reading)
        out.tilt_change_deg = tilt_change(device, reading.roll_deg, reading.pitch_deg)
    return LatestOut(device=device_out(device), reading=out, open_alerts=open_alerts or 0)


@router.get("/latest", response_model=LatestOut)
def latest(_: CurrentUser, db: DB, device_id: str | None = None) -> LatestOut:
    device = get_device_or_404(db, device_id or get_settings().device_id)
    reading = db.scalar(
        select(Reading).where(Reading.device_id == device.id).order_by(Reading.ts.desc()).limit(1)
    )
    return build_latest(db, device, reading)


def pick_bucket(span_s: float) -> int:
    want = span_s / MAX_POINTS
    return next((b for b in NICE_BUCKETS if b >= want), NICE_BUCKETS[-1])


@router.get("", response_model=HistoryOut)
def history(
    _: CurrentUser,
    db: DB,
    device_id: str | None = None,
    from_ts: datetime | None = Query(None, alias="from"),
    to_ts: datetime | None = Query(None, alias="to"),
) -> HistoryOut:
    """Readings for the charts. Long ranges are averaged into time buckets (≤ ~600 points)."""
    device = get_device_or_404(db, device_id or get_settings().device_id)
    to_ts = (to_ts or datetime.now(UTC)).astimezone(UTC)
    from_ts = (from_ts or to_ts - timedelta(hours=24)).astimezone(UTC)
    if from_ts >= to_ts:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "'from' must be before 'to'")
    if to_ts - from_ts > MAX_RANGE:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Range is limited to 90 days")

    in_range = (
        Reading.device_id == device.id,
        Reading.ts >= from_ts,
        Reading.ts <= to_ts,
    )
    count = db.scalar(select(func.count()).select_from(Reading).where(*in_range)) or 0

    points: list[HistoryPoint] = []
    bucket_s = 0
    if count <= MAX_POINTS:
        for r in db.scalars(select(Reading).where(*in_range).order_by(Reading.ts)):
            points.append(
                HistoryPoint(
                    ts=r.ts,
                    roll_deg=r.roll_deg,
                    pitch_deg=r.pitch_deg,
                    tilt_change_deg=tilt_change(device, r.roll_deg, r.pitch_deg),
                    vib_g=r.vib_g,
                    moisture_raw=r.moisture_raw,
                    temp_c=r.temp_c,
                    humidity_pct=r.humidity_pct,
                    pressure_hpa=r.pressure_hpa,
                    samples=1,
                )
            )
    else:
        bucket_s = pick_bucket((to_ts - from_ts).total_seconds())
        bucket = func.date_bin(
            text(f"interval '{int(bucket_s)} seconds'"),
            Reading.ts,
            literal_column("timestamptz '2000-01-01 00:00:00+00'"),
        ).label("bucket")
        stmt = (
            select(
                bucket,
                func.avg(Reading.roll_deg),
                func.avg(Reading.pitch_deg),
                func.max(Reading.vib_g),
                func.avg(Reading.moisture_raw),
                func.avg(Reading.temp_c),
                func.avg(Reading.humidity_pct),
                func.avg(Reading.pressure_hpa),
                func.count(),
            )
            .where(*in_range)
            .group_by(bucket)
            .order_by(bucket)
        )
        for ts, roll, pitch, vib, moist, temp, hum, pres, n in db.execute(stmt):
            points.append(
                HistoryPoint(
                    ts=ts,
                    roll_deg=_num(roll),
                    pitch_deg=_num(pitch),
                    tilt_change_deg=tilt_change(device, _num(roll), _num(pitch)),
                    vib_g=_num(vib),
                    moisture_raw=_num(moist),
                    temp_c=_num(temp),
                    humidity_pct=_num(hum),
                    pressure_hpa=_num(pres),
                    samples=n,
                )
            )

    return HistoryOut(
        device_id=device.id, from_ts=from_ts, to_ts=to_ts, bucket_s=bucket_s, points=points
    )


def _num(v: object) -> float | None:
    if v is None:
        return None
    f = float(v)  # type: ignore[arg-type]
    return None if math.isnan(f) else round(f, 4)
