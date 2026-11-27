# ARCHON — Phase 2: Backend Authentication & Multi-Tenant Security Plan (Revised)

**Project:** ARCHON — AI-Based GitHub Repository Documentation Generator  
**Document:** Phase 2 Security Architecture & Multi-Tenant Isolation Specification  
**Status:** Audit & Security Design Refined (No Code / Schema Modified)  
**Date:** November 2026  

---

## 1. Executive Summary & Architecture Preservation

This document specifies the refined security blueprint for **server-side personal account isolation** and **cryptographically verified multi-tenancy** in ARCHON.

### Core Architectural Invariants Preserved
- **Backend Framework:** FastAPI remains the sole backend framework and business logic coordinator.
- **Persistence Store:** Local Docker PostgreSQL 17 (`127.0.0.1:5433`, database `archon`) with Psycopg 3 remains the sole database.
- **Authentication Provider:** Supabase Auth (`ARCHON_AUTH`) operates strictly as an identity provider via asymmetric **JWKS (`ES256`)** token verification. **No application data will ever reside in Supabase PostgreSQL.**
- **AI Integration:** Google Gemini integration remains completely unchanged.
- **Frontend UI:** Existing React + Vite + TypeScript frontend, login screens, and visual styling are preserved.
- **Legacy Records:** All existing database records and primary keys are preserved without premature alteration.

> [!IMPORTANT]
> **Audit & Design Phase:** In accordance with strict instructions, **no application code has been modified** and **no database migrations have been executed**. This refined specification incorporates detailed payload audits, strict six-table tenant scoping, snapshot access guards, and sensitive diagnostic protection.

---

## 2. Six-Table Complete Ownership & Access Control Matrix

ARCHON persists data across **six PostgreSQL tables**. Every table is assigned an explicit multi-tenant ownership model and authorization policy:

```mermaid
erDiagram
    USERS ||--o{ REPOSITORY_ANALYSES : "owns directly"
    USERS ||--o{ ANALYSIS_SNAPSHOTS : "owns directly"
    USERS ||--o{ DOCUMENTATION : "owns directly"
    USERS ||--o{ REPOSITORY_SNAPSHOTS : "owns directly"
    USERS ||--o{ SYNTHESIS_PASSES : "owns directly"
    USERS ||--o{ SOURCE_ANALYSIS_CACHE : "owns partition"
```

| Table Name | Current PK | Needs `user_id` Column? | Ownership Type | SELECT Authorization | INSERT / UPDATE Authorization | DELETE Authorization | Cross-User Access Prevention |
|---|---|---|---|---|---|---|---|
| **`repository_analyses`** | `(repository_id)` | **YES (`UUID NULL`)** | Direct User Ownership | `WHERE user_id = :uid AND repository_id = :repo` | Upsert bounded strictly to `(user_id, repository_id)` | `WHERE user_id = :uid AND repository_id = :repo` | Unique index on `(user_id, repository_id)`. User A analyzing a repo never overwrites or views User B's repo. |
| **`analysis_snapshots`** | `(snapshot_id)` | **YES (`UUID NULL`)** | Direct User Ownership + Repo Association | `WHERE user_id = :uid AND snapshot_id = :sid` | Insert tagged with `:uid`. Update only by owner. | `WHERE user_id = :uid AND snapshot_id = :sid` | UUID possession alone is **rejected**. Querying a snapshot ID requires matching `user_id`. |
| **`documentation`** | `(id)` | **YES (`UUID NULL`)** | Direct User Ownership + Snapshot Link | `WHERE user_id = :uid AND id = :doc_id` | Insert tagged with `:uid`. Status updates only by owner. | `WHERE user_id = :uid AND id = :doc_id` | Document IDs and ZIP downloads (`/download`) require matching `user_id`. |
| **`repository_snapshots`** | `(repository_id, fingerprint)` | **YES (`UUID NULL`)** | Direct User Ownership | `WHERE user_id = :uid AND repository_id = :repo AND fingerprint = :fp` | Insert tagged with `:uid`. | `WHERE user_id = :uid AND repository_id = :repo` | Composite isolation on `(user_id, repository_id, fingerprint)`. |
| **`synthesis_passes`** | `(repository_id, fingerprint, pass_number)` | **YES (`UUID NULL`)** | Direct User Ownership | `WHERE user_id = :uid AND repository_id = :repo AND fingerprint = :fp` | Insert/update tagged with `:uid`. | `WHERE user_id = :uid AND repository_id = :repo` | Intermediate LLM synthesis passes are strictly private to the requesting user. |
| **`source_analysis_cache`** | `(cache_key)` | **YES (`UUID NULL`)** | User-Scoped Cache Partition | `WHERE user_id = :uid AND cache_key = :key` | Insert/update tagged with `:uid`. | User LRU pruning scoped to `WHERE user_id = :uid`. | User A's parsed AST docstrings, function signatures, and class names are completely isolated from User B. |

