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
conn_back.row_factory = sqlite3.Row

missing_id = '02ebb0e2-859e-41d0-b4fd-c7d795262d99'
r = conn_back.execute('SELECT * FROM analysis_snapshots WHERE snapshot_id = ?', (missing_id,)).fetchone()

sql = '''
INSERT INTO analysis_snapshots (snapshot_id, repository_id, fingerprint, metadata_json, source_files_json, created_at)
VALUES (%s, %s, %s, %s, %s, %s)
ON CONFLICT (snapshot_id) DO NOTHING
'''
try:
    with conn_pg.cursor() as cur:
        cur.execute(sql, (r['snapshot_id'], r['repository_id'], r['fingerprint'], r['metadata_json'], r['source_files_json'], r['created_at']))
    conn_pg.commit()
    print('Insert succeeded!')
except Exception as e:
    conn_pg.rollback()
    print('Insert failed with error:', e)

# verify
with conn_pg.cursor() as cur:
    cur.execute("SELECT snapshot_id FROM analysis_snapshots WHERE snapshot_id = %s", (missing_id,))
    print('In PG now?', cur.fetchone())
