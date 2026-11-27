# ARCHON — Supabase Authentication & Multi-User Architecture Implementation Plan

## 1. Executive Summary & Objective

The objective of this project phase is to implement personal-account authentication for **ARCHON** using **Supabase** as the authentication provider, while preserving the existing monolithic application architecture:
- **Frontend:** React + Vite + TypeScript with Tailwind CSS and Lucide icons (dark premium developer aesthetic).
- **Backend:** FastAPI (Python 3.11).
- **Database:** Local PostgreSQL 17 running in Docker on port `5433` (database `archon`) via **Psycopg 3**.
- **AI / Intelligence:** Google Gemini API and AST/knowledge graph analysis pipelines.

### Crucial Architectural Boundaries
1. **Supabase is ONLY the authentication provider:** Supabase manages user identities, credentials, email verification, password resets, Google OAuth sessions, and JWT issuance.
2. **Application data stays in Docker PostgreSQL:** Application tables (`repository_analyses`, `analysis_snapshots`, `documentation`, `source_analysis_cache`, `synthesis_passes`) remain in the existing local PostgreSQL instance. No repository code, source snapshots, or generated documentation are migrated to Supabase PostgreSQL.
3. **Multi-User Personal Workspaces:** Each authenticated user has a private personal workspace. Users can only view, analyze, query, and download repositories they own. Cross-user access is strictly blocked at the database query level.

---

## 2. Environment Audit & Critical Security Findings

An audit of the frontend environment configuration in `frontend/.env.local` revealed a critical configuration anomaly:

```text
Configured keys in d:\ARCHON_CP\frontend\.env.local:
- VITE_SUPABASE_URL (Length: 46 characters, prefix: "sb_publishable_...")
- VITE_SUPABASE_PUBLISHABLE_KEY (Length: 41 characters, prefix: "sb_secret_...")
```

### Critical Findings & Security Risks

> [!CAUTION]
> **1. Secret Key Present in Frontend Configuration:**
> `VITE_SUPABASE_PUBLISHABLE_KEY` currently contains a key prefixed with `sb_secret_`. In Supabase, keys with prefix `sb_secret_` are **Service-Role / Secret Admin Keys**. Because Vite embeds all `VITE_*` environment variables directly into client-side JavaScript bundles, exposing this key would allow any browser visitor to bypass all authentication and Row Level Security rules across the entire Supabase project.

> [!WARNING]
> **2. Malformed / Inverted Supabase URL:**
> `VITE_SUPABASE_URL` currently contains `sb_publishable_...` instead of a valid HTTPS URL (e.g., `https://<project-ref>.supabase.co`). Initializing `@supabase/supabase-js` with this value will cause immediate runtime fatal errors (`TypeError: Invalid URL`).

### Required Configuration Remediation
Before executing the frontend integration, the environment variables must be reconfigured as follows:

| Environment Variable | Location | Expected Format | Purpose |
|---|---|---|---|
| `VITE_SUPABASE_URL` | `frontend/.env.local` | `https://<project-ref>.supabase.co` | Public Supabase project API gateway. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `frontend/.env.local` | `sb_publishable_...` (or public JWT `anon` key) | Public anonymous key for client SDK. Safe for browser. |
| `SUPABASE_URL` | `backend/.env` | `https://<project-ref>.supabase.co` | Used by FastAPI for JWKS endpoint validation. |
| `SUPABASE_JWT_AUDIENCE` | `backend/.env` | `authenticated` | Expected audience claim (`aud`) in Supabase JWTs. |
| `SUPABASE_SERVICE_ROLE_KEY` | `backend/.env` (Optional) | `sb_secret_...` | Kept strictly on the backend if admin user management is required. **Never exposed to frontend.** |

---

## 3. Existing Route Inventory & Ownership Audit

Every backend endpoint in ARCHON has been audited to determine its current security posture and required ownership enforcement:

### 3.1 Repository Routes (`backend/app/routes/repository.py` — prefix: `/api/repository`)

