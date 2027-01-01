from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import tempfile
import time
from typing import Any, Callable
from uuid import UUID, uuid4

from app.config import Settings, get_settings
from app.schemas.intelligence import AnalysisCacheStats
from app.schemas.repository import RepositoryMetadata
from app.services.ask_archon import extract_source_snapshot
from app.services.documentation_generator import (
    DocumentationGenerationError,
    GeminiDocumentationGenerator,
)
from app.services.documentation_store import DocumentationStore
from app.services.documentation_synthesis import (
    archive_fingerprint,
    documentation_cache_fingerprint,
    synthesis_pass_fingerprint,
    synthesize,
)
from app.services.documentation_wiki import build_documentation_wiki
from app.services.github_oauth import GitHubOAuthError, get_decrypted_user_github_token
from app.services.github_service import GitHubRepository, GitHubService
from app.services.repository_analyzer import analyze_repository

ProgressCallback = Callable[[int, str], None]


def _effective_github_client(
    github: Any, user_id: UUID, store: DocumentationStore, settings: Settings
) -> Any:
    """Use the requesting user's decrypted GitHub OAuth token when available, failing closed on corruption."""
    if not isinstance(github, GitHubService):
        return github
    user_token = get_decrypted_user_github_token(user_id, store, settings)
    if user_token:
        return GitHubService(
            timeout_seconds=github.timeout.connect or 20,
            max_archive_bytes=github.max_archive_bytes,
            github_token=user_token,
        )
    return github


def _download_archive_safely(
    github: Any, repository: GitHubRepository, work_dir: Path
) -> bytes | Path:
    if hasattr(github, "download_archive_to_file"):
        return github.download_archive_to_file(repository, work_dir / "archive.zip")
    return github.download_archive(repository)


def run_repository_analysis_pipeline(
    url: str,
    *,
    user_id: UUID,
    store: DocumentationStore,
    github: Any,
    analysis_cache: Any | None = None,
    on_progress: ProgressCallback | None = None,
    settings: Settings | None = None,
) -> RepositoryMetadata:
    """Fetch, stream-download, analyze, and persist a GitHub repository snapshot safely."""
    cfg = settings or get_settings()
    effective_github = _effective_github_client(github, user_id, store, cfg)
    if on_progress:
        on_progress(10, "fetching_metadata")
    repository = effective_github.fetch_repository(url)
    languages = effective_github.fetch_languages(repository)

    snapshot = None
    with tempfile.TemporaryDirectory(prefix="archon-archive-") as temp_dir:
        if on_progress:
            on_progress(30, "downloading_archive")
        archive_source = _download_archive_safely(effective_github, repository, Path(temp_dir))
        fingerprint = archive_fingerprint(archive_source)

        if on_progress:
            on_progress(50, "checking_snapshot_cache")
        snapshot = store.get_repository_snapshot(
            repository.full_name, fingerprint, user_id=user_id
        )
        if snapshot is not None:
            metadata = RepositoryMetadata.model_validate(snapshot["metadata"])
            if metadata.intelligence is not None:
                metadata.intelligence.analysis_cache = AnalysisCacheStats(
                    parser_version=metadata.intelligence.analysis_cache.parser_version,
                    enabled=True,
                    snapshot_hit=True,
                    cache_hits=len(metadata.intelligence.source_analysis),
                    cache_misses=0,
                )
            metadata.analyzed_at = datetime.now(timezone.utc)
        else:
            if on_progress:
                on_progress(70, "analyzing_source_tree")
            metadata = analyze_repository(
                repository,
                archive_source,
                languages,
                file_cache=store,
                user_id=user_id,
            )

        snapshot_id = str(uuid4())
        metadata.snapshot_id = snapshot_id
        metadata.snapshot_fingerprint = fingerprint
        metadata.commit_sha = getattr(repository, "commit_sha", None)

        if on_progress:
            on_progress(90, "persisting_snapshot")
        if analysis_cache is not None:
            analysis_cache[(user_id, metadata.id)] = metadata
        store.save_analysis(metadata.id, metadata.model_dump(mode="json"), user_id=user_id)
        source_files = (
            snapshot["source_files"]
            if snapshot is not None
            else extract_source_snapshot(archive_source)
        )
        store.save_repository_snapshot(
            metadata.id,
            fingerprint,
            metadata.model_dump(mode="json"),
            source_files,
            snapshot_id=snapshot_id,
            user_id=user_id,
        )
        store.prune_repository_snapshots(
            metadata.id,
            keep=cfg.snapshot_retention_keep,
            user_id=user_id,
        )
    return metadata


