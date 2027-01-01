import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'
const channel = process.env.BROWSER_CHANNEL || 'chrome'
const browser = await chromium.launch({ channel })
const { server, url } = await preview()
try {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 840 },
    reducedMotion: 'reduce',
  })
  const p = await ctx.newPage()
  const errors = [],
    external = []
  p.on('pageerror', (e) => errors.push(e.message))
  ctx.on('request', (r) => {
    if (!r.url().startsWith(url)) external.push(r.url())
  })
  // Hold actual worker output for deterministic inspection, without slowing production scans.
  await p.addInitScript(() => {
    window.Worker = class extends Worker {
      constructor(script, ...args) {
        super(script, ...args)
        if (!String(script).endsWith('/worker.js')) return
        const frames = (window.framesSeen = [])
        const pending = []
        let hold = true
        this.addEventListener('message', (event) => {
          if (event.data.map) frames.push(event.data.map)
          if (hold && (event.data.map || event.data.result || frames.length)) {
            event.stopImmediatePropagation()
            pending.push(event.data)
            if (event.data.result) window.done = true
          }
        })
        window.done = false
        window.advance = () => {
          while (pending.length) {
            const data = pending.shift()
            this.onmessage({ data })
            if (data.map || data.result) break
          }
        }
        window.finish = () => {
          hold = false
          while (pending.length) window.advance()
        }
      }
    }
  })
  await p.goto(url)
  const demo = {
    'repo/client/main.ts':
      "import '../server/api'\nimport '../invalid'\nimport '../ambiguous'\nexport const value=1",
    'repo/server/api.ts': "import '../client/main'\nexport const api=1",
    'repo/client/internal.ts': "import './main'",
    'repo/invalid.ts': 'export const =',
    'repo/ambiguous.ts': 'export const v=1',
    'repo/ambiguous.js': 'export const v=1',
    'repo/credentials.js': 'private_marker',
    'repo/.env.ts': 'private_marker',
    'repo/node_modules/bad.ts': 'private_marker',
    'repo/README.md': 'private_marker',
  }
  for (let i = 0; i < 6; i++) demo['repo/z' + i + '/a.py'] = 'pass'
  const buffer = Buffer.from(
    zipSync(Object.fromEntries(Object.entries(demo).map(([k, v]) => [k, Buffer.from(v)]))),
  )
  const start = async () => {
    await p.evaluate(() => (window.done = false))
    await p
      .locator('input[accept=".zip"]')
      .setInputFiles({ name: 'demo.zip', mimeType: 'application/zip', buffer })
    await p.waitForFunction(() => window.done && window.framesSeen.length > 0)
    await p.evaluate(() => window.advance())
    await p.locator('.live-architecture').waitFor()
  }
  await start()
  const frames = await p.evaluate(() => window.framesSeen)
  assert.doesNotMatch(
    JSON.stringify(frames),
    /private_marker|credentials|node_modules|\.env|README|export const/,
  )
  assert.deepEqual(frames.map((m) => m.parsed).slice(0, 2), [0, 1])
  assert.equal(frames[1].imports, 0)
  assert.ok(frames.some((m) => m.imports === 2 && m.parsed === 2))
  assert.deepEqual([frames.at(-1).parsed, frames.at(-1).skipped, frames.at(-1).imports], [11, 1, 3])
  const box = p.locator('.live-architecture')
  assert.equal(await p.evaluate(() => document.activeElement.id), 'cancel-analysis')
  await box.getByText('0 / 12').waitFor()
  const scan = p.getByRole('region', { name: 'Analysis progress' })
  const meter = scan.getByRole('progressbar')
  assert.equal(await meter.getAttribute('max'), '12')
  assert.equal(await meter.getAttribute('value'), '0')
  await scan.locator('summary').click()
  await scan.locator('li').last().waitFor()
  await scan.locator('summary').click()
  const scene = box.locator('.scan-scene')
  assert.equal(await box.locator('.scan-stack span').count(), 4)
  const motion = () => box.locator('.scan-stack').evaluate(el => getComputedStyle(el).animationName)
  assert.equal(await motion(), 'none')
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  assert.equal(await motion(), 'scan-float')
  await scene.hover({ position: { x: 50, y: 80 } })
  assert.ok(await scene.evaluate(el => el.style.getPropertyValue('--scan-yaw')))
  await p.mouse.move(0, 0)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  for (const width of [1586, 1024, 768, 540, 390, 320]) {
    await p.setViewportSize({ width, height: 840 })
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), String(width))
    const tiles = await box.locator('.map-node').evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON()))
    for (const a of tiles) {
      assert.ok(a.left >= 0 && a.right <= width)
      for (const b of tiles) if (a !== b)
        assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top)
    }
  }
  await p.setViewportSize({ width: 1280, height: 840 })
  const node = box.locator('[data-node="server/"]')
  await node.focus()
  await p.keyboard.press('Enter')
  assert.equal(await node.getAttribute('aria-pressed'), 'true')
  await p.evaluate(() => window.advance())
  await box.getByText('1 / 12').waitFor()
  await p.evaluate(() => window.advance())
  await box.getByText('2 / 12').waitFor()
  assert.equal(await meter.getAttribute('value'), '2')
  assert.match(await scan.innerText(), /16%/)
  if (process.env.ARCHON_SCAN_CAPTURE)
    await p.screenshot({ path: '../../scratch/scan-live.png', fullPage: true })
  assert.equal(await node.getAttribute('aria-pressed'), 'true')
  await box.getByRole('button', { name: /Linked groups/ }).click()
  await box.locator('[data-direction="both"]').waitFor({ state: 'attached' })
  assert.ok(
    await box.locator('[data-direction="both"]').evaluate((path) => path.getTotalLength() > 0),
  )
  assert.match(await box.locator('.live-detail').innerText(), /server\/api.ts/)
  await box.getByRole('button', { name: 'Structure' }).click()
  if (process.env.ARCHON_SCREENSHOT)
    await p.screenshot({ path: '../../backups/phase27-before/preview.png' })
  await p.setViewportSize({ width: 360, height: 800 })
  await box.getByRole('button', { name: 'Next' }).click()
  await box.locator('[data-node="z5/"]').waitFor()
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await box.getByRole('button', { name: 'Prev' }).click()
  await p.evaluate(() => window.finish())
  await p.locator('.studio').waitFor()
  assert.equal(await box.count(), 0)
  const stats = await p.locator('.stats strong').allTextContents()
  assert.deepEqual(stats.slice(4, 7), ['11', '1', '3'])
  await p.locator('pre').waitFor()
  await p.getByText('Clear session').click()
  await start()
  await p.locator('#cancel-analysis').click()
  await p.locator('.cancelled').waitFor()
  assert.equal(await box.count(), 0)
  assert.deepEqual(
    await p.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      (await indexedDB.databases()).length,
      (await caches.keys()).length,
      document.cookie,
    ]),
    [0, 0, 0, 0, ''],
  )
  assert.deepEqual(external, [])
  assert.deepEqual(errors, [])
  console.log(
    channel,
    'PASS staged real ZIP, forward and mutual imports, skipped and ambiguous targets, privacy, keyboard, pagination, mobile, handoff and cancellation',
    frames.length,
    'frames',
  )
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
