import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'
const channel = process.env.BROWSER_CHANNEL || 'chrome'
const browser = await chromium.launch({ channel })
const { server, url } = await preview()
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 980 } })
  page.setDefaultTimeout(25000)
  const errors = [],
    external = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.context().on('request', (r) => {
    if (!r.url().startsWith(url)) external.push(r.url())
  })
  await page.addInitScript(() => {
    window.reads = 0
    window.Worker = class extends Worker {
      constructor(script, ...args) {
        super(script, ...args)
        if (String(script).endsWith('excerpt.js')) window.reads++
      }
    }
  })
  await page.goto(url)
  const paths = ['api', 'core', 'data', 'jobs', 'shared', 'web']
  const files = { 'credentials.js': 'NEVER_SHOW', 'broken.ts': 'export const =' }
  for (const [i, path] of paths.entries()) {
    for (let n = 0; n < 100; n++) {
      const target = paths[(i + 1) % paths.length]
      const cross = n < 10 ? "import '../" + target + "/f0'\n" : ''
      const back = i === 1 && n === 0 ? "import '../api/f0'\n" : ''
      files[path + '/f' + n + '.ts'] =
        cross + back + "import './f" + ((n + 1) % 100) + "'\nexport const x=" + n
    }
  }
  const load = async (input) => {
    const buffer = Buffer.from(
      zipSync(
        Object.fromEntries(Object.entries(input).map(([k, v]) => ['demo/' + k, Buffer.from(v)])),
      ),
    )
    await page
      .locator('input[accept=".zip"]')
      .setInputFiles({ name: 'market.zip', mimeType: 'application/zip', buffer })
    await page.locator('pre').waitFor()
  }
  const map = page.locator('.architecture')
  const btn = (name) => map.getByRole('button', { name, exact: true })
  const group = (i) => map.locator('[data-cluster="' + i + '"]')
  const stats = map.locator('.cluster-stats')
  const fits = async () =>
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const clear = async () => {
    await page.getByText('Clear session').click()
    await page.locator('.launch').waitFor()
  }
  await load(files)
  await stats.waitFor()
  assert.deepEqual((await page.locator('.stats strong').allTextContents()).slice(4, 7), [
    '600',
    '1',
    '661',
  ])
  assert.match(
    await stats.innerText(),
    /600 files.*61 imports between groups.*600 imports within groups/s,
  )
  assert.equal(await map.locator('[data-cluster]').count(), 6)
  assert.equal(await map.locator('[data-cluster-edge]').count(), 6)
  assert.equal(await map.locator('[data-cluster-edge="0-1"][marker-start][marker-end]').count(), 1)
  assert.doesNotMatch(await map.innerText(), /NEVER_SHOW|credentials|broken.ts/)
  assert.match(await map.innerText(), /Partial coverage/)
  const baseline = await page.evaluate(() => window.reads)
  for (const dimension of ['3D', '2D']) {
    await btn(dimension).click()
    if (dimension === '3D') {
      const before = await group(0).getAttribute('transform')
      await btn('Rotate right').click()
      assert.notEqual(await group(0).getAttribute('transform'), before)
      await btn('Reset').click()
    }
    await group(1).press('Enter')
    assert.equal(await group(1).getAttribute('aria-pressed'), 'true')
    await group(1).press('End')
    assert.equal(await group(5).getAttribute('aria-pressed'), 'true')
    await group(5).press('ArrowRight')
    assert.equal(await group(0).getAttribute('aria-pressed'), 'true')
    await group(0).press('ArrowRight')
    await btn('Incoming').click()
    assert.equal(await map.locator('[data-cluster-edge]').count(), 1)
    assert.equal(
      await map.locator('[data-cluster-edge="0-1"][marker-end]:not([marker-start])').count(),
      1,
    )
    await btn('Outgoing').click()
    assert.equal(await map.locator('[data-cluster-edge]').count(), 2)
    assert.equal(
      await map.locator('[data-cluster-edge="0-1"][marker-start]:not([marker-end])').count(),
      1,
    )
    await btn('List').click()
    assert.equal(await group(1).getAttribute('aria-pressed'), 'true')
    assert.match(await group(1).innerText(), /10 in.*11 out/s)
    await btn(dimension).click()
    assert.equal(await btn('Outgoing').getAttribute('aria-pressed'), 'true')
    await btn('All links').click()
    await btn('10 in api/').click()
    assert.match(await map.locator('.map-proof').first().innerText(), /api\/f0.ts:1/)
    await btn('Next').click()
    assert.match(await map.locator('.map-proof').first().innerText(), /api\/f3.ts:1/)
    if (process.env.ARCHON_CAPTURE)
      await map.screenshot({ path: '../../backups/phase31-before/clusters-' + dimension + '.png' })
    await btn('Expand group').click()
    assert.match(await stats.innerText(), /100 files.*21 outside this level/s)
    await map.locator('.map-reveal').click()
    assert.match(await map.locator('.map-proof').first().innerText(), /api\/|data\//)
    await btn('Expand group').click()
    await btn('Collapse').click()
    await btn('Collapse').click()
    assert.equal(await group(1).getAttribute('aria-pressed'), 'true')
    await btn('Import proximity').click()
    assert.equal(await map.locator('[data-cluster]').count(), 6)
    assert.ok((await map.locator('[data-cluster-edge]').count()) <= 15)
    const query = map.getByLabel('Find file in current level')
    await query.fill('absent')
    await map.getByText('No matching files.').waitFor()
    await query.fill('web/f99.ts')
    await map.locator('.cluster-files button').click()
    await page.locator('.module-explorer').waitFor()
    assert.match(await map.locator('.map-detail').innerText(), /web\/f99.ts/)
    await btn('Close explorer').click()
    assert.equal(await query.inputValue(), 'web/f99.ts')
    await btn('Folders').click()
  }
  assert.equal(await page.evaluate(() => window.reads), baseline)
  await btn('10 out core/').click()
  await map.locator('.map-proof').first().locator('button').first().click()
  await page.locator('pre .focus').filter({ hasText: 'core/f0' }).waitFor()
  await page.getByText('Return to architecture', { exact: true }).click()
  await btn('Standard map').click()
  await btn('List').click()
  assert.equal(await map.locator('.branch-row').count(), 6)
  await map.locator('[data-node="api/"]').click()
  await btn('Explore module').click()
  await map.locator('.branch-row').first().click()
  await btn('Back in module').click()
  await btn('Close explorer').click()
  assert.equal(await btn('List').getAttribute('aria-pressed'), 'true')
  await btn('Clusters').click()
  await page.setViewportSize({ width: 360, height: 800 })
  for (const d of ['List', '2D', '3D']) {
    await btn(d).click()
    await fits()
    await group(3).press('Space')
    await btn('View details').click()
    assert.equal(await map.locator('.map-detail:focus').count(), 1)
    await btn('Back to map').click()
    assert.equal(await map.locator('.map-bar h3:focus').count(), 1)
    if (process.env.ARCHON_CAPTURE && d === 'List')
      await map.screenshot({ path: '../../backups/phase31-before/mobile-list.png' })
    await btn('Expand group').click()
    await fits()
    await btn('Collapse').click()
  }
  await btn('Standard map').click()
  await map.getByText('api', { exact: true }).first().waitFor()
  await fits()
  await clear()
  const dense = {}
  for (let i = 0; i < 48; i++)
    dense['f' + i + '.ts'] = Array.from({ length: 48 }, (_, j) =>
      i === j ? '' : "import './f" + j + "'",
    ).join('\n')
  await load(dense)
  await stats.waitFor()
  // A complete graph of four phone groups has six two-way connections.
  await map.locator('[data-cluster-edge]').nth(5).waitFor({state:'attached'})
  assert.equal(await map.locator('[data-cluster]').count(), 4)
  assert.equal(await map.locator('[data-cluster-edge]').count(), 6)
  assert.match(await stats.innerText(), /48 files.*1728 imports between.*528 imports within/s)
  await page.setViewportSize({width:1360,height:980})
  await map.locator('[data-cluster-edge]').nth(14).waitFor({state:'attached'})
  assert.equal(await map.locator('[data-cluster-edge]').count(), 15)
  await page.setViewportSize({width:1920,height:980})
  await page.getByRole('button',{name:'More nodes'}).click()
  await map.locator('[data-cluster-edge]').nth(16).waitFor({state:'attached'})
  assert.ok(await map.locator('[data-cluster-edge]').count()>15)
  await page.getByRole('button',{name:'Auto density'}).click()
  await page.setViewportSize({width:1360,height:980})
  await map.locator('[data-cluster-edge]').nth(15).waitFor({state:'detached'})
  assert.equal(await map.locator('[marker-start][marker-end]').count(), 15)
  assert.match(await stats.innerText(), /48 files.*1920 imports between.*336 imports within/s)
  await btn('Expand group').click()
  assert.match(await stats.innerText(), /8 files.*640 outside/s)
  await btn('Collapse').click()
  await clear()
  await load({ 'lib/x.js': 'export const x=1' })
  await btn('Clusters').click()
  assert.equal(await map.locator('[data-cluster]').count(), 1)
  await btn('Outgoing').click()
  await map.locator('.flow-empty').waitFor()
  await btn('Open file').click()
  await page.locator('.module-explorer').waitFor()
  await clear()
  assert.deepEqual(errors, [])
  assert.deepEqual(external, [])
  assert.deepEqual(
    await page.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      (await indexedDB.databases()).length,
      (await caches.keys()).length,
      document.cookie,
    ]),
    [0, 0, 0, 0, ''],
  )
  console.log(
    channel,
    'PASS 600 files, 661 imports, automatic and manual clusters, directions, evidence, drill-down, 2D/3D, keyboard, mobile, isolation',
  )
} finally {
  await browser.close()
  server.close()
}
