# ARCHON — PostgreSQL Connection & Backend Architecture Audit

> **Audit Date:** November 24, 2026  
> **Status:** Completed (Inspection Phase)  
> **Target Environment:** Local PostgreSQL 17 (Docker container `archon-postgres`) on port 5433  
> **Application Scope:** ARCHON Backend (`backend/app`)

---

## Executive Summary

ARCHON currently utilizes a direct **SQLite** storage implementation managed entirely through Python's standard library `sqlite3` inside [backend/app/services/documentation_store.py](file:///d:/ARCHON_CP/backend/app/services/documentation_store.py). There is **no ORM** (no SQLAlchemy models) and **no migration framework** (no Alembic) currently in place; tables and columns are created and altered using raw SQL inside the `DocumentationStore._initialize()` method.

The existing active SQLite database file at `d:\ARCHON_CP\archon.db` is **~466 MB** across 6 tables, primarily due to `analysis_snapshots` and `repository_snapshots` storing complete repository source trees in serialized JSON (`source_files_json`).

The local Dockerized PostgreSQL service is active and listening on `127.0.0.1:5433`. Connecting ARCHON to this PostgreSQL instance requires:
1. Installing the modern PostgreSQL DB-API driver (`psycopg 3`).
2. Abstracting `DocumentationStore` to support PostgreSQL dialect queries (replacing SQLite-specific `INSERT OR REPLACE` with `ON CONFLICT DO UPDATE`, changing parameter placeholders from `?` to `%s`, and adjusting pagination syntax).
3. Updating the connection URL and configuration while ensuring special characters in credentials are properly percent-encoded.
4. Providing a batched data migration script to transfer existing SQLite snapshots safely without memory exhaustion.

---

## 1. Existing Database Architecture

### Persistence Layer Overview
```
FastAPI Route Layer (repository.py, documentation.py, workspace.py)
                           │
                           ▼
           app.services.documentation_store.DocumentationStore
                           │
            Direct SQL Execution (sqlite3.Row)
                           │
                           ▼
          archon.db (SQLite database file)
```

