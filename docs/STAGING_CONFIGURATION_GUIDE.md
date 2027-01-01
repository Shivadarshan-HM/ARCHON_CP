# ARCHON — Staging & GitHub OAuth Configuration Guide

**Project:** `D:\ARCHON_CP`  
**Audience:** Operators / Developers configuring local OAuth testing or staging deployment.

---

## 1. Required Environment Variables (`backend/.env`)

Reference template: `backend/.env.example`.

| Variable | Purpose | Local Default / Staging Requirement |
|---|---|---|
| `ENVIRONMENT` | Runtime mode (`development`, `staging`, `production`) | Use `production` for strict fail-closed Redis, HTTPS, and CORS enforcement in staging/production. |
| `FRONTEND_URL` | Canonical frontend origin | Local: `http://localhost:5173` · Staging: `https://<your-staging-frontend-domain>` |
| `CORS_ORIGINS` | Comma-separated allowed browser origins | Required explicitly in staging/production (`https://<your-staging-frontend-domain>`). Never use `*` or `http://localhost`. |
| `POSTGRES_DATABASE_URL` | Primary PostgreSQL DSN | `postgresql+psycopg://<user>:<password>@<host>:<port>/<db>` |
| `DATABASE_URL` | Active backend database URL | Must point to PostgreSQL in staging/production (SQLite is disallowed in strict mode). |
| `REDIS_URL` | Distributed rate limiter & job queue | Local: `redis://127.0.0.1:6379/0` · Staging: `redis://<host>:6379/0` or `rediss://...` |
| `SUPABASE_URL` | Supabase project base URL for JWKS & issuer | `https://<your-project-ref>.supabase.co` |
| `GEMINI_API_KEY` | Google Gemini API key | Required for documentation generation & Ask ARCHON. Keep secret on backend only. |
| `GITHUB_OAUTH_CLIENT_ID` | GitHub OAuth App Client ID | Required for private repository OAuth connections. |
| `GITHUB_OAUTH_CLIENT_SECRET` | GitHub OAuth App Client Secret | Required for backend code-to-token exchange. |
| `GITHUB_OAUTH_REDIRECT_URI` | Exact OAuth callback URL | Local: `http://localhost:5173/github/callback` · Staging: `https://<your-staging-frontend-domain>/github/callback` |
| `GITHUB_TOKEN_ENCRYPTION_KEY` | 32-byte URL-safe base64 Fernet key | Required before initiating or decrypting per-user GitHub OAuth tokens. |

Never expose `GEMINI_API_KEY`, `GITHUB_OAUTH_CLIENT_SECRET`, `GITHUB_TOKEN_ENCRYPTION_KEY`, or Supabase service keys in `frontend/.env.local` or frontend bundles.

---

## 2. Manual GitHub OAuth App Setup

1. Sign in to GitHub and navigate to **Settings → Developer settings → OAuth Apps → New OAuth App** (or your GitHub Organization developer settings).
2. Fill in the OAuth App fields:
   - **Application name:** `ARCHON Local` (for local testing) or `ARCHON Staging` (create separate OAuth Apps for local vs. staging because GitHub allows one Authorization callback URL per OAuth App).
   - **Homepage URL:**
     - Local: `http://localhost:5173`
     - Staging: `https://<your-staging-frontend-domain>`
   - **Authorization callback URL:**
     - Local: `http://localhost:5173/github/callback`
     - Staging: `https://<your-staging-frontend-domain>/github/callback`
3. Register the application, copy the **Client ID**, generate a **Client Secret**, and store both in `backend/.env` (or your staging secrets manager):
   - `GITHUB_OAUTH_CLIENT_ID=<your-client-id>`
   - `GITHUB_OAUTH_CLIENT_SECRET=<your-client-secret>`
   - `GITHUB_OAUTH_REDIRECT_URI=<matching-callback-url>`

### Local vs. Staging Callback URLs

Because `backend/app/services/github_oauth.py` sends `GITHUB_OAUTH_REDIRECT_URI` verbatim during both `/api/github/oauth/authorize` and `/api/github/oauth/callback` token exchange, **the value in `GITHUB_OAUTH_REDIRECT_URI` must exactly match** the Authorization callback URL configured on the GitHub OAuth App and the browser route served by `frontend/src/components/auth/GitHubCallbackPage.tsx` (`/github/callback`).

---

## 3. Generating & Managing `GITHUB_TOKEN_ENCRYPTION_KEY`

ARCHON encrypts every stored per-user GitHub OAuth access token at rest using `cryptography.fernet.Fernet` (`GitHubTokenCipher` in `backend/app/services/github_oauth.py`).

Generate a fresh key locally or in a secure operator shell using the installed backend virtual environment:

```bash
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

*(On Windows with the project venv: `d:\ARCHON_CP\backend\.venv\Scripts\python.exe -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`)*

Copy the generated key into your private secrets manager / `backend/.env`:

```env
GITHUB_TOKEN_ENCRYPTION_KEY=<generated-fernet-key>
```

> **IMPORTANT — Key Stability & Backup:**  
> Keep `GITHUB_TOKEN_ENCRYPTION_KEY` stable across deployments and store an encrypted backup in your secrets manager. Never commit this key to Git. If the key is lost or rotated without re-encrypting stored database rows, previously saved user GitHub tokens cannot be decrypted (users would receive a decryption error and would have to disconnect and reconnect GitHub).

---

## 4. Private Repository Access & Connect/Disconnect Verification

### How Private Repository Access Works

- Calling `POST /api/github/oauth/authorize` (`include_private_repos=true`) generates a single-use cryptographic `state` persisted for 10 minutes bound to the authenticated user's UUID and requests GitHub scope `repo`.
- GitHub redirects the browser to `/github/callback?code=...&state=...`. `GitHubCallbackPage.tsx` strips `code`/`state` from browser history immediately and posts them over an authenticated request to `POST /api/github/oauth/callback`.
- The backend exchanges the code server-side, encrypts the access token with `GITHUB_TOKEN_ENCRYPTION_KEY`, and stores only the encrypted token per user (`user_id`). Tokens are never returned to the browser.
- During repository analysis (`backend/app/services/repository_pipeline.py`), ARCHON decrypts only the requesting user's GitHub token (falling back to public access only when appropriate).

### Connect / Disconnect Verification Steps

1. Validate backend configuration safely before starting the API & worker:
   ```bash
   d:\ARCHON_CP\backend\.venv\Scripts\python.exe -m app.core.config_validation --require-github-oauth
   ```
2. Restart both the FastAPI server (`uvicorn app.main:app`) and background worker (`python -m app.worker`) so updated environment settings are loaded.
3. Sign in to ARCHON at `http://localhost:5173` (or `https://<your-staging-frontend-domain>`).
4. Open **User Menu** (top-right) or **Settings** in the sidebar and confirm **GitHub Private Repos** reads `Not connected` and **Connect GitHub** is enabled.
5. Click **Connect GitHub**, approve access on GitHub, and verify redirect back to `/github/callback` reports `GitHub Connected (@<your-login>)`.
6. Submit a private GitHub repository URL you have access to in **Analyze a Repository** and verify snapshot creation succeeds via the background worker.
7. Return to **User Menu → Disconnect GitHub**, click **Disconnect GitHub**, verify `GET /api/github/oauth/status` returns `connected: false`, and confirm analyzing a private repository now fails cleanly without unauthorized access.
