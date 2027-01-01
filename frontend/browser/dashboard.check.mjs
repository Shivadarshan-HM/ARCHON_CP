import assert from 'node:assert/strict'
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { preview } from './serve.mjs'
import { resolve } from 'node:path'

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
const { server, url } = await preview()
try {
  const p = await browser.newPage({
    viewport: { width: 1586, height: 992 },
    deviceScaleFactor: 0.68,
  })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (!r.url().startsWith(url)) errors.push(r.url())
  })
  p.setDefaultTimeout(20000)
  await p.goto(url)
  await p.locator('input[webkitdirectory]').setInputFiles(resolve('../src/browser'))
  const dashboard = p.locator('.studio')
  const action = (name) => dashboard.getByRole('button', { name, exact: true })
  const file = (name) => dashboard.locator('.studio-link button').filter({ hasText: name })
  await file('engine').first().click()
  assert.equal(await dashboard.locator('.studio-item').count(), 6)
  for (const [width, height] of [
    [1900, 870],
    [1536, 864],
    [1366, 768],
    [1280, 720],
    [1024, 640],
  ]) {
    await p.setViewportSize({ width, height })
    await p.evaluate(() => document.fonts.ready)
    await p.mouse.move(0, 0)
    await p.mouse.wheel(0, 1000)
    await p.waitForTimeout(150)
    if (process.env.ARCHON_CAPTURE)
      await p.screenshot({ path: '../../scratch/compact' + width + '.png' })
    assert.ok(
      await dashboard.evaluate((el) => {
        const fits = (selector) => {
          const panel = el.querySelector(selector)
          const rect = panel.getBoundingClientRect()
          return (
            rect.top >= 0 &&
            rect.bottom <= innerHeight + 1 &&
            panel.clientHeight >= panel.scrollHeight - 1
          )
        }
        return (
          !scrollY &&
          el.getBoundingClientRect().top === 0 &&
          document.documentElement.scrollHeight === innerHeight &&
          [
            '.studio-side',
            '.studio-inspector',
            '.studio-zoom',
            '.studio-pager',
            '.studio-session',
          ].every(fits)
        )
      }),
      'One viewport at ' + width + ' x ' + height,
    )
  }
  await action('List').click()
  const row = dashboard.locator('.studio-rows button').filter({ hasText: 'engine/worker.ts' })
  if (!(await row.count())) await action('Next modules').click()
  await row.click()
  await action('Graph').click()
  const code = dashboard.locator('.studio-code')
  await code.waitFor()
  assert.match(await code.innerText(), /import .*liveArchitecture/)
  assert.equal(await dashboard.locator('.studio-link').count(), 6)
  const hub = dashboard.locator('.studio-hub')
  await hub.press('ArrowRight')
  assert.equal(
    await dashboard.locator('.studio-space').evaluate((e) => e.style.getPropertyValue('--spin')),
    '15deg',
  )
  await action('Zoom in overview').click()
  assert.match(await dashboard.locator('.studio-zoom').innerText(), /120%/)
  await action('Fit overview').click()
  await action('Close inspector').click()
  await action('Show inspector').click()
  await p.mouse.move(0, 0)
  for (const width of [1586, 1280, 1024, 768, 390, 320]) {
    await p.setViewportSize({ width, height: 992 })
    await p.evaluate(() => scrollTo(0, 0))
    await p.waitForTimeout(450)
    assert.ok(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      String(width),
    )
    assert.ok(
      await dashboard.locator('.studio-link button').evaluateAll((els) =>
        els.every((el) => {
          const r = el.getBoundingClientRect()
          return r.left >= 0 && r.right <= innerWidth && r.width > 0
        }),
      ),
      String(width),
    )
    if (process.env.ARCHON_CAPTURE)
      await p.screenshot({ path: '../../scratch/dashboard' + width + '.jpg' })
  }
  await p.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(
    await dashboard
      .locator('.studio-link button')
      .first()
      .evaluate((el) => getComputedStyle(el).animationName),
    'none',
  )
  await file('evidence.ts').click()
  await action('Back').click()
  await code.waitFor()
  await action('View all imports').click()
  assert.equal(await dashboard.locator('.studio-rows button').count(), 6)
  await action('Open source').click()
  await p.locator('.filehead').filter({ hasText: 'worker.ts' }).waitFor()
  const back = p.getByRole('button', { name: 'Back to workspace heading' })
  await back.click()
  await p.waitForFunction(
    () =>
      document.activeElement.matches('.title') &&
      document.querySelector('.studio').getBoundingClientRect().top === 0,
  )
  await action('Dashboard navigation').click()
  await action('API endpoints').click()
  await p.locator('.api-screen .api-list').waitFor()
  await p.locator('.api-screen .api-link').first().click()
  await p.waitForFunction(
    () => document.querySelector('.http').getBoundingClientRect().top < innerHeight,
  )
  await back.click()
  await action('Clear session').click()
  await p.locator('.repo-launch').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'PASS real folder, graph, list, imports, rotation, zoom, inspector, source, mobile navigation, reduced motion, local-only',
  )
} finally {
  server.close()
  await browser.close()
}
