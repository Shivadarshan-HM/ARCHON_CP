from __future__ import annotations

from dataclasses import dataclass
import logging
import math
import threading
import time
from typing import Protocol

from fastapi import Depends, HTTPException, Request, Response, status

from app.config import Settings, get_settings
from app.core.auth import UserContext, get_current_user

logger = logging.getLogger(__name__)

_REDIS_FIXED_WINDOW_LUA = """
local current = redis.call("INCR", KEYS[1])
if current == 1 then
    redis.call("EXPIRE", KEYS[1], tonumber(ARGV[1]))
end
local ttl = redis.call("TTL", KEYS[1])
return {current, ttl}
"""


@dataclass(frozen=True)
class RateLimitDecision:
    allowed: bool
    limit: int
    remaining: int
    retry_after_seconds: int


class RateLimitBackend(Protocol):
    def increment(self, key: str, limit: int, window_seconds: int) -> RateLimitDecision:
        ...


class MemoryRateLimitBackend:
    """Thread-safe bounded fixed-window rate limiter backend for tests and fallback."""

    def __init__(self, max_keys: int = 10_000) -> None:
        self.max_keys = max(100, max_keys)
        self._buckets: dict[str, tuple[int, float]] = {}
        self._lock = threading.RLock()

    def increment(self, key: str, limit: int, window_seconds: int) -> RateLimitDecision:
        now = time.monotonic()
        with self._lock:
            if len(self._buckets) >= self.max_keys:
                expired = [k for k, (_, reset_at) in self._buckets.items() if reset_at <= now]
                for expired_key in expired:
                    self._buckets.pop(expired_key, None)
                if len(self._buckets) >= self.max_keys:
                    self._buckets.clear()

            entry = self._buckets.get(key)
            if entry is None or entry[1] <= now:
                reset_at = now + window_seconds
                count = 1
                self._buckets[key] = (count, reset_at)
            else:
                count, reset_at = entry
                count += 1
                self._buckets[key] = (count, reset_at)

            retry_after = max(1, math.ceil(reset_at - now))
            allowed = count <= limit
            remaining = max(0, limit - count)
            return RateLimitDecision(
                allowed=allowed,
                limit=limit,
                remaining=remaining,
                retry_after_seconds=retry_after,
            )

    def clear(self) -> None:
        with self._lock:
            self._buckets.clear()


class RedisRateLimitBackend:
    """Atomic Redis-backed fixed-window rate limiter shared across backend instances."""

    def __init__(
        self,
        redis_url: str,
        fallback: MemoryRateLimitBackend | None = None,
        fail_closed: bool = False,
    ) -> None:
        import redis

        self._redis_module = redis
        self.fail_closed = fail_closed
        self._client = redis.Redis.from_url(
            redis_url,
            decode_responses=True,
            socket_connect_timeout=1.5,
            socket_timeout=1.5,
        )
        self._script = self._client.register_script(_REDIS_FIXED_WINDOW_LUA)
        self._fallback = fallback or MemoryRateLimitBackend()

    def increment(self, key: str, limit: int, window_seconds: int) -> RateLimitDecision:
        try:
            result = self._script(keys=[key], args=[window_seconds])
            count = int(result[0])
            ttl = int(result[1])
            retry_after = max(1, ttl if ttl > 0 else window_seconds)
            allowed = count <= limit
            remaining = max(0, limit - count)
            return RateLimitDecision(
                allowed=allowed,
                limit=limit,
                remaining=remaining,
                retry_after_seconds=retry_after,
            )
        except self._redis_module.RedisError as exc:
            if self.fail_closed:
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail="Distributed rate limiting service is unavailable.",
                ) from exc
            logger.warning("Redis rate limiter unavailable (%s); falling back to local memory window.", exc)
            return self._fallback.increment(key, limit, window_seconds)


