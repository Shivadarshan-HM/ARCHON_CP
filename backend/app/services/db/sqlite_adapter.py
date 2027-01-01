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
        connection = sqlite3.connect(self.path, timeout=15.0)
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
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS analysis_jobs (
                    job_id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    job_type TEXT NOT NULL,
                    status TEXT NOT NULL,
                    dedupe_key TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    result_json TEXT,
                    progress INTEGER NOT NULL DEFAULT 0,
                    stage TEXT NOT NULL DEFAULT 'queued',
                    error TEXT,
                    attempts INTEGER NOT NULL DEFAULT 0,
                    max_attempts INTEGER NOT NULL DEFAULT 3,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            connection.execute(
                "CREATE INDEX IF NOT EXISTS idx_analysis_jobs_user_recent ON analysis_jobs(user_id, created_at DESC)"
            )
            connection.execute(
                "CREATE INDEX IF NOT EXISTS idx_analysis_jobs_dedupe ON analysis_jobs(user_id, job_type, dedupe_key, status)"
            )
            job_cols = {
                row["name"]
                for row in connection.execute("PRAGMA table_info(analysis_jobs)").fetchall()
            }
            if "lease_token" not in job_cols:
                connection.execute("ALTER TABLE analysis_jobs ADD COLUMN lease_token TEXT")
            for table_name in (
                "repository_analyses",
                "repository_snapshots",
                "analysis_snapshots",
                "documentation",
            ):
                cols = {
                    row["name"]
                    for row in connection.execute(f"PRAGMA table_info({table_name})").fetchall()
                }
                if "user_id" not in cols:
                    connection.execute(f"ALTER TABLE {table_name} ADD COLUMN user_id TEXT")
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS github_oauth_states (
                    state TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    expires_at TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
                """
            )
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS github_tokens (
                    user_id TEXT PRIMARY KEY,
                    encrypted_token TEXT NOT NULL,
                    github_login TEXT,
                    scope TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS usage_events (
                    event_id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    operation TEXT NOT NULL,
                    status TEXT NOT NULL,
                    idempotency_key TEXT NOT NULL,
                    repository_id TEXT,
                    input_tokens INTEGER NOT NULL DEFAULT 0,
                    output_tokens INTEGER NOT NULL DEFAULT 0,
                    total_tokens INTEGER NOT NULL DEFAULT 0,
                    duration_ms INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    UNIQUE (user_id, operation, idempotency_key)
                )
                """
            )
            connection.execute(
                "CREATE INDEX IF NOT EXISTS idx_usage_events_user_created ON usage_events(user_id, created_at DESC)"
            )
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS usage_quotas (
                    user_id TEXT NOT NULL,
                    month_key TEXT NOT NULL,
                    operation TEXT NOT NULL,
                    used_count INTEGER NOT NULL DEFAULT 0,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (user_id, month_key, operation)
                )
                """
            )

    def save_analysis(
        self, repository_id: str, metadata: dict[str, Any], user_id: Any = None
    ) -> None:
        with self.connect_context() as connection:
            connection.execute(
                """
                INSERT OR REPLACE INTO repository_analyses
                (repository_id, metadata_json, updated_at, user_id)
                VALUES (?, ?, ?, ?)
                """,
                (
                    repository_id,
                    json.dumps(metadata),
                    datetime.now(timezone.utc).isoformat(),
                    str(user_id) if user_id else None,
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
                (snapshot_id, repository_id, fingerprint, metadata_json, source_files_json, created_at, user_id)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    snapshot_id,
                    repository_id,
                    fingerprint,
                    json.dumps(metadata),
                    json.dumps(source_files),
                    now,
                    str(user_id) if user_id else None,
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
        keep_limit = max(1, min(keep, 20))
        user_uuid = str(user_id) if user_id else None
        with self.connect_context() as connection:
            if user_uuid:
                recent_rows = connection.execute(
                    "SELECT snapshot_id FROM analysis_snapshots WHERE repository_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT ?",
                    (repository_id, user_uuid, keep_limit),
                ).fetchall()
                doc_rows = connection.execute(
                    "SELECT DISTINCT snapshot_id FROM documentation WHERE repository_id = ? AND user_id = ? AND snapshot_id IS NOT NULL",
                    (repository_id, user_uuid),
                ).fetchall()
                job_rows = connection.execute(
                    "SELECT payload_json FROM analysis_jobs WHERE user_id = ? AND status IN ('queued', 'processing')",
                    (user_uuid,),
                ).fetchall()
            else:
                recent_rows = connection.execute(
                    "SELECT snapshot_id FROM analysis_snapshots WHERE repository_id = ? AND user_id IS NULL ORDER BY created_at DESC LIMIT ?",
                    (repository_id, keep_limit),
                ).fetchall()
                doc_rows = connection.execute(
                    "SELECT DISTINCT snapshot_id FROM documentation WHERE repository_id = ? AND user_id IS NULL AND snapshot_id IS NOT NULL",
                    (repository_id,),
                ).fetchall()
                job_rows = connection.execute(
                    "SELECT payload_json FROM analysis_jobs WHERE status IN ('queued', 'processing')"
                ).fetchall()

            protected: set[str] = {r["snapshot_id"] for r in recent_rows}
            protected.update(r["snapshot_id"] for r in doc_rows if r["snapshot_id"])
            for jr in job_rows:
                try:
                    snap_ref = json.loads(jr["payload_json"]).get("snapshot_id")
                    if snap_ref:
                        protected.add(str(snap_ref))
                except Exception:
                    pass

            placeholders = ",".join("?" for _ in protected)
            if user_uuid:
                if protected:
                    connection.execute(
                        f"DELETE FROM analysis_snapshots WHERE repository_id = ? AND user_id = ? AND snapshot_id NOT IN ({placeholders})",
                        (repository_id, user_uuid, *protected),
                    )
                else:
                    connection.execute(
                        "DELETE FROM analysis_snapshots WHERE repository_id = ? AND user_id = ?",
                        (repository_id, user_uuid),
                    )
                connection.execute(
                    """
                    DELETE FROM repository_snapshots
                    WHERE repository_id = ? AND user_id = ? AND fingerprint NOT IN (
                        SELECT DISTINCT fingerprint FROM analysis_snapshots WHERE repository_id = ? AND user_id = ?
                    )
                    """,
                    (repository_id, user_uuid, repository_id, user_uuid),
                )
            else:
                if protected:
                    connection.execute(
                        f"DELETE FROM analysis_snapshots WHERE repository_id = ? AND user_id IS NULL AND snapshot_id NOT IN ({placeholders})",
                        (repository_id, *protected),
                    )
                else:
                    connection.execute(
                        "DELETE FROM analysis_snapshots WHERE repository_id = ? AND user_id IS NULL",
                        (repository_id,),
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
                (id, repository_id, status, documents_json, wiki_json, error, fingerprint, validation_json, snapshot_id, source_fingerprint, user_id, created_at, updated_at)
                VALUES (
                    ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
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
                    str(user_id) if user_id else None,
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

    def _format_job_row(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "job_id": row["job_id"],
            "user_id": row["user_id"],
            "job_type": row["job_type"],
            "status": row["status"],
            "dedupe_key": row["dedupe_key"],
            "payload": json.loads(row["payload_json"]),
            "result": json.loads(row["result_json"]) if row["result_json"] else None,
            "progress": int(row["progress"]),
            "stage": row["stage"],
            "error": row["error"],
            "attempts": int(row["attempts"]),
            "max_attempts": int(row["max_attempts"]),
            "lease_token": row["lease_token"] if "lease_token" in row.keys() else None,
            "created_at": datetime.fromisoformat(row["created_at"]),
            "updated_at": datetime.fromisoformat(row["updated_at"]),
        }

    def create_or_get_job(
        self,
        job_id: str,
        user_id: Any,
        job_type: str,
        dedupe_key: str,
        payload: dict[str, Any],
        max_attempts: int = 3,
    ) -> tuple[dict[str, Any], bool]:
        if not user_id:
            raise ValueError("user_id is required to create a job.")
        user_uuid = str(user_id)
        now_iso = datetime.now(timezone.utc).isoformat()
        with self.connect_context() as conn:
            existing = conn.execute(
                """
                SELECT * FROM analysis_jobs
                WHERE user_id = ? AND job_type = ? AND dedupe_key = ?
                AND status IN ('queued', 'processing')
                ORDER BY created_at DESC LIMIT 1
                """,
                (user_uuid, job_type, dedupe_key),
            ).fetchone()
            if existing is not None:
                return self._format_job_row(existing), False
            conn.execute(
                """
                INSERT INTO analysis_jobs (
                    job_id, user_id, job_type, status, dedupe_key, payload_json,
                    result_json, progress, stage, error, attempts, max_attempts, created_at, updated_at
                ) VALUES (?, ?, ?, 'queued', ?, ?, NULL, 0, 'queued', NULL, 0, ?, ?, ?)
                """,
                (
                    job_id,
                    user_uuid,
                    job_type,
                    dedupe_key,
                    json.dumps(payload),
                    max(1, max_attempts),
                    now_iso,
                    now_iso,
                ),
            )
            row = conn.execute(
                "SELECT * FROM analysis_jobs WHERE job_id = ?",
                (job_id,),
            ).fetchone()
            return self._format_job_row(row), True

    def get_job(self, job_id: str, user_id: Any) -> dict[str, Any] | None:
        if not user_id:
            return None
        with self.connect_context() as conn:
            row = conn.execute(
                "SELECT * FROM analysis_jobs WHERE job_id = ? AND user_id = ?",
                (job_id, str(user_id)),
            ).fetchone()
        return self._format_job_row(row) if row else None

    def get_job_internal(self, job_id: str) -> dict[str, Any] | None:
        with self.connect_context() as conn:
            row = conn.execute(
                "SELECT * FROM analysis_jobs WHERE job_id = ?",
                (job_id,),
            ).fetchone()
        return self._format_job_row(row) if row else None

    def list_jobs(self, user_id: Any, limit: int = 50) -> list[dict[str, Any]]:
        if not user_id:
            return []
        with self.connect_context() as conn:
            rows = conn.execute(
                "SELECT * FROM analysis_jobs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
                (str(user_id), max(1, min(limit, 200))),
            ).fetchall()
        return [self._format_job_row(row) for row in rows]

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
        now_iso = datetime.now(timezone.utc).isoformat()
        updates: list[str] = ["updated_at = ?"]
        params: list[Any] = [now_iso]
        if status is not None:
            updates.append("status = ?")
            params.append(status)
        if progress is not None:
            updates.append("progress = ?")
            params.append(max(0, min(100, int(progress))))
        if stage is not None:
            updates.append("stage = ?")
            params.append(stage)
        if result is not None:
            updates.append("result_json = ?")
            params.append(json.dumps(result))
        if error is not None or status == "queued" or status == "completed":
            updates.append("error = ?")
            params.append(error)
        if attempts is not None:
            updates.append("attempts = ?")
            params.append(int(attempts))
        if lease_token is not None or status in {"queued", "completed", "failed"}:
            updates.append("lease_token = ?")
            params.append(lease_token if status not in {"completed", "failed"} else None)

        where_clause = "job_id = ?"
        params.append(job_id)
        if expected_lease_token is not None:
            where_clause += " AND lease_token = ?"
            params.append(expected_lease_token)

        with self.connect_context() as conn:
            cur = conn.execute(
                f"UPDATE analysis_jobs SET {', '.join(updates)} WHERE {where_clause}",
                tuple(params),
            )
            if int(cur.rowcount or 0) == 0:
                return None
            row = conn.execute(
                "SELECT * FROM analysis_jobs WHERE job_id = ?",
                (job_id,),
            ).fetchone()
        return self._format_job_row(row) if row else None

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

    def _format_job_row(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "job_id": row["job_id"],
            "user_id": row["user_id"],
            "job_type": row["job_type"],
            "status": row["status"],
            "dedupe_key": row["dedupe_key"],
            "payload": json.loads(row["payload_json"]),
            "result": json.loads(row["result_json"]) if row["result_json"] else None,
            "progress": int(row["progress"]),
            "stage": row["stage"],
            "error": row["error"],
            "attempts": int(row["attempts"]),
            "max_attempts": int(row["max_attempts"]),
            "lease_token": row["lease_token"] if "lease_token" in row.keys() else None,
            "created_at": datetime.fromisoformat(row["created_at"]),
            "updated_at": datetime.fromisoformat(row["updated_at"]),
        }

    def create_or_get_job(
        self,
        job_id: str,
        user_id: Any,
        job_type: str,
        dedupe_key: str,
        payload: dict[str, Any],
        max_attempts: int = 3,
    ) -> tuple[dict[str, Any], bool]:
        if not user_id:
            raise ValueError("user_id is required to create a job.")
        user_uuid = str(user_id)
        now_iso = datetime.now(timezone.utc).isoformat()
        with self.connect_context() as conn:
            existing = conn.execute(
                """
                SELECT * FROM analysis_jobs
                WHERE user_id = ? AND job_type = ? AND dedupe_key = ?
                AND status IN ('queued', 'processing')
                ORDER BY created_at DESC LIMIT 1
                """,
                (user_uuid, job_type, dedupe_key),
            ).fetchone()
            if existing is not None:
                return self._format_job_row(existing), False
            conn.execute(
                """
                INSERT INTO analysis_jobs (
                    job_id, user_id, job_type, status, dedupe_key, payload_json,
                    result_json, progress, stage, error, attempts, max_attempts, created_at, updated_at
                ) VALUES (?, ?, ?, 'queued', ?, ?, NULL, 0, 'queued', NULL, 0, ?, ?, ?)
                """,
                (
                    job_id,
                    user_uuid,
                    job_type,
                    dedupe_key,
                    json.dumps(payload),
                    max(1, max_attempts),
                    now_iso,
                    now_iso,
                ),
            )
            row = conn.execute(
                "SELECT * FROM analysis_jobs WHERE job_id = ?",
                (job_id,),
            ).fetchone()
            return self._format_job_row(row), True

    def get_job(self, job_id: str, user_id: Any) -> dict[str, Any] | None:
        if not user_id:
            return None
        with self.connect_context() as conn:
            row = conn.execute(
                "SELECT * FROM analysis_jobs WHERE job_id = ? AND user_id = ?",
                (job_id, str(user_id)),
            ).fetchone()
        return self._format_job_row(row) if row else None

    def get_job_internal(self, job_id: str) -> dict[str, Any] | None:
        with self.connect_context() as conn:
            row = conn.execute(
                "SELECT * FROM analysis_jobs WHERE job_id = ?",
                (job_id,),
            ).fetchone()
        return self._format_job_row(row) if row else None

    def list_jobs(self, user_id: Any, limit: int = 50) -> list[dict[str, Any]]:
        if not user_id:
            return []
        with self.connect_context() as conn:
            rows = conn.execute(
                "SELECT * FROM analysis_jobs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
                (str(user_id), max(1, min(limit, 200))),
            ).fetchall()
        return [self._format_job_row(row) for row in rows]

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
        now_iso = datetime.now(timezone.utc).isoformat()
        updates: list[str] = ["updated_at = ?"]
        params: list[Any] = [now_iso]
        if status is not None:
            updates.append("status = ?")
            params.append(status)
        if progress is not None:
            updates.append("progress = ?")
            params.append(max(0, min(100, int(progress))))
        if stage is not None:
            updates.append("stage = ?")
            params.append(stage)
        if result is not None:
            updates.append("result_json = ?")
            params.append(json.dumps(result))
        if error is not None or status == "queued" or status == "completed":
            updates.append("error = ?")
            params.append(error)
        if attempts is not None:
            updates.append("attempts = ?")
            params.append(int(attempts))
        if lease_token is not None or status in {"queued", "completed", "failed"}:
            updates.append("lease_token = ?")
            params.append(lease_token if status not in {"completed", "failed"} else None)

        where_clause = "job_id = ?"
        params.append(job_id)
        if expected_lease_token is not None:
            where_clause += " AND lease_token = ?"
            params.append(expected_lease_token)

        with self.connect_context() as conn:
            cur = conn.execute(
                f"UPDATE analysis_jobs SET {', '.join(updates)} WHERE {where_clause}",
                tuple(params),
            )
            if int(cur.rowcount or 0) == 0:
                return None
            row = conn.execute(
                "SELECT * FROM analysis_jobs WHERE job_id = ?",
                (job_id,),
            ).fetchone()
        return self._format_job_row(row) if row else None


    def delete_repository_data(self, repository_id: str, user_id: Any) -> dict[str, int]:
        if not user_id:
            return {"snapshots_deleted": 0, "documentation_deleted": 0, "analyses_deleted": 0, "jobs_deleted": 0}
        user_uuid = str(user_id)
        lower_repo = repository_id.lower()
        with self.connect_context() as conn:
            cur_snaps = conn.execute(
                "DELETE FROM analysis_snapshots WHERE repository_id = ? AND user_id = ?",
                (repository_id, user_uuid),
            )
            conn.execute(
                "DELETE FROM repository_snapshots WHERE repository_id = ? AND user_id = ?",
                (repository_id, user_uuid),
            )
            cur_docs = conn.execute(
                "DELETE FROM documentation WHERE repository_id = ? AND user_id = ?",
                (repository_id, user_uuid),
            )
            conn.execute(
                "DELETE FROM synthesis_passes WHERE repository_id = ?",
                (repository_id,),
            )
            cur_analyses = conn.execute(
                "DELETE FROM repository_analyses WHERE repository_id = ? AND user_id = ?",
                (repository_id, user_uuid),
            )
            cur_jobs = conn.execute(
                "DELETE FROM analysis_jobs WHERE user_id = ? AND dedupe_key IN (?, ?)",
                (user_uuid, f"analyze:{lower_repo}", f"doc:repo:{lower_repo}"),
            )
        return {
            "snapshots_deleted": int(cur_snaps.rowcount or 0),
            "documentation_deleted": int(cur_docs.rowcount or 0),
            "analyses_deleted": int(cur_analyses.rowcount or 0),
            "jobs_deleted": int(cur_jobs.rowcount or 0),
        }

    def delete_snapshot(self, repository_id: str, snapshot_id: str, user_id: Any) -> bool:
        if not user_id:
            return False
        user_uuid = str(user_id)
        with self.connect_context() as conn:
            row = conn.execute(
                "SELECT fingerprint FROM analysis_snapshots WHERE snapshot_id = ? AND repository_id = ? AND user_id = ?",
                (snapshot_id, repository_id, user_uuid),
            ).fetchone()
            if row is None:
                return False
            fingerprint = row["fingerprint"]
            conn.execute(
                "DELETE FROM documentation WHERE snapshot_id = ? AND user_id = ?",
                (snapshot_id, user_uuid),
            )
            conn.execute(
                "DELETE FROM analysis_snapshots WHERE snapshot_id = ? AND repository_id = ? AND user_id = ?",
                (snapshot_id, repository_id, user_uuid),
            )
            remaining_fp = conn.execute(
                "SELECT COUNT(*) AS cnt FROM analysis_snapshots WHERE repository_id = ? AND fingerprint = ? AND user_id = ?",
                (repository_id, fingerprint, user_uuid),
            ).fetchone()
            if remaining_fp and remaining_fp["cnt"] == 0:
                conn.execute(
                    "DELETE FROM repository_snapshots WHERE repository_id = ? AND fingerprint = ? AND user_id = ?",
                    (repository_id, fingerprint, user_uuid),
                )
            remaining_latest = conn.execute(
                "SELECT metadata_json FROM analysis_snapshots WHERE repository_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 1",
                (repository_id, user_uuid),
            ).fetchone()
            if remaining_latest is None:
                conn.execute(
                    "DELETE FROM repository_analyses WHERE repository_id = ? AND user_id = ?",
                    (repository_id, user_uuid),
                )
            else:
                conn.execute(
                    "UPDATE repository_analyses SET metadata_json = ?, updated_at = ? WHERE repository_id = ? AND user_id = ?",
                    (remaining_latest["metadata_json"], datetime.now(timezone.utc).isoformat(), repository_id, user_uuid),
                )
        return True

    def delete_documentation(self, document_id: str, user_id: Any) -> bool:
        if not user_id:
            return False
        with self.connect_context() as conn:
            cur = conn.execute(
                "DELETE FROM documentation WHERE id = ? AND user_id = ?",
                (document_id, str(user_id)),
            )
        return int(cur.rowcount or 0) > 0

    def delete_workspace_data(self, user_id: Any) -> dict[str, int]:
        if not user_id:
            return {"snapshots_deleted": 0, "documentation_deleted": 0, "analyses_deleted": 0, "jobs_deleted": 0, "workspaces_deleted": 0}
        user_uuid = str(user_id)
        with self.connect_context() as conn:
            cur_snaps = conn.execute("DELETE FROM analysis_snapshots WHERE user_id = ?", (user_uuid,))
            conn.execute("DELETE FROM repository_snapshots WHERE user_id = ?", (user_uuid,))
            cur_docs = conn.execute("DELETE FROM documentation WHERE user_id = ?", (user_uuid,))
            cur_analyses = conn.execute("DELETE FROM repository_analyses WHERE user_id = ?", (user_uuid,))
            cur_jobs = conn.execute("DELETE FROM analysis_jobs WHERE user_id = ?", (user_uuid,))
            conn.execute("DELETE FROM github_tokens WHERE user_id = ?", (user_uuid,))
            conn.execute("DELETE FROM github_oauth_states WHERE user_id = ?", (user_uuid,))
            cur_ws = conn.execute("DELETE FROM user_workspaces WHERE user_id = ?", (user_uuid,))
        return {
            "snapshots_deleted": int(cur_snaps.rowcount or 0),
            "documentation_deleted": int(cur_docs.rowcount or 0),
            "analyses_deleted": int(cur_analyses.rowcount or 0),
            "jobs_deleted": int(cur_jobs.rowcount or 0),
            "workspaces_deleted": int(cur_ws.rowcount or 0),
        }

    def save_github_oauth_state(self, state: str, user_id: Any, expires_at: Any) -> None:
        now_iso = datetime.now(timezone.utc).isoformat()
        exp_iso = expires_at.isoformat() if isinstance(expires_at, datetime) else str(expires_at)
        with self.connect_context() as conn:
            conn.execute(
                "INSERT INTO github_oauth_states (state, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
                (state, str(user_id), exp_iso, now_iso),
            )

    def consume_github_oauth_state(self, state: str, user_id: Any) -> bool:
        if not user_id or not state:
            return False
        user_uuid = str(user_id)
        now = datetime.now(timezone.utc)
        with self.connect_context() as conn:
            row = conn.execute(
                "SELECT expires_at FROM github_oauth_states WHERE state = ? AND user_id = ?",
                (state, user_uuid),
            ).fetchone()
            conn.execute(
                "DELETE FROM github_oauth_states WHERE state = ? AND user_id = ?",
                (state, user_uuid),
            )
            if row is None:
                return False
            return datetime.fromisoformat(row["expires_at"]) > now

    def save_github_token(
        self,
        user_id: Any,
        encrypted_token: str,
        github_login: str | None = None,
        scope: str | None = None,
    ) -> None:
        now_iso = datetime.now(timezone.utc).isoformat()
        user_uuid = str(user_id)
        with self.connect_context() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO github_tokens (user_id, encrypted_token, github_login, scope, created_at, updated_at)
                VALUES (?, ?, ?, ?, COALESCE((SELECT created_at FROM github_tokens WHERE user_id = ?), ?), ?)
                """,
                (user_uuid, encrypted_token, github_login, scope, user_uuid, now_iso, now_iso),
            )

    def get_github_token(self, user_id: Any) -> dict[str, Any] | None:
        if not user_id:
            return None
        with self.connect_context() as conn:
            row = conn.execute(
                "SELECT user_id, encrypted_token, github_login, scope, created_at, updated_at FROM github_tokens WHERE user_id = ?",
                (str(user_id),),
            ).fetchone()
        if row is None:
            return None
        return {
            "user_id": row["user_id"],
            "encrypted_token": row["encrypted_token"],
            "github_login": row["github_login"],
            "scope": row["scope"],
            "created_at": datetime.fromisoformat(row["created_at"]),
            "updated_at": datetime.fromisoformat(row["updated_at"]),
        }

    def delete_github_token(self, user_id: Any) -> bool:
        if not user_id:
            return False
        with self.connect_context() as conn:
            cur = conn.execute("DELETE FROM github_tokens WHERE user_id = ?", (str(user_id),))
        return int(cur.rowcount or 0) > 0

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
        if not user_id:
            return False
        now_iso = datetime.now(timezone.utc).isoformat()
        total_tokens = max(0, int(input_tokens)) + max(0, int(output_tokens))
        with self.connect_context() as conn:
            cur = conn.execute(
                """
                INSERT OR IGNORE INTO usage_events (
                    event_id, user_id, operation, status, idempotency_key, repository_id,
                    input_tokens, output_tokens, total_tokens, duration_ms, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    event_id,
                    str(user_id),
                    operation,
                    status,
                    idempotency_key,
                    repository_id,
                    max(0, int(input_tokens)),
                    max(0, int(output_tokens)),
                    total_tokens,
                    max(0, int(duration_ms)),
                    now_iso,
                ),
            )
        return int(cur.rowcount or 0) > 0

    def get_usage_summary(self, user_id: Any, recent_limit: int = 20) -> dict[str, Any]:
        if not user_id:
            return {"totals": {}, "recent_events": []}
        user_uuid = str(user_id)
        with self.connect_context() as conn:
            agg_rows = conn.execute(
                """
                SELECT operation, status, COUNT(*) AS cnt,
                       COALESCE(SUM(input_tokens), 0) AS in_tok,
                       COALESCE(SUM(output_tokens), 0) AS out_tok,
                       COALESCE(SUM(total_tokens), 0) AS tot_tok
                FROM usage_events
                WHERE user_id = ?
                GROUP BY operation, status
                """,
                (user_uuid,),
            ).fetchall()
            recent_rows = conn.execute(
                """
                SELECT event_id, operation, status, repository_id, input_tokens, output_tokens, total_tokens, duration_ms, created_at
                FROM usage_events
                WHERE user_id = ?
                ORDER BY created_at DESC LIMIT ?
                """,
                (user_uuid, max(1, min(recent_limit, 100))),
            ).fetchall()
        totals = {
            "analyze_total": 0,
            "documentation_total": 0,
            "ask_total": 0,
            "completed_total": 0,
            "failed_total": 0,
            "input_tokens": 0,
            "output_tokens": 0,
            "total_tokens": 0,
        }
        for row in agg_rows:
            op = row["operation"]
            st = row["status"]
            cnt = int(row["cnt"] or 0)
            if op == "analyze":
                totals["analyze_total"] += cnt
            elif op == "documentation":
                totals["documentation_total"] += cnt
            elif op == "ask":
                totals["ask_total"] += cnt
            if st == "completed":
                totals["completed_total"] += cnt
            elif st == "failed":
                totals["failed_total"] += cnt
            totals["input_tokens"] += int(row["in_tok"] or 0)
            totals["output_tokens"] += int(row["out_tok"] or 0)
            totals["total_tokens"] += int(row["tot_tok"] or 0)
        recent_events = [
            {
                "event_id": r["event_id"],
                "operation": r["operation"],
                "status": r["status"],
                "repository_id": r["repository_id"],
                "input_tokens": int(r["input_tokens"]),
                "output_tokens": int(r["output_tokens"]),
                "total_tokens": int(r["total_tokens"]),
                "duration_ms": int(r["duration_ms"]),
                "created_at": datetime.fromisoformat(r["created_at"]),
            }
            for r in recent_rows
        ]
        return {"totals": totals, "recent_events": recent_events}


    def reserve_monthly_quota(
        self, user_id: Any, operation: str, month_key: str, limit: int
    ) -> tuple[bool, int]:
        if not user_id:
            return False, 0
        user_uuid = str(user_id)
        cap = max(0, int(limit))
        now_iso = datetime.now(timezone.utc).isoformat()
        with self.connect_context() as conn:
            conn.execute(
                """
                INSERT OR IGNORE INTO usage_quotas (user_id, month_key, operation, used_count, updated_at)
                VALUES (?, ?, ?, 0, ?)
                """,
                (user_uuid, month_key, operation, now_iso),
            )
            cur = conn.execute(
                """
                UPDATE usage_quotas
                SET used_count = used_count + 1, updated_at = ?
                WHERE user_id = ? AND month_key = ? AND operation = ? AND used_count < ?
                """,
                (now_iso, user_uuid, month_key, operation, cap),
            )
            row = conn.execute(
                "SELECT used_count FROM usage_quotas WHERE user_id = ? AND month_key = ? AND operation = ?",
                (user_uuid, month_key, operation),
            ).fetchone()
            used = int(row["used_count"]) if row else 0
            return (int(cur.rowcount or 0) == 1), used

    def release_monthly_quota(
        self, user_id: Any, operation: str, month_key: str
    ) -> int:
        if not user_id:
            return 0
        user_uuid = str(user_id)
        now_iso = datetime.now(timezone.utc).isoformat()
        with self.connect_context() as conn:
            conn.execute(
                """
                UPDATE usage_quotas
                SET used_count = CASE WHEN used_count > 0 THEN used_count - 1 ELSE 0 END,
                    updated_at = ?
                WHERE user_id = ? AND month_key = ? AND operation = ?
                """,
                (now_iso, user_uuid, month_key, operation),
            )
            row = conn.execute(
                "SELECT used_count FROM usage_quotas WHERE user_id = ? AND month_key = ? AND operation = ?",
                (user_uuid, month_key, operation),
            ).fetchone()
            return int(row["used_count"]) if row else 0

    def get_monthly_quota_usage(
        self, user_id: Any, operation: str, month_key: str
    ) -> int:
        if not user_id:
            return 0
        with self.connect_context() as conn:
            row = conn.execute(
                "SELECT used_count FROM usage_quotas WHERE user_id = ? AND month_key = ? AND operation = ?",
                (str(user_id), month_key, operation),
            ).fetchone()
        return int(row["used_count"]) if row else 0


    def acquire_job_lease(self, job_id: str, lease_token: str) -> dict[str, Any] | None:
        now_iso = datetime.now(timezone.utc).isoformat()
        with self.connect_context() as conn:
            cur = conn.execute(
                """
                UPDATE analysis_jobs
                SET status = 'processing',
                    progress = 5,
                    stage = 'starting',
                    error = NULL,
                    attempts = attempts + 1,
                    lease_token = ?,
                    updated_at = ?
                WHERE job_id = ? AND status = 'queued' AND attempts < max_attempts
                """,
                (lease_token, now_iso, job_id),
            )
            if int(cur.rowcount or 0) != 1:
                return None
            row = conn.execute(
                "SELECT * FROM analysis_jobs WHERE job_id = ?",
                (job_id,),
            ).fetchone()
        return self._format_job_row(row) if row else None

    def list_stale_active_jobs(self, stale_before: Any) -> list[dict[str, Any]]:
        cutoff_iso = stale_before.isoformat() if isinstance(stale_before, datetime) else str(stale_before)
        with self.connect_context() as conn:
            rows = conn.execute(
                """
                SELECT * FROM analysis_jobs
                WHERE status IN ('queued', 'processing') AND updated_at <= ?
                ORDER BY updated_at ASC LIMIT 100
                """,
                (cutoff_iso,),
            ).fetchall()
        return [self._format_job_row(row) for row in rows]
