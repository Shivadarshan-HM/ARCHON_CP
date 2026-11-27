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

r_back = conn_back.execute("SELECT metadata_json, updated_at FROM repository_analyses WHERE repository_id = 'owner/repo'").fetchone()

sql = """
UPDATE repository_analyses
SET metadata_json = %s, updated_at = %s
WHERE repository_id = 'owner/repo'
"""
with conn_pg.cursor() as cur:
    cur.execute(sql, (r_back["metadata_json"], r_back["updated_at"]))
conn_pg.commit()
print("Updated owner/repo in PostgreSQL with latest Backend DB analysis!")
