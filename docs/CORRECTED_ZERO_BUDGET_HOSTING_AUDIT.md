# ARCHON — Corrected ₹0 Backend Hosting Feasibility Audit

**Date:** 2026-12-01  
**Project:** `D:\ARCHON_CP`  
**Budget:** **₹0** (No credit/debit cards, no paid trials, no auto-upgrades)

---

## 1. Correction of Prior Audit Assumption

In the prior audit, Hugging Face Spaces (Docker SDK, CPU Basic) was listed as free for personal accounts. **This has been corrected:**

- **Official Hugging Face Spaces Pricing Policy:** Static Spaces are free, whereas **Docker and Gradio Spaces running on compute require a Personal PRO subscription ($9/month)** or paid organization tier. The ZeroGPU exception applies to dynamic GPU inference demos and does not qualify a general-purpose FastAPI + worker Docker backend on a free personal account.
- **Result:** Hugging Face Docker Spaces are **DISQUALIFIED** under our non-negotiable ₹0 / no-card requirement.

---

## 2. Re-Audit of Backend Compute & Tunnel Options

| Option | Verified Free Eligibility | Payment Card Required? | RAM & CPU Limits | Sleep & Cold-Start Behavior | Background Worker Support | Persistence & Quotas | Security & Privacy Risks | Verdict |
|---|---|---|---|---|---|---|---|---|
| **Hugging Face Spaces (Docker)** | **Not free** for Docker compute on personal accounts (requires $9/mo PRO). | Yes (for PRO) | N/A | N/A | N/A | N/A | N/A | **DISQUALIFIED** |
| **Koyeb (Eco Free)** | Free Eco tier exists (`$0`). | **Yes** (mandatory card + ~$29 temporary hold). | 0.1 vCPU, 512 MB RAM, ~2–2.5 GB SSD. | Sleeps after 1 hour idle (1–5s wake). | No separate worker; single container. | Ephemeral local disk. | Card requirement fails no-card constraint. | **DISQUALIFIED** |
| **Railway / Fly.io** | Trial credits / legacy allowances only; no perpetual $0 always-on compute without billing. | Yes / Trial expires | Varies | N/A | N/A | N/A | Fails zero-cost perpetual rule. | **DISQUALIFIED** |
| **Oracle Cloud / AWS / GCP** | Always Free / Free Tier exists. | **Yes** (strictly requires credit/debit card verification). | Varies | Always-on (Oracle) / Request-driven (Cloud Run). | Yes on VM | Persistent volumes | Trial expiry or misconfiguration risks real charges. | **DISQUALIFIED** |
| **PythonAnywhere Free** | Free Beginner account (`$0`). | **No** | 100 CPU-seconds/day; WSGI-only. | Frequent resets / 1-mo expiry. | **No** always-on tasks; **no ASGI/Uvicorn**; blocks non-allowlisted outbound HTTP. | Small quota | Cannot reach external GitHub/Gemini/Supabase/Neon arbitrarily. | **DISQUALIFIED** |
| **Render Free Web Service (Combined API + Worker)** | **Yes — Verified Free** (`750 free instance hours/month` covers 1 service). | **No** (no card required to create or run Free Web Services). | **512 MB RAM**, **0.1 CPU** (shared). | **Sleeps after 15 minutes** of zero inbound HTTP traffic (~30–60s cold boot). | **No separate free Background Worker ($7/mo min).** Worker must run **inside the same Web Service process/container**. | Ephemeral container filesystem; active in-flight job dies if service sleeps after 15 min without HTTP activity. | **512 MB RAM OOM risk** on large repo downloads/AST parsing; shared public IP may hit GitHub's 60 req/hr unauthenticated limit unless public PAT is provided. | **ELIGIBLE (Tight Constraints)** |
| **Self-Hosted PC + Tailscale Funnel** | **Yes — Verified Free** (Tailscale Personal Free: up to 3 admin users, unlimited devices). | **No** (uses GitHub/Google/Microsoft SSO). | Local workstation hardware (e.g., 16+ GB RAM, Docker). | **No PaaS sleep** while workstation is awake & online; **offline whenever PC sleeps/reboots**. | **Yes — Full native Docker/process worker** (`app.worker` + local Redis + Postgres). | Persistent local Docker volumes (`archon_pgdata`, `archon_redisdata`). | Exposes public HTTPS endpoint into developer workstation; residential IP/NAT uptime drops; host compromise risk if services aren't bound to `127.0.0.1` + isolated. | **ELIGIBLE (Temporary Beta Only)** |
| **Self-Hosted PC + ngrok Free** | **Yes — Verified Free** (1 free static domain, 1 active online tunnel). | **No** | Local workstation hardware. | Same as workstation uptime. | **Yes — Full native worker**. | Persistent local Docker volumes. | Injects ngrok browser warning interstitial unless clients send `ngrok-skip-browser-warning` header; bandwidth/connection caps **[Manual Check]**; same host exposure risk. | **ELIGIBLE (Fallback Tunnel)** |

