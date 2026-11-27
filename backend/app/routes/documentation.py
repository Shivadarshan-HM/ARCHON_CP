import io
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
from app.services.github_service import (
    GitHubService,
    InvalidRepositoryUrlError,
    RepositoryNetworkError,
    RepositoryNotFoundError,
    RepositoryTooLargeError,
)
from app.services.repository_analyzer import analyze_repository

router = APIRouter(prefix="/api/documentation", tags=["documentation"])
settings = get_settings()
store = DocumentationStore(settings.database_url)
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
    responses={
        400: {"model": DocumentationError},
        404: {"model": DocumentationError},
        413: {"model": DocumentationError},
        502: {"model": DocumentationError},
        503: {"model": DocumentationError},
    },
)
def generate(
    request: DocumentationGenerateRequest,
    user: UserContext = Depends(get_current_user),
) -> DocumentationResponse:
    document_id = str(uuid4())
    repository_id = str(request.repository_url or "snapshot")
    snapshot_id: str | None = None
    fingerprint: str | None = None
    try:
        repository = None
        archive = None
        if request.snapshot_id:
            snapshot = store.get_repository_snapshot_by_id(request.snapshot_id, user_id=user.id)
            if snapshot is None:
                raise HTTPException(status_code=404, detail="Repository snapshot was not found.")
            metadata = RepositoryMetadata.model_validate(snapshot["metadata"])
            repository_id = metadata.full_name
            fingerprint = snapshot["fingerprint"]
            snapshot_id = snapshot["snapshot_id"]
        else:
            if request.repository_url is None:
                raise HTTPException(status_code=400, detail="Provide a repository URL or analyzed snapshot ID.")
            repository = github.fetch_repository(str(request.repository_url))
            repository_id = repository.full_name
            languages = github.fetch_languages(repository)
            archive = github.download_archive(repository)
            fingerprint = archive_fingerprint(archive)
            snapshot = store.get_repository_snapshot(repository.full_name, fingerprint, user_id=user.id)
            if snapshot is not None:
                metadata = RepositoryMetadata.model_validate(snapshot["metadata"])
                snapshot_id = snapshot["snapshot_id"]
            else:
                metadata = analyze_repository(repository, archive, languages, file_cache=store, user_id=user.id)
                snapshot_id = str(uuid4())
                metadata.snapshot_id = snapshot_id
                metadata.snapshot_fingerprint = fingerprint

        documentation_fingerprint = documentation_cache_fingerprint(fingerprint)
        cached = store.get_completed_by_fingerprint(repository_id, documentation_fingerprint, user_id=user.id)
        if cached is not None:
            if snapshot is None:
                if archive is None:
                    raise DocumentationGenerationError("Source archive was unavailable for this snapshot.")
                store.save_analysis(repository_id, metadata.model_dump(mode="json"), user_id=user.id)
                store.save_repository_snapshot(
                    repository_id,
                    fingerprint,
                    metadata.model_dump(mode="json"),
                    extract_source_snapshot(archive),
                    snapshot_id=snapshot_id,
                    user_id=user.id,
                )
            if snapshot_id:
                store.attach_documentation_to_snapshot(cached["id"], snapshot_id, fingerprint, user_id=user.id)
            return _response(store.get(cached["id"], user_id=user.id) or cached)

        wiki = build_documentation_wiki(metadata, metadata.intelligence)
        if metadata.intelligence is None:
            raise DocumentationGenerationError("Repository intelligence is unavailable.")
        if request.snapshot_id is None and repository is not None and archive is not None:
            snapshot = store.get_repository_snapshot(repository_id, fingerprint, user_id=user.id)
        if snapshot is None:
            if archive is None:
                raise DocumentationGenerationError("Source archive was unavailable for this snapshot.")
            store.save_analysis(metadata.full_name, metadata.model_dump(mode="json"), user_id=user.id)
            store.save_repository_snapshot(
                metadata.full_name,
                fingerprint,
                metadata.model_dump(mode="json"),
                extract_source_snapshot(archive),
                snapshot_id=snapshot_id,
                user_id=user.id,
            )
        generator = GeminiDocumentationGenerator(settings)
        documents, _ = synthesize(
            metadata,
            metadata.intelligence,
            fingerprint,
            store,
            settings,
            generator=generator,
            user_id=user.id,
        )
        validation_pass = store.get_pass(
            metadata.full_name, synthesis_pass_fingerprint(fingerprint), 8, user_id=user.id
        )
        validation = validation_pass.get("validated") if validation_pass else None
    except InvalidRepositoryUrlError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RepositoryNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RepositoryTooLargeError as exc:
        raise HTTPException(status_code=413, detail=str(exc)) from exc
    except RepositoryNetworkError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except DocumentationGenerationError as exc:
        store.save(
            document_id,
            repository_id,
            "failed",
            {},
            wiki=wiki.model_dump(mode="json") if "wiki" in locals() else None,
            error=str(exc),
            fingerprint=locals().get("documentation_fingerprint"),
            snapshot_id=snapshot_id,
            source_fingerprint=fingerprint,
            user_id=user.id,
        )
        code = 503 if "not configured" in str(exc) else 502
        raise HTTPException(status_code=code, detail=str(exc)) from exc

    store.save(
        document_id,
        metadata.full_name,
        "completed",
        documents,
        wiki=wiki.model_dump(mode="json"),
        fingerprint=documentation_fingerprint,
        validation=validation,
        snapshot_id=snapshot_id,
        source_fingerprint=fingerprint,
        user_id=user.id,
    )
    record = store.get(document_id, user_id=user.id)
    if record is None:
        raise HTTPException(status_code=500, detail="Documentation could not be stored.")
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
