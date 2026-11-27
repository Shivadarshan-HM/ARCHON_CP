"""Take a full PostgreSQL database backup before Phase 3 migrations."""
import os
import subprocess
import time
from datetime import datetime
from pathlib import Path

PG_DUMP_EXE = r"C:\Program Files\PostgreSQL\18\bin\pg_dump.exe"
HOST = "127.0.0.1"
PORT = 5433
USER = "archon"
PASSWORD = os.environ.get("PGPASSWORD", "")
DB_NAME = "archon"
BACKUP_DIR = Path("d:/ARCHON_CP/backups")

def main():
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    backup_file = BACKUP_DIR / f"pre_phase3_backup_{timestamp}.sql"
    
    print(f"Creating pre-Phase 3 backup for '{DB_NAME}' -> {backup_file.name}...")
    start_time = time.time()
    
    env = os.environ.copy()
    env["PGPASSWORD"] = PASSWORD
    
    cmd = [
        PG_DUMP_EXE,
        "-h", HOST,
        "-p", str(PORT),
        "-U", USER,
        "-d", DB_NAME,
        "-F", "p",  # plain text SQL
        "-f", str(backup_file)
    ]
    
    proc = subprocess.run(cmd, env=env, capture_output=True, text=True)
    elapsed = time.time() - start_time
    
    if proc.returncode != 0:
        print(f"FAILED to create backup (code {proc.returncode}):")
        print(proc.stderr)
        return False
        
    size_mb = backup_file.stat().st_size / (1024 * 1024)
    print(f"SUCCESS: Backup created in {elapsed:.2f} seconds.")
    print(f"File: {backup_file.resolve()} ({size_mb:.2f} MB)")
    return True

if __name__ == "__main__":
    main()
