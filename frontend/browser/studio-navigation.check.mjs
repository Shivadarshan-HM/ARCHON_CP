import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync, strToU8 } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'
const { server, url } = await preview()
const browser = await chromium.launch({ channel: 'chrome' })
const p = await browser.newPage({ viewport: { width: 1440, height: 860 } })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
const loc = (s) => p.locator(s)
const click = async (s) => loc(s).first().click({ timeout: 8000 })
try {
  await p.goto(url)
  const zip = zipSync({
    'project/src/app.ts': strToU8(
      "import { helper } from './helper'; export function app(){return helper()}\nconst port=process.env.PORT;\napp.get('/test', helper)",
    ),
    'project/src/helper.ts': strToU8('export function helper(){return 1}'),
    'project/README.md': strToU8('# Demo'),
  })
  await loc('input[type=file][accept*="zip"]')
    .first()
    .setInputFiles({ name: 'project.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) })
  await loc('.studio').waitFor({ timeout: 60000 })
  const layout = async () => {
    assert.equal(await loc('.workspace,.analysis-scroll,.workspace-nav').count(), 0)
    assert.ok(await loc('.studio-top').isVisible())
    assert.ok(
      await p.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.documentElement.scrollHeight <= innerHeight + 1,
      ),
    )
  }
  await layout()
  await loc('[aria-label="Dashboard view"]').selectOption('advanced')
  await loc('.net-view').waitFor()
  await layout()
  await loc('.net-scene [data-node]').first().waitFor()
  assert.ok((await loc('.net-scene').boundingBox()).width > 400)
  const bounds = await loc('.net-board').boundingBox()
  const tools = await loc('.net-controls').boundingBox()
  assert.ok(tools.y + tools.height <= bounds.y + bounds.height + 1)
  await click('.detail-back')
  await click('.coverage-trigger')
  await loc('.coverage-dialog[open]').waitFor()
  assert.equal(await loc('.stats strong').nth(4).textContent(), '2')
  await click('.coverage-header button')
  await click('.studio-inspector .studio-action')
  await loc('.net-view').waitFor()
  await click('.studio-side button:has-text("API endpoints")')
  assert.equal(await loc('.net-view').count(), 0)
  await click('.studio-side button:has-text("Architecture")')
  await click('.studio-top h1 button')
  await loc('.inventory').waitFor()
  await click('.detail-back')
  await click('.studio-inspector .studio-item')
  await click('.studio-inspector .studio-item')
  await click('.studio-inspector .studio-action')
  await loc('.filehead').waitFor()
  await click('.detail-back')
  await click('.studio-side button:has-text("Architecture")')
  for (const [section, link, view] of [
    ['API endpoints', 'HTTP evidence', 'http'],
    ['Environment', 'Environment evidence', 'environment'],
    ['Data models', 'Model evidence', 'data'],
    ['Code symbols', 'Symbol evidence', 'symbols'],
    ['Workflows', 'Workflow evidence', 'workflow'],
    ['Change impact', 'Impact evidence', 'impact'],
    ['Evidence', 'Evidence report', 'evidence'],
    ['Repository files', 'File inventory', 'inventory'],
    ['Contributor guide', 'Detailed recommendations', 'guide'],
  ]) {
    await click('.studio-side button:has-text("' + section + '")')
    if (view === 'guide') await click('.api-screen button:has-text("ARCHON Recommendations")')
    if (view === 'impact') await click('[aria-label="Choose change target"]')
    if (view === 'symbols') await click('.api-screen button:has-text("Symbol details")')
    await click('.api-screen button:has-text("' + link + '")')
    await loc('.studio-detail[data-view="' + view + '"]').waitFor({ timeout: 5000 })
    await layout()
    assert.equal(await loc('.api-screen:visible').count(), 0)
    await click('.detail-back')
    assert.equal(await loc('.api-screen:visible').count(), 1)
    console.log('PASS', section)
  }
  await click('.studio-side button:has-text("Architecture")')
  await p.setViewportSize({ width: 390, height: 844 })
  await loc('[aria-label="Dashboard view"]').selectOption('advanced')
  await loc('.net-view').waitFor()
  await layout()
  await click('.detail-back')
  assert.deepEqual(errors, [])
  console.log(
    'PASS dashboard, both architecture links, sidebar, inventory, source, back and mobile',
  )
} catch (e) {
  console.error(e, errors, (await p.locator('body').innerText()).slice(0, 550))
  process.exitCode = 1
} finally {
  server.closeAllConnections()
  server.close()
  await browser.close()
}
