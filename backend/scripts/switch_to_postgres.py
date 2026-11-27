import shutil
from pathlib import Path
import os
import sys

backend_dir = Path(__file__).resolve().parent.parent
env_file = backend_dir / ".env"
backup_file = backend_dir / ".env.backup_sqlite_phase3"

# 1. Create a backup of backend/.env
shutil.copy2(env_file, backup_file)
print(f"Created backup of .env at {backup_file}")

# 2. Read lines and construct new content
with open(env_file, "r", encoding="utf-8") as f:
    lines = f.readlines()

new_lines = []
pg_url = None

# Extract the existing postgres URL from POSTGRES_DATABASE_URL or line 2
for line in lines:
    if line.startswith("POSTGRES_DATABASE_URL="):
        pg_url = line.strip().split("=", 1)[1]
    elif line.startswith("DATABASE_URL=postgresql"):
        if not pg_url:
            pg_url = line.strip().split("=", 1)[1]

if not pg_url:
    raise ValueError("Could not find PostgreSQL URL in backend/.env")

# Reconstruct clean .env
for line in lines:
    stripped = line.strip()
    if stripped.startswith("DATABASE_URL="):
        # We will emit DATABASE_URL cleanly
        continue
    elif stripped.startswith("POSTGRES_DATABASE_URL="):
        continue
    else:
        new_lines.append(line)

# Append clean active DATABASE_URL and preserved fallback
new_lines.append(f"DATABASE_URL={pg_url}\n")
new_lines.append(f"POSTGRES_DATABASE_URL={pg_url}\n")
new_lines.append("SQLITE_DATABASE_URL_BACKUP=sqlite:///./archon.db\n")

with open(env_file, "w", encoding="utf-8") as f:
    f.writelines(new_lines)

print("Updated backend/.env with active PostgreSQL DATABASE_URL!")

# 3. Test loading settings
sys.path.insert(0, str(backend_dir))
from app.config import get_settings
get_settings.cache_clear()
settings = get_settings()

assert settings.database_url.startswith("postgresql+psycopg://"), f"Settings loaded wrong URL: {settings.database_url}"
from app.services.documentation_store import DocumentationStore
store = DocumentationStore(settings.database_url)
assert store.dialect == "postgresql", f"Store dialect is {store.dialect}, expected postgresql"

with store._connect() as conn:
    row = conn.execute("SELECT current_database(), current_user, 1 AS ok").fetchone()
    assert row["ok"] == 1
    print(f"Connection verification successful: connected to DB '{row['current_database']}' as user '{row['current_user']}'")
    print(f"Active DocumentationStore dialect: {store.dialect}")
