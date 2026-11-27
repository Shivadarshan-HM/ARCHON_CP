import sqlite3

for db_name, path in [('Root', 'd:/ARCHON_CP/archon.db'), ('Backend', 'd:/ARCHON_CP/backend/archon.db')]:
    conn = sqlite3.connect(path)
    for tbl in ['analysis_snapshots', 'repository_snapshots', 'documentation', 'repository_analyses']:
        for col in ['created_at', 'updated_at']:
            try:
                cnt = conn.execute(f"SELECT count(*) FROM {tbl} WHERE {col} LIKE '%10:00:23%'").fetchone()[0]
                if cnt:
                    print(f"{db_name} {tbl}.{col} has {cnt} rows matching 10:00:23")
            except Exception:
                pass
