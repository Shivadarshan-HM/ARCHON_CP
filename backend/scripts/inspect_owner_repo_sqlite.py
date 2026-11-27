import sqlite3
import json

conn_back = sqlite3.connect('d:/ARCHON_CP/backend/archon.db')
r = conn_back.execute("SELECT * FROM repository_analyses WHERE repository_id = 'owner/repo'").fetchone()
print("Backend repository_analyses row:", r[0], r[2])
data = json.loads(r[1])
print("Backend metadata_json snapshot_id:", data.get("snapshot_id"), "analyzed_at:", data.get("analyzed_at"))

conn_root = sqlite3.connect('d:/ARCHON_CP/archon.db')
r2 = conn_root.execute("SELECT * FROM repository_analyses WHERE repository_id = 'owner/repo'").fetchone()
print("Root repository_analyses row:", r2[0], r2[2])
data2 = json.loads(r2[1])
print("Root metadata_json snapshot_id:", data2.get("snapshot_id"), "analyzed_at:", data2.get("analyzed_at"))
