from __future__ import annotations

from abc import ABC, abstractmethod
from contextlib import contextmanager
from typing import Any, Iterator


class BaseDatabaseAdapter(ABC):
    """Abstract database adapter interface for ARCHON repository and documentation storage."""

    @abstractmethod
    def initialize(self) -> None:
        """Initialize database schemas, tables, and indexes idempotently."""
        pass

    @abstractmethod
    @contextmanager
    def connect_context(self) -> Iterator[Any]:
        """Context manager providing an active connection/transaction."""
        pass

    @abstractmethod
    def save_analysis(
        self, repository_id: str, metadata: dict[str, Any], user_id: Any = None
    ) -> None:
        pass

    @abstractmethod
    def get_analysis(
        self, repository_id: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        pass

    @abstractmethod
    def save_repository_snapshot(
        self,
        repository_id: str,
        fingerprint: str,
        metadata: dict[str, Any],
        source_files: dict[str, str],
        snapshot_id: str | None = None,
        user_id: Any = None,
    ) -> str:
        pass

    @abstractmethod
    def get_repository_snapshot(
        self,
        repository_id: str,
        fingerprint: str | None = None,
        snapshot_id: str | None = None,
        user_id: Any = None,
    ) -> dict[str, Any] | None:
        pass

    @abstractmethod
    def get_repository_snapshot_by_id(
        self, snapshot_id: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        pass

    @abstractmethod
    def attach_documentation_to_snapshot(
        self, document_id: str, snapshot_id: str, source_fingerprint: str
    ) -> None:
        pass

    @abstractmethod
    def list_repository_snapshots(
        self, repository_id: str, limit: int = 10, user_id: Any = None
    ) -> list[dict[str, Any]]:
        pass

    @abstractmethod
    def prune_repository_snapshots(
        self, repository_id: str, keep: int = 5, user_id: Any = None
    ) -> None:
        pass

    @abstractmethod
    def list_all_repository_snapshots(
        self, limit: int = 50, user_id: Any = None
    ) -> list[dict[str, Any]]:
        pass

    @abstractmethod
    def list_repository_analyses(self, user_id: Any = None) -> list[dict[str, Any]]:
        pass

    @abstractmethod
    def count_repository_snapshots(
        self, repository_id: str | None = None, user_id: Any = None
    ) -> int:
        pass

    @abstractmethod
    def count_workspace(self, user_id: Any = None) -> dict[str, int]:
        pass

    @abstractmethod
    def get_source_analysis_cache(
        self, cache_key: str, parser_version: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        pass

    @abstractmethod
    def save_source_analysis_cache(
        self, cache_key: str, parser_version: str, result: dict[str, Any], user_id: Any = None
    ) -> None:
        pass

    @abstractmethod
    def save_documentation(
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
        pass

    @abstractmethod
    def get_documentation(
        self, document_id: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        pass

    @abstractmethod
    def list_documentation(
        self, limit: int = 100, user_id: Any = None
    ) -> list[dict[str, Any]]:
        pass

    @abstractmethod
    def get_latest_documentation(
        self, repository_id: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        pass

    @abstractmethod
    def save_pass(
        self,
        repository_id: str,
        fingerprint: str,
        pass_number: int,
        result: dict[str, Any],
        user_id: Any = None,
    ) -> None:
        pass

    @abstractmethod
    def get_pass(
        self, repository_id: str, fingerprint: str, pass_number: int, user_id: Any = None
    ) -> dict[str, Any] | None:
        pass

    @abstractmethod
    def get_completed_by_fingerprint(
        self, repository_id: str, fingerprint: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        pass

    @abstractmethod
    def get_or_create_workspace(
        self, user_id: Any, name: str | None = None
    ) -> dict[str, Any]:
        """Atomically and idempotently retrieve or provision a personal workspace for the user."""
        pass

    @abstractmethod
    def get_workspace(self, user_id: Any) -> dict[str, Any] | None:
        """Retrieve existing personal workspace for the user if it exists."""
        pass
