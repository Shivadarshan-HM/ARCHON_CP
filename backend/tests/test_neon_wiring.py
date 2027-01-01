from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import threading
import urllib.parse
from unittest.mock import MagicMock, patch
from uuid import uuid4

import psycopg
from psycopg import errors as pg_errors
import pytest

from app import config as config_module
from app.config import Settings
from app.core.config_validation import validate_settings
from app.services.db.postgres_adapter import (
    PostgresAdapter,
    _parse_pg_url,
    reset_schema_init_cache,
)
from app.services.documentation_store import DocumentationStore


def test_parse_pg_url_disables_prepared_statements_on_neon_pooler() -> None:
    pooled = _parse_pg_url(
        "postgresql://user:pass@ep-red-sea-1234-pooler.c-9.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require"
    )
    direct = _parse_pg_url(
        "postgresql://user:pass@ep-red-sea-1234.c-9.us-east-2.aws.neon.tech/neondb?sslmode=require"
    )

    assert pooled["host"] == "ep-red-sea-1234-pooler.c-9.us-east-2.aws.neon.tech"
    assert pooled["port"] == 5432
    assert pooled["dbname"] == "neondb"
    assert pooled["sslmode"] == "require"
    assert pooled["channel_binding"] == "require"
    assert pooled["prepare_threshold"] is None
    assert pooled["connect_timeout"] == 10

    assert "prepare_threshold" not in direct
    assert direct["connect_timeout"] == 10


def test_postgres_adapter_uses_unpooled_migration_url_for_initialize_and_reconnects_stale_pool() -> None:
    pooled_url = (
        "postgresql://user:pass@ep-example-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require"
    )
    direct_url = (
        "postgresql://user:pass@ep-example.us-east-2.aws.neon.tech/neondb?sslmode=require"
    )

    connect_calls: list[dict[str, object]] = []
    connections: list[MagicMock] = []

    def fake_connect(**kwargs):
        connect_calls.append(kwargs)
        conn = MagicMock()
        conn.closed = False
        conn.broken = False
        cur = MagicMock()
        conn.cursor.return_value = cur
        connections.append(conn)
        return conn

    with patch("app.services.db.postgres_adapter.psycopg.connect", side_effect=fake_connect):
        adapter = PostgresAdapter(pooled_url, migration_url=direct_url)
        # initialize() must connect to direct host without '-pooler'
        assert len(connect_calls) == 1
        assert connect_calls[0]["host"] == "ep-example.us-east-2.aws.neon.tech"
        assert "prepare_threshold" not in connect_calls[0]
        assert connections[0].commit.called
        assert connections[0].close.called

        # First runtime checkout uses pooled host with prepare_threshold=None
        with adapter.connect_context() as wrapper:
            wrapper.execute("SELECT 42")
        assert len(connect_calls) == 2
        assert connect_calls[1]["host"] == "ep-example-pooler.us-east-2.aws.neon.tech"
        assert connect_calls[1]["prepare_threshold"] is None

        # Simulate stale idle connection (e.g. after Neon scale-to-zero)
        pooled_conn = connections[1]
        pooled_conn.execute.side_effect = RuntimeError("SSL connection has been closed unexpectedly")

        with adapter.connect_context() as wrapper:
            wrapper.execute("SELECT 43")

        assert pooled_conn.close.called
        assert len(connect_calls) == 3
        assert connect_calls[2]["host"] == "ep-example-pooler.us-east-2.aws.neon.tech"
        adapter.close()


