from __future__ import annotations

from collections import OrderedDict
import threading
import time
from typing import Iterator, TypeVar

_K = TypeVar("_K")
_V = TypeVar("_V")


class BoundedTTLCache:
    """Thread-safe bounded LRU cache with per-entry TTL expiration."""

    def __init__(self, max_entries: int = 64, ttl_seconds: int = 900) -> None:
        self.max_entries = max(1, max_entries)
        self.ttl_seconds = max(1, ttl_seconds)
        self._data: OrderedDict[object, tuple[float, object]] = OrderedDict()
        self._lock = threading.RLock()

    def _evict_expired(self, now: float) -> None:
        expired = [k for k, (expires_at, _) in self._data.items() if expires_at <= now]
        for key in expired:
            self._data.pop(key, None)

    def get(self, key: object, default: object = None) -> object:
        now = time.monotonic()
        with self._lock:
            entry = self._data.get(key)
            if entry is None:
                return default
            expires_at, value = entry
            if expires_at <= now:
                self._data.pop(key, None)
                return default
            self._data.move_to_end(key)
            return value

    def __getitem__(self, key: object) -> object:
        sentinel = object()
        value = self.get(key, sentinel)
        if value is sentinel:
            raise KeyError(key)
        return value

    def __setitem__(self, key: object, value: object) -> None:
        now = time.monotonic()
        expires_at = now + self.ttl_seconds
        with self._lock:
            self._evict_expired(now)
            if key in self._data:
                self._data.move_to_end(key)
            self._data[key] = (expires_at, value)
            while len(self._data) > self.max_entries:
                self._data.popitem(last=False)

    def __delitem__(self, key: object) -> None:
        with self._lock:
            del self._data[key]

    def __contains__(self, key: object) -> bool:
        sentinel = object()
        return self.get(key, sentinel) is not sentinel

    def __len__(self) -> int:
        now = time.monotonic()
        with self._lock:
            self._evict_expired(now)
            return len(self._data)

    def pop(self, key: object, *args: object) -> object:
        with self._lock:
            entry = self._data.pop(key, None)
            if entry is None:
                if args:
                    return args[0]
                raise KeyError(key)
            return entry[1]

    def clear(self) -> None:
        with self._lock:
            self._data.clear()

    def keys(self) -> list[object]:
        now = time.monotonic()
        with self._lock:
            self._evict_expired(now)
            return list(self._data.keys())

    def __iter__(self) -> Iterator[object]:
        return iter(self.keys())
