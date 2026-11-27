import hashlib
import json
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
conn_root.row_factory = sqlite3.Row
conn_back = sqlite3.connect('d:/ARCHON_CP/backend/archon.db')
conn_back.row_factory = sqlite3.Row

r_root = conn_root.execute("SELECT metadata_json, updated_at FROM repository_analyses WHERE repository_id = 'owner/repo'").fetchone()
r_back = conn_back.execute("SELECT metadata_json, updated_at FROM repository_analyses WHERE repository_id = 'owner/repo'").fetchone()
r_pg = conn_pg.execute("SELECT metadata_json, updated_at FROM repository_analyses WHERE repository_id = 'owner/repo'").fetchone()

obj_root = json.loads(r_root["metadata_json"])
obj_back = json.loads(r_back["metadata_json"])
obj_pg = json.loads(r_pg[0])

print("Root snapshot_id:", obj_root.get("snapshot_id"), "analyzed_at:", obj_root.get("analyzed_at"))
print("Back snapshot_id:", obj_back.get("snapshot_id"), "analyzed_at:", obj_back.get("analyzed_at"))
print("PG   snapshot_id:", obj_pg.get("snapshot_id"), "analyzed_at:", obj_pg.get("analyzed_at"))

# Compare keys and values
for k in sorted(set(obj_root.keys()) | set(obj_pg.keys())):
    if obj_root.get(k) != obj_pg.get(k):
        print(f"Diff Root vs PG on key '{k}': Root={obj_root.get(k)} | PG={obj_pg.get(k)}")

for k in sorted(set(obj_back.keys()) | set(obj_pg.keys())):
    if obj_back.get(k) != obj_pg.get(k):
        print(f"Diff Back vs PG on key '{k}': Back={obj_back.get(k)} | PG={obj_pg.get(k)}")