| Method | Endpoint | Current State | Required State | Ownership Rule |
|---|---|---|---|---|
| `POST` | `/api/repository/analyze` | Public (Unauthenticated) | **Protected (Auth required)** | Saves analysis and snapshot linked to `current_user.id`. |
| `GET` | `/api/repository/{repository_id}` | Public | **Protected** | Verified against `current_user.id`. Returns 404 if not owned. |
| `GET` | `/api/repository/{owner}/{repository}` | Public | **Protected** | Verified against `current_user.id`. Returns 404 if not owned. |
| `GET` | `/api/repository/{owner}/{repository}/snapshots/{snapshot_id}` | Public | **Protected** | Snapshot verified against `current_user.id`. |
| `GET` | `/api/repository/{repository_id}/history` | Public | **Protected** | Filtered strictly to snapshots owned by `current_user.id`. |
| `GET` | `/api/repository/{owner}/{repository}/history` | Public | **Protected** | Filtered strictly to snapshots owned by `current_user.id`. |
| `GET` | `/api/repository/{repository_id}/structure` | Public | **Protected** | Structure retrieved only for user's repository. |
| `GET` | `/api/repository/{owner}/{repository}/structure` | Public | **Protected** | Structure retrieved only for user's repository. |
| `GET` | `/api/repository/{repository_id}/source` | Public | **Protected** | Source excerpt bounded to snapshots owned by `current_user.id`. |
| `GET` | `/api/repository/{owner}/{repository}/source` | Public | **Protected** | Source excerpt bounded to snapshots owned by `current_user.id`. |
| `GET` | `/api/repository/{repository_id}/source-analysis` | Public | **Protected** | Verified against `current_user.id`. |
| `GET` | `/api/repository/{owner}/{repository}/source-analysis` | Public | **Protected** | Verified against `current_user.id`. |
| `GET` | `/api/repository/{repository_id}/symbols` | Public | **Protected** | Verified against `current_user.id`. |
| `GET` | `/api/repository/{owner}/{repository}/symbols` | Public | **Protected** | Verified against `current_user.id`. |
| `GET` | `/api/repository/{repository_id}/dependencies` | Public | **Protected** | Verified against `current_user.id`. |
| `GET` | `/api/repository/{owner}/{repository}/dependencies` | Public | **Protected** | Verified against `current_user.id`. |
| `GET` | `/api/repository/{repository_id}/graph` | Public | **Protected** | Architecture graph verified against `current_user.id`. |
| `GET` | `/api/repository/{owner}/{repository}/graph` | Public | **Protected** | Architecture graph verified against `current_user.id`. |
| `GET` | `/api/repository/{repository_id}/context` | Public | **Protected** | Context verified against `current_user.id`. |
| `GET` | `/api/repository/{repository_id}/knowledge-graph` | Public | **Protected** | Knowledge graph verified against `current_user.id`. |
| `GET` | `/api/repository/{repository_id}/deployment-graph` | Public | **Protected** | Deployment graph verified against `current_user.id`. |
| `POST` | `/api/repository/{repository_id}/ask` | Public | **Protected** | Q&A grounded only in snapshots owned by `current_user.id`. |
| `POST` | `/api/repository/{owner}/{repository}/ask` | Public | **Protected** | Q&A grounded only in snapshots owned by `current_user.id`. |
| `GET` | `/api/repository/{owner}/{repository}/knowledge-graph` | Public | **Protected** | Verified against `current_user.id`. |
| `GET` | `/api/repository/{owner}/{repository}/deployment-graph` | Public | **Protected** | Verified against `current_user.id`. |
| `GET` | `/api/repository/{owner}/{repository}/context` | Public | **Protected** | Verified against `current_user.id`. |

### 3.2 Documentation Routes (`backend/app/routes/documentation.py` — prefix: `/api/documentation`)

