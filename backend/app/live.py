"""In-process pub/sub for the live stream (Server-Sent Events).

The ingest endpoint runs in a worker thread, so publishing hands each message to the
event loop thread-safely. Works with one uvicorn process (what we run); several worker
processes would need a shared broker such as Redis or Postgres LISTEN/NOTIFY instead.
"""

import asyncio
import json
from typing import Any


class Hub:
    def __init__(self) -> None:
        self.loop: asyncio.AbstractEventLoop | None = None
        self._subs: set[asyncio.Queue[str]] = set()

    def subscribe(self) -> asyncio.Queue[str]:
        q: asyncio.Queue[str] = asyncio.Queue(maxsize=200)
        self._subs.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue[str]) -> None:
        self._subs.discard(q)

    @staticmethod
    def _put(q: asyncio.Queue[str], msg: str) -> None:
        if q.full():  # a stalled browser tab: drop its oldest message, never block ingest
            q.get_nowait()
        q.put_nowait(msg)

    def publish(self, event: str, data: Any) -> None:
        """Safe to call from any thread."""
        if self.loop is None or not self._subs:
            return
        msg = f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"
        for q in list(self._subs):
            self.loop.call_soon_threadsafe(self._put, q, msg)


hub = Hub()
