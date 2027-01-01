from datetime import datetime, timezone
from pathlib import PurePosixPath
import time
from typing import Any
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.config import get_settings
from app.core.auth import UserContext, get_current_user
from app.schemas.documentation import AskArchonRequest, AskArchonResponse, SourceExcerpt
from app.schemas.intelligence import (
    AnalysisCacheStats,
    ArchitectureGraph,
    DeploymentGraph,
    DependencyEdge,
    KnowledgeGraph,
    RepositoryContext,
    SourceFileAnalysis,
    SymbolIndexEntry,
)
from app.schemas.repository import (
    AnalysisHistoryItem,
    ErrorResponse,
    RepositoryAnalysisResponse,
    RepositoryAnalyzeRequest,
    RepositoryMetadata,
    RepositoryStructure,
)
from app.services.ask_archon import AskGenerationError, answer_question, extract_source_snapshot, get_last_ask_usage
from app.services.bounded_cache import BoundedTTLCache
from app.services.documentation_store import DocumentationStore
from app.services.documentation_synthesis import (
    DOCUMENTATION_CACHE_VERSION,
    archive_fingerprint,
)
from app.services.github_oauth import GitHubOAuthError
from app.services.github_service import (
    GitHubService,
    InvalidRepositoryUrlError,
    RepositoryNetworkError,
    RepositoryNotFoundError,
    RepositoryTooLargeError,
)
from app.services.quota_service import quota_reservation_context
from app.services.rate_limiter import enforce_ip_rate_limit, enforce_user_rate_limit
from app.services.repository_analyzer import analyze_repository
from app.services.repository_pipeline import run_repository_analysis_pipeline

router = APIRouter(prefix="/api/repository", tags=["repository"])
_settings = get_settings()
_analyses: BoundedTTLCache = BoundedTTLCache(
    max_entries=_settings.analysis_cache_max_entries,
    ttl_seconds=_settings.analysis_cache_ttl_seconds,
)
_github = GitHubService(github_token=_settings.github_token)
_analysis_store = DocumentationStore.from_settings(_settings)


@router.post(
    "/analyze",
    response_model=RepositoryAnalysisResponse,
    dependencies=[Depends(enforce_ip_rate_limit("analyze"))],
    responses={400: {"model": ErrorResponse}, 404: {"model": ErrorResponse}, 413: {"model": ErrorResponse}, 429: {"model": ErrorResponse}, 502: {"model": ErrorResponse}},
)
def analyze(
    request: RepositoryAnalyzeRequest,
    user: UserContext = Depends(enforce_user_rate_limit("analyze")),
) -> RepositoryAnalysisResponse:
    if not isinstance(user, UserContext) or not isinstance(user.id, UUID):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Valid authenticated user context is required.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    started = time.perf_counter()
    event_key = str(uuid4())
    with quota_reservation_context(
        _analysis_store,
        user_id=user.id,
        operation="analyze",
        settings=get_settings(),
    ) as reservation:
        try:
            metadata = run_repository_analysis_pipeline(
                str(request.url),
                user_id=user.id,
                store=_analysis_store,
                github=_github,
                analysis_cache=_analyses,
            )
        except InvalidRepositoryUrlError as exc:
            _analysis_store.record_usage_event(
                event_id=str(uuid4()),
                user_id=user.id,
                operation="analyze",
                status="failed",
                idempotency_key=event_key,
                repository_id=str(request.url),
                duration_ms=int((time.perf_counter() - started) * 1000),
            )
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
        except GitHubOAuthError as exc:
            _analysis_store.record_usage_event(
                event_id=str(uuid4()),
                user_id=user.id,
                operation="analyze",
                status="failed",
                idempotency_key=event_key,
                repository_id=str(request.url),
                duration_ms=int((time.perf_counter() - started) * 1000),
            )
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc
        except RepositoryNotFoundError as exc:
            _analysis_store.record_usage_event(
                event_id=str(uuid4()),
                user_id=user.id,
                operation="analyze",
                status="failed",
                idempotency_key=event_key,
                repository_id=str(request.url),
                duration_ms=int((time.perf_counter() - started) * 1000),
            )
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
        except RepositoryTooLargeError as exc:
            _analysis_store.record_usage_event(
                event_id=str(uuid4()),
                user_id=user.id,
                operation="analyze",
                status="failed",
                idempotency_key=event_key,
                repository_id=str(request.url),
                duration_ms=int((time.perf_counter() - started) * 1000),
            )
            raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail=str(exc)) from exc
        except RepositoryNetworkError as exc:
            _analysis_store.record_usage_event(
                event_id=str(uuid4()),
                user_id=user.id,
                operation="analyze",
                status="failed",
                idempotency_key=event_key,
                repository_id=str(request.url),
                duration_ms=int((time.perf_counter() - started) * 1000),
            )
            raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
        reservation.commit()
    _analysis_store.record_usage_event(
        event_id=str(uuid4()),
        user_id=user.id,
        operation="analyze",
        status="completed",
        idempotency_key=event_key,
        repository_id=metadata.full_name,
        duration_ms=int((time.perf_counter() - started) * 1000),
    )
    return RepositoryAnalysisResponse(repository=metadata)


