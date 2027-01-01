# ARCHON — Zero-Budget Deployment Feasibility Audit (₹0 Infrastructure Budget)

**Date:** 2026-12-01  
**Project:** `D:\ARCHON_CP`  
**Target:** Private Beta for **5–10 developers** with **₹0** total infrastructure spend and zero credit card / silent billing exposure.

---

## 1. Current Dependency & Resource Audit

| Component | Current ARCHON Implementation | Resource & Runtime Characteristics |
|---|---|---|
| **Frontend** | React 19 + Vite SPA (`frontend/`) | Static bundle (`dist/index.html`, JS/CSS chunks). Requires only static CDN hosting + SPA fallback rewrite to `index.html`. |
| **Backend API** | FastAPI + Uvicorn (`backend/app/main.py`) | Stateless Python HTTP server (`port 8000` default; configurable port). Uses `httpx`, `GitPython`, `PyJWT` (JWKS), `cryptography` (Fernet), `psycopg`. |
| **Background Worker** | Separate process (`python -m app.worker`) | Runs `JobWorker.run_forever()`, polling Redis every `JOB_POLL_TIMEOUT_SECONDS` (default `5s`), spawning heartbeat thread, cloning GitHub zip archives up to `500 MB`, parsing AST, calling Gemini. |
| **PostgreSQL** | `PostgresAdapter` (`backend/app/services/db/postgres_adapter.py`) | Custom connection pool (`min_pool=1`, `max_pool=10` **per process** -> up to `20` total connections across API + Worker). Stores workspaces, analyses, snapshots (JSON blobs), documentation, jobs, OAuth state/tokens, usage events. |
| **Redis** | `RedisJobQueue` + `RedisRateLimitBackend` | Used for `BLMOVE` + Lua lease fencing + distributed rate limiting. In `ENVIRONMENT=production`, **fails closed** (`503` / `RuntimeError`) if `REDIS_URL` is missing or Redis errors. |
| **Auth** | Supabase Auth (`ES256` JWKS + PKCE) | Frontend talks directly to `SUPABASE_URL`; backend verifies JWTs via cached JWKS endpoint (`1h` cache). |
| **AI Provider** | Google Gemini (`google-genai`, `gemini-2.5-flash` default) | Multi-pass documentation synthesis + Ask ARCHON grounded Q&A. Timeout `60s`, retries `2`. |

---

## 2. Free-Tier Hosting Analysis by Component

*(Verified against current public free-tier policies; items marked **[Manual Check]** must be confirmed in the provider dashboard at signup time.)*

### 2.1 Frontend Hosting

| Provider | Free Tier Specs | Credit Card / Auto-Upgrade | Verdict |
|---|---|---|---|
| **Cloudflare Pages** (**Recommended**) | Unlimited static asset bandwidth, 500 builds/month, 1 concurrent build, custom domains, SPA fallback (`_redirects` / `404.html`). Commercial/beta use allowed. | **No credit card required.** Cannot silently upgrade. | **PASS (Best Fit)** |
| **Vercel Hobby** | 100 GB bandwidth/mo, 1M edge requests/mo. | No card by default; **strictly non-commercial** ToS (blocks SaaS beta). | Fallback only for non-commercial student demo |

### 2.2 Backend API + Background Worker (Critical Bottleneck)

