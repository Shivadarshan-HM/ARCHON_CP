# ARCHON — ₹0 Free-Tier Deployment Plan (5–10 Developer Private Beta)

**Date:** 2026-12-01  
**Budget Cap:** **₹0** (No credit card attached to any service)

---

## 1. Recommended Zero-Cost Architecture

```text
  [ Beta User Browser ]
           │
           ├─── Auth (PKCE / OAuth / Reset) ──▶ [ Supabase Auth (Free: 50k MAU, No Card) ]
           │
           └─── Static SPA (HTTPS) ───────────▶ [ Cloudflare Pages (Free: Unlimited BW, No Card) ]
                                                        │
                                                        ▼  (HTTPS + Bearer JWT)
                          [ Hugging Face Docker Space (CPU Basic: 2 vCPU, 16 GB RAM, No Card) ]
                          ┌─────────────────────────────────────────────────────────────────┐
                          │  Container Supervisor (Port 7860)                               │
                          │   ├─ FastAPI API (uvicorn app.main:app --port 7860)             │
                          │   └─ Durable Worker (python -m app.worker, 120s reaper / backoff)│
                          └──────────────┬──────────────────────────────────┬───────────────┘
                                         │                                  │
                                         ▼                                  ▼
                 [ Neon PostgreSQL (Free: 1 GB, No Card) ]    [ Upstash Redis (Free: 500k/mo, No Card) ]
                                         │
                                         ▼
                 [ Google AI Studio Gemini API (Tier 0 Free: No Billing Linked) ]
```

### Why This Exact Stack Works at ₹0
1. **Zero Credit Cards Required Anywhere:** Cloudflare Pages, Hugging Face Spaces, Neon, Upstash, Supabase, and Google AI Studio Tier 0 all allow signup and production operation **without entering payment information**, making silent ₹1+ overage charges **impossible**.
2. **16 GB RAM Eliminates Repo-Clone OOMs:** Unlike Render/Koyeb (512 MB RAM), Hugging Face Spaces CPU Basic provides **16 GB RAM and 2 vCPU**, safely running both `uvicorn` and `app.worker` alongside AST parsing and zip extraction.
3. **No 7-Day Database Deletion/Pause Trap:** Storing Postgres on **Neon Free** (1 GB, auto-wake in ~300ms) avoids Render Postgres's 30–90 day expiration and Supabase's 7-day SQL inactivity hard pause on app data. *(Note: Supabase Auth still needs a lightweight keep-alive SQL query once every few days or manual unpause if totally idle for >7 days.)*

---

## 2. Exact Deployment Sequence (After Implementing Required Code Prep)

