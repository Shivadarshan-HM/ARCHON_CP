import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync, strToU8 } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
const { server, url } = await preview()
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
const p = await browser.newPage({ viewport: { width: 1716, height: 916 } })
const issues = []
p.setDefaultTimeout(12000)
p.on('pageerror', (e) => issues.push(e.message))
p.context().on('request', (r) => {
  if (!r.url().startsWith(url)) issues.push(r.url())
})
const dash = p.locator('.proof-screen')
const nav = () =>
  p.locator('.studio-side').getByRole('button', { name: 'Evidence', exact: true }).click()
const press = (name) => dash.getByRole('button', { name, exact: true }).click()
const search = dash.getByRole('searchbox')
const dir = '../../scratch/evidence/'
try {
  await mkdir(dir, { recursive: true })
  await p.goto(url)
  const files = {
    'app/routes.ts':
      "import express from 'express'\nimport {checkout} from './cart'\nconst app = express()\napp.post('/orders', createOrder)\nfunction createOrder() {\n  return checkout()\n}",
    'app/cart.ts': "export function checkout(){return fetch('/checkout')}",
    'app/config.ts': "export const api=process.env.API_KEY || 'DO_NOT_SHOW'",
  }
  await p.locator('input[accept=".zip"]').setInputFiles({
    name: 'impact.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(
      zipSync(
        Object.fromEntries(Object.entries(files).map(([k, v]) => ['example/' + k, strToU8(v)])),
      ),
    ),
  })
  await nav()
  await dash.locator('[data-hit=true]').waitFor()
  assert.match(await dash.locator('[data-hit=true]').innerText(), /app.post/)
  assert.match(await dash.locator('.proof-map').innerText(), /createOrder/)
  for (const [width, height] of [
    [1716, 916],
    [1366, 768],
    [1024, 640],
    [390, 844],
    [320, 568],
  ]) {
    await p.setViewportSize({ width, height })
    if (width < 800) await press('Map')
    await p.mouse.move(1, 1)
    await p.waitForTimeout(400)
    if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + width + '.png' })
    assert.ok(
      await dash.evaluate(
        (e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1,
      ),
      'overflow ' + width,
    )
    if (width < 800) await press('Details')
    if (process.env.ARCHON_CAPTURE && width < 800)
      await p.screenshot({ path: dir + width + 'detail.png' })
    assert.ok(
      await dash.locator('.api-details').evaluate((e) => e.scrollHeight <= e.clientHeight + 1),
      'inspector ' + width,
    )
  }
  await p.setViewportSize({ width: 1366, height: 768 })
  const cube = dash.locator('.proof-map .walk-icon b')
  assert.equal(await cube.evaluate(e => getComputedStyle(e).overflow), 'visible')
  const stack = dash.locator('.impact-stack')
  const initial = await stack.evaluate((e) => getComputedStyle(e).transform)
  const pos = await stack.boundingBox()
  await p.mouse.move(pos.x + 10, pos.y + 10)
  await p.mouse.down()
  await p.mouse.move(pos.x + 42, pos.y + 10, { steps: 4 })
  await p.mouse.up()
  assert.notEqual(await stack.evaluate((e) => getComputedStyle(e).transform), initial)
  await press('Reset view')
  await press('Reset trace')
  assert.equal(await dash.locator('.walk-player button:is([aria-label=Play],[aria-label=Pause],[aria-label=Resume])').count(),0)
  const pulse=dash.locator('.walk-lines .spark').first()
  await pulse.waitFor({state:'attached'})
  assert.ok(await pulse.evaluate(el=>el.getAnimations().some(a=>a.playState==='running'&&a.effect.getTiming().iterations===Infinity)))

  await press('Next step')
  await press('Focus')
  assert.equal(await dash.locator('.walk-node').count(), 1)
  await press('List')
  await dash.locator('.schema-list button').last().click()
  await press('Graph')
  await press('Zoom in')
  await press('Reset view')

  await dash.getByText('3 of 3', { exact: true }).waitFor()
  await press('Developer mode')
  await press('Open source')
  await p.locator('pre .focus').filter({ hasText: 'app.post' }).waitFor()
  await p.getByText('Return to evidence', { exact: true }).click()
  await press('View endpoint')
  await p.locator('.api-rows button[aria-pressed=true]').filter({ hasText: '/orders' }).waitFor()
  await nav()
  await press('Technology')
  await dash.locator('.api-rows button').filter({ hasText: 'TypeScript' }).first().click()
  assert.match(await dash.locator('.api-details').innerText(), /File-level/)
  await dash.locator('select').selectOption({ label: 'Environment' })
  assert.match(await dash.innerText(), /API_KEY/)
  assert.doesNotMatch(await dash.innerText(), /DO_NOT_SHOW/)
  assert.equal(await dash.locator('.proof-code').count(), 0)
  await press('All')
  await search.fill('missing-finding')
  assert.match(await dash.innerText(), /No matching findings/)
  await search.fill('/checkout')
  await press('View endpoint')
  await p.locator('.api-rows button[aria-pressed=true]').filter({ hasText: '/checkout' }).waitFor()
  await p.getByText('Clear session', { exact: true }).click()
  await p.locator('input[webkitdirectory]').setInputFiles('../../backend/app/routes')
  await nav()
  await search.fill('/api/repository/analyze')
  await dash.locator('[data-hit=true]').waitFor()
  assert.match(await dash.locator('.proof-file').innerText(), /repository.py/)
  if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + 'folder.png' })
  await search.fill('/api/repository/analyze/jobs')
  await dash.locator('[data-hit=true]').waitFor()
  assert.match(await dash.locator('.proof-file').innerText(), /jobs.py/)
  await press('Evidence report')
  await p.locator('.facts').waitFor()
  assert.deepEqual(issues, [])
  console.log(
    'PASS evidence dashboard, responsive layout, navigation, search, privacy, local ZIP and repository folder',
  )
} catch (e) {
  console.error(e)
  throw e
} finally {
  await browser.close()
  server.close()
}