### Access Control Operational Details

1. **`repository_analyses`:**
   - **Primary Key Integrity:** The existing schema uses `PRIMARY KEY (repository_id)`. In Phase 2, a unique partial index `CREATE UNIQUE INDEX uq_repo_analyses_user_repo ON repository_analyses (user_id, repository_id) WHERE user_id IS NOT NULL` allows different users to independently analyze the same public repository (e.g. `octocat/Hello-World`) without primary key collisions or overwrites.
   - **In-Memory Cache Guard:** The backend in-memory dictionary `_analyses` will be keyed by `(user_id, repository_id)` instead of bare `repository_id`.

2. **`analysis_snapshots` & `repository_snapshots`:**
   - **No IDOR via UUIDs:** Possessing or guessing a `snapshot_id` UUID provides zero access unless the token's `user_id` matches the snapshot's stored `user_id`.
   - **Parent Relationship Enforcement:** Snapshot retrieval routes (`/snapshots/{snapshot_id}`) verify that both the repository name and the snapshot belong to the caller.

3. **`documentation`:**
   - **ZIP Export Security:** `GET /api/documentation/{id}/download` queries `WHERE id = %s AND user_id = %s`. Unauthorized attempts to stream generated documentation archives fail with `404 Not Found`.

---

## 3. Source Analysis Cache Security & Payload Audit

### 3.1 Live Database Payload Inspection
Direct inspection of sample records from `source_analysis_cache` (currently 3,000 rows) revealed that `result_json` contains:
- **Full Source Docstrings:** Multi-line docstrings describing private business logic and algorithmic validation.
- **Detailed Symbol Information:** Internal class names, method names, decorators, inheritance bases, and parameter types (e.g. `rte_component_class: object(BaseRTEComponent)`).
- **Import Statements:** Internal package dependencies, relative module paths, and alias imports.
- **Summary Text:** Language and parser statistics describing module structure.

### 3.2 Finding: Global Sharing is Unsafe
Classifying `source_analysis_cache` as globally shared based solely on a SHA-256 content key creates critical privacy and security risks:
1. **Confidentiality Breach:** If User A analyzes a private repository, its AST docstrings and symbol names are stored in `source_analysis_cache`. Any shared cache lookup could expose User A's private docstrings and function signatures to User B.
2. **Timing / Enumeration Attacks:** A malicious tenant could probe the existence of known hashes or precomputed code snippets to deduce code structure in another user's private projects.

### 3.3 User-Scoped Cache Isolation Architecture
`source_analysis_cache` will be **strictly partitioned per user account**:
- **Schema Modification:** Add `user_id UUID NULL`.
- **Query Scoping:**
  ```sql
  SELECT result_json FROM source_analysis_cache
  WHERE user_id = %s AND cache_key = %s AND parser_version = %s
  ```
- **Insert Scoping:**
  ```sql
  INSERT INTO source_analysis_cache (user_id, cache_key, parser_version, result_json, updated_at)
  VALUES (%s, %s, %s, %s, %s)
  ON CONFLICT (user_id, cache_key) DO UPDATE SET ...
  ```
- **Pruning Scoping:** Cache LRU pruning operates only on the current user's cache partition (`DELETE FROM source_analysis_cache WHERE user_id = :uid ...`).

---

## 4. Complete Endpoint Classification (38 Routes)

Every API endpoint is classified into one of three distinct access tiers:

### Tier 1: Public Health Probe (1 Endpoint)
Unauthenticated operational probe required by external orchestrators and monitoring tools.
- `GET /api/health` — Returns `{"status": "ok"}`. Zero user or system data exposed.

