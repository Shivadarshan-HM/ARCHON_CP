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

root_keys = set(r[0] for r in conn_root.execute('SELECT cache_key FROM source_analysis_cache').fetchall())
back_keys = set(r[0] for r in conn_back.execute('SELECT cache_key FROM source_analysis_cache').fetchall())
pg_keys = set(r[0] for r in conn_pg.execute('SELECT cache_key FROM source_analysis_cache').fetchall())

print(f"Root keys: {len(root_keys)}")
print(f"Backend keys: {len(back_keys)}")
print(f"Backend & Root intersection: {len(back_keys & root_keys)}")
print(f"Union (Root | Backend): {len(root_keys | back_keys)}")
print(f"PG keys total: {len(pg_keys)}")
print(f"PG keys from Root: {len(pg_keys & root_keys)}")
print(f"PG keys from Backend: {len(pg_keys & back_keys)}")
print(f"PG keys in neither (test keys): {len(pg_keys - (root_keys | back_keys))}")
print(f"PG keys matching test prefix: {[k for k in pg_keys if k.startswith('cache-')]}")

# Why are there only 3000 in PG?
# Let's check max count or LRU in DocumentationStore
# Also check if migrate_sqlite_to_postgres ran or if it was truncated, or if test_postgres_adapter truncated or pruned it!
