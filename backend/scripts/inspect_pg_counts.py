import os
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services.db.postgres_adapter import PostgresAdapter
from app.config import get_settings

url = get_settings().postgres_database_url or os.environ.get("POSTGRES_DATABASE_URL")
adapter = PostgresAdapter(url)

print("Connected via PostgresAdapter!")
with adapter.connect_context() as conn:
    for t in [
        "repository_analyses",
        "analysis_snapshots",
        "repository_snapshots",
        "documentation",
        "source_analysis_cache",
        "synthesis_passes",
    ]:
        row = conn.execute(f"SELECT count(*) as cnt FROM {t}").fetchone()
        print(f"{t}: {row['cnt']} rows")
