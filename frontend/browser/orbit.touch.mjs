import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'
const channel = process.env.BROWSER_CHANNEL || 'chrome'
const { server, url } = await preview()
const zip = (files) =>
  Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, text]) => ['storefront/' + name, Buffer.from(text)]),
      ),
    ),
  )
let b
try {
  b = await chromium.launch({ channel })
  const p = await b.newPage({
    viewport: { width: 360, height: 800 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  })
  p.setDefaultTimeout(30000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (new URL(r.url()).origin !== new URL(url).origin) errors.push(r.url())
  })
  await p.goto(url)
  const map = p.locator('.architecture')
  const node = (name) => map.locator('[data-node="' + name + '"]')
  const button = (name) => map.getByRole('button', { name, exact: true })
  const load = async (buffer) => {
    await p
      .locator('input[accept=".zip"]')
      .setInputFiles({ name: 'storefront.zip', mimeType: 'application/zip', buffer })
    await map.waitFor()
  }
  const clear = async () => {
    await p.getByText('Clear session').click()
    await map.waitFor({ state: 'detached' })
  }
  await load(
    zip(
      Object.fromEntries(
        Array.from({ length: 6 }, (_, i) => [
          'part' + i + '/feature.ts',
          'export const value=' + i,
        ]),
      ),
    ),
  )
  await button('3D').tap()
  const svg = map.locator('.orbit-scene')
  assert.equal(await svg.evaluate((e) => getComputedStyle(e).animationName), 'none')
  await svg.scrollIntoViewIfNeeded()
  const rect = await svg.boundingBox()
  const session = await p.context().newCDPSession(p)
  const pose = () => node('part0/').getAttribute('transform')
  const start = await pose()
  for (let i = 0; i <= 8; i++)
    await session.send('Input.dispatchTouchEvent', {
      type: i === 0 ? 'touchStart' : i === 8 ? 'touchEnd' : 'touchMove',
      touchPoints: i === 8 ? [] : [{ x: rect.x + 35 + i * 23, y: rect.y + 90 + i * 10 }],
    })
  assert.notEqual(await pose(), start)
  await button('Reset camera').tap()
  await p.waitForFunction(
    (expected) =>
      document.querySelector('[data-node="part0/"]').getAttribute('transform') === expected,
    start,
    { timeout: 4000 },
  )
  assert.equal(await pose(), start)
  // A normal tap followed by a browser compatibility click must rotate only once.
  await button('Rotate right').tap()
  await p.waitForTimeout(400)
  const single = await pose()
  assert.notEqual(single, start)
  await svg.press('Home')
  await svg.press('ArrowRight')
  assert.equal(await pose(), single)
  await svg.press('Home')
  await node('part0/').tap()
  await node('part0/feature.ts').waitFor()
  await clear()
  assert.deepEqual(errors, [])
  console.log(
    'Touch emulation passed, six nodes, swipe, reset, tap to drill down, reduced motion, clear',
  )
} finally {
  await b?.close()
  server.close()
}
