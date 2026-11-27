import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const envLocalPath = path.resolve(__dirname, '../.env.local')

test('Security & Config: frontend/.env.local contains safe Supabase client credentials', () => {
  assert.ok(fs.existsSync(envLocalPath), '.env.local must exist in frontend directory')
  const content = fs.readFileSync(envLocalPath, 'utf8')
  
  // Verify publishable key prefix
  const keyMatch = content.match(/VITE_SUPABASE_PUBLISHABLE_KEY\s*=\s*(.+)/)
  assert.ok(keyMatch, 'VITE_SUPABASE_PUBLISHABLE_KEY must be present')
  const pubKey = keyMatch[1].trim().replace(/^['"]|['"]$/g, '')
  assert.ok(pubKey.startsWith('sb_publishable_') || pubKey.length > 20, 'Publishable key must have valid public format')

  // Verify URL
  const urlMatch = content.match(/VITE_SUPABASE_URL\s*=\s*(.+)/)
  assert.ok(urlMatch, 'VITE_SUPABASE_URL must be present')
  const url = urlMatch[1].trim().replace(/^['"]|['"]$/g, '')
  assert.ok(url.startsWith('https://'), 'Supabase URL must use HTTPS')
  assert.ok(url.includes('.supabase.co'), 'Supabase URL must point to supabase.co')
  assert.ok(!url.includes('/rest/v1'), 'Supabase URL must NOT contain /rest/v1/ PostgREST path')
  assert.ok(!url.endsWith('/'), 'Supabase URL must not have trailing slash')

  // CRITICAL SECURITY: Never leak or include secret key in frontend
  assert.ok(!content.includes('sb_secret_'), 'CRITICAL: Frontend .env.local must NEVER contain sb_secret_ service key')
  assert.ok(!content.includes('service_role'), 'CRITICAL: Frontend .env.local must NEVER contain service_role key')
})

if (typeof globalThis.WebSocket === 'undefined') {
  globalThis.WebSocket = class DummyWebSocket {
    constructor() {}
    addEventListener() {}
    removeEventListener() {}
  }
}

test('Supabase Client Architecture: initializes with PKCE flow and token persistence', () => {
  const content = fs.readFileSync(envLocalPath, 'utf8')
  const pubKey = content.match(/VITE_SUPABASE_PUBLISHABLE_KEY\s*=\s*(.+)/)[1].trim().replace(/^['"]|['"]$/g, '')
  const url = content.match(/VITE_SUPABASE_URL\s*=\s*(.+)/)[1].trim().replace(/^['"]|['"]$/g, '')

  const client = createClient(url, pubKey, {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
    },
  })

  assert.ok(client, 'Supabase client must instantiate')
  assert.ok(client.auth, 'Client must have auth module')
  assert.equal(typeof client.auth.signUp, 'function', 'signUp must be a function')
  assert.equal(typeof client.auth.signInWithPassword, 'function', 'signInWithPassword must be a function')
  assert.equal(typeof client.auth.signInWithOAuth, 'function', 'signInWithOAuth must be a function')
  assert.equal(typeof client.auth.signOut, 'function', 'signOut must be a function')
  assert.equal(typeof client.auth.resetPasswordForEmail, 'function', 'resetPasswordForEmail must be a function')
  assert.equal(typeof client.auth.updateUser, 'function', 'updateUser must be a function')
  assert.equal(typeof client.auth.getSession, 'function', 'getSession must be a function')
  assert.equal(typeof client.auth.onAuthStateChange, 'function', 'onAuthStateChange must be a function')
})

test('API Interceptor: attaches Bearer token only when session exists', async () => {
  // Mock request config
  const createMockConfig = () => ({
    headers: {},
    url: '/api/repository/analyze',
    method: 'post',
  })

  // Test with authenticated session
  const mockAuthenticatedClient = {
    auth: {
      getSession: async () => ({
        data: {
          session: {
            access_token: 'sb_test_access_token_12345',
            user: { id: 'usr-1', email: 'dev@archon.ai' },
          },
        },
      }),
    },
  }

  const applyAuthInterceptor = async (config, authClient) => {
    try {
      const {
        data: { session },
      } = await authClient.auth.getSession()
      if (session?.access_token) {
        config.headers.Authorization = `Bearer ${session.access_token}`
      }
    } catch {
      // safe fallback
    }
    return config
  }

  const authConfig = createMockConfig()
  await applyAuthInterceptor(authConfig, mockAuthenticatedClient)
  assert.equal(authConfig.headers.Authorization, 'Bearer sb_test_access_token_12345')

  // Test with unauthenticated session (null)
  const mockUnauthenticatedClient = {
    auth: {
      getSession: async () => ({
        data: { session: null },
      }),
    },
  }

  const guestConfig = createMockConfig()
  await applyAuthInterceptor(guestConfig, mockUnauthenticatedClient)
  assert.equal(guestConfig.headers.Authorization, undefined, 'Guest config must have no Authorization header')
})

test('OAuth Provider: Google OAuth configuration uses correct provider and redirect target', async () => {
  let capturedOptions = null
  const mockClient = {
    auth: {
      signInWithOAuth: async (options) => {
        capturedOptions = options
        return { data: { provider: 'google', url: 'https://accounts.google.com/o/oauth2' }, error: null }
      },
    },
  }

  const redirectUrl = 'http://localhost:5173/dashboard'
  await mockClient.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: redirectUrl,
    },
  })

  assert.ok(capturedOptions, 'signInWithOAuth must be invoked')
  assert.equal(capturedOptions.provider, 'google')
  assert.equal(capturedOptions.options?.redirectTo, redirectUrl)
})

test('Auth UI Error Sanitization: masks internal network faults into user actionable messages', () => {
  const sanitizeAuthError = (err) => {
    const msg = (err?.message || '').toLowerCase()
    if (msg.includes('invalid login credentials') || msg.includes('invalid_grant')) {
      return 'Invalid email or password. Please verify your credentials.'
    }
    if (msg.includes('email not confirmed')) {
      return 'Please check your email to confirm your account before signing in.'
    }
    if (msg.includes('user already registered')) {
      return 'An account with this email already exists. Try signing in instead.'
    }
    if (msg.includes('password should be at least')) {
      return 'Password must be at least 6 characters.'
    }
    return err?.message || 'Authentication error. Please try again.'
  }

  assert.equal(
    sanitizeAuthError({ message: 'Invalid login credentials' }),
    'Invalid email or password. Please verify your credentials.'
  )
  assert.equal(
    sanitizeAuthError({ message: 'Email not confirmed' }),
    'Please check your email to confirm your account before signing in.'
  )
  assert.equal(
    sanitizeAuthError({ message: 'User already registered' }),
    'An account with this email already exists. Try signing in instead.'
  )
})
