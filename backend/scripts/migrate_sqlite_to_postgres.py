from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import sqlite3
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import psycopg
from psycopg.rows import dict_row
from app.config import get_settings
from app.services.db.postgres_adapter import _parse_pg_url


def _get_pg_conn_params() -> dict:
    url = get_settings().postgres_database_url or os.environ.get("POSTGRES_DATABASE_URL")
    if not url:
        raise ValueError("POSTGRES_DATABASE_URL is not set.")
    return _parse_pg_url(url)


def migrate():
    start_time = time.time()
    db_root = Path("d:/ARCHON_CP/archon.db")
    db_backend = Path("d:/ARCHON_CP/backend/archon.db")

    if not db_root.exists():
        raise FileNotFoundError(f"Primary SQLite database not found at {db_root}")

    print("================================================================")
    print("      ARCHON SQLite -> PostgreSQL Data Migration Engine         ")
    print("================================================================")
    print(f"Primary SQLite source:   {db_root} ({db_root.stat().st_size:,} bytes)")
    print(f"Secondary SQLite source: {db_backend} ({db_backend.stat().st_size:,} bytes)")

    pg_params = _get_pg_conn_params()
    print(f"Target PostgreSQL:       {pg_params.get('host')}:{pg_params.get('port')}/{pg_params.get('dbname')} (user: {pg_params.get('user')})")
    print("----------------------------------------------------------------")

    pg_conn = psycopg.connect(**pg_params, row_factory=dict_row)
    pg_conn.autocommit = False

    conn_root = sqlite3.connect(str(db_root))
    conn_root.row_factory = sqlite3.Row

    conn_back = sqlite3.connect(str(db_backend)) if db_backend.exists() else None
    if conn_back:
        conn_back.row_factory = sqlite3.Row

    migration_stats = {}

    try:
        # 1. repository_analyses
        print("\n[1/6] Migrating repository_analyses...")
        sql_analyses = """
        INSERT INTO repository_analyses (repository_id, metadata_json, updated_at)
        VALUES (%s, %s, %s)
        ON CONFLICT (repository_id) DO UPDATE SET
            metadata_json = EXCLUDED.metadata_json,
            updated_at = EXCLUDED.updated_at
        """
        sql_analyses_secondary = """
        INSERT INTO repository_analyses (repository_id, metadata_json, updated_at)
        VALUES (%s, %s, %s)
        ON CONFLICT (repository_id) DO UPDATE SET
            metadata_json = EXCLUDED.metadata_json,
            updated_at = EXCLUDED.updated_at
        WHERE EXCLUDED.updated_at > repository_analyses.updated_at
        """
        rows_root = conn_root.execute("SELECT repository_id, metadata_json, updated_at FROM repository_analyses").fetchall()
        for r in rows_root:
            pg_conn.execute(sql_analyses, (r["repository_id"], r["metadata_json"], r["updated_at"]))
        
        if conn_back:
            rows_back = conn_back.execute("SELECT repository_id, metadata_json, updated_at FROM repository_analyses").fetchall()
            for r in rows_back:
                pg_conn.execute(sql_analyses_secondary, (r["repository_id"], r["metadata_json"], r["updated_at"]))
        
        pg_conn.commit()
        cnt = pg_conn.execute("SELECT count(*) as c FROM repository_analyses").fetchone()["c"]
        print(f"      repository_analyses migrated. Total in PG: {cnt} rows")
        migration_stats["repository_analyses"] = cnt

        # 2. analysis_snapshots (Streamed row-by-row to protect memory against 466 MB payloads)
        print("\n[2/6] Migrating analysis_snapshots (streaming large JSON payloads)...")
        sql_snapshots = """
        INSERT INTO analysis_snapshots (snapshot_id, repository_id, fingerprint, metadata_json, source_files_json, created_at)
        VALUES (%s, %s, %s, %s, %s, %s)
        ON CONFLICT (snapshot_id) DO UPDATE SET
            repository_id = EXCLUDED.repository_id,
            fingerprint = EXCLUDED.fingerprint,
            metadata_json = EXCLUDED.metadata_json,
            source_files_json = EXCLUDED.source_files_json,
            created_at = EXCLUDED.created_at
        """
        sql_snapshots_noop = """
        INSERT INTO analysis_snapshots (snapshot_id, repository_id, fingerprint, metadata_json, source_files_json, created_at)
        VALUES (%s, %s, %s, %s, %s, %s)
        ON CONFLICT (snapshot_id) DO NOTHING
        """
        cur_sqlite = conn_root.cursor()
        cur_sqlite.execute("SELECT snapshot_id, repository_id, fingerprint, metadata_json, source_files_json, created_at FROM analysis_snapshots")
        root_snap_count = 0
        while True:
            batch = cur_sqlite.fetchmany(1)
            if not batch:
                break
            r = batch[0]
            pg_conn.execute(sql_snapshots, (r["snapshot_id"], r["repository_id"], r["fingerprint"], r["metadata_json"], r["source_files_json"], r["created_at"]))
            root_snap_count += 1
            if root_snap_count % 5 == 0:
                pg_conn.commit()
                print(f"      ...streamed {root_snap_count} snapshots from Root DB")
        pg_conn.commit()

        if conn_back:
            cur_sqlite_b = conn_back.cursor()
            cur_sqlite_b.execute("SELECT snapshot_id, repository_id, fingerprint, metadata_json, source_files_json, created_at FROM analysis_snapshots")
            back_snap_count = 0
            while True:
                batch = cur_sqlite_b.fetchmany(1)
                if not batch:
                    break
                r = batch[0]
                pg_conn.execute(sql_snapshots_noop, (r["snapshot_id"], r["repository_id"], r["fingerprint"], r["metadata_json"], r["source_files_json"], r["created_at"]))
                back_snap_count += 1
            pg_conn.commit()

        cnt = pg_conn.execute("SELECT count(*) as c FROM analysis_snapshots").fetchone()["c"]
        print(f"      analysis_snapshots migrated. Total in PG: {cnt} rows")
        migration_stats["analysis_snapshots"] = cnt

        # 3. repository_snapshots (Legacy snapshots)
        print("\n[3/6] Migrating repository_snapshots (legacy store)...")
        sql_legacy = """
        INSERT INTO repository_snapshots (repository_id, fingerprint, metadata_json, source_files_json, created_at)
        VALUES (%s, %s, %s, %s, %s)
        ON CONFLICT (repository_id, fingerprint) DO UPDATE SET
            metadata_json = EXCLUDED.metadata_json,
            source_files_json = EXCLUDED.source_files_json,
            created_at = EXCLUDED.created_at
        """
        sql_legacy_noop = """
        INSERT INTO repository_snapshots (repository_id, fingerprint, metadata_json, source_files_json, created_at)
        VALUES (%s, %s, %s, %s, %s)
        ON CONFLICT (repository_id, fingerprint) DO NOTHING
        """
        cur_sqlite = conn_root.cursor()
        cur_sqlite.execute("SELECT repository_id, fingerprint, metadata_json, source_files_json, created_at FROM repository_snapshots")
        while True:
            batch = cur_sqlite.fetchmany(1)
            if not batch:
                break
            r = batch[0]
            pg_conn.execute(sql_legacy, (r["repository_id"], r["fingerprint"], r["metadata_json"], r["source_files_json"], r["created_at"]))
        pg_conn.commit()

        if conn_back:
            cur_sqlite_b = conn_back.cursor()
            cur_sqlite_b.execute("SELECT repository_id, fingerprint, metadata_json, source_files_json, created_at FROM repository_snapshots")
            while True:
                batch = cur_sqlite_b.fetchmany(1)
                if not batch:
                    break
                r = batch[0]
                pg_conn.execute(sql_legacy_noop, (r["repository_id"], r["fingerprint"], r["metadata_json"], r["source_files_json"], r["created_at"]))
            pg_conn.commit()

        cnt = pg_conn.execute("SELECT count(*) as c FROM repository_snapshots").fetchone()["c"]
        print(f"      repository_snapshots migrated. Total in PG: {cnt} rows")
        migration_stats["repository_snapshots"] = cnt

        # 4. documentation
        print("\n[4/6] Migrating documentation records...")
        sql_doc = """
        INSERT INTO documentation
        (id, repository_id, status, documents_json, wiki_json, error, fingerprint, validation_json, snapshot_id, source_fingerprint, created_at, updated_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        ON CONFLICT (id) DO UPDATE SET
            repository_id = EXCLUDED.repository_id,
            status = EXCLUDED.status,
            documents_json = EXCLUDED.documents_json,
            wiki_json = EXCLUDED.wiki_json,
            error = EXCLUDED.error,
            fingerprint = EXCLUDED.fingerprint,
            validation_json = EXCLUDED.validation_json,
            snapshot_id = EXCLUDED.snapshot_id,
            source_fingerprint = EXCLUDED.source_fingerprint,
            created_at = EXCLUDED.created_at,
            updated_at = EXCLUDED.updated_at
        """
        sql_doc_noop = """
        INSERT INTO documentation
        (id, repository_id, status, documents_json, wiki_json, error, fingerprint, validation_json, snapshot_id, source_fingerprint, created_at, updated_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        ON CONFLICT (id) DO NOTHING
        """
        rows_doc = conn_root.execute("SELECT * FROM documentation").fetchall()
        for r in rows_doc:
            pg_conn.execute(
                sql_doc,
                (
                    r["id"],
                    r["repository_id"],
                    r["status"],
                    r["documents_json"],
                    r["wiki_json"],
                    r["error"],
                    r["fingerprint"],
                    r["validation_json"],
                    r["snapshot_id"],
                    r["source_fingerprint"],
                    r["created_at"],
                    r["updated_at"],
                ),
            )
        pg_conn.commit()

        if conn_back:
            rows_doc_b = conn_back.execute("SELECT * FROM documentation").fetchall()
            for r in rows_doc_b:
                pg_conn.execute(
                    sql_doc_noop,
                    (
                        r["id"],
                        r["repository_id"],
                        r["status"],
                        r["documents_json"],
                        r["wiki_json"],
                        r["error"],
                        r["fingerprint"],
                        r["validation_json"],
                        r["snapshot_id"],
                        r["source_fingerprint"],
                        r["created_at"],
                        r["updated_at"],
                    ),
                )
            pg_conn.commit()

        cnt = pg_conn.execute("SELECT count(*) as c FROM documentation").fetchone()["c"]
        print(f"      documentation migrated. Total in PG: {cnt} rows")
        migration_stats["documentation"] = cnt

        # 5. source_analysis_cache (Batch migration)
        print("\n[5/6] Migrating source_analysis_cache...")
        sql_cache = """
        INSERT INTO source_analysis_cache (cache_key, parser_version, result_json, updated_at)
        VALUES (%s, %s, %s, %s)
        ON CONFLICT (cache_key) DO UPDATE SET
            parser_version = EXCLUDED.parser_version,
            result_json = EXCLUDED.result_json,
            updated_at = EXCLUDED.updated_at
        """
        sql_cache_noop = """
        INSERT INTO source_analysis_cache (cache_key, parser_version, result_json, updated_at)
        VALUES (%s, %s, %s, %s)
        ON CONFLICT (cache_key) DO NOTHING
        """
        cur_sqlite = conn_root.cursor()
        cur_sqlite.execute("SELECT cache_key, parser_version, result_json, updated_at FROM source_analysis_cache")
        cache_count = 0
        while True:
            batch = cur_sqlite.fetchmany(500)
            if not batch:
                break
            for r in batch:
                pg_conn.execute(sql_cache, (r["cache_key"], r["parser_version"], r["result_json"], r["updated_at"]))
            pg_conn.commit()
            cache_count += len(batch)
            print(f"      ...migrated {cache_count} cache entries from Root DB")

        if conn_back:
            cur_sqlite_b = conn_back.cursor()
            cur_sqlite_b.execute("SELECT cache_key, parser_version, result_json, updated_at FROM source_analysis_cache")
            reconciled_count = 0
            while True:
                batch = cur_sqlite_b.fetchmany(500)
                if not batch:
                    break
                for r in batch:
                    pg_conn.execute(sql_cache_noop, (r["cache_key"], r["parser_version"], r["result_json"], r["updated_at"]))
                pg_conn.commit()
                reconciled_count += len(batch)
            print(f"      ...reconciled {reconciled_count} cache entries from Backend DB")

        cnt = pg_conn.execute("SELECT count(*) as c FROM source_analysis_cache").fetchone()["c"]
        print(f"      source_analysis_cache migrated. Total in PG: {cnt} rows")
        migration_stats["source_analysis_cache"] = cnt

        # 6. synthesis_passes
        print("\n[6/6] Migrating synthesis_passes...")
        sql_passes = """
        INSERT INTO synthesis_passes (repository_id, fingerprint, pass_number, result_json, updated_at)
        VALUES (%s, %s, %s, %s, %s)
        ON CONFLICT (repository_id, fingerprint, pass_number) DO UPDATE SET
            result_json = EXCLUDED.result_json,
            updated_at = EXCLUDED.updated_at
        """
        rows_passes = conn_root.execute("SELECT * FROM synthesis_passes").fetchall()
        for r in rows_passes:
            pg_conn.execute(sql_passes, (r["repository_id"], r["fingerprint"], r["pass_number"], r["result_json"], r["updated_at"]))
        pg_conn.commit()
        cnt = pg_conn.execute("SELECT count(*) as c FROM synthesis_passes").fetchone()["c"]
        print(f"      synthesis_passes migrated. Total in PG: {cnt} rows")
        migration_stats["synthesis_passes"] = cnt

        # Integrity Validation Check
        print("\n----------------------------------------------------------------")
        print("          Executing Deep Data-Integrity Verification            ")
        print("----------------------------------------------------------------")
        
        # Verify SHA-256 of largest snapshots between SQLite and Postgres
        print("Checking payload integrity on largest snapshots...")
        large_snaps = conn_root.execute(
            "SELECT snapshot_id, repository_id, length(source_files_json) as len FROM analysis_snapshots ORDER BY len DESC LIMIT 3"
        ).fetchall()
        
        for snap in large_snaps:
            sid = snap["snapshot_id"]
            row_sqlite = conn_root.execute("SELECT source_files_json FROM analysis_snapshots WHERE snapshot_id = ?", (sid,)).fetchone()
            row_pg = pg_conn.execute("SELECT source_files_json FROM analysis_snapshots WHERE snapshot_id = %s", (sid,)).fetchone()
            
            sha_sqlite = hashlib.sha256(row_sqlite["source_files_json"].encode("utf-8")).hexdigest()
            sha_pg = hashlib.sha256(row_pg["source_files_json"].encode("utf-8")).hexdigest()
            
            assert sha_sqlite == sha_pg, f"Checksum mismatch on snapshot {sid}!"
            print(f"  [OK] Snapshot {sid[:8]} ({snap['repository_id']}): {snap['len']:,} bytes verified (SHA256: {sha_sqlite[:12]}...)")

        # Verify documentation documents_json integrity
        print("Checking documentation payload integrity...")
        doc_rows = conn_root.execute("SELECT id, documents_json FROM documentation LIMIT 5").fetchall()
        for d in doc_rows:
            did = d["id"]
            pg_d = pg_conn.execute("SELECT documents_json FROM documentation WHERE id = %s", (did,)).fetchone()
            doc_sqlite = json.loads(d["documents_json"])
            doc_pg = json.loads(pg_d["documents_json"])
            assert doc_sqlite.keys() == doc_pg.keys(), f"Doc keys mismatch on doc {did}"
            print(f"  [OK] Documentation {did[:8]}: {len(doc_pg)} documents verified")

        elapsed = time.time() - start_time
        print("\n================================================================")
        print(f"  Data Migration & Integrity Verification COMPLETED in {elapsed:.2f}s ")
        print("================================================================")
        for tbl, c in migration_stats.items():
            print(f"  - {tbl}: {c:,} total rows in PostgreSQL")

    except Exception as e:
        pg_conn.rollback()
        print(f"\n[ERROR] Migration failed: {e}")
        raise
    finally:
        conn_root.close()
        if conn_back:
            conn_back.close()
        pg_conn.close()


if __name__ == "__main__":
    migrate()
