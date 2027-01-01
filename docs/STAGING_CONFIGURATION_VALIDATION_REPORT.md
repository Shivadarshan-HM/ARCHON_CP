# ARCHON — Staging Configuration Validation Report

**Date:** 2026-12-01  
**Project:** `D:\ARCHON_CP`  
**References:** `docs/ARCHON_FULL_QA_REPORT.md`, `docs/ARCHON_RUNTIME_REMEDIATION_REPORT.md`, `docs/STAGING_CONFIGURATION_GUIDE.md`

---

## 1. Configuration Audit (`backend/app/config.py` & `backend/.env.example`)

Audited all 11 staging variables across `Settings` (`backend/app/config.py`) and `backend/.env.example`:

| Variable | `config.py` Default / Parsing Behavior | Current Local `backend/.env` | Staging Requirement |
|---|---|---|---|
| `ENVIRONMENT` | Defaults to `"development"`. Production fail-closed checks trigger on `"production"`. | Unset (defaults to `development`) | Set explicitly (`production` for strict fail-closed staging/prod). |
| `CORS_ORIGINS` | `parsed_cors_origins` rejects `*` and strips `http://localhost*` when `ENVIRONMENT=production`. | Unset (falls back to `FRONTEND_URL`) | Set explicit `https://<your-staging-frontend-domain>`. |
| `REDIS_URL` | Defaults to `redis://127.0.0.1:6379/0`. Production rate limiter & job queue fail closed if unavailable/blank. | Unset (uses `redis://127.0.0.1:6379/0`) | Set explicit `redis://` or `rediss://` URL. |
| `POSTGRES_DATABASE_URL` | Read directly alongside `DATABASE_URL`; `.env.example` documents `postgresql+psycopg://...`. | **SET** | Required PostgreSQL DSN; SQLite disallowed in strict mode. |
| `SUPABASE_URL` | Validated for HTTPS and used to derive JWKS & `auth_issuer`. | **SET** | `https://<project-ref>.supabase.co`. |
| `FRONTEND_URL` | Used as default CORS fallback when `CORS_ORIGINS` is blank. | **SET** (`http://localhost:5173`) | Set `https://<your-staging-frontend-domain>`. |
| `GEMINI_API_KEY` | Stripped if whitespace-only in `os.environ`; required for documentation & Ask ARCHON. | **SET** | Required backend-only secret. |
| `GITHUB_OAUTH_CLIENT_ID` | Required only when GitHub OAuth is used. | Unset | Configure manually for private repo OAuth. |
| `GITHUB_OAUTH_CLIENT_SECRET` | Required only when GitHub OAuth is used. | Unset | Configure manually for private repo OAuth. |
| `GITHUB_OAUTH_REDIRECT_URI` | Defaults to `http://localhost:5173/github/callback`. | Unset (uses localhost default) | Set `https://<your-staging-frontend-domain>/github/callback`. |
| `GITHUB_TOKEN_ENCRYPTION_KEY` | Validated by `GitHubTokenCipher` (32-byte URL-safe base64 Fernet key). | Unset | Generate & back up manually; never commit. |

---

## 2. Safe Configuration Validator Added

Implemented `backend/app/core/config_validation.py` (`validate_settings()` and CLI `python -m app.core.config_validation`):

- **Secret-safe output:** Only emits status strings (`ok`, `set`, `valid`, `missing`, `invalid`, `optional_not_configured`) and actionable error/warning messages; never prints raw credentials or encryption keys.
- **Local dev compatibility:** Leaves GitHub OAuth optional by default (`require_github_oauth=False`) so unrelated local development features pass without GitHub OAuth credentials, while failing cleanly if partial OAuth fields or an invalid `GITHUB_TOKEN_ENCRYPTION_KEY` are supplied.
- **Strict staging/production enforcement (`ENVIRONMENT` in `{"staging", "production"}`):**
  - Requires explicit non-empty `CORS_ORIGINS` without `*` or `http://localhost`.
  - Requires non-empty valid `REDIS_URL` (`redis://` or `rediss://`).
  - Disallows SQLite `DATABASE_URL` in favor of PostgreSQL.
  - Requires `https://` for `FRONTEND_URL`, `SUPABASE_URL`, and `GITHUB_OAUTH_REDIRECT_URI` when `ENVIRONMENT=production`.
  - Validates `GITHUB_TOKEN_ENCRYPTION_KEY` using `GitHubTokenCipher` whenever present or when `--require-github-oauth` is passed.

---

## 3. Verification & Test Results

### Automated Unit Tests (`backend/tests/test_staging_config.py`)

Command: `.\.venv\Scripts\python.exe -m pytest tests/test_staging_config.py -v`  
Result: **6 passed in 0.27s**

| Test Case | Scenario | Outcome |
|---|---|---|
| `test_valid_staging_configuration_passes_and_never_leaks_secrets` | Complete staging config with ephemeral Fernet key & HTTPS origins | **PASS** — `valid=True`, zero secret values in serialized report |
| `test_missing_github_credentials_optional_in_dev_but_flagged_when_required` | Unset GitHub credentials in dev vs. `require_github_oauth=True` | **PASS** — optional in dev (`valid=True`), flagged when required (`valid=False`) |
| `test_invalid_encryption_key_rejected_without_printing_value` | Malformed `GITHUB_TOKEN_ENCRYPTION_KEY` | **PASS** — rejected as invalid Fernet key; invalid value absent from output |
| `test_wildcard_production_cors_rejected` | `CORS_ORIGINS=*` with `ENVIRONMENT=production` | **PASS** — rejected cleanly (`CORS_ORIGINS=invalid`) |
| `test_missing_redis_url_in_production_rejected` | `REDIS_URL=""` with `ENVIRONMENT=production` | **PASS** — rejected cleanly (`REDIS_URL=missing`) |
| `test_cli_validation_runs_against_current_settings_without_leaking_secrets` | CLI `--json` execution against workspace settings | **PASS** |

### Live CLI Verification Against Current Local `backend/.env`

1. `.\.venv\Scripts\python.exe -m app.core.config_validation`
   - Result: `valid=True` (`environment=development`, `FRONTEND_URL=ok`, `SUPABASE_URL=ok`, `GEMINI_API_KEY=set`, `DATABASE=ok`, `CORS_ORIGINS=ok (1 origin(s))`, `REDIS_URL=ok`, `GITHUB_TOKEN_ENCRYPTION_KEY=not_configured`, `GITHUB_OAUTH_CREDENTIALS=optional_not_configured`).
2. `.\.venv\Scripts\python.exe -m app.core.config_validation --require-github-oauth`
   - Result: `valid=False`, cleanly reported missing `GITHUB_TOKEN_ENCRYPTION_KEY`, `GITHUB_OAUTH_CLIENT_ID`, and `GITHUB_OAUTH_CLIENT_SECRET` with zero secrets printed.

---

## 4. Remaining Manual Staging Actions

1. Create GitHub OAuth App(s) and set `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, and `GITHUB_OAUTH_REDIRECT_URI` per `docs/STAGING_CONFIGURATION_GUIDE.md`.
2. Generate and securely back up `GITHUB_TOKEN_ENCRYPTION_KEY` using `Fernet.generate_key()`.
3. For staging deployment, set `ENVIRONMENT=production`, explicit HTTPS `CORS_ORIGINS`, `FRONTEND_URL`, `REDIS_URL`, and `POSTGRES_DATABASE_URL`, then run `python -m app.core.config_validation --require-github-oauth` before starting API and worker services.
