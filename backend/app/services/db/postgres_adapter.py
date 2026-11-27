from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone
import json
import queue
import re
import threading
from typing import Any, Iterator
import urllib.parse
from uuid import uuid4

import psycopg
from psycopg.rows import dict_row

from app.services.db.base import BaseDatabaseAdapter


def _parse_pg_url(url: str) -> dict[str, Any]:
    """Parse postgresql+psycopg:// or postgresql:// into psycopg connection parameters."""
    normalized = url
    if normalized.startswith("postgresql+psycopg://"):
        normalized = "postgresql://" + normalized.removeprefix("postgresql+psycopg://")
    parsed = urllib.parse.urlsplit(normalized)
    
    conn_params: dict[str, Any] = {
        "dbname": parsed.path.lstrip("/"),
        "host": parsed.hostname or "127.0.0.1",
        "port": parsed.port or 5432,
    }
    if parsed.username:
        conn_params["user"] = urllib.parse.unquote(parsed.username)
    if parsed.password:
        conn_params["password"] = urllib.parse.unquote(parsed.password)
    
    # Handle query parameters (e.g. sslmode)
    if parsed.query:
        query_params = urllib.parse.parse_qs(parsed.query)
        for k, v in query_params.items():
            if v:
                conn_params[k] = v[0]
                
    return conn_params


def _to_datetime(val: Any) -> datetime:
    if isinstance(val, datetime):
        return val
    if isinstance(val, str):
        return datetime.fromisoformat(val)
    raise ValueError(f"Cannot convert {val!r} to datetime.")


class PostgresConnectionWrapper:
    """Wrapper around psycopg connection to provide uniform execute() and transaction behavior."""

    def __init__(self, raw_conn: psycopg.Connection) -> None:
        self._conn = raw_conn

    def execute(self, sql: str, params: tuple | list | None = None) -> Any:
        # Translate SQLite qmark '?' to '%s' if necessary for ad-hoc queries
        if "?" in sql and "%s" not in sql:
            sql = re.sub(r"\?", "%s", sql)
        cur = self._conn.cursor(row_factory=dict_row)
        cur.execute(sql, params or ())
        return cur

    def commit(self) -> None:
        self._conn.commit()

    def rollback(self) -> None:
        self._conn.rollback()


