import sqlite3
import psycopg
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.services.db.postgres_adapter import _parse_pg_url

pg_url = 'postgresql+psycopg://archon:Shivadarshan%402007@127.0.0.1:5433/archon'
conn_params = _parse_pg_url(pg_url)
conn_pg = psycopg.connect(**conn_params)
conn_back = sqlite3.connect('d:/ARCHON_CP/backend/archon.db')
conn_root = sqlite3.connect('d:/ARCHON_CP/archon.db')

missing_id = '02ebb0e2-859e-41d0-b4fd-c7d795262d99'
row = conn_back.execute('SELECT snapshot_id, repository_id, fingerprint, created_at FROM analysis_snapshots WHERE snapshot_id = ?', (missing_id,)).fetchone()
print('Snapshot in Backend DB:', row)

fp_in_root = conn_root.execute('SELECT snapshot_id, repository_id, fingerprint, created_at FROM analysis_snapshots WHERE fingerprint = ?', (row[2],)).fetchall()
print('Same fingerprint in Root DB:', fp_in_root)

# Check unique constraints on analysis_snapshots in PG
query_con = """
SELECT conname, contype, pg_get_constraintdef(c.oid)
FROM pg_constraint c
JOIN pg_namespace n ON n.oid = c.connamespace
WHERE conrelid = 'analysis_snapshots'::regclass
"""
for c in conn_pg.execute(query_con).fetchall():
    print('PG constraint:', c)

# Check indexes on analysis_snapshots in PG
query_idx = "SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'analysis_snapshots'"
for idx in conn_pg.execute(query_idx).fetchall():
    print('PG index:', idx)

# Check why it failed to insert or if it was inserted:
try:
    with conn_pg.cursor() as cur:
        # test insert
        cur.execute("SELECT snapshot_id FROM analysis_snapshots WHERE snapshot_id = %s", (missing_id,))
        print("Exists in PG?", cur.fetchone())
except Exception as e:
    print("Error querying PG:", e)