@router.get("/{repository_id}", response_model=RepositoryAnalysisResponse)
def get_analysis(
    repository_id: str,
    user: UserContext = Depends(get_current_user),
) -> RepositoryAnalysisResponse:
    metadata = _get_metadata(repository_id, user.id)
    if metadata is None:
        raise HTTPException(status_code=404, detail="Repository analysis was not found.")
    return RepositoryAnalysisResponse(repository=metadata)


@router.get("/{owner}/{repository}", response_model=RepositoryAnalysisResponse)
def get_analysis_by_name(
    owner: str,
    repository: str,
    user: UserContext = Depends(get_current_user),
) -> RepositoryAnalysisResponse:
    metadata = _get_metadata(f"{owner}/{repository}", user.id)
    if metadata is None:
        raise HTTPException(status_code=404, detail="Repository analysis was not found.")
    return RepositoryAnalysisResponse(repository=metadata)


@router.get("/{owner}/{repository}/snapshots/{snapshot_id}", response_model=RepositoryAnalysisResponse)
def get_analysis_snapshot(
    owner: str,
    repository: str,
    snapshot_id: str,
    user: UserContext = Depends(get_current_user),
) -> RepositoryAnalysisResponse:
    snapshot = _analysis_store.get_repository_snapshot(
        f"{owner}/{repository}", snapshot_id=snapshot_id, user_id=user.id
    )
    if snapshot is None:
        raise HTTPException(status_code=404, detail="Repository analysis snapshot was not found.")
    try:
        metadata = RepositoryMetadata.model_validate(snapshot["metadata"])
    except ValueError as exc:
        raise HTTPException(status_code=500, detail="Repository analysis snapshot is invalid.") from exc
    return RepositoryAnalysisResponse(repository=metadata)


@router.get("/{repository_id}/history", response_model=list[AnalysisHistoryItem])
def get_analysis_history(
    repository_id: str,
    user: UserContext = Depends(get_current_user),
) -> list[AnalysisHistoryItem]:
    return _analysis_history(repository_id, user.id)


@router.get("/{owner}/{repository}/history", response_model=list[AnalysisHistoryItem])
def get_analysis_history_by_name(
    owner: str,
    repository: str,
    user: UserContext = Depends(get_current_user),
) -> list[AnalysisHistoryItem]:
    return _analysis_history(f"{owner}/{repository}", user.id)