### Tier 2: Administrative / Diagnostic Endpoints (2 Endpoints)
Sensitive internal operations that reveal AI architecture configuration or trigger external API billing/consumption. **Must never be exposed publicly.**
- `GET /api/health/gemini` — **Requires Authentication (`get_current_user`)**. Exposes configured model names and SDK initialization status.
- `GET /api/diagnostics/gemini` — **Requires Admin Authentication (`get_admin_user` / verified staff)**. Can execute live test queries (`verify=True`), which consumes Gemini API quotas and exposes internal timeout/retry configurations.

### Tier 3: Authenticated Personal Workspace Endpoints (35 Endpoints)
Strictly protected by `Depends(get_current_user)`. All reads and mutations are scoped to the caller's verified `user_id`.

#### Workspace Dashboard (4 Endpoints)
- `GET /api/workspace/summary` — Aggregates scoped strictly to caller's repositories, snapshots, and documentation.
- `GET /api/workspace/repositories` — Lists caller's analyzed repositories.
- `GET /api/workspace/history` — Lists caller's snapshot history.
- `GET /api/workspace/documentation` — Lists caller's documentation library.

#### Repository Intelligence & AST (24 Endpoints)
- `POST /api/repository/analyze` — Analyzes repository and assigns root ownership to caller.
- `GET /api/repository/{id}` — Scoped repository metadata.
- `GET /api/repository/{owner}/{repo}` — Scoped repository metadata by name.
- `GET /api/repository/{owner}/{repo}/snapshots/{snapshot_id}` — Scoped snapshot metadata.
- `GET /api/repository/{id}/history` & `GET /api/repository/{owner}/{repo}/history` — Scoped snapshot history.
- `GET /api/repository/{id}/structure` & `GET /api/repository/{owner}/{repo}/structure` — Scoped directory tree.
- `GET /api/repository/{id}/source` & `GET /api/repository/{owner}/{repo}/source` — Scoped source file excerpts.
- `GET /api/repository/{id}/source-analysis` & `GET /api/repository/{owner}/{repo}/source-analysis` — Scoped AST function/class data.
- `GET /api/repository/{id}/symbols` & `GET /api/repository/{owner}/{repo}/symbols` — Scoped symbol search.
- `GET /api/repository/{id}/dependencies` & `GET /api/repository/{owner}/{repo}/dependencies` — Scoped dependency graph.
- `GET /api/repository/{id}/graph` & `GET /api/repository/{owner}/{repo}/graph` — Scoped architecture graph.
- `GET /api/repository/{id}/context` & `GET /api/repository/{owner}/{repo}/context` — Scoped repository context.
- `GET /api/repository/{id}/knowledge-graph` & `GET /api/repository/{owner}/{repo}/knowledge-graph` — Scoped knowledge graph.
- `GET /api/repository/{id}/deployment-graph` & `GET /api/repository/{owner}/{repo}/deployment-graph` — Scoped deployment topology.
- `POST /api/repository/{id}/ask` & `POST /api/repository/{owner}/{repo}/ask` — Verifies caller owns snapshot before executing Gemini Q&A.

#### Documentation Generation & Export (7 Endpoints)
- `POST /api/documentation/generate` — Generates documentation and assigns ownership to caller.
- `GET /api/documentation/by-snapshot/{snapshot_id}` — Scoped documentation by snapshot ID.
- `GET /api/documentation/library` — Caller's documentation projects.
- `GET /api/documentation/{document_id}` — Scoped documentation read.
- `GET /api/documentation/{document_id}/wiki` — Scoped documentation wiki read.
- `GET /api/documentation/{document_id}/download` — Verifies caller ownership before streaming ZIP export.

---

## 5. Cryptographic JWT Verification Specification

