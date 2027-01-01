from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone
import json
import queue
import re
import threading
import time
from typing import Any, Iterator
import urllib.parse
from uuid import uuid4

import psycopg
from psycopg import errors as pg_errors
from psycopg.rows import dict_row

from app.services.db.base import BaseDatabaseAdapter

_SCHEMA_INIT_LOCK_ID = 7248519304182736123
_EXPECTED_TABLES = [
    "repository_analyses",
    "analysis_snapshots",
    "repository_snapshots",
    "documentation",
    "source_analysis_cache",
    "synthesis_passes",
    "user_workspaces",
    "analysis_jobs",
    "github_oauth_states",
    "github_tokens",
    "usage_events",
    "usage_quotas",
]
_EXPECTED_EVOLVED_COLUMNS = [
    "repository_analyses.user_id",
    "analysis_snapshots.user_id",
    "repository_snapshots.user_id",
    "documentation.user_id",
    "source_analysis_cache.user_id",
    "synthesis_passes.user_id",
    "analysis_jobs.lease_token",
]
_DROPPED_LEGACY_CONSTRAINTS = [
    "repository_analyses_pkey",
    "repository_snapshots_pkey",
    "source_analysis_cache_pkey",
]
_EXPECTED_INDEXES = [
    "idx_repo_analyses_user",
    "uq_repo_analyses_user_repo",
    "uq_repo_analyses_legacy",
    "idx_analysis_snapshots_recent",
    "idx_analysis_snapshots_repo_fp",
    "idx_analysis_snapshots_user_repo",
    "idx_repository_snapshots_recent",
    "idx_repo_snapshots_user",
    "uq_repo_snapshots_user",
    "uq_repo_snapshots_legacy",
    "idx_documentation_repo_updated",
    "idx_documentation_repo_fp",
    "idx_documentation_snapshot",
    "idx_documentation_user_repo",
    "idx_source_analysis_cache_updated",
    "idx_source_analysis_cache_user",
    "uq_source_analysis_cache_user",
    "uq_source_analysis_cache_legacy",
    "idx_synthesis_passes_user",
    "idx_user_workspaces_user_id",
    "idx_analysis_jobs_user_recent",
    "idx_analysis_jobs_dedupe",
    "idx_github_oauth_states_user",
    "idx_usage_events_user_created",
]
_SCHEMA_READY_SQL = """
SELECT (
    (SELECT COUNT(*) FROM information_schema.tables
     WHERE table_schema = current_schema()
       AND table_name = ANY(%s)) = %s
    AND
    (SELECT COUNT(*) FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND (table_name || '.' || column_name) = ANY(%s)) = %s
    AND
    NOT EXISTS (
        SELECT 1 FROM pg_constraint c
        JOIN pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname = current_schema()
          AND c.conname = ANY(%s)
    )
    AND
    (SELECT COUNT(*) FROM pg_indexes
     WHERE schemaname = current_schema()
       AND indexname = ANY(%s)) = %s
) AS ready
"""

_PROCESS_INIT_LOCK = threading.Lock()
_CLUSTER_INIT_LOCKS: dict[tuple[str, int, str], threading.Lock] = {}
_INITIALIZED_CLUSTERS: set[tuple[str, int, str]] = set()


def _cluster_key(conn_params: dict[str, Any]) -> tuple[str, int, str]:
    host = str(conn_params.get("host") or "").lower().replace("-pooler", "")
    port = int(conn_params.get("port") or 5432)
    dbname = str(conn_params.get("dbname") or "")
    return (host, port, dbname)


