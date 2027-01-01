from __future__ import annotations

from collections import deque
import logging
import threading
import time
from typing import Protocol
from uuid import uuid4

from app.config import Settings, get_settings

logger = logging.getLogger(__name__)
QUEUE_KEY = "archon:jobs:queue"
PROCESSING_KEY = "archon:jobs:processing"
LEASE_ZSET_KEY = "archon:jobs:leases"
LEASE_OWNERS_KEY = "archon:jobs:lease_owners"
REAPER_LOCK_KEY = "archon:jobs:reaper_lock"

_UNLOCK_IF_OWNER_LUA = """
if redis.call("GET", KEYS[1]) == ARGV[1] then
    return redis.call("DEL", KEYS[1])
end
return 0
"""

_RENEW_LEASE_LUA = """
if redis.call("HGET", KEYS[2], ARGV[1]) == ARGV[2] then
    redis.call("ZADD", KEYS[1], tonumber(ARGV[3]), ARGV[1])
    return 1
end
return 0
"""

_ACK_LEASE_LUA = """
local current = redis.call("HGET", KEYS[3], ARGV[1])
if ARGV[2] == "" or current == ARGV[2] then
    redis.call("LREM", KEYS[1], 0, ARGV[1])
    redis.call("ZREM", KEYS[2], ARGV[1])
    redis.call("HDEL", KEYS[3], ARGV[1])
    return 1
end
return 0
"""

_RECOVER_EXPIRED_LUA = """
local expired = redis.call("ZRANGEBYSCORE", KEYS[2], "-inf", tonumber(ARGV[1]))
local recovered = {}
for _, job_id in ipairs(expired) do
    redis.call("LREM", KEYS[1], 0, job_id)
    redis.call("ZREM", KEYS[2], job_id)
    redis.call("HDEL", KEYS[3], job_id)
    if ARGV[2] == "1" then
        redis.call("RPUSH", KEYS[4], job_id)
    end
    table.insert(recovered, job_id)
end
return recovered
"""


class JobQueueBackend(Protocol):
    def enqueue(self, job_id: str) -> None:
        ...

    def dequeue(self, timeout_seconds: int = 1, visibility_timeout_seconds: int = 300) -> str | None:
        ...

    def dequeue_with_lease(
        self, timeout_seconds: int = 1, visibility_timeout_seconds: int = 300
    ) -> tuple[str, str] | None:
        ...

    def renew_lease(
        self, job_id: str, lease_token: str, visibility_timeout_seconds: int = 300
    ) -> bool:
        ...

    def ack(self, job_id: str, lease_token: str | None = None) -> bool:
        ...

    def recover_stale_jobs(self, requeue: bool = False) -> list[str]:
        ...


