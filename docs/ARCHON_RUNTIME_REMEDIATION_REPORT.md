# ARCHON — QA-01 & QA-02 Runtime Remediation Report

**Date:** 2026-12-01  
**Project:** `D:\ARCHON_CP`  
**Reference:** `docs/ARCHON_FULL_QA_REPORT.md`

---

## 1. Confirmed Stale Processes

Inspection of `127.0.0.1:8000` and running Python processes confirmed:

- `PID 25456` (`D:\ARCHON_CP\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000`, started `01-12-2026 09:42:03`) — Windows venv launcher process for session background task `task-5240`.
- `PID 8292` (`D:\ARCHON_CP\backend\.python-runtime\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000`, parent `PID 25456`, started `01-12-2026 09:42:03`) — active TCP listener on `127.0.0.1:8000` running stale in-memory application code without `--reload`.
- No `python -m app.worker` process was running on the host.

---

## 2. Actions Taken

1. Terminated only the verified obsolete backend server task (`task-5240`, owning `PID 25456` / `PID 8292`) and confirmed `127.0.0.1:8000` was released.
2. Launched a single current FastAPI API server (`task-6009`, `PID 29816`) from `D:\ARCHON_CP\backend\.venv\Scripts\python.exe` bound to `http://127.0.0.1:8000`.
3. Launched the background worker (`task-6010`) from `D:\ARCHON_CP\backend\.venv\Scripts\python.exe -m app.worker` sharing the same `.venv`, PostgreSQL (`archon-postgres`), and Redis (`archon-redis`).
4. Verified live API routes (unauthenticated + authenticated `TestClient`), verified live worker dequeue/execution/completion/Redis ACK using a safe isolated synthetic job against `https://github.com/octocat/Hello-World`, and cleaned up all synthetic test rows afterward without touching existing user data or resetting any database.
5. Created `backend/Dockerfile` and updated `compose.yaml` with `api` and `worker` services under `profiles: ["app"]` with healthchecks and `service_healthy` dependencies on `postgres` and `redis`, preserving `archon_pgdata` and `archon_redisdata`.

---

## 3. Active Runtime Processes

| Component | Task ID | Executable / Command | Status |
|---|---|---|---|
| **FastAPI API** | `task-6009` | `D:\ARCHON_CP\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000` (server `PID 29816`) | Running on `http://127.0.0.1:8000` |
| **Background Worker** | `task-6010` | `D:\ARCHON_CP\backend\.venv\Scripts\python.exe -m app.worker` (`RedisJobQueue`) | Running; connected to PostgreSQL & Redis |
| **Frontend Vite Dev Server** | `task-5875` | `npm run dev -- --port 5173` | Running on `http://localhost:5173/` |
| **PostgreSQL (`archon-postgres`)** | Docker | `postgres:17` (`127.0.0.1:5433->5432`) | Healthy |
| **Redis (`archon-redis`)** | Docker | `redis:7-alpine` (`127.0.0.1:6379->6379`) | Healthy |

---

## 4. Route Verification Results

### Live Unauthenticated Probes (`http://127.0.0.1:8000`)

| Method & Path | Observed Status | Response / Behavior |
|---|---|---|
| `GET /api/health` | **HTTP 200** | `{"status":"ok"}` |
| `GET /api/health/live` | **HTTP 200** | `{"status":"alive"}` |
| `GET /api/health/ready` | **HTTP 200** | `{"status":"ready","checks":{"database":"ok","redis":"ok"}}` |
| `GET /api/usage/summary` | **HTTP 401** | Rejected unauthenticated request cleanly |
| `GET /api/github/oauth/status` | **HTTP 401** | Rejected unauthenticated request cleanly |

### Authenticated Probe (`TestClient` with synthetic `UserContext`)

