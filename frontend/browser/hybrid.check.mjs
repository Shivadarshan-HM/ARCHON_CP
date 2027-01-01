import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { preview } from './serve.mjs'

const channel = process.env.BROWSER_CHANNEL || 'chrome'
const { server, url } = await preview()
const browser = await chromium.launch({
  channel,
  args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--no-proxy-server'],
})
try {
  const ctx = await browser.newContext({ serviceWorkers: 'block' })
  const page = await ctx.newPage()
  const api = 'https://api.github.com/repos/demo/example'
  const commit = 'a'.repeat(40)
  const raw = 'https://raw.githubusercontent.com/demo/example/' + commit + '/'
  const headers = {
    'access-control-allow-origin': '*',
    'access-control-expose-headers': 'x-ratelimit-remaining',
  }
  const sources = new Map()
  const files = Array.from({ length: 85 }, (_, i) => {
    const path = i === 84 ? 'src/price #?% + caf\u00e9.js' : 'src/file' + i + '.js'
    const body = Buffer.from(
      (i > 0 ? "import './file" + (i - 1) + ".js'\n" : '') + 'export const total=' + i,
    )
    const sha = createHash('sha1')
      .update('blob ' + body.length + '\0')
      .update(body)
      .digest('hex')
    sources.set(raw + path.split('/').map(encodeURIComponent).join('/'), { body, i, sha })
    return { type: 'blob', mode: '100644', path, sha, size: body.length }
  })
  const extra = Buffer.from('export const big = 1' + ' '.repeat(262145))
  const extraSha = createHash('sha1')
    .update('blob ' + extra.length + '\0')
    .update(extra)
    .digest('hex')
  sources.set(raw + 'oversized.js', { body: extra, i: 85, sha: extraSha })
  const ignored = [
    '.env.js',
    'credentials.js',
    'node_modules/z.js',
    'photo.png',
    'oversized.js',
    'link.js',
  ].map((path) => ({
    ...files[0],
    path,
    size: path === 'oversized.js' ? extra.length : 10,
    sha: path === 'oversized.js' ? extraSha : files[0].sha,
    mode: path === 'link.js' ? '120000' : '100644',
  }))
  const errors = []
  let mode,
    requests = [],
    inflight = 0,
    peak = 0,
    blobs = 0
  let unlock
  const paused = new Promise((resolve) => (unlock = resolve))
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('websocket', () => errors.push('socket'))
  await ctx.route('**/*', async (r) => {
    const req = r.request(),
      dest = req.url()
    if (dest.startsWith(url)) return r.continue()
    const h = await req.allHeaders()
    if (req.method() !== 'GET' || req.postData() || h.cookie || h.authorization || h.referer)
      errors.push('unexpected request metadata')
    if (dest === api) return r.fulfill({ headers, json: { default_branch: 'main' } })
    if (dest === api + '/commits/main') return r.fulfill({ headers, json: { sha: commit } })
    if (dest === 'https://codeload.github.com/demo/example/zip/' + commit) return r.abort()
    if (dest === api + '/git/trees/' + commit + '?recursive=1') {
      const tree =
        mode === 'large'
          ? [...files, ...ignored]
          : mode === 'unsafe'
            ? [files[0], { ...files[1], path: '../x.js' }]
            : mode === 'truncated'
              ? files.slice(0, 2)
              : files
      return r.fulfill({
        headers: { ...headers, 'x-ratelimit-remaining': mode === 'large' ? '5' : '55' },
        json: { tree, truncated: mode === 'truncated' },
      })
    }
    if (dest === api + '/git/trees/' + commit) return r.fulfill({ headers, status: 403 })
    if (dest === api + '/git/blobs/' + files[1].sha) {
      blobs++
      return r.fulfill({ headers, body: Array.from(sources.values())[1].body })
    }
    const f = sources.get(dest)
    if (!f) {
      errors.push('unexpected URL ' + dest)
      return r.abort()
    }
    requests.push(f.i)
    peak = Math.max(peak, ++inflight)
    try {
      if (mode === 'cancel') await paused
      if (f.i === 1) {
        if (mode === 'throttle') return await r.fulfill({ headers, status: 429 })
        if (mode === 'interrupted') return await r.abort()
        if (mode === 'missing') return await r.fulfill({ headers, status: 404 })
        if (mode === 'mismatch')
          return await r.fulfill({ headers, body: Buffer.alloc(f.body.length, 65) })
      }
      if (f.i % 4 === 1) await new Promise((resolve) => setTimeout(resolve, 12))
      await r.fulfill({ headers, body: f.body })
    } catch (e) {
      if (mode !== 'cancel') errors.push(e.message)
    } finally {
      inflight--
    }
  })
  await page.goto(url)
  const input = page.getByLabel('GitHub repository URL')
  async function start(next) {
    mode = next
    requests = []
    blobs = peak = 0
    await input.fill('https://github.com/demo/example')
    await input.press('Enter')
  }
  const clear = async () => {
    await page.getByRole('button', { name: 'Clear session' }).click()
    await input.waitFor()
    assert.equal(await input.inputValue(), '')
  }
  for (const scenario of [
    'complete',
    'large',
    'missing',
    'interrupted',
    'mismatch',
    'truncated',
    'throttle',
  ]) {
    await start(scenario)
    await page.locator('.studio').waitFor()
    const stats = (await page.locator('.stats strong').allTextContents()).map(Number)
    const warning = await page.locator('.detail-coverage > .warning').first().innerText()
    assert.ok(peak <= 4)
    if (mode === 'throttle') {
      assert.match(warning, /throttled/)
      assert.ok(requests.length <= 5)
      assert.ok(stats[4] >= 1 && stats[4] <= 4)
      assert.equal(blobs, 0)
    } else if (mode === 'truncated') {
      assert.match(warning, /truncated/)
      assert.match(await page.locator('.eyebrow').innerText(), /partial/i)
      assert.equal(stats[4], 2)
    } else {
      const fallback = mode === 'mismatch' || mode === 'missing' || mode === 'interrupted'
      assert.equal(blobs, fallback ? 1 : 0)
      const expected = mode === 'large' ? 86 : 85
      assert.equal(requests.length, expected)
      assert.equal(new Set(requests).size, expected)
      assert.equal(stats[4], expected)
      assert.equal(stats[5], 0)
      assert.equal(stats[6], 84)
      assert.ok(peak > 1)
      assert.match(
        warning,
        new RegExp('Read ' + (expected - blobs) + ' via GitHub raw and ' + blobs + ' via REST'),
      )
    }
    if (mode === 'complete') {
      const before = [requests.length, blobs]
      const map = page.locator('.architecture')
      await map.locator('.module-open').click()
      await map.locator('[data-node="src/"]').click()
      await map.locator('[data-node="src/file1.js"]').click()
      await map.getByRole('button', { name: 'Imports', exact: true }).click()
      await map.locator('[data-node="src/file0.js"]').waitFor()
      await map.locator('.module-evidence button').first().click()
      await page.locator('.filehead').waitFor()
      assert.deepEqual([requests.length, blobs], before)
      await page.locator('pre').filter({ hasText: 'export const total' }).waitFor()
      await map.locator('.module-close').click()
    }
    console.log(
      channel,
      mode,
      stats,
      'raw requests',
      requests.length,
      'REST blobs',
      blobs,
      'peak',
      peak,
    )
    await clear()
  }
  await start('unsafe')
  await page.getByRole('alert').waitFor()
  assert.equal(requests.length, 0)
  await start('cancel')
  await page.getByRole('progressbar', { name: 'Reading GitHub sources' }).waitFor()
  await page.locator('.live-architecture').getByText('0 / 85', { exact: true }).waitFor()
  assert.equal(await page.locator('.live-architecture .map-node').count(), 6)
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  unlock()
  await page.getByText(/Analysis cancelled/).waitFor()
  assert.ok(requests.length <= 1)
  assert.equal(await page.locator('.live-architecture').count(), 0)
  await page.reload()
  await input.waitFor()
  assert.equal(await input.inputValue(), '')
  assert.deepEqual(await ctx.cookies(), [])
  assert.deepEqual(
    await page.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      (await indexedDB.databases()).length,
      (await caches.keys()).length,
      history.state,
    ]),
    [0, 0, 0, 0, null],
  )
  assert.deepEqual(errors, [])
  console.log(channel, 'PASS hybrid retrieval, path safety, cancellation and storage isolation')
} catch (error) {
  console.error(error.stack)
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
