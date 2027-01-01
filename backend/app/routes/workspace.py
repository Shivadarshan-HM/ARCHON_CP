from typing import Any
from fastapi import APIRouter, Depends, HTTPException, Query

from app.config import get_settings
from app.core.auth import UserContext, get_current_user
from app.schemas.documentation import DocumentationLibraryItem
from app.schemas.repository import (
    AnalysisHistoryItem,
    WorkspaceActivityItem,
    WorkspaceRepositoryItem,
    WorkspaceSummary,
)
from app.services.documentation_store import DocumentationStore
from app.services.documentation_synthesis import DOCUMENTATION_CACHE_VERSION

router = APIRouter(prefix="/api/workspace", tags=["workspace"])
store = DocumentationStore.from_settings(get_settings())


@router.get("/summary", response_model=WorkspaceSummary)
def get_workspace_summary(
    user: UserContext = Depends(get_current_user),
) -> WorkspaceSummary:
    workspace = store.get_or_create_workspace(user_id=user.id)
    repository_items = _repository_items(user_id=user.id)
    counts = store.count_workspace(user_id=user.id)
    activities = _recent_activity(user_id=user.id)
    return WorkspaceSummary(
        workspace_id=workspace["id"],
        workspace_name=workspace["name"],
        created_at=workspace["created_at"],
        repositories=repository_items,
        recent_activity=activities,
        unique_repository_count=counts["repositories"],
        analysis_snapshot_count=counts["snapshots"],
        documentation_project_count=counts["documentation_projects"],
    )


@router.get("/me")
def get_current_workspace(
    user: UserContext = Depends(get_current_user),
) -> dict[str, Any]:
    return store.get_or_create_workspace(user_id=user.id)


@router.delete("")
def delete_workspace(
    confirm: bool = Query(default=False),
    user: UserContext = Depends(get_current_user),
) -> dict[str, Any]:
    if not confirm:
        raise HTTPException(
            status_code=400,
            detail="Explicit confirmation (?confirm=true) is required to delete workspace data.",
        )
    counts = store.delete_workspace_data(user_id=user.id)
    return {"deleted": True, "user_id": str(user.id), **counts}


@router.get("/repositories", response_model=list[WorkspaceRepositoryItem])
def get_repositories(
    user: UserContext = Depends(get_current_user),
) -> list[WorkspaceRepositoryItem]:
    return _repository_items(user_id=user.id)


@router.get("/history", response_model=list[AnalysisHistoryItem])
def get_workspace_history(
    limit: int = Query(default=100, ge=1, le=500),
    user: UserContext = Depends(get_current_user),
) -> list[AnalysisHistoryItem]:
    documents = store.list_documentation(limit=500, user_id=user.id)
    items = []
    for snapshot in store.list_all_repository_snapshots(limit=limit, user_id=user.id):
        metadata = snapshot["metadata"]
        cache = ((metadata.get("intelligence") or {}).get("analysis_cache") or {})
        has_documentation = any(
            document["repository_id"] == snapshot["repository_id"]
            and document["status"] == "completed"
            and (
                document.get("snapshot_id") == snapshot["snapshot_id"]
                or document.get("source_fingerprint") == snapshot["fingerprint"]
            )
            for document in documents
        )
        items.append(
            AnalysisHistoryItem(
                repository_id=snapshot["repository_id"],
                full_name=metadata.get("full_name", snapshot["repository_id"]),
                snapshot_id=snapshot["snapshot_id"],
                fingerprint=snapshot["fingerprint"],
                analyzed_at=snapshot["created_at"],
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
    return items


@router.get("/documentation", response_model=list[DocumentationLibraryItem])
def get_documentation_library(
    limit: int = Query(default=100, ge=1, le=500),
    user: UserContext = Depends(get_current_user),
) -> list[DocumentationLibraryItem]:
    return [
        DocumentationLibraryItem(
            id=item["id"],
            repository_id=item["repository_id"],
            repository_name=item["repository_id"],
            snapshot_id=item.get("snapshot_id"),
            source_fingerprint=item.get("source_fingerprint"),
            status=item["status"],
            document_count=item["document_count"],
            document_names=item["document_names"],
            created_at=item["created_at"],
            updated_at=item["updated_at"],
            documentation_version=DOCUMENTATION_CACHE_VERSION if item["status"] == "completed" else None,
        )
        for item in store.list_documentation(limit=limit, user_id=user.id)
    ]


def _repository_items(user_id: Any = None) -> list[WorkspaceRepositoryItem]:
    items = []
    for entry in store.list_repository_analyses(user_id=user_id):
        metadata = entry["metadata"]
        repository_id = entry["repository_id"]
        latest = store.get_repository_snapshot(
            repository_id,
            snapshot_id=metadata.get("snapshot_id"),
            user_id=user_id,
        ) if metadata.get("snapshot_id") else store.get_repository_snapshot(repository_id, user_id=user_id)
        if latest is None:
            continue
        latest_metadata = latest["metadata"]
        latest_cache = ((latest_metadata.get("intelligence") or {}).get("analysis_cache") or {})
        documentation = store.get_latest_documentation(repository_id, user_id=user_id)
        items.append(
            WorkspaceRepositoryItem(
                id=repository_id,
                full_name=metadata.get("full_name", repository_id),
                owner=metadata.get("owner", repository_id.partition("/")[0]),
                name=metadata.get("name", repository_id.partition("/")[2]),
                url=metadata["url"],
                description=metadata.get("description"),
                analyzed_at=latest["created_at"],
                latest_snapshot_id=latest["snapshot_id"],
                latest_fingerprint=latest["fingerprint"],
                latest_commit_sha=latest_metadata.get("commit_sha"),
                analysis_status="completed",
                parser_version=latest_cache.get("parser_version", "unknown"),
                snapshot_count=store.count_repository_snapshots(repository_id, user_id=user_id),
                documentation_available=documentation is not None,
                documentation_id=documentation["id"] if documentation else None,
            )
        )
    return items


def _recent_activity(user_id: Any = None) -> list[WorkspaceActivityItem]:
    activities = []
    for item in store.list_all_repository_snapshots(limit=500, user_id=user_id):
        metadata = item["metadata"]
        activities.append(
            WorkspaceActivityItem(
                id=f"analysis:{item['snapshot_id']}",
                kind="analysis_completed",
                repository_id=item["repository_id"],
                repository_name=metadata.get("full_name", item["repository_id"]),
                occurred_at=item["created_at"],
                snapshot_id=item["snapshot_id"],
                summary="Repository analysis completed",
            )
        )
    for item in store.list_documentation(limit=500, user_id=user_id):
        if item["status"] != "completed":
            continue
        activities.append(
            WorkspaceActivityItem(
                id=f"documentation:{item['id']}",
                kind="documentation_generated",
                repository_id=item["repository_id"],
                repository_name=item["repository_id"],
                occurred_at=item["updated_at"],
                snapshot_id=item.get("snapshot_id"),
                documentation_id=item["id"],
                summary="Repository documentation generated",
            )
        )
    activities.sort(key=lambda item: item.occurred_at, reverse=True)
    return activities[:20]
