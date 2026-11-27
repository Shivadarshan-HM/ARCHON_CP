import sqlite3
import psycopg
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.services.db.postgres_adapter import _parse_pg_url

pg_url = 'postgresql+psycopg://archon:Shivadarshan%402007@127.0.0.1:5433/archon'
conn_params = _parse_pg_url(pg_url)
conn_pg = psycopg.connect(**conn_params)

print("=== POSTGRESQL CONSTRAINTS AUDIT ===")
constraints = conn_pg.execute("""
SELECT
    tc.table_name,
    tc.constraint_name,
    tc.constraint_type,
    kcu.column_name,
    ccu.table_name AS foreign_table_name,
    ccu.column_name AS foreign_column_name
FROM information_schema.table_constraints AS tc
JOIN information_schema.key_column_usage AS kcu
  ON tc.constraint_name = kcu.constraint_name
  AND tc.table_schema = kcu.table_schema
LEFT JOIN information_schema.constraint_column_usage AS ccu
  ON ccu.constraint_name = tc.constraint_name
  AND ccu.table_schema = tc.table_schema
WHERE tc.table_schema = 'public'
ORDER BY tc.table_name, tc.constraint_name;
""").fetchall()

for c in constraints:
    tbl, cname, ctype, col, ftbl, fcol = c
    fk_info = f" -> {ftbl}({fcol})" if ftbl else ""
    print(f"  {tbl:25} | {ctype:15} | {cname:35} | {col}{fk_info}")

print("\n=== POSTGRESQL INDEXES AUDIT ===")
indexes = conn_pg.execute("""
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;
""").fetchall()

for idx in indexes:
    print(f"  {idx[0]:25} | {idx[1]:35} | {idx[2]}")

print("\n=== JSON VALIDITY TEST ===")
tables_with_json = [
    ("repository_analyses", "metadata_json"),
    ("analysis_snapshots", "metadata_json"),
    ("analysis_snapshots", "source_files_json"),
    ("repository_snapshots", "metadata_json"),
    ("repository_snapshots", "source_files_json"),
    ("documentation", "documents_json"),
    ("documentation", "wiki_json"),
    ("source_analysis_cache", "result_json"),
]
for tbl, col in tables_with_json:
    # Test PostgreSQL native json validation function
    invalid_count = conn_pg.execute(f"""
        SELECT count(*) FROM {tbl} WHERE {col} IS NOT NULL AND {col} != '' AND NOT ({col}::text IS JSON)
    """).fetchone()[0]
    print(f"  {tbl:25}.{col:20} invalid JSON count: {invalid_count}")