| Provider | Free Tier Specs | Can API + Worker Run Simultaneously? | Credit Card / Sleep Policy | Verdict |
|---|---|---|---|---|
| **Render Free** | Web Service: 512 MB RAM, 0.1 CPU. **Background Workers: No free tier ($7/mo minimum).** | **No** (separate worker costs $7/mo; combining in 512 MB risks OOM during repo analysis). | No card for Web Service; **sleeps after 15 min** idle; 30–60s cold boot. | **FAIL for separate worker** |
| **Koyeb Free** | 1 Eco service: 0.1 vCPU, 512 MB RAM, 2–2.5 GB disk. | Not as 2 services; 512 MB tight for Python + zip extraction. | **Requires credit card** ($29 pre-auth hold); sleeps after 1 hr idle. | **FAIL (requires card)** |
| **Railway / Fly.io** | Trial credits / no perpetual ₹0 always-on tier without billing. | No perpetual ₹0 path. | Card / paid usage required after trial. | **FAIL (not ₹0 perpetual)** |
| **Hugging Face Spaces (Docker CPU Basic)** (**Recommended for strict ₹0 no-card**) | **2 vCPU, 16 GB RAM, 50 GB disk**, standard Docker container exposing 1 HTTP port (`7860`). | **Yes — inside 1 container** via lightweight wrapper script launching `uvicorn` + `app.worker` (with 16 GB RAM headroom!). | **No credit card required.** Sleeps after ~48h total inactivity; 20–60s cold start. | **PASS (Single-Container Combined Runtime)** |

> **[Manual Check — HF Spaces Visibility & Network Egress]:**  
> Free Hugging Face Docker Spaces expose their HTTP endpoint publicly only when the Space is **Public** (a Private Space requires `HF_TOKEN` on every HTTP call, which cannot be safely embedded in a browser SPA). With a **Public Space**, the `Dockerfile` and Space URL are public, while **all secrets (`GEMINI_API_KEY`, `POSTGRES_DATABASE_URL`, `REDIS_URL`, `GITHUB_TOKEN_ENCRYPTION_KEY`) live strictly in encrypted Space Secrets**. Confirm in Hugging Face documentation/dashboard that outbound GitHub (`api.github.com`, `codeload.github.com`), Gemini, Supabase JWKS, Neon/Supabase Postgres, and Upstash Redis connections are unrestricted from your Space region.

### 2.3 PostgreSQL Database

| Provider | Storage | Compute / Connections | Inactivity / Expiry | Credit Card / Auto-Upgrade |
|---|---|---|---|---|
| **Neon Free** (**Recommended DB**) | **1 GB** per project | 100 CU-hours/mo (~400h/mo active); serverless pooler supported. | Scales compute to zero after 5 min idle; **auto-wakes on SQL query (~200–500ms)** without manual intervention. **Does NOT pause after 7 days.** | **No credit card required.** Hard suspension at quota limit (no silent charges). |
| **Supabase Free** | 500 MB DB + 1 GB storage | Shared Postgres + 50,000 MAUs Auth | **Hard-pauses after 7 days with zero SQL queries** (Auth-only calls do NOT prevent pause; requires manual dashboard restore). | **No credit card required.** |
| **Render Postgres Free** | Limited storage | Expires/deleted after 30–90 days | **Data deleted after free expiry window.** | **UNSAFE for beta** |

### 2.4 Redis (Queue & Rate Limiter)

| Provider | Free Limits | Auto-Upgrade / Card | Compatibility with ARCHON |
|---|---|---|---|
| **Upstash Redis Free** | **250 MB RAM, 500,000 commands/month, 10 GB bandwidth**, 1 free DB. | **No credit card required.** Hard rate-limit at quota cap; **cannot auto-upgrade without a card on file**. | **BREAKING ISSUE AS-IS (see Section 3):** Idle 5s worker polling burns `~1.0M–1.5M` commands/month even with 0 active jobs! |

### 2.5 Supabase Auth

- **Free Tier:** 50,000 MAUs, ES256 JWKS, Google OAuth, PKCE, password recovery emails (built-in SMTP rate-limited to **~2–4 emails/hour** **[Manual Check]** — custom free SMTP like Gmail App Password or Resend Free 100/day recommended if testers trigger frequent password resets).
- **Risk:** If ARCHON uses **Neon** for app data and only uses Supabase for **Auth**, Supabase's 7-day SQL inactivity pause can still trigger unless a tiny periodic SQL ping runs or Postgres also lives on Supabase Free.

### 2.6 Gemini API (Google AI Studio — Tier 0 Free)

