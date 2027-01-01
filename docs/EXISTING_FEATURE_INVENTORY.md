# Existing feature inventory

This is the working tree captured on codex/browser-migration before Phase 0 additions. Source inspection establishes implementation paths. See [regression baseline](REGRESSION_BASELINE.md) for executed checks. No live account, GitHub, Gemini, Redis or deployment integration is certified here.

## Current user journey and dependencies

1. `frontend/src/App.tsx` wraps routes in AuthProvider. The public landing page is at `/landing`. The root, dashboard, GitHub callback and workspace are protected. A signed-out user is sent to login.
2. `WorkspaceHome.tsx` submits a repository URL via `services/api.ts`. Axios uses a Supabase bearer session. The dashboard posts to `/api/repository/analyze/jobs` and polls `/api/jobs/{job_id}` about every second for up to four minutes.
3. `backend/app/routes/jobs.py` checks the requesting user's quota, deduplicates and queues work. `worker.py` dispatches analysis and documentation. A standalone or explicitly enabled embedded worker is needed for this flow.
4. `services/repository_pipeline.py` fetches metadata, languages and ZIP through GitHub, reuses a fingerprinted snapshot or runs source analysis, saves metadata and selected source, then prunes history. Temporary extraction cleanup does not remove those saved copies.
5. `/workspace/:owner/:repository/:snapshotId` loads the snapshot and any documentation. The architecture tab opens first unless a different tab was requested. Documentation generation is separate and can reuse existing results.
6. `services/documentation_synthesis.py` derives a limited context for Gemini. It records citation and reference checks. A completed job can still contain unverified claims. A source location alone cannot prove a claim.

## Component decisions

Frontend paths are relative to `frontend/src`. Backend paths are relative to `backend/app`.

| Area | Existing implementation and constraint | Browser disposition |
|---|---|---|
| Launcher | `LandingPage.tsx` includes sample records, generated metrics and timer-driven simulation. `components/dashboard/AnalyzeRepositoryPanel.tsx` validates actual input | Reuse the real form. Remove simulation from custom input. A labeled demonstration may use a known fixture |
| Account | `contexts/AuthContext.tsx`, `components/auth/`, `services/supabase.ts`, `core/auth.py`, `routes/github_oauth.py` | Retire sign-in, account recovery, OAuth, user menu and access gates. Local selection replaces private GitHub retrieval |
| Dashboard | `WorkspaceHome.tsx`, `routes/workspace.py`, `routes/usage.py` | Retain open, retry and error interactions. Retire personal library, history and quotas |
| Workspace | `Workspace.tsx`, `types/api.ts`, `services/api.ts` | Preserve navigation and graph selection. Replace remote IDs and polling with session state and worker events. Search input currently updates local state without driving a repository-wide search |
| Retrieval | `services/github_service.py`, `repository_analyzer.py` | Port host checks, classification, temporary extraction safeguards and limits. Avoid zero-valued placeholders when GitHub metadata is unavailable |
| Analysis | `repository_intelligence.py`, `architecture_analyzer.py`, `execution_flow_analyzer.py`, `schemas/intelligence.py` | Preserve symbols, relationships, source spans, uncertainty and cycles. Reimplement Python AST and text rules incrementally |
| Architecture | `components/SystemUniverse.tsx`, `graph3dLayout.js`, `components/OverviewView.tsx` | Reuse Three.js presentation and layout tests. Add reversible exploration and accessible 2D view later |
| Modules and source | `components/ModularExplorer.tsx`, `components/SourceIntelligence.tsx` | Preserve hierarchy, syntax highlighting and symbol, dependency and usage tabs. Replace remote source excerpts. No dedicated selected-file explanation route was found |
| Flows, APIs and data | `components/ExecutionFlow.tsx`, `ApiExplorer.tsx`, `DatabaseExplorer.tsx` | Retain evidence views. Add static playback, route linking and ER views. Database evidence in a target repository remains useful after removing ARCHON's own database |
| Documentation | `components/KnowledgeWiki.tsx`, `services/documentation_wiki.py`, `documentation_generator.py`, `routes/documentation.py` | Keep Markdown, wiki, navigation, copy and downloads. Replace six-key Gemini response with local documents and conditional API coverage. ZIP anchor bypasses Axios bearer injection, an authentication risk pending runtime verification |
| Ask ARCHON | `Workspace.tsx`, `services/ask_archon.py` | Retain contextual search and citations. Remote prose generation and conversation behavior cannot be presumed equivalent to local queries |
| Persistence | `services/documentation_store.py`, `services/db/`, `job_queue.py`, `quota_service.py`, `rate_limiter.py` | Replace saved snapshots and file caches with disposable state and opt-in sanitized export. Closing the tab ends active jobs |
| Operations | `main.py`, `worker.py`, `core/config_validation.py`, `core/logging_utils.py` | Retire service health, admin diagnostics, server logging and worker recovery from the browser build |

## Build and deployment inventory

| Existing input | Purpose and migration implications |
|---|---|
| `frontend/package.json`, lock, `vite.config.ts` | React, Vite, TypeScript, Tailwind, Lucide, Router, Three, Fiber, Drei, GSAP, Lenis, Markdown, GFM, syntax highlighter. Evaluate Axios removal after all calls are replaced. Supabase can leave the static build at cutover |
| `backend/requirements.txt` | FastAPI, Uvicorn, Pydantic/settings, GitPython, dotenv, google-genai, HTTPX, pytest, psycopg, PyJWT and Redis. Current archive path uses HTTPX. Keep only as legacy reference during comparison |
| Root `package.json`, lock and `neon.ts` | Neon helper dependencies separate from the frontend build. Exclude from static delivery |
| `backend/app/config.py` | Reads backend and root environment files. SQLite default, PostgreSQL and Neon overrides, Redis, Supabase, GitHub OAuth and Gemini. Embedded worker defaults off. Never move secrets to Vite variables |
| `frontend/.env.example` | Lists the API base URL. Current Supabase client also reads VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY. Template is insufficient for current authenticated usage |
| `compose.yaml`, `backend/Dockerfile`, `render.yaml` | Existing service deployment definitions. Render blueprint splits API and worker, unlike the combined process in the zero-budget notes. Neither is needed by the proposed static product |
| `frontend/vercel.json`, `frontend/public/_redirects` | Existing SPA fallback candidates. Verify worker and WASM requests return actual assets before release |
| `README.md`, `AGENTS.md` | Original backend-era guidance. README opening and setup omit current auth and queue behavior. Preserve until runtime changes are approved and document actual browser limits at cutover |

Only the future frontend output directory should be published. Keep archives, environment files, local databases, SQL dumps, scratch and tests outside public assets.
