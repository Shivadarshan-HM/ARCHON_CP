from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Iterator
from uuid import UUID

from fastapi import HTTPException, status

from app.config import Settings
from app.services.documentation_store import DocumentationStore


def current_month_key(now: datetime | None = None) -> str:
    ref = now or datetime.now(timezone.utc)
    return ref.astimezone(timezone.utc).strftime("%Y-%m")


def monthly_limit_for_operation(operation: str, settings: Settings) -> int:
    if operation == "analyze":
        return max(0, int(settings.usage_monthly_analyze_limit))
    if operation == "documentation":
        return max(0, int(settings.usage_monthly_documentation_limit))
    if operation == "ask":
        return max(0, int(settings.usage_monthly_ask_limit))
    raise ValueError(f"Unsupported quota operation: {operation!r}")


class QuotaReservation:
    """Lifecycle guard ensuring a monthly quota reservation commits once or releases at most once."""

    def __init__(
        self,
        store: DocumentationStore,
        *,
        user_id: UUID,
        operation: str,
        month_key: str,
    ) -> None:
        self.store = store
        self.user_id = user_id
        self.operation = operation
        self.month_key = month_key
        self._committed = False
        self._released = False

    def commit(self) -> None:
        if not self._released:
            self._committed = True

    def release(self) -> None:
        if not self._committed and not self._released:
            self._released = True
            self.store.release_monthly_quota(self.user_id, self.operation, self.month_key)


@contextmanager
def quota_reservation_context(
    store: DocumentationStore,
    *,
    user_id: UUID,
    operation: str,
    settings: Settings,
    now: datetime | None = None,
) -> Iterator[QuotaReservation]:
    """Reserve a monthly quota unit and automatically release on any uncommitted failure."""
    month_key = reserve_monthly_quota_or_raise(
        store,
        user_id=user_id,
        operation=operation,
        settings=settings,
        now=now,
    )
    reservation = QuotaReservation(
        store,
        user_id=user_id,
        operation=operation,
        month_key=month_key,
    )
    try:
        yield reservation
    except BaseException:
        reservation.release()
        raise


def reserve_monthly_quota_or_raise(
    store: DocumentationStore,
    *,
    user_id: UUID,
    operation: str,
    settings: Settings,
    now: datetime | None = None,
) -> str:
    """Atomically reserve one monthly unit for user_id or raise HTTP 429."""
    month_key = current_month_key(now)
    limit = monthly_limit_for_operation(operation, settings)
    allowed, used = store.reserve_monthly_quota(user_id, operation, month_key, limit)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                f"Monthly {operation} quota exceeded ({used}/{limit} used for {month_key})."
            ),
            headers={
                "X-Quota-Limit": str(limit),
                "X-Quota-Used": str(used),
                "X-Quota-Month": month_key,
            },
        )
    return month_key


def release_monthly_quota(
    store: DocumentationStore,
    *,
    user_id: UUID,
    operation: str,
    month_key: str | None,
) -> None:
    if month_key:
        store.release_monthly_quota(user_id, operation, month_key)
