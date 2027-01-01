// Deterministic production-worker checks. No external traffic leaves this test.
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync, strToU8 } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import { policy } from './static.mjs'
import assert from 'node:assert/strict'

const channel = process.env.BROWSER_CHANNEL || 'chrome'
const { server, url } = await preview()
let browser
try {
  browser = await chromium.launch({
    channel,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--no-proxy-server'],
  })
  const ctx = await browser.newContext({ serviceWorkers: 'block' })
  const p = await ctx.newPage()
  const api = 'https://api.github.com/repos/demo/repository'
  const sha = 'a'.repeat(40)
  const archive = 'https://codeload.github.com/demo/repository/zip/' + sha
  const tree = api + '/git/trees/' + sha + '?recursive=1'
  const raw = 'https://raw.githubusercontent.com/demo/repository/' + sha + '/main.js'
  const file = api + '/git/blobs/' + sha
  const expected = [api, api + '/commits/main', archive]
  const headers = { 'access-control-allow-origin': '*' }
  const body = 'export const x=123'
  const zip = Buffer.from(zipSync({ 'project/main.js': strToU8(body) }))
  const errors = [],
    requests = []
  p.on('pageerror', () => errors.push('page error'))
  p.on('websocket', () => errors.push('websocket'))
  let mode = 'local'
  await ctx.route('**/*', async (route) => {
    const r = route.request(),
      dest = r.url()
    if (dest.startsWith(url)) return route.continue()
    requests.push(dest)
    const h = await r.allHeaders()
    if (
      mode === 'local' ||
      r.method() !== 'GET' ||
      r.postData() ||
      h.cookie ||
      h.authorization ||
      h.referer
    )
      errors.push('unexpected request metadata')
    if (dest === api) return route.fulfill({ headers, json: { default_branch: 'main' } })
    if (dest === expected[1]) return route.fulfill({ headers, json: { sha } })
    if (dest === archive) {
      if (mode === 'zip') return route.fulfill({ headers, body: zip })
      if (mode === 'http') return route.fulfill({ headers, status: 503, body: 'PRIVATE_PAYLOAD' })
      if (mode === 'cors')
        return route.fulfill({
          headers: { 'access-control-allow-origin': 'https://example.invalid' },
          body: zip,
        })
      if (mode === 'malformed') return route.fulfill({ headers, body: 'PRIVATE_PAYLOAD' })
      return route.abort()
    }
    if (dest === tree)
      return route.fulfill({
        headers,
        json: {
          tree: [
            { type: 'blob', mode: '100644', path: 'main.js', sha, size: body.length },
            { type: 'blob', mode: '100644', path: '.env.js', sha, size: 1 },
          ],
        },
      })
    if (dest === raw) return route.abort()
    if (dest === file) return route.fulfill({ headers, body })
    errors.push('unexpected origin or path')
    return route.abort()
  })
  const storage = async () => {
    assert.deepEqual(await ctx.cookies(), [])
    assert.equal(p.url(), url)
    assert.deepEqual(
      await p.evaluate(async () => [
        localStorage.length,
        sessionStorage.length,
        (await indexedDB.databases()).length,
        (await caches.keys()).length,
        history.state,
      ]),
      [0, 0, 0, 0, null],
    )
  }
  const input = p.getByLabel('GitHub repository URL')
  const clear = async () => {
    await p.getByRole('button', { name: 'Clear session' }).click()
    await input.waitFor()
    assert.equal(await input.inputValue(), '')
    await storage()
  }
  const pageResponse = await p.goto(url)
  assert.equal(pageResponse.headers()['content-security-policy'], policy)
  assert.match(policy, /raw\.githubusercontent/)
  await input.fill('https://github.com/demo/repository')
  await p.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })),
  )
  await p.waitForFunction(() => document.querySelector('input[type=url]').value === '')
  assert.deepEqual(requests, [])
  await p
    .locator('input[accept=".zip"]')
    .setInputFiles({ name: 'local.zip', mimeType: 'application/zip', buffer: zip })
  await p.locator('pre').waitFor()
  assert.deepEqual(requests, [])
  await storage()
  await clear()
  for (mode of ['zip', 'http', 'cors', 'network', 'malformed']) {
    requests.length = 0
    await input.fill('https://github.com/demo/repository')
    assert.deepEqual(requests, [])
    await input.press('Enter')
    if (mode === 'malformed') {
      await p.getByRole('alert').waitFor()
      assert.deepEqual(requests, expected)
      assert.doesNotMatch(await p.locator('body').innerText(), /PRIVATE_PAYLOAD/)
      await storage()
      await p.reload()
      await input.waitFor()
      assert.equal(await input.inputValue(), '')
      break
    }
    await p.locator('.studio').waitFor()
    assert.equal(await p.locator('.file[data-path="main.js"]').count(), 1)
    assert.deepEqual(requests, mode === 'zip' ? expected : [...expected, tree, raw, file])
    assert.match(
      await p.locator('.eyebrow').innerText(),
      mode === 'zip' ? /commit ZIP/i : /tree fallback/i,
    )
    if (mode !== 'zip') {
      const warning = await p.locator('.detail-coverage > .warning').first().innerText()
      assert.match(warning, mode === 'http' ? /HTTP 503/ : /cross-origin/)
      assert.doesNotMatch(warning, /PRIVATE_PAYLOAD|https:/)
    }
    await storage()
    await clear()
  }
  await storage()
  assert.deepEqual(errors, [])
  console.log(
    channel,
    'PASS ZIP, HTTP, CORS, network, invalid archive, local isolation, no persistence and recovery',
  )
} finally {
  await browser?.close()
  server.close()
}
