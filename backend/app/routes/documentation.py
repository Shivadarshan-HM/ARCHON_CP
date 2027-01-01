import io
import time
import zipfile
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse

from app.config import get_settings
from app.core.auth import UserContext, get_current_user
from app.schemas.documentation import (
    DocumentationError,
    DocumentationGenerateRequest,
    DocumentationLibraryItem,
    DocumentationResponse,
    GeneratedDocument,
    DocumentationWiki,
    DocumentationValidationReport,
)
from app.schemas.repository import RepositoryMetadata
from app.services.documentation_generator import (
    DocumentationGenerationError,
    GeminiDocumentationGenerator,
)
from app.services.documentation_wiki import build_documentation_wiki
from app.services.documentation_store import DocumentationStore
from app.services.documentation_synthesis import (
    DOCUMENTATION_CACHE_VERSION,
    archive_fingerprint,
    documentation_cache_fingerprint,
    synthesis_pass_fingerprint,
    synthesize,
)
from app.services.ask_archon import extract_source_snapshot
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
from app.services.repository_pipeline import run_documentation_pipeline

router = APIRouter(prefix="/api/documentation", tags=["documentation"])
settings = get_settings()
store = DocumentationStore.from_settings(settings)
github = GitHubService(github_token=settings.github_token)


def _response(record: dict) -> DocumentationResponse:
    return DocumentationResponse(
        id=record["id"],
        repository_id=record["repository_id"],
        snapshot_id=record.get("snapshot_id"),
        source_fingerprint=record.get("source_fingerprint"),
        status=record["status"],
        documents=[
            GeneratedDocument(name=name, content=content)
            for name, content in record["documents"].items()
        ],
        error=record["error"],
        created_at=record["created_at"],
        updated_at=record["updated_at"],
        wiki=DocumentationWiki.model_validate(record["wiki"]) if record["wiki"] else None,
        validation=(
            DocumentationValidationReport.model_validate(record["validation"])
            if record.get("validation")
            else None
        ),
    )


