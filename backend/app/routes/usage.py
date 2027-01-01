from __future__ import annotations

from datetime import datetime
from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field

from app.config import get_settings
from app.core.auth import UserContext, get_current_user
from app.services.documentation_store import DocumentationStore

router = APIRouter(prefix="/api/usage", tags=["usage"])
_store = DocumentationStore.from_settings(get_settings())


class UsageEventItem(BaseModel):
    event_id: str
    operation: str
    status: str
    repository_id: str | None = None
    input_tokens: int = 0
    output_tokens: int = 0
    total_tokens: int = 0
    duration_ms: int = 0
    created_at: datetime


class UsageLimits(BaseModel):
    monthly_analyze_limit: int
    monthly_documentation_limit: int
    monthly_ask_limit: int


class UsageSummaryResponse(BaseModel):
    analyze_total: int = 0
    documentation_total: int = 0
    ask_total: int = 0
    completed_total: int = 0
    failed_total: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    total_tokens: int = 0
    limits: UsageLimits
    recent_events: list[UsageEventItem] = Field(default_factory=list)


@router.get("/summary", response_model=UsageSummaryResponse)
def get_usage_summary(
    limit: int = Query(default=20, ge=1, le=100),
    user: UserContext = Depends(get_current_user),
) -> UsageSummaryResponse:
    settings = get_settings()
    summary = _store.get_usage_summary(user_id=user.id, recent_limit=limit)
    totals = summary["totals"]
    return UsageSummaryResponse(
        analyze_total=totals.get("analyze_total", 0),
        documentation_total=totals.get("documentation_total", 0),
        ask_total=totals.get("ask_total", 0),
        completed_total=totals.get("completed_total", 0),
        failed_total=totals.get("failed_total", 0),
        input_tokens=totals.get("input_tokens", 0),
        output_tokens=totals.get("output_tokens", 0),
        total_tokens=totals.get("total_tokens", 0),
        limits=UsageLimits(
            monthly_analyze_limit=settings.usage_monthly_analyze_limit,
            monthly_documentation_limit=settings.usage_monthly_documentation_limit,
            monthly_ask_limit=settings.usage_monthly_ask_limit,
        ),
        recent_events=[UsageEventItem.model_validate(item) for item in summary["recent_events"]],
    )