def _analysis_history(repository_id: str, user_id: UUID) -> list[AnalysisHistoryItem]:
    documentation = _analysis_store.list_documentation(limit=500, user_id=user_id)
    results = []
    for item in _analysis_store.list_repository_snapshots(repository_id, limit=50, user_id=user_id):
        metadata = item["metadata"]
        intelligence = metadata.get("intelligence") or {}
        cache = intelligence.get("analysis_cache") or {}
        has_documentation = any(
            document["status"] == "completed"
            and document["repository_id"] == repository_id
            and (
                document.get("snapshot_id") == item["snapshot_id"]
                or document.get("source_fingerprint") == item["fingerprint"]
            )
            for document in documentation
        )
        results.append(
            AnalysisHistoryItem(
                repository_id=repository_id,
                full_name=metadata.get("full_name", repository_id),
                snapshot_id=item["snapshot_id"],
                fingerprint=item["fingerprint"],
                analyzed_at=item["created_at"],
                status="completed",
                commit_sha=metadata.get("commit_sha"),
                total_file_count=metadata.get("total_file_count", 0),
                source_file_count=metadata.get("source_file_count", 0),
                parser_version=cache.get("parser_version", "unknown"),
                cache_hits=cache.get("cache_hits", 0),
                cache_misses=cache.get("cache_misses", 0),
                snapshot_hit=cache.get("snapshot_hit", False),
                documentation_available=has_documentation,
                documentation_version=DOCUMENTATION_CACHE_VERSION if has_documentation else None,
            )
        )
    return results


@router.get("/{repository_id}/structure", response_model=RepositoryStructure)
def get_structure(
    repository_id: str,
    user: UserContext = Depends(get_current_user),
) -> RepositoryStructure:
    metadata = _get_metadata(repository_id, user.id)
    if metadata is None:
        raise HTTPException(status_code=404, detail="Repository analysis was not found.")
    return metadata.structure


@router.get("/{owner}/{repository}/structure", response_model=RepositoryStructure)
def get_structure_by_name(
    owner: str,
    repository: str,
    user: UserContext = Depends(get_current_user),
) -> RepositoryStructure:
    metadata = _get_metadata(f"{owner}/{repository}", user.id)
    if metadata is None:
        raise HTTPException(status_code=404, detail="Repository analysis was not found.")
    return metadata.structure


@router.get("/{repository_id}/source", response_model=SourceExcerpt)
def get_source_excerpt(
    repository_id: str,
    path: str = Query(min_length=1, max_length=500),
    line_start: int = Query(default=1, ge=1),
    line_end: int | None = Query(default=None, ge=1),
    snapshot_id: str | None = Query(default=None, max_length=80),
    user: UserContext = Depends(get_current_user),
) -> SourceExcerpt:
    return _source_excerpt(repository_id, path, line_start, line_end, snapshot_id, user_id=user.id)


@router.get("/{owner}/{repository}/source", response_model=SourceExcerpt)
def get_source_excerpt_by_name(
    owner: str,
    repository: str,
    path: str = Query(min_length=1, max_length=500),
    line_start: int = Query(default=1, ge=1),
    line_end: int | None = Query(default=None, ge=1),
    snapshot_id: str | None = Query(default=None, max_length=80),
    user: UserContext = Depends(get_current_user),
) -> SourceExcerpt:
    return _source_excerpt(f"{owner}/{repository}", path, line_start, line_end, snapshot_id, user_id=user.id)


def _source_excerpt(
    repository_id: str,
    path: str,
    line_start: int,
    line_end: int | None,
    snapshot_id: str | None = None,
    user_id: UUID | None = None,
) -> SourceExcerpt:
    normalized = PurePosixPath(path)
    if normalized.is_absolute() or ".." in normalized.parts or normalized.as_posix() != path:
        raise HTTPException(status_code=400, detail="Source path must be a normalized repository-relative path.")
    snapshot = _analysis_store.get_repository_snapshot(
        repository_id, snapshot_id=snapshot_id, user_id=user_id
    )
    if snapshot is None:
        raise HTTPException(status_code=404, detail="No analyzed source snapshot is available.")
    source = snapshot["source_files"].get(path)
    if source is None:
        raise HTTPException(status_code=404, detail="Source file was not included in the analyzed snapshot.")
    lines = source.splitlines()
    end = line_end if line_end is not None else line_start + 79
    if end < line_start:
        raise HTTPException(status_code=400, detail="Source line range ends before it starts.")
    if end - line_start + 1 > 200:
        raise HTTPException(status_code=400, detail="Source excerpts are limited to 200 lines.")
    if not lines:
        return SourceExcerpt(
            path=path,
            line_start=1,
            line_end=1,
            total_lines=0,
            content="",
        )
    if line_start > len(lines):
        line_start = max(1, len(lines))
    bounded_end = min(end, len(lines))
    return SourceExcerpt(
        path=path,
        line_start=line_start,
        line_end=bounded_end,
        total_lines=len(lines),
        content="\n".join(lines[line_start - 1:bounded_end]),
    )


