# ARCHON — Critical Reliability Remediation Report

**Date:** 2026-12-01  
**Project:** `D:\ARCHON_CP`  
**Reference Audit:** [POST_IMPLEMENTATION_CRITICAL_AUDIT.md](file:///d:/ARCHON_CP/docs/POST_IMPLEMENTATION_CRITICAL_AUDIT.md)

---

## 1. Findings & Resolutions Overview

| Audit Finding | Severity | Status | Summary of Remediation |
|---|---|---|---|
| **W-1:** Missing worker lease heartbeat, fencing tokens, and owner-checked ACK | **HIGH (P0)** | **RESOLVED** | Added unique `lease_token` fencing in Redis + PostgreSQL/SQLite (`acquire_job_lease`, `update_job(..., expected_lease_token=...)`), Lua owner-checked `renew_lease` & `ack(job_id, lease_token)`, and background heartbeat thread in `JobWorker.process_job`. |
| **W-2:** Two-step recovery window between Redis stale pop and DB re-queue | **MEDIUM (P0)** | **RESOLVED** | Added atomic Lua `_RECOVER_EXPIRED_LUA` (`requeue=True` support) in `RedisJobQueue.recover_stale_jobs` plus `list_stale_active_jobs` DB reaper in `JobWorker.recover_abandoned_jobs` recovering jobs orphaned across Redis restarts. |
| **S-1 / S-2 / S-3:** Snapshot pruning breaking active doc jobs, orphaning `repository_snapshots`, & SQLite scoping | **HIGH (P0)** | **RESOLVED** | Updated `PostgresAdapter.prune_repository_snapshots` and `SQLiteAdapter.prune_repository_snapshots` to exclude snapshots referenced by `queued`/`processing` `analysis_jobs` or saved `documentation`, enforce `user_id` scoping in both adapters, and clean orphaned `repository_snapshots` rows transaction-safely. |
| **Q-1 / Q-2:** Quota reservation leak on unhandled exceptions & abandoned queue jobs | **HIGH (P1)** | **RESOLVED** | Added `QuotaReservation` / `quota_reservation_context` lifecycle guards across `repository.py`, `documentation.py`, and `jobs.py` (idempotent single-release on any exception; `commit()` on success), plus stale DB job quota release in `JobWorker.recover_abandoned_jobs`. |
| **O-1 / O-2:** Missing Workspace GitHub OAuth UI & silent decryption fallback | **MEDIUM (P1)** | **RESOLVED** | Wired Connect / Disconnect GitHub OAuth status & controls in `frontend/src/components/auth/UserMenu.tsx`; removed silent `GitHubOAuthError` catch in `_effective_github_client` (`repository_pipeline.py`) so decryption failures fail closed (`401`) rather than falling back to shared/anonymous clients. |

---

## 2. Files & Functions Modified

### Worker Lease Safety (`W-1` / `W-2`)
- `backend/app/services/job_queue.py`: `RedisJobQueue.dequeue_with_lease`, `RedisJobQueue.renew_lease` (`_RENEW_LEASE_LUA`), `RedisJobQueue.ack` (`_ACK_LEASE_LUA`), `RedisJobQueue.recover_stale_jobs` (`_RECOVER_EXPIRED_LUA`), and parity implementations in `MemoryJobQueue`.
- `backend/app/worker.py`: `JobWorker._start_heartbeat`, `JobWorker.process_job` (fenced `acquire_job_lease`, `StaleLeaseError` abort, `expected_lease_token` writes, heartbeat teardown in `finally`), `JobWorker.recover_abandoned_jobs` (Redis expired leases + stale DB job sweep), `JobWorker._fail_terminal_and_release_quota`.
- `backend/app/services/db/base.py`, `documentation_store.py`, `postgres_adapter.py`, `sqlite_adapter.py`: Added `lease_token` column on `analysis_jobs`, `acquire_job_lease`, `list_stale_active_jobs`, and fenced `update_job(..., expected_lease_token=...)`.

### Snapshot Retention Safety (`S-1` / `S-2` / `S-3`)
- `backend/app/services/db/postgres_adapter.py`: `PostgresAdapter.prune_repository_snapshots`
- `backend/app/services/db/sqlite_adapter.py`: `SQLiteAdapter.prune_repository_snapshots`

### Quota Reservation Lifecycle (`Q-1` / `Q-2`)
- `backend/app/services/quota_service.py`: `QuotaReservation`, `quota_reservation_context`
- `backend/app/routes/repository.py`: `analyze`, `_ask_metadata`
- `backend/app/routes/documentation.py`: `generate`
- `backend/app/routes/jobs.py`: `submit_analysis_job`, `submit_documentation_job`

### GitHub OAuth Completion (`O-1` / `O-2`)
- `backend/app/services/repository_pipeline.py`: `_effective_github_client` (removed silent `GitHubOAuthError` fallback)
- `backend/app/routes/repository.py` & `documentation.py`: Explicitly map `GitHubOAuthError` to `401 Unauthorized`
- `frontend/src/components/auth/UserMenu.tsx`: Connected `getGitHubOAuthStatus`, `startGitHubOAuth`, and `disconnectGitHubOAuth` with status display and error handling.

---

## 3. Before & After Behavior

| Area | Before Remediation | After Remediation |
|---|---|---|
| **Slow Jobs & Fencing** | Jobs exceeding `300s` could be stolen by another worker; stale worker overwrote PostgreSQL and ACKed the new worker's active lease. | Active worker renews lease via heartbeat; if lease expires, newer worker acquires a new `lease_token`, and stale worker's `update_job` (`None`) and `ack` (`False`) are rejected atomically. Delivery remains **at-least-once with idempotent execution**. |
| **Snapshot Pruning** | `prune_repository_snapshots` deleted older snapshots needed by queued doc jobs, leaked `repository_snapshots` rows, and omitted `user_id` filtering in SQLite. | Pruning protects active job targets and saved doc snapshots, deletes orphaned `repository_snapshots` inside the same transaction, and enforces `user_id` isolation in both PostgreSQL and SQLite. |
| **Quota Lifecycle** | Unhandled errors (`zipfile.BadZipFile`, `500`s) left `usage_quotas` incremented; multiple calls could risk double-release. | `quota_reservation_context` releases at most once on any unhandled exception or cancellation and commits on success; `JobWorker` stale sweeper releases orphaned async jobs. |
| **GitHub OAuth** | Decryption error fell back silently to shared client; no Connect/Disconnect button existed in Workspace UI. | Decryption failure fails closed (`401` requiring re-authorization), reconnect upserts single `user_id` row, and `UserMenu` exposes live Connect/Disconnect controls. |

---

## 4. Database Migration Requirements

- **Additive & Non-Destructive Only:**
  - `PostgresAdapter.initialize()` executes `ALTER TABLE analysis_jobs ADD COLUMN IF NOT EXISTS lease_token TEXT;`
  - `SQLiteAdapter.initialize()` inspects `PRAGMA table_info(analysis_jobs)` and runs `ALTER TABLE analysis_jobs ADD COLUMN lease_token TEXT` only if missing.
- No table drops, resets, or destructive migrations exist; all existing customer rows and snapshots remain untouched.

---

## 5. Verification Test Evidence

All automated verification suites ran **after** all code changes with zero skipped or relaxed assertions:

- **Critical Remediation Suite (`pytest tests/test_critical_remediation.py -q`):** **`5 passed`** (`3.94s`)
  - Worker heartbeat renewal keeping active lease alive past short timeout; Worker 2 blocked from double-acquiring; stale Worker 1 `update_job` (`None`) and `ack` (`False`) rejected after Worker 2 acquires `token2`; live Redis `BLMOVE` + Lua renew + fenced ACK + 4-thread concurrent `recover_stale_jobs(requeue=True)`; Redis restart DB stale job recovery.
  - Snapshot pruning (`keep=2`) preserving `S1` referenced by queued documentation job (completing cleanly) and saved documentation, preserving unrelated User B's snapshots, and pruning unreferenced snapshots.
  - `zipfile.BadZipFile` quota rollback (`used_count == 0`) + idempotent `QuotaReservation.release()` guard.
  - GitHub OAuth key-mismatch fail-closed `401` + single-row upsert on reconnect (`COUNT(*) == 1`).
- **Complete Backend Suite (`pytest tests -q`):** **`127 passed`** (`0` failed, `2` pre-existing Starlette/PyJWT warnings) in `78.69s` (includes `test_multi_tenant_security.py`, `test_migration_integrity.py`, `test_p0_reliability.py`, `test_p1_privacy_usage.py`, `test_final_blockers.py`, `test_critical_remediation.py`, and all existing functional tests).
- **Frontend Unit Tests (`node --test test/authIntegration.test.js test/graph3dLayout.test.js`):** **`7 passed, 0 failed`**.
- **Frontend Production Build (`npm run build`):** `tsc -b && vite build` succeeded with `0` errors (`dist/assets/index-BPRqxS8A.js 462.61 kB`, `SystemUniverse-DgOVzT0d.js 222.18 kB`, `three.module-CEJ79Z3p.js 743.11 kB`).

---

## 6. Remaining Limitations & Explicitly Untested Live Integrations

- **Untested Live External Integrations (Require Production Secrets & Deployed Hosts):**
  - Live browser round-trip against `github.com/login/oauth/authorize` & `access_token` (tested cleanly with mocked `httpx` responses, not live GitHub OAuth App credentials).
  - Live Render Web Service + Render Background Worker + Vercel CDN deployment smoke tests (no automatic deployment was performed per instructions).
- **Deferred SaaS Scope:**
  - Stripe billing/checkout and privileged Supabase Auth `auth.users` account deletion remain deferred outside this remediation scope.
  - Single-key `Fernet` rotation requires re-authorization (`GITHUB_TOKEN_ENCRYPTION_KEY`) until KMS envelope rotation is introduced.
