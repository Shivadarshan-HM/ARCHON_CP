from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import pytest

from app.config import get_settings
from app.services.documentation_store import DocumentationStore


@pytest.fixture(scope="module")
def stores():
    db_root = Path("d:/ARCHON_CP/archon.db")
    if not db_root.exists():
        pytest.skip("SQLite database not found")
    
    settings = get_settings()
    pg_url = settings.postgres_database_url or os.environ.get("POSTGRES_DATABASE_URL")
    if not pg_url:
        pytest.skip("POSTGRES_DATABASE_URL not set")

    sqlite_store = DocumentationStore("sqlite:///d:/ARCHON_CP/archon.db")
    pg_store = DocumentationStore(pg_url)
    return sqlite_store, pg_store


def test_migration_repository_analyses_parity(stores):
    sqlite_store, pg_store = stores
    sqlite_repos = {r["repository_id"]: r for r in sqlite_store.list_repository_analyses()}
    pg_repos = {r["repository_id"]: r for r in pg_store.list_repository_analyses()}

    # All SQLite repositories must exist in PostgreSQL
    for repo_id in sqlite_repos:
        assert repo_id in pg_repos, f"Repository {repo_id} missing from PostgreSQL!"
        sqlite_meta = sqlite_repos[repo_id]["metadata"]
        pg_meta = pg_repos[repo_id]["metadata"]
        assert sqlite_meta.get("full_name") == pg_meta.get("full_name")
        assert sqlite_meta.get("primary_language") == pg_meta.get("primary_language")
        assert sqlite_meta.get("total_file_count") == pg_meta.get("total_file_count")


def test_migration_snapshots_count_and_integrity(stores):
    sqlite_store, pg_store = stores
    sqlite_snaps = sqlite_store.list_all_repository_snapshots(limit=100)
    pg_snaps = {s["snapshot_id"]: s for s in pg_store.list_all_repository_snapshots(limit=100)}

    assert len(sqlite_snaps) >= 20
    for snap in sqlite_snaps:
        sid = snap["snapshot_id"]
        assert sid in pg_snaps, f"Snapshot {sid} missing from PostgreSQL!"
        
        # Verify metadata and fingerprint match
        assert snap["fingerprint"] == pg_snaps[sid]["fingerprint"]
        assert snap["repository_id"] == pg_snaps[sid]["repository_id"]
        
    # Deep payload verification on sample snapshots (including largest ones)
    sample_ids = [
        sqlite_snaps[0]["snapshot_id"],  # Most recent
        sqlite_snaps[-1]["snapshot_id"], # Oldest
    ]
    for sid in sample_ids:
        sqlite_full = sqlite_store.get_repository_snapshot_by_id(sid)
        pg_full = pg_store.get_repository_snapshot_by_id(sid)
        assert len(sqlite_full["source_files"]) == len(pg_full["source_files"])
        sample_file = next(iter(sqlite_full["source_files"]))
        assert sqlite_full["source_files"][sample_file] == pg_full["source_files"][sample_file]


def test_migration_documentation_parity(stores):
    sqlite_store, pg_store = stores
    sqlite_docs = sqlite_store.list_documentation(limit=100)
    
    for d in sqlite_docs:
        did = d["id"]
        sqlite_doc = sqlite_store.get(did)
        pg_doc = pg_store.get(did)
        
        assert pg_doc is not None, f"Documentation {did} missing from PostgreSQL!"
        assert sqlite_doc["status"] == pg_doc["status"]
        assert sqlite_doc["repository_id"] == pg_doc["repository_id"]
        assert sqlite_doc["documents"] == pg_doc["documents"]
        assert sqlite_doc["wiki"] == pg_doc["wiki"]


def test_migration_cache_parity(stores):
    sqlite_store, pg_store = stores
    # Verify sample cache keys from SQLite exist in PostgreSQL
    with sqlite_store._connect() as c:
        sample_keys = c.execute("SELECT cache_key, parser_version FROM source_analysis_cache LIMIT 20").fetchall()
    
    for row in sample_keys:
        key = row["cache_key"]
        version = row["parser_version"]
        sqlite_cached = sqlite_store.get_source_analysis_cache(key, version)
        pg_cached = pg_store.get_source_analysis_cache(key, version)
        assert pg_cached is not None, f"Cache key {key} missing from PostgreSQL!"
        assert sqlite_cached == pg_cached