def _context(repository_id: str, user_id: UUID) -> RepositoryContext:
    metadata = _get_metadata(repository_id, user_id)
    if metadata is None or metadata.intelligence is None:
        raise HTTPException(status_code=404, detail="Repository intelligence was not found.")
    return metadata.intelligence


def _get_metadata(repository_id: str, user_id: UUID) -> RepositoryMetadata | None:
    metadata = _analyses.get((user_id, repository_id))
    if metadata is not None:
        return metadata
    record = _analysis_store.get_analysis(repository_id, user_id=user_id)
    if record is None:
        snapshot = _analysis_store.get_repository_snapshot(repository_id, user_id=user_id)
        if snapshot is not None:
            record = snapshot.get("metadata")
    if record is None:
        return None
    try:
        metadata = RepositoryMetadata.model_validate(record)
    except ValueError:
        return None
    _analyses[(user_id, repository_id)] = metadata
    return metadata


@router.get("/{repository_id}/source-analysis", response_model=list[SourceFileAnalysis])
def get_source_analysis(
    repository_id: str,
    user: UserContext = Depends(get_current_user),
) -> list[SourceFileAnalysis]:
    return _context(repository_id, user.id).source_analysis


@router.get("/{owner}/{repository}/source-analysis", response_model=list[SourceFileAnalysis])
def get_source_analysis_by_name(
    owner: str,
    repository: str,
    user: UserContext = Depends(get_current_user),
) -> list[SourceFileAnalysis]:
    return _context(f"{owner}/{repository}", user.id).source_analysis


@router.get("/{repository_id}/symbols", response_model=list[SymbolIndexEntry])
def get_symbols(
    repository_id: str,
    q: str | None = Query(default=None, max_length=200),
    limit: int = Query(default=200, ge=1, le=1000),
    user: UserContext = Depends(get_current_user),
) -> list[SymbolIndexEntry]:
    return _search_symbols(repository_id, q, limit, user.id)


@router.get("/{owner}/{repository}/symbols", response_model=list[SymbolIndexEntry])
def get_symbols_by_name(
    owner: str,
    repository: str,
    q: str | None = Query(default=None, max_length=200),
    limit: int = Query(default=200, ge=1, le=1000),
    user: UserContext = Depends(get_current_user),
) -> list[SymbolIndexEntry]:
    return _search_symbols(f"{owner}/{repository}", q, limit, user.id)


def _search_symbols(
    repository_id: str, query: str | None, limit: int, user_id: UUID
) -> list[SymbolIndexEntry]:
    entries = _context(repository_id, user_id).symbol_index
    if query and query.strip():
        term = query.strip().casefold()
        entries = [
            entry
            for entry in entries
            if term
            in " ".join(
                filter(
                    None,
                    [entry.path, entry.name, entry.qualified_name, entry.signature],
                )
            ).casefold()
        ]
    return entries[:limit]


@router.get("/{repository_id}/dependencies", response_model=list[DependencyEdge])
def get_dependencies(
    repository_id: str,
    user: UserContext = Depends(get_current_user),
) -> list[DependencyEdge]:
    return _context(repository_id, user.id).dependencies


@router.get("/{owner}/{repository}/dependencies", response_model=list[DependencyEdge])
def get_dependencies_by_name(
    owner: str,
    repository: str,
    user: UserContext = Depends(get_current_user),
) -> list[DependencyEdge]:
    return _context(f"{owner}/{repository}", user.id).dependencies


