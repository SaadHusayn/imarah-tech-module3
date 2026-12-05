import asyncio
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import APIRouter, Cookie, HTTPException, Request, status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse

from app.config import get_settings
from app.db import SessionLocal
from app.live import hub
from app.models import User
from app.security import decode_session_token

router = APIRouter(prefix="/api", tags=["stream"])

HEARTBEAT_S = 15


def _user_ok(token: str | None) -> bool:
    # Own short session: the stream stays open for hours and must not hold a DB connection.
    user_id = decode_session_token(token) if token else None
    if user_id is None:
        return False
    with SessionLocal() as db:
        user = db.get(User, user_id)
        return user is not None and user.is_active


@router.get("/stream")
async def stream(
    request: Request,
    session: Annotated[str | None, Cookie(alias=get_settings().cookie_name)] = None,
) -> StreamingResponse:
    """Server-Sent Events: `reading` with the same body as /api/readings/latest whenever the
    sensor node posts, `alerts` when an alert opens, escalates or resolves."""
    if not await run_in_threadpool(_user_ok, session):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not signed in")

    async def events() -> AsyncIterator[str]:
        q = hub.subscribe()
        try:
            yield "retry: 3000\n: connected\n\n"
            while not await request.is_disconnected():
                try:
                    yield await asyncio.wait_for(q.get(), timeout=HEARTBEAT_S)
                except TimeoutError:
                    yield ": ping\n\n"  # keeps proxies from closing an idle connection
        finally:
            hub.unsubscribe(q)

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )
