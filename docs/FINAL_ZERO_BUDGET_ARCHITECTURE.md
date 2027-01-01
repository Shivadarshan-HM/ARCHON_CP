# ARCHON — Final Zero-Budget Architecture & Deployment Blueprint

**Date:** 2026-12-01  
**Project:** `D:\ARCHON_CP`  
**Decision:** **CONDITIONAL GO** (Strictly ₹0, zero credit cards, public-repository private beta for 5–10 developers)

---

## 1. Selected ₹0 Architecture (No Credit Cards Anywhere)

### Primary Recommended Stack (Cloud-Hosted)

```text
  [ 5–10 Beta Developers ]
            │
            ├─── Auth / Recovery ───────▶ [ Supabase Auth Free ] (50k MAU, ES256 JWKS, No Card)
            │
            └─── Static React/Vite SPA ─▶ [ Cloudflare Pages Free ] (Unlimited BW, No Card)
                                                   │
                                                   ▼  (HTTPS + Bearer JWT)
                                    [ Render Free Web Service ] (512 MB RAM, 750 hrs/mo, No Card)
                                     ┌──────────────────────────────────────────────┐
                                     │  Single Combined Process / Container         │
                                     │   ├─ FastAPI (uvicorn, 1 worker)             │
                                     │   └─ Embedded JobWorker thread (30s backoff) │
                                     └───────────┬──────────────────────┬───────────┘
                                                 │                      │
                                                 ▼                      ▼
                                 [ Neon PostgreSQL Free ]     [ Upstash Redis Free ]
                                 (1 GB, 100 CU-hr, No Card)   (500k cmds/mo, No Card)
                                                 │
                                                 ▼
                                 [ Google AI Studio Gemini Free (Tier 0, No Billing) ]
```

### Alternative Temporary Stack (Self-Hosted Workstation During Live Beta Sessions)
- **Frontend:** Cloudflare Pages Free (`https://<beta-pages>.pages.dev`)
- **Backend + Worker + DB + Redis:** Developer workstation running local Docker (`archon-postgres`, `archon-redis`) + `uvicorn` + `python -m app.worker` (16+ GB RAM, zero PaaS sleep, zero Neon/Upstash quotas)
- **Public HTTPS Tunnel:** **Tailscale Funnel** (Personal Free, no card) or **ngrok Free** (1 static domain, no card; requires `ngrok-skip-browser-warning` header from `api.ts`).
- **Compromise:** Backend is offline whenever the developer's workstation sleeps, restarts, or disconnects; exposes a public tunnel into the host network (must bind Postgres/Redis strictly to `127.0.0.1` and run behind CORS/rate limits).

---

## 2. Preserved Security & Reliability Guarantees

Under both architectures, the following existing protections remain 100% intact:
- **Authentication:** Supabase `ES256` JWKS signature, issuer, audience, and UUID `sub` validation (`SupabaseAuthVerifier`).
- **Multi-Tenant Isolation:** Strict per-`user_id` partitioning across workspaces, repositories, snapshots, documentation, jobs, and usage quotas.
- **Encrypted Secrets:** Fernet AEAD (`GitHubTokenCipher`) for any stored tokens; zero secrets in frontend builds; `.env` & secret redaction in analysis/Ask ARCHON.
- **Durable At-Least-Once Jobs:** `RedisJobQueue` (`BLMOVE` + Lua fencing lease tokens + atomic recovery) + `JobWorker` heartbeat renewal + graceful `SIGTERM` shutdown.
- **SSRF & Archive Bounds:** Strict `https://github.com/{owner}/{repository}` allowlist + streaming archive size enforcement.

---

## 3. Required Code & Configuration Changes Before Deploying on Render Free

*(Audit findings only — not modified during this audit.)*

1. **Single-Process Embedded Worker Mode (`backend/app/main.py`, `backend/app/worker.py`, `backend/app/config.py`):**
   - Add `ENABLE_EMBEDDED_WORKER: bool = False` setting so Render Free (512 MB RAM, no separate worker tier) can start `JobWorker` in a daemon thread sharing `DocumentationStore` and `PostgresAdapter` pool (`max_pool=4`) with graceful shutdown on FastAPI `lifespan` exit, saving `~100 MB` RAM and half the DB connections.
2. **Upstash & Neon-Friendly Worker Polling (`backend/app/worker.py`, `backend/app/services/job_queue.py`):**
   - Add adaptive idle sleep (`2s -> 10s -> 30s`) or `20s` poll timeout and run DB/Redis `recover_abandoned_jobs()` only once every `300s` (and on startup) or only when Redis `processing_key` is non-empty. Keeps Upstash usage `<= ~160k commands/month` (vs. `~2.07M` currently) and lets Neon auto-suspend after 5 min when idle.
3. **512 MB RAM & 1 GB Storage Safety Bounds (`backend/app/config.py`, `backend/app/services/github_service.py`):**
   - Expose `MAX_ARCHIVE_BYTES` in `Settings` (set to `25_000_000` or `30_000_000` bytes for 512 MB Render Free).
   - Set `ANALYSIS_MAX_CONCURRENCY=1`, `SNAPSHOT_RETENTION_KEEP=3`, `DOCUMENTATION_CONTEXT_MAX_CHARS=30000`.
   - Confirm `PostgresAdapter` compatibility with Neon PgBouncer (`prepare_threshold=None` if needed on pooled endpoints).
4. **Zero-Cost Gemini Quotas & Privacy Restriction:**
   - Set `USAGE_MONTHLY_ANALYZE_LIMIT=25`, `USAGE_MONTHLY_DOCUMENTATION_LIMIT=10`, `USAGE_MONTHLY_ASK_LIMIT=50`, `RATE_LIMIT_ANALYZE_PER_USER=3`, `RATE_LIMIT_DOCUMENTATION_PER_USER=2`, `RATE_LIMIT_ASK_PER_USER=6`.
   - Keep `GITHUB_OAUTH_CLIENT_ID` unset (public repositories only) so proprietary private source code is not sent to Gemini Free Tier (where prompts/outputs may be used by Google for product improvement).
5. **Frontend SPA Routing & Cold-Start Resilience (`frontend/public/_redirects`, `frontend/src/services/api.ts`):**
   - Add `/* /index.html 200` for Cloudflare Pages client-side routing.
   - Retry initial `GET` requests cleanly once if Render is waking from its 15-minute sleep (`30–60s` cold boot).

---

## 4. Exact Free-Tier Go-Live Checklist (Sequential)

1. Implement the 5 minimal adjustments in Section 3 and run `pytest tests -v` + `npm run build`.
2. Provision **Neon Free** (copy `-pooler` Postgres URL, no card) and **Upstash Redis Free** (copy `rediss://` URL, no card).
3. Verify **Supabase Auth Free** URL config (`Site URL` + `/dashboard`, `/reset-password` redirects) and confirm no card is attached.
4. Create **Google AI Studio Free (Tier 0)** API key with **no Cloud Billing project linked**.
5. Deploy **Render Free Web Service** (set `PORT`, `ENABLE_EMBEDDED_WORKER=true`, `ENVIRONMENT=production`, explicit `CORS_ORIGINS=https://<your-pages-domain>`, all secrets) and verify `GET /api/health/ready` returns `200`.
6. Deploy **Cloudflare Pages** (`npm run build` → `dist`, `VITE_API_BASE_URL=https://<your-render-service>.onrender.com`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`).
7. Run smoke test across `/login`, `/forgot-password`, `/reset-password`, `/dashboard`, and one small public repository (`https://github.com/octocat/Hello-World`).
