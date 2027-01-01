# ARCHON — Final Production Deployment Readiness Report

**Date:** 2026-12-01  
**Project:** `D:\ARCHON_CP`  
**Target Stack:** Vercel (Frontend) · Render Web Service (FastAPI API) · Render Background Worker (`app.worker`) · Managed PostgreSQL · Managed Redis · Supabase Auth · Google Gemini API  
**Reference Reports:**
- [SAAS_READINESS_AUDIT.md](file:///d:/ARCHON_CP/docs/SAAS_READINESS_AUDIT.md)
- [P0_SAAS_RELIABILITY_IMPLEMENTATION_REPORT.md](file:///d:/ARCHON_CP/docs/P0_SAAS_RELIABILITY_IMPLEMENTATION_REPORT.md)
- [P1_SAAS_PRIVACY_USAGE_IMPLEMENTATION_REPORT.md](file:///d:/ARCHON_CP/docs/P1_SAAS_PRIVACY_USAGE_IMPLEMENTATION_REPORT.md)

**Overall Verdict:** **CONDITIONAL FOR PRIVATE BETA ONLY AFTER RESOLVING 1 P0 WORKER RECOVERY GAP AND 4 P1 DEPLOYMENT ITEMS.** Core multi-tenant auth, data isolation, deletion, rate limiting, streaming archive bounds, and database migrations are verified and passing (`117/117` backend tests, `7/7` frontend tests, `0` build errors), but Redis `BLPOP` crash-loss recovery, browser GitHub OAuth callback routing, hard monthly quota enforcement, and DB/Redis-aware health checks must be addressed before onboarding real external users.

---

## 1. Audit Scorecard Summary

| Area | Check | Status | Notes |
|---|---|---|---|
| **Worker Reliability** | Jobs persist in PostgreSQL (`analysis_jobs`) | **PASS** | `create_or_get_job`, `update_job`, `get_job` verified |
| **Worker Reliability** | Bounded retries (`max_attempts`) & graceful `SIGINT`/`SIGTERM` stop | **PASS** | Verified in `test_p0_reliability.py` & `worker.py` |
| **Worker Reliability** | Duplicate job deduplication & `user_id` ownership enforcement | **PASS** | Active `(user_id, job_type, dedupe_key)` returns existing job; cross-user gets `404` |
| **Worker Reliability** | Crash recovery after `BLPOP` dequeue (`SIGKILL` / OOM) | **FAIL** | `RedisJobQueue.dequeue` uses destructive `BLPOP` without ACK/`BLMOVE` processing list or stale-job reaper; crashed mid-flight jobs remain stuck in `queued`/`processing` |
| **GitHub OAuth Security** | State generation, 10-min TTL, single-use & cross-user rejection | **PASS** | Verified in `test_p1_privacy_usage.py` |
| **GitHub OAuth Security** | Token encryption at rest (`Fernet`) & per-user token isolation | **PASS** | Fails closed (`503`) if `GITHUB_TOKEN_ENCRYPTION_KEY` missing; never reused across users |
| **GitHub OAuth Security** | Real browser OAuth callback & UI connect flow | **FAIL** | `/api/github/oauth/callback` requires `Authorization: Bearer` header (`Depends(get_current_user)`), which browser redirects from GitHub do not send; no `/github/callback` frontend route exists |
| **GitHub OAuth Security** | Disconnect removes token locally vs upstream GitHub revocation | **PASS / P2** | Local encrypted token deleted immediately; upstream GitHub `DELETE /applications/{client_id}/token` revocation not yet called |
| **GitHub OAuth Security** | Live end-to-end handshake against `github.com` OAuth servers | **NOT TESTED** | Verified via mocked `httpx` in `test_p1_privacy_usage.py`; requires live OAuth App client ID/secret |
| **Data Deletion** | Snapshot, repository, documentation, and workspace deletion (`?confirm=true`) | **PASS** | Removes snapshots, `source_files_json` excerpts, linked docs, jobs; cross-tenant `DELETE` returns `404` |
| **Data Deletion** | Supabase Auth identity (`auth.users`) deletion | **BLOCKED (Intentional)** | Intentionally excluded until privileged re-authenticated Supabase Admin (`service_role`) deletion workflow is built |
| **Database Migrations** | Fresh empty PostgreSQL DB initialization | **PASS** | Tested cleanly (`11` tables created, `0` errors) |
| **Database Migrations** | Existing populated PostgreSQL DB preservation | **PASS** | Existing records preserved (`snapshots=119`, `docs=60`, `jobs=1`, `0` destructive changes) |
| **Database Migrations** | SQLite dev/test DB migrations | **PASS** | Verified via `test_migration_integrity.py` & full `pytest` suite |
| **Production Environment** | Redis fail-closed in `ENVIRONMENT=production` | **PASS** | Verified (`503`/`RuntimeError` if `REDIS_URL` empty or unreachable) |
| **Production Environment** | Multi-origin CORS (`FRONTEND_URL` list) & deployment manifests | **FAIL** | `main.py` accepts only single `settings.frontend_url` string; no `render.yaml`/`vercel.json` committed |
| **Production Environment** | Readiness health check (`/api/health`) | **FAIL** | Returns static `{"status": "ok"}` without checking PostgreSQL or Redis connectivity |
| **Cost & Limits** | Streaming archive size limit, temp cleanup, bounded LRU cache | **PASS** | Enforced mid-stream via `download_archive_to_file`; temp dirs cleaned; `BoundedTTLCache` verified |
| **Cost & Limits** | Hard enforcement of `USAGE_MONTHLY_*_LIMIT` | **FAIL** | Tracked & displayed in `/api/usage/summary`, but not blocked on `/analyze`, `/generate`, or `/ask` |

---

## 2. Verified Working Features

- **Authentication & Multi-Tenant Isolation:** Supabase ES256 JWKS verification (`backend/app/core/auth.py`), zero fallback UUID (`repository.py` strictly requires `UserContext`), and `user_id`-scoped queries across `analysis_snapshots`, `repository_snapshots`, `repository_analyses`, `documentation`, `synthesis_passes`, `analysis_jobs`, `github_tokens`, and `user_workspaces`.
- **Distributed Rate Limiting:** Atomic Redis Lua fixed-window counters (`RedisRateLimitBackend`) protecting `/api/repository/analyze`, `/api/documentation/generate`, `/api/repository/*/ask`, `/api/repository/analyze/jobs`, and `/api/documentation/generate/jobs` with HTTP `429`, `Retry-After`, and `X-RateLimit-*`.
- **Archive & Memory Safety:** Chunked disk-streaming (`download_archive_to_file`), `MAX_ARCHIVE_BYTES = 500 MB`, `MAX_TOTAL_UNCOMPRESSED_BYTES = 100 MB`, `MAX_FILES = 10_000`, `MAX_FILE_BYTES = 2 MB`, zip-slip/symlink/binary/secret exclusions, `BoundedTTLCache` (`64` entries, `900s` TTL), and concurrency semaphore (`ANALYSIS_MAX_CONCURRENCY = 4`).
- **Usage Metering & Structured Logs:** Idempotent `usage_events` (`UNIQUE (user_id, operation, idempotency_key)` preventing duplicate billing on worker retries) + single-line JSON logs redacting keys, tokens, and source contents (`backend/app/core/logging_utils.py`).

---

## 3. Remaining P0 and P1 Blockers

### P0 Blocker (Fix Before Public/Unattended Worker Restarts)
1. **Redis `BLPOP` Job Loss on Hard Worker Crash (`FAIL`):**
   - `RedisJobQueue.dequeue` (`backend/app/services/job_queue.py`) pops `job_id` destructively with `BLPOP`. If Render restarts or OOM-kills the worker after `BLPOP` and before completion, the job stays stuck in `status='queued'`/`'processing'` in PostgreSQL.
   - **Required fix:** Switch to Redis `BLMOVE` (`archon:jobs:queue` -> `archon:jobs:processing`) + ACK (`LREM`) upon completion/failure, and run a periodic stale-job sweeper in `JobWorker` that re-queues `processing` jobs older than `10` minutes with `attempts < max_attempts`.

### P1 Blockers (Fix Before Private SaaS Beta Onboarding)
1. **Browser GitHub OAuth Callback Flow (`FAIL`):**
   - `GET /api/github/oauth/callback` requires a Supabase `Bearer` JWT header (`Depends(get_current_user)`). Add a frontend `/github/callback` route on Vercel that receives `?code=...&state=...` from GitHub and calls the backend callback endpoint with the authenticated user's Bearer token, or validate a short-lived signed OAuth session and redirect back cleanly.
2. **Hard Monthly Quota Enforcement (`FAIL`):**
   - Enforce `USAGE_MONTHLY_ANALYZE_LIMIT`, `USAGE_MONTHLY_DOCUMENTATION_LIMIT`, and `USAGE_MONTHLY_ASK_LIMIT` before accepting jobs or Ask ARCHON requests (returning HTTP `402` or `429` when exceeded).
3. **Production Health Check & Multi-Origin CORS (`FAIL`):**
   - Upgrade `/api/health` (or add `/api/health/ready`) to verify live PostgreSQL (`SELECT 1`) and Redis (`PING`) connectivity.
   - Parse comma-separated `CORS_ORIGINS` / `FRONTEND_URL` in `backend/app/main.py` so production Vercel domain + preview domains work cleanly.
4. **Supabase Identity Deletion Workflow (`BLOCKED`):**
   - Documented below: `DELETE /api/workspace?confirm=true` removes all ARCHON DB data; full account deletion still requires a re-authenticated Supabase `auth.admin.delete_user(user_id)` endpoint/edge function.

---

## 4. Production Environment Variables

### Frontend (Vercel)
| Variable | Value / Format | Secret? |
|---|---|---|
| `VITE_API_BASE_URL` | `https://api.<your-domain>.com` (Render Web Service URL, no trailing slash) | No |
| `VITE_SUPABASE_URL` | `https://<project-ref>.supabase.co` | No |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase anon/publishable key (`sb_publishable_...`) | No |

### Backend API & Worker (Render Web Service + Render Background Worker)
*All sensitive credentials below MUST reside only on Render Backend/Worker environments — never in Vercel `VITE_*` or Git.*

| Variable | Value / Notes |
|---|---|
| `ENVIRONMENT` | `production` (forces fail-closed Redis enforcement) |
| `DATABASE_URL` | Managed PostgreSQL TLS URL (`postgresql+psycopg://user:pass@host:5432/db?sslmode=require`) |
| `REDIS_URL` | Managed Redis TLS URL (`rediss://...` or `redis://...`) |
| `FRONTEND_URL` | `https://<your-vercel-app>.vercel.app` |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `ADMIN_EMAILS` | Comma-separated admin emails |
| `GEMINI_API_KEY` | Google AI Studio / Gemini API key |
| `GEMINI_MODEL` | `gemini-flash-lite-latest` |
| `GEMINI_TIMEOUT_SECONDS` | `60` |
| `GEMINI_RETRY_ATTEMPTS` | `2` |
| `DOCUMENTATION_CONTEXT_MAX_CHARS` | `50000` |
| `GITHUB_TOKEN` | Optional fallback PAT for public repo rate limits only (never shared for private repos) |
| `GITHUB_OAUTH_CLIENT_ID` | GitHub OAuth App client ID |
| `GITHUB_OAUTH_CLIENT_SECRET` | GitHub OAuth App client secret |
| `GITHUB_OAUTH_REDIRECT_URI` | `https://<your-frontend-or-api-domain>/api/github/oauth/callback` |
| `GITHUB_TOKEN_ENCRYPTION_KEY` | Output of `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"` |
| `RATE_LIMIT_ENABLED` | `true` |
| `RATE_LIMIT_WINDOW_SECONDS` | `60` |
| `RATE_LIMIT_ANALYZE_PER_USER` | `5` (conservative beta) |
| `RATE_LIMIT_DOCUMENTATION_PER_USER` | `5` (conservative beta) |
| `RATE_LIMIT_ASK_PER_USER` | `20` (conservative beta) |
| `RATE_LIMIT_UNAUTHENTICATED_PER_IP` | `30` |
| `ANALYSIS_CACHE_MAX_ENTRIES` | `64` |
| `ANALYSIS_CACHE_TTL_SECONDS` | `900` |
| `ANALYSIS_MAX_CONCURRENCY` | `2` (recommended for 1–2 GB Render worker) |
| `JOB_MAX_ATTEMPTS` | `3` |
| `USAGE_MONTHLY_ANALYZE_LIMIT` | `50` (conservative beta) |
| `USAGE_MONTHLY_DOCUMENTATION_LIMIT` | `50` (conservative beta) |
| `USAGE_MONTHLY_ASK_LIMIT` | `300` (conservative beta) |

---

## 5. Exact Deployment Configuration (Vercel + Render)

### Frontend — Vercel
- **Root Directory:** `frontend`
- **Framework Preset:** Vite
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Install Command:** `npm ci`
- **SPA Rewrite:** Configure `rewrites: [{ "source": "/(.*)", "destination": "/index.html" }]` in `vercel.json` so React Router routes (`/dashboard`, `/workspace/...`, `/login`) resolve on reload.

### Backend API — Render Web Service
- **Root Directory:** `backend`
- **Runtime:** Python 3.11+
- **Build Command:** `pip install -r requirements.txt`
- **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- **Health Check Path:** `/api/health`
- **Recommended Plan:** Render Starter / Standard (minimum **512 MB–1 GB RAM**, since heavy downloads/AST parsing run on the Worker, not the Web Service).

### Background Worker — Render Background Worker
- **Root Directory:** `backend`
- **Runtime:** Python 3.11+
- **Build Command:** `pip install -r requirements.txt`
- **Start Command:** `python -m app.worker`
- **Env:** Identical `DATABASE_URL`, `REDIS_URL`, `ENVIRONMENT=production`, `GEMINI_API_KEY`, `GITHUB_TOKEN_ENCRYPTION_KEY`, and limits as Backend API.
- **Recommended Plan:** Minimum **1–2 GB RAM** (allows `ANALYSIS_MAX_CONCURRENCY=2` + `100 MB` uncompressed extraction + AST parsing without OOM).

---

## 6. Database Migration & Redis Configuration

- **Non-Destructive Startup Migrations:** `PostgresAdapter.initialize()` executes idempotent `CREATE TABLE IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS` statements across all 11 tables (`analysis_jobs`, `analysis_snapshots`, `documentation`, `github_oauth_states`, `github_tokens`, `repository_analyses`, `repository_snapshots`, `source_analysis_cache`, `synthesis_passes`, `usage_events`, `user_workspaces`). Zero manual DDL or destructive resets required.
- **Pre-Deploy Verification Command (against staging/target `DATABASE_URL`):**
  ```bash
  python -c "from app.config import get_settings; from app.services.documentation_store import DocumentationStore; DocumentationStore(get_settings().database_url)"
  ```
- **Redis Configuration:** Managed Redis 7+ with `maxmemory-policy noeviction` (CRITICAL: never use `allkeys-lru` on a queue Redis instance or queued `archon:jobs:queue` keys could be evicted under memory pressure!). Enable AOF persistence (`appendonly yes`) on Managed Redis so queued `job_id`s survive Redis restarts.

---

## 7. Conservative Beta Cost & Operational Limits

Observed configuration defaults vs. recommended private beta caps:

| Parameter | Observed Code Default | Recommended Beta Setting | Reason |
|---|---|---|---|
| `max_archive_bytes` | `500 MB` (`github_service.py:86`) | `100 MB` (or `200 MB`) | Prevents large monorepos from consuming worker disk/CPU in 1–2 GB containers |
| `MAX_TOTAL_UNCOMPRESSED_BYTES` | `100 MB` (`repository_analyzer.py:22`) | Keep `100 MB` | Bounds disk & traversal time |
| `MAX_FILES` / `MAX_FILE_BYTES` | `10,000` / `2 MB` | Keep `10,000` / `2 MB` | Prevents excessive AST/snapshot JSON sizes |
| `ANALYSIS_MAX_CONCURRENCY` | `4` | `2` | Prevents OOM on a single 1–2 GB worker |
| `DOCUMENTATION_CONTEXT_MAX_CHARS` | `50,000` chars | Keep `50,000` chars | Caps per-call Gemini input tokens (~12k–15k tokens) |
| `JOB_MAX_ATTEMPTS` | `3` | `3` | Bounds transient retry amplification |
| `RATE_LIMIT_ANALYZE_PER_USER` | `10 / 60s` | `5 / 60s` | Limits burst downloads/CPU |
| `RATE_LIMIT_DOCUMENTATION_PER_USER` | `10 / 60s` | `5 / 60s` | Caps concurrent Gemini synthesis bursts |
| `RATE_LIMIT_ASK_PER_USER` | `30 / 60s` | `20 / 60s` | Caps Gemini Q&A bursts |
| Snapshot Retention | Pruned only on explicit `prune_repository_snapshots` call (`repository.py` does not prune automatically) | Schedule/call `prune_repository_snapshots(..., keep=5)` | `analysis_snapshots` can grow up to `20 MB` `source_files_json` per snapshot in PostgreSQL |

---

## 8. Final Verification Test Results

All checks ran against the current repository state with zero test skips or suppressed failures:

- **Full Backend Suite (`pytest tests -q`):** **`117 passed`** (`0` failed, `2` warnings) in `89.61s`.
- **Targeted Audit Suite (`pytest tests/test_migration_integrity.py tests/test_postgres_adapter.py tests/test_multi_tenant_security.py tests/test_p0_reliability.py tests/test_p1_privacy_usage.py -q`):** **`40 passed`** (`0` failed) in `65.56s`.
- **Fresh Empty PostgreSQL DB Init Check:** Created temporary DB, initialized all **`11` tables**, verified `0` errors, dropped temp DB cleanly.
- **Populated PostgreSQL Preservation Check:** Verified `11` tables intact and existing records preserved (`snapshots=119`, `docs=60`, `jobs=1`).
- **Frontend Unit Tests (`node --test test/authIntegration.test.js test/graph3dLayout.test.js`):** **`7 passed, 0 failed`**.
- **Frontend Production Build (`npm run build`):** `tsc -b && vite build` succeeded (`0` errors; `dist/assets/index-ki4sRnAX.js 2,686.04 kB`).

---

## 9. Production Deployment Checklist

- [ ] Provision Managed PostgreSQL + take initial snapshot backup.
- [ ] Provision Managed Redis 7+ with `noeviction` and AOF enabled.
- [ ] Generate `GITHUB_TOKEN_ENCRYPTION_KEY` via `Fernet.generate_key()` and store in secrets manager.
- [ ] Set `ENVIRONMENT=production`, `DATABASE_URL`, `REDIS_URL`, `GEMINI_API_KEY`, `SUPABASE_URL`, `FRONTEND_URL`, and GitHub OAuth credentials on Render Web + Render Worker.
- [ ] Resolve P0 `BLMOVE`/processing-list recovery and P1 `/api/health` readiness + `CORS_ORIGINS` + frontend `/github/callback` route before onboarding external users.
- [ ] Configure Render Web (`uvicorn app.main:app --host 0.0.0.0 --port $PORT`) and Render Background Worker (`python -m app.worker`).
- [ ] Deploy Vercel frontend with `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and SPA rewrite rule.
- [ ] Update Supabase Auth Redirect URLs & GitHub OAuth Callback URL to production domains.
- [ ] Smoke-test `/api/health`, `/login`, repository analysis job submission/polling, Ask ARCHON, ZIP download, and `DELETE` cleanup with a test account.

---

## 10. Rollback Procedure

1. **Frontend (Vercel):** Instant rollback in Vercel Deployments UI -> select previous green deployment -> **Promote to Production** (`0` DB impact).
2. **Backend & Worker (Render):**
   - Scale Render Background Worker to `0` (or pause) first if a bad worker build is corrupting/failing jobs.
   - Roll back Render Web Service and Worker to the previous verified Git commit / deploy ID.
   - Clear only transient queue list (`DEL archon:jobs:queue` in Redis) if incompatible job payloads were enqueued; **never** truncate PostgreSQL tables.
3. **Database:** Because all P0/P1 schema additions (`analysis_jobs`, `github_oauth_states`, `github_tokens`, `usage_events`) are strictly additive (`CREATE TABLE IF NOT EXISTS` / nullable `user_id` in SQLite), rolling back application code to an earlier revision does not require destructive DB rollbacks. If emergency restore is needed, restore from the pre-deploy Managed PostgreSQL snapshot.
