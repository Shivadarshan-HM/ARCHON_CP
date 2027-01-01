import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { assets, policy } from './static.mjs'
import { preview } from './serve.mjs'

// Supplement runtime observations with a check of the built browser entry
// points, including worker contexts where page init scripts do not run.
for (const asset of Object.keys(assets).filter((name) => name.endsWith('.js'))) {
  const js = await readFile(new URL('./dist/' + asset, import.meta.url), 'utf8')
  // Ignore only the analyzer's exact pattern and its UI label. Actual
  // WebSocket identifiers, including constructor aliases, remain forbidden.
  const hit = js
    .replaceAll(String.raw`/\bnew\s+WebSocket\s*\(/`, '')
    .replaceAll('"WebSocket client"', '')
    .match(
      /\b(?:localStorage|sessionStorage|indexedDB|sendBeacon|WebSocket|serviceWorker|showSaveFilePicker)\b|\bcaches\s*\.|document\.cookie|\.getDirectory\(/,
    )
  assert.equal(hit?.[0], undefined, 'Unexpected persistence or transport API in ' + asset)
}

const channel = process.env.BROWSER_CHANNEL || 'chrome'
const browser = await chromium.launch({
  channel,
  args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--no-proxy-server'],
})
const { server, url } = await preview()
try {
  const context = await browser.newContext()
  const incidents = []
  const marker = 'PRIVATE_PHASE32_SENTINEL'
  const remote = []
  let submitted = false
  await context.exposeBinding('recordPrivacyEvent', (_, name) => {
    incidents.push(name)
  })
  await context.addInitScript(() => {
    // Record calls, not arguments or user data. Keep each original implementation.
    function observe(target, key) {
      const original = target?.[key]
      if (typeof original !== 'function') return
      Object.defineProperty(target, key, {
        configurable: true,
        writable: true,
        value: function (...args) {
          void window.recordPrivacyEvent(key)
          return Reflect.apply(original, this, args)
        },
      })
    }
    for (const key of ['setItem', 'removeItem', 'clear']) observe(Storage.prototype, key)
    for (const [target, key] of [
      [indexedDB, 'open'],
      [caches, 'open'],
      [navigator.storage, 'getDirectory'],
      [navigator.serviceWorker, 'register'],
      [navigator, 'sendBeacon'],
      [navigator.clipboard, 'writeText'],
      [window, 'showSaveFilePicker'],
    ])
      observe(target, key)
    const cookie = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie')
    if (cookie?.set)
      Object.defineProperty(document, 'cookie', {
        configurable: true,
        get: cookie.get,
        set(value) {
          void window.recordPrivacyEvent('cookie')
          cookie.set.call(this, value)
        },
      })
  })
  await context.route('**/*', async (route) => {
    const request = route.request(),
      target = new URL(request.url())
    if (submitted && target.href === 'https://api.github.com/repos/demo/phase32') {
      remote.push(request)
      return route.fulfill({
        status: 403,
        headers: { 'access-control-allow-origin': '*' },
        body: '{}',
      })
    }
    if (
      target.origin !== new URL(url).origin ||
      target.search ||
      request.method() !== 'GET' ||
      request.postData() !== null ||
      !(target.pathname === '/' || Object.hasOwn(assets, target.pathname.slice(1)))
    ) {
      incidents.push('Unexpected request')
      return route.abort()
    }
    return route.continue()
  })
  const p = await context.newPage()
  p.setDefaultTimeout(60000)
  for (const event of ['pageerror', 'websocket', 'download', 'popup'])
    p.on(event, () => incidents.push(event))
  p.on('console', (msg) => {
    if (msg.text().includes(marker)) incidents.push('marker in console')
  })
  const response = await p.goto(url)
  const headers = response.headers()
  assert.equal(headers['content-security-policy'], policy)
  assert.equal(headers['cache-control'], 'no-store')
  assert.equal(headers['referrer-policy'], 'no-referrer')
  const check = async () => {
    assert.equal(p.url(), url)
    assert.deepEqual(await context.cookies(), [])
    assert.deepEqual(
      await p.evaluate(async () => [
        localStorage.length,
        sessionStorage.length,
        (await indexedDB.databases()).length,
        (await caches.keys()).length,
        (await navigator.serviceWorker.getRegistrations()).length,
        history.state,
      ]),
      [0, 0, 0, 0, 0, null],
    )
    assert.deepEqual(incidents, [])
  }
  const upload = p.locator('input[accept=".zip"]')
  const open = async (name) => {
    const files = {
      'src/main.ts': Buffer.from("import './lib'\nexport const tag = '" + name + "'"),
      'src/lib.ts': Buffer.from('export const n=1'),
      '.env': Buffer.from('NEVER_DISPLAY_ENV=synthetic'),
    }
    await upload.setInputFiles({
      name: 'private.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(zipSync(files)),
    })
    await p.locator('pre').filter({ hasText: name }).waitFor()
    assert.doesNotMatch(await p.locator('body').innerText(), /NEVER_DISPLAY_ENV/)
    await check()
  }
  const launcher = async () => {
    await p.locator('.launch').waitFor()
    assert.equal(await p.locator('.studio').count(), 0)
    assert.equal(await p.getByLabel('GitHub repository URL').inputValue(), '')
    assert.ok(!(await p.locator('body').innerText()).includes(marker))
    await check()
  }
  await launcher()
  await open(marker)
  const second = await context.newPage()
  await second.goto(url)
  await second.locator('.launch').waitFor()
  assert.equal(await second.locator('.studio').count(), 0)
  await second.close()
  await p.locator('.cluster-toggle').click()
  await p.locator('.architecture').getByRole('button', { name: 'List', exact: true }).click()
  await check()
  await open('REPLACEMENT_PHASE32')
  assert.ok(!(await p.locator('body').innerText()).includes(marker))
  await p.getByText('Clear session', { exact: true }).click()
  await launcher()
  await open(marker)
  await p.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })),
  )
  await launcher()
  await open(marker)
  await p.reload()
  await launcher()
  const input = p.getByLabel('GitHub repository URL')
  await input.fill('https://github.com/demo/phase32')
  await check()
  assert.equal(remote.length, 0)
  submitted = true
  await p.getByRole('button', { name: 'Analyze Repository' }).click()
  await p.getByRole('alert').waitFor()
  assert.equal(remote.length, 1)
  const req = remote[0]
  assert.equal(req.method(), 'GET')
  assert.equal(req.postData(), null)
  const sent = await req.allHeaders()
  for (const key of ['authorization', 'cookie', 'referer', 'proxy-authorization'])
    assert.equal(sent[key], undefined)
  assert.ok(!JSON.stringify(sent).includes(marker))
  await check()
  console.log(
    channel,
    'PASS local requests, active and cleared storage, replacement, tab, pagehide, reload, anonymous GitHub opt-in',
  )
} finally {
  await browser.close()
  server.close()
}