class MemoryJobQueue:
    """Thread-safe reliable in-memory queue with fenced leases, heartbeat renewal, and atomic recovery."""

    def __init__(self) -> None:
        self._items: deque[str] = deque()
        self._processing: list[str] = []
        self._leases: dict[str, float] = {}
        self._lease_owners: dict[str, str] = {}
        self._condition = threading.Condition()
        self._reaper_lock = threading.Lock()

    def enqueue(self, job_id: str) -> None:
        with self._condition:
            if job_id not in self._items:
                self._items.append(job_id)
            self._condition.notify()

    def dequeue_with_lease(
        self, timeout_seconds: int = 1, visibility_timeout_seconds: int = 300
    ) -> tuple[str, str] | None:
        with self._condition:
            if not self._items:
                self._condition.wait(timeout=max(0.05, float(timeout_seconds)))
            if not self._items:
                return None
            job_id = self._items.popleft()
            lease_token = str(uuid4())
            if job_id not in self._processing:
                self._processing.append(job_id)
            self._leases[job_id] = time.time() + max(0.05, float(visibility_timeout_seconds))
            self._lease_owners[job_id] = lease_token
            return job_id, lease_token

    def dequeue(self, timeout_seconds: int = 1, visibility_timeout_seconds: int = 300) -> str | None:
        acquired = self.dequeue_with_lease(timeout_seconds, visibility_timeout_seconds)
        return acquired[0] if acquired is not None else None

    def renew_lease(
        self, job_id: str, lease_token: str, visibility_timeout_seconds: int = 300
    ) -> bool:
        with self._condition:
            if self._lease_owners.get(job_id) != lease_token:
                return False
            self._leases[job_id] = time.time() + max(0.05, float(visibility_timeout_seconds))
            return True

    def ack(self, job_id: str, lease_token: str | None = None) -> bool:
        with self._condition:
            if lease_token is not None and self._lease_owners.get(job_id) != lease_token:
                return False
            self._processing = [item for item in self._processing if item != job_id]
            self._leases.pop(job_id, None)
            self._lease_owners.pop(job_id, None)
            return True

    def recover_stale_jobs(self, requeue: bool = False) -> list[str]:
        if not self._reaper_lock.acquire(blocking=False):
            return []
        try:
            now = time.time()
            recovered: list[str] = []
            with self._condition:
                for job_id, deadline in list(self._leases.items()):
                    if deadline <= now:
                        self._processing = [item for item in self._processing if item != job_id]
                        self._leases.pop(job_id, None)
                        self._lease_owners.pop(job_id, None)
                        if requeue and job_id not in self._items:
                            self._items.append(job_id)
                        recovered.append(job_id)
                return recovered
        finally:
            self._reaper_lock.release()

    def processing_items(self) -> list[str]:
        with self._condition:
            return list(self._processing)

    def current_lease_token(self, job_id: str) -> str | None:
        with self._condition:
            return self._lease_owners.get(job_id)

    def expire_lease_for_tests(self, job_id: str) -> None:
        with self._condition:
            if job_id in self._leases:
                self._leases[job_id] = time.time() - 1.0

    def clear(self) -> None:
        with self._condition:
            self._items.clear()
            self._processing.clear()
            self._leases.clear()
            self._lease_owners.clear()