| Method | Endpoint | Current State | Required State | Ownership Rule |
|---|---|---|---|---|
| `POST` | `/api/documentation/generate` | Public | **Protected** | Generates documentation only for snapshots owned by user. |
| `GET` | `/api/documentation/by-snapshot/{snapshot_id}` | Public | **Protected** | Returns 404 if snapshot is not owned by user. |
| `GET` | `/api/documentation/library` | Public | **Protected** | Returns documentation records owned strictly by `current_user.id`. |
| `GET` | `/api/documentation/{document_id}` | Public | **Protected** | Returns 404 if document is not owned by user. |
| `GET` | `/api/documentation/{document_id}/wiki` | Public | **Protected** | Returns 404 if document is not owned by user. |
| `GET` | `/api/documentation/{document_id}/download` | Public | **Protected** | ZIP download allowed only if owned by user. |

### 3.3 Workspace Routes (`backend/app/routes/workspace.py` — prefix: `/api/workspace`)

| Method | Endpoint | Current State | Required State | Ownership Rule |
|---|---|---|---|---|
| `GET` | `/api/workspace/summary` | Public (Global counts) | **Protected** | Computes counts and recent activity strictly for `current_user.id`. |
| `GET` | `/api/workspace/repositories` | Public (Global list) | **Protected** | Returns only repositories owned by `current_user.id`. |
| `GET` | `/api/workspace/history` | Public (Global list) | **Protected** | Returns only snapshot history owned by `current_user.id`. |
| `GET` | `/api/workspace/documentation` | Public (Global list) | **Protected** | Returns only documentation owned by `current_user.id`. |

### 3.4 Public System Endpoints (Unprotected)
- `GET /api/health`: System health check (for Docker and reverse proxies).
- `GET /api/health/gemini`: Diagnostic verification for Gemini API status.

---

## 4. Database Schema & Ownership Changes

Currently, the Docker PostgreSQL database (`archon`) contains:
- 9 records in `repository_analyses`
- 30 records in `analysis_snapshots`
- 21 records in `documentation`
- 3,232 records in `source_analysis_cache`

None of these records currently have a `user_id` column.

### 4.1 Schema Migration DDL

```sql
-- 1. Create users identity mapping table
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY,                   -- Matches Supabase auth.users.id
    email TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    raw_user_meta_data JSONB,
    is_initial_admin BOOLEAN DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- 2. Alter repository_analyses to support multi-tenancy
-- Note: Two different users must be able to analyze the same repository independently!
ALTER TABLE repository_analyses ADD COLUMN IF NOT EXISTS user_id UUID;
CREATE INDEX IF NOT EXISTS idx_repo_analyses_user ON repository_analyses(user_id);

-- 3. Alter analysis_snapshots
ALTER TABLE analysis_snapshots ADD COLUMN IF NOT EXISTS user_id UUID;
CREATE INDEX IF NOT EXISTS idx_analysis_snapshots_user_repo ON analysis_snapshots(user_id, repository_id, created_at DESC);

-- 4. Alter repository_snapshots
ALTER TABLE repository_snapshots ADD COLUMN IF NOT EXISTS user_id UUID;
CREATE INDEX IF NOT EXISTS idx_repo_snapshots_user ON repository_snapshots(user_id, repository_id);

-- 5. Alter documentation
ALTER TABLE documentation ADD COLUMN IF NOT EXISTS user_id UUID;
CREATE INDEX IF NOT EXISTS idx_documentation_user ON documentation(user_id, repository_id, updated_at DESC);

-- 6. Alter synthesis_passes
ALTER TABLE synthesis_passes ADD COLUMN IF NOT EXISTS user_id UUID;
CREATE INDEX IF NOT EXISTS idx_synthesis_passes_user ON synthesis_passes(user_id, repository_id);

-- Note: source_analysis_cache remains a global content-addressable cache (keyed by SHA256 of source content + AST parser version).
-- It contains no user-specific or repository-identifying information and maximizes analysis performance.
```

### 4.2 Primary Key Evolution for Multi-Tenancy
Currently, `repository_analyses` uses `repository_id` as PRIMARY KEY. In a personal-account system, if User A analyzes `psf/requests` and User B also analyzes `psf/requests`, their workspaces must be isolated.
- The primary key for `repository_analyses` will evolve to composite: `PRIMARY KEY (user_id, repository_id)`.
- The primary key for `repository_snapshots` will evolve to composite: `PRIMARY KEY (user_id, repository_id, fingerprint)`.
- `analysis_snapshots` retains `snapshot_id UUID PRIMARY KEY`, with a foreign index on `(user_id, repository_id)`.

