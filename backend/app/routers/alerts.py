from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import select

from app.deps import DB, CurrentUser
from app.models import Alert
from app.schemas import AlertOut

router = APIRouter(prefix="/api/alerts", tags=["alerts"])


@router.get("", response_model=list[AlertOut])
def list_alerts(
    _: CurrentUser,
    db: DB,
    state: Literal["open", "resolved", "all"] = "all",
    device_id: str | None = None,
    limit: int = Query(100, ge=1, le=500),
) -> list[Alert]:
    stmt = select(Alert)
    if device_id:
        stmt = stmt.where(Alert.device_id == device_id)
    if state == "open":
        stmt = stmt.where(Alert.resolved_at.is_(None))
    elif state == "resolved":
        stmt = stmt.where(Alert.resolved_at.is_not(None))
    # Open ones first, then newest.
    stmt = stmt.order_by(Alert.resolved_at.is_not(None), Alert.started_at.desc()).limit(limit)
    return list(db.scalars(stmt))


@router.post("/{alert_id}/ack", response_model=AlertOut)
def acknowledge(alert_id: int, user: CurrentUser, db: DB) -> Alert:
    alert = db.get(Alert, alert_id)
    if alert is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Alert not found")
    if alert.acknowledged_at is None:
        alert.acknowledged_at = datetime.now(UTC)
        alert.acknowledged_by = user.id
        db.commit()
    return alert