@router.get("/{repository_id}/graph", response_model=ArchitectureGraph)
def get_architecture_graph(
    repository_id: str,
    user: UserContext = Depends(get_current_user),
) -> ArchitectureGraph:
    return _context(repository_id, user.id).architecture


@router.get("/{owner}/{repository}/graph", response_model=ArchitectureGraph)
def get_architecture_graph_by_name(
    owner: str,
    repository: str,
    user: UserContext = Depends(get_current_user),
) -> ArchitectureGraph:
    return _context(f"{owner}/{repository}", user.id).architecture


@router.get("/{repository_id}/context", response_model=RepositoryContext)
def get_repository_context(
    repository_id: str,
    user: UserContext = Depends(get_current_user),
) -> RepositoryContext:
    return _context(repository_id, user.id)


@router.get("/{repository_id}/knowledge-graph", response_model=KnowledgeGraph)
def get_knowledge_graph(
    repository_id: str,
    user: UserContext = Depends(get_current_user),
) -> KnowledgeGraph:
    return _context(repository_id, user.id).knowledge_graph


@router.get("/{repository_id}/deployment-graph", response_model=DeploymentGraph)
def get_deployment_graph(
    repository_id: str,
    user: UserContext = Depends(get_current_user),
) -> DeploymentGraph:
    return _context(repository_id, user.id).deployment_graph


@router.post(
    "/{repository_id}/ask",
    response_model=AskArchonResponse,
    dependencies=[Depends(enforce_ip_rate_limit("ask"))],
    responses={400: {"model": ErrorResponse}, 404: {"model": ErrorResponse}, 429: {"model": ErrorResponse}, 502: {"model": ErrorResponse}, 503: {"model": ErrorResponse}},
)
def ask(
    repository_id: str,
    request: AskArchonRequest,
    user: UserContext = Depends(enforce_user_rate_limit("ask")),
) -> AskArchonResponse:
    metadata = _get_metadata(repository_id, user.id)
    return _ask_metadata(metadata, request, user.id)


@router.post(
    "/{owner}/{repository}/ask",
    response_model=AskArchonResponse,
    dependencies=[Depends(enforce_ip_rate_limit("ask"))],
    responses={400: {"model": ErrorResponse}, 404: {"model": ErrorResponse}, 429: {"model": ErrorResponse}, 502: {"model": ErrorResponse}, 503: {"model": ErrorResponse}},
)
def ask_by_name(
    owner: str,
    repository: str,
    request: AskArchonRequest,
    user: UserContext = Depends(enforce_user_rate_limit("ask")),
) -> AskArchonResponse:
    return _ask_metadata(_get_metadata(f"{owner}/{repository}", user.id), request, user.id)


def _ask_metadata(
    metadata: RepositoryMetadata | None,
    request: AskArchonRequest,
    user_id: UUID,
) -> AskArchonResponse:
    if metadata is None or metadata.intelligence is None:
        raise HTTPException(status_code=404, detail="Repository intelligence was not found.")
    selected_snapshot_id = request.snapshot_id or metadata.snapshot_id
    snapshot = _analysis_store.get_repository_snapshot(
        metadata.full_name,
        snapshot_id=selected_snapshot_id,
        user_id=user_id,
    )
    if snapshot is None:
        raise HTTPException(
            status_code=404,
            detail="No analyzed source snapshot is available. Analyze the repository again before asking questions.",
        )
    started = time.perf_counter()
    event_key = str(uuid4())
    with quota_reservation_context(
        _analysis_store,
        user_id=user_id,
        operation="ask",
        settings=get_settings(),
    ) as reservation:
        try:
            snapshot_metadata = RepositoryMetadata.model_validate(snapshot["metadata"])
            if snapshot_metadata.intelligence is None:
                raise HTTPException(status_code=404, detail="Repository intelligence was not found in the source snapshot.")
            result = answer_question(
                snapshot_metadata,
                snapshot_metadata.intelligence,
                request.question,
                snapshot["source_files"],
                get_settings(),
            )
            reservation.commit()
        except AskGenerationError as exc:
            _analysis_store.record_usage_event(
                event_id=str(uuid4()),
                user_id=user_id,
                operation="ask",
                status="failed",
                idempotency_key=event_key,
                repository_id=metadata.full_name,
                duration_ms=int((time.perf_counter() - started) * 1000),
            )
            code = 503 if "not configured" in str(exc) else 502
            raise HTTPException(status_code=code, detail=str(exc)) from exc
        except (InvalidRepositoryUrlError, RepositoryNotFoundError) as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
    in_tok, out_tok = get_last_ask_usage()
    _analysis_store.record_usage_event(
        event_id=str(uuid4()),
        user_id=user_id,
        operation="ask",
        status="completed",
        idempotency_key=event_key,
        repository_id=metadata.full_name,
        input_tokens=in_tok,
        output_tokens=out_tok,
        duration_ms=int((time.perf_counter() - started) * 1000),
    )
    return result