def test_settings_preserves_local_docker_and_resolves_neon_target(tmp_path, monkeypatch) -> None:
    env_local = tmp_path / ".env.local"
    env_local.write_text(
        "\n".join(
            [
                "DATABASE_URL='postgresql://u:p@ep-abc-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require'",
                "DATABASE_URL_UNPOOLED='postgresql://u:p@ep-abc.us-east-2.aws.neon.tech/neondb?sslmode=require'",
            ]
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(config_module, "_LOCAL_NEON_ENV_PATH", env_local)

    local_cfg = Settings(
        database_url="postgresql+psycopg://archon:archon@127.0.0.1:5433/archon",
        database_url_unpooled="postgresql://u:p@ep-abc.us-east-2.aws.neon.tech/neondb?sslmode=require",
        database_target="default",
    )
    assert local_cfg.effective_database_url == "postgresql+psycopg://archon:archon@127.0.0.1:5433/archon"
    # Unpooled Neon URL must NEVER be paired as migration_url for local Docker DB
    assert local_cfg.effective_migration_url == "postgresql+psycopg://archon:archon@127.0.0.1:5433/archon"

    neon_cfg = Settings(
        database_url="postgresql+psycopg://archon:archon@127.0.0.1:5433/archon",
        database_url_unpooled="",
        database_target="neon",
        environment="production",
        frontend_url="https://archon.example.invalid",
        cors_origins="https://archon.example.invalid",
        redis_url="rediss://redis.example.invalid:6379/0",
        supabase_url="https://project.supabase.co",
        gemini_api_key="dummy-key",
    )
    assert "ep-abc-pooler.us-east-2.aws.neon.tech" in neon_cfg.effective_database_url
    assert "ep-abc.us-east-2.aws.neon.tech" in neon_cfg.effective_migration_url
    assert "-pooler" not in neon_cfg.effective_migration_url

    validation = validate_settings(neon_cfg)
    assert validation.checks["DATABASE"] == "ok"


def test_documentation_store_from_settings_passes_effective_and_migration_urls(tmp_path) -> None:
    db_file = tmp_path / "archon_test.db"
    cfg = Settings(database_url=f"sqlite:///{db_file.as_posix()}")
    store = DocumentationStore.from_settings(cfg)
    assert store.dialect == "sqlite"
    assert store.migration_url == f"sqlite:///{db_file.as_posix()}"


def test_concurrent_postgres_adapter_init_dedupes_in_process_and_retries_deadlock() -> None:
    reset_schema_init_cache()
    url = "postgresql://user:pass@ep-concurrency-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require"

    init_calls = 0
    init_lock = threading.Lock()

    def counted_init(self) -> None:
        nonlocal init_calls
        with init_lock:
            init_calls += 1

    with patch.object(PostgresAdapter, "initialize", counted_init):
        barrier = threading.Barrier(8)

        def create_adapter(_i: int) -> PostgresAdapter:
            barrier.wait(timeout=5)
            return PostgresAdapter(url)

        with ThreadPoolExecutor(max_workers=8) as pool:
            adapters = list(pool.map(create_adapter, range(8)))

    assert len(adapters) == 8
    assert init_calls == 1

    # Also verify DeadlockDetected retries inside PostgresAdapter.initialize()
    deadlock_attempts = 0
    executed_sql: list[str] = []

    def fake_connect(**_kwargs):
        nonlocal deadlock_attempts
        conn = MagicMock()
        conn.closed = False
        conn.broken = False

        def exec_side_effect(sql, _params=None):
            nonlocal deadlock_attempts
            cur = MagicMock()
            text = str(sql)
            if "AS ready" in text:
                cur.fetchone.return_value = {"ready": False}
                return cur
            if "CREATE TABLE" in text:
                deadlock_attempts += 1
                if deadlock_attempts == 1:
                    raise pg_errors.DeadlockDetected("simulated lock cycle")
            executed_sql.append(text)
            return cur

        cur_factory = MagicMock()
        cur_factory.execute.side_effect = exec_side_effect
        conn.cursor.return_value = cur_factory
        return conn

    with patch("app.services.db.postgres_adapter.psycopg.connect", side_effect=fake_connect):
        adapter = PostgresAdapter(url, auto_initialize=False)
        adapter.initialize()
        adapter.close()

    assert deadlock_attempts == 2
    assert any("pg_advisory_xact_lock" in stmt for stmt in executed_sql)


def test_schema_ready_fast_path_skips_ddl_and_advisory_lock() -> None:
    url = "postgresql://user:pass@ep-ready-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require"
    queries: list[str] = []

    def fake_connect(**_kwargs):
        conn = MagicMock()
        conn.closed = False
        conn.broken = False
        cur_factory = MagicMock()

        def exec_side_effect(sql, _params=None):
            queries.append(str(sql))
            if "AS ready" in str(sql):
                cur_factory.fetchone.return_value = {"ready": True}
            return cur_factory

        cur_factory.execute.side_effect = exec_side_effect
        conn.cursor.return_value = cur_factory
        return conn

    with patch("app.services.db.postgres_adapter.psycopg.connect", side_effect=fake_connect):
        adapter = PostgresAdapter(url, auto_initialize=False)
        adapter.initialize()
        adapter.close()

    assert len(queries) == 1
    assert "AS ready" in queries[0]
    assert not any("ALTER TABLE" in q or "pg_advisory_xact_lock" in q for q in queries)


def test_concurrent_postgres_initialize_and_dml_live_schema() -> None:
    reset_schema_init_cache()
    cfg = Settings()
    base_url = cfg.postgres_database_url.strip() or cfg.database_url.strip()
    if not base_url.startswith(("postgresql://", "postgresql+psycopg://")) or "neon.tech" in base_url:
        pytest.skip("Local PostgreSQL instance not configured for live concurrency test")

    schema_name = f"archon_conc_{uuid4().hex[:10]}"
    parsed = urllib.parse.urlsplit(base_url)
    query_pairs = urllib.parse.parse_qsl(parsed.query, keep_blank_values=True)
    query_pairs.append(("options", f"-csearch_path={schema_name}"))
    isolated_url = urllib.parse.urlunsplit(
        (parsed.scheme, parsed.netloc, parsed.path, urllib.parse.urlencode(query_pairs), "")
    )

    admin_params = _parse_pg_url(base_url)
    try:
        with psycopg.connect(**admin_params) as admin_conn:
            admin_conn.execute(f'CREATE SCHEMA "{schema_name}"')
            admin_conn.commit()
    except Exception as exc:
        pytest.skip(f"Local PostgreSQL unavailable for concurrency test: {exc}")

    adapters: list[PostgresAdapter] = []
    try:
        # Phase 1: Concurrent fresh schema initialization across 8 worker sessions
        init_barrier = threading.Barrier(8)

        def concurrent_fresh_init(_i: int) -> None:
            adapter = PostgresAdapter(isolated_url, min_pool=1, max_pool=2, auto_initialize=False)
            adapters.append(adapter)
            init_barrier.wait(timeout=10)
            adapter.initialize()

        with ThreadPoolExecutor(max_workers=8) as pool:
            list(pool.map(concurrent_fresh_init, range(8)))

        # Verify fast-path confirms schema is completely ready
        with adapters[0]._schema_connection() as conn:
            assert adapters[0]._is_schema_ready(conn) is True

        # Phase 2: Concurrent initialize() calls alongside DELETE/INSERT DML on repository_analyses
        dml_barrier = threading.Barrier(8)

        def concurrent_init_and_dml(worker_idx: int) -> None:
            adapter = PostgresAdapter(isolated_url, min_pool=1, max_pool=2, auto_initialize=False)
            adapters.append(adapter)
            uid = str(uuid4())
            repo_id = f"conc-repo-{worker_idx}"
            dml_barrier.wait(timeout=10)
            adapter.initialize()
            adapter.save_analysis(repo_id, {"name": repo_id}, user_id=uid)
            adapter.delete_workspace_data(uid)
            adapter.initialize()

        with ThreadPoolExecutor(max_workers=8) as pool:
            list(pool.map(concurrent_init_and_dml, range(8)))
    finally:
        for adapter in adapters:
            adapter.close()
        with psycopg.connect(**admin_params) as admin_conn:
            admin_conn.execute(f'DROP SCHEMA IF EXISTS "{schema_name}" CASCADE')
            admin_conn.commit()
