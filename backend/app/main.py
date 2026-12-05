import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.bootstrap import bootstrap
from app.config import get_settings
from app.live import hub
from app.routers import alerts, auth, devices, readings, stream, weather
from app.weather import weather_loop

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    await asyncio.to_thread(bootstrap)
    hub.loop = asyncio.get_running_loop()  # lets worker threads publish live events
    task = asyncio.create_task(weather_loop()) if get_settings().weather_enabled else None
    yield
    if task:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task


app = FastAPI(
    title="Imarah.Tech Module 3: Building Monitoring API",
    version="0.1.0",
    lifespan=lifespan,
)

for r in (auth, readings, devices, alerts, weather, stream):
    app.include_router(r.router)


@app.get("/api/health", tags=["health"])
def health() -> dict:
    return {"status": "ok"}
