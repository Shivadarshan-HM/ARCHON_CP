import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'

import { pathToFileURL } from 'node:url'
export async function checkLargeGraph(p, channel) {
  const files = Object.fromEntries(
    Array.from({ length: 30000 }, (_, i) => ['src/f' + i + '.js', Buffer.from('const x=1')]),
  )
  const start = Date.now()
  await p.locator('input[accept=".zip"]').setInputFiles({
    name: 'count.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync(files, { level: 0 })),
  })
  await p.locator('.studio').waitFor({ timeout: 310000 })
  assert.equal((await p.locator('.stats strong').allTextContents())[4], '30000')
  console.log(channel, '30,000 parsed files in', Date.now() - start, 'ms')
  const clusters = p.locator('.cluster-map')
  await clusters.waitFor()
  assert.equal(await clusters.locator('[data-cluster]').count(), 6)
  assert.equal(await clusters.locator('[data-cluster-edge]').count(), 0)
  await clusters.getByRole('button', { name: 'Expand group' }).click()
  assert.match(await clusters.locator('.cluster-stats').innerText(), /5000 files/)
  await clusters.getByRole('button', { name: 'Collapse' }).click()
  await clusters.getByRole('button', { name: 'Import proximity' }).click()
  for (let i = 0; i < 4; i++) {
    for (const name of ['Folders', 'Import proximity']) {
      await clusters.getByRole('button', { name, exact: true }).click()
      assert.equal(await clusters.locator('[data-cluster]').count(), 6)
      assert.match(await clusters.locator('.cluster-stats').innerText(), /30000 files/)
    }
  }
  await clusters.getByRole('button', { name: 'List', exact: true }).click()
  assert.equal(await clusters.locator('.branch-row').count(), 6)
  await clusters.getByLabel('Find file in current level').fill('f29999.js')
  await clusters.locator('.cluster-files button').filter({ hasText: 'f29999.js' }).waitFor()
  await p.locator('.module-open').click()
  const explorer = p.locator('.module-explorer')
  assert.equal(await explorer.locator('[data-node]').count(), 6)
  const rows = explorer.locator('.branch-row')
  assert.equal(await rows.count(), 6)
  const first = await rows.first().getAttribute('data-node')
  await explorer.getByRole('button', { name: 'Next module nodes' }).click()
  assert.notEqual(await rows.first().getAttribute('data-node'), first)
  assert.equal(await rows.count(), 6)
  await explorer.getByRole('button', { name: 'Previous module nodes' }).click()
  assert.equal(await rows.first().getAttribute('data-node'), first)
  await explorer.getByLabel('Filter module nodes').fill('f29999.js')
  await explorer.locator('[data-node="f29999.js"]').click()
  await explorer.getByText('No named definitions detected.').waitFor()
  await explorer.getByRole('button', { name: 'Back in module' }).click()
  assert.equal(await explorer.getByLabel('Filter module nodes').inputValue(), 'f29999.js')
  console.log(channel, '30,000-file module paging, filtering and history passed')
  await p.getByLabel('Filter files', { exact: true }).fill('f29999.js')
  await p.locator('.file[data-path="f29999.js"]').click()
  await p.locator('.file[data-path="f29999.js"][aria-pressed="true"]').waitFor()
  await p.locator('pre').waitFor()
  await p.getByText('Clear session').click()
  await p.locator('.launch').waitFor()
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const channel = process.env.BROWSER_CHANNEL || 'chrome'
  const browser = await chromium.launch({ channel, timeout: 120000 })
  const { server, url } = await preview()
  try {
    const p = await browser.newPage()
    p.setDefaultTimeout(90000)
    const errors = [],
      external = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.context().on('request', (r) => {
      if (!r.url().startsWith(url)) external.push(r.url())
    })
    await p.goto(url)
    await checkLargeGraph(p, channel)
    const longName = 'component'.repeat(10) + '.js'
    await p.setViewportSize({ width: 360, height: 800 })
    await p.locator('input[accept=".zip"]').setInputFiles({
      name: 'replacement.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(
        zipSync({ ['fresh/' + longName]: Buffer.from('export const updated=1') }),
      ),
    })
    await p.locator('pre').waitFor()
    await p.locator('.architecture').getByRole('button', { name: 'List', exact: true }).click()
    assert.equal(await p.locator('.branch-row strong').innerText(), longName)
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await p.locator('.cluster-toggle').click()
    assert.equal(await p.locator('.branch-row strong').innerText(), longName)
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.match(await p.locator('.cluster-stats').innerText(), /1 file\b/)
    assert.doesNotMatch(await p.locator('.cluster-map').innerText(), /f29999/)
    await p.getByText('Clear session').click()
    await p.locator('.launch').waitFor()
    assert.deepEqual(errors, [])
    assert.deepEqual(external, [])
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
    console.log(channel, 'PASS repeated grouping, late-file selection, replacement and clear')
  } finally {
    await browser.close()
    server.close()
  }
}