*(Static hosting platforms such as Cloudflare Pages, Vercel Hobby, and GitHub Pages are excluded from backend compute evaluation and used strictly for the React/Vite static frontend.)*

---

## 3. Single Combined API/Worker Feasibility Analysis (Render Free — 512 MB RAM)

Because Render provides **no free Background Worker instances** (`$7/month` minimum) and free Web Services are capped at **512 MB RAM**, running both `uvicorn` and `JobWorker` requires co-locating them in **one Web Service**:

1. **Memory Budget (`512 MB` Hard Ceiling):**
   - Python FastAPI (`uvicorn` single worker, no `--reload`): `~105–135 MB` RSS.
   - Co-located background worker (embedded thread or single child process sharing `DocumentationStore` / `GitHubService`): `~60–90 MB` incremental if threaded inside the same Python process, vs. `~120–150 MB` if spawned as a second Python interpreter!
   - **Key Insight:** Launching two separate Python interpreters (`uvicorn` + `python -m app.worker`) consumes `~240–280 MB` before handling a single request, leaving barely `~230 MB` for downloading zip archives, unzipping, Python AST parsing, and JSON serialization. Running an **in-process worker thread** (`ENABLE_EMBEDDED_WORKER=true` — optional runtime mode for single-instance free tier, preserving standalone `python -m app.worker` for standard Docker/staging) saves `~80–120 MB` RAM and keeps the `PostgresAdapter` connection pool shared (`max_pool=4` instead of `2 × 10`).
2. **Sleep & Job Continuity Compromise:**
   - Render Free sleeps after **15 minutes** with no inbound HTTP traffic.
   - While a user's browser tab stays open on ARCHON, `services/api.ts` polls `/api/jobs/{id}` every `1 second`, resetting Render's 15-minute idle timer and keeping the job alive until completion.
   - If the user closes the browser mid-job and no other traffic arrives for 15 minutes, Render stops the container (`SIGTERM`). Because ARCHON uses `RedisJobQueue` (`BLMOVE` + lease fencing) and `recover_abandoned_jobs()`, the interrupted job does **not** disappear — it is recovered and re-queued when the next HTTP request wakes the service.

---

## 4. Redis Command Recalculation (Upstash Free — 500,000 Commands/Month)

### Baseline Bug (Current `worker.py` / `job_queue.py`)
- Current loop (`JOB_POLL_TIMEOUT_SECONDS=5`):
  - Every `5s`: `SET NX` (1) + `EVAL` recover script (1) + `EVAL` unlock script (1) + `BLMOVE` (1) = **`4 commands / 5s`**.
  - Idle burn (`24/7`): `4 × 12 × 60 × 24 × 30 = 2,073,600 commands/month` → exhausts Upstash's `500,000/month` free cap in **~7.2 days**.

### Recalculated Burn After Worker Polling Changes
Proposed changes (not yet applied):
1. Check `LLEN(processing_key)` or throttle `recover_abandoned_jobs()` to once every **`300 seconds` (5 minutes)** instead of every loop.
2. Increase idle `BLMOVE` timeout to **`20 seconds`** (`JOB_POLL_TIMEOUT_SECONDS=20`) — *or* use `RPOP` with adaptive Python backoff sleep (`2s -> 10s -> 30s` when empty, costing `0` Redis commands while sleeping!).