---

## 5. Existing Repository Data Migration Plan

To fulfill **Task 11** ("Preserve existing repository records and assign them safely to the initial account only after a verified ownership migration plan"):

### Migration Phases
1. **Phase A — Schema Backward Compatibility:**
   - Add `user_id` as nullable columns (`UUID NULL`).
   - Existing code continues to read existing records without breaking.
2. **Phase B — First User Registration / Initial Bootstrap:**
   - When the user registers their first account (or runs the initial migration bootstrap CLI `python -m app.cli.claim_initial_data`), ARCHON records the user in `users`.
   - If no records have been assigned a `user_id` yet, a transaction assigns all existing orphaned records (`WHERE user_id IS NULL`) to that first user's UUID:
     ```sql
     UPDATE repository_analyses SET user_id = :initial_user_id WHERE user_id IS NULL;
     UPDATE analysis_snapshots SET user_id = :initial_user_id WHERE user_id IS NULL;
     UPDATE repository_snapshots SET user_id = :initial_user_id WHERE user_id IS NULL;
     UPDATE documentation SET user_id = :initial_user_id WHERE user_id IS NULL;
     UPDATE synthesis_passes SET user_id = :initial_user_id WHERE user_id IS NULL;
     ```
   - Update `users.is_initial_admin = TRUE`.
3. **Phase C — Enforce Strict Not-Null Constraints:**
   - Once all legacy records are verified and assigned, enforce `user_id UUID NOT NULL` with foreign key constraints referencing `users(id) ON DELETE CASCADE`.

---

## 6. Secure FastAPI JWT Verification Strategy

### 6.1 JWKS Architecture
FastAPI will not use manual shared secrets or insecure client tokens. It will verify tokens using Supabase's published JWKS (JSON Web Key Set):
- **JWKS Endpoint:** `f"{SUPABASE_URL}/auth/v1/.well-known/jwks.json"`
- **Supported Algorithms:** `ES256` (modern Supabase ECC keys) and `RS256` (RSA keys).

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Frontend as React + Vite
    participant Supabase as Supabase Auth (ARCHON_AUTH)
    participant Backend as FastAPI Backend
    participant PG as Docker PostgreSQL 17

    User->>Frontend: Enters credentials / Google OAuth
    Frontend->>Supabase: signInWithPassword() or signInWithOAuth()
    Supabase-->>Frontend: Returns Session + JWT (access_token)
    User->>Frontend: Clicks "Analyze Repository" or opens workspace
    Frontend->>Backend: HTTP Request + Header `Authorization: Bearer <JWT>`
    Backend->>Backend: Retrieve cached JWKS public keys
    Backend->>Backend: Verify signature, exp, iss, and aud="authenticated"
    Backend->>PG: Upsert user record into `users` table
    Backend->>PG: Execute query scoped to WHERE user_id = current_user.id
    PG-->>Backend: Isolated user records
    Backend-->>Frontend: 200 OK + User's private workspace data
