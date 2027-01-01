# ARCHON — Post-Implementation Critical Reliability Audit

**Date:** 2026-12-01  
**Project:** `D:\ARCHON_CP`  
**Audited Baseline:** `docs/FINAL_P0_P1_BLOCKER_RESOLUTION_REPORT.md`  
**Audit Type:** Code & Empirical Probe Audit (No application code modified)

---

## Executive Summary

While the P0/P1 changes resolved single-worker `BLPOP` loss, monthly hard quota reservations, browser OAuth callback exchange, multi-origin CORS, and DB/Redis readiness probes, **this critical audit uncovered four high-severity edge-case bugs under concurrency, long-running jobs, and asynchronous snapshot pruning**:

1. **HIGH (Worker Lease Fencing & Renewal):** Absence of lease heartbeat renewal + fencing tokens allows slow jobs exceeding `JOB_VISIBILITY_TIMEOUT_SECONDS` to trigger concurrent dual execution, stale ACK eviction of an active worker's lease, and stale PostgreSQL row overwrites.
2. **HIGH (Snapshot Retention vs Active Jobs & `repository_snapshots` Orphan Growth):** `prune_repository_snapshots` deletes snapshots unconditionally by recency without checking queued/processing `analysis_jobs` or `documentation` references, and `PostgresAdapter.prune_repository_snapshots` never prunes `repository_snapshots` (`source_files_json`).
3. **MEDIUM-HIGH (Quota Reservation Leak on Unhandled Exceptions & Stale DB Cleanup):** Direct route handlers only release `usage_quotas` reservations in typed `except` blocks (leaving reservations leaked on unexpected `500` errors like `zipfile.BadZipFile`).
4. **MEDIUM (GitHub OAuth Production Gaps):** Live `github.com` handshake remains unverified against real GitHub servers, UI trigger/connect buttons are not yet surfaced in the workspace frontend, and decryption errors in `_effective_github_client` degrade silently instead of failing explicitly for private repos.

---

## Section 1 — Worker Lease Safety Audit

### Verification Matrix (7 Required Questions)

| # | Question | Finding |
|---|---|---|
| 1 | Can a job exceed `JOB_VISIBILITY_TIMEOUT_SECONDS` (default `300s`)? | **Yes.** Streaming a large archive (`up to 500 MB`), AST traversal, and multi-pass Gemini synthesis (`gemini_timeout_seconds=60 * 2 retries`) can exceed `300s`. |
| 2 | Is the visibility lease renewed while a worker is processing? | **No.** `RedisJobQueue.dequeue` writes the lease score once (`time.time() + visibility_timeout_seconds`). There is no heartbeat/renewal loop during `JobWorker.process_job`. |
| 3 | Can the stale-job reaper recover a job that is still actively executing? | **Yes.** If execution exceeds `300s`, `recover_stale_jobs()` sees `lease <= now` and re-queues `job_id` while Worker 1 is still running it. |
| 4 | Can two workers execute the same job concurrently? | **Yes.** `JobWorker.process_job` only exits early for `status == "completed"` or terminal `failed`; it does **not** reject or fence `status == "processing"`. |
| 5 | Can an old worker update PostgreSQL after a newer worker has acquired the job? | **Yes.** `update_job` updates by `WHERE job_id = %s` with no fencing token / `lease_token` / `attempt` check. |
| 6 | Can an old worker ACK a newer worker's delivery? | **Yes.** `RedisJobQueue.ack(job_id)` runs `LREM processing_key 0 job_id` and `ZREM lease_key job_id`, deleting Worker 2's active lease and processing entry. |
| 7 | Are retries and terminal failures handled safely? | **Partially.** Transient retries increment `attempts`, re-enqueue before ACK, and release quota on permanent failure — except when Worker 1/2 fence collision overwrites status, OR if `recover_stale_jobs()` pops Redis leases and crashes before `recover_abandoned_jobs()` re-pushes `job_id`. |

### Detailed Worker Findings

#### Finding W-1: Missing Lease Heartbeat Renewal, Fencing Tokens, and Lease-Scoped ACK
- **Severity:** **HIGH (P0 before multi-worker / large-repo scaling)**
- **Exact Files & Functions:**
  - `backend/app/services/job_queue.py`: `RedisJobQueue.dequeue`, `RedisJobQueue.ack`, `RedisJobQueue.recover_stale_jobs`, `MemoryJobQueue.dequeue`, `MemoryJobQueue.ack`
  - `backend/app/worker.py`: `JobWorker.process_job`, `JobWorker.recover_abandoned_jobs`
  - `backend/app/services/db/postgres_adapter.py` & `sqlite_adapter.py`: `update_job`
