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
const dash = p.locator('.files-screen')
const nav = () =>
  p.locator('.studio-side').getByRole('button', { name: 'Repository files', exact: true }).click()
const press = (name) => dash.getByRole('button', { name, exact: true }).click()
const search = dash.getByRole('searchbox')
const dir = '../../scratch/files/'
try {
  await mkdir(dir, { recursive: true })
  await p.goto(url)
  const files = {
    'app/routes.ts':
      "import express from 'express'\nimport {checkout} from './cart'\nconst app = express()\napp.post('/orders', createOrder)\nfunction createOrder() {\n  return checkout()\n}",
    'package.json': JSON.stringify({ dependencies: { express: '^4' } }),
    'README.md': '# Shop',
    'assets/icon.txt': 'icon',
    'tests/broken.py': '\u0000binary',
    'tests/aliases.ts':
      "import x from 'not-installed'\nimport a from '../app/routes'\nimport b from '../app/cart'",
    'tests/orders.ts': 'export function testOrder(){}',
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
  assert.match(await dash.locator('[data-hit=true]').innerText(), /createOrder/)
  assert.match(await dash.locator('.file-deps').innerText(), /Local import/)
  assert.match(await dash.locator('.file-deps').innerText(), /External package/)
  for (const [width, height] of [
    [1716, 916],
    [1366, 768],
    [1024, 640],
    [390, 844],
    [320, 568],
  ]) {
    await p.setViewportSize({ width, height })
    for (const v of width < 800 ? ['Files', 'Map', 'Code'] : ['Split']) {
      await press(v)
      await p.mouse.move(1, 1)
      await p.waitForTimeout(400)
      if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + width + v + '.png' })
      assert.ok(
        await dash.evaluate(
          (e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1,
        ),
        'page overflow ' + width,
      )
      if (v !== 'Map' && v !== 'Files')
        assert.ok(
          await dash.locator('.file-detail').evaluate((e) => e.scrollHeight <= e.clientHeight + 1),
          'details overflow ' + width,
        )
    }
  }
  await p.setViewportSize({ width: 1366, height: 768 })
  await press('Map')
  const folder = dash.locator('.folder-model').first()
  assert.ok(
    await folder
      .locator('i')
      .first()
      .evaluate((e) => e.offsetWidth > 40),
    '3D folder face',
  )
  const before = await folder.evaluate((e) => getComputedStyle(e).transform)
  const bounds = await folder.boundingBox()
  await p.mouse.move(bounds.x + 20, bounds.y + 20)
  await p.mouse.down()
  await p.mouse.move(bounds.x + 80, bounds.y + 30, { steps: 4 })
  await p.mouse.up()
  assert.notEqual(await folder.evaluate((e) => getComputedStyle(e).transform), before)
  await press('Zoom in')
  await press('Reset view')
  await press('Split')
  await dash.locator('.file-leaf').filter({ hasText: 'express' }).click()
  assert.match(await dash.locator('[data-hit=true]').innerText(), /import express/)
  await dash.locator('.file-leaf').filter({ hasText: 'cart.ts' }).click()
  await dash.locator('[data-hit=true]').waitFor()
  assert.match(await dash.locator('.file-detail').innerText(), /checkout/)
  await search.fill('aliases.ts')
  await press('Next map imports')
  assert.match(await dash.locator('.file-deps').innerText(), /Unresolved/)
  await press('Previous imports')
  await search.fill('config.ts')
  assert.doesNotMatch(await dash.innerText(), /DO_NOT_SHOW/)
  await search.fill('')
  await press('Unsupported')
  assert.match(await dash.innerText(), /Source unavailable/)
  await press('Skipped')
  assert.match(await dash.locator('.file-detail').innerText(), /Skipped/)
  await press('All')
  await search.fill('createOrder')
  await p.setViewportSize({width:1280,height:600})
  await press('Code')
  assert.ok(await search.isVisible())
  await p.setViewportSize({width:1366,height:768})
  await press('Open full source')
  await p.locator('pre .focus').filter({ hasText: 'createOrder' }).waitFor()
  await p.getByText('Return to repository files', { exact: true }).click()
  await press('Workflows')
  await p
    .locator('.trace-screen .api-rows button[aria-pressed=true]')
    .filter({ hasText: '/orders' })
    .waitFor()
  await nav()
  await press('Change impact')
  await p.getByRole('button',{name:'Choose change target'}).click()
  await p
    .locator('.impact-screen .api-rows button[aria-pressed=true]')
    .filter({ hasText: 'createOrder' })
    .waitFor()
  await p.getByRole('button',{name:'Choose change target'}).click()
  await p.getByText('Clear session', { exact: true }).click()
  await p.locator('input[webkitdirectory]').setInputFiles('../src/browser/files')
  await nav()
  await search.fill('treeRows')
  await dash.locator('.file-symbols button').filter({ hasText: 'treeRows' }).first().click()
  await dash.locator('[data-hit=true]').filter({ hasText: 'treeRows' }).waitFor()
  await press('File inventory')
  await p.locator('.inventory-toggle[aria-expanded=true]').waitFor()
  assert.deepEqual(issues, [])
  console.log(
    'PASS Repository files, ZIP, local folder, search, dependencies, rotation, source, navigation, responsive layout, privacy',
  )
} catch (error) {
  console.error(error)
  console.error((await dash.innerText().catch(() => '')).slice(0, 650))
  throw error
} finally {
  await browser.close()
  server.close()
}