```

### 6.2 Token Validation Criteria
Every request to a protected endpoint must pass:
1. **Header Inspection:** Bearer token present in `Authorization` header. Missing token returns `401 Unauthorized`.
2. **Signature Verification:** Decoded using the matching public key (`kid`) fetched from Supabase JWKS.
3. **Audience Check:** `aud` claim must equal `"authenticated"`.
4. **Issuer Check:** `iss` claim must match `f"{SUPABASE_URL}/auth/v1"`.
5. **Expiration Check:** `exp` must be in the future (checked with UTC timestamp).
6. **Subject Identification:** `sub` claim is extracted as the authenticated `user_id` (UUID).

### 6.3 In-Memory JWKS Key Cache
To prevent performance degradation on every API call:
- A `JwksKeyManager` class will cache JWKS public keys in memory with a 1-hour TTL.
- If a token arrives with an unknown `kid` (indicating key rotation), the cache is proactively refreshed once.

---

## 7. Frontend Authentication Architecture & UX

### 7.1 Libraries & Client Setup
- Add dependency: `@supabase/supabase-js`.
- Create centralized client: `src/services/supabase.ts`.
- Automatically configure persistent session handling via Supabase's secure browser session storage.

### 7.2 Auth Context & Provider (`src/contexts/AuthContext.tsx`)
Create a React Context providing:
- `user: User | null` (current Supabase user metadata).
- `session: Session | null` (current access and refresh tokens).
- `loading: boolean` (initial session recovery state).
- `signInWithPassword(email, password)`
- `signUpWithPassword(email, password)`
- `signInWithGoogle()`
- `signOut()`
- `resetPassword(email)`
- `updatePassword(newPassword)`

The provider subscribes to `supabase.auth.onAuthStateChange((event, session) => ...)` to update session state in real-time across tabs and handle token expiration/refresh automatically.

### 7.3 Axios Request Interceptor (`src/services/api.ts`)
Update the Axios instance in `src/services/api.ts`:
```typescript
api.interceptors.request.use(async (config) => {
  const { data: { session } } = await supabase.auth.getSession()
  if (session?.access_token) {
    config.headers.Authorization = `Bearer ${session.access_token}`
  }
  return config
})
```
Add a response interceptor: If an API returns `401 Unauthorized`, trigger session refresh or sign-out redirect.

### 7.4 Protected Routing & Navigation (`src/App.tsx`)
```typescript
<Routes>
  {/* Public Marketing & Auth Pages */}
  <Route path="/landing" element={<LandingPage />} />
  <Route path="/login" element={<AuthPage mode="login" />} />
  <Route path="/signup" element={<AuthPage mode="signup" />} />
  <Route path="/forgot-password" element={<ForgotPasswordPage />} />
  <Route path="/reset-password" element={<ResetPasswordPage />} />

  {/* Protected Personal Workspace Routes */}
  <Route path="/" element={<ProtectedRoute><WorkspaceHome /></ProtectedRoute>} />
  <Route path="/dashboard/*" element={<ProtectedRoute><WorkspaceHome /></ProtectedRoute>} />
  <Route path="/workspace/:owner/:repository/:snapshotId" element={<ProtectedRoute><Workspace /></ProtectedRoute>} />
  <Route path="*" element={<Navigate to="/" replace />} />
</Routes>
```

### 7.5 Design Direction: Dark Premium Aesthetic
All authentication screens (Login, Signup, Forgot Password, Reset Password) will adopt ARCHON's signature visual identity:
- Deep charcoal/black backgrounds (`#0a0d0c`, `#0e1312`).
- Subtle radial ambient glows in neon lime green (`#10b981` / `#22c55e` / `#a3e635`).
- Crisp dark inputs with subtle border highlights on focus.
- Branded Google OAuth button alongside standard Email/Password tabs.
- Meaningful loading states with custom animated spinners.
- Inline toast notifications for email verification messages and errors.
- **Header Profile Pill:** Add a sleek user avatar/menu in both `WorkspaceHome` and `Workspace` topbars showing the user's email, account tier ("Personal Workspace"), and one-click "Sign Out".

---

## 8. Implementation Steps & Sequencing

```mermaid
flowchart TD
    S1[Phase 1: Environment Correction & Dependencies] --> S2[Phase 2: Database Schema & Migration Service]
    S2 --> S3[Phase 3: FastAPI Supabase JWKS Guard & Dependency]
    S3 --> S4[Phase 4: Route Ownership Enforcement]
    S4 --> S5[Phase 5: Frontend Auth Provider & Supabase Client]
    S5 --> S6[Phase 6: Auth Screens & Protected Routing]
    S6 --> S7[Phase 7: Automated Security & Regression Tests]
    S7 --> S8[Phase 8: End-to-End Verification & Documentation]
```

