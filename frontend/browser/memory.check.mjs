import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'

const channel = process.env.BROWSER_CHANNEL || 'chrome'
const browser = await chromium.launch({ channel })
const { server, url } = await preview()
try {
  const p = await browser.newPage()
  const cdp = await p.context().newCDPSession(p)
  const heap = async () => {
    await cdp.send('HeapProfiler.collectGarbage')
    return (await cdp.send('Runtime.getHeapUsage')).usedSize
  }
  const errors = [],
    remote = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.context().on('request', (r) => {
    if (!r.url().startsWith(url)) remote.push(r.url())
  })
  await p.addInitScript(() => {
    window.metrics = { active: 0, progress: 0, bytes: 0, previews: 0 }
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args)
        const m = window.metrics
        m.active++
        this.addEventListener('message', ({ data }) => {
          if (data.stage === 'Parsing sources') m.progress++
          if (data.result?.index) m.locatorBytes = data.result.locations?.byteLength ?? 0
          if (typeof data.result === 'string' || data.result?.content !== undefined) {
            m.bytes += new TextEncoder().encode(data.result.content ?? data.result).length
            m.previews++
          }
        })
      }
      terminate() {
        window.metrics.active--
        super.terminate()
      }
    }
  })
  await p.goto(url)
  await p.locator('.launch').waitFor()
  const initial = await heap()
  const files = {
    'app/main.ts': Buffer.from(
      'export const value = 1\r\n' + '\n'.repeat(1000000) + 'export const tail=2',
    ),
  }
  for (let i = 0; i < 2000; i++) files['app/mod' + i + '.ts'] = Buffer.from('export const v=1')
  const buffer = Buffer.from(zipSync(files, { level: 0 }))
  const start = Date.now()
  await p
    .locator('input[accept=".zip"]')
    .setInputFiles({ name: 'test.zip', mimeType: 'application/zip', buffer })
  await p.locator('pre').waitFor({ timeout: 90000 })
  assert.match(await p.locator('pre').innerText(), /value/)
  const elapsed = Date.now() - start
  const live = await heap()
  const metrics = await p.evaluate(() => window.metrics)
  assert.equal(metrics.active, 0)
  assert.equal(metrics.previews, 1)
  assert.equal(metrics.bytes, 40)
  assert.equal(metrics.locatorBytes, 2001 * 20)
  assert.ok(metrics.progress >= 2 && metrics.progress <= 82)
  await p.getByRole('button', { name: 'Next', exact: true }).last().click()
  await p.waitForFunction(() => window.metrics.previews === 2)
  assert.equal(await p.evaluate(() => window.metrics.bytes), 58)
  await p.getByRole('button', { name: 'Previous', exact: true }).click()
  await p.waitForFunction(() => window.metrics.previews === 3)
  assert.match(await p.locator('pre').innerText(), /value/)
  assert.equal((await p.locator('.stats strong').allTextContents())[4], '2001')
  await p.getByText('Clear session').click()
  await p.locator('.launch').waitFor()
  const cleared = await heap()
  console.log(channel, { initial, live, delta: live - initial, cleared, elapsed, ...metrics })
  assert.deepEqual(errors, [])
  assert.deepEqual(remote, [])
} finally {
  await browser.close()
  server.close()
}