```mermaid
flowchart TD
    Req["Incoming HTTP Request"] --> HasHdr{"Authorization Header<br/>Present & Starts with 'Bearer '?"}
    HasHdr -- No --> E401["401 Unauthorized<br/>Missing credentials"]
    HasHdr -- Yes --> ParseHdr["Parse Unverified JWT Header"]
    ParseHdr --> AlgCheck{"alg == 'ES256'?"}
    AlgCheck -- No --> E401Alg["401 Unauthorized<br/>Disallowed algorithm"]
    AlgCheck -- Yes --> GetKey["Lookup kid in PyJWKClient Cache"]
    GetKey --> KeyCached{"kid Found in Cache?"}
    KeyCached -- No --> RefreshJWKS["Fetch https://.../.well-known/jwks.json<br/>(Rate limited: 1 req / 10s)"]
    RefreshJWKS --> KeyExists{"kid in Fresh JWKS?"}
    KeyExists -- No --> E401Kid["401 Unauthorized<br/>Unknown signing key"]
    KeyExists -- Yes --> Decode
    KeyCached -- Yes --> Decode["Verify Signature with EC Public Key"]
    Decode --> VerifyClaims{"Validate Claims:<br/>iss == Supabase Auth URL<br/>aud == 'authenticated'<br/>exp > now()<br/>sub == Valid UUIDv4"}
    VerifyClaims -- Invalid --> E401Claims["401 Unauthorized<br/>Invalid or Expired Claims"]
    VerifyClaims -- Valid --> Context["Construct UserContext(id=sub, email=email)<br/>Inject into Route via FastAPI Depends"]
```

### 5.1 Verification Parameters
- **Public JWKS URL:** `https://myjlagzwkxufpayxyixs.supabase.co/auth/v1/.well-known/jwks.json`
- **Signing Algorithm:** Strictly `ES256` (NIST P-256 curve). Reject `none`, `HS256`, `RS256`, or missing `alg`.
- **Issuer (`iss`):** Must exactly match `https://myjlagzwkxufpayxyixs.supabase.co/auth/v1`.
- **Audience (`aud`):** Must match `authenticated`.
- **Expiration (`exp`):** Reject expired tokens. Clock-skew leeway: 60 seconds.
- **Subject (`sub`):** Must parse into a valid `uuid.UUID`.

### 5.2 JWKS Key Rotation & Caching
- **Cache Policy:** In-memory caching with a 1-hour TTL (`lifespan=3600`).
- **Rotation Behavior:** If a JWT contains an unrecognized `kid`, the client automatically purges stale cached keys and fetches the latest JWKS set once.
- **DoS Mitigation:** A token bucket restricts JWKS HTTP fetches to a maximum of 1 refresh per 10 seconds, preventing denial-of-service via spoofed `kid` values.

### 5.3 Error Handling & HTTP Status Responses
All authentication failures return `HTTP 401 Unauthorized` with appropriate RFC 6750 headers:
- Missing Token: `WWW-Authenticate: Bearer`
- Expired Token: `WWW-Authenticate: Bearer error="invalid_token", error_description="The token has expired"`
- Invalid Signature: `WWW-Authenticate: Bearer error="invalid_token", error_description="Invalid signature"`

---

## 6. Legacy Data Isolation & Ownership Assignment

### 6.1 Strict Isolation of Unassigned Records
- All existing 9 `repository_analyses`, 30 `analysis_snapshots`, and 21 `documentation` records will retain `user_id = NULL`.
- All regular user queries filter with `WHERE user_id = :authenticated_user_id`. Because `NULL != :authenticated_user_id`, **legacy records are mathematically impossible to expose through ordinary user requests**.
- New users will always start with a clean, private workspace (`0 repositories, 0 snapshots`).

### 6.2 Safe Local-Only Legacy Ownership Claim Tool
A dedicated command-line administration script will be created at:  
`backend/app/scripts/claim_legacy_data.py`

#### Capabilities:
1. **List Unassigned Records:** Previews all records with `user_id IS NULL`.
2. **Dry Run Mode (`--dry-run`):** Reports affected rows without writing to the database.
3. **Explicit Assignment (`--user-email <email>` or `--user-id <UUID>`):**
   - Validates that the target user ID is a valid UUID.
   - Atomically updates:
     ```sql
     BEGIN;
     UPDATE repository_analyses SET user_id = :uid WHERE user_id IS NULL;
     UPDATE analysis_snapshots SET user_id = :uid WHERE user_id IS NULL;
     UPDATE documentation SET user_id = :uid WHERE user_id IS NULL;
     UPDATE repository_snapshots SET user_id = :uid WHERE user_id IS NULL;
     UPDATE synthesis_passes SET user_id = :uid WHERE user_id IS NULL;
     UPDATE source_analysis_cache SET user_id = :uid WHERE user_id IS NULL;
     COMMIT;
     ```
