from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, Query, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import select

from app import weather
from app.deps import DB, CurrentUser
from app.models import Weather
from app.schemas import WeatherHistoryOut, WeatherOut

router = APIRouter(prefix="/api/weather", tags=["weather"])


@router.get("/latest", response_model=WeatherOut | None)
def latest(_: CurrentUser, db: DB) -> Weather | None:
    return db.scalar(
        select(Weather).where(Weather.ts <= datetime.now(UTC)).order_by(Weather.ts.desc()).limit(1)
    )


@router.get("", response_model=WeatherHistoryOut)
def history(
    _: CurrentUser,
    db: DB,
    from_ts: datetime | None = Query(None, alias="from"),
    to_ts: datetime | None = Query(None, alias="to"),
) -> WeatherHistoryOut:
    to_ts = to_ts or datetime.now(UTC)
    from_ts = from_ts or to_ts - timedelta(hours=24)
    rows = db.scalars(
        select(Weather).where(Weather.ts >= from_ts, Weather.ts <= to_ts).order_by(Weather.ts)
    )
    return WeatherHistoryOut(points=[WeatherOut.model_validate(r) for r in rows])


@router.post("/refresh", status_code=status.HTTP_202_ACCEPTED)
async def refresh(_: CurrentUser) -> dict:
    try:
        n = await run_in_threadpool(weather.refresh)
    except Exception as e:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Weather service unreachable: {e}") from e
    return {"stored": n}