@router.post(
    "/generate",
    response_model=DocumentationResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(enforce_ip_rate_limit("documentation"))],
    responses={
        400: {"model": DocumentationError},
        404: {"model": DocumentationError},
        413: {"model": DocumentationError},
        429: {"model": DocumentationError},
        502: {"model": DocumentationError},
        503: {"model": DocumentationError},
    },
)
def generate(
    request: DocumentationGenerateRequest,
    user: UserContext = Depends(enforce_user_rate_limit("documentation")),
) -> DocumentationResponse:
    started = time.perf_counter()
    event_key = str(uuid4())
    repo_label = str(request.repository_url or request.snapshot_id or "snapshot")
    with quota_reservation_context(
        store,
        user_id=user.id,
        operation="documentation",
        settings=settings,
    ) as reservation:
        try:
            record = run_documentation_pipeline(
                snapshot_id_input=request.snapshot_id,
                repository_url_input=str(request.repository_url) if request.repository_url is not None else None,
                user_id=user.id,
                store=store,
                github=github,
                settings=settings,
                generator_cls=GeminiDocumentationGenerator,
            )
        except LookupError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except GitHubOAuthError as exc:
            raise HTTPException(status_code=401, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except InvalidRepositoryUrlError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except RepositoryNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except RepositoryTooLargeError as exc:
            raise HTTPException(status_code=413, detail=str(exc)) from exc
        except RepositoryNetworkError as exc:
            store.record_usage_event(
                event_id=str(uuid4()),
                user_id=user.id,
                operation="documentation",
                status="failed",
                idempotency_key=event_key,
                repository_id=repo_label,
                duration_ms=int((time.perf_counter() - started) * 1000),
            )
            raise HTTPException(status_code=502, detail=str(exc)) from exc
        except DocumentationGenerationError as exc:
            store.record_usage_event(
                event_id=str(uuid4()),
                user_id=user.id,
                operation="documentation",
                status="failed",
                idempotency_key=event_key,
                repository_id=repo_label,
                duration_ms=int((time.perf_counter() - started) * 1000),
            )
            code = 503 if "not configured" in str(exc) else 502
            raise HTTPException(status_code=code, detail=str(exc)) from exc
        reservation.commit()

    in_tok, out_tok = record.get("_usage_tokens", (0, 0))
    store.record_usage_event(
        event_id=str(uuid4()),
        user_id=user.id,
        operation="documentation",
        status="completed",
        idempotency_key=event_key,
        repository_id=record.get("repository_id"),
        input_tokens=in_tok,
        output_tokens=out_tok,
        duration_ms=int((time.perf_counter() - started) * 1000),
    )
    return _response(record)


@router.get("/by-snapshot/{snapshot_id}", response_model=DocumentationResponse)
def get_documentation_for_snapshot(
    snapshot_id: str,
    user: UserContext = Depends(get_current_user),
) -> DocumentationResponse:
    snapshot = store.get_repository_snapshot_by_id(snapshot_id, user_id=user.id)
    if snapshot is None:
        raise HTTPException(status_code=404, detail="Repository snapshot was not found.")
    fingerprint = documentation_cache_fingerprint(snapshot["fingerprint"])
    record = store.get_completed_by_fingerprint(snapshot["repository_id"], fingerprint, user_id=user.id)
    if record is None:
        raise HTTPException(status_code=404, detail="Documentation is not available for this snapshot.")
    return _response(record)


@router.get("/library", response_model=list[DocumentationLibraryItem])
def get_documentation_library(
    limit: int = 100,
    user: UserContext = Depends(get_current_user),
) -> list[DocumentationLibraryItem]:
    records = store.list_documentation(limit=max(1, min(limit, 500)), user_id=user.id)
    repositories = {
        entry["repository_id"]: entry["metadata"]
        for entry in store.list_repository_analyses(user_id=user.id)
    }
    return [
        DocumentationLibraryItem(
            id=record["id"],
            repository_id=record["repository_id"],
            repository_name=repositories.get(record["repository_id"], {}).get("full_name", record["repository_id"]),
            snapshot_id=record.get("snapshot_id"),
            source_fingerprint=record.get("source_fingerprint"),
            status=record["status"],
            document_count=record["document_count"],
            document_names=record["document_names"],
            created_at=record["created_at"],
            updated_at=record["updated_at"],
            documentation_version=DOCUMENTATION_CACHE_VERSION if record["status"] == "completed" else None,
        )
        for record in records
    ]


@router.get("/{document_id}", response_model=DocumentationResponse)
def get_documentation(
    document_id: str,
    user: UserContext = Depends(get_current_user),
) -> DocumentationResponse:
    record = store.get(document_id, user_id=user.id)
    if record is None:
        raise HTTPException(status_code=404, detail="Documentation was not found.")
    return _response(record)


@router.get("/{document_id}/wiki", response_model=DocumentationWiki)
def get_documentation_wiki(
    document_id: str,
    user: UserContext = Depends(get_current_user),
) -> DocumentationWiki:
    record = store.get(document_id, user_id=user.id)
    if record is None or not record["wiki"]:
        raise HTTPException(status_code=404, detail="Documentation wiki was not found.")
    return DocumentationWiki.model_validate(record["wiki"])


@router.get("/{document_id}/download")
def download_documentation(
    document_id: str,
    user: UserContext = Depends(get_current_user),
) -> StreamingResponse:
    record = store.get(document_id, user_id=user.id)
    if record is None:
        raise HTTPException(status_code=404, detail="Documentation was not found.")
    if record["status"] != "completed":
        raise HTTPException(
            status_code=409,
            detail="Documentation generation did not complete successfully.",
        )
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as zip_file:
        for name, content in record["documents"].items():
            zip_file.writestr(name, content)
    archive.seek(0)
    return StreamingResponse(
        archive,
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="archon-{document_id}.zip"'
        },
    )


@router.delete("/{document_id}")
def delete_documentation(
    document_id: str,
    user: UserContext = Depends(get_current_user),
) -> dict[str, object]:
    if not store.delete_documentation(document_id, user_id=user.id):
        raise HTTPException(status_code=404, detail="Documentation was not found.")
    return {"deleted": True, "document_id": document_id}
