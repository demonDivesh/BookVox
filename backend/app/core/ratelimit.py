import threading
import time
from collections import defaultdict, deque

from fastapi import Depends, Request

from app.core.errors import RateLimited


class RateLimiter:
    def __init__(self) -> None:
        self._hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, bucket: str, key: str, limit: int, window: float = 60.0) -> None:
        now = time.monotonic()
        with self._lock:
            dq = self._hits[(bucket, key)]
            while dq and now - dq[0] > window:
                dq.popleft()
            if len(dq) >= limit:
                retry = max(1, int(window - (now - dq[0])))
                raise RateLimited("Too many requests. Please slow down.",
                                  headers={"Retry-After": str(retry)}, details={"retry_after_s": retry})
            dq.append(now)


def rate_limit(bucket: str, setting: str):
    def dep(request: Request) -> None:
        limit = getattr(request.app.state.settings, setting)
        client = request.client.host if request.client else "local"
        request.app.state.rate_limiter.check(bucket, client, limit)

    return Depends(dep)
