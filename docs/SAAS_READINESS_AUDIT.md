# ARCHON — SaaS Production Readiness Audit

**Date:** 2026-12-01  
**Scope:** `D:\ARCHON_CP` (Full-stack audit: FastAPI backend, React/Vite frontend, PostgreSQL/SQLite persistence, Supabase Auth, GitHub ingestion, Gemini AI pipeline)  
**Verdict:** **NOT PRODUCTION-READY FOR PAID SAAS.** ARCHON is a strong, well-tested single-node/college-to-beta application with solid core intelligence and multi-tenant database scoping, but it has critical SaaS blockers around rate limiting, usage/cost controls, async job execution, data deletion, and per-user GitHub OAuth.

---

## 1. Executive Summary

- **Automated Test Results (Observed):**
  - **Backend (`pytest tests -q`):** **104 passed** (2 warnings) in `70.19s`.
  - **Frontend (`node --test test/authIntegration.test.js test/graph3dLayout.test.js`):** **7 passed, 0 failed**.
- **Strengths:** Strict ES256 Supabase JWKS verification, `user_id`-scoped PostgreSQL persistence (`PostgresAdapter`), SSRF-hardened GitHub URL parsing, zip-slip/binary/sensitive-file filtering, secret redaction in Ask ARCHON snapshots, and evidence-grounded documentation/Q&A validation.
- **Blocking Gaps:** No API rate limiting or per-user AI/analysis quotas, synchronous long-running HTTP handlers (`analyze`, `generate`, `ask`) holding full archives in RAM, no user/repository deletion endpoints (`DELETE`), single shared server `GITHUB_TOKEN`, and no billing/subscription or observability stack.

---

## 2. Working Features

1. **Authentication & Session Handling:**
   - Supabase Auth (Email/Password + Google OAuth PKCE) in frontend (`frontend/src/contexts/AuthContext.tsx`, `frontend/src/services/api.ts`).
   - Backend ES256 JWKS verification with key-rotation refresh cooldown (`backend/app/core/auth.py`).
2. **GitHub Repository Ingestion & Safety:**
   - Strict `https://github.com/{owner}/{repository}` validation (`backend/app/services/github_service.py`: `parse_github_url`), preventing SSRF and arbitrary URLs.
   - Safe archive extraction (`backend/app/services/repository_analyzer.py`: `safe_extract`) with `MAX_FILES = 10_000`, `MAX_TOTAL_UNCOMPRESSED_BYTES = 100 MB`, `MAX_FILE_BYTES = 2 MB`, binary skipping, and sensitive file exclusion (`.env*`, `*.pem`, `*.key`, `credentials.json`, etc.).
3. **Codebase Intelligence & Visualization:**
   - Language/tech-stack detection, AST/source analysis, dependency graph, knowledge graph, deployment graph, execution flows, and System Universe 3D/2D visualization (`frontend/src/components/SystemUniverse.tsx`).
4. **AI Documentation & Ask ARCHON:**
   - Multi-pass documentation synthesis + Gemini generation (`backend/app/services/documentation_generator.py`) and ZIP export.
   - Snapshot-backed Ask ARCHON Q&A (`backend/app/services/ask_archon.py`) with secret redaction (`_redact_source_secrets`) and citation validation.
5. **Multi-Tenant Workspace Persistence:**
   - `user_id`-scoped analyses, snapshots, documentation, and workspaces in PostgreSQL (`backend/app/routes/workspace.py`, `backend/app/services/db/postgres_adapter.py`).

---

## 3. Incomplete Features (for Paid SaaS)

- **Private Repository Access per User:** `GitHubService` (`backend/app/routes/repository.py:46`, `documentation.py:46`) uses a single server-wide `settings.github_token`; users cannot connect their own GitHub OAuth token for private repos.
- **Data Deletion & Account Offboarding:** Zero `DELETE` endpoints exist across `backend/app/routes/` for deleting a repository analysis, snapshot, documentation set, or user account.
- **Usage Tracking, Quotas & Billing:** No per-user token/analysis metering, plan tiers, or payment/subscription enforcement.
- **Background Job Queue:** Analysis and documentation generation run synchronously inside HTTP requests rather than via an async worker queue with progress polling/webhooks.

---

## 4. Critical Security Issues

| ID | Severity | Issue | Location / Evidence |
|---|---|---|---|
| SEC-1 | **P0** | **No Rate Limiting on Costly Endpoints:** `/api/repository/analyze`, `/api/documentation/generate`, and `/api/repository/{id}/ask` have no rate limiter (`slowapi` or gateway throttling). Any authenticated user can exhaust Gemini API quota and GitHub API rate limits. | `backend/app/routes/repository.py`, `documentation.py` |
| SEC-2 | **P1** | **Legacy Default User Fallback in `analyze`:** `if not isinstance(user, UserContext): user = UserContext(id=UUID("00000000-..."))` silently falls back to a shared UUID if dependency injection is bypassed in tests/misconfiguration. | `backend/app/routes/repository.py:59-60` |
| SEC-3 | **P1** | **No User Data Deletion (`DELETE`) Endpoints:** Users cannot delete their stored snapshots, source excerpts, or workspace data (GDPR/privacy blocker). | `backend/app/routes/workspace.py`, `repository.py`, `documentation.py` |
| SEC-4 | **P1** | **Shared Server `GITHUB_TOKEN`:** All users share one GitHub token (`settings.github_token`), creating a shared rate-limit blast radius and preventing safe per-tenant private repo access. | `backend/app/routes/repository.py:46` |
| SEC-5 | **P2** | **Single-Origin CORS Configuration:** `allow_origins=[settings.frontend_url]` (`http://localhost:5173` by default) will break if accessed via `127.0.0.1` or multiple production domains without explicit multi-origin config. | `backend/app/main.py:15-21` |

