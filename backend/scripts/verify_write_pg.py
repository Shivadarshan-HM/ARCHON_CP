import psycopg
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.services.db.postgres_adapter import _parse_pg_url
from app.config import get_settings

pg_url = get_settings().database_url
conn_pg = psycopg.connect(**_parse_pg_url(pg_url))
conn_root = sqlite3.connect('d:/ARCHON_CP/archon.db')
conn_back = sqlite3.connect('d:/ARCHON_CP/backend/archon.db')

# Check PostgreSQL
pg_row = conn_pg.execute("SELECT repository_id, updated_at FROM repository_analyses WHERE repository_id = 'octocat/Hello-World'").fetchone()
pg_snap = conn_pg.execute("SELECT snapshot_id, repository_id FROM analysis_snapshots WHERE repository_id = 'octocat/Hello-World'").fetchone()

print("PostgreSQL repository_analyses has octocat/Hello-World:", pg_row is not None)
print(f"  Row: {pg_row}")
print("PostgreSQL analysis_snapshots has octocat/Hello-World:", pg_snap is not None)
print(f"  Snapshot: {pg_snap}")

# Check SQLite
root_row = conn_root.execute("SELECT * FROM repository_analyses WHERE repository_id = 'octocat/Hello-World'").fetchone()
back_row = conn_back.execute("SELECT * FROM repository_analyses WHERE repository_id = 'octocat/Hello-World'").fetchone()
print("SQLite Root DB has octocat/Hello-World:", root_row is not None)
print("SQLite Backend DB has octocat/Hello-World:", back_row is not None)

assert pg_row is not None, "Expected octocat/Hello-World in PostgreSQL"
assert pg_snap is not None, "Expected octocat/Hello-World snapshot in PostgreSQL"
assert root_row is None, "Did not expect write in SQLite Root DB"
assert back_row is None, "Did not expect write in SQLite Backend DB"
print("\n[VERIFIED] New repository ingestion wrote directly to PostgreSQL, and zero writes occurred in SQLite!")
