from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


JobType = Literal["analyze", "documentation"]
JobStatus = Literal["queued", "processing", "completed", "failed"]


class JobStatusResponse(BaseModel):
    job_id: str
    job_type: JobType
    status: JobStatus
    progress: int = Field(ge=0, le=100)
    stage: str
    attempts: int = Field(ge=0)
    max_attempts: int = Field(ge=1)
    error: str | None = None
    result: dict[str, Any] | None = None
    deduplicated: bool = False
    created_at: datetime
    updated_at: datetime