def reset_schema_init_cache() -> None:
    """Reset the in-process schema initialization cache (primarily for tests)."""
    with _PROCESS_INIT_LOCK:
        _INITIALIZED_CLUSTERS.clear()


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
    
    # Handle query parameters (e.g. sslmode, channel_binding)
    if parsed.query:
        query_params = urllib.parse.parse_qs(parsed.query)
        for k, v in query_params.items():
            if v:
                conn_params[k] = v[0]

    # Neon PgBouncer transaction poolers use a '-pooler' hostname suffix and are
    # incompatible with psycopg3's implicit server-side prepared statements.
    if "-pooler" in str(conn_params["host"]).lower():
        conn_params.setdefault("prepare_threshold", None)

    conn_params.setdefault("connect_timeout", 10)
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

    def __init__(
        self,
        database_url: str,
        min_pool: int = 1,
        max_pool: int = 10,
        migration_url: str | None = None,
        auto_initialize: bool = True,
    ) -> None:
        self.raw_url = database_url
        self.migration_url = (migration_url or "").strip() or None
        self.conn_params = _parse_pg_url(database_url)
        self.min_pool = min_pool
        self.max_pool = max_pool
        self._pool: queue.Queue[psycopg.Connection] = queue.Queue(maxsize=max_pool)
        self._created_connections = 0
        self._lock = threading.Lock()

        if auto_initialize:
            self._ensure_schema_initialized()

    def _schema_cluster_key(self) -> tuple[str, int, str]:
        if self.migration_url:
            return _cluster_key(_parse_pg_url(self.migration_url))
        return _cluster_key(self.conn_params)

    def _ensure_schema_initialized(self) -> None:
        key = self._schema_cluster_key()
        with _PROCESS_INIT_LOCK:
            if key in _INITIALIZED_CLUSTERS:
                return
            cluster_lock = _CLUSTER_INIT_LOCKS.setdefault(key, threading.Lock())
        with cluster_lock:
            with _PROCESS_INIT_LOCK:
                if key in _INITIALIZED_CLUSTERS:
                    return
            self.initialize()
            with _PROCESS_INIT_LOCK:
                _INITIALIZED_CLUSTERS.add(key)

    def _create_raw_connection(self) -> psycopg.Connection:
        conn = psycopg.connect(**self.conn_params, row_factory=dict_row)
        conn.autocommit = False
        return conn

    def close(self) -> None:
        """Close all idle pooled connections."""
        while True:
            try:
                conn = self._pool.get_nowait()
            except queue.Empty:
                break
            try:
                conn.close()
            except Exception:
                pass
        with self._lock:
            self._created_connections = 0

    @contextmanager
    def connect_context(self) -> Iterator[PostgresConnectionWrapper]:
        conn: psycopg.Connection | None = None
        reused = False
        try:
            conn = self._pool.get_nowait()
            reused = True
        except queue.Empty:
            with self._lock:
                if self._created_connections < self.max_pool:
                    self._created_connections += 1
                    conn = self._create_raw_connection()
            if conn is None:
                conn = self._pool.get(timeout=15.0)
                reused = True

        # Health check on checkout (verifies idle connections after Neon scale-to-zero)
        try:
            if conn.closed or conn.broken:
                raise psycopg.OperationalError("PostgreSQL connection is closed or broken.")
            if reused:
                conn.execute("SELECT 1")
                conn.commit()
        except Exception:
            try:
                conn.close()
            except Exception:
                pass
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

        CREATE TABLE IF NOT EXISTS analysis_jobs (
            job_id TEXT PRIMARY KEY,
            user_id UUID NOT NULL,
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
            lease_token TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE analysis_jobs ADD COLUMN IF NOT EXISTS lease_token TEXT;
        CREATE INDEX IF NOT EXISTS idx_analysis_jobs_user_recent ON analysis_jobs(user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_analysis_jobs_dedupe ON analysis_jobs(user_id, job_type, dedupe_key, status);

        CREATE TABLE IF NOT EXISTS github_oauth_states (
            state TEXT PRIMARY KEY,
            user_id UUID NOT NULL,
            expires_at TIMESTAMPTZ NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_github_oauth_states_user ON github_oauth_states(user_id);

        CREATE TABLE IF NOT EXISTS github_tokens (
            user_id UUID PRIMARY KEY,
            encrypted_token TEXT NOT NULL,
            github_login TEXT,
            scope TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS usage_events (
            event_id TEXT PRIMARY KEY,
            user_id UUID NOT NULL,
            operation TEXT NOT NULL,
            status TEXT NOT NULL,
            idempotency_key TEXT NOT NULL,
            repository_id TEXT,
            input_tokens INTEGER NOT NULL DEFAULT 0,
            output_tokens INTEGER NOT NULL DEFAULT 0,
            total_tokens INTEGER NOT NULL DEFAULT 0,
            duration_ms INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (user_id, operation, idempotency_key)
        );
        CREATE INDEX IF NOT EXISTS idx_usage_events_user_created ON usage_events(user_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS usage_quotas (
            user_id UUID NOT NULL,
            month_key TEXT NOT NULL,
            operation TEXT NOT NULL,
            used_count INTEGER NOT NULL DEFAULT 0,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (user_id, month_key, operation)
        );
        """
        max_attempts = 3
        for attempt in range(1, max_attempts + 1):
            try:
                with self._schema_connection() as conn:
                    if self._is_schema_ready(conn):
                        return
                    # Serialize concurrent schema initialization across processes before
                    # acquiring any relation-level DDL locks.
                    conn.execute("SELECT pg_advisory_xact_lock(%s)", (_SCHEMA_INIT_LOCK_ID,))
                    if self._is_schema_ready(conn):
                        return
                    conn.execute(ddl)
                return
            except pg_errors.DeadlockDetected:
                if attempt >= max_attempts:
                    raise
                time.sleep(0.05 * attempt)

    @contextmanager
    def _schema_connection(self) -> Iterator[PostgresConnectionWrapper]:
        if self.migration_url and self.migration_url != self.raw_url:
            migration_params = _parse_pg_url(self.migration_url)
            direct_conn = psycopg.connect(**migration_params, row_factory=dict_row)
            direct_conn.autocommit = False
            try:
                yield PostgresConnectionWrapper(direct_conn)
                direct_conn.commit()
            except Exception:
                try:
                    direct_conn.rollback()
                except Exception:
                    pass
                raise
            finally:
                direct_conn.close()
            return

        with self.connect_context() as conn:
            yield conn

    def _is_schema_ready(self, conn: PostgresConnectionWrapper) -> bool:
        row = conn.execute(
            _SCHEMA_READY_SQL,
            (
                _EXPECTED_TABLES,
                len(_EXPECTED_TABLES),
                _EXPECTED_EVOLVED_COLUMNS,
                len(_EXPECTED_EVOLVED_COLUMNS),
                _DROPPED_LEGACY_CONSTRAINTS,
                _EXPECTED_INDEXES,
                len(_EXPECTED_INDEXES),
            ),
        ).fetchone()
        return isinstance(row, dict) and row.get("ready") is True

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
        keep_limit = max(1, min(keep, 20))
        user_uuid = str(user_id) if user_id else None
        with self.connect_context() as conn:
            if user_uuid:
                recent_rows = conn.execute(
                    "SELECT snapshot_id FROM analysis_snapshots WHERE repository_id = %s AND user_id = %s ORDER BY created_at DESC LIMIT %s",
                    (repository_id, user_uuid, keep_limit),
                ).fetchall()
                doc_rows = conn.execute(
                    "SELECT DISTINCT snapshot_id FROM documentation WHERE repository_id = %s AND user_id = %s AND snapshot_id IS NOT NULL",
                    (repository_id, user_uuid),
                ).fetchall()
                job_rows = conn.execute(
                    "SELECT payload_json FROM analysis_jobs WHERE user_id = %s AND status IN ('queued', 'processing')",
                    (user_uuid,),
                ).fetchall()
            else:
                recent_rows = conn.execute(
                    "SELECT snapshot_id FROM analysis_snapshots WHERE repository_id = %s AND user_id IS NULL ORDER BY created_at DESC LIMIT %s",
                    (repository_id, keep_limit),
                ).fetchall()
                doc_rows = conn.execute(
                    "SELECT DISTINCT snapshot_id FROM documentation WHERE repository_id = %s AND user_id IS NULL AND snapshot_id IS NOT NULL",
                    (repository_id,),
                ).fetchall()
                job_rows = conn.execute(
                    "SELECT payload_json FROM analysis_jobs WHERE status IN ('queued', 'processing')"
                ).fetchall()

            protected: list[str] = list({r["snapshot_id"] for r in recent_rows})
            for r in doc_rows:
                if r["snapshot_id"] and r["snapshot_id"] not in protected:
                    protected.append(str(r["snapshot_id"]))
            for jr in job_rows:
                try:
                    snap_ref = json.loads(jr["payload_json"]).get("snapshot_id")
                    if snap_ref and str(snap_ref) not in protected:
                        protected.append(str(snap_ref))
                except Exception:
                    pass

            if user_uuid:
                if protected:
                    placeholders = ",".join("%s" for _ in protected)
                    conn.execute(
                        f"DELETE FROM analysis_snapshots WHERE repository_id = %s AND user_id = %s AND snapshot_id NOT IN ({placeholders})",
                        (repository_id, user_uuid, *protected),
                    )
                else:
                    conn.execute(
                        "DELETE FROM analysis_snapshots WHERE repository_id = %s AND user_id = %s",
                        (repository_id, user_uuid),
                    )
                conn.execute(
                    """
                    DELETE FROM repository_snapshots
                    WHERE repository_id = %s AND user_id = %s AND fingerprint NOT IN (
                        SELECT DISTINCT fingerprint FROM analysis_snapshots WHERE repository_id = %s AND user_id = %s
                    )
                    """,
                    (repository_id, user_uuid, repository_id, user_uuid),
                )
            else:
                if protected:
                    placeholders = ",".join("%s" for _ in protected)
                    conn.execute(
                        f"DELETE FROM analysis_snapshots WHERE repository_id = %s AND user_id IS NULL AND snapshot_id NOT IN ({placeholders})",
                        (repository_id, *protected),
                    )
                else:
                    conn.execute(
                        "DELETE FROM analysis_snapshots WHERE repository_id = %s AND user_id IS NULL",
                        (repository_id,),
                    )
                conn.execute(
                    """
                    DELETE FROM repository_snapshots
                    WHERE repository_id = %s AND user_id IS NULL AND fingerprint NOT IN (
                        SELECT DISTINCT fingerprint FROM analysis_snapshots WHERE repository_id = %s AND user_id IS NULL
                    )
                    """,
                    (repository_id, repository_id),
                )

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

    def _format_job_row(self, row: dict[str, Any]) -> dict[str, Any]:
        return {
            "job_id": str(row["job_id"]),
            "user_id": str(row["user_id"]),
            "job_type": str(row["job_type"]),
            "status": str(row["status"]),
            "dedupe_key": str(row["dedupe_key"]),
            "payload": json.loads(row["payload_json"]),
            "result": json.loads(row["result_json"]) if row["result_json"] else None,
            "progress": int(row["progress"]),
            "stage": str(row["stage"]),
            "error": row["error"],
            "attempts": int(row["attempts"]),
            "max_attempts": int(row["max_attempts"]),
            "lease_token": row.get("lease_token"),
            "created_at": _to_datetime(row["created_at"]),
            "updated_at": _to_datetime(row["updated_at"]),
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
        now = datetime.now(timezone.utc)
        with self.connect_context() as conn:
            existing = conn.execute(
                """
                SELECT * FROM analysis_jobs
                WHERE user_id = %s AND job_type = %s AND dedupe_key = %s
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
                ) VALUES (%s, %s, %s, 'queued', %s, %s, NULL, 0, 'queued', NULL, 0, %s, %s, %s)
                """,
                (
                    job_id,
                    user_uuid,
                    job_type,
                    dedupe_key,
                    json.dumps(payload),
                    max(1, max_attempts),
                    now,
                    now,
                ),
            )
            row = conn.execute(
                "SELECT * FROM analysis_jobs WHERE job_id = %s",
                (job_id,),
            ).fetchone()
            return self._format_job_row(row), True

    def get_job(self, job_id: str, user_id: Any) -> dict[str, Any] | None:
        if not user_id:
            return None
        with self.connect_context() as conn:
            row = conn.execute(
                "SELECT * FROM analysis_jobs WHERE job_id = %s AND user_id = %s",
                (job_id, str(user_id)),
            ).fetchone()
        return self._format_job_row(row) if row else None

    def get_job_internal(self, job_id: str) -> dict[str, Any] | None:
        with self.connect_context() as conn:
            row = conn.execute(
                "SELECT * FROM analysis_jobs WHERE job_id = %s",
                (job_id,),
            ).fetchone()
        return self._format_job_row(row) if row else None

    def list_jobs(self, user_id: Any, limit: int = 50) -> list[dict[str, Any]]:
        if not user_id:
            return []
        with self.connect_context() as conn:
            rows = conn.execute(
                "SELECT * FROM analysis_jobs WHERE user_id = %s ORDER BY created_at DESC LIMIT %s",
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
        now = datetime.now(timezone.utc)
        updates: list[str] = ["updated_at = %s"]
        params: list[Any] = [now]
        if status is not None:
            updates.append("status = %s")
            params.append(status)
        if progress is not None:
            updates.append("progress = %s")
            params.append(max(0, min(100, int(progress))))
        if stage is not None:
            updates.append("stage = %s")
            params.append(stage)
        if result is not None:
            updates.append("result_json = %s")
            params.append(json.dumps(result))
        if error is not None or status == "queued" or status == "completed":
            updates.append("error = %s")
            params.append(error)
        if attempts is not None:
            updates.append("attempts = %s")
            params.append(int(attempts))
        if lease_token is not None or status in {"queued", "completed", "failed"}:
            updates.append("lease_token = %s")
            params.append(lease_token if status not in {"completed", "failed"} else None)

        where_clause = "job_id = %s"
        params.append(job_id)
        if expected_lease_token is not None:
            where_clause += " AND lease_token = %s"
            params.append(expected_lease_token)

        with self.connect_context() as conn:
            cur = conn.execute(
                f"UPDATE analysis_jobs SET {', '.join(updates)} WHERE {where_clause}",
                tuple(params),
            )
            if int(cur.rowcount or 0) == 0:
                return None
            row = conn.execute(
                "SELECT * FROM analysis_jobs WHERE job_id = %s",
                (job_id,),
            ).fetchone()
        return self._format_job_row(row) if row else None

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

    def _format_job_row(self, row: dict[str, Any]) -> dict[str, Any]:
        return {
            "job_id": str(row["job_id"]),
            "user_id": str(row["user_id"]),
            "job_type": str(row["job_type"]),
            "status": str(row["status"]),
            "dedupe_key": str(row["dedupe_key"]),
            "payload": json.loads(row["payload_json"]),
            "result": json.loads(row["result_json"]) if row["result_json"] else None,
            "progress": int(row["progress"]),
            "stage": str(row["stage"]),
            "error": row["error"],
            "attempts": int(row["attempts"]),
            "max_attempts": int(row["max_attempts"]),
            "lease_token": row.get("lease_token"),
            "created_at": _to_datetime(row["created_at"]),
            "updated_at": _to_datetime(row["updated_at"]),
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
        now = datetime.now(timezone.utc)
        with self.connect_context() as conn:
            existing = conn.execute(
                """
                SELECT * FROM analysis_jobs
                WHERE user_id = %s AND job_type = %s AND dedupe_key = %s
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
                ) VALUES (%s, %s, %s, 'queued', %s, %s, NULL, 0, 'queued', NULL, 0, %s, %s, %s)
                """,
                (
                    job_id,
                    user_uuid,
                    job_type,
                    dedupe_key,
                    json.dumps(payload),
                    max(1, max_attempts),
                    now,
                    now,
                ),
            )
            row = conn.execute(
                "SELECT * FROM analysis_jobs WHERE job_id = %s",
                (job_id,),
            ).fetchone()
            return self._format_job_row(row), True

    def get_job(self, job_id: str, user_id: Any) -> dict[str, Any] | None:
        if not user_id:
            return None
        with self.connect_context() as conn:
            row = conn.execute(
                "SELECT * FROM analysis_jobs WHERE job_id = %s AND user_id = %s",
                (job_id, str(user_id)),
            ).fetchone()
        return self._format_job_row(row) if row else None

    def get_job_internal(self, job_id: str) -> dict[str, Any] | None:
        with self.connect_context() as conn:
            row = conn.execute(
                "SELECT * FROM analysis_jobs WHERE job_id = %s",
                (job_id,),
            ).fetchone()
        return self._format_job_row(row) if row else None

    def list_jobs(self, user_id: Any, limit: int = 50) -> list[dict[str, Any]]:
        if not user_id:
            return []
        with self.connect_context() as conn:
            rows = conn.execute(
                "SELECT * FROM analysis_jobs WHERE user_id = %s ORDER BY created_at DESC LIMIT %s",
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
        now = datetime.now(timezone.utc)
        updates: list[str] = ["updated_at = %s"]
        params: list[Any] = [now]
        if status is not None:
            updates.append("status = %s")
            params.append(status)
        if progress is not None:
            updates.append("progress = %s")
            params.append(max(0, min(100, int(progress))))
        if stage is not None:
            updates.append("stage = %s")
            params.append(stage)
        if result is not None:
            updates.append("result_json = %s")
            params.append(json.dumps(result))
        if error is not None or status == "queued" or status == "completed":
            updates.append("error = %s")
            params.append(error)
        if attempts is not None:
            updates.append("attempts = %s")
            params.append(int(attempts))
        if lease_token is not None or status in {"queued", "completed", "failed"}:
            updates.append("lease_token = %s")
            params.append(lease_token if status not in {"completed", "failed"} else None)

        where_clause = "job_id = %s"
        params.append(job_id)
        if expected_lease_token is not None:
            where_clause += " AND lease_token = %s"
            params.append(expected_lease_token)

        with self.connect_context() as conn:
            cur = conn.execute(
                f"UPDATE analysis_jobs SET {', '.join(updates)} WHERE {where_clause}",
                tuple(params),
            )
            if int(cur.rowcount or 0) == 0:
                return None
            row = conn.execute(
                "SELECT * FROM analysis_jobs WHERE job_id = %s",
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
                "DELETE FROM analysis_snapshots WHERE repository_id = %s AND user_id = %s",
                (repository_id, user_uuid),
            )
            conn.execute(
                "DELETE FROM repository_snapshots WHERE repository_id = %s AND user_id = %s",
                (repository_id, user_uuid),
            )
            cur_docs = conn.execute(
                "DELETE FROM documentation WHERE repository_id = %s AND user_id = %s",
                (repository_id, user_uuid),
            )
            conn.execute(
                "DELETE FROM synthesis_passes WHERE repository_id = %s AND user_id = %s",
                (repository_id, user_uuid),
            )
            cur_analyses = conn.execute(
                "DELETE FROM repository_analyses WHERE repository_id = %s AND user_id = %s",
                (repository_id, user_uuid),
            )
            cur_jobs = conn.execute(
                "DELETE FROM analysis_jobs WHERE user_id = %s AND dedupe_key IN (%s, %s)",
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
                "SELECT fingerprint FROM analysis_snapshots WHERE snapshot_id = %s AND repository_id = %s AND user_id = %s",
                (snapshot_id, repository_id, user_uuid),
            ).fetchone()
            if row is None:
                return False
            fingerprint = row["fingerprint"]
            conn.execute(
                "DELETE FROM documentation WHERE snapshot_id = %s AND user_id = %s",
                (snapshot_id, user_uuid),
            )
            conn.execute(
                "DELETE FROM analysis_snapshots WHERE snapshot_id = %s AND repository_id = %s AND user_id = %s",
                (snapshot_id, repository_id, user_uuid),
            )
            remaining_fp = conn.execute(
                "SELECT COUNT(*) AS cnt FROM analysis_snapshots WHERE repository_id = %s AND fingerprint = %s AND user_id = %s",
                (repository_id, fingerprint, user_uuid),
            ).fetchone()
            if remaining_fp and int(remaining_fp["cnt"]) == 0:
                conn.execute(
                    "DELETE FROM repository_snapshots WHERE repository_id = %s AND fingerprint = %s AND user_id = %s",
                    (repository_id, fingerprint, user_uuid),
                )
            remaining_latest = conn.execute(
                "SELECT metadata_json FROM analysis_snapshots WHERE repository_id = %s AND user_id = %s ORDER BY created_at DESC LIMIT 1",
                (repository_id, user_uuid),
            ).fetchone()
            if remaining_latest is None:
                conn.execute(
                    "DELETE FROM repository_analyses WHERE repository_id = %s AND user_id = %s",
                    (repository_id, user_uuid),
                )
            else:
                conn.execute(
                    "UPDATE repository_analyses SET metadata_json = %s, updated_at = NOW() WHERE repository_id = %s AND user_id = %s",
                    (remaining_latest["metadata_json"], repository_id, user_uuid),
                )
        return True

    def delete_documentation(self, document_id: str, user_id: Any) -> bool:
        if not user_id:
            return False
        with self.connect_context() as conn:
            cur = conn.execute(
                "DELETE FROM documentation WHERE id = %s AND user_id = %s",
                (document_id, str(user_id)),
            )
        return int(cur.rowcount or 0) > 0

    def delete_workspace_data(self, user_id: Any) -> dict[str, int]:
        if not user_id:
            return {"snapshots_deleted": 0, "documentation_deleted": 0, "analyses_deleted": 0, "jobs_deleted": 0, "workspaces_deleted": 0}
        user_uuid = str(user_id)
        with self.connect_context() as conn:
            cur_snaps = conn.execute("DELETE FROM analysis_snapshots WHERE user_id = %s", (user_uuid,))
            conn.execute("DELETE FROM repository_snapshots WHERE user_id = %s", (user_uuid,))
            cur_docs = conn.execute("DELETE FROM documentation WHERE user_id = %s", (user_uuid,))
            conn.execute("DELETE FROM synthesis_passes WHERE user_id = %s", (user_uuid,))
            conn.execute("DELETE FROM source_analysis_cache WHERE user_id = %s", (user_uuid,))
            cur_analyses = conn.execute("DELETE FROM repository_analyses WHERE user_id = %s", (user_uuid,))
            cur_jobs = conn.execute("DELETE FROM analysis_jobs WHERE user_id = %s", (user_uuid,))
            conn.execute("DELETE FROM github_tokens WHERE user_id = %s", (user_uuid,))
            conn.execute("DELETE FROM github_oauth_states WHERE user_id = %s", (user_uuid,))
            cur_ws = conn.execute("DELETE FROM user_workspaces WHERE user_id = %s", (user_uuid,))
        return {
            "snapshots_deleted": int(cur_snaps.rowcount or 0),
            "documentation_deleted": int(cur_docs.rowcount or 0),
            "analyses_deleted": int(cur_analyses.rowcount or 0),
            "jobs_deleted": int(cur_jobs.rowcount or 0),
            "workspaces_deleted": int(cur_ws.rowcount or 0),
        }

    def save_github_oauth_state(self, state: str, user_id: Any, expires_at: Any) -> None:
        with self.connect_context() as conn:
            conn.execute(
                "INSERT INTO github_oauth_states (state, user_id, expires_at, created_at) VALUES (%s, %s, %s, NOW())",
                (state, str(user_id), expires_at),
            )

    def consume_github_oauth_state(self, state: str, user_id: Any) -> bool:
        if not user_id or not state:
            return False
        user_uuid = str(user_id)
        now = datetime.now(timezone.utc)
        with self.connect_context() as conn:
            row = conn.execute(
                "SELECT expires_at FROM github_oauth_states WHERE state = %s AND user_id = %s",
                (state, user_uuid),
            ).fetchone()
            conn.execute(
                "DELETE FROM github_oauth_states WHERE state = %s AND user_id = %s",
                (state, user_uuid),
            )
            if row is None:
                return False
            return _to_datetime(row["expires_at"]) > now

    def save_github_token(
        self,
        user_id: Any,
        encrypted_token: str,
        github_login: str | None = None,
        scope: str | None = None,
    ) -> None:
        user_uuid = str(user_id)
        with self.connect_context() as conn:
            conn.execute(
                """
                INSERT INTO github_tokens (user_id, encrypted_token, github_login, scope, created_at, updated_at)
                VALUES (%s, %s, %s, %s, NOW(), NOW())
                ON CONFLICT (user_id) DO UPDATE SET
                    encrypted_token = EXCLUDED.encrypted_token,
                    github_login = EXCLUDED.github_login,
                    scope = EXCLUDED.scope,
                    updated_at = NOW()
                """,
                (user_uuid, encrypted_token, github_login, scope),
            )

    def get_github_token(self, user_id: Any) -> dict[str, Any] | None:
        if not user_id:
            return None
        with self.connect_context() as conn:
            row = conn.execute(
                "SELECT user_id, encrypted_token, github_login, scope, created_at, updated_at FROM github_tokens WHERE user_id = %s",
                (str(user_id),),
            ).fetchone()
        if row is None:
            return None
        return {
            "user_id": str(row["user_id"]),
            "encrypted_token": str(row["encrypted_token"]),
            "github_login": row["github_login"],
            "scope": row["scope"],
            "created_at": _to_datetime(row["created_at"]),
            "updated_at": _to_datetime(row["updated_at"]),
        }

    def delete_github_token(self, user_id: Any) -> bool:
        if not user_id:
            return False
        with self.connect_context() as conn:
            cur = conn.execute("DELETE FROM github_tokens WHERE user_id = %s", (str(user_id),))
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
        total_tokens = max(0, int(input_tokens)) + max(0, int(output_tokens))
        with self.connect_context() as conn:
            cur = conn.execute(
                """
                INSERT INTO usage_events (
                    event_id, user_id, operation, status, idempotency_key, repository_id,
                    input_tokens, output_tokens, total_tokens, duration_ms, created_at
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, NOW())
                ON CONFLICT (user_id, operation, idempotency_key) DO NOTHING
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
                WHERE user_id = %s
                GROUP BY operation, status
                """,
                (user_uuid,),
            ).fetchall()
            recent_rows = conn.execute(
                """
                SELECT event_id, operation, status, repository_id, input_tokens, output_tokens, total_tokens, duration_ms, created_at
                FROM usage_events
                WHERE user_id = %s
                ORDER BY created_at DESC LIMIT %s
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
                "event_id": str(r["event_id"]),
                "operation": str(r["operation"]),
                "status": str(r["status"]),
                "repository_id": r["repository_id"],
                "input_tokens": int(r["input_tokens"]),
                "output_tokens": int(r["output_tokens"]),
                "total_tokens": int(r["total_tokens"]),
                "duration_ms": int(r["duration_ms"]),
                "created_at": _to_datetime(r["created_at"]),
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
        with self.connect_context() as conn:
            conn.execute(
                """
                INSERT INTO usage_quotas (user_id, month_key, operation, used_count, updated_at)
                VALUES (%s, %s, %s, 0, NOW())
                ON CONFLICT (user_id, month_key, operation) DO NOTHING
                """,
                (user_uuid, month_key, operation),
            )
            updated = conn.execute(
                """
                UPDATE usage_quotas
                SET used_count = used_count + 1, updated_at = NOW()
                WHERE user_id = %s AND month_key = %s AND operation = %s AND used_count < %s
                RETURNING used_count
                """,
                (user_uuid, month_key, operation, cap),
            ).fetchone()
            if updated is not None:
                return True, int(updated["used_count"])
            row = conn.execute(
                "SELECT used_count FROM usage_quotas WHERE user_id = %s AND month_key = %s AND operation = %s",
                (user_uuid, month_key, operation),
            ).fetchone()
            return False, int(row["used_count"]) if row else 0

    def release_monthly_quota(
        self, user_id: Any, operation: str, month_key: str
    ) -> int:
        if not user_id:
            return 0
        user_uuid = str(user_id)
        with self.connect_context() as conn:
            row = conn.execute(
                """
                UPDATE usage_quotas
                SET used_count = GREATEST(0, used_count - 1), updated_at = NOW()
                WHERE user_id = %s AND month_key = %s AND operation = %s
                RETURNING used_count
                """,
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
                "SELECT used_count FROM usage_quotas WHERE user_id = %s AND month_key = %s AND operation = %s",
                (str(user_id), month_key, operation),
            ).fetchone()
        return int(row["used_count"]) if row else 0


    def acquire_job_lease(self, job_id: str, lease_token: str) -> dict[str, Any] | None:
        now = datetime.now(timezone.utc)
        with self.connect_context() as conn:
            row = conn.execute(
                """
                UPDATE analysis_jobs
                SET status = 'processing',
                    progress = 5,
                    stage = 'starting',
                    error = NULL,
                    attempts = attempts + 1,
                    lease_token = %s,
                    updated_at = %s
                WHERE job_id = %s AND status = 'queued' AND attempts < max_attempts
                RETURNING *
                """,
                (lease_token, now, job_id),
            ).fetchone()
        return self._format_job_row(row) if row else None

    def list_stale_active_jobs(self, stale_before: Any) -> list[dict[str, Any]]:
        with self.connect_context() as conn:
            rows = conn.execute(
                """
                SELECT * FROM analysis_jobs
                WHERE status IN ('queued', 'processing') AND updated_at <= %s
                ORDER BY updated_at ASC LIMIT 100
                """,
                (stale_before,),
            ).fetchall()
        return [self._format_job_row(row) for row in rows]
