from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True)
    full_name: Mapped[str] = mapped_column(String(120))
    password_hash: Mapped[str] = mapped_column(String(255))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Device(Base):
    """A sensor node. Module 3 has one for now, but every reading is keyed by device."""

    __tablename__ = "devices"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    location: Mapped[str] = mapped_column(String(200), default="", server_default="")
    key_hash: Mapped[str] = mapped_column(String(64))
    # Tilt is judged as change from this reference position (set from the dashboard).
    baseline_roll_deg: Mapped[float | None] = mapped_column(Float)
    baseline_pitch_deg: Mapped[float | None] = mapped_column(Float)
    baseline_set_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Alert thresholds; missing keys fall back to app.alerts.DEFAULT_THRESHOLDS.
    thresholds: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    fw_version: Mapped[str | None] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Reading(Base):
    __tablename__ = "readings"
    __table_args__ = (Index("ix_readings_device_ts", "device_id", "ts"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    device_id: Mapped[str] = mapped_column(ForeignKey("devices.id", ondelete="CASCADE"))
    # Set by the server on arrival: the ESP32 has no reliable clock.
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    ts_device: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    roll_deg: Mapped[float | None] = mapped_column(Float)
    pitch_deg: Mapped[float | None] = mapped_column(Float)
    vib_g: Mapped[float | None] = mapped_column(Float)
    moisture_raw: Mapped[int | None] = mapped_column(Integer)
    temp_c: Mapped[float | None] = mapped_column(Float)
    humidity_pct: Mapped[float | None] = mapped_column(Float)
    pressure_hpa: Mapped[float | None] = mapped_column(Float)
    rssi_dbm: Mapped[int | None] = mapped_column(Integer)
    fw_version: Mapped[str | None] = mapped_column(String(32))


class Weather(Base):
    """Outdoor weather from Open-Meteo: hourly rows plus the 15-min 'current' rows."""

    __tablename__ = "weather"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), unique=True, index=True)
    temp_c: Mapped[float | None] = mapped_column(Float)
    humidity_pct: Mapped[float | None] = mapped_column(Float)
    rain_mm: Mapped[float | None] = mapped_column(Float)
    wind_kmh: Mapped[float | None] = mapped_column(Float)
    pressure_hpa: Mapped[float | None] = mapped_column(Float)
    weather_code: Mapped[int | None] = mapped_column(Integer)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Alert(Base):
    """One open alert per (device, kind) at a time; resolved when the value is back to normal."""

    __tablename__ = "alerts"
    __table_args__ = (Index("ix_alerts_device_open", "device_id", "resolved_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    device_id: Mapped[str] = mapped_column(ForeignKey("devices.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(
        String(32)
    )  # tilt | vibration | moisture | humidity | temperature
    severity: Mapped[str] = mapped_column(String(16))  # warning | critical (highest reached)
    message: Mapped[str] = mapped_column(String(300))
    value: Mapped[float] = mapped_column(Float)  # latest value while open
    peak_value: Mapped[float] = mapped_column(Float)  # worst value while open
    threshold: Mapped[float] = mapped_column(Float)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    acknowledged_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
