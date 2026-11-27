import sqlite3
import psycopg
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.services.db.postgres_adapter import _parse_pg_url

pg_url = 'postgresql+psycopg://archon:Shivadarshan%402007@127.0.0.1:5433/archon'
conn_params = _parse_pg_url(pg_url)
conn_pg = psycopg.connect(**conn_params)
conn_root = sqlite3.connect('d:/ARCHON_CP/archon.db')
conn_back = sqlite3.connect('d:/ARCHON_CP/backend/archon.db')

print("=== IDENTIFYING TEST RECORDS TO CLEAN UP ===")

# 1. repository_analyses
test_analyses = conn_pg.execute("""
    SELECT repository_id FROM repository_analyses
    WHERE repository_id LIKE 'test-org/%' OR repository_id LIKE 'rollback-test-%'
""").fetchall()
print(f"Test repository_analyses ({len(test_analyses)}):", [r[0] for r in test_analyses])

# 2. analysis_snapshots
test_snapshots = conn_pg.execute("""
    SELECT snapshot_id, repository_id FROM analysis_snapshots
    WHERE repository_id LIKE 'test-org/%'
""").fetchall()
print(f"Test analysis_snapshots ({len(test_snapshots)}):", [(r[0], r[1]) for r in test_snapshots])

# 3. documentation
test_docs = conn_pg.execute("""
    SELECT id, repository_id FROM documentation
    WHERE repository_id LIKE 'test-org/%' OR id LIKE 'doc-%'
""").fetchall()
print(f"Test documentation ({len(test_docs)}):", [(r[0], r[1]) for r in test_docs])

# 4. synthesis_passes
test_passes = conn_pg.execute("""
    SELECT repository_id, fingerprint, pass_number FROM synthesis_passes
    WHERE repository_id LIKE 'test-org/%'
""").fetchall()
print(f"Test synthesis_passes ({len(test_passes)}):", [r for r in test_passes])

# 5. source_analysis_cache
test_cache = conn_pg.execute("""
    SELECT cache_key FROM source_analysis_cache
    WHERE cache_key LIKE 'cache-%'
""").fetchall()
print(f"Test source_analysis_cache ({len(test_cache)}):", [r[0] for r in test_cache])

# Verify none of these exist in SQLite
for r in test_analyses:
    assert not conn_root.execute("SELECT 1 FROM repository_analyses WHERE repository_id = ?", (r[0],)).fetchone()
    assert not conn_back.execute("SELECT 1 FROM repository_analyses WHERE repository_id = ?", (r[0],)).fetchone()

for r in test_snapshots:
    assert not conn_root.execute("SELECT 1 FROM analysis_snapshots WHERE snapshot_id = ?", (r[0],)).fetchone()
    assert not conn_back.execute("SELECT 1 FROM analysis_snapshots WHERE snapshot_id = ?", (r[0],)).fetchone()

for r in test_docs:
    assert not conn_root.execute("SELECT 1 FROM documentation WHERE id = ?", (r[0],)).fetchone()
    assert not conn_back.execute("SELECT 1 FROM documentation WHERE id = ?", (r[0],)).fetchone()

for r in test_passes:
    assert not conn_root.execute("SELECT 1 FROM synthesis_passes WHERE repository_id = ?", (r[0],)).fetchone()
    assert not conn_back.execute("SELECT 1 FROM synthesis_passes WHERE repository_id = ?", (r[0],)).fetchone()

for r in test_cache:
    assert not conn_root.execute("SELECT 1 FROM source_analysis_cache WHERE cache_key = ?", (r[0],)).fetchone()
    assert not conn_back.execute("SELECT 1 FROM source_analysis_cache WHERE cache_key = ?", (r[0],)).fetchone()

print("\nConfirmed: Zero test records exist in either SQLite source database. Safe to purge.")

with conn_pg.cursor() as cur:
    cur.execute("DELETE FROM repository_analyses WHERE repository_id LIKE 'test-org/%' OR repository_id LIKE 'rollback-test-%'")
    cur.execute("DELETE FROM analysis_snapshots WHERE repository_id LIKE 'test-org/%'")
    cur.execute("DELETE FROM documentation WHERE repository_id LIKE 'test-org/%' OR id LIKE 'doc-%'")
    cur.execute("DELETE FROM synthesis_passes WHERE repository_id LIKE 'test-org/%'")
    cur.execute("DELETE FROM source_analysis_cache WHERE cache_key LIKE 'cache-%'")
conn_pg.commit()
print("Successfully deleted test records from PostgreSQL.")

# Re-insert any missing backend cache keys so all 3,230 are present
sql_cache_noop = """
INSERT INTO source_analysis_cache (cache_key, parser_version, result_json, updated_at)
VALUES (%s, %s, %s, %s)
ON CONFLICT (cache_key) DO NOTHING
"""
cur_back = conn_back.cursor()
rows_b = cur_back.execute("SELECT cache_key, parser_version, result_json, updated_at FROM source_analysis_cache").fetchall()
with conn_pg.cursor() as cur:
    for r in rows_b:
        cur.execute(sql_cache_noop, (r[0], r[1], r[2], r[3]))
conn_pg.commit()

# Also ensure all 3000 root cache keys are present
rows_r = conn_root.execute("SELECT cache_key, parser_version, result_json, updated_at FROM source_analysis_cache").fetchall()
with conn_pg.cursor() as cur:
    for r in rows_r:
        cur.execute(sql_cache_noop, (r[0], r[1], r[2], r[3]))
conn_pg.commit()

print("\n=== POSTGRESQL CLEAN RECORD COUNTS ===")
tables = [
    "repository_analyses",
    "analysis_snapshots",
    "repository_snapshots",
    "documentation",
    "source_analysis_cache",
    "synthesis_passes"
]
for t in tables:
    count = conn_pg.execute(f"SELECT count(*) FROM {t}").fetchone()[0]
    print(f"  {t:25}: {count:,}")
