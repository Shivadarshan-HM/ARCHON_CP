from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3
from typing import Any, Iterator
from uuid import uuid4

from app.services.db.base import BaseDatabaseAdapter


def _resolve_sqlite_path(database_url: str) -> str:
    if not database_url.startswith("sqlite:///"):
        raise ValueError("SQLite adapter requires a sqlite:/// DATABASE_URL.")
    raw_path = database_url.removeprefix("sqlite:///")
    p = Path(raw_path)
    if not p.is_absolute():
        backend_dir = Path(__file__).resolve().parent.parent.parent
        root_dir = backend_dir.parent
        if (root_dir / p.name).exists():
            return str((root_dir / p.name).resolve())
        elif (backend_dir / p.name).exists():
            return str((backend_dir / p.name).resolve())
    return raw_path


class SQLiteAdapter(BaseDatabaseAdapter):
    """SQLite implementation of the ARCHON database adapter."""

    def __init__(self, database_url: str) -> None:
        self.path = _resolve_sqlite_path(database_url)
        parent = Path(self.path).parent
        if parent != Path("."):
            parent.mkdir(parents=True, exist_ok=True)
        self.initialize()

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.path)
        connection.row_factory = sqlite3.Row
        return connection

    @contextmanager
    def connect_context(self) -> Iterator[sqlite3.Connection]:
        conn = self._connect()
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def initialize(self) -> None:
        with self.connect_context() as connection:
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS repository_analyses (
                    repository_id TEXT PRIMARY KEY,
                    metadata_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS repository_snapshots (
                    repository_id TEXT NOT NULL,
                    fingerprint TEXT NOT NULL,
                    metadata_json TEXT NOT NULL,
                    source_files_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (repository_id, fingerprint)
                )
                """
            )
            connection.execute(
                "CREATE INDEX IF NOT EXISTS idx_repository_snapshots_recent ON repository_snapshots(repository_id, created_at DESC)"
            )
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS analysis_snapshots (
                    snapshot_id TEXT PRIMARY KEY,
                    repository_id TEXT NOT NULL,
                    fingerprint TEXT NOT NULL,
                    metadata_json TEXT NOT NULL,
                    source_files_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
                """
            )
            connection.execute(
                "CREATE INDEX IF NOT EXISTS idx_analysis_snapshots_recent ON analysis_snapshots(repository_id, created_at DESC)"
            )
            snapshot_count = connection.execute(
                "SELECT COUNT(*) AS count FROM analysis_snapshots"
            ).fetchone()["count"]
            if snapshot_count == 0:
                legacy_rows = connection.execute(
                    "SELECT repository_id, fingerprint, metadata_json, source_files_json, created_at FROM repository_snapshots"
                ).fetchall()
                for row in legacy_rows:
                    snapshot_id = str(uuid4())
                    metadata = json.loads(row["metadata_json"])
                    metadata.setdefault("snapshot_id", snapshot_id)
                    metadata.setdefault("snapshot_fingerprint", row["fingerprint"])
                    connection.execute(
                        """
                        INSERT INTO analysis_snapshots
                        (snapshot_id, repository_id, fingerprint, metadata_json, source_files_json, created_at)
                        VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        (
                            snapshot_id,
                            row["repository_id"],
                            row["fingerprint"],
                            json.dumps(metadata),
                            row["source_files_json"],
                            row["created_at"],
                        ),
                    )
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS source_analysis_cache (
                    cache_key TEXT PRIMARY KEY,
                    parser_version TEXT NOT NULL,
                    result_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS documentation (
                    id TEXT PRIMARY KEY,
                    repository_id TEXT NOT NULL,
                    status TEXT NOT NULL,
                    documents_json TEXT NOT NULL,
                    error TEXT,
                    validation_json TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            columns = {
                row["name"]
                for row in connection.execute("PRAGMA table_info(documentation)").fetchall()
            }
            if "wiki_json" not in columns:
                connection.execute("ALTER TABLE documentation ADD COLUMN wiki_json TEXT")
            if "fingerprint" not in columns:
                connection.execute("ALTER TABLE documentation ADD COLUMN fingerprint TEXT")
            if "validation_json" not in columns:
                connection.execute("ALTER TABLE documentation ADD COLUMN validation_json TEXT")
            if "snapshot_id" not in columns:
                connection.execute("ALTER TABLE documentation ADD COLUMN snapshot_id TEXT")
            if "source_fingerprint" not in columns:
                connection.execute("ALTER TABLE documentation ADD COLUMN source_fingerprint TEXT")
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS synthesis_passes (
                    repository_id TEXT NOT NULL,
                    fingerprint TEXT NOT NULL,
                    pass_number INTEGER NOT NULL,
                    result_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (repository_id, fingerprint, pass_number)
                )
                """
            )
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS user_workspaces (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL UNIQUE,
                    name TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    settings_json TEXT NOT NULL
                )
                """
            )
            connection.execute(
                "CREATE INDEX IF NOT EXISTS idx_user_workspaces_user_id ON user_workspaces(user_id)"
            )

    def save_analysis(
        self, repository_id: str, metadata: dict[str, Any], user_id: Any = None
    ) -> None:
        with self.connect_context() as connection:
            connection.execute(
                """
                INSERT OR REPLACE INTO repository_analyses
                (repository_id, metadata_json, updated_at)
                VALUES (?, ?, ?)
                """,
                (
                    repository_id,
                    json.dumps(metadata),
                    datetime.now(timezone.utc).isoformat(),
                ),
            )

    def get_analysis(
        self, repository_id: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        with self.connect_context() as connection:
            row = connection.execute(
                "SELECT metadata_json FROM repository_analyses WHERE repository_id = ?",
                (repository_id,),
            ).fetchone()
        return json.loads(row["metadata_json"]) if row else None

    def save_repository_snapshot(
        self,
        repository_id: str,
        fingerprint: str,
        metadata: dict[str, Any],
        source_files: dict[str, str],
        snapshot_id: str | None = None,
        user_id: Any = None,
    ) -> str:
        snapshot_id = snapshot_id or str(uuid4())
        metadata = dict(metadata)
        metadata["snapshot_id"] = snapshot_id
        metadata["snapshot_fingerprint"] = fingerprint
        now = datetime.now(timezone.utc).isoformat()
        with self.connect_context() as connection:
            connection.execute(
                """
                INSERT INTO analysis_snapshots
                (snapshot_id, repository_id, fingerprint, metadata_json, source_files_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    snapshot_id,
                    repository_id,
                    fingerprint,
                    json.dumps(metadata),
                    json.dumps(source_files),
                    now,
                ),
            )
        return snapshot_id

    def get_repository_snapshot(
        self,
        repository_id: str,
        fingerprint: str | None = None,
        snapshot_id: str | None = None,
        user_id: Any = None,
    ) -> dict[str, Any] | None:
        with self.connect_context() as connection:
            if snapshot_id is not None:
                row = connection.execute(
                    """
                    SELECT snapshot_id, fingerprint, metadata_json, source_files_json, created_at
                    FROM analysis_snapshots WHERE repository_id = ? AND snapshot_id = ?
                    """,
                    (repository_id, snapshot_id),
                ).fetchone()
            elif fingerprint is None:
                row = connection.execute(
                    """
                    SELECT snapshot_id, fingerprint, metadata_json, source_files_json, created_at
                    FROM analysis_snapshots WHERE repository_id = ?
                    ORDER BY created_at DESC LIMIT 1
                    """,
                    (repository_id,),
                ).fetchone()
            else:
                row = connection.execute(
                    """
                    SELECT snapshot_id, fingerprint, metadata_json, source_files_json, created_at
                    FROM analysis_snapshots WHERE repository_id = ? AND fingerprint = ?
                    ORDER BY created_at DESC LIMIT 1
                    """,
                    (repository_id, fingerprint),
                ).fetchone()
        if row is None:
            return None
        return {
            "repository_id": repository_id,
            "snapshot_id": row["snapshot_id"],
            "fingerprint": row["fingerprint"],
            "metadata": json.loads(row["metadata_json"]),
            "source_files": json.loads(row["source_files_json"]),
            "created_at": datetime.fromisoformat(row["created_at"]),
        }

    def get_repository_snapshot_by_id(
        self, snapshot_id: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        with self.connect_context() as connection:
            row = connection.execute(
                """
                SELECT snapshot_id, repository_id, fingerprint, metadata_json, source_files_json, created_at
                FROM analysis_snapshots WHERE snapshot_id = ?
                """,
                (snapshot_id,),
            ).fetchone()
        if row is None:
            return None
        return {
            "snapshot_id": row["snapshot_id"],
            "repository_id": row["repository_id"],
            "fingerprint": row["fingerprint"],
            "metadata": json.loads(row["metadata_json"]),
            "source_files": json.loads(row["source_files_json"]),
            "created_at": datetime.fromisoformat(row["created_at"]),
        }

    def attach_documentation_to_snapshot(
        self,
        document_id: str,
        snapshot_id: str,
        source_fingerprint: str,
        user_id: Any = None,
    ) -> None:
        with self.connect_context() as connection:
            connection.execute(
                """
                UPDATE documentation
                SET snapshot_id = COALESCE(snapshot_id, ?),
                    source_fingerprint = COALESCE(source_fingerprint, ?)
                WHERE id = ?
                """,
                (snapshot_id, source_fingerprint, document_id),
            )

    def list_repository_snapshots(
        self, repository_id: str, limit: int = 10, user_id: Any = None
    ) -> list[dict[str, Any]]:
        with self.connect_context() as connection:
            rows = connection.execute(
                """
                SELECT snapshot_id, fingerprint, metadata_json, created_at FROM analysis_snapshots
                WHERE repository_id = ? ORDER BY created_at DESC LIMIT ?
                """,
                (repository_id, max(1, min(limit, 500))),
            ).fetchall()
        return [
            {
                "snapshot_id": row["snapshot_id"],
                "fingerprint": row["fingerprint"],
                "metadata": json.loads(row["metadata_json"]),
                "created_at": datetime.fromisoformat(row["created_at"]),
            }
            for row in rows
        ]

    def prune_repository_snapshots(
        self, repository_id: str, keep: int = 5, user_id: Any = None
    ) -> None:
        with self.connect_context() as connection:
            connection.execute(
                """
                DELETE FROM analysis_snapshots
                WHERE repository_id = ? AND snapshot_id NOT IN (
                    SELECT snapshot_id FROM analysis_snapshots
                    WHERE repository_id = ? ORDER BY created_at DESC LIMIT ?
                )
                """,
                (repository_id, repository_id, max(1, min(keep, 20))),
            )

    def list_all_repository_snapshots(
        self, limit: int = 50, user_id: Any = None
    ) -> list[dict[str, Any]]:
        with self.connect_context() as connection:
            rows = connection.execute(
                """
                SELECT snapshot_id, repository_id, fingerprint, metadata_json, created_at
                FROM analysis_snapshots ORDER BY created_at DESC LIMIT ?
                """,
                (max(1, min(limit, 500)),),
            ).fetchall()
        return [
            {
                "snapshot_id": row["snapshot_id"],
                "repository_id": row["repository_id"],
                "fingerprint": row["fingerprint"],
                "metadata": json.loads(row["metadata_json"]),
                "created_at": datetime.fromisoformat(row["created_at"]),
            }
            for row in rows
        ]

    def list_repository_analyses(
        self, user_id: Any = None
    ) -> list[dict[str, Any]]:
        with self.connect_context() as connection:
            rows = connection.execute(
                "SELECT repository_id, metadata_json, updated_at FROM repository_analyses ORDER BY updated_at DESC"
            ).fetchall()
        return [
            {
                "repository_id": row["repository_id"],
                "metadata": json.loads(row["metadata_json"]),
                "updated_at": datetime.fromisoformat(row["updated_at"]),
            }
            for row in rows
        ]

    def count_repository_snapshots(
        self, repository_id: str | None = None, user_id: Any = None
    ) -> int:
        with self.connect_context() as connection:
            if repository_id is None:
                row = connection.execute(
                    "SELECT COUNT(*) AS count FROM analysis_snapshots"
                ).fetchone()
            else:
                row = connection.execute(
                    "SELECT COUNT(*) AS count FROM analysis_snapshots WHERE repository_id = ?",
                    (repository_id,),
                ).fetchone()
        return int(row["count"])

    def count_workspace(self, user_id: Any = None) -> dict[str, int]:
        with self.connect_context() as connection:
            row = connection.execute(
                """
                SELECT
                    (SELECT COUNT(DISTINCT repository_id) FROM analysis_snapshots) AS repositories,
                    (SELECT COUNT(*) FROM analysis_snapshots) AS snapshots,
                    (SELECT COUNT(DISTINCT repository_id) FROM documentation WHERE status = 'completed') AS documentation_projects
                """
            ).fetchone()
        return {
            "repositories": int(row["repositories"]),
            "snapshots": int(row["snapshots"]),
            "documentation_projects": int(row["documentation_projects"]),
        }

    def get_source_analysis_cache(
        self, cache_key: str, parser_version: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        with self.connect_context() as connection:
            row = connection.execute(
                """
                SELECT result_json FROM source_analysis_cache
                WHERE cache_key = ? AND parser_version = ?
                """,
                (cache_key, parser_version),
            ).fetchone()
            if row is not None:
                connection.execute(
                    "UPDATE source_analysis_cache SET updated_at = ? WHERE cache_key = ?",
                    (datetime.now(timezone.utc).isoformat(), cache_key),
                )
        return json.loads(row["result_json"]) if row else None

    def save_source_analysis_cache(
        self,
        cache_key: str,
        parser_version: str,
        result: dict[str, Any],
        user_id: Any = None,
    ) -> None:
        serialized = json.dumps(result, separators=(",", ":"))
        if len(serialized) > 500_000:
            return
        now = datetime.now(timezone.utc).isoformat()
        with self.connect_context() as connection:
            connection.execute(
                """
                INSERT OR REPLACE INTO source_analysis_cache
                (cache_key, parser_version, result_json, updated_at)
                VALUES (?, ?, ?, ?)
                """,
                (cache_key, parser_version, serialized, now),
            )
            connection.execute(
                """
                DELETE FROM source_analysis_cache WHERE cache_key IN (
                    SELECT cache_key FROM source_analysis_cache
                    ORDER BY updated_at DESC LIMIT -1 OFFSET 3000
                )
                """
            )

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
        now = datetime.now(timezone.utc).isoformat()
        with self.connect_context() as connection:
            connection.execute(
                """
                INSERT OR REPLACE INTO documentation
                (id, repository_id, status, documents_json, wiki_json, error, fingerprint, validation_json, snapshot_id, source_fingerprint, created_at, updated_at)
                VALUES (
                    ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                    COALESCE((SELECT created_at FROM documentation WHERE id = ?), ?),
                    ?
                )
                """,
                (
                    document_id,
                    repository_id,
                    status,
                    json.dumps(documents),
                    json.dumps(wiki) if wiki is not None else None,
                    error,
                    fingerprint,
                    json.dumps(validation) if validation is not None else None,
                    snapshot_id,
                    source_fingerprint,
                    document_id,
                    now,
                    now,
                ),
            )

    def get_documentation(
        self, document_id: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        with self.connect_context() as connection:
            row = connection.execute(
                "SELECT * FROM documentation WHERE id = ?", (document_id,)
            ).fetchone()
        if row is None:
            return None
        return {
            "id": row["id"],
            "repository_id": row["repository_id"],
            "snapshot_id": row["snapshot_id"],
            "source_fingerprint": row["source_fingerprint"],
            "status": row["status"],
            "documents": json.loads(row["documents_json"]),
            "wiki": json.loads(row["wiki_json"]) if row["wiki_json"] else None,
            "validation": json.loads(row["validation_json"]) if row["validation_json"] else None,
            "error": row["error"],
            "created_at": datetime.fromisoformat(row["created_at"]),
            "updated_at": datetime.fromisoformat(row["updated_at"]),
            "fingerprint": row["fingerprint"],
        }

    def list_documentation(
        self, limit: int = 100, user_id: Any = None
    ) -> list[dict[str, Any]]:
        with self.connect_context() as connection:
            rows = connection.execute(
                """
                SELECT id, repository_id, status, documents_json, snapshot_id,
                    source_fingerprint, fingerprint, created_at, updated_at
                FROM documentation ORDER BY updated_at DESC LIMIT ?
                """,
                (max(1, min(limit, 500)),),
            ).fetchall()
        results = []
        for row in rows:
            documents = json.loads(row["documents_json"])
            results.append(
                {
                    "id": row["id"],
                    "repository_id": row["repository_id"],
                    "status": row["status"],
                    "document_names": list(documents.keys()),
                    "document_count": len(documents),
                    "snapshot_id": row["snapshot_id"],
                    "source_fingerprint": row["source_fingerprint"],
                    "fingerprint": row["fingerprint"],
                    "created_at": datetime.fromisoformat(row["created_at"]),
                    "updated_at": datetime.fromisoformat(row["updated_at"]),
                }
            )
        return results

    def get_latest_documentation(
        self, repository_id: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        with self.connect_context() as connection:
            row = connection.execute(
                """
                SELECT id FROM documentation
                WHERE repository_id = ? AND status = 'completed'
                ORDER BY updated_at DESC LIMIT 1
                """,
                (repository_id,),
            ).fetchone()
        return self.get_documentation(row["id"], user_id=user_id) if row else None

    def save_pass(
        self,
        repository_id: str,
        fingerprint: str,
        pass_number: int,
        result: dict[str, Any],
        user_id: Any = None,
    ) -> None:
        with self.connect_context() as connection:
            connection.execute(
                """
                INSERT OR REPLACE INTO synthesis_passes
                (repository_id, fingerprint, pass_number, result_json, updated_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    repository_id,
                    fingerprint,
                    pass_number,
                    json.dumps(result),
                    datetime.now(timezone.utc).isoformat(),
                ),
            )

    def get_pass(
        self,
        repository_id: str,
        fingerprint: str,
        pass_number: int,
        user_id: Any = None,
    ) -> dict[str, Any] | None:
        with self.connect_context() as connection:
            row = connection.execute(
                """
                SELECT result_json FROM synthesis_passes
                WHERE repository_id = ? AND fingerprint = ? AND pass_number = ?
                """,
                (repository_id, fingerprint, pass_number),
            ).fetchone()
        return json.loads(row["result_json"]) if row else None

    def get_completed_by_fingerprint(
        self, repository_id: str, fingerprint: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        with self.connect_context() as connection:
            row = connection.execute(
                """
                SELECT * FROM documentation
                WHERE repository_id = ? AND fingerprint = ? AND status = 'completed'
                ORDER BY updated_at DESC LIMIT 1
                """,
                (repository_id, fingerprint),
            ).fetchone()
        if row is None:
            return None
        return self.get_documentation(row["id"], user_id=user_id)

    def get_or_create_workspace(
        self, user_id: Any, name: str | None = None
    ) -> dict[str, Any]:
        if not user_id:
            raise ValueError("user_id is required to provision a personal workspace.")
        user_uuid = str(user_id)
        workspace_id = str(uuid4())
        workspace_name = name or "Personal Workspace"
        now_iso = datetime.now(timezone.utc).isoformat()
        with self.connect_context() as conn:
            conn.execute(
                """
                INSERT OR IGNORE INTO user_workspaces (id, user_id, name, created_at, updated_at, settings_json)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (workspace_id, user_uuid, workspace_name, now_iso, now_iso, "{}"),
            )
            row = conn.execute(
                """
                SELECT id, user_id, name, created_at, updated_at, settings_json
                FROM user_workspaces
                WHERE user_id = ?
                """,
                (user_uuid,),
            ).fetchone()
            if not row:
                raise RuntimeError(f"Failed to retrieve or provision workspace for user {user_uuid}")
            return {
                "id": str(row["id"]),
                "user_id": str(row["user_id"]),
                "name": str(row["name"]),
                "created_at": datetime.fromisoformat(row["created_at"]),
                "updated_at": datetime.fromisoformat(row["updated_at"]),
                "settings": json.loads(row["settings_json"] or "{}"),
            }

    def get_workspace(self, user_id: Any) -> dict[str, Any] | None:
        if not user_id:
            return None
        user_uuid = str(user_id)
        with self.connect_context() as conn:
            row = conn.execute(
                """
                SELECT id, user_id, name, created_at, updated_at, settings_json
                FROM user_workspaces
                WHERE user_id = ?
                """,
                (user_uuid,),
            ).fetchone()
            if not row:
                return None
            return {
                "id": str(row["id"]),
                "user_id": str(row["user_id"]),
                "name": str(row["name"]),
                "created_at": datetime.fromisoformat(row["created_at"]),
                "updated_at": datetime.fromisoformat(row["updated_at"]),
                "settings": json.loads(row["settings_json"] or "{}"),
            }
