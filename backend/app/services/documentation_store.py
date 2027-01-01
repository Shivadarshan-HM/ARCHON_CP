from __future__ import annotations

from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

from app.services.db.base import BaseDatabaseAdapter
from app.services.db.sqlite_adapter import SQLiteAdapter, _resolve_sqlite_path
from app.services.db.postgres_adapter import PostgresAdapter


def _database_path(database_url: str) -> str:
    """Helper to resolve SQLite database path for backward compatibility."""
    return _resolve_sqlite_path(database_url)


class DocumentationStore:
    """Application-facing facade for ARCHON documentation and snapshot persistence.
    
    Supports SQLite (sqlite:///) and PostgreSQL (postgresql+psycopg://, postgresql://)
    via dialect-aware database adapters, with complete user-level data isolation.
    """

    def __init__(
        self,
        database_url: str,
        migration_url: str | None = None,
        auto_initialize: bool = True,
    ) -> None:
        self.database_url = database_url
        self.migration_url = migration_url
        if database_url.startswith("sqlite:///"):
            self.dialect = "sqlite"
            self.adapter: BaseDatabaseAdapter = SQLiteAdapter(database_url)
            self.path = getattr(self.adapter, "path", database_url)
        elif database_url.startswith(("postgresql+psycopg://", "postgresql://")):
            self.dialect = "postgresql"
            self.adapter = PostgresAdapter(
                database_url,
                migration_url=migration_url,
                auto_initialize=auto_initialize,
            )
            self.path = database_url
        else:
            raise ValueError(
                f"Unsupported database URL scheme: {database_url!r}. "
                "Supported schemes are sqlite:/// and postgresql+psycopg:// (or postgresql://)."
            )

    @classmethod
    def from_settings(
        cls,
        settings: Any,
        *,
        auto_initialize: bool = True,
    ) -> "DocumentationStore":
        """Build a DocumentationStore from Settings using pooled runtime and unpooled migration URLs."""
        db_url = getattr(settings, "effective_database_url", None) or settings.database_url
        migration_url = getattr(settings, "effective_migration_url", None)
        return cls(db_url, migration_url=migration_url, auto_initialize=auto_initialize)

    @contextmanager
    def _connect(self) -> Iterator[Any]:
        """Provides an active database connection context for transactional execution."""
        with self.adapter.connect_context() as conn:
            yield conn

    def close(self) -> None:
        close_fn = getattr(self.adapter, "close", None)
        if callable(close_fn):
            close_fn()

    def save_analysis(
        self, repository_id: str, metadata: dict[str, Any], user_id: Any = None
    ) -> None:
        self.adapter.save_analysis(repository_id, metadata, user_id=user_id)

    def get_analysis(
        self, repository_id: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        return self.adapter.get_analysis(repository_id, user_id=user_id)

    def save_repository_snapshot(
        self,
        repository_id: str,
        fingerprint: str,
        metadata: dict[str, Any],
        source_files: dict[str, str],
        snapshot_id: str | None = None,
        user_id: Any = None,
    ) -> str:
        return self.adapter.save_repository_snapshot(
            repository_id,
            fingerprint,
            metadata,
            source_files,
            snapshot_id=snapshot_id,
            user_id=user_id,
        )

    def get_repository_snapshot(
        self,
        repository_id: str,
        fingerprint: str | None = None,
        snapshot_id: str | None = None,
        user_id: Any = None,
    ) -> dict[str, Any] | None:
        return self.adapter.get_repository_snapshot(
            repository_id, fingerprint=fingerprint, snapshot_id=snapshot_id, user_id=user_id
        )

    def get_repository_snapshot_by_id(
        self, snapshot_id: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        return self.adapter.get_repository_snapshot_by_id(snapshot_id, user_id=user_id)

    def attach_documentation_to_snapshot(
        self, document_id: str, snapshot_id: str, source_fingerprint: str
    ) -> None:
        self.adapter.attach_documentation_to_snapshot(
            document_id, snapshot_id, source_fingerprint
        )

    def list_repository_snapshots(
        self, repository_id: str, limit: int = 10, user_id: Any = None
    ) -> list[dict[str, Any]]:
        return self.adapter.list_repository_snapshots(repository_id, limit=limit, user_id=user_id)

    def prune_repository_snapshots(
        self, repository_id: str, keep: int = 5, user_id: Any = None
    ) -> None:
        self.adapter.prune_repository_snapshots(repository_id, keep=keep, user_id=user_id)

    def list_all_repository_snapshots(
        self, limit: int = 50, user_id: Any = None
    ) -> list[dict[str, Any]]:
        return self.adapter.list_all_repository_snapshots(limit=limit, user_id=user_id)

    def list_repository_analyses(self, user_id: Any = None) -> list[dict[str, Any]]:
        return self.adapter.list_repository_analyses(user_id=user_id)

    def count_repository_snapshots(
        self, repository_id: str | None = None, user_id: Any = None
    ) -> int:
        return self.adapter.count_repository_snapshots(repository_id=repository_id, user_id=user_id)

    def count_workspace(self, user_id: Any = None) -> dict[str, int]:
        return self.adapter.count_workspace(user_id=user_id)

    def get_source_analysis_cache(
        self, cache_key: str, parser_version: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        return self.adapter.get_source_analysis_cache(
            cache_key, parser_version, user_id=user_id
        )

    def save_source_analysis_cache(
        self, cache_key: str, parser_version: str, result: dict[str, Any], user_id: Any = None
    ) -> None:
        self.adapter.save_source_analysis_cache(
            cache_key, parser_version, result, user_id=user_id
        )

    def save(
        self,
        document_id: str,
        repository_id: str,
        status: str,
        documents: dict[str, str],
        wiki: dict[str, Any] | None = None,
        error: str | None = None,
        fingerprint: str | None = None,
        validation: dict[str, Any] | None = None,
        snapshot_id: str | None = None,
        source_fingerprint: str | None = None,
        user_id: Any = None,
    ) -> None:
        self.adapter.save_documentation(
            document_id=document_id,
            repository_id=repository_id,
            status=status,
            documents=documents,
            wiki=wiki,
            error=error,
            fingerprint=fingerprint,
            validation=validation,
            snapshot_id=snapshot_id,
            source_fingerprint=source_fingerprint,
            user_id=user_id,
        )

    def get(self, document_id: str, user_id: Any = None) -> dict[str, Any] | None:
        return self.adapter.get_documentation(document_id, user_id=user_id)

    def list_documentation(
        self, limit: int = 100, user_id: Any = None
    ) -> list[dict[str, Any]]:
        return self.adapter.list_documentation(limit=limit, user_id=user_id)

    def get_latest_documentation(
        self, repository_id: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        return self.adapter.get_latest_documentation(repository_id, user_id=user_id)

    def save_pass(
        self,
        repository_id: str,
        fingerprint: str,
        pass_number: int,
        result: dict[str, Any],
        user_id: Any = None,
    ) -> None:
        self.adapter.save_pass(
            repository_id, fingerprint, pass_number, result, user_id=user_id
        )

    def get_pass(
        self, repository_id: str, fingerprint: str, pass_number: int, user_id: Any = None
    ) -> dict[str, Any] | None:
        return self.adapter.get_pass(
            repository_id, fingerprint, pass_number, user_id=user_id
        )

    def get_completed_by_fingerprint(
        self, repository_id: str, fingerprint: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        return self.adapter.get_completed_by_fingerprint(
            repository_id, fingerprint, user_id=user_id
        )

    def get_or_create_workspace(
        self, user_id: Any, name: str | None = None
    ) -> dict[str, Any]:
        return self.adapter.get_or_create_workspace(user_id=user_id, name=name)

    def get_workspace(self, user_id: Any) -> dict[str, Any] | None:
        return self.adapter.get_workspace(user_id=user_id)

    def create_or_get_job(
        self,
        job_id: str,
        user_id: Any,
        job_type: str,
        dedupe_key: str,
        payload: dict[str, Any],
        max_attempts: int = 3,
    ) -> tuple[dict[str, Any], bool]:
        return self.adapter.create_or_get_job(
            job_id=job_id,
            user_id=user_id,
            job_type=job_type,
            dedupe_key=dedupe_key,
            payload=payload,
            max_attempts=max_attempts,
        )

    def get_job(self, job_id: str, user_id: Any) -> dict[str, Any] | None:
        return self.adapter.get_job(job_id=job_id, user_id=user_id)

    def get_job_internal(self, job_id: str) -> dict[str, Any] | None:
        return self.adapter.get_job_internal(job_id=job_id)

    def list_jobs(self, user_id: Any, limit: int = 50) -> list[dict[str, Any]]:
        return self.adapter.list_jobs(user_id=user_id, limit=limit)

    def update_job(
        self,
        job_id: str,
        *,
        status: str | None = None,
        progress: int | None = None,
        stage: str | None = None,
        result: dict[str, Any] | None = None,
        error: str | None = None,
        attempts: int | None = None,
        expected_lease_token: str | None = None,
        lease_token: str | None = None,
    ) -> dict[str, Any] | None:
        return self.adapter.update_job(
            job_id=job_id,
            status=status,
            progress=progress,
            stage=stage,
            result=result,
            error=error,
            attempts=attempts,
            expected_lease_token=expected_lease_token,
            lease_token=lease_token,
        )

    def acquire_job_lease(self, job_id: str, lease_token: str) -> dict[str, Any] | None:
        return self.adapter.acquire_job_lease(job_id, lease_token)

    def list_stale_active_jobs(self, stale_before: Any) -> list[dict[str, Any]]:
        return self.adapter.list_stale_active_jobs(stale_before)

    def delete_repository_data(self, repository_id: str, user_id: Any) -> dict[str, int]:
        return self.adapter.delete_repository_data(repository_id, user_id=user_id)

    def delete_snapshot(self, repository_id: str, snapshot_id: str, user_id: Any) -> bool:
        return self.adapter.delete_snapshot(repository_id, snapshot_id, user_id=user_id)

    def delete_documentation(self, document_id: str, user_id: Any) -> bool:
        return self.adapter.delete_documentation(document_id, user_id=user_id)

    def delete_workspace_data(self, user_id: Any) -> dict[str, int]:
        return self.adapter.delete_workspace_data(user_id=user_id)

    def save_github_oauth_state(self, state: str, user_id: Any, expires_at: Any) -> None:
        self.adapter.save_github_oauth_state(state, user_id, expires_at)

    def consume_github_oauth_state(self, state: str, user_id: Any) -> bool:
        return self.adapter.consume_github_oauth_state(state, user_id)

    def save_github_token(
        self,
        user_id: Any,
        encrypted_token: str,
        github_login: str | None = None,
        scope: str | None = None,
    ) -> None:
        self.adapter.save_github_token(user_id, encrypted_token, github_login=github_login, scope=scope)

    def get_github_token(self, user_id: Any) -> dict[str, Any] | None:
        return self.adapter.get_github_token(user_id)

    def delete_github_token(self, user_id: Any) -> bool:
        return self.adapter.delete_github_token(user_id)

    def record_usage_event(
        self,
        *,
        event_id: str,
        user_id: Any,
        operation: str,
        status: str,
        idempotency_key: str,
        repository_id: str | None = None,
        input_tokens: int = 0,
        output_tokens: int = 0,
        duration_ms: int = 0,
    ) -> bool:
        return self.adapter.record_usage_event(
            event_id=event_id,
            user_id=user_id,
            operation=operation,
            status=status,
            idempotency_key=idempotency_key,
            repository_id=repository_id,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            duration_ms=duration_ms,
        )

    def get_usage_summary(self, user_id: Any, recent_limit: int = 20) -> dict[str, Any]:
        return self.adapter.get_usage_summary(user_id, recent_limit=recent_limit)

    def reserve_monthly_quota(
        self, user_id: Any, operation: str, month_key: str, limit: int
    ) -> tuple[bool, int]:
        return self.adapter.reserve_monthly_quota(user_id, operation, month_key, limit)

    def release_monthly_quota(
        self, user_id: Any, operation: str, month_key: str
    ) -> int:
        return self.adapter.release_monthly_quota(user_id, operation, month_key)

    def get_monthly_quota_usage(
        self, user_id: Any, operation: str, month_key: str
    ) -> int:
        return self.adapter.get_monthly_quota_usage(user_id, operation, month_key)
