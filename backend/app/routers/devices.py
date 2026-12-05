from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select

from app.alerts import RULES, effective_thresholds
from app.deps import DB, CurrentUser, get_device_or_404
from app.models import Device, Reading
from app.routers.readings import device_out
from app.schemas import BaselineIn, DeviceOut, DeviceUpdateIn, ThresholdRuleOut, ThresholdsIn

router = APIRouter(prefix="/api/devices", tags=["devices"])


@router.get("", response_model=list[DeviceOut])
def list_devices(_: CurrentUser, db: DB) -> list[DeviceOut]:
    now = datetime.now(UTC)
    return [device_out(d, now) for d in db.scalars(select(Device).order_by(Device.id))]


@router.patch("/{device_id}", response_model=DeviceOut)
def update_device(device_id: str, body: DeviceUpdateIn, _: CurrentUser, db: DB) -> DeviceOut:
    device = get_device_or_404(db, device_id)
    device.name = body.name
    device.location = body.location
    db.commit()
    return device_out(device)


@router.post("/{device_id}/baseline", response_model=DeviceOut)
def set_baseline(device_id: str, body: BaselineIn, _: CurrentUser, db: DB) -> DeviceOut:
    """Store the 'normal' tilt position; tilt alerts measure change from here."""
    device = get_device_or_404(db, device_id)
    roll, pitch = body.roll_deg, body.pitch_deg
    if roll is None or pitch is None:
        latest = db.scalar(
            select(Reading)
            .where(
                Reading.device_id == device.id,
                Reading.roll_deg.is_not(None),
                Reading.pitch_deg.is_not(None),
            )
            .order_by(Reading.ts.desc())
            .limit(1)
        )
        if latest is None:
            raise HTTPException(
                status.HTTP_409_CONFLICT, "No tilt reading yet. Power on the sensor node first."
            )
        roll, pitch = latest.roll_deg, latest.pitch_deg
    device.baseline_roll_deg = roll
    device.baseline_pitch_deg = pitch
    device.baseline_set_at = datetime.now(UTC)
    db.commit()
    return device_out(device)


def _thresholds_out(device: Device) -> list[ThresholdRuleOut]:
    eff = effective_thresholds(device)
    return [
        ThresholdRuleOut(
            kind=r.kind,
            label=r.label,
            unit=r.unit,
            direction=r.direction,
            help=r.help,
            **eff[r.kind],
        )
        for r in RULES
    ]


@router.get("/{device_id}/thresholds", response_model=list[ThresholdRuleOut])
def get_thresholds(device_id: str, _: CurrentUser, db: DB) -> list[ThresholdRuleOut]:
    return _thresholds_out(get_device_or_404(db, device_id))


@router.put("/{device_id}/thresholds", response_model=list[ThresholdRuleOut])
def put_thresholds(
    device_id: str, body: ThresholdsIn, _: CurrentUser, db: DB
) -> list[ThresholdRuleOut]:
    device = get_device_or_404(db, device_id)
    device.thresholds = {
        **(device.thresholds or {}),
        **{k: v.model_dump() for k, v in body.rules.items()},
    }
    db.commit()
    return _thresholds_out(device)
