# ARCHON — P0 SaaS Reliability Implementation Report

**Date:** 2026-12-01  
**Project:** `D:\ARCHON_CP`  
**Reference Audit:** [SAAS_READINESS_AUDIT.md](file:///d:/ARCHON_CP/docs/SAAS_READINESS_AUDIT.md)

---

## 1. Initial Problems

1. **Missing Rate Limiting (P0):** Expensive AI and GitHub endpoints (`POST /api/repository/analyze`, `POST /api/documentation/generate`, `POST /api/repository/{id}/ask`) had no throttling, allowing a single user or unauthenticated IP flood to exhaust Gemini API and GitHub API quotas.
2. **Synchronous Long-Running Requests (P0):** `analyze` and `generate` executed archive downloads, extraction, AST parsing, and multi-pass Gemini generation inline inside HTTP handlers, risking reverse-proxy timeouts and worker starvation.
3. **Unbounded In-Memory Cache & Archive RAM Usage (P0):** `repository.py` stored an unbounded `_analyses` dictionary indefinitely per worker process, and `GitHubService.download_archive` buffered up to `500 MB` archives directly in RAM before size checks.

---

## 2. Architecture Changes

### Rate Limiting (`backend/app/services/rate_limiter.py`)
- Implemented `RateLimiter` with atomic Redis Lua fixed-window enforcement (`RedisRateLimitBackend`) shared across backend instances, plus a bounded thread-safe in-memory fallback (`MemoryRateLimitBackend`) for isolated tests or temporary Redis unavailability.
- Added two composable FastAPI dependencies:
  - `enforce_ip_rate_limit(scope)` — runs prior to authentication to block unauthenticated/single-IP floods with HTTP `429` + `Retry-After`, while allowing normal unauthenticated calls to reach `get_current_user` (`401`).
  - `enforce_user_rate_limit(scope)` — enforces independent per-user (`user.id`) quotas (`X-RateLimit-Limit`, `X-RateLimit-Remaining`, `Retry-After`) after JWT verification.

### Durable Background Job Processing (`backend/app/services/job_queue.py`, `backend/app/worker.py`, `backend/app/routes/jobs.py`, `backend/app/services/repository_pipeline.py`)
- Extracted shared analysis and documentation pipelines into `repository_pipeline.py` (`run_repository_analysis_pipeline`, `run_documentation_pipeline`).
- Added PostgreSQL/SQLite `analysis_jobs` table (`user_id`-scoped, deduplication index on `(user_id, job_type, dedupe_key, status)`).
- Implemented `RedisJobQueue` (`RPUSH` / `BLPOP` on `archon:jobs:queue`) + standalone `JobWorker` (`python -m app.worker`):
  - Tracks `queued` -> `processing` -> `completed` / `failed`, with `progress` (`0–100`) and `stage`.
  - Deduplicates concurrent identical submissions for the same user (`deduplicated=True`).
  - Retries transient errors up to `JOB_MAX_ATTEMPTS` (default `3`), while failing immediately on permanent errors (`InvalidRepositoryUrlError`, `RepositoryNotFoundError`, `RepositoryTooLargeError`, unconfigured Gemini key).
  - Documentation retries reuse cached passes (`synthesis_passes`) and completed documentation fingerprints (`get_completed_by_fingerprint`) to avoid duplicate Gemini API calls.
  - Job ownership is strictly validated by `user_id` (`get_job(job_id, user_id)` returns `None` -> HTTP `404` across tenants).
- Updated frontend (`frontend/src/services/api.ts`, `frontend/src/types/api.ts`) so repository analysis and documentation generation submit to `/api/repository/analyze/jobs` and `/api/documentation/generate/jobs` and poll `GET /api/jobs/{job_id}` while preserving existing UI behavior.

### Memory & Archive Safety (`backend/app/services/bounded_cache.py`, `backend/app/services/github_service.py`, `backend/app/services/repository_analyzer.py`, `backend/app/services/documentation_synthesis.py`)
- Replaced unbounded `_analyses` dict in `backend/app/routes/repository.py` with `BoundedTTLCache` (thread-safe LRU eviction at `ANALYSIS_CACHE_MAX_ENTRIES=64` and expiration at `ANALYSIS_CACHE_TTL_SECONDS=900`).
- Added `GitHubService.download_archive_to_file(repository, destination)` using `httpx.stream` chunked writes to a temporary file, aborting and unlinking immediately if `Content-Length` or streamed byte count exceeds `max_archive_bytes`.
- Updated `safe_extract`, `analyze_repository`, `extract_source_snapshot`, and `archive_fingerprint` to stream directly from disk `Path` (preserving all existing `MAX_FILE_BYTES`, `MAX_TOTAL_UNCOMPRESSED_BYTES`, `MAX_FILES`, symlink, path-traversal, binary, and sensitive-file protections).
- Bounded concurrent extractions/parsing via `bounded_analysis_slot(max_concurrent=ANALYSIS_MAX_CONCURRENCY)` semaphore and ensured `TemporaryDirectory` cleanup on success, failure, and cancellation.

---

## 3. New Dependencies

| Package / Service | Purpose | Location |
|---|---|---|
| `redis>=5.0,<6` | Python Redis client for shared atomic rate limiting and durable job queue (`RPUSH`/`BLPOP`) | `backend/requirements.txt` |
| `redis:7-alpine` (`archon-redis`) | Shared Redis container for local/production queue and rate-limit state | `compose.yaml` |

---

## 4. Environment Variables Introduced

Added to `backend/app/config.py` and `backend/.env.example`:

- `REDIS_URL` (default: `redis://127.0.0.1:6379/0`)
- `RATE_LIMIT_ENABLED` (default: `true`)
- `RATE_LIMIT_WINDOW_SECONDS` (default: `60`)
- `RATE_LIMIT_ANALYZE_PER_USER` (default: `10`)
- `RATE_LIMIT_DOCUMENTATION_PER_USER` (default: `10`)
- `RATE_LIMIT_ASK_PER_USER` (default: `30`)
- `RATE_LIMIT_UNAUTHENTICATED_PER_IP` (default: `30`)
- `ANALYSIS_CACHE_MAX_ENTRIES` (default: `64`)
- `ANALYSIS_CACHE_TTL_SECONDS` (default: `900`)
- `ANALYSIS_MAX_CONCURRENCY` (default: `4`)
- `JOB_MAX_ATTEMPTS` (default: `3`)

---

## 5. Database Migrations (Idempotent)

Added automatically during `PostgresAdapter.initialize()` and `SQLiteAdapter.initialize()` (`analysis_jobs` table):

- `analysis_jobs(job_id PK, user_id, job_type, status, dedupe_key, payload_json, result_json, progress, stage, error, attempts, max_attempts, created_at, updated_at)`
- Indexes: `idx_analysis_jobs_user_recent(user_id, created_at DESC)` and `idx_analysis_jobs_dedupe(user_id, job_type, dedupe_key, status)`.
- Non-destructive (`CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`).

---

## 6. Redis Requirements & Worker Startup

- **Redis:** Redis 7+ reachable at `REDIS_URL` (`127.0.0.1:6379` via `compose.yaml`). Required in multi-instance production deployments for shared rate limits and durable queueing.
- **Worker Startup Command (run from `backend/`):**
  ```bash
  d:\ARCHON_CP\backend\.venv\Scripts\python.exe -m app.worker
  ```

---

## 7. API Changes

- **New Endpoints (`backend/app/routes/jobs.py`):**
  - `POST /api/repository/analyze/jobs` (`202 Accepted` -> `JobStatusResponse`)
  - `POST /api/documentation/generate/jobs` (`202 Accepted` -> `JobStatusResponse`)
  - `GET /api/jobs` (`200 OK` -> `list[JobStatusResponse]` scoped to current `user_id`)
  - `GET /api/jobs/{job_id}` (`200 OK` -> `JobStatusResponse` scoped to current `user_id`; `404` across tenants)
- **Updated Existing Endpoints:**
  - `POST /api/repository/analyze`, `POST /api/documentation/generate`, `POST /api/repository/{repository_id}/ask`, and `POST /api/repository/{owner}/{repository}/ask` enforce IP + per-user rate limits (`429` + `Retry-After`) while retaining backwards-compatible sync behavior for direct API callers and existing tests.

---

## 8. Test Results

- **Baseline (before P0 changes):**
  - Backend (`pytest tests -q`): `104 passed`
  - Frontend (`node --test test/authIntegration.test.js test/graph3dLayout.test.js`): `7 passed, 0 failed`
  - Frontend build (`npm run build`): succeeded (`0` errors)
- **Final Verification (after all edits):**
  - **Backend (`pytest tests -q`):** **`111 passed`** (`2` deprecation/test-key warnings) in `62.39s` — includes `tests/test_p0_reliability.py` covering rate-limit `429` + `Retry-After`, per-user quota isolation, live Redis rate-limit & queue round-trip, async job creation/polling/deduplication, cross-user `404` job rejection, transient vs permanent worker retries, mid-stream archive overflow abortion, temp-directory cleanup, and LRU/TTL cache eviction.
  - **Frontend (`node --test test/authIntegration.test.js test/graph3dLayout.test.js`):** **`7 passed, 0 failed`**.
  - **Frontend build (`npm run build`):** `tsc -b && vite build` succeeded with `0` errors (`dist/assets/index-ki4sRnAX.js 2,686.04 kB`).

---

## 9. Remaining Limitations

- **Async UI Progress Granularity:** Frontend polls `/api/jobs/{job_id}` transparently inside `analyzeRepository` and `generateDocumentationForSnapshot` using existing spinner states rather than displaying granular percentage progress bars (UI redesign intentionally deferred).
- **Large PostgreSQL `source_files_json` Blobs:** Up to `20 MB` extracted source snapshots are still stored in PostgreSQL rather than external object storage (tracked as P1/P2 scalability work).
- **Worker High Availability:** A single `app.worker` process requires a process supervisor (`systemd`, Docker `restart: unless-stopped`, or ECS/Kubernetes worker deployment) in production, and jobs interrupted mid-flight on hard worker SIGKILL are not yet swept by a stale-job reaper.
- **P1/P2 SaaS Items Still Pending:** User/repository `DELETE` endpoints, per-user GitHub OAuth for private repos, usage/billing metering, and structured JSON monitoring remain unimplemented per `SAAS_READINESS_AUDIT.md`.

---

## 10. Local Development & Deployment Instructions

### Local Development
1. Start PostgreSQL and Redis:
   ```bash
   docker compose up -d postgres redis
   ```
2. Start the FastAPI API server (`backend/`):
   ```bash
   d:\ARCHON_CP\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
   ```
3. Start the durable background worker (`backend/`):
   ```bash
   d:\ARCHON_CP\backend\.venv\Scripts\python.exe -m app.worker
   ```
4. Start the Vite frontend (`frontend/`):
   ```bash
   npm run dev
   ```

### Production Deployment Outline
- Provision managed **PostgreSQL** (`DATABASE_URL`) and **Redis** (`REDIS_URL`).
- Deploy the API tier (`uvicorn app.main:app` behind HTTPS/reverse proxy with `FRONTEND_URL` set cleanly).
- Deploy one or more **worker containers/services** running `python -m app.worker` against the same `DATABASE_URL` and `REDIS_URL`.
- Serve the built frontend (`frontend/dist`) via CDN or static host pointing `VITE_API_BASE_URL` to the API domain.

---

## 11. P0 Blocker Status Summary

1. **Missing Rate Limiting:** **PASS** (Redis-backed atomic fixed-window per-user + IP limits with `429` and `Retry-After`, verified across users and unauthenticated floods).
2. **Synchronous Long-Running Analysis & Documentation Requests:** **PASS** (`POST .../jobs` + Redis queue + `app.worker` + `user_id`-isolated polling + retry/dedup, wired to frontend `api.ts`).
3. **Unbounded In-Memory Analysis Cache & Archive Memory Consumption:** **PASS** (`BoundedTTLCache` LRU+TTL eviction, chunked disk streaming `download_archive_to_file` aborting mid-stream on oversize archives, bounded concurrency semaphore, guaranteed temp cleanup).