**Monthly Command Calculation (Worst-Case 24/7 Active Self-Hosted or Always-Woken Container):**
- **Case A (`BLMOVE` 20s + 300s recovery):**
  - `BLMOVE`: `3/min × 60 × 24 × 30` = **`129,600 commands/month`**
  - Recovery check (`SET NX` + `EVAL` + `EVAL` every `300s`): `3 × 12 × 24 × 30` = **`25,920 commands/month`**
  - Beta workload (5–10 testers: `250` jobs/mo × `~8` lease/heartbeat/ack cmds + `1,500` rate-limited API calls × `2` cmds): **`~5,000 commands/month`**
  - **Total = `~160,520 commands/month`** (**32%** of Upstash's `500,000/mo` limit).
- **Case B (`RPOP` / `LPOP` with 30s idle `time.sleep` backoff + 300s recovery):**
  - Idle `LPOP` every `30s`: `2/min × 60 × 24 × 30` = **`86,400 commands/month`**
  - Recovery check (`300s`): **`25,920 commands/month`**
  - Beta workload: **`~5,000 commands/month`**
  - **Total = `~117,320 commands/month`** (**23%** of Upstash's `500,000/mo` limit), with zero risk of serverless long-lived `BLMOVE` socket disconnects.
- **Case C (On Render Free with 15-min idle sleep):** If beta testers are active ~4 hours/day (`120 hours/month`), idle commands drop further to **`~27,000 commands/month`** (**5%** of Upstash cap!).

---

## 5. Neon PostgreSQL Quota & Connection Feasibility (5–10 Testers)

| Neon Free Quota | Limit | Expected 5–10 Tester Usage | Assessment |
|---|---|---|---|
| **Storage** | **1 GB** per project | ~50–250 MB if `SNAPSHOT_RETENTION_KEEP=3` and `MAX_ARCHIVE_BYTES=25–30 MB`. | **Feasible** if retention & archive size caps are tightened (current `500 MB` archive limit & `retention=5` could fill 1 GB quickly on large repos). |
| **Compute (CU-Hours)** | **100 CU-hours / month** (0.25 CU min compute = 400 active hrs/mo; auto-suspends after **5 min** idle). | **CRITICAL CHECK:** If a 24/7 external worker runs `recover_abandoned_jobs()` on Postgres every `5 minutes` (300s) or faster, Neon **never hits 5 min idle** and burns `0.25 × 720 = 180 CU-hrs/mo` (**EXCEEDS 100 CU-hrs/mo!**). On **Render Free** (sleeps after 15m HTTP idle), Neon sleeps too (~60–120 active hrs/mo = **`15–30 CU-hrs/mo`**). If self-hosting 24/7 against Neon, throttle DB stale recovery to **only when `processing` is non-empty or >= 15–30 min idle**! | **Feasible ONLY if idle DB polling >= 15m or host sleeps** |
| **Connections & Pooler** | PgBouncer pooler (`-pooler` endpoint, up to 10,000 pooled clients); direct limit ~112 at 0.25 CU. | Current `PostgresAdapter` sets `max_pool=10` per process. Lowering to `max_pool=4` and using Neon's `-pooler` URL keeps total connections `<= 4–8`. **[Manual Check: verify `psycopg` prepared statements with Neon transaction-mode PgBouncer — disable prepared statements if needed (`prepare_threshold=None`).]** | **Feasible (check pooler compatibility)** |
| **Network Transfer** | **5 GB / month** | `250` snapshots + workspace queries for 10 testers typically consumes `~0.3–1.5 GB/mo`. | **Feasible** |

---

## 6. Final Decision

### **CONDITIONAL GO**

Zero-cost (₹0), no-credit-card hosting for ARCHON's **5–10 developer private beta** is **feasible** under one of two realistic architectures (neither requires spending ₹1 or adding a payment card):

1. **Primary Cloud Architecture (`Render Free Web Service (Combined API + Embedded Worker)` + `Cloudflare Pages` + `Neon Free` + `Upstash Free` + `Supabase Auth Free` + `Gemini Tier 0 Free`)** — viable **on condition** that we implement the worker/memory adjustments (embedded worker thread + `25–30 MB` archive limit + `30s` idle backoff + `SNAPSHOT_RETENTION_KEEP=3`), accept 15-minute idle sleep (30–60s cold boot), and restrict Gemini Tier 0 to public/non-confidential repositories.
2. **Temporary Self-Hosted Architecture (`Local Machine Docker Postgres + Redis + API + Worker` exposed via `Tailscale Funnel` or `ngrok Free` + `Cloudflare Pages` + `Supabase Auth Free` + `Gemini Tier 0 Free`)** — viable **only as a scheduled/temporary private beta** when the developer's workstation is online and properly isolated, avoiding Render's 512 MB RAM and 15-minute sleep limits at the cost of personal machine uptime and residential network exposure.