- **Reproduction Scenario:**
  1. Worker 1 dequeues `job_id` (`attempts=1`, `lease` expires at `T+300s`).
  2. Job runs `305s`. At `T+301s`, Worker 2's `recover_abandoned_jobs()` sees expired lease, sets `status='queued'`, and re-enqueues `job_id`.
  3. Worker 2 dequeues `job_id` (`attempts=2`, `status='processing'`). Both workers execute concurrently.
  4. Worker 1 finishes (or fails) -> calls `update_job(job_id, ...)` overwriting Worker 2's state, and calls `ack(job_id)`, deleting Worker 2's active Redis lease/processing entry.
- **Observed Probe Evidence (`audit_probes.py` Probe 1):**
  `{'recovered': ['job-lease-race'], 'd1_eq_d2': True, 'w2_processing_after_w1_ack': False, 'final_status_after_w1_overwrite': 'failed', 'final_attempts': 2}`
- **Recommended Correction:**
  - Introduce a monotonically increasing or UUID `lease_token` (`fence_token`) stored in PostgreSQL `analysis_jobs.lease_token` and in Redis (`job_id:lease_token` or hash `archon:jobs:lease_owners`).
  - Gate `update_job(..., expected_lease_token=...)` with `WHERE job_id = %s AND lease_token = %s`.
  - Gate `RedisJobQueue.ack(job_id, lease_token)` via Lua script so an old worker's ACK is a no-op if `lease_owners[job_id] != lease_token`.
  - Spawn a lightweight background heartbeat thread inside `JobWorker.process_job` renewing the Redis lease every `visibility_timeout / 3` seconds until processing finishes.
- **Code Change Necessary?** **Yes** (before multi-worker or >5-minute jobs in production).

#### Finding W-2: Two-Step Recovery Window Between `recover_stale_jobs` and `recover_abandoned_jobs`
- **Severity:** **MEDIUM**
- **Exact Files & Functions:** `backend/app/services/job_queue.py` (`RedisJobQueue.recover_stale_jobs`) and `backend/app/worker.py` (`JobWorker.recover_abandoned_jobs`)
- **Reproduction Scenario:** `recover_stale_jobs()` executes `LREM processing_key` + `ZREM lease_key` and returns `[job_id]`. If the worker process crashes *after* `recover_stale_jobs()` returns and *before* `recover_abandoned_jobs()` calls `self.queue.enqueue(job_id)`, `job_id` is absent from both `queue` and `processing` in Redis while still `queued`/`processing` in PostgreSQL.
- **Recommended Correction:** Re-queue atomically inside a single Redis Lua script (or also sweep PostgreSQL `analysis_jobs` where `status = 'processing' AND updated_at < NOW() - INTERVAL '...'`).
- **Code Change Necessary?** **Yes.**

---

## Section 2 — Snapshot Retention Safety Audit

#### Finding S-1: Pruning Deletes Snapshots Needed by Queued/Processing Documentation Jobs
- **Severity:** **HIGH**
- **Exact Files & Functions:**
  - `backend/app/services/repository_pipeline.py`: `run_repository_analysis_pipeline` (lines 135–139 calling `store.prune_repository_snapshots`)
  - `backend/app/services/db/postgres_adapter.py`: `PostgresAdapter.prune_repository_snapshots` (lines 537–560)
  - `backend/app/services/db/sqlite_adapter.py`: `SQLiteAdapter.prune_repository_snapshots` (lines 438–451)
- **Reproduction Scenario:**
  1. User analyzes repo -> creates snapshot `S1`.
  2. User queues documentation generation for `S1` (`POST /api/documentation/generate/jobs`).
  3. Before the worker executes the documentation job, user triggers `SNAPSHOT_RETENTION_KEEP` (`5`) more analyses of the same repository.
  4. `prune_repository_snapshots` deletes `S1`. Worker runs `run_documentation_pipeline(snapshot_id_input=S1)` -> fails permanently with `LookupError: Repository snapshot was not found.`
- **Observed Probe Evidence (`audit_probes.py` Probe 2):**
  `{'pruned_doc_job_status': 'failed', 'pruned_doc_job_error': 'Repository snapshot was not found.', 'analysis_snapshots_count': 2}`
- **Recommended Correction:** Exclude snapshots referenced by active `analysis_jobs` (`status IN ('queued', 'processing')`) OR referenced by active `documentation` records (`snapshot_id`) when pruning `analysis_snapshots`.
- **Code Change Necessary?** **Yes.**

