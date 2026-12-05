"""Basic threshold alerts, evaluated on every incoming reading.

Each rule maps one reading value to none / warning / critical. There is at most one open
alert per (device, kind): it is created when the value crosses a threshold, keeps the
highest severity and the worst value reached, and is resolved once the value has been
normal for ALERT_CLEAR_AFTER_S seconds.
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Alert, Device, Reading

Direction = Literal["above", "below"]
Severity = Literal["warning", "critical"]


@dataclass(frozen=True)
class Rule:
    kind: str  # alert kind, also the thresholds key
    label: str
    unit: str
    direction: Direction  # "above": bad when value >= threshold; "below": bad when <=
    help: str


RULES: list[Rule] = [
    Rule(
        "tilt",
        "Tilt change",
        "°",
        "above",
        "Largest change in roll or pitch from the baseline position.",
    ),
    Rule("vibration", "Vibration", "g", "above", "Biggest shake between two readings."),
    Rule(
        "moisture",
        "Wall moisture (raw)",
        "",
        "below",
        "Raw ADC value. Lower means wetter, so the alert fires when it drops below.",
    ),
    Rule("humidity", "Indoor humidity", "%", "above", "Relative humidity at the sensor."),
    Rule("temperature", "Indoor temperature", "°C", "above", "Temperature at the sensor."),
]
RULES_BY_KIND = {r.kind: r for r in RULES}

DEFAULT_THRESHOLDS: dict[str, dict] = {
    "tilt": {"enabled": True, "warning": 1.0, "critical": 3.0},
    "vibration": {"enabled": True, "warning": 0.05, "critical": 0.15},
    "moisture": {"enabled": True, "warning": 2200, "critical": 1800},
    "humidity": {"enabled": True, "warning": 75, "critical": 90},
    "temperature": {"enabled": True, "warning": 40, "critical": 50},
}


def effective_thresholds(device: Device) -> dict[str, dict]:
    saved = device.thresholds or {}
    return {k: {**v, **saved.get(k, {})} for k, v in DEFAULT_THRESHOLDS.items()}


def angle_diff(a: float, b: float) -> float:
    """Smallest signed difference between two angles in degrees (handles the ±180 wrap)."""
    return (a - b + 180.0) % 360.0 - 180.0


def tilt_change(device: Device, roll: float | None, pitch: float | None) -> float | None:
    if roll is None or pitch is None:
        return None
    if device.baseline_roll_deg is None or device.baseline_pitch_deg is None:
        return None
    return max(
        abs(angle_diff(roll, device.baseline_roll_deg)),
        abs(angle_diff(pitch, device.baseline_pitch_deg)),
    )


def rule_value(rule: Rule, device: Device, r: Reading) -> float | None:
    match rule.kind:
        case "tilt":
            return tilt_change(device, r.roll_deg, r.pitch_deg)
        case "vibration":
            return r.vib_g
        case "moisture":
            return None if r.moisture_raw is None else float(r.moisture_raw)
        case "humidity":
            return r.humidity_pct
        case "temperature":
            return r.temp_c
    return None


def classify(rule: Rule, value: float, t: dict) -> tuple[Severity, float] | None:
    """Returns (severity, threshold crossed) or None when the value is normal."""
    crit, warn = float(t["critical"]), float(t["warning"])
    if rule.direction == "above":
        if value >= crit:
            return "critical", crit
        if value >= warn:
            return "warning", warn
    else:
        if value <= crit:
            return "critical", crit
        if value <= warn:
            return "warning", warn
    return None


def _fmt(v: float) -> str:
    return f"{v:.3f}".rstrip("0").rstrip(".") if abs(v) < 10 else f"{v:.1f}"


def _message(rule: Rule, severity: Severity, value: float, threshold: float) -> str:
    word = "above" if rule.direction == "above" else "below"
    return (
        f"{rule.label} {_fmt(value)}{rule.unit} is {word} the {severity} level "
        f"({_fmt(threshold)}{rule.unit})"
    )


def _worse(rule: Rule, a: float, b: float) -> float:
    return max(a, b) if rule.direction == "above" else min(a, b)


def evaluate_reading(db: Session, device: Device, reading: Reading, now: datetime) -> bool:
    """Updates alerts for one reading. Returns True if an alert opened, escalated or resolved."""
    thresholds = effective_thresholds(device)
    clear_after_s = get_settings().alert_clear_after_s
    changed = False
    open_alerts = {
        a.kind: a
        for a in db.scalars(
            select(Alert).where(Alert.device_id == device.id, Alert.resolved_at.is_(None))
        )
    }

    for rule in RULES:
        t = thresholds[rule.kind]
        value = rule_value(rule, device, reading)
        current = open_alerts.get(rule.kind)

        if value is None:
            continue  # sensor missing this time: leave any open alert as it is
        hit = classify(rule, value, t) if t.get("enabled", True) else None

        if hit is None:
            if current is not None:
                current.value = value
                # Resolve only after the value has stayed normal for a while, so a
                # flickering signal (e.g. vibration bursts) stays one alert, not dozens.
                if (now - current.last_seen_at).total_seconds() >= clear_after_s:
                    current.resolved_at = now
                    changed = True
            continue

        severity, threshold = hit
        if current is None:
            changed = True
            db.add(
                Alert(
                    device_id=device.id,
                    kind=rule.kind,
                    severity=severity,
                    message=_message(rule, severity, value, threshold),
                    value=value,
                    peak_value=value,
                    threshold=threshold,
                    started_at=now,
                    last_seen_at=now,
                )
            )
            continue

        current.value = value
        current.peak_value = _worse(rule, current.peak_value, value)
        current.last_seen_at = now
        if severity == "critical" and current.severity == "warning":
            # Escalation: needs a fresh look even if the warning was acknowledged.
            current.severity = "critical"
            changed = True
            current.threshold = threshold
            current.message = _message(rule, severity, value, threshold)
            current.acknowledged_at = None
            current.acknowledged_by = None

    return changed
