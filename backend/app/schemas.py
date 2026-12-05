from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------- auth ----------
class LoginIn(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=1, max_length=200)


class UserOut(ORM):
    id: int
    email: str
    full_name: str


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=8, max_length=200)


# ---------- readings ----------
class ReadingIn(BaseModel):
    """What the ESP32 sends. Every sensor value is optional: a failed sensor sends null."""

    device_id: str = Field(min_length=1, max_length=64)
    roll_deg: float | None = Field(None, ge=-180, le=180)
    pitch_deg: float | None = Field(None, ge=-90, le=90)
    vib_g: float | None = Field(None, ge=0, le=16)
    moisture_raw: int | None = Field(None, ge=0, le=4095)
    temp_c: float | None = Field(None, ge=-40, le=85)
    humidity_pct: float | None = Field(None, ge=0, le=100)
    pressure_hpa: float | None = Field(None, ge=300, le=1100)
    rssi_dbm: int | None = Field(None, ge=-127, le=0)
    fw_version: str | None = Field(None, max_length=32)
    ts_device: datetime | None = None


class ReadingAck(BaseModel):
    id: int
    ts: datetime


class ReadingOut(ORM):
    ts: datetime
    roll_deg: float | None
    pitch_deg: float | None
    vib_g: float | None
    moisture_raw: int | None
    temp_c: float | None
    humidity_pct: float | None
    pressure_hpa: float | None
    rssi_dbm: int | None
    fw_version: str | None
    tilt_change_deg: float | None = None


class HistoryPoint(BaseModel):
    ts: datetime
    roll_deg: float | None
    pitch_deg: float | None
    tilt_change_deg: float | None
    vib_g: float | None  # peak within the bucket (a short shake must not be averaged away)
    moisture_raw: float | None
    temp_c: float | None
    humidity_pct: float | None
    pressure_hpa: float | None
    samples: int


class HistoryOut(BaseModel):
    device_id: str
    from_ts: datetime
    to_ts: datetime
    bucket_s: int  # 0 = raw readings, otherwise the averaging window
    points: list[HistoryPoint]


# ---------- devices ----------
class DeviceOut(ORM):
    id: str
    name: str
    location: str
    fw_version: str | None
    last_seen_at: datetime | None
    online: bool
    offline_after_s: int
    baseline_roll_deg: float | None
    baseline_pitch_deg: float | None
    baseline_set_at: datetime | None


class LatestOut(BaseModel):
    device: DeviceOut
    reading: ReadingOut | None
    open_alerts: int


class DeviceUpdateIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    location: str = Field("", max_length=200)


class BaselineIn(BaseModel):
    """Leave both empty to use the latest reading as the baseline."""

    roll_deg: float | None = Field(None, ge=-180, le=180)
    pitch_deg: float | None = Field(None, ge=-90, le=90)


# ---------- thresholds ----------
class ThresholdRuleIn(BaseModel):
    enabled: bool = True
    warning: float
    critical: float


class ThresholdRuleOut(ThresholdRuleIn):
    kind: str
    label: str
    unit: str
    direction: Literal["above", "below"]
    help: str


class ThresholdsIn(BaseModel):
    rules: dict[str, ThresholdRuleIn]

    @model_validator(mode="after")
    def _known_kinds(self) -> "ThresholdsIn":
        from app.alerts import RULES_BY_KIND

        unknown = set(self.rules) - set(RULES_BY_KIND)
        if unknown:
            raise ValueError(f"Unknown alert kinds: {', '.join(sorted(unknown))}")
        for kind, r in self.rules.items():
            rule = RULES_BY_KIND[kind]
            ok = r.critical > r.warning if rule.direction == "above" else r.critical < r.warning
            if not ok:
                word = "above" if rule.direction == "above" else "below"
                raise ValueError(
                    f"{rule.label}: the critical level must be {word} the warning level"
                )
        return self


# ---------- alerts ----------
class AlertOut(ORM):
    id: int
    device_id: str
    kind: str
    severity: Literal["warning", "critical"]
    message: str
    value: float
    peak_value: float
    threshold: float
    started_at: datetime
    last_seen_at: datetime
    resolved_at: datetime | None
    acknowledged_at: datetime | None


# ---------- weather ----------
class WeatherOut(ORM):
    ts: datetime
    temp_c: float | None
    humidity_pct: float | None
    rain_mm: float | None
    wind_kmh: float | None
    pressure_hpa: float | None
    weather_code: int | None


class WeatherHistoryOut(BaseModel):
    points: list[WeatherOut]