class RedisJobQueue:
    """Reliable Redis queue using BLMOVE pending->processing, fenced leases, heartbeats, and Lua recovery."""

    def __init__(
        self,
        redis_url: str,
        fallback: MemoryJobQueue | None = None,
        queue_key: str = QUEUE_KEY,
        fail_closed: bool = False,
    ) -> None:
        import redis

        self._redis_module = redis
        self.queue_key = queue_key
        self.processing_key = f"{queue_key}:processing" if queue_key != QUEUE_KEY else PROCESSING_KEY
        self.lease_key = f"{queue_key}:leases" if queue_key != QUEUE_KEY else LEASE_ZSET_KEY
        self.lease_owners_key = f"{queue_key}:lease_owners" if queue_key != QUEUE_KEY else LEASE_OWNERS_KEY
        self.reaper_lock_key = f"{queue_key}:reaper_lock" if queue_key != QUEUE_KEY else REAPER_LOCK_KEY
        self.fail_closed = fail_closed
        self._client = redis.Redis.from_url(
            redis_url,
            decode_responses=True,
            socket_connect_timeout=2.0,
            socket_timeout=max(3.0, float(get_settings().job_poll_timeout_seconds) + 2.0),
        )
        self._unlock_script = self._client.register_script(_UNLOCK_IF_OWNER_LUA)
        self._renew_script = self._client.register_script(_RENEW_LEASE_LUA)
        self._ack_script = self._client.register_script(_ACK_LEASE_LUA)
        self._recover_script = self._client.register_script(_RECOVER_EXPIRED_LUA)
        self._fallback = fallback or MemoryJobQueue()

    def enqueue(self, job_id: str) -> None:
        try:
            self._client.rpush(self.queue_key, job_id)
        except self._redis_module.RedisError as exc:
            if self.fail_closed:
                raise RuntimeError("Distributed Redis job queue is unavailable.") from exc
            logger.warning("Redis enqueue failed (%s); using local fallback queue.", exc)
            self._fallback.enqueue(job_id)

    def dequeue_with_lease(
        self, timeout_seconds: int = 1, visibility_timeout_seconds: int = 300
    ) -> tuple[str, str] | None:
        try:
            job_id = self._client.blmove(
                self.queue_key,
                self.processing_key,
                max(1, int(timeout_seconds)),
                src="LEFT",
                dest="RIGHT",
            )
            if job_id is None:
                return None
            lease_token = str(uuid4())
            deadline = time.time() + max(0.05, float(visibility_timeout_seconds))
            pipe = self._client.pipeline()
            pipe.zadd(self.lease_key, {str(job_id): deadline})
            pipe.hset(self.lease_owners_key, str(job_id), lease_token)
            pipe.execute()
            return str(job_id), lease_token
        except self._redis_module.RedisError as exc:
            if self.fail_closed:
                raise RuntimeError("Distributed Redis job queue is unavailable.") from exc
            logger.warning("Redis dequeue failed (%s); checking fallback queue.", exc)
            return self._fallback.dequeue_with_lease(
                timeout_seconds=timeout_seconds,
                visibility_timeout_seconds=visibility_timeout_seconds,
            )

    def dequeue(self, timeout_seconds: int = 1, visibility_timeout_seconds: int = 300) -> str | None:
        acquired = self.dequeue_with_lease(timeout_seconds, visibility_timeout_seconds)
        return acquired[0] if acquired is not None else None

    def renew_lease(
        self, job_id: str, lease_token: str, visibility_timeout_seconds: int = 300
    ) -> bool:
        deadline = time.time() + max(0.05, float(visibility_timeout_seconds))
        try:
            result = self._renew_script(
                keys=[self.lease_key, self.lease_owners_key],
                args=[job_id, lease_token, deadline],
            )
            return int(result or 0) == 1
        except self._redis_module.RedisError as exc:
            if self.fail_closed:
                raise RuntimeError("Distributed Redis lease renewal failed.") from exc
            logger.warning("Redis lease renew failed (%s); checking fallback.", exc)
            return self._fallback.renew_lease(job_id, lease_token, visibility_timeout_seconds)

    def ack(self, job_id: str, lease_token: str | None = None) -> bool:
        try:
            result = self._ack_script(
                keys=[self.processing_key, self.lease_key, self.lease_owners_key],
                args=[job_id, lease_token or ""],
            )
            return int(result or 0) == 1
        except self._redis_module.RedisError as exc:
            if self.fail_closed:
                raise RuntimeError("Distributed Redis job ack failed.") from exc
            logger.warning("Redis ack failed (%s); acking fallback queue.", exc)
            return self._fallback.ack(job_id, lease_token=lease_token)

    def recover_stale_jobs(self, requeue: bool = False) -> list[str]:
        lock_token = str(uuid4())
        try:
            acquired = self._client.set(self.reaper_lock_key, lock_token, nx=True, ex=15)
            if not acquired:
                return []
            try:
                now = time.time()
                recovered = self._recover_script(
                    keys=[self.processing_key, self.lease_key, self.lease_owners_key, self.queue_key],
                    args=[now, "1" if requeue else "0"],
                )
                return [str(item) for item in (recovered or [])]
            finally:
                try:
                    self._unlock_script(keys=[self.reaper_lock_key], args=[lock_token])
                except self._redis_module.RedisError:
                    pass
        except self._redis_module.RedisError as exc:
            if self.fail_closed:
                raise RuntimeError("Distributed Redis stale recovery failed.") from exc
            logger.warning("Redis recovery failed (%s); checking fallback.", exc)
            return self._fallback.recover_stale_jobs(requeue=requeue)


_queue_lock = threading.Lock()
_job_queue: JobQueueBackend | None = None


def get_job_queue(settings: Settings | None = None) -> JobQueueBackend:
    global _job_queue
    if _job_queue is None:
        with _queue_lock:
            if _job_queue is None:
                cfg = settings or get_settings()
                is_prod = cfg.environment.strip().lower() == "production"
                if cfg.redis_url.strip():
                    _job_queue = RedisJobQueue(cfg.redis_url.strip(), fail_closed=is_prod)
                elif is_prod:
                    raise RuntimeError("REDIS_URL must be configured when ENVIRONMENT=production.")
                else:
                    _job_queue = MemoryJobQueue()
    return _job_queue


def set_job_queue_for_tests(queue: JobQueueBackend | None) -> None:
    global _job_queue
    with _queue_lock:
        _job_queue = queue