- **Cost:** **₹0, no credit card** as long as NO Google Cloud Billing account is linked. Cannot silently bill.
- **Limits:** Project-wide **~5–15 RPM** and daily RPD caps (**~20–500 RPD** depending on active model variant **[Manual Check in AI Studio]**).
- **Privacy Policy:** Free Tier (Tier 0) inputs/outputs **may be used by Google for product improvement/training**.

---

## 3. Critical Feasibility Findings (Tasks 3, 5, 6, 7, 8)

### Finding 1 — Why `app.worker` Currently Blows Up Upstash Free Tier
In `backend/app/worker.py`:
- `JobWorker.run_forever()` calls `run_once()` continuously with `job_poll_timeout_seconds = 5`.
- Every 5 seconds while idle:
  1. `recover_abandoned_jobs()` calls `RedisJobQueue.recover_stale_jobs()` -> executes `SET NX` + Lua `ZRANGEBYSCORE` + `DEL`/Lua unlock (`2–3` Redis commands).
  2. `dequeue_with_lease(timeout_seconds=5)` executes `BLMOVE` (`1` command).
- **Monthly idle burn:** `12 cycles/min × 60 × 24 × 30 = 518,400 cycles/month × ~2.5 commands ≈ 1,300,000 commands/month` — exhausting Upstash's `500,000/month` free cap in ~11 days with **zero users**. Because `fail_closed=True` in `production`, the API immediately begins returning **HTTP 503**.

### Finding 2 — Is Redis Mandatory for a 5–10 Developer Single-Instance Beta?
- **No, not architecturally mandatory for single-instance deployment**, *though currently enforced by code* (`job_queue.py` & `rate_limiter.py` raise `RuntimeError` if `ENVIRONMENT=production` and `REDIS_URL` is blank).
- For a single-container deployment (1 API + 1 Worker on Hugging Face Spaces):
  - **Option 1 (Smallest change — keep Upstash Free):** Fix worker idle polling cadence (adaptive idle backoff `5s -> 30s` and run `recover_stale_jobs()` every `120s` instead of `5s`), cutting idle Redis commands from `~1.3M/mo` down to **`~108,000/mo`** (safe margin inside `500k/mo`).
  - **Option 2 (Zero-Redis single-node mode — highest ₹0 resilience):** Add a `PostgresJobQueue` (`SELECT ... FOR UPDATE SKIP LOCKED` on existing `jobs` table) and allow single-instance `MemoryRateLimitBackend` when explicitly opted into `SINGLE_INSTANCE_MODE=true`. This removes Upstash completely, removes network latency on queue loops, and leaves **zero** third-party command-quota failure points!