#### Finding S-2: `PostgresAdapter.prune_repository_snapshots` Does Not Prune `repository_snapshots` (`source_files_json` Growth)
- **Severity:** **MEDIUM**
- **Exact Files & Functions:**
  - `backend/app/services/db/postgres_adapter.py`: `PostgresAdapter.save_repository_snapshot` (lines 321–364) vs `PostgresAdapter.prune_repository_snapshots` (lines 537–560)
- **Evidence:** `save_repository_snapshot` inserts `metadata_json` + `source_files_json` (up to `20 MB`) into **both** `analysis_snapshots` and `repository_snapshots`, whereas `prune_repository_snapshots` only deletes from `analysis_snapshots`. Over time, unique commit fingerprints accumulate unboundedly in `repository_snapshots`.
- **Recommended Correction:** After deleting expired rows from `analysis_snapshots`, delete orphaned `(user_id, repository_id, fingerprint)` rows from `repository_snapshots` that are no longer referenced in `analysis_snapshots`.
- **Code Change Necessary?** **Yes.**

#### Finding S-3: `SQLiteAdapter.prune_repository_snapshots` Lacks `user_id` Isolation
- **Severity:** **MEDIUM (Dev/SQLite only; PostgreSQL is safe)**
- **Exact Files & Functions:** `backend/app/services/db/sqlite_adapter.py`: `SQLiteAdapter.prune_repository_snapshots` (lines 438–451)
- **Evidence:** `SQLiteAdapter` executes `DELETE FROM analysis_snapshots WHERE repository_id = ? AND snapshot_id NOT IN (... LIMIT ?)` without filtering by `user_id` (`PostgresAdapter` properly scopes `AND user_id = %s`).
- **Code Change Necessary?** Optional for SQLite-only deployments; PostgreSQL production adapter is properly isolated.

---

## Section 3 — GitHub OAuth End-to-End Security Audit

