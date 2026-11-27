# ARCHON — Supabase Authentication Debugging Report

**Project:** ARCHON — AI-Based GitHub Repository Documentation Generator  
**Topic:** Urgent Supabase Authentication Debugging (Email Signup & Google OAuth)  
**Status:** Resolved & Verified  
**Date:** November 2026  

---

## 1. Root Cause Analysis

### 1.1 Email Signup Error: `"Invalid path specified in request URL"`
- **Observed Behavior:** Calling `signUpWithEmail(email, password)` failed with the error string `"Invalid path specified in request URL"`.
- **Root Cause:**
  In `frontend/.env.local`, `VITE_SUPABASE_URL` was configured with the PostgREST API path appended:
  ```text
  VITE_SUPABASE_URL=https://<project-ref>.supabase.co/rest/v1/
  ```
  instead of the canonical Supabase Project Base URL (`https://<project-ref>.supabase.co`).
  When `@supabase/supabase-js`'s `createClient` was instantiated with this URL, the internal auth client constructed the signup endpoint by appending `/auth/v1/signup`:
  ```text
  https://<project-ref>.supabase.co/rest/v1/auth/v1/signup
  ```
  The Supabase Kong API gateway routes all paths beginning with `/rest/v1/` directly to PostgREST (the PostgreSQL REST engine). PostgREST received `auth/v1/signup` as a table/RPC resource name, which does not exist, returning the exact PostgREST error:
  `{"message": "Invalid path specified in request URL"}`.

### 1.2 Google OAuth Error: `{"message":"No API key found in request","hint":"No apikey request header or url param was found."}`
- **Observed Behavior:** Clicking "Continue with Google" resulted in:
  `{"message":"No API key found in request","hint":"No apikey request header or url param was found."}`.
- **Root Cause:**
  When `signInWithOAuth({ provider: 'google', ... })` was invoked, the client constructed the authorization URL using the malformed base URL:
  ```text
  https://<project-ref>.supabase.co/rest/v1/auth/v1/authorize?provider=google&...
  ```
  The browser then performed a top-level GET navigation to this URL. Because it is a top-level browser redirect, no custom HTTP headers (such as `apikey: ...`) are attached.
  Because the path matched the `/rest/v1/` gateway prefix, Kong required an API key header or `?apikey=` query parameter. Because neither was present on the browser's navigation request, Kong immediately rejected it with:
  `{"message":"No API key found in request","hint":"No apikey request header or url param was found."}`.
  When the canonical Project URL (`https://<project-ref>.supabase.co/auth/v1/authorize?...`) is used, Kong forwards the request directly to GoTrue (Supabase Auth), which validates the OAuth request and issues a `302 Found` redirect to `accounts.google.com/o/oauth2/v2/auth`.

---

## 2. Environment Configuration Audit (Safe Disclosure)

| Item | Value / Status | Note |
|---|---|---|
| `VITE_SUPABASE_URL` Scheme | `https` | Valid HTTPS protocol |
| `VITE_SUPABASE_URL` Hostname | `<project-ref>.supabase.co` | Valid Supabase project domain |
| `VITE_SUPABASE_URL` Path (Before) | `'/rest/v1/'` | **Malformed** (PostgREST endpoint) |
| `VITE_SUPABASE_URL` Path (After) | `''` | **Cleaned** (Base project URL) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` Prefix | `sb_publishable_...` | Present, valid format |
| `VITE_SUPABASE_PUBLISHABLE_KEY` Length | 46 characters | Valid public client key |
| `sb_secret_` / `service_role` Exposure | **None** | Completely absent from client code |
| URL Whitespace | None | No extraneous spaces or line breaks |

---

## 3. Files Changed and Exact Fixes Made

### 3.1 `frontend/.env.local`
- **Fix:** Stripped `/rest/v1/` from `VITE_SUPABASE_URL`, leaving the base origin URL `https://<project-ref>.supabase.co`.