@router.get("/{owner}/{repository}/knowledge-graph", response_model=KnowledgeGraph)
def get_knowledge_graph_by_name(
    owner: str,
    repository: str,
    user: UserContext = Depends(get_current_user),
) -> KnowledgeGraph:
    return _context(f"{owner}/{repository}", user.id).knowledge_graph


@router.get("/{owner}/{repository}/deployment-graph", response_model=DeploymentGraph)
def get_deployment_graph_by_name(
    owner: str,
    repository: str,
    user: UserContext = Depends(get_current_user),
) -> DeploymentGraph:
    return _context(f"{owner}/{repository}", user.id).deployment_graph


@router.get("/{owner}/{repository}/context", response_model=RepositoryContext)
def get_repository_context_by_name(
    owner: str,
    repository: str,
    user: UserContext = Depends(get_current_user),
) -> RepositoryContext:
    return _context(f"{owner}/{repository}", user.id)


@router.delete("/{owner}/{repository}/snapshots/{snapshot_id}")
def delete_snapshot_by_name(
    owner: str,
    repository: str,
    snapshot_id: str,
    user: UserContext = Depends(get_current_user),
) -> dict[str, Any]:
    repo_id = f"{owner}/{repository}"
    if not _analysis_store.delete_snapshot(repo_id, snapshot_id, user_id=user.id):
        raise HTTPException(status_code=404, detail="Repository snapshot was not found.")
    _analyses.pop((user.id, repo_id), None)
    return {"deleted": True, "repository_id": repo_id, "snapshot_id": snapshot_id}


@router.delete("/{repository_id}/snapshots/{snapshot_id}")
def delete_snapshot_by_id(
    repository_id: str,
    snapshot_id: str,
    user: UserContext = Depends(get_current_user),
) -> dict[str, Any]:
    if not _analysis_store.delete_snapshot(repository_id, snapshot_id, user_id=user.id):
        raise HTTPException(status_code=404, detail="Repository snapshot was not found.")
    _analyses.pop((user.id, repository_id), None)
    return {"deleted": True, "repository_id": repository_id, "snapshot_id": snapshot_id}


@router.delete("/{owner}/{repository}")
def delete_repository_by_name(
    owner: str,
    repository: str,
    user: UserContext = Depends(get_current_user),
) -> dict[str, Any]:
    repo_id = f"{owner}/{repository}"
    counts = _analysis_store.delete_repository_data(repo_id, user_id=user.id)
    _analyses.pop((user.id, repo_id), None)
    if sum(counts.values()) == 0:
        raise HTTPException(status_code=404, detail="Repository data was not found.")
    return {"deleted": True, "repository_id": repo_id, **counts}


@router.delete("/{repository_id}")
def delete_repository_by_id(
    repository_id: str,
    user: UserContext = Depends(get_current_user),
) -> dict[str, Any]:
    counts = _analysis_store.delete_repository_data(repository_id, user_id=user.id)
    _analyses.pop((user.id, repository_id), None)
    if sum(counts.values()) == 0:
        raise HTTPException(status_code=404, detail="Repository data was not found.")
    return {"deleted": True, "repository_id": repository_id, **counts}