### Step 0 — Pre-Deployment Code Prep (Do First)
1. Apply the idle-polling & reaper-interval fix in `backend/app/worker.py` so idle Redis usage stays `< 150k commands/month` (verified safe inside Upstash's `500k/mo` limit).
2. Add combined container startup script (`uvicorn` + `python -m app.worker` on `$PORT`, default `7860`) and `frontend/public/_redirects` (`/* /index.html 200`).
3. Lower `MAX_ARCHIVE_BYTES` to `50_000_000` (50 MB) and configure beta quotas.
4. Run full `pytest tests -v` and `npm run build` locally to confirm zero regressions.

### Step 1 — Provision Supabase Auth Project (₹0)
1. Use existing Supabase project (`SUPABASE_URL`) — confirm **NO billing/card** is attached.
2. Under **Authentication → URL Configuration**:
   - Set **Site URL** to `https://<your-pages-domain>`
   - Add **Redirect URLs**: `https://<your-pages-domain>/dashboard`, `https://<your-pages-domain>/reset-password`, `https://<your-pages-domain>/github/callback`.
3. Copy `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (never use `service_role` / `sb_secret_`).

### Step 2 — Provision Neon PostgreSQL (₹0)
1. Create a Neon Free project (`1 GB` limit, no card).
2. Copy the **pooled** PostgreSQL connection string (`postgresql+psycopg://...sslmode=require`).
3. Verify schema auto-initializes cleanly on first API startup (never wipe or overwrite existing production data).

### Step 3 — Provision Upstash Redis (₹0)
1. Create 1 Upstash Redis Free database (`250 MB`, `500k commands/month`, no card).
2. Ensure **Auto Upgrade** is NOT enabled (impossible without a card anyway).
3. Copy the TLS `rediss://...` connection URL.

### Step 4 — Generate Free-Tier Gemini API Key (₹0)
1. Open Google AI Studio using a project with **NO Google Cloud Billing linked** (verify plan explicitly shows **Free / Tier 0**).
2. Create an API key for `GEMINI_API_KEY`.
3. Select a current active free-tier Flash / Flash-Lite model (`gemini-2.5-flash` or `gemini-flash-lite-latest`; confirm active RPD/RPM in AI Studio dashboard).

### Step 5 — Deploy Backend + Worker on Hugging Face Spaces (₹0)
1. Create a **Docker Space** (`CPU Basic: 2 vCPU, 16 GB RAM`, Free tier, no card).
2. Set Space **Secrets** (Settings → Variables and secrets — **never** in git):
   ```env
   ENVIRONMENT=production
   FRONTEND_URL=https://<your-pages-domain>
   CORS_ORIGINS=https://<your-pages-domain>
   SUPABASE_URL=https://<your-project-ref>.supabase.co
   POSTGRES_DATABASE_URL=<neon-pooled-url>
   DATABASE_URL=<neon-pooled-url>
   REDIS_URL=<upstash-rediss-url>
   GEMINI_API_KEY=<ai-studio-free-key>
   GEMINI_MODEL=gemini-flash-lite-latest
   DOCUMENTATION_CONTEXT_MAX_CHARS=30000
   RATE_LIMIT_ANALYZE_PER_USER=3
   RATE_LIMIT_DOCUMENTATION_PER_USER=2
   RATE_LIMIT_ASK_PER_USER=6
   USAGE_MONTHLY_ANALYZE_LIMIT=25
   USAGE_MONTHLY_DOCUMENTATION_LIMIT=10
   USAGE_MONTHLY_ASK_LIMIT=50
   SNAPSHOT_RETENTION_KEEP=3
   JOB_POLL_TIMEOUT_SECONDS=20
   ```
   *(Optional GitHub OAuth: leave `GITHUB_OAUTH_CLIENT_ID` unset for public-repo beta, OR configure manually per `docs/STAGING_CONFIGURATION_GUIDE.md` if private repos are enabled with privacy disclaimer.)*
3. Run `python -m app.core.config_validation` inside the environment and verify `valid=True`.
4. Confirm Space URL `https://<hf-user>-<space-name>.hf.space/api/health/ready` returns `HTTP 200 {"status":"ready","checks":{"database":"ok","redis":"ok"}}`.

### Step 6 — Deploy Frontend on Cloudflare Pages (₹0)
1. Connect repository (or upload `frontend/dist`) to **Cloudflare Pages** (`npm run build`, output directory `dist`).
2. Set build environment variables in Cloudflare Pages:
   - `VITE_API_BASE_URL=https://<hf-user>-<space-name>.hf.space`
   - `VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY=<publishable-key>`
3. Verify `/landing`, `/login`, `/forgot-password`, `/reset-password`, and `/dashboard` load with zero CORS or console errors.

---

## 3. Recommended Beta Feature Guardrails (Zero-Cost Operation)

| Feature | Setting / Restriction for ₹0 Beta | Reason |
|---|---|---|
| **Private GitHub OAuth Repos** | **Disabled (`optional_not_configured`)** or restricted with consent notice | Gemini Tier 0 free API permits model training on prompts/outputs; avoid ingesting proprietary private source code. |
| **Repository Archive Size** | Cap at **25–50 MB** (`MAX_ARCHIVE_BYTES`) | Prevents disk/RAM spikes and huge Gemini prompts/DB bloat. |
| **Monthly Quotas per User** | `25` analyses, `10` docs, `50` Ask ARCHON | Keeps 5–10 testers within Gemini Free daily RPD & Upstash 500k commands/mo. |
| **Snapshot Retention** | `SNAPSHOT_RETENTION_KEEP=3` | Keeps Neon Postgres well under 1 GB free storage. |
| **Database Backups** | Weekly manual `pg_dump` script to local machine | Neon Free has limited automated point-in-time restore retention **[Manual Check]**. |