### Finding 3 — Database Connection Limit & Storage Risks
- `PostgresAdapter` defaults to `min_pool=1, max_pool=10` per process (`20` max across API + Worker). Neon & Supabase free poolers handle ~20–60+ client connections via PgBouncer/pooler, **[Manual Check: use Neon's `-pooler` connection string or reduce `max_pool=4` per process (`8` total) to stay safe]**.
- `repository_snapshots` and `source_analysis_cache` store full JSON structures. Leaving `SNAPSHOT_RETENTION_KEEP=5` and `max_archive_bytes=500MB` risks filling Neon's 1 GB / Supabase's 500 MB free DB quickly if beta users analyze monorepos. Tightening `MAX_ARCHIVE_BYTES=50MB` and `SNAPSHOT_RETENTION_KEEP=3` prevents storage exhaustion.

### Finding 4 — Features to Restrict or Disable for ₹0 Operation
1. **Private GitHub Repository Analysis (Optional Disable / Warning):** Because **Gemini Free Tier** does not guarantee training data opt-out, analyzing proprietary private repos creates IP/privacy risk. Recommendation: **disable GitHub Private Repo OAuth in public beta** (`GITHUB_OAUTH_CLIENT_ID=""`) or gate behind an explicit non-confidential repository disclaimer.
2. **Large Monorepo Ingestion:** Cap downloadable repo zip size to **25–50 MB** (down from 500 MB) and reject oversized repos early so 100+ MB repos don't exhaust DB storage, Gemini context, or HF Space / container time.
3. **Aggressive Per-User Monthly & Rate Quotas:** Reduce defaults (`200/200/1000` is far too high for free-tier Gemini RPD!) down to beta-safe values:
   - `USAGE_MONTHLY_ANALYZE_LIMIT=25`
   - `USAGE_MONTHLY_DOCUMENTATION_LIMIT=10`
   - `USAGE_MONTHLY_ASK_LIMIT=50`
   - `RATE_LIMIT_ANALYZE_PER_USER=3` / min, `RATE_LIMIT_DOCUMENTATION_PER_USER=2` / min, `RATE_LIMIT_ASK_PER_USER=6` / min.

---

## 4. Required Code Changes Before ₹0 Beta Launch

*(Listed only — not implemented during this audit.)*

1. **Reduce Idle Worker Polling & Recovery Frequency (`backend/app/worker.py`, `backend/app/services/job_queue.py`):**
   - Run `recover_abandoned_jobs()` on a `60–120s` interval instead of every `run_once()` iteration.
   - Use adaptive idle sleep (e.g., `2s -> 5s -> 15s -> 30s`) or longer `BLMOVE` timeout compatible with serverless Redis (`15s`) so idle monthly Redis commands drop below `120k/mo` (or implement PostgreSQL `SKIP LOCKED` queue so Redis isn't required).
2. **Combined API + Worker Container Entrypoint (`backend/Dockerfile`, `backend/start_combined.sh`):**
   - For Hugging Face Spaces (or any single-container free tier), run `uvicorn` on `$PORT` (`7860`) and `python -m app.worker` in the same container with clean signal forwarding (`SIGTERM` stops both cleanly).
3. **Configurable `MAX_ARCHIVE_BYTES` & Tighter Beta Defaults (`backend/app/config.py`, `backend/app/services/github_service.py`):**
   - Expose `MAX_ARCHIVE_BYTES` in `Settings` (default e.g. `50_000_000` for beta) instead of hardcoded `500 * 1024 * 1024` in `GitHubService`.
4. **Frontend Cold-Start / Retry UX (`frontend/src/services/api.ts`):**
   - When the backend wakes from sleep (20–60s cold start), axios `timeout` is `180_000` (sufficient), but initial `/api/workspace/summary` on login may benefit from 1 automatic retry on `502`/`503`/network timeout during container wake-up.
5. **Cloudflare Pages SPA Routing (`frontend/public/_redirects`):**
   - Add `/* /index.html 200` so direct navigation to `/login`, `/reset-password`, `/dashboard`, or `/workspace/...` never 404s on Cloudflare Pages.

---

## 5. Go / No-Go Recommendation (5–10 Developer Private Beta)

- **Current Status (as-is without code tweaks):** **NO-GO** — Current `worker.py` 5s tight-loop polling will exhaust Upstash Free (`500k commands/month`) in ~10–14 days, Render free has no worker tier, and no single-container entrypoint exists for Hugging Face Spaces.
- **After Applying the 5 Small Code/Config Changes Above:** **GO (Conditional — Zero-Cost Beta Ready)** — Hosting Frontend on **Cloudflare Pages** + API & Worker combined on **Hugging Face Spaces (CPU Basic 16 GB, Public Space with Private Secrets)** + Database on **Neon Free (1 GB)** + Auth on **Supabase Free** + Queue/Limiter on **Upstash Free (with reduced polling)** + AI on **Gemini AI Studio Tier 0 (no billing linked)** achieves a **100% genuine ₹0/month** stack with **zero credit cards on file** and **zero risk of silent billing**, preserving full multi-tenant isolation, JWT verification, and durable lease-fenced job execution.