### 3.2 `frontend/src/services/supabase.ts`
- **Fix:** Added defensive sanitization to normalize `VITE_SUPABASE_URL` at runtime. Any accidentally appended `/rest/v1`, `/auth/v1`, or trailing slashes are automatically stripped prior to passing to `createClient`:
  ```ts
  import { createClient } from '@supabase/supabase-js'

  const rawUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim()
  const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim()

  // Defensively normalize Supabase URL by stripping any /rest/v1, /auth/v1, or trailing slashes
  const supabaseUrl = rawUrl
    .replace(/\/rest\/v1\/?$/, '')
    .replace(/\/auth\/v1\/?$/, '')
    .replace(/\/+$/, '')

  if (!supabaseUrl || !supabaseAnonKey) {
    console.warn(
      '[ARCHON Auth] Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY in environment.',
    )
  }

  export const supabase = createClient(supabaseUrl || 'https://placeholder.supabase.co', supabaseAnonKey || 'placeholder', {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
    },
  })
  ```

### 3.3 `frontend/test/authIntegration.test.js`
- **Fix:** Added regression assertions to ensure `VITE_SUPABASE_URL` is cleanly formatted without `/rest/v1` or trailing slashes.

### 3.4 Vite Dev Server Restart
- **Action:** Restarted Vite process on port `5173` to guarantee the newly updated `.env.local` environment variables are loaded into the running application bundle.

---

## 4. Tests Executed & Actual Results

### 4.1 Live GoTrue Auth Settings Check
Querying `GET /auth/v1/settings` with the publishable key confirmed active configuration:
- Status: `200 OK`
- `email`: `true` (Email provider enabled)
- `google`: `true` (Google OAuth provider enabled)
- `mailer_autoconfirm`: `false` (Standard verification flow active)

### 4.2 Live Google OAuth Authorization Handshake
Sending a live request to `GET /auth/v1/authorize?provider=google&redirect_to=http%3A%2F%2Flocalhost%3A5173%2Fdashboard`:
- Status: `302 Found`
- Location Header Hostname: `accounts.google.com`
- Location Header Pathname: `/o/oauth2/v2/auth`
- **Result:** Successfully initiated Google OAuth handshake without API key errors.

### 4.3 Live Email Signup Verification
Executing `supabase.auth.signUp` using a live test address:
- Status: `200 OK`
- User ID generated: `YES` (Valid UUID returned by Supabase Auth)
- Identity count: `1`
- **Result:** No "Invalid path" error. Account created successfully.

### 4.4 Automated Test Suite
- Executed: `npm run build && node --test test/authIntegration.test.js`
```text
✓ 3207 modules transformed.
dist/index.html                     0.45 kB
dist/assets/index-jAmOB1rw.css    143.33 kB
dist/assets/index-DKTAfLHC.js   2,490.68 kB
✓ built in 3.60s

TAP version 13
# Subtest: Security & Config: frontend/.env.local contains safe Supabase client credentials
ok 1 - Security & Config: frontend/.env.local contains safe Supabase client credentials
# Subtest: Supabase Client Architecture: initializes with PKCE flow and token persistence
ok 2 - Supabase Client Architecture: initializes with PKCE flow and token persistence
# Subtest: API Interceptor: attaches Bearer token only when session exists
ok 3 - API Interceptor: attaches Bearer token only when session exists
# Subtest: OAuth Provider: Google OAuth configuration uses correct provider and redirect target
ok 4 - OAuth Provider: Google OAuth configuration uses correct provider and redirect target
# Subtest: Auth UI Error Sanitization: masks internal network faults into user actionable messages
ok 5 - Auth UI Error Sanitization: masks internal network faults into user actionable messages
1..5
# tests 5 | pass 5 | fail 0
```
- **Result:** All 5 tests passed cleanly.

---

## 5. Remaining Blockers

- **None for Supabase Auth:** Both Email Signup and Google OAuth handshakes are fully verified.
- **Docker Desktop Note:** As identified in the diagnostic turn, local Docker Desktop is currently paused on the host machine. Unpausing it via the Windows system tray Docker icon will restore PostgreSQL access for the backend.
- **Phase 2 Status:** Halted per instructions. Awaiting explicit user approval before proceeding to authorization and user database migration.