4. **Selective Repository Assignment (`--repo <owner/repo>`):** Allows claiming a single project rather than the entire database.

---

## 7. Multi-Tenant Regression Test Suite

A dedicated automated test file `backend/tests/test_multi_tenant_security.py` will be created to verify cross-tenant isolation before production deployment:

```python
# Test Case Matrix in test_multi_tenant_security.py:
def test_unauthenticated_requests_rejected_with_401():
    """Confirms all 35 protected endpoints reject requests without a valid Bearer token."""

def test_user_a_cannot_list_user_b_repositories():
    """User A calls /api/workspace/repositories; sees only User A's repositories."""

def test_user_a_cannot_access_user_b_snapshots():
    """User A attempts to access User B's snapshot ID; receives 404 Not Found."""

def test_user_a_cannot_access_user_b_documentation():
    """User A calls /api/documentation/{user_b_doc_id}; receives 404 Not Found."""

def test_user_a_cannot_download_user_b_documentation_zip():
    """User A calls /api/documentation/{user_b_doc_id}/download; receives 404 Not Found."""

def test_user_a_cannot_access_user_b_source_excerpts():
    """User A attempts /api/repository/{id}/source for User B's repo; receives 404 Not Found."""

def test_user_a_cannot_invoke_ask_archon_on_user_b_snapshot():
    """User A attempts POST /api/repository/{id}/ask on User B's snapshot; receives 404 Not Found."""

def test_source_analysis_cache_isolated_between_users():
    """Confirms User A's AST cache entries are not returned for User B."""

def test_legacy_unassigned_data_hidden_from_new_users():
    """Confirms a fresh user account sees 0 repositories and 0 snapshots."""

def test_tampered_or_expired_jwt_rejected():
    """Confirms forged ES256 signatures, alg:none, and expired tokens receive 401."""
```

---

## 8. Implementation Sequence & File Modifications

When approved, Phase 2 implementation will execute in the following 5 stages:

```mermaid
flowchart LR
    Stage1["Stage 1:<br/>PyJWT[crypto]<br/>core/auth.py<br/>ES256 JWKS"] --> Stage2["Stage 2:<br/>Safe DDL<br/>user_id UUID<br/>Tenant Indexes"]
    Stage2 --> Stage3["Stage 3:<br/>PostgresAdapter<br/>DocStore<br/>User Scoping"]
    Stage3 --> Stage4["Stage 4:<br/>Route Injection<br/>Memory Cache<br/>Diagnostics Guard"]
    Stage4 --> Stage5["Stage 5:<br/>Regression Tests<br/>Isolation Verification<br/>Legacy Tool"]
```

### Files to be Modified in Implementation Phase:
- `backend/requirements.txt` — Add `pyjwt[crypto]>=2.8.0`.
- `backend/app/core/auth.py` (New) — Centralized `get_current_user` and `get_admin_user` dependencies.
- `backend/app/config.py` — Add `supabase_url` and `supabase_jwks_url` configurations.
- `backend/app/services/db/postgres_adapter.py` — Update all SQL queries to require and filter by `user_id`.
- `backend/app/services/documentation_store.py` — Pass `user_id` context to persistence adapter calls.
- `backend/app/routes/workspace.py` — Inject `Depends(get_current_user)` on all workspace endpoints.
- `backend/app/routes/repository.py` — Inject `Depends(get_current_user)`, key `_analyses` by `(user_id, repo_id)`.
- `backend/app/routes/documentation.py` — Inject `Depends(get_current_user)` on all documentation endpoints.
- `backend/app/main.py` — Protect `/api/health/gemini` and `/api/diagnostics/gemini`.
- `backend/app/scripts/claim_legacy_data.py` (New) — Local CLI tool for explicit legacy record assignment.
- `backend/tests/test_multi_tenant_security.py` (New) — Comprehensive automated multi-tenant regression test suite.

---

> [!IMPORTANT]
> **Audit & Security Plan Revision Complete. Awaiting User Approval.**  
> No application code or database records were modified. Please review this updated specification and confirm when ready to proceed with implementation.
