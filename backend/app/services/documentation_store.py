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

    def __init__(self, database_url: str) -> None:
        self.database_url = database_url
        if database_url.startswith("sqlite:///"):
            self.dialect = "sqlite"
            self.adapter: BaseDatabaseAdapter = SQLiteAdapter(database_url)
            self.path = getattr(self.adapter, "path", database_url)
        elif database_url.startswith(("postgresql+psycopg://", "postgresql://")):
            self.dialect = "postgresql"
            self.adapter = PostgresAdapter(database_url)
            self.path = database_url
        else:
            raise ValueError(
                f"Unsupported database URL scheme: {database_url!r}. "
                "Supported schemes are sqlite:/// and postgresql+psycopg:// (or postgresql://)."
            )

    @contextmanager
    def _connect(self) -> Iterator[Any]:
        """Provides an active database connection context for transactional execution."""
        with self.adapter.connect_context() as conn:
            yield conn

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