---

## 5. Reliability Issues

| ID | Severity | Issue | Location / Evidence |
|---|---|---|---|
| REL-1 | **P0** | **Synchronous Long-Running Requests:** `analyze` (downloads up to 500 MB ZIP, extracts up to 100 MB, parses ASTs) and `generate` (Gemini multi-pass) block FastAPI worker threads, risking HTTP timeouts (reverse proxies typically time out at 30–60s) and worker starvation. | `backend/app/routes/repository.py:55`, `documentation.py:84` |
| REL-2 | **P0** | **Unbounded In-Memory Cache (`_analyses`):** `_analyses: dict[tuple[UUID, str], RepositoryMetadata] = {}` grows indefinitely in RAM per worker process with no TTL/LRU eviction and is not shared across multiple workers. | `backend/app/routes/repository.py:45` |
| REL-3 | **P1** | **Fail-Fast DB Startup Crash:** `DocumentationStore(get_settings().database_url)` initializes at module import time (`repository.py:47`, `workspace.py:17`, `documentation.py:45`). If PostgreSQL is momentarily unavailable at boot, the app crashes with `ConnectionTimeout` instead of retrying or serving `/api/health` degraded. | `backend/app/routes/repository.py:47` |
| REL-4 | **P2** | **No Structured Error Tracking / Alerting:** Exceptions rely on default Uvicorn logs; no Sentry/OpenTelemetry or structured JSON logging for production incident triage. | `backend/app/main.py` |

---

## 6. Performance Bottlenecks

- **Full Archive in RAM (`archive: bytes`):** `GitHubService.download_archive` loads up to `500 MB` into memory per concurrent analysis request (`github_service.py:86`), then `safe_extract` extracts up to `100 MB` / `10,000` files to temp disk. Concurrent users can OOM a small container.
- **Snapshot JSON Blobs in PostgreSQL:** `analysis_snapshots` stores full `metadata_json` and `source_files_json` (up to `20 MB` per snapshot in `ask_archon.py:16`), which increases DB I/O and backup size as users scale.
- **Frontend Bundle Size:** `npm run build` reported `dist/assets/index-BKuq9M9_.js` at `2,685.30 kB` (`800.24 kB` gzip) — needs route/vendor code-splitting for faster initial load.

---

## 7. Estimated Infrastructure & AI Cost Factors

*(Note: Actual unit prices depend on chosen cloud/Gemini tier; listed below are the concrete architectural cost drivers observed in code.)*

- **AI API Calls (`gemini-flash-lite-latest`, `DOCUMENTATION_CONTEXT_MAX_CHARS = 50,000`):**
  - Each `documentation/generate` call sends up to `50,000` chars (~12k–15k input tokens) per generation/synthesis pass, with `gemini_retry_attempts = 2`.
  - Each `ask` call sends up to `50,000` chars of numbered source/evidence context.
  - **Mitigation already present:** Fingerprint-based snapshot & documentation caching (`archive_fingerprint`, `documentation_cache_fingerprint`) avoids repeat AI calls for unchanged repos.
- **Compute & Memory:** Synchronous `500 MB` archive buffering + AST parsing requires at least **2–4 GB RAM** per worker under concurrent load unless moved to streaming + background workers.
- **Database Storage:** Up to `20 MB` `source_files_json` per analyzed repository snapshot in PostgreSQL; needs retention/pruning policies for free-tier users.

---

## 8. Production Deployment Blockers

1. **P0 — Rate Limiting & Abuse Protection:** Must cap requests per user/IP on `/analyze`, `/generate`, and `/ask`.
2. **P0 — Async Background Worker Queue:** Move repository download/analysis and Gemini doc generation off synchronous HTTP request threads.
3. **P0 — Memory & Cache Bounds:** Replace unbounded `_analyses` dict and in-memory `500 MB` archive buffering with streaming/disk-backed processing and bounded/shared caching.
4. **P1 — User Data Deletion & Retention:** Implement `DELETE` endpoints for repositories, snapshots, and user accounts.
5. **P1 — Usage Metering & Plan Quotas:** Track analyses/tokens per `user_id` before onboarding paid users.

---

## 9. Recommended Priorities

- **P0 (Critical Blockers — Fix First):**
  1. Add per-user/IP rate limiting on `/api/repository/analyze`, `/api/documentation/generate`, and `/api/repository/*/ask`.
  2. Offload `analyze` and `generate` to an async background job queue with status polling.
  3. Remove unbounded `_analyses` in-memory dict (rely on DB + bounded TTL cache) and stream archive downloads to disk.
- **P1 (Must Fix Before Beta):**
  1. Add `DELETE` endpoints for user workspace/repository/snapshot data.
  2. Remove the `00000000-...` fallback `UserContext` in `repository.py:59`.
  3. Add per-user usage tracking (analyses/day, AI calls/month) and structured JSON logging + error monitoring.
- **P2 (Important Improvements):**
  1. Support per-user GitHub OAuth tokens for private repositories.
  2. Code-split the frontend Vite bundle (`2.68 MB` -> lazy-loaded routes/3D views).
  3. Support configurable multi-origin CORS (`CORS_ORIGINS` list).
- **P3 (Future Enhancements):**
  1. Stripe/billing integration, team workspaces/RBAC, and automated snapshot retention tiers.
