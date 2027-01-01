import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { shouldRetryColdStart } from '../src/utils/apiRetry.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const publicDir = path.resolve(__dirname, '../public')

test('Cold-start retry allows one retry only for idempotent GET/HEAD 502/503/504 or network errors', () => {
  const getCfg = { method: 'get', url: '/api/workspace/summary' }
  const headCfg = { method: 'HEAD', url: '/api/health' }

  // Network error (no response) -> retry GET/HEAD once
  assert.equal(shouldRetryColdStart(new Error('Network Error'), getCfg), true)
  assert.equal(shouldRetryColdStart(new Error('Network Error'), headCfg), true)

  // Cold-start gateway statuses -> retry GET once
  assert.equal(shouldRetryColdStart({ response: { status: 502 } }, getCfg), true)
  assert.equal(shouldRetryColdStart({ response: { status: 503 } }, getCfg), true)
  assert.equal(shouldRetryColdStart({ response: { status: 504 } }, getCfg), true)

  // Never retry a second time
  assert.equal(
    shouldRetryColdStart(
      { response: { status: 503 } },
      { ...getCfg, __retriedColdStart: true },
    ),
    false,
  )

  // Never retry non-cold-start HTTP codes
  for (const status of [400, 401, 403, 404, 429, 500]) {
    assert.equal(shouldRetryColdStart({ response: { status } }, getCfg), false)
  }
})

test('Cold-start retry NEVER retries POST/PUT/PATCH/DELETE to prevent duplicate job submissions', () => {
  for (const method of ['post', 'POST', 'put', 'patch', 'delete']) {
    const cfg = { method, url: '/api/repository/analyze/jobs' }
    assert.equal(shouldRetryColdStart(new Error('Network Error'), cfg), false)
    assert.equal(shouldRetryColdStart({ response: { status: 503 } }, cfg), false)
  }
})

test('Cloudflare Pages SPA _redirects file routes all paths to /index.html with 200', () => {
  const redirectsPath = path.join(publicDir, '_redirects')
  assert.ok(fs.existsSync(redirectsPath), 'frontend/public/_redirects must exist')
  const content = fs.readFileSync(redirectsPath, 'utf8').trim()
  assert.equal(content, '/* /index.html 200')
})
