// Explicit live experiment only. Never bundled or run from the ARCHON launcher.
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { policy } from './static.mjs'

const channel = process.env.BROWSER_CHANNEL || 'chrome'
const server = createServer((req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/html',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': policy,
  })
  res.end('<!doctype html><title>ARCHON retrieval check</title>')
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
let browser
try {
  browser = await chromium.launch({ channel })
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const page = await context.newPage()
  await page.goto('http://127.0.0.1:' + server.address().port + '/')
  const session = await context.newCDPSession(page)
  await session.send('Network.enable')
  const hosts = new Map()
  const failures = []
  session.on('Network.requestWillBeSent', ({ requestId, request }) =>
    hosts.set(requestId, new URL(request.url).hostname),
  )
  session.on('Network.loadingFailed', (e) =>
    failures.push({
      host: hosts.get(e.requestId),
      reason: e.corsErrorStatus?.corsError ?? e.blockedReason ?? e.errorText,
    }),
  )
  const result = await page.evaluate(async () => {
    const repo = 'sindresorhus/is-plain-obj'
    const commit = '666df7c10035f7e26f27ec214fe5ae3173435f34'
    const api = 'https://api.github.com/repos/' + repo
    const outcomes = {}
    async function get(name, url, accept, limit, redirect = 'error') {
      try {
        const response = await fetch(url, {
          credentials: 'omit',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
          redirect,
          signal: AbortSignal.timeout(12000),
          headers: { Accept: accept },
        })
        outcomes[name] = response.type === 'opaqueredirect' ? 'redirect' : response.status
        if (!response.ok || !response.body) {
          await response.body?.cancel()
          return
        }
        const bytes = new Uint8Array(limit)
        let n = 0
        const reader = response.body.getReader()
        for (;;) {
          const { done, value } = await reader.read()
          if (done) return bytes.subarray(0, n)
          if (n + value.length > limit) {
            await reader.cancel()
            outcomes[name] = 'over limit'
            return
          }
          bytes.set(value, n)
          n += value.length
        }
      } catch (error) {
        outcomes[name] = error.name === 'TimeoutError' ? 'timeout' : 'unreadable'
      }
    }
    const zip = await get(
      'archive',
      'https://codeload.github.com/' + repo + '/zip/' + commit,
      'application/zip',
      1024 * 1024,
    )
    if (zip) outcomes.zipSignature = zip[0] === 80 && zip[1] === 75
    await get(
      'zipball',
      api + '/zipball/' + commit,
      'application/vnd.github+json',
      1024 * 1024,
      'manual',
    )
    const tree = await get(
      'tree',
      api + '/git/trees/' + commit + '?recursive=1',
      'application/vnd.github+json',
      256 * 1024,
    )
    if (tree) {
      const entries = JSON.parse(new TextDecoder().decode(tree)).tree
      for (const name of ['index.js', 'test.js']) {
        const file = entries?.find(
          (e) => e.path === name && e.type === 'blob' && e.mode === '100644',
        )
        if (!file || !/^[0-9a-f]{40}$/.test(file.sha)) continue
        const raw = await get(
          'raw ' + name,
          'https://raw.githubusercontent.com/' + repo + '/' + commit + '/' + name,
          '*/*',
          256 * 1024,
        )
        const blob = await get(
          'blob ' + name,
          api + '/git/blobs/' + file.sha,
          'application/vnd.github.raw+json',
          256 * 1024,
        )
        outcomes['match ' + name] =
          !!raw &&
          !!blob &&
          file.size === blob.length &&
          raw.length === blob.length &&
          raw.every((v, i) => blob[i] === v)
      }
    }
    return outcomes
  })
  console.log(channel, browser.version(), result, failures)
  assert.deepEqual(await context.cookies(), [])
  assert.deepEqual(
    await page.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      (await indexedDB.databases()).length,
      (await caches.keys()).length,
    ]),
    [0, 0, 0, 0],
  )
  assert.equal(result['match index.js'], true)
  assert.equal(result['match test.js'], true)
  if (result.archive === 200) assert.equal(result.zipSignature, true)
} finally {
  await browser?.close()
  server.close()
}