def run_documentation_pipeline(
    *,
    snapshot_id_input: str | None,
    repository_url_input: str | None,
    user_id: UUID,
    store: DocumentationStore,
    github: Any,
    settings: Settings,
    generator_cls: Any = GeminiDocumentationGenerator,
    on_progress: ProgressCallback | None = None,
) -> dict[str, Any]:
    """Generate and persist repository documentation using cached synthesis passes when available."""
    document_id = str(uuid4())
    repository_id = str(repository_url_input or "snapshot")
    snapshot_id: str | None = None
    fingerprint: str | None = None
    documentation_fingerprint: str | None = None
    wiki = None

    try:
        with tempfile.TemporaryDirectory(prefix="archon-doc-archive-") as temp_dir:
            archive_source: bytes | Path | None = None
            repository: GitHubRepository | None = None
            snapshot = None

            if snapshot_id_input:
                if on_progress:
                    on_progress(15, "loading_snapshot")
                snapshot = store.get_repository_snapshot_by_id(snapshot_id_input, user_id=user_id)
                if snapshot is None:
                    raise LookupError("Repository snapshot was not found.")
                metadata = RepositoryMetadata.model_validate(snapshot["metadata"])
                repository_id = metadata.full_name
                fingerprint = snapshot["fingerprint"]
                snapshot_id = snapshot["snapshot_id"]
            else:
                if repository_url_input is None:
                    raise ValueError("Provide a repository URL or analyzed snapshot ID.")
                if on_progress:
                    on_progress(15, "fetching_repository")
                effective_github = _effective_github_client(github, user_id, store, settings)
                repository = effective_github.fetch_repository(str(repository_url_input))
                repository_id = repository.full_name
                languages = effective_github.fetch_languages(repository)
                if on_progress:
                    on_progress(30, "downloading_archive")
                archive_source = _download_archive_safely(effective_github, repository, Path(temp_dir))
                fingerprint = archive_fingerprint(archive_source)
                snapshot = store.get_repository_snapshot(
                    repository.full_name, fingerprint, user_id=user_id
                )
                if snapshot is not None:
                    metadata = RepositoryMetadata.model_validate(snapshot["metadata"])
                    snapshot_id = snapshot["snapshot_id"]
                else:
                    if on_progress:
                        on_progress(45, "analyzing_repository")
                    metadata = analyze_repository(
                        repository, archive_source, languages, file_cache=store, user_id=user_id
                    )
                    snapshot_id = str(uuid4())
                    metadata.snapshot_id = snapshot_id
                    metadata.snapshot_fingerprint = fingerprint

            documentation_fingerprint = documentation_cache_fingerprint(fingerprint)
            cached = store.get_completed_by_fingerprint(
                repository_id, documentation_fingerprint, user_id=user_id
            )
            if cached is not None:
                if snapshot is None:
                    if archive_source is None:
                        raise DocumentationGenerationError("Source archive was unavailable for this snapshot.")
                    store.save_analysis(repository_id, metadata.model_dump(mode="json"), user_id=user_id)
                    store.save_repository_snapshot(
                        repository_id,
                        fingerprint,
                        metadata.model_dump(mode="json"),
                        extract_source_snapshot(archive_source),
                        snapshot_id=snapshot_id,
                        user_id=user_id,
                    )
                if snapshot_id:
                    store.attach_documentation_to_snapshot(
                        cached["id"], snapshot_id, fingerprint
                    )
                if on_progress:
                    on_progress(100, "cache_hit")
                return store.get(cached["id"], user_id=user_id) or cached

            if on_progress:
                on_progress(55, "building_wiki")
            wiki = build_documentation_wiki(metadata, metadata.intelligence)
            if metadata.intelligence is None:
                raise DocumentationGenerationError("Repository intelligence is unavailable.")
            if snapshot_id_input is None and repository is not None and archive_source is not None:
                snapshot = store.get_repository_snapshot(repository_id, fingerprint, user_id=user_id)
            if snapshot is None:
                if archive_source is None:
                    raise DocumentationGenerationError("Source archive was unavailable for this snapshot.")
                store.save_analysis(metadata.full_name, metadata.model_dump(mode="json"), user_id=user_id)
                store.save_repository_snapshot(
                    metadata.full_name,
                    fingerprint,
                    metadata.model_dump(mode="json"),
                    extract_source_snapshot(archive_source),
                    snapshot_id=snapshot_id,
                    user_id=user_id,
                )

        if on_progress:
            on_progress(75, "synthesizing_documentation")
        generator = generator_cls(settings)
        documents, _ = synthesize(
            metadata,
            metadata.intelligence,
            fingerprint,
            store,
            settings,
            generator=generator,
            user_id=user_id,
        )
        validation_pass = store.get_pass(
            metadata.full_name, synthesis_pass_fingerprint(fingerprint), 8, user_id=user_id
        )
        validation = validation_pass.get("validated") if validation_pass else None

        if on_progress:
            on_progress(95, "saving_documentation")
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
            user_id=user_id,
        )
        record = store.get(document_id, user_id=user_id)
        if record is None:
            raise DocumentationGenerationError("Documentation could not be stored.")
        in_tok, out_tok = getattr(generator, "last_usage_tokens", (0, 0))
        record["_usage_tokens"] = (int(in_tok), int(out_tok))
        return record
    except DocumentationGenerationError as exc:
        store.save(
            document_id,
            repository_id,
            "failed",
            {},
            wiki=wiki.model_dump(mode="json") if wiki is not None else None,
            error=str(exc),
            fingerprint=documentation_fingerprint,
            snapshot_id=snapshot_id,
            source_fingerprint=fingerprint,
            user_id=user_id,
        )
        raise
