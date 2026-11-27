# ARCHON — SQLite Database Comparison & Dual-Source Reconciliation

> **Date:** November 24, 2026  
> **Source Databases Analyzed:**  
> - **Root DB:** `D:\ARCHON_CP\archon.db` (~466.4 MB)  
> - **Backend DB:** `D:\ARCHON_CP\backend\archon.db` (~26.1 MB)

---

## 1. Executive Summary

A comprehensive, byte-level and table-by-table audit was performed on both SQLite databases in the repository. Both databases share the exact same 6-table schema structure without any column discrepancies. 

The investigation confirms that **`D:\ARCHON_CP\archon.db` is the primary and most up-to-date database**, reflecting recent repository analysis activity (including `MedSync` and `oppia` repositories, and all 20 historical snapshots). The secondary database `D:\ARCHON_CP\backend\archon.db` represents an earlier point-in-time state (frozen as of November 23, 2026, 13:10 UTC). However, `backend\archon.db` does contain 230 unique AST cache records in `source_analysis_cache` that were pruned or evicted from the root database's 3,000-row LRU window.

A **union-based, non-destructive migration strategy** will capture 100% of the active data from the root database while backfilling any unique historical cache entries from the backend database.

---

## 2. Table-by-Table Schema & Row Count Comparison

| Table Name | Root Columns | Backend Columns | Root Rows | Backend Rows | Reconciliation Status |
|---|---|---|:---:|:---:|---|
| `repository_analyses` | 3 cols | 3 cols (Identical) | **7** | 5 | Root is superset (+2 repositories: `oppia`, `MedSync`). |
| `analysis_snapshots` | 6 cols | 6 cols (Identical) | **20** | 10 | Root is superset (Backend’s 10 snapshots are an exact subset). |
| `repository_snapshots` | 5 cols | 5 cols (Identical) | **6** | 6 | Identical keys and byte-for-byte matching payloads. |
| `documentation` | 12 cols | 12 cols (Identical) | **20** | 20 | All 20 document IDs and timestamps match identically. |
| `source_analysis_cache` | 4 cols | 4 cols (Identical) | **3,000** | 234 | 4 keys in common; Root has 2,996 unique keys; Backend has 230 unique keys. |
| `synthesis_passes` | 5 cols | 5 cols (Identical) | **0** | 0 | Both empty. |

---

## 3. Detailed Data Entity Inspection

### 3.1. `repository_analyses`
- **Root Repositories (7):**
  1. `dipanaditya0022-byte/CodeTwin-Project`
  2. `psf/requests`
  3. `Shivadarshan-HM/impoo-digital-studio`
  4. `Shivadarshan-HM/Ai-resume-skill-gap-analyzer`
  5. `Shiva-Ganesh-Varikuppala/MedSync` *(Root only)*
  6. `Shivadarshan-HM/oppia` *(Root only)*
  7. `owner/repo` *(Root updated later: 15:13:41 UTC vs Backend: 13:10:10 UTC)*
- **Backend Repositories (5):**
  Contains items 1 through 4 and 7 above. None are unique to Backend.

### 3.2. `analysis_snapshots`
- **Root Snapshots (20 total):**
  - Includes recent large snapshots:
    - `ca126790-...` (`Shivadarshan-HM/oppia`, source files size: ~21.7 MB, 2026-11-23 15:59:53 UTC).
    - `0c3525f3-...` (`Shiva-Ganesh-Varikuppala/MedSync`, source files size: ~857 KB, 2026-11-23 14:53:16 UTC).
    - 8 recent snapshot iterations for `owner/repo` created on 2026-11-23 between 13:36 and 15:13 UTC.
  - Includes all 10 snapshots present in Backend.
- **Backend Snapshots (10 total):**
  - Every snapshot ID in Backend exists in Root with identical fingerprints and identical source code payloads.

### 3.3. `repository_snapshots` (Legacy Snapshot Store)
- Contains 6 historical records in both databases:
  - 5 snapshots for `owner/repo` (dated Nov 14, 2026).
  - 1 snapshot for `dipanaditya0022-byte/CodeTwin-Project` (dated Nov 23, 2026 12:31:21 UTC).
- Payload lengths and timestamps match across both databases.

### 3.4. `documentation`
- Exactly 20 documentation generation runs exist in both databases.
- Identical Primary Keys (`id`), `repository_id`, `created_at`, and `updated_at` timestamps across all 20 records.
- Neither database contains distinct or orphaned documentation records.

### 3.5. `source_analysis_cache`
- SQLite cache table storing AST parsed symbols per file hash.
- Capped at 3,000 rows by `DocumentationStore.save_source_analysis_cache()`.
- Root contains 3,000 entries (updated up to Nov 23, 2026 15:16:55 UTC).
- Backend contains 234 entries (updated up to Nov 23, 2026 13:10:10 UTC).
- **Disjoint keys:** 230 cache keys exist only in the Backend database (likely evicted from Root as newer runs pushed the total count over 3,000).

---

## 4. Root Cause of Dual Database Existence

In [backend/app/services/documentation_store.py](file:///d:/ARCHON_CP/backend/app/services/documentation_store.py), `_database_path()` resolves relative database URLs (`sqlite:///./archon.db`):

```python
if (root_dir / p.name).exists():
    return str((root_dir / p.name).resolve())
elif (backend_dir / p.name).exists():
    return str((backend_dir / p.name).resolve())
```

When tests or commands were run with working directory `D:\ARCHON_CP\backend` before `D:\ARCHON_CP\archon.db` existed, SQLite created `backend\archon.db`. Once `D:\ARCHON_CP\archon.db` was created at the repository root, all subsequent runs preferentially resolved to the root file. As a result, the backend file became an inactive snapshot of the database from November 23, 13:10 UTC.

---

## 5. Recommended Safe Migration Strategy

To guarantee **zero data loss** while preventing duplicates:

1. **Step 1 — Primary Ingestion:**
   Migrate all tables from `D:\ARCHON_CP\archon.db` into PostgreSQL. This brings over all 7 repositories, all 20 snapshots, all 6 legacy snapshots, all 20 documentation records, and 3,000 cache entries.
2. **Step 2 — Secondary Reconciliation:**
   Process `D:\ARCHON_CP\backend\archon.db` using idempotent upserts (`ON CONFLICT DO NOTHING` or `DO UPDATE SET updated_at = EXCLUDED.updated_at WHERE EXCLUDED.updated_at > table.updated_at`):
   - `repository_analyses`: Conflict resolution retains newer timestamp (Root).
   - `analysis_snapshots`: No unique rows; all 10 already exist.
   - `repository_snapshots`: No unique rows; all 6 already exist.
   - `documentation`: No unique rows; all 20 already exist.
   - `source_analysis_cache`: Inserts the 230 unique historical cache keys not present in Root.
3. **Step 3 — Post-Migration Verification:**
   Verify row counts in PostgreSQL match `count(Root ∪ Backend)` for all tables.
