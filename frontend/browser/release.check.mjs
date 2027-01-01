import assert from 'node:assert/strict'
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
const channel = process.env.BROWSER_CHANNEL || 'chrome'
const browser = await chromium.launch({
  channel,
  args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
})
const { server, url } = await preview()
try {
  const p = await browser.newPage({
    viewport: { width: 360, height: 800 },
    reducedMotion: 'reduce',
  })
  p.setDefaultTimeout(60000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.addInitScript(() => {
    window.stages = []
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args)
        this.addEventListener('message', ({ data }) => {
          if (data.stage) window.stages.push(data.stage)
        })
      }
    }
  })
  const headers = {
    'access-control-allow-origin': '*',
    'access-control-expose-headers': 'x-ratelimit-remaining',
  }
  const sha = 'a'.repeat(40)
  let remaining = 55,
    size = 41,
    blobs = 0,
    hold = true
  const remote = []
  await p.context().route('**/*', async (r) => {
    const req = r.request(),
      u = new URL(req.url())
    if (req.url().startsWith(url)) return r.continue()
    remote.push(req.url())
    if (req.method() !== 'GET' || req.headers().authorization || req.headers().cookie)
      errors.push('Unexpected credentials or method')
    if (u.hostname === 'raw.githubusercontent.com') return r.abort()
    if (u.hostname === 'codeload.github.com') return r.abort()
    if (u.hostname !== 'api.github.com') {
      errors.push(u.hostname)
      return r.abort()
    }
    if (hold) return r.abort()
    if (u.pathname.endsWith('/demo'))
      return r.fulfill({ headers, json: { default_branch: 'main' } })
    if (u.pathname.includes('/commits/')) return r.fulfill({ headers, json: { sha } })
    if (u.pathname.includes('/trees/'))
      return r.fulfill({
        headers: { ...headers, 'x-ratelimit-remaining': String(remaining) },
        json: {
          tree: [
            ...Array.from({ length: size }, (_, i) => 'src/file' + i + '.py'),
            'package.json',
            '.env.ts',
          ].map((path) => ({ mode: '100644', type: 'blob', sha, size: 3, path })),
        },
      })
    if (!u.pathname.endsWith('/blobs/' + sha)) errors.push(u.pathname)
    blobs++
    return r.fulfill({ headers, body: 'x=1' })
  })
  const focus = (selector) => p.waitForFunction((s) => document.activeElement.matches(s), selector)
  const input = p.getByLabel('GitHub repository URL')
  const button = (name) => p.getByRole('button', { name, exact: true })
  const clear = async () => {
    await button('Clear session').click()
    await focus('.dash-url-shell input')
    assert.equal(await input.inputValue(), '')
  }
  const start = async () => {
    await input.fill('https://github.com/demo/demo')
    await input.press('Enter')
  }
  await p.goto(url)
  await input.fill('invalid')
  await button('Analyze Repository').click()
  await focus('.dash-url-shell input')
  assert.equal(remote.length, 0)
  await start()
  await focus('.launch > [role=alert]')
  await button('Dismiss error').click()
  await focus('.dash-url-shell input')
  hold = false
  for (const [quota, n, expected] of [
    [55, 55, 55],
    [7, 5000, 7],
    [0, 41, 0],
  ]) {
    remaining = quota
    size = n
    blobs = 0
    await p.evaluate(() => (window.stages = []))
    await start()
    await focus('h1.title')
    assert.equal(blobs, expected)
    assert.deepEqual((await p.locator('.stats strong').allTextContents()).slice(2, 6).map(Number), [
      n,
      expected,
      expected,
      n - expected,
    ])
    const stages = await p.evaluate(() => window.stages)
    const updates = stages.filter((s) => s === 'Reading GitHub sources').length
    assert.ok(updates >= 1 && updates <= Math.max(3, expected))
    assert.ok(stages.length <= expected + 15)
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.match(
      await p.locator('.detail-coverage > .warning').first().innerText(),
      new RegExp('Read 0 via GitHub raw and ' + expected + ' via REST'),
    )
    if (n === 5000) {
      await button('Export analysis').click()
      const dialog = p.locator('.xp-screen')
      await dialog.getByLabel('Choose document').selectOption({label:'PROJECT_OVERVIEW.md'})
      assert.match(await dialog.locator('pre').innerText(), /Partial coverage/)
      await p.keyboard.press('Escape')
    }
    console.log(channel, n, 'eligible', blobs, 'reads', stages.length, 'worker progress events')
    await clear()
  }
  const before = remote.length
  const upload = async (n) => {
    const files = Object.fromEntries(
      Array.from({ length: n }, (_, i) => [
        'demo/src/file' + i + '.ts',
        Buffer.from('export const sample = 1'),
      ]),
    )
    const buffer = Buffer.from(zipSync(files, { level: 0 }))
    await p
      .locator('input[accept=".zip"]')
      .setInputFiles({ name: 'demo.zip', mimeType: 'application/zip', buffer })
  }
  await upload(30001)
  await focus('h1.title')
  assert.equal((await p.locator('.stats strong').allTextContents())[4], '30001')
  await clear()
  await p.goto(url + 'landing?repo=old')
  await p.getByLabel('Dismiss link notice').waitFor()
  await upload(5001)
  await focus('#cancel-analysis')
  assert.equal(
    await p.locator('.spinner').evaluate((el) => getComputedStyle(el).animationName),
    'none',
  )
  await p.keyboard.press('Enter')
  await focus('.cancelled')
  await p.setViewportSize({ width: 1280, height: 900 })
  const startMs = Date.now()
  await upload(5001)
  await focus('h1.title')
  assert.equal((await p.locator('.stats strong').allTextContents())[4], '5001')
  console.log(
    channel,
    '5001 files to workspace including fixture creation',
    Date.now() - startMs,
    'ms',
  )
  await clear()
  assert.equal(remote.length, before)
  assert.deepEqual(errors, [])
  console.log(
    channel,
    'PASS quota, limits, partial exports, keyboard recovery, mobile, reduced motion, local isolation',
  )
} catch (error) {
  console.error(error.stack)
  process.exitCode = 1
} finally {
  server.close()
  await browser.close()
}