### Phase 1: Environment Correction & Dependencies
1. User provides correct `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `frontend/.env.local`. Remove secret key.
2. Install `@supabase/supabase-js` in `frontend/`.
3. Install `pyjwt[crypto]` in `backend/.venv` for JWKS verification.
4. Add `SUPABASE_URL` to `backend/.env`.

### Phase 2: Database Schema & Adapter Updates
1. Update `PostgresAdapter.initialize()` to idempotently create `users` table and add `user_id` columns to all repository and documentation tables.
2. Update all queries in `PostgresAdapter` to accept `user_id` and scope `SELECT`, `INSERT`, `UPDATE`, and `DELETE` operations strictly to `user_id`.
3. Implement `claim_initial_data()` utility to safely assign existing 9 repositories to the first registered user.

### Phase 3: FastAPI Supabase Authentication Layer
1. Create `backend/app/services/auth.py` with `SupabaseJWKSVerifier` and `get_current_user` dependency.
2. Return a validated `CurrentUser` Pydantic model (`id: UUID, email: str, role: str`).
3. Auto-sync user profile to local PostgreSQL `users` table upon authenticated request.

### Phase 4: Route Ownership Enforcement
1. Update route handlers in `repository.py`, `documentation.py`, and `workspace.py` to inject `user: CurrentUser = Depends(get_current_user)`.
2. Pass `user.id` into `DocumentationStore` and `PostgresAdapter`.
3. Enforce 404 responses for any request attempting to access another user's repository.

### Phase 5 & 6: Frontend Auth & UI Implementation
1. Create `src/services/supabase.ts` and `src/contexts/AuthContext.tsx`.
2. Wire Axios request interceptor with JWT header.
3. Build sleek ARCHON dark auth components:
   - `AuthModal` / `AuthPage` (Login / Signup with Email and Google OAuth).
   - `ForgotPasswordModal` and `ResetPasswordPage`.
   - `UserProfileMenu` in workspace topbar with Sign Out.
4. Protect all routes with `<ProtectedRoute>`.

### Phase 7 & 8: Testing & Verification
1. Add test suite `backend/tests/test_auth_security.py`:
   - Rejection of unauthenticated requests (401).
   - Rejection of expired / forged tokens (401).
   - Verification of cross-user isolation (User B cannot access User A's repo -> 404).
   - Personal workspace isolation (User B's workspace summary shows 0 repositories).
2. Run full regression test suite (confirming all 72 existing tests pass with auth mocks).
3. End-to-end verification of Google OAuth and Email signup in browser.

---

## 9. Security Risks & Threat Mitigation

| Threat / Risk | Mitigation Strategy |
|---|---|
| **Secret Key Exposure in Frontend Bundle** | Explicitly audited in Phase 1: remove `sb_secret_` from `.env.local`. Only `sb_publishable_` anon key allowed on frontend. |
| **Insecure Direct Object Reference (IDOR)** | Every database query requires `WHERE user_id = %s`. Repository IDs and Snapshot IDs alone are never trusted without user ownership check. |
| **Token Forgery / Tampering** | Asymmetric signature verification against Supabase JWKS. Strict validation of `iss`, `aud`, and `exp`. |
| **Cross-User Data Leakage in Workspace Views** | `get_workspace_summary`, `get_repositories`, and `get_workspace_history` filter strictly by `user_id`. Global queries are eliminated. |
| **Token Storage in LocalStorage Vulnerability** | Raw access tokens are not manually stored in `localStorage`. Supabase JS SDK manages PKCE sessions and refreshes automatically. |
| **Data Loss of Pre-Existing Analyses** | Migration plan preserves all 9 existing analyses, 30 snapshots, and 21 documentation records, assigning them safely to the initial verified user. |

---

## 10. Approval Checklist

Before implementing code modifications, please review and approve:

- [ ] Environment variable remediation: Confirm that `VITE_SUPABASE_URL` will be updated to `https://<project-ref>.supabase.co` and `VITE_SUPABASE_PUBLISHABLE_KEY` will receive the public anon key (removing the secret key from the frontend).
- [ ] Database ownership model: Confirm adding `user_id UUID` to `repository_analyses`, `analysis_snapshots`, and `documentation`.
- [ ] Legacy data assignment: Confirm assigning existing 9 repositories to the first registered account.
- [ ] JWT JWKS strategy: Confirm validating Supabase JWTs directly in FastAPI via Supabase JWKS.
- [ ] Ready to proceed with Phase 1 execution upon approval.