### Verification Matrix
- **State Randomness, Single Use & Expiry:** **PASS** — `create_oauth_authorization` (`github_oauth.py:56`) uses `secrets.token_urlsafe(32)`, 10-minute UTC expiry, and `consume_github_oauth_state` (`postgres_adapter.py:1371`) atomically reads and deletes the state row tied to `(state, user_id)`.
- **Authenticated Callback & Token Secrecy:** **PASS** — `/github/callback` (`GitHubCallbackPage.tsx`) scrubs `?code=...&state=...` from browser history via `navigate('/github/callback', { replace: true })` and posts JSON `{code, state}` with Supabase `Authorization: Bearer` header to `POST /api/github/oauth/callback`. Tokens are encrypted with `Fernet` (`GITHUB_TOKEN_ENCRYPTION_KEY`) and never written to browser storage or API responses.
- **Cancellation & Error Handling:** **PASS** — `error=access_denied` renders clean UI state without calling the exchange endpoint; invalid/replayed/cross-user state returns `400`.
- **Real GitHub OAuth Verification Status:** **NOT TESTED LIVE** — All OAuth tests in `test_p1_privacy_usage.py` and `test_final_blockers.py` mocked `httpx.post` / `httpx.get`. Live verification requires registering a GitHub OAuth App (`GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, callback `https://<domain>/github/callback`).

#### Finding O-1: No Frontend UI Trigger for GitHub Connect / Disconnect
- **Severity:** **MEDIUM (UX Completeness before Beta)**
- **Exact Files:** `frontend/src/WorkspaceHome.tsx`, `frontend/src/components/auth/UserMenu.tsx`, `frontend/src/services/api.ts`
- **Evidence:** `startGitHubOAuth`, `getGitHubOAuthStatus`, and `disconnectGitHubOAuth` exist in `api.ts`, and `/github/callback` exists in `App.tsx`, but no button in `WorkspaceHome` or `UserMenu` currently invokes `startGitHubOAuth()`.
- **Recommended Correction:** Add a clean "Connect GitHub (Private Repos)" / "Disconnect GitHub" control inside `UserMenu` or Workspace settings.
- **Code Change Necessary?** **Yes** before self-serve private-repo beta users can connect GitHub from the UI.

#### Finding O-2: Silent Fallback on `GitHubOAuthError` Decryption Failure
- **Severity:** **MEDIUM**
- **Exact File & Function:** `backend/app/services/repository_pipeline.py`: `_effective_github_client` (lines 39–49)
- **Evidence:** If `get_decrypted_user_github_token` raises `GitHubOAuthError` (e.g., rotated/mismatched `GITHUB_TOKEN_ENCRYPTION_KEY`), lines 41–42 swallow the exception (`user_token = None`) and fall back to the default `GitHubService`, surfacing a confusing `404 Repository not found` on private repositories instead of prompting re-authorization.
- **Recommended Correction:** Log a redacted `GitHubTokenDecryptError` warning and surface a clear `401`/`409` reconnect message if decryption fails for a user who has a stored token record.
- **Code Change Necessary?** **Recommended.**

---

## Section 4 — Quota Correctness Audit

### Verification Matrix
- **Concurrent Requests:** **PASS (PostgreSQL & SQLite tests)** — `reserve_monthly_quota` executes atomic `UPDATE usage_quotas SET used_count = used_count + 1 WHERE used_count < %s RETURNING used_count` in PostgreSQL (`postgres_adapter.py:1487`), verified under 8 concurrent threads in `test_final_blockers.py`.
- **Duplicate Jobs & Transient Retries:** **PASS** — Duplicate active job submission calls `release_monthly_quota` immediately when `created=False` (`jobs.py:67`), and worker retries never re-reserve quota.
- **UTC Month Rollover:** **PASS** — `current_month_key` (`quota_service.py:12`) keys by `datetime.now(timezone.utc).strftime("%Y-%m")`.

#### Finding Q-1: Quota Reservation Leaks on Unhandled Exceptions (Direct Sync Endpoints)
- **Severity:** **HIGH**
- **Exact Files & Functions:**
  - `backend/app/routes/repository.py`: `analyze` (lines 76–137), `_ask_metadata` (lines 533–581)
  - `backend/app/routes/documentation.py`: `generate` (lines 97–150)
- **Reproduction Scenario:** `reserve_monthly_quota_or_raise` increments `used_count` before calling `run_repository_analysis_pipeline`. If an unhandled error (e.g., `zipfile.BadZipFile`, `ValidationError`, or `psycopg.Error`) escapes the narrow typed `except` clauses, FastAPI returns `500` and `release_monthly_quota` is never called.
- **Observed Probe Evidence (`audit_probes.py` Probe 3):**
  `{'quota_used_after_badzip': 1}`
- **Recommended Correction:** Catch `Exception` (or track `completed = False` with `try ... finally: if not completed: release_monthly_quota(...)`) in `analyze`, `generate`, and `_ask_metadata` so any failed request releases its reservation cleanly.
- **Code Change Necessary?** **Yes.**

#### Finding Q-2: Quota Reservations Can Become Stuck If Redis Is Flushed While Jobs Are Queued
- **Severity:** **MEDIUM**
- **Exact Files & Functions:** `backend/app/routes/jobs.py` + `backend/app/worker.py`
- **Evidence:** Async job submission reserves `usage_quotas` in PostgreSQL immediately, and only `JobWorker` releases the quota on terminal failure. If Managed Redis restarts without persistence or `archon:jobs:queue` is cleared, orphaned PostgreSQL `analysis_jobs` stay `queued` without a DB-side timeout reaper releasing their reservations.
- **Recommended Correction:** Add a PostgreSQL stale-job sweep for `queued` / `processing` jobs older than e.g. `1 hour` that transitions them to `failed` and releases reserved quota.
- **Code Change Necessary?** **Yes** for long-term operational hygiene.

---

## Section 5 — Baseline Regression Verification

During this audit (with zero modifications to application code):
- Read-only empirical probes (`audit_probes.py`) executed cleanly and confirmed exact reproduction evidence for Findings **W-1**, **S-1**, and **Q-1**.
- Complete test suites prior to this read-only audit stand at:
  - Backend: `122 passed` (`pytest tests -q`)
  - Frontend unit tests: `7 passed, 0 failed`
  - Frontend build: `0` errors (`tsc -b && vite build`)

---

## Recommended Fix Priority Before General Launch

1. **Must Fix (HIGH):**
   - **W-1:** Add `lease_token` fencing to PostgreSQL `update_job`, Lua-checked `ack(job_id, lease_token)`, and a heartbeat lease-renewal loop in `JobWorker`.
   - **S-1:** Guard `prune_repository_snapshots` so snapshots referenced by active `queued`/`processing` jobs (or saved documentation) are never deleted.
   - **Q-1:** Wrap `analyze`, `generate`, and `_ask_metadata` quota reservations in a `try ... finally` rollback on unhandled exceptions.
2. **Should Fix (MEDIUM):**
   - **W-2 & Q-2:** Atomic Lua stale recovery + DB stale-job sweeper.
   - **S-2:** Cascade `prune_repository_snapshots` cleanup to orphaned rows in PostgreSQL `repository_snapshots`.
   - **O-1 & O-2:** Surface GitHub OAuth Connect/Disconnect UI button + explicit re-auth error on decryption mismatch + live GitHub OAuth staging verification.