class RateLimiter:
    """Multi-tenant and IP rate limiter supporting Redis and bounded memory backends."""

    def __init__(self, backend: RateLimitBackend | None = None, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()
        self._memory_backend = MemoryRateLimitBackend()
        is_prod = self.settings.environment.strip().lower() == "production"
        if backend is not None:
            self.backend: RateLimitBackend = backend
        elif self.settings.redis_url.strip():
            self.backend = RedisRateLimitBackend(
                self.settings.redis_url.strip(),
                fallback=self._memory_backend,
                fail_closed=is_prod,
            )
        elif is_prod:
            raise RuntimeError("REDIS_URL must be configured when ENVIRONMENT=production.")
        else:
            self.backend = self._memory_backend

    def check(self, key: str, limit: int, window_seconds: int) -> RateLimitDecision:
        return self.backend.increment(key, max(1, limit), max(1, window_seconds))

    def reset_local(self) -> None:
        self._memory_backend.clear()


_rate_limiter_lock = threading.Lock()
_rate_limiter: RateLimiter | None = None


def get_rate_limiter() -> RateLimiter:
    global _rate_limiter
    if _rate_limiter is None:
        with _rate_limiter_lock:
            if _rate_limiter is None:
                _rate_limiter = RateLimiter(settings=get_settings())
    return _rate_limiter


def set_rate_limiter_for_tests(limiter: RateLimiter | None) -> None:
    global _rate_limiter
    with _rate_limiter_lock:
        _rate_limiter = limiter


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").strip()
    if forwarded:
        first = forwarded.split(",")[0].strip()
        if first:
            return first
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def _limit_for_scope(scope: str, settings: Settings) -> int:
    if scope == "analyze":
        return settings.rate_limit_analyze_per_user
    if scope == "documentation":
        return settings.rate_limit_documentation_per_user
    if scope == "ask":
        return settings.rate_limit_ask_per_user
    return settings.rate_limit_unauthenticated_per_ip


def _raise_429(decision: RateLimitDecision, scope: str) -> None:
    raise HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail=f"Rate limit exceeded for {scope}. Retry after {decision.retry_after_seconds} seconds.",
        headers={
            "Retry-After": str(decision.retry_after_seconds),
            "X-RateLimit-Limit": str(decision.limit),
            "X-RateLimit-Remaining": str(decision.remaining),
        },
    )


def enforce_ip_rate_limit(scope: str):
    """Dependency guarding against unauthenticated or single-IP floods before auth verification."""

    def _dependency(request: Request, response: Response) -> None:
        settings = get_settings()
        if not settings.rate_limit_enabled:
            return
        limiter = get_rate_limiter()
        ip_addr = _client_ip(request)
        decision = limiter.check(
            f"archon:rl:ip:{scope}:{ip_addr}",
            limit=settings.rate_limit_unauthenticated_per_ip,
            window_seconds=settings.rate_limit_window_seconds,
        )
        response.headers["X-RateLimit-Limit"] = str(decision.limit)
        response.headers["X-RateLimit-Remaining"] = str(decision.remaining)
        if not decision.allowed:
            _raise_429(decision, scope)

    return _dependency


def enforce_user_rate_limit(scope: str):
    """Dependency enforcing per-user quota on expensive endpoints (falls back safely if user missing)."""

    def _dependency(
        request: Request,
        response: Response,
        user: UserContext = Depends(get_current_user),
    ) -> UserContext:
        settings = get_settings()
        if not settings.rate_limit_enabled:
            return user
        limiter = get_rate_limiter()
        user_limit = _limit_for_scope(scope, settings)
        subject = f"user:{user.id}" if isinstance(user, UserContext) else f"anon:{_client_ip(request)}"
        decision = limiter.check(
            f"archon:rl:{scope}:{subject}",
            limit=user_limit,
            window_seconds=settings.rate_limit_window_seconds,
        )
        response.headers["X-RateLimit-Limit"] = str(decision.limit)
        response.headers["X-RateLimit-Remaining"] = str(decision.remaining)
        if not decision.allowed:
            _raise_429(decision, scope)
        return user

    return _dependency
