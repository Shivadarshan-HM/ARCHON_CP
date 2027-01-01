import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
const channel = process.env.BROWSER_CHANNEL || 'chrome'
const { server, url } = await preview()
const dir = '../../scratch/phase10/'
const zip = (files) =>
  Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, text]) => ['storefront/' + name, Buffer.from(text)]),
      ),
    ),
  )
const demo = zip({
  'web/components/Cart.tsx': "import { price } from '../pricing'\nexport const cart = price(1)",
  'web/pricing.ts':
    "import { format } from '../shared/format'\nexport const price = (n:number) => format(n)",
  'web/index.ts': "import { cart } from './components/Cart'\nexport const items = cart",
  'shared/format.ts': 'export const format = (x:number) => String(x)',
  ...Object.fromEntries(
    Array.from({ length: 5 }, (_, i) => [
      'jobs/job' + i + '.ts',
      "import { price } from '../web/pricing'\nexport const cost = price(" + i + ')',
    ]),
  ),
  'jobs/index.ts': 'export const count = 5',
})
let b
try {
  b = await chromium.launch({ channel })
  const p = await b.newPage({ viewport: { width: 1340, height: 1080 } })
  p.setDefaultTimeout(25000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (new URL(r.url()).origin !== new URL(url).origin) errors.push(r.url())
  })
  await p.goto(url)
  const map = p.locator('.architecture')
  const node = (name) => map.locator('[data-node="' + name + '"]')
  const button = (name) => map.getByRole('button', { name, exact: true })
  const filter = map.getByLabel('Filter map nodes')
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
  const shot = async (name) => {
    await p.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    )
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name)
    if (process.env.ARCHON_CAPTURE) await p.waitForTimeout(400)
    if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + name + '.png' })
  }
  if (process.env.ARCHON_CAPTURE) {
    await mkdir(dir, { recursive: true })
    await writeFile(dir + 'architecture-demo.zip', demo)
  }

  for (const mode of ['3D', '2D']) {
    await p.setViewportSize({ width: 1340, height: 1080 })
    await load(demo)
    await button(mode).click()
    await node('web/').click()
    assert.match(await map.locator('.module-info').innerText(), /6 importers/)
    await button('Incoming 5').click()
    await shot('module-' + mode)
    await button('Next citations').click()
    await filter.fill('pri')
    await button('jobs/job3.ts').click()
    assert.match(await map.locator('.map-trail').innerText(), /job3.ts/)
    await button('Back in architecture').click()
    assert.equal(await filter.inputValue(), 'pri')
    assert.equal(await button('Incoming 5').getAttribute('aria-pressed'), 'true')
    assert.match(await map.locator('.map-proof>button').first().innerText(), /jobs\/job3.ts:1/)
    await button('Forward in architecture').click()
    await button('Back in architecture').click()
    await button('Outgoing 1').click()
    await map.locator('.map-proof>button').first().click()
    assert.match(await p.locator('pre .focus').innerText(), /format/)
    await p.getByText('Return to architecture', { exact: true }).click()
    await button('Explore web/pricing.ts').click()
    assert.ok(await button('Forward in architecture').isDisabled())
    await button('Go to web/').click()
    await node('web/components/').click()
    await node('web/components/Cart.tsx').click()
    await shot('nested-' + mode)
    await button('Go to web/').click()
    await button('Browse hierarchy').click()
    const dialog = map.getByRole('dialog')
    await dialog.getByLabel('Expand jobs/', { exact: true }).click()
    await dialog.getByLabel('Expand web/', { exact: true }).click()
    await dialog.getByLabel('Expand web/components/', { exact: true }).click()
    await shot('hierarchy-' + mode)
    await dialog.getByLabel('Collapse web/', { exact: true }).click()
    assert.equal(await button('Open web/components/Cart.tsx').count(), 0)
    const search = dialog.getByLabel('Search hierarchy')
    await search.fill('INDEX.ts')
    assert.equal(await dialog.locator('section button').count(), 2)
    await search.fill('missing')
    await dialog.getByText('No parsed paths match this search.').waitFor()
    await search.fill('web/components/cart')
    await button('Open web/components/Cart.tsx').press('Enter')
    await button('Up one level').click()
    await button('Incoming 1').click()
    await p.setViewportSize({ width: 375, height: 900 })
    await shot('mobile-' + mode)
    await button('Browse hierarchy').click()
    assert.ok(await search.evaluate((e) => e === document.activeElement))
    await search.fill('pricing')
    await shot('search-' + mode)
    await p.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await clear()
    console.log(
      channel,
      mode,
      'module ranking, import groups, evidence, back, forward, breadcrumbs, tree, keyboard and narrow layout passed',
    )
  }
  await load(
    zip(
      Object.fromEntries(
        Array.from({ length: 65 }, (_, i) => ['module' + i + '.ts', 'export const item = ' + i]),
      ),
    ),
  )
  await button('Browse hierarchy').click()
  await button('Show more paths').click()
  await button('Open module9.ts').click()
  assert.match(await map.innerText(), /No resolved imports/)
  await clear()
  assert.deepEqual(errors, [])
  console.log(channel, '65 paths, session clearing, no external requests passed')
} finally {
  await b?.close()
  server.close()
}
