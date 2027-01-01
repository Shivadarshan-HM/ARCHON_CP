# ARCHON — P1 SaaS Privacy, Ownership & Usage Controls Implementation Report

**Date:** 2026-12-01  
**Project:** `D:\ARCHON_CP`  
**References:**
- [SAAS_READINESS_AUDIT.md](file:///d:/ARCHON_CP/docs/SAAS_READINESS_AUDIT.md)
- [P0_SAAS_RELIABILITY_IMPLEMENTATION_REPORT.md](file:///d:/ARCHON_CP/docs/P0_SAAS_RELIABILITY_IMPLEMENTATION_REPORT.md)

---

## 1. Phase 0 — P0 Regression & Fail-Safe Verification

- **P0 Baseline Tests:** `pytest tests -q` passed (`111 passed`), frontend tests passed (`7 passed`), production build passed (`0` errors), Redis responded `ping() == True`, and `JobWorker` initialized cleanly against `RedisJobQueue` + `PostgresAdapter`.
- **Production Redis Fail-Safe Fix:** Updated `RateLimiter` (`backend/app/services/rate_limiter.py`) and `get_job_queue` / `RedisJobQueue` (`backend/app/services/job_queue.py`) so that when `ENVIRONMENT=production`, missing `REDIS_URL` or unreachable Redis fails safely (`HTTP 503` / `RuntimeError`) instead of silently degrading to per-process in-memory state.

---

## 2. Phase 1 — Legacy User Fallback Removal

- Inspected `backend/app/routes/repository.py` and removed the legacy fallback UUID (`00000000-0000-0000-0000-000000000001` / `00000000-0000-0000-0000-000000000000`).
- `analyze` now enforces `isinstance(user, UserContext) and isinstance(user.id, UUID)`, raising HTTP `401 Unauthorized` on missing or malformed user context.
- Updated `tests/test_repository_integration.py` to test `/api/repository/analyze` via FastAPI `TestClient(app)` with proper dependency context instead of bypassing `Depends`.

---

## 3. Phase 2 — Ownership-Checked Data Deletion & Privacy

Added ownership-checked deletion (`WHERE ... AND user_id = ...`) across `BaseDatabaseAdapter`, `PostgresAdapter`, `SQLiteAdapter`, `DocumentationStore`, and REST endpoints:

| Endpoint | Scope & Behavior | Safeguard |
|---|---|---|
| `DELETE /api/repository/{owner}/{repository}/snapshots/{snapshot_id}` (and `/{repository_id}/snapshots/{snapshot_id}`) | Deletes snapshot, embedded source excerpts (`source_files_json`), linked snapshot documentation, and updates/cleans `repository_snapshots` & `repository_analyses`; clears `_analyses` cache | Verified `user_id` ownership (`404` across tenants) |
| `DELETE /api/repository/{owner}/{repository}` (and `/{repository_id}`) | Deletes repository snapshots, documentation, synthesis passes, `repository_analyses`, and active/completed repository jobs; clears `_analyses` cache | Verified `user_id` ownership (`404` across tenants) |
| `DELETE /api/documentation/{document_id}` | Deletes generated documentation owned by `user_id` | Verified `user_id` ownership (`404` across tenants) |
| `DELETE /api/workspace?confirm=true` | Deletes all user-owned workspace content, snapshots, documentation, jobs, GitHub tokens/OAuth states, and `user_workspaces` row while preserving `usage_events` ledger | Requires `?confirm=true` (`400` without confirmation); does **not** delete Supabase Auth identity |

---

## 4. Phase 3 — Per-User GitHub OAuth & Encrypted Token Storage

Implemented in `backend/app/services/github_oauth.py` and `backend/app/routes/github_oauth.py`:

- **OAuth Endpoints:**
  - `GET /api/github/oauth/status` — reports connection status, OAuth configuration, `encryption_configured`, `github_login`, and `scope` (never returns tokens).
  - `POST /api/github/oauth/authorize` — validates encryption key setup first, generates cryptographically random `state` bound to `user_id` with 10-minute TTL (`github_oauth_states`), returns GitHub authorize URL (`repo` scope only when private repos requested, else `read:user`).
  - `GET /api/github/oauth/callback` — requires authenticated `UserContext`, atomically consumes `(state, user_id)` (blocking CSRF, replay, and cross-user state hijacking), exchanges code, encrypts access token with `cryptography.fernet.Fernet` (`GITHUB_TOKEN_ENCRYPTION_KEY`), and persists under `user_id`.
  - `DELETE /api/github/oauth/disconnect` — revokes/deletes the user's stored token row.
- **Request-Scoped Isolation (`repository_pipeline.py` & `github_service.py`):** `_effective_github_client` decrypts only the requesting `user_id`'s token for that operation, including private-archive `Authorization` headers when downloading from GitHub without mutating shared singletons or exposing tokens across tenants.
- **Security Note / Blocker:** Requires operator-supplied `GITHUB_TOKEN_ENCRYPTION_KEY` (32-byte URL-safe base64 Fernet key). If unset or invalid, the backend fails closed (`503`) rather than storing plaintext tokens. KMS envelope rotation is not yet implemented and should be paired with production secrets management (AWS KMS / GCP KMS / Vault) before enterprise launch.

---

## 5. Phase 4 — Usage Metering

Implemented in `usage_events` (`PostgresAdapter`, `SQLiteAdapter`, `DocumentationStore`) and `backend/app/routes/usage.py`:

- Tracks `analyze`, `documentation`, and `ask` operations with `status` (`completed` | `failed`), `repository_id`, `input_tokens`, `output_tokens`, `total_tokens` (captured from Gemini `usage_metadata` in `ask_archon.py` and `documentation_generator.py`), `duration_ms`, and `created_at`.
- **Duplicate Prevention:** Enforces `UNIQUE (user_id, operation, idempotency_key)` where background jobs use `idempotency_key=job_id` recorded only on terminal `completed` / `failed` outcomes, preventing duplicate billing events on transient retries.
- **Separation:** Stored independently from workspace data (`repository_snapshots` / `user_workspaces`), surviving `DELETE /api/workspace`.
- **Protected Summary Endpoint:** `GET /api/usage/summary` (authenticated via `get_current_user`) returns user totals and configured monthly limits (`USAGE_MONTHLY_ANALYZE_LIMIT`, `USAGE_MONTHLY_DOCUMENTATION_LIMIT`, `USAGE_MONTHLY_ASK_LIMIT`). Payment processing intentionally omitted.

---

## 6. Phase 5 — Structured Logging & Sensitive-Data Redaction

Implemented in `backend/app/core/logging_utils.py`, `backend/app/main.py`, and `backend/app/worker.py`:

- Added `StructuredJsonFormatter`, `log_operation(...)`, and FastAPI request middleware (`X-Request-ID` propagation + duration/outcome/error-category structured JSON logs).
- `redact_sensitive_data` / `redact_sensitive_text` strips sensitive keys (`api_key`, `access_token`, `client_secret`, `password`, `source_code`, `raw_source`, `content`, etc.) and regex secret patterns (`Bearer ...`, `AIza...`, `gh[pousr]_...`, `github_pat_...`, `sb_secret_...`).

---

## 7. Environment Variables & Database Migrations

### New Environment Variables (`backend/app/config.py`, `backend/.env.example`)
- `ENVIRONMENT` (`development` | `production`)
- `GITHUB_OAUTH_CLIENT_ID`
- `GITHUB_OAUTH_CLIENT_SECRET`
- `GITHUB_OAUTH_REDIRECT_URI`
- `GITHUB_TOKEN_ENCRYPTION_KEY`
- `USAGE_MONTHLY_ANALYZE_LIMIT` (default `200`)
- `USAGE_MONTHLY_DOCUMENTATION_LIMIT` (default `200`)
- `USAGE_MONTHLY_ASK_LIMIT` (default `1000`)

### Idempotent Database Migrations
Executed non-destructively in `PostgresAdapter.initialize()` and `SQLiteAdapter.initialize()`:
- `github_oauth_states(state PK, user_id, expires_at, created_at)`
- `github_tokens(user_id PK, encrypted_token, github_login, scope, created_at, updated_at)`
- `usage_events(event_id PK, user_id, operation, status, idempotency_key, repository_id, input_tokens, output_tokens, total_tokens, duration_ms, created_at, UNIQUE (user_id, operation, idempotency_key))`
- SQLite tables `repository_analyses`, `repository_snapshots`, `analysis_snapshots`, `documentation` safely add nullable `user_id TEXT` column if missing.

---

## 8. Test Results

Ran all suites after the final edit:

- **P1 Privacy, OAuth, Usage & Logging Suite (`pytest tests/test_p1_privacy_usage.py -q`):** **6 passed** (`5.99s`).
- **Full Backend Suite (`pytest tests -q`):** **`117 passed`** (`2` existing Starlette/PyJWT test-helper warnings) in `89.61s`.
- **Frontend Tests (`node --test test/authIntegration.test.js test/graph3dLayout.test.js`):** **`7 passed, 0 failed`**.
- **Frontend Production Build (`npm run build`):** `tsc -b && vite build` succeeded with `0` errors.

---

## 9. Remaining Blockers Before Paid Production Launch

- **Payment & Hard Quota Enforcement:** `usage_events` tracks and summarizes usage/limits, but hard quota blocking and Stripe/billing checkout remain P2/P3 out of scope for P1.
- **Production KMS Key Rotation:** `GITHUB_TOKEN_ENCRYPTION_KEY` uses single-key `Fernet` AEAD; production key rotation and KMS-backed envelope encryption are not yet wired.
- **Supabase Identity Offboarding:** `DELETE /api/workspace?confirm=true` deletes all ARCHON database workspace records for the user, while Supabase Auth identity removal requires a dedicated privileged Admin API / edge-function workflow.
- **Object Storage Offloading:** Snapshot `source_files_json` remains in PostgreSQL up to `20 MB` per snapshot rather than S3/GCS.

---

## 10. Deployment Instructions

1. Configure all required environment variables in production secrets management (`DATABASE_URL`, `REDIS_URL`, `ENVIRONMENT=production`, `SUPABASE_URL`, `GEMINI_API_KEY`, `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, `GITHUB_OAUTH_REDIRECT_URI`, and a generated 32-byte URL-safe base64 `GITHUB_TOKEN_ENCRYPTION_KEY`).
2. Start managed PostgreSQL and Redis (or `docker compose up -d postgres redis` for local validation).
3. Run API tier (`uvicorn app.main:app --host 0.0.0.0 --port 8000`) and dedicated worker tier (`python -m app.worker`).
4. Build and serve frontend static bundle (`npm run build` -> `frontend/dist`) with `VITE_API_BASE_URL` pointing to the HTTPS API endpoint.
