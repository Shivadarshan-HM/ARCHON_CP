import os
import sys
from pathlib import Path
import sqlite3

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services.db.postgres_adapter import PostgresAdapter
from app.config import get_settings

db_root = Path("d:/ARCHON_CP/archon.db")
db_backend = Path("d:/ARCHON_CP/backend/archon.db")

conn_root = sqlite3.connect(str(db_root))
conn_root.row_factory = sqlite3.Row
conn_back = sqlite3.connect(str(db_backend))
conn_back.row_factory = sqlite3.Row

url = get_settings().postgres_database_url or os.environ.get("POSTGRES_DATABASE_URL")
adapter = PostgresAdapter(url)

tables = [
    "repository_analyses",
    "analysis_snapshots",
    "repository_snapshots",
    "documentation",
    "source_analysis_cache",
    "synthesis_passes",
]

print("=== EXACT ROW COUNTS ===")
with adapter.connect_context() as pg:
    for t in tables:
        cnt_root = conn_root.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
        cnt_back = conn_back.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
        cnt_pg = pg.execute(f"SELECT COUNT(*) FROM {t}").fetchone()["count"]
        print(f"{t:25} | Root: {cnt_root:5} | Backend: {cnt_back:5} | Postgres: {cnt_pg:5}")

print("\n=== IDENTIFYING TEST RECORDS IN POSTGRESQL ===")
with adapter.connect_context() as pg:
    # 1. repository_analyses
    rows = pg.execute("SELECT repository_id, updated_at FROM repository_analyses").fetchall()
    root_repos = {r[0] for r in conn_root.execute("SELECT repository_id FROM repository_analyses").fetchall()}
    back_repos = {r[0] for r in conn_back.execute("SELECT repository_id FROM repository_analyses").fetchall()}
    print("\n--- repository_analyses ---")
    for r in rows:
        rid = r["repository_id"]
        in_root = rid in root_repos
        in_back = rid in back_repos
        is_test = not in_root and not in_back
        print(f"  {rid:45} | Root: {str(in_root):5} | Back: {str(in_back):5} | TEST RECORD: {is_test}")

    # 2. analysis_snapshots
    rows = pg.execute("SELECT snapshot_id, repository_id, fingerprint FROM analysis_snapshots").fetchall()
    root_snaps = {r[0] for r in conn_root.execute("SELECT snapshot_id FROM analysis_snapshots").fetchall()}
    back_snaps = {r[0] for r in conn_back.execute("SELECT snapshot_id FROM analysis_snapshots").fetchall()}
    print("\n--- analysis_snapshots ---")
    for r in rows:
        sid = r["snapshot_id"]
        in_root = sid in root_snaps
        in_back = sid in back_snaps
        is_test = not in_root and not in_back
        if is_test:
            print(f"  TEST SNAPSHOT: {sid} | repo: {r['repository_id']} | fp: {r['fingerprint']}")
    print(f"  Total snapshots in PG: {len(rows)}, Root: {len(root_snaps)}, Backend: {len(back_snaps)}")

    # 3. repository_snapshots
    rows = pg.execute("SELECT repository_id, fingerprint FROM repository_snapshots").fetchall()
    root_rs = {(r[0], r[1]) for r in conn_root.execute("SELECT repository_id, fingerprint FROM repository_snapshots").fetchall()}
    back_rs = {(r[0], r[1]) for r in conn_back.execute("SELECT repository_id, fingerprint FROM repository_snapshots").fetchall()}
    print("\n--- repository_snapshots ---")
    for r in rows:
        k = (r["repository_id"], r["fingerprint"])
        is_test = k not in root_rs and k not in back_rs
        if is_test:
            print(f"  TEST LEGACY SNAPSHOT: {k}")
    print(f"  Total legacy in PG: {len(rows)}, Root: {len(root_rs)}, Backend: {len(back_rs)}")

    # 4. documentation
    rows = pg.execute("SELECT id, repository_id, status FROM documentation").fetchall()
    root_docs = {r[0] for r in conn_root.execute("SELECT id FROM documentation").fetchall()}
    back_docs = {r[0] for r in conn_back.execute("SELECT id FROM documentation").fetchall()}
    print("\n--- documentation ---")
    for r in rows:
        did = r["id"]
        is_test = did not in root_docs and did not in back_docs
        if is_test:
            print(f"  TEST DOC: {did} | repo: {r['repository_id']} | status: {r['status']}")
    print(f"  Total docs in PG: {len(rows)}, Root: {len(root_docs)}, Backend: {len(back_docs)}")

    # 5. source_analysis_cache
    rows = pg.execute("SELECT cache_key, parser_version FROM source_analysis_cache").fetchall()
    root_cache = {r[0] for r in conn_root.execute("SELECT cache_key FROM source_analysis_cache").fetchall()}
    back_cache = {r[0] for r in conn_back.execute("SELECT cache_key FROM source_analysis_cache").fetchall()}
    test_cache = [r for r in rows if r["cache_key"] not in root_cache and r["cache_key"] not in back_cache]
    print("\n--- source_analysis_cache ---")
    print(f"  Total in PG: {len(rows)}")
    print(f"  In Root: {len(root_cache)}")
    print(f"  In Backend: {len(back_cache)}")
    print(f"  Unique to Backend (not in Root): {len(back_cache - root_cache)}")
    print(f"  Union of Root + Backend: {len(root_cache | back_cache)}")
    print(f"  Test cache entries in PG: {len(test_cache)}")
    for tc in test_cache:
        print(f"    TEST CACHE KEY: {tc['cache_key']}")

    # 6. synthesis_passes
    rows = pg.execute("SELECT repository_id, fingerprint, pass_number FROM synthesis_passes").fetchall()
    root_passes = {(r[0], r[1], r[2]) for r in conn_root.execute("SELECT repository_id, fingerprint, pass_number FROM synthesis_passes").fetchall()}
    back_passes = {(r[0], r[1], r[2]) for r in conn_back.execute("SELECT repository_id, fingerprint, pass_number FROM synthesis_passes").fetchall()}
    print("\n--- synthesis_passes ---")
    print(f"  Total in PG: {len(rows)}, Root: {len(root_passes)}, Backend: {len(back_passes)}")
    for r in rows:
        k = (r["repository_id"], r["fingerprint"], r["pass_number"])
        is_test = k not in root_passes and k not in back_passes
        if is_test:
            print(f"  TEST PASS: {k}")

conn_root.close()
conn_back.close()