class PostgresAdapter(BaseDatabaseAdapter):
    """PostgreSQL implementation of the ARCHON database adapter with multi-tenant isolation."""

    def __init__(self, database_url: str, min_pool: int = 1, max_pool: int = 10) -> None:
        self.raw_url = database_url
        self.conn_params = _parse_pg_url(database_url)
        self.min_pool = min_pool
        self.max_pool = max_pool
        self._pool: queue.Queue[psycopg.Connection] = queue.Queue(maxsize=max_pool)
        self._created_connections = 0
        self._lock = threading.Lock()
        
        # Prime initial connection and initialize schemas
        self.initialize()

    def _create_raw_connection(self) -> psycopg.Connection:
        conn = psycopg.connect(**self.conn_params, row_factory=dict_row)
        conn.autocommit = False
        return conn

    @contextmanager
    def connect_context(self) -> Iterator[PostgresConnectionWrapper]:
        conn: psycopg.Connection | None = None
        try:
            conn = self._pool.get_nowait()
        except queue.Empty:
            with self._lock:
                if self._created_connections < self.max_pool:
                    self._created_connections += 1
                    conn = self._create_raw_connection()
            if conn is None:
                conn = self._pool.get(timeout=15.0)

        # Health check on checkout
        try:
            if conn.closed or conn.broken:
                conn = self._create_raw_connection()
        except Exception:
            conn = self._create_raw_connection()

        wrapper = PostgresConnectionWrapper(conn)
        try:
            yield wrapper
            conn.commit()
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
            raise
        finally:
            try:
                if not conn.closed and not conn.broken:
                    self._pool.put_nowait(conn)
                else:
                    with self._lock:
                        self._created_connections = max(0, self._created_connections - 1)
            except queue.Full:
                conn.close()
                with self._lock:
                    self._created_connections = max(0, self._created_connections - 1)

    def initialize(self) -> None:
        """Create PostgreSQL tables, columns, indexes, and constraints idempotently."""
        ddl = """
        CREATE TABLE IF NOT EXISTS repository_analyses (
            repository_id TEXT NOT NULL,
            metadata_json TEXT NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL,
            user_id UUID
        );
        ALTER TABLE repository_analyses ADD COLUMN IF NOT EXISTS user_id UUID;
        ALTER TABLE repository_analyses DROP CONSTRAINT IF EXISTS repository_analyses_pkey;
        CREATE INDEX IF NOT EXISTS idx_repo_analyses_user ON repository_analyses (user_id);
        CREATE UNIQUE INDEX IF NOT EXISTS uq_repo_analyses_user_repo ON repository_analyses (user_id, repository_id) WHERE user_id IS NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS uq_repo_analyses_legacy ON repository_analyses (repository_id) WHERE user_id IS NULL;

        CREATE TABLE IF NOT EXISTS analysis_snapshots (
            snapshot_id TEXT PRIMARY KEY,
            repository_id TEXT NOT NULL,
            fingerprint TEXT NOT NULL,
            metadata_json TEXT NOT NULL,
            source_files_json TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL,
            user_id UUID
        );
        ALTER TABLE analysis_snapshots ADD COLUMN IF NOT EXISTS user_id UUID;
        CREATE INDEX IF NOT EXISTS idx_analysis_snapshots_recent ON analysis_snapshots(repository_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_analysis_snapshots_repo_fp ON analysis_snapshots(repository_id, fingerprint);
        CREATE INDEX IF NOT EXISTS idx_analysis_snapshots_user_repo ON analysis_snapshots(user_id, repository_id);

        CREATE TABLE IF NOT EXISTS repository_snapshots (
            repository_id TEXT NOT NULL,
            fingerprint TEXT NOT NULL,
            metadata_json TEXT NOT NULL,
            source_files_json TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL,
            user_id UUID
        );
        ALTER TABLE repository_snapshots ADD COLUMN IF NOT EXISTS user_id UUID;
        ALTER TABLE repository_snapshots DROP CONSTRAINT IF EXISTS repository_snapshots_pkey;
        CREATE INDEX IF NOT EXISTS idx_repository_snapshots_recent ON repository_snapshots(repository_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_repo_snapshots_user ON repository_snapshots (user_id, repository_id, fingerprint);
        CREATE UNIQUE INDEX IF NOT EXISTS uq_repo_snapshots_user ON repository_snapshots (user_id, repository_id, fingerprint) WHERE user_id IS NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS uq_repo_snapshots_legacy ON repository_snapshots (repository_id, fingerprint) WHERE user_id IS NULL;

        CREATE TABLE IF NOT EXISTS documentation (
            id TEXT PRIMARY KEY,
            repository_id TEXT NOT NULL,
            status TEXT NOT NULL,
            documents_json TEXT NOT NULL,
            error TEXT,
            validation_json TEXT,
            created_at TIMESTAMPTZ NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL,
            wiki_json TEXT,
            fingerprint TEXT,
            snapshot_id TEXT,
            source_fingerprint TEXT,
            user_id UUID
        );
        ALTER TABLE documentation ADD COLUMN IF NOT EXISTS user_id UUID;
        CREATE INDEX IF NOT EXISTS idx_documentation_repo_updated ON documentation(repository_id, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_documentation_repo_fp ON documentation(repository_id, fingerprint);
        CREATE INDEX IF NOT EXISTS idx_documentation_snapshot ON documentation(snapshot_id);
        CREATE INDEX IF NOT EXISTS idx_documentation_user_repo ON documentation(user_id, repository_id);

        CREATE TABLE IF NOT EXISTS source_analysis_cache (
            cache_key TEXT NOT NULL,
            parser_version TEXT NOT NULL,
            result_json TEXT NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL,
            user_id UUID
        );
        ALTER TABLE source_analysis_cache ADD COLUMN IF NOT EXISTS user_id UUID;
        ALTER TABLE source_analysis_cache DROP CONSTRAINT IF EXISTS source_analysis_cache_pkey;
        CREATE INDEX IF NOT EXISTS idx_source_analysis_cache_updated ON source_analysis_cache(updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_source_analysis_cache_user ON source_analysis_cache (user_id, cache_key);
        CREATE UNIQUE INDEX IF NOT EXISTS uq_source_analysis_cache_user ON source_analysis_cache (user_id, cache_key) WHERE user_id IS NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS uq_source_analysis_cache_legacy ON source_analysis_cache (cache_key) WHERE user_id IS NULL;

        CREATE TABLE IF NOT EXISTS synthesis_passes (
            repository_id TEXT NOT NULL,
            fingerprint TEXT NOT NULL,
            pass_number INTEGER NOT NULL,
            result_json TEXT NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL,
            user_id UUID,
            PRIMARY KEY (repository_id, fingerprint, pass_number)
        );
        ALTER TABLE synthesis_passes ADD COLUMN IF NOT EXISTS user_id UUID;
        CREATE INDEX IF NOT EXISTS idx_synthesis_passes_user ON synthesis_passes (user_id, repository_id, fingerprint);

        CREATE TABLE IF NOT EXISTS user_workspaces (
            id UUID PRIMARY KEY,
            user_id UUID NOT NULL UNIQUE,
            name VARCHAR(255) NOT NULL DEFAULT 'Personal Workspace',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            settings JSONB NOT NULL DEFAULT '{}'::jsonb
        );
        CREATE INDEX IF NOT EXISTS idx_user_workspaces_user_id ON user_workspaces(user_id);
        """
        with self.connect_context() as conn:
            conn.execute(ddl)

    def save_analysis(
        self, repository_id: str, metadata: dict[str, Any], user_id: Any = None
    ) -> None:
        user_uuid = str(user_id) if user_id else None
        now = datetime.now(timezone.utc)
        if user_uuid:
            sql = """
            INSERT INTO repository_analyses (repository_id, metadata_json, updated_at, user_id)
            VALUES (%s, %s, %s, %s)
            ON CONFLICT (user_id, repository_id) WHERE user_id IS NOT NULL DO UPDATE SET
                metadata_json = EXCLUDED.metadata_json,
                updated_at = EXCLUDED.updated_at
            """
            with self.connect_context() as conn:
                conn.execute(sql, (repository_id, json.dumps(metadata), now, user_uuid))
        else:
            sql = """
            INSERT INTO repository_analyses (repository_id, metadata_json, updated_at, user_id)
            VALUES (%s, %s, %s, NULL)
            ON CONFLICT (repository_id) WHERE user_id IS NULL DO UPDATE SET
                metadata_json = EXCLUDED.metadata_json,
                updated_at = EXCLUDED.updated_at
            """
            with self.connect_context() as conn:
                conn.execute(sql, (repository_id, json.dumps(metadata), now))

    def get_analysis(
        self, repository_id: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        user_uuid = str(user_id) if user_id else None
        if user_uuid:
            sql = "SELECT metadata_json FROM repository_analyses WHERE repository_id = %s AND user_id = %s"
            params = (repository_id, user_uuid)
        else:
            sql = "SELECT metadata_json FROM repository_analyses WHERE repository_id = %s AND user_id IS NULL"
            params = (repository_id,)
        with self.connect_context() as conn:
            row = conn.execute(sql, params).fetchone()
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
        user_uuid = str(user_id) if user_id else None
        metadata = dict(metadata)
        metadata["snapshot_id"] = snapshot_id
        metadata["snapshot_fingerprint"] = fingerprint
        now = datetime.now(timezone.utc)
        sql = """
        INSERT INTO analysis_snapshots
        (snapshot_id, repository_id, fingerprint, metadata_json, source_files_json, created_at, user_id)
        VALUES (%s, %s, %s, %s, %s, %s, %s)
        ON CONFLICT (snapshot_id) DO UPDATE SET
            repository_id = EXCLUDED.repository_id,
            fingerprint = EXCLUDED.fingerprint,
            metadata_json = EXCLUDED.metadata_json,
            source_files_json = EXCLUDED.source_files_json,
            created_at = EXCLUDED.created_at,
            user_id = EXCLUDED.user_id
        """
        with self.connect_context() as conn:
            conn.execute(
                sql,
                (
                    snapshot_id,
                    repository_id,
                    fingerprint,
                    json.dumps(metadata),
                    json.dumps(source_files),
                    now,
                    user_uuid,
                ),
            )
        # Also store into repository_snapshots
        if user_uuid:
            repo_snap_sql = """
            INSERT INTO repository_snapshots
            (repository_id, fingerprint, metadata_json, source_files_json, created_at, user_id)
            VALUES (%s, %s, %s, %s, %s, %s)
            ON CONFLICT (user_id, repository_id, fingerprint) WHERE user_id IS NOT NULL DO UPDATE SET
                metadata_json = EXCLUDED.metadata_json,
                source_files_json = EXCLUDED.source_files_json,
                created_at = EXCLUDED.created_at
            """
            with self.connect_context() as conn:
                conn.execute(
                    repo_snap_sql,
                    (
                        repository_id,
                        fingerprint,
                        json.dumps(metadata),
                        json.dumps(source_files),
                        now,
                        user_uuid,
                    ),
                )
        else:
            repo_snap_sql = """
            INSERT INTO repository_snapshots
            (repository_id, fingerprint, metadata_json, source_files_json, created_at, user_id)
            VALUES (%s, %s, %s, %s, %s, NULL)
            ON CONFLICT (repository_id, fingerprint) WHERE user_id IS NULL DO UPDATE SET
                metadata_json = EXCLUDED.metadata_json,
                source_files_json = EXCLUDED.source_files_json,
                created_at = EXCLUDED.created_at
            """
            with self.connect_context() as conn:
                conn.execute(
                    repo_snap_sql,
                    (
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
        user_uuid = str(user_id) if user_id else None
        user_clause = "AND user_id = %s" if user_uuid else "AND user_id IS NULL"
        base_params = [repository_id]
        if user_uuid:
            base_params.append(user_uuid)

        with self.connect_context() as conn:
            if snapshot_id is not None:
                sql = f"""
                    SELECT snapshot_id, fingerprint, metadata_json, source_files_json, created_at
                    FROM analysis_snapshots WHERE repository_id = %s {user_clause} AND snapshot_id = %s
                """
                params = (*base_params, snapshot_id)
                row = conn.execute(sql, params).fetchone()
            elif fingerprint is None:
                sql = f"""
                    SELECT snapshot_id, fingerprint, metadata_json, source_files_json, created_at
                    FROM analysis_snapshots WHERE repository_id = %s {user_clause}
                    ORDER BY created_at DESC LIMIT 1
                """
                row = conn.execute(sql, tuple(base_params)).fetchone()
            else:
                sql = f"""
                    SELECT snapshot_id, fingerprint, metadata_json, source_files_json, created_at
                    FROM analysis_snapshots WHERE repository_id = %s {user_clause} AND fingerprint = %s
                    ORDER BY created_at DESC LIMIT 1
                """
                params = (*base_params, fingerprint)
                row = conn.execute(sql, params).fetchone()

        if row is None:
            return None
        return {
            "repository_id": repository_id,
            "snapshot_id": row["snapshot_id"],
            "fingerprint": row["fingerprint"],
            "metadata": json.loads(row["metadata_json"]),
            "source_files": json.loads(row["source_files_json"]),
            "created_at": _to_datetime(row["created_at"]),
        }

    def get_repository_snapshot_by_id(
        self, snapshot_id: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        user_uuid = str(user_id) if user_id else None
        if user_uuid:
            sql = """
            SELECT snapshot_id, repository_id, fingerprint, metadata_json, source_files_json, created_at
            FROM analysis_snapshots WHERE snapshot_id = %s AND user_id = %s
            """
            params = (snapshot_id, user_uuid)
        else:
            sql = """
            SELECT snapshot_id, repository_id, fingerprint, metadata_json, source_files_json, created_at
            FROM analysis_snapshots WHERE snapshot_id = %s AND user_id IS NULL
            """
            params = (snapshot_id,)

        with self.connect_context() as conn:
            row = conn.execute(sql, params).fetchone()
        if row is None:
            return None
        return {
            "snapshot_id": row["snapshot_id"],
            "repository_id": row["repository_id"],
            "fingerprint": row["fingerprint"],
            "metadata": json.loads(row["metadata_json"]),
            "source_files": json.loads(row["source_files_json"]),
            "created_at": _to_datetime(row["created_at"]),
        }

    def attach_documentation_to_snapshot(
        self, document_id: str, snapshot_id: str, source_fingerprint: str
    ) -> None:
        sql = """
        UPDATE documentation
        SET snapshot_id = COALESCE(snapshot_id, %s),
            source_fingerprint = COALESCE(source_fingerprint, %s)
        WHERE id = %s
        """
        with self.connect_context() as conn:
            conn.execute(sql, (snapshot_id, source_fingerprint, document_id))

    def list_repository_snapshots(
        self, repository_id: str, limit: int = 10, user_id: Any = None
    ) -> list[dict[str, Any]]:
        user_uuid = str(user_id) if user_id else None
        if user_uuid:
            sql = """
            SELECT snapshot_id, fingerprint, metadata_json, created_at FROM analysis_snapshots
            WHERE repository_id = %s AND user_id = %s ORDER BY created_at DESC LIMIT %s
            """
            params = (repository_id, user_uuid, max(1, min(limit, 500)))
        else:
            sql = """
            SELECT snapshot_id, fingerprint, metadata_json, created_at FROM analysis_snapshots
            WHERE repository_id = %s AND user_id IS NULL ORDER BY created_at DESC LIMIT %s
            """
            params = (repository_id, max(1, min(limit, 500)))
        with self.connect_context() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [
            {
                "snapshot_id": row["snapshot_id"],
                "fingerprint": row["fingerprint"],
                "metadata": json.loads(row["metadata_json"]),
                "created_at": _to_datetime(row["created_at"]),
            }
            for row in rows
        ]

    def prune_repository_snapshots(
        self, repository_id: str, keep: int = 5, user_id: Any = None
    ) -> None:
        user_uuid = str(user_id) if user_id else None
        if user_uuid:
            sql = """
            DELETE FROM analysis_snapshots
            WHERE repository_id = %s AND user_id = %s AND snapshot_id NOT IN (
                SELECT snapshot_id FROM analysis_snapshots
                WHERE repository_id = %s AND user_id = %s ORDER BY created_at DESC LIMIT %s
            )
            """
            params = (repository_id, user_uuid, repository_id, user_uuid, max(1, min(keep, 20)))
        else:
            sql = """
            DELETE FROM analysis_snapshots
            WHERE repository_id = %s AND user_id IS NULL AND snapshot_id NOT IN (
                SELECT snapshot_id FROM analysis_snapshots
                WHERE repository_id = %s AND user_id IS NULL ORDER BY created_at DESC LIMIT %s
            )
            """
            params = (repository_id, repository_id, max(1, min(keep, 20)))
        with self.connect_context() as conn:
            conn.execute(sql, params)

    def list_all_repository_snapshots(
        self, limit: int = 50, user_id: Any = None
    ) -> list[dict[str, Any]]:
        user_uuid = str(user_id) if user_id else None
        if user_uuid:
            sql = """
            SELECT snapshot_id, repository_id, fingerprint, metadata_json, created_at
            FROM analysis_snapshots WHERE user_id = %s ORDER BY created_at DESC LIMIT %s
            """
            params = (user_uuid, max(1, min(limit, 500)))
        else:
            sql = """
            SELECT snapshot_id, repository_id, fingerprint, metadata_json, created_at
            FROM analysis_snapshots WHERE user_id IS NULL ORDER BY created_at DESC LIMIT %s
            """
            params = (max(1, min(limit, 500)),)
        with self.connect_context() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [
            {
                "snapshot_id": row["snapshot_id"],
                "repository_id": row["repository_id"],
                "fingerprint": row["fingerprint"],
                "metadata": json.loads(row["metadata_json"]),
                "created_at": _to_datetime(row["created_at"]),
            }
            for row in rows
        ]

    def list_repository_analyses(self, user_id: Any = None) -> list[dict[str, Any]]:
        user_uuid = str(user_id) if user_id else None
        if user_uuid:
            sql = "SELECT repository_id, metadata_json, updated_at FROM repository_analyses WHERE user_id = %s ORDER BY updated_at DESC"
            params = (user_uuid,)
        else:
            sql = "SELECT repository_id, metadata_json, updated_at FROM repository_analyses WHERE user_id IS NULL ORDER BY updated_at DESC"
            params = ()
        with self.connect_context() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [
            {
                "repository_id": row["repository_id"],
                "metadata": json.loads(row["metadata_json"]),
                "updated_at": _to_datetime(row["updated_at"]),
            }
            for row in rows
        ]

    def count_repository_snapshots(
        self, repository_id: str | None = None, user_id: Any = None
    ) -> int:
        user_uuid = str(user_id) if user_id else None
        with self.connect_context() as conn:
            if repository_id is None:
                if user_uuid:
                    row = conn.execute("SELECT COUNT(*) AS count FROM analysis_snapshots WHERE user_id = %s", (user_uuid,)).fetchone()
                else:
                    row = conn.execute("SELECT COUNT(*) AS count FROM analysis_snapshots WHERE user_id IS NULL").fetchone()
            else:
                if user_uuid:
                    row = conn.execute(
                        "SELECT COUNT(*) AS count FROM analysis_snapshots WHERE repository_id = %s AND user_id = %s",
                        (repository_id, user_uuid),
                    ).fetchone()
                else:
                    row = conn.execute(
                        "SELECT COUNT(*) AS count FROM analysis_snapshots WHERE repository_id = %s AND user_id IS NULL",
                        (repository_id,),
                    ).fetchone()
        return int(row["count"])

    def count_workspace(self, user_id: Any = None) -> dict[str, int]:
        user_uuid = str(user_id) if user_id else None
        if user_uuid:
            sql = """
            SELECT
                (SELECT COUNT(DISTINCT repository_id) FROM analysis_snapshots WHERE user_id = %s) AS repositories,
                (SELECT COUNT(*) FROM analysis_snapshots WHERE user_id = %s) AS snapshots,
                (SELECT COUNT(DISTINCT repository_id) FROM documentation WHERE status = 'completed' AND user_id = %s) AS documentation_projects
            """
            params = (user_uuid, user_uuid, user_uuid)
        else:
            sql = """
            SELECT
                (SELECT COUNT(DISTINCT repository_id) FROM analysis_snapshots WHERE user_id IS NULL) AS repositories,
                (SELECT COUNT(*) FROM analysis_snapshots WHERE user_id IS NULL) AS snapshots,
                (SELECT COUNT(DISTINCT repository_id) FROM documentation WHERE status = 'completed' AND user_id IS NULL) AS documentation_projects
            """
            params = ()
        with self.connect_context() as conn:
            row = conn.execute(sql, params).fetchone()
        return {
            "repositories": int(row["repositories"]),
            "snapshots": int(row["snapshots"]),
            "documentation_projects": int(row["documentation_projects"]),
        }

    def get_source_analysis_cache(
        self, cache_key: str, parser_version: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        user_uuid = str(user_id) if user_id else None
        if user_uuid:
            sql = """
            SELECT result_json FROM source_analysis_cache
            WHERE cache_key = %s AND parser_version = %s AND user_id = %s
            """
            params = (cache_key, parser_version, user_uuid)
        else:
            sql = """
            SELECT result_json FROM source_analysis_cache
            WHERE cache_key = %s AND parser_version = %s AND user_id IS NULL
            """
            params = (cache_key, parser_version)
        with self.connect_context() as conn:
            row = conn.execute(sql, params).fetchone()
            if row is not None:
                if user_uuid:
                    conn.execute(
                        "UPDATE source_analysis_cache SET updated_at = %s WHERE cache_key = %s AND user_id = %s",
                        (datetime.now(timezone.utc), cache_key, user_uuid),
                    )
                else:
                    conn.execute(
                        "UPDATE source_analysis_cache SET updated_at = %s WHERE cache_key = %s AND user_id IS NULL",
                        (datetime.now(timezone.utc), cache_key),
                    )
        return json.loads(row["result_json"]) if row else None

    def save_source_analysis_cache(
        self, cache_key: str, parser_version: str, result: dict[str, Any], user_id: Any = None
    ) -> None:
        serialized = json.dumps(result, separators=(",", ":"))
        if len(serialized) > 500_000:
            return
        user_uuid = str(user_id) if user_id else None
        now = datetime.now(timezone.utc)
        with self.connect_context() as conn:
            if user_uuid:
                sql = """
                INSERT INTO source_analysis_cache (cache_key, parser_version, result_json, updated_at, user_id)
                VALUES (%s, %s, %s, %s, %s)
                ON CONFLICT (user_id, cache_key) WHERE user_id IS NOT NULL DO UPDATE SET
                    parser_version = EXCLUDED.parser_version,
                    result_json = EXCLUDED.result_json,
                    updated_at = EXCLUDED.updated_at
                """
                conn.execute(sql, (cache_key, parser_version, serialized, now, user_uuid))
                prune_sql = """
                DELETE FROM source_analysis_cache WHERE user_id = %s AND cache_key IN (
                    SELECT cache_key FROM source_analysis_cache
                    WHERE user_id = %s ORDER BY updated_at DESC OFFSET 3000
                )
                """
                conn.execute(prune_sql, (user_uuid, user_uuid))
            else:
                sql = """
                INSERT INTO source_analysis_cache (cache_key, parser_version, result_json, updated_at, user_id)
                VALUES (%s, %s, %s, %s, NULL)
                ON CONFLICT (cache_key) WHERE user_id IS NULL DO UPDATE SET
                    parser_version = EXCLUDED.parser_version,
                    result_json = EXCLUDED.result_json,
                    updated_at = EXCLUDED.updated_at
                """
                conn.execute(sql, (cache_key, parser_version, serialized, now))
                prune_sql = """
                DELETE FROM source_analysis_cache WHERE user_id IS NULL AND cache_key IN (
                    SELECT cache_key FROM source_analysis_cache
                    WHERE user_id IS NULL ORDER BY updated_at DESC OFFSET 3000
                )
                """
                conn.execute(prune_sql)

    def _format_doc_row(self, row: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": row["id"],
            "repository_id": row["repository_id"],
            "snapshot_id": row.get("snapshot_id"),
            "source_fingerprint": row.get("source_fingerprint"),
            "status": row["status"],
            "documents": json.loads(row["documents_json"]) if row.get("documents_json") else {},
            "wiki": json.loads(row["wiki_json"]) if row.get("wiki_json") else None,
            "validation": json.loads(row["validation_json"]) if row.get("validation_json") else None,
            "error": row.get("error"),
            "created_at": _to_datetime(row["created_at"]),
            "updated_at": _to_datetime(row["updated_at"]),
            "fingerprint": row.get("fingerprint"),
            "user_id": str(row["user_id"]) if row.get("user_id") else None,
        }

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
        user_uuid = str(user_id) if user_id else None
        now = datetime.now(timezone.utc)
        sql = """
        INSERT INTO documentation
        (id, repository_id, status, documents_json, wiki_json, error, fingerprint, validation_json, snapshot_id, source_fingerprint, created_at, updated_at, user_id)
        VALUES (
            %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
            %s, %s, %s
        )
        ON CONFLICT (id) DO UPDATE SET
            repository_id = EXCLUDED.repository_id,
            status = EXCLUDED.status,
            documents_json = EXCLUDED.documents_json,
            wiki_json = EXCLUDED.wiki_json,
            error = EXCLUDED.error,
            fingerprint = EXCLUDED.fingerprint,
            validation_json = EXCLUDED.validation_json,
            snapshot_id = EXCLUDED.snapshot_id,
            source_fingerprint = EXCLUDED.source_fingerprint,
            updated_at = EXCLUDED.updated_at,
            user_id = EXCLUDED.user_id
        """
        with self.connect_context() as conn:
            conn.execute(
                sql,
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
                    now,
                    now,
                    user_uuid,
                ),
            )

    def get_documentation(
        self, document_id: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        user_uuid = str(user_id) if user_id else None
        if user_uuid:
            sql = "SELECT * FROM documentation WHERE id = %s AND user_id = %s"
            params = (document_id, user_uuid)
        else:
            sql = "SELECT * FROM documentation WHERE id = %s AND user_id IS NULL"
            params = (document_id,)
        with self.connect_context() as conn:
            row = conn.execute(sql, params).fetchone()
        if row is None:
            return None
        return self._format_doc_row(row)

    def list_documentation(
        self, limit: int = 100, user_id: Any = None
    ) -> list[dict[str, Any]]:
        user_uuid = str(user_id) if user_id else None
        if user_uuid:
            sql = """
            SELECT id, repository_id, status, documents_json, snapshot_id,
                source_fingerprint, fingerprint, created_at, updated_at, user_id
            FROM documentation WHERE user_id = %s ORDER BY updated_at DESC LIMIT %s
            """
            params = (user_uuid, max(1, min(limit, 500)))
        else:
            sql = """
            SELECT id, repository_id, status, documents_json, snapshot_id,
                source_fingerprint, fingerprint, created_at, updated_at, user_id
            FROM documentation WHERE user_id IS NULL ORDER BY updated_at DESC LIMIT %s
            """
            params = (max(1, min(limit, 500)),)
        with self.connect_context() as conn:
            rows = conn.execute(sql, params).fetchall()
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
                    "created_at": _to_datetime(row["created_at"]),
                    "updated_at": _to_datetime(row["updated_at"]),
                }
            )
        return results

    def get_latest_documentation(
        self, repository_id: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        user_uuid = str(user_id) if user_id else None
        if user_uuid:
            sql = """
            SELECT id FROM documentation
            WHERE repository_id = %s AND status = 'completed' AND user_id = %s
            ORDER BY updated_at DESC LIMIT 1
            """
            params = (repository_id, user_uuid)
        else:
            sql = """
            SELECT id FROM documentation
            WHERE repository_id = %s AND status = 'completed' AND user_id IS NULL
            ORDER BY updated_at DESC LIMIT 1
            """
            params = (repository_id,)
        with self.connect_context() as conn:
            row = conn.execute(sql, params).fetchone()
        return self.get_documentation(row["id"], user_id=user_id) if row else None

    def save_pass(
        self,
        repository_id: str,
        fingerprint: str,
        pass_number: int,
        result: dict[str, Any],
        user_id: Any = None,
    ) -> None:
        user_uuid = str(user_id) if user_id else None
        now = datetime.now(timezone.utc)
        sql = """
        INSERT INTO synthesis_passes
        (repository_id, fingerprint, pass_number, result_json, updated_at, user_id)
        VALUES (%s, %s, %s, %s, %s, %s)
        ON CONFLICT (repository_id, fingerprint, pass_number) DO UPDATE SET
            result_json = EXCLUDED.result_json,
            updated_at = EXCLUDED.updated_at,
            user_id = EXCLUDED.user_id
        """
        with self.connect_context() as conn:
            conn.execute(
                sql,
                (
                    repository_id,
                    fingerprint,
                    pass_number,
                    json.dumps(result),
                    now,
                    user_uuid,
                ),
            )

    def get_pass(
        self, repository_id: str, fingerprint: str, pass_number: int, user_id: Any = None
    ) -> dict[str, Any] | None:
        user_uuid = str(user_id) if user_id else None
        if user_uuid:
            sql = """
            SELECT result_json FROM synthesis_passes
            WHERE repository_id = %s AND fingerprint = %s AND pass_number = %s AND user_id = %s
            """
            params = (repository_id, fingerprint, pass_number, user_uuid)
        else:
            sql = """
            SELECT result_json FROM synthesis_passes
            WHERE repository_id = %s AND fingerprint = %s AND pass_number = %s AND user_id IS NULL
            """
            params = (repository_id, fingerprint, pass_number)
        with self.connect_context() as conn:
            row = conn.execute(sql, params).fetchone()
        return json.loads(row["result_json"]) if row else None

    def get_completed_by_fingerprint(
        self, repository_id: str, fingerprint: str, user_id: Any = None
    ) -> dict[str, Any] | None:
        user_uuid = str(user_id) if user_id else None
        if user_uuid:
            sql = """
            SELECT * FROM documentation
            WHERE repository_id = %s AND fingerprint = %s AND status = 'completed' AND user_id = %s
            ORDER BY updated_at DESC LIMIT 1
            """
            params = (repository_id, fingerprint, user_uuid)
        else:
            sql = """
            SELECT * FROM documentation
            WHERE repository_id = %s AND fingerprint = %s AND status = 'completed' AND user_id IS NULL
            ORDER BY updated_at DESC LIMIT 1
            """
            params = (repository_id, fingerprint)
        with self.connect_context() as conn:
            row = conn.execute(sql, params).fetchone()
        if row is None:
            return None
        return self._format_doc_row(row)

    def get_or_create_workspace(
        self, user_id: Any, name: str | None = None
    ) -> dict[str, Any]:
        """Atomically and idempotently retrieve or provision a personal workspace for the user."""
        if not user_id:
            raise ValueError("user_id is required to provision a personal workspace.")
        user_uuid = str(user_id)
        workspace_id = str(uuid4())
        workspace_name = name or "Personal Workspace"
        with self.connect_context() as conn:
            # 1. Idempotently insert workspace if it does not already exist
            conn.execute(
                """
                INSERT INTO user_workspaces (id, user_id, name, created_at, updated_at, settings)
                VALUES (%s, %s, %s, NOW(), NOW(), '{}'::jsonb)
                ON CONFLICT (user_id) DO NOTHING
                """,
                (workspace_id, user_uuid, workspace_name),
            )
            # 2. Select the guaranteed existing workspace
            row = conn.execute(
                """
                SELECT id, user_id, name, created_at, updated_at, settings
                FROM user_workspaces
                WHERE user_id = %s
                """,
                (user_uuid,),
            ).fetchone()
            if not row:
                raise RuntimeError(f"Failed to retrieve or provision workspace for user {user_uuid}")
            return {
                "id": str(row["id"]),
                "user_id": str(row["user_id"]),
                "name": str(row["name"]),
                "created_at": _to_datetime(row["created_at"]),
                "updated_at": _to_datetime(row["updated_at"]),
                "settings": row["settings"] if isinstance(row["settings"], dict) else json.loads(row["settings"] or "{}"),
            }

    def get_workspace(self, user_id: Any) -> dict[str, Any] | None:
        """Retrieve existing personal workspace for the user if it exists."""
        if not user_id:
            return None
        user_uuid = str(user_id)
        with self.connect_context() as conn:
            row = conn.execute(
                """
                SELECT id, user_id, name, created_at, updated_at, settings
                FROM user_workspaces
                WHERE user_id = %s
                """,
                (user_uuid,),
            ).fetchone()
            if not row:
                return None
            return {
                "id": str(row["id"]),
                "user_id": str(row["user_id"]),
                "name": str(row["name"]),
                "created_at": _to_datetime(row["created_at"]),
                "updated_at": _to_datetime(row["updated_at"]),
                "settings": row["settings"] if isinstance(row["settings"], dict) else json.loads(row["settings"] or "{}"),
            }