| Method & Path | Observed Status | Observed Response |
|---|---|---|
| `GET /api/health` | **HTTP 200** | `{"status": "ok"}` |
| `GET /api/health/live` | **HTTP 200** | `{"status": "alive"}` |
| `GET /api/health/ready` | **HTTP 200** | `{"status": "ready", "checks": {"database": "ok", "redis": "ok"}}` |
| `GET /api/usage/summary` | **HTTP 200** | Valid `UsageSummaryResponse` (`limits: {200, 200, 1000}`) |
| `GET /api/github/oauth/status` | **HTTP 200** | `{"connected": False, "configured": False, "encryption_configured": False, ...}` |

---

## 5. Live Worker Verification

- Enqueued a safe synthetic `analyze` job (`e73fc6d2-a28b-459d-b5a1-9e8d2d49d56d`, synthetic UUID `b19541d7-c197-4f93-9e88-bca1be61cfc7`, repository `https://github.com/octocat/Hello-World`) into PostgreSQL and `RedisJobQueue`.
- Live worker (`task-6010`) dequeued the job via `RedisJobQueue`, fetched repository metadata/languages/archive from GitHub, completed analysis in `4253ms` (`worker.analyze:completed`), cleared `lease_token` (`None`), and acknowledged Redis (`processing` list & `lease` ZSET entries removed).
- Cleaned up synthetic test rows afterward (`snapshots_deleted: 1`, `analyses_deleted: 1`, `jobs_deleted: 1`).

---

## 6. Environment Configuration Audit (`backend/.env`)

| Variable | Status | Notes |
|---|---|---|
| `POSTGRES_DATABASE_URL` | **SET** | Configured |
| `DATABASE_URL` | **SET** | Configured |
| `GEMINI_API_KEY` | **SET** | Configured |
| `SUPABASE_URL` | **SET** | Configured |
| `ENVIRONMENT` | **MISSING/EMPTY** | Defaults to `development`; set `production` in staging/prod. |
| `CORS_ORIGINS` | **MISSING/EMPTY** | Defaults to `FRONTEND_URL` (`http://localhost:5173`); set explicit staging/prod origin(s). |
| `REDIS_URL` | **MISSING/EMPTY** | Defaults to `redis://127.0.0.1:6379/0`; set explicitly for staging/prod. |
| `GITHUB_OAUTH_CLIENT_ID` | **MISSING/EMPTY** | Must be configured manually from your GitHub OAuth App to enable private repo OAuth. |
| `GITHUB_OAUTH_CLIENT_SECRET` | **MISSING/EMPTY** | Must be configured manually from your GitHub OAuth App. |
| `GITHUB_OAUTH_REDIRECT_URI` | **MISSING/EMPTY** | Defaults to `http://localhost:5173/github/callback`; set staging/prod callback URL. |
| `GITHUB_TOKEN_ENCRYPTION_KEY` | **MISSING/EMPTY** | Must be generated manually (32-byte URL-safe base64 Fernet key) for encrypted GitHub token storage. |

---

## 7. Regression Tests & Compose Validation

- `docker compose --profile app config --quiet` → **Valid (`compose.yaml valid`)**.
- `.\.venv\Scripts\python.exe -m pytest tests/test_health.py tests/test_p0_reliability.py tests/test_p1_privacy_usage.py tests/test_critical_remediation.py tests/test_final_blockers.py -q` → **27 passed, 1 warning in 32.50s**.

---

## 8. Remaining Blockers

1. **Manual GitHub OAuth & Staging Secrets (`QA-03`):** `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, and a valid Fernet `GITHUB_TOKEN_ENCRYPTION_KEY` (plus explicit `ENVIRONMENT`, `CORS_ORIGINS`, `REDIS_URL`, and `GITHUB_OAUTH_REDIRECT_URI` for staging) must be configured manually in `backend/.env` before private repository OAuth can operate.
2. **Live Browser & External Integration QA:** Visual inspection across desktop/tablet/mobile viewports and live Supabase/Google/GitHub OAuth browser E2E walkthroughs remain pending until Chrome remote debugging / manual browser testing is run.
