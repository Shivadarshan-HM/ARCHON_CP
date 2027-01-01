from __future__ import annotations

from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.config import get_settings
from app.core.auth import UserContext, get_current_user
from app.schemas.documentation import DocumentationGenerateRequest
from app.schemas.jobs import JobStatusResponse
from app.schemas.repository import ErrorResponse, RepositoryAnalyzeRequest
from app.services.documentation_store import DocumentationStore
from app.services.github_service import InvalidRepositoryUrlError, parse_github_url
from app.services.job_queue import get_job_queue
from app.services.quota_service import quota_reservation_context
from app.services.rate_limiter import enforce_ip_rate_limit, enforce_user_rate_limit

router = APIRouter(tags=["jobs"])
_store = DocumentationStore.from_settings(get_settings())


def _to_response(job: dict[str, Any], *, deduplicated: bool = False) -> JobStatusResponse:
    return JobStatusResponse(
        job_id=job["job_id"],
        job_type=job["job_type"],
        status=job["status"],
        progress=job["progress"],
        stage=job["stage"],
        attempts=job["attempts"],
        max_attempts=job["max_attempts"],
        error=job.get("error"),
        result=job.get("result"),
        deduplicated=deduplicated,
        created_at=job["created_at"],
        updated_at=job["updated_at"],
    )


@router.post(
    "/api/repository/analyze/jobs",
    response_model=JobStatusResponse,
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(enforce_ip_rate_limit("analyze"))],
    responses={400: {"model": ErrorResponse}, 429: {"model": ErrorResponse}},
)
def submit_analysis_job(
    request: RepositoryAnalyzeRequest,
    user: UserContext = Depends(enforce_user_rate_limit("analyze")),
) -> JobStatusResponse:
    try:
        owner, repo = parse_github_url(str(request.url))
    except InvalidRepositoryUrlError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    settings = get_settings()
    with quota_reservation_context(
        _store,
        user_id=user.id,
        operation="analyze",
        settings=settings,
    ) as reservation:
        dedupe_key = f"analyze:{owner.lower()}/{repo.lower()}"
        job, created = _store.create_or_get_job(
            job_id=str(uuid4()),
            user_id=user.id,
            job_type="analyze",
            dedupe_key=dedupe_key,
            payload={"url": f"https://github.com/{owner}/{repo}", "quota_month": reservation.month_key},
            max_attempts=settings.job_max_attempts,
        )
        if created:
            get_job_queue(settings).enqueue(job["job_id"])
            reservation.commit()
        else:
            reservation.release()
    return _to_response(job, deduplicated=not created)


@router.post(
    "/api/documentation/generate/jobs",
    response_model=JobStatusResponse,
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(enforce_ip_rate_limit("documentation"))],
    responses={400: {"model": ErrorResponse}, 404: {"model": ErrorResponse}, 429: {"model": ErrorResponse}},
)
def submit_documentation_job(
    request: DocumentationGenerateRequest,
    user: UserContext = Depends(enforce_user_rate_limit("documentation")),
) -> JobStatusResponse:
    if request.snapshot_id:
        snapshot = _store.get_repository_snapshot_by_id(request.snapshot_id, user_id=user.id)
        if snapshot is None:
            raise HTTPException(status_code=404, detail="Repository snapshot was not found.")
        dedupe_key = f"doc:snapshot:{request.snapshot_id}"
        payload: dict[str, Any] = {"snapshot_id": request.snapshot_id, "repository_url": None}
    elif request.repository_url is not None:
        try:
            owner, repo = parse_github_url(str(request.repository_url))
        except InvalidRepositoryUrlError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        dedupe_key = f"doc:repo:{owner.lower()}/{repo.lower()}"
        payload = {"snapshot_id": None, "repository_url": f"https://github.com/{owner}/{repo}"}
    else:
        raise HTTPException(status_code=400, detail="Provide a repository URL or analyzed snapshot ID.")

    settings = get_settings()
    with quota_reservation_context(
        _store,
        user_id=user.id,
        operation="documentation",
        settings=settings,
    ) as reservation:
        payload["quota_month"] = reservation.month_key
        job, created = _store.create_or_get_job(
            job_id=str(uuid4()),
            user_id=user.id,
            job_type="documentation",
            dedupe_key=dedupe_key,
            payload=payload,
            max_attempts=settings.job_max_attempts,
        )
        if created:
            get_job_queue(settings).enqueue(job["job_id"])
            reservation.commit()
        else:
            reservation.release()
    return _to_response(job, deduplicated=not created)


@router.get(
    "/api/jobs",
    response_model=list[JobStatusResponse],
)
def list_user_jobs(
    limit: int = Query(default=25, ge=1, le=200),
    user: UserContext = Depends(get_current_user),
) -> list[JobStatusResponse]:
    return [_to_response(job) for job in _store.list_jobs(user_id=user.id, limit=limit)]


@router.get(
    "/api/jobs/{job_id}",
    response_model=JobStatusResponse,
    responses={404: {"model": ErrorResponse}},
)
def get_job_status(
    job_id: str,
    user: UserContext = Depends(get_current_user),
) -> JobStatusResponse:
    job = _store.get_job(job_id, user_id=user.id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job was not found.")
    return _to_response(job)
