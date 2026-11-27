from datetime import datetime, timezone
import json
import os
import pytest
from uuid import uuid4

from app.config import get_settings
from app.services.documentation_store import DocumentationStore
from app.services.db.postgres_adapter import PostgresAdapter


def _get_pg_url() -> str | None:
    settings = get_settings()
    url = getattr(settings, "postgres_database_url", "") or os.environ.get("POSTGRES_DATABASE_URL", "")
    return url if url else None


@pytest.fixture(scope="module")
def pg_store():
    url = _get_pg_url()
    if not url:
        pytest.skip("POSTGRES_DATABASE_URL not configured")
    try:
        store = DocumentationStore(url)
        return store
    except Exception as e:
        pytest.skip(f"PostgreSQL connection failed: {e}")


def test_postgres_initialization(pg_store):
    assert pg_store.dialect == "postgresql"
    assert isinstance(pg_store.adapter, PostgresAdapter)
    with pg_store._connect() as conn:
        row = conn.execute("SELECT 1 AS ok").fetchone()
        assert row["ok"] == 1


def test_postgres_repository_analyses_crud(pg_store):
    repo_id = f"test-org/repo-{uuid4().hex[:8]}"
    metadata = {
        "repository_id": repo_id,
        "full_name": repo_id,
        "languages": ["Python", "TypeScript"],
        "stars": 42,
    }

    # 1. Save
    pg_store.save_analysis(repo_id, metadata)

    # 2. Get
    loaded = pg_store.get_analysis(repo_id)
    assert loaded is not None
    assert loaded["repository_id"] == repo_id
    assert loaded["languages"] == ["Python", "TypeScript"]

    # 3. Upsert update
    metadata["stars"] = 99
    pg_store.save_analysis(repo_id, metadata)
    updated = pg_store.get_analysis(repo_id)
    assert updated["stars"] == 99

    # 4. List
    analyses = pg_store.list_repository_analyses()
    assert any(a["repository_id"] == repo_id for a in analyses)


def test_postgres_analysis_snapshots_crud(pg_store):
    repo_id = f"test-org/snap-repo-{uuid4().hex[:8]}"
    fp = f"fp-{uuid4().hex[:12]}"
    metadata = {"repo": repo_id, "branch": "main"}
    source_files = {"app/main.py": "print('hello')", "README.md": "# Readme"}

    # 1. Save snapshot
    snap_id = pg_store.save_repository_snapshot(
        repository_id=repo_id,
        fingerprint=fp,
        metadata=metadata,
        source_files=source_files,
    )
    assert snap_id is not None

    # 2. Get by snapshot_id
    snap = pg_store.get_repository_snapshot_by_id(snap_id)
    assert snap is not None
    assert snap["repository_id"] == repo_id
    assert snap["fingerprint"] == fp
    assert snap["source_files"]["app/main.py"] == "print('hello')"

    # 3. Get by repo and fingerprint
    by_fp = pg_store.get_repository_snapshot(repo_id, fingerprint=fp)
    assert by_fp is not None
    assert by_fp["snapshot_id"] == snap_id

    # 4. Get latest
    latest = pg_store.get_repository_snapshot(repo_id)
    assert latest is not None
    assert latest["snapshot_id"] == snap_id

    # 5. List snapshots
    snaps = pg_store.list_repository_snapshots(repo_id, limit=5)
    assert len(snaps) >= 1
    assert snaps[0]["snapshot_id"] == snap_id

    # 6. Count snapshots
    count = pg_store.count_repository_snapshots(repo_id)
    assert count >= 1


def test_postgres_documentation_crud(pg_store):
    doc_id = f"doc-{uuid4().hex[:8]}"
    repo_id = f"test-org/doc-repo-{uuid4().hex[:8]}"
    snap_id = str(uuid4())
    fp = f"fp-{uuid4().hex[:10]}"
    docs = {"README.md": "# Title", "ARCHITECTURE.md": "## Arch"}
    wiki = {"sections": [{"title": "Overview", "content": "..."}]}

    # 1. Save documentation
    pg_store.save(
        document_id=doc_id,
        repository_id=repo_id,
        status="completed",
        documents=docs,
        wiki=wiki,
        fingerprint=fp,
        snapshot_id=snap_id,
    )

    # 2. Get documentation
    doc = pg_store.get(doc_id)
    assert doc is not None
    assert doc["id"] == doc_id
    assert doc["repository_id"] == repo_id
    assert doc["documents"]["README.md"] == "# Title"
    assert doc["wiki"]["sections"][0]["title"] == "Overview"

    # 3. Latest completed
    latest = pg_store.get_latest_documentation(repo_id)
    assert latest is not None
    assert latest["id"] == doc_id

    # 4. Completed by fingerprint
    by_fp = pg_store.get_completed_by_fingerprint(repo_id, fp)
    assert by_fp is not None
    assert by_fp["id"] == doc_id

    # 5. Attach new snapshot reference
    new_snap_id = str(uuid4())
    new_fp = "new-source-fp"
    pg_store.attach_documentation_to_snapshot(doc_id, new_snap_id, new_fp)
    doc_attached = pg_store.get(doc_id)
    # COALESCE preserves if already present or sets if null
    assert doc_attached is not None

    # 6. List documentation
    doc_list = pg_store.list_documentation(limit=10)
    assert any(d["id"] == doc_id for d in doc_list)


def test_postgres_source_analysis_cache(pg_store):
    key = f"cache-{uuid4().hex[:12]}"
    version = "1.0.0"
    payload = {"symbols": [{"name": "func_a", "line": 10}]}

    # 1. Save cache
    pg_store.save_source_analysis_cache(key, version, payload)

    # 2. Get cache
    cached = pg_store.get_source_analysis_cache(key, version)
    assert cached is not None
    assert cached["symbols"][0]["name"] == "func_a"

    # 3. Cache miss on mismatched version
    assert pg_store.get_source_analysis_cache(key, "2.0.0") is None


def test_postgres_synthesis_passes(pg_store):
    repo_id = f"test-org/pass-repo-{uuid4().hex[:8]}"
    fp = f"pass-fp-{uuid4().hex[:10]}"
    pass_num = 1
    result = {"pass": 1, "summary": "Initial draft"}

    # 1. Save pass
    pg_store.save_pass(repo_id, fp, pass_num, result)

    # 2. Get pass
    saved_pass = pg_store.get_pass(repo_id, fp, pass_num)
    assert saved_pass is not None
    assert saved_pass["summary"] == "Initial draft"


def test_postgres_workspace_counts(pg_store):
    counts = pg_store.count_workspace()
    assert "repositories" in counts
    assert "snapshots" in counts
    assert "documentation_projects" in counts
    assert counts["repositories"] >= 0
    assert counts["snapshots"] >= 0


def test_postgres_transaction_rollback(pg_store):
    unique_key = f"rollback-test-{uuid4().hex[:8]}"
    
    with pytest.raises(RuntimeError):
        with pg_store._connect() as conn:
            conn.execute(
                "INSERT INTO repository_analyses (repository_id, metadata_json, updated_at) VALUES (%s, %s, %s)",
                (unique_key, json.dumps({"test": True}), datetime.now(timezone.utc)),
            )
            # Intentionally raise an exception inside transaction
            raise RuntimeError("Forced transaction failure")

    # Verify that the uncommitted insert was rolled back
    assert pg_store.get_analysis(unique_key) is None