- **Database Access Pattern:** All database operations are centralized in `DocumentationStore` in [backend/app/services/documentation_store.py](file:///d:/ARCHON_CP/backend/app/services/documentation_store.py).
- **Module-Level Instances:** Routes instantiate `DocumentationStore` at import time:
  - `app/routes/repository.py`: `_analysis_store = DocumentationStore(get_settings().database_url)`
  - `app/routes/documentation.py`: `store = DocumentationStore(settings.database_url)`
  - `app/routes/workspace.py`: `store = DocumentationStore(get_settings().database_url)`
  - Direct connection access in `app/routes/repository.py` lines 272–276 via `_analysis_store._connect()`.
- **Enforced Scheme Limitation:** `DocumentationStore.__init__` calls `_database_path()`, which contains a hard assertion:
  ```python
  if not database_url.startswith("sqlite:///"):
      raise ValueError("ARCHON documentation storage requires a SQLite DATABASE_URL.")
  ```
  Passing a PostgreSQL connection string currently triggers a startup `ValueError`.

---

## 2. SQLite Database Path & Physical Inspection

### Physical Database Files
Two SQLite database files were discovered in the workspace:
1. **Primary Active Database:** `d:\ARCHON_CP\archon.db`
   - **Size:** ~466.4 MB (466,423,808 bytes)
   - **Last Modified:** November 23, 2026, 21:30
   - **Reason for Size:** Full source trees for 20 repository snapshots are serialized as JSON in `source_files_json`.
2. **Secondary/Local Database:** `d:\ARCHON_CP\backend\archon.db`
   - **Size:** ~26.1 MB (26,091,520 bytes)
   - **Last Modified:** November 23, 2026, 19:02

### Resolution Precedence in Code
`_database_path()` resolves relative URLs (`sqlite:///./archon.db`) with this precedence:
1. `root_dir / "archon.db"` (`d:\ARCHON_CP\archon.db`) — **Selected if it exists**.
2. `backend_dir / "archon.db"` (`d:\ARCHON_CP\backend\archon.db`).

The active working database for the running application is `d:\ARCHON_CP\archon.db`.

---

## 3. ORM, Schemas, and Migration Method

- **ORM Status:** **None**. `backend/app/models/` contains only an empty `.gitkeep`. Domain models and transfer schemas are defined with Pydantic in `app/schemas/`.
- **Data Serialization:** Complex objects (AST symbols, execution graphs, architecture layers, source file maps, Markdown outputs) are stored as JSON strings in `TEXT` columns using `json.dumps()` and parsed with `json.loads()`.
- **Migration System:** **Ad-hoc runtime SQL**. In `DocumentationStore._initialize()`:
  - `CREATE TABLE IF NOT EXISTS` is executed on startup.
  - Runtime reflection: queries `PRAGMA table_info(documentation)` to discover missing columns (`wiki_json`, `fingerprint`, `validation_json`, `snapshot_id`, `source_fingerprint`) and runs `ALTER TABLE documentation ADD COLUMN ...`.
  - Data backfill logic automatically populates `analysis_snapshots` from legacy `repository_snapshots` when `analysis_snapshots` is empty.
  - **No Alembic or versioned migration table** currently exists.

---

## 4. Tables, Schemas, and Relationships

The database schema comprises **6 tables** and **2 secondary indexes**:

| Table Name | Primary Key | Row Count (Root DB) | Description & Key Columns |
|---|---|:---:|---|
| `repository_analyses` | `repository_id` | 7 | Summary metadata of analyzed repositories (`metadata_json`, `updated_at`). |
| `analysis_snapshots` | `snapshot_id` | 20 | Versioned snapshots for repository exploration. Stores `fingerprint`, `metadata_json`, `source_files_json` (entire codebase), `created_at`. Indexed on `(repository_id, created_at DESC)`. |
| `repository_snapshots` | `(repository_id, fingerprint)` | 6 | Legacy snapshot store kept for backward compatibility (`source_files_json`, `metadata_json`). |
| `documentation` | `id` | 20 | Generated documentation records (`documents_json`, `wiki_json`, `validation_json`, `status`, `snapshot_id`, `source_fingerprint`). |
| `source_analysis_cache` | `cache_key` | 3,000 | AST parsing and symbol cache per file (`parser_version`, `result_json`, `updated_at`). Automatically pruned to keep 3,000 recent items. |
| `synthesis_passes` | `(repository_id, fingerprint, pass_number)` | 0 | Intermediate multi-pass synthesis results (`result_json`, `updated_at`). |

### Relationships & Integrity
- **Logical Foreign Keys:**
  - `documentation.snapshot_id` ➔ `analysis_snapshots.snapshot_id`
  - `documentation.repository_id` ➔ `repository_analyses.repository_id`
  - `analysis_snapshots.repository_id` ➔ `repository_analyses.repository_id`
- **Referential Enforcement:** Currently **soft / application-level**. SQLite foreign keys are not explicitly constrained via DDL foreign key clauses.

---

## 5. SQLite-Specific Queries & Incompatibilities with PostgreSQL

The following SQL patterns in `documentation_store.py` will fail or require syntax adaptation in PostgreSQL:

1. **`INSERT OR REPLACE INTO`**
   - *Locations:* `save_analysis()`, `save_source_analysis_cache()`, `save()`, `save_pass()`.
   - *PostgreSQL Equivalent:* `INSERT INTO ... VALUES (...) ON CONFLICT (id) DO UPDATE SET ...`
2. **Parameter Placeholders (`?`)**
   - *Locations:* All prepared statements throughout `DocumentationStore`.
   - *PostgreSQL Equivalent:* `%s` in `psycopg` (or named params).
3. **PRAGMA Schema Inspection (`PRAGMA table_info`)**
   - *Locations:* `_initialize()` lines 133–145.
   - *PostgreSQL Equivalent:* Query `information_schema.columns` or run declarative DDL with `ADD COLUMN IF NOT EXISTS`.
4. **Negative Limit for Offsets (`LIMIT -1 OFFSET 3000`)**
   - *Locations:* `save_source_analysis_cache()` lines 421–422.
   - *PostgreSQL Equivalent:* `OFFSET 3000` without `LIMIT` (or `LIMIT ALL OFFSET 3000`). `LIMIT -1` causes a syntax error in PostgreSQL.
5. **JSON Storage & Types**
   - In SQLite, all JSON is stored as `TEXT`.
   - In PostgreSQL, columns can initially remain `TEXT` for zero-friction drop-in compatibility, or transitioned to `JSONB` for native indexing.

---

## 6. Dependency Audit

Current status in Python environment (`backend\.venv`, Python 3.11):

| Package | Status | Required for Target |
|---|:---:|---|
| `psycopg` (v3) | **NOT INSTALLED** | **Yes** (modern driver for `postgresql+psycopg://`) |
| `psycopg-binary` / `cffi` | **NOT INSTALLED** | **Yes** (pre-built binary for Windows without C toolchain) |
| `SQLAlchemy` | **NOT INSTALLED** | Optional (only if adopting full ORM) |
| `Alembic` | **NOT INSTALLED** | Optional (recommended for formal versioned migrations) |

### Recommendation
To align with the project's lightweight, high-performance architecture:
- Install **`psycopg[binary]>=3.2,<4`**.
- Adopting full SQLAlchemy ORM is unnecessary overhead for this stage because ARCHON already has well-tested query patterns and Pydantic validation schemas. An abstract database adapter in `DocumentationStore` providing dual-engine support (SQLite & PostgreSQL) is the cleanest, lowest-risk approach.

---

## 7. Configuration & Connection Audit

### Target Connection Details
- **Docker Compose Service:** `archon-postgres` (PostgreSQL 17)
- **Container Host Port:** `127.0.0.1:5433` (mapped from internal `5432`)
- **Database:** `archon`
- **Username:** `archon`
- **Password:** Configured in `compose.yaml` (contains special character `@`).
- **Target URL Format:** `postgresql+psycopg://archon:<ENCODED_PASSWORD>@127.0.0.1:5433/archon`

### Key Configuration Findings
1. **Network Binding:**
   - In `compose.yaml`, the port mapping is `127.0.0.1:5433:5432`.
   - Network testing confirms `127.0.0.1:5433` connects successfully (`TcpTestSucceeded: True`), while `::1:5433` (IPv6 loopback) is refused.
   - **Recommendation:** Use `127.0.0.1` explicitly rather than `localhost` in the connection string to avoid IPv6 resolution delays or connection errors on Windows.
2. **Password URL Encoding:**
   - Because the password in `compose.yaml` contains an `@` symbol, it **must** be percent-encoded as `%40` in connection URLs. Without this, connection string parsers mistake the `@` for the userinfo/host delimiter.
3. **Current `.env` State:**
   - `backend/.env` currently contains both SQLite and PostgreSQL URL entries.
   - Because `DocumentationStore` strictly validates `sqlite:///`, active startup with a PostgreSQL URL currently raises `ValueError`.

---

## 8. Migration Risks & Mitigation Strategies

| Risk | Impact | Mitigation Strategy |
|---|---|---|
| **Large Payload Memory Spike (~466 MB SQLite file)** | OOM crash during full snapshot migration. | Stream rows using cursor chunking/batching (e.g., 2–5 snapshots per batch) rather than `fetchall()`. |
| **Dual Database Files** | Migrating stale data from `backend/archon.db` instead of `archon.db`. | Explicitly target `d:\ARCHON_CP\archon.db` in the migration script with verification of record counts. |
| **Syntax Incompatibilities** | Runtime 500 errors on first write (`INSERT OR REPLACE`, `LIMIT -1`). | Implement a query dialect translator or separate PostgreSQL backend class in `DocumentationStore` with comprehensive unit tests. |
| **Connection Interruption / Docker Restart** | Backend failure if Docker container is temporarily stopped. | Implement resilient connection pooling with automatic retry and a diagnostic health check endpoint (`/api/health/db`). |

---

## 9. Recommended Phased Implementation Sequence

```
Phase 1: Driver Installation
  ├── Add `psycopg[binary]>=3.2,<4` to `requirements.txt`
  └── Verify standalone connection to PostgreSQL 17 on 127.0.0.1:5433

Phase 2: Database Store Refactoring
  ├── Refactor `DocumentationStore` to support both SQLite and PostgreSQL engines
  ├── Implement PostgreSQL dialect queries (`ON CONFLICT`, `%s`, `OFFSET`)
  └── Auto-create PostgreSQL tables and indexes on connection

Phase 3: Data Migration Utility
  ├── Create standalone script `backend/scripts/migrate_sqlite_to_postgres.py`
  ├── Copy records from `d:\ARCHON_CP\archon.db` to PostgreSQL with row-count validation
  └── Verify integrity of `analysis_snapshots` and `documentation`

Phase 4: Configuration & Verification
  ├── Update `backend/.env` to point to PostgreSQL
  ├── Restart FastAPI backend and verify `/api/workspace/summary`
  └── Execute end-to-end repository snapshot & documentation retrieval
```
