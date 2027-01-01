import assert from 'node:assert/strict'
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync, strToU8 } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'

const { server, url } = await preview()
let browser
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
  const p = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (!r.url().startsWith(url)) errors.push(r.url())
  })
  await p.goto(url)
  const source = [
    "import { subtotal } from './prices'",
    "import { ship } from './delivery'",
    '',
    '// Calculate the total before confirming delivery.',
    'export function checkout(items: number[], region: string) {',
    '  const total = subtotal(items)',
    '  if (total > 100) {',
    "    return ship(region, 'express')",
    '  }',
    "  return ship(region, 'standard')",
    '}',
    '',
    'export function isFreeDelivery(total: number) {',
    '  return total >= 75',
    '}',
    ...Array.from({ length: 25 }, (_, n) => '// Note ' + n),
    '// ' + 'Long line '.repeat(40),
  ]
  const files = {
    'src/checkout.ts': source.join('\n'),
    'src/prices.ts': 'export function subtotal(items: number[]) { return items.length }',
    'src/delivery.ts': 'export function ship(region: string, speed: string) { return speed }',
    'tests/checkout.ts': "import { checkout } from '../src/checkout'\ncheckout([], 'US')",
    'api/settings.py': "import os\nkey = os.getenv('PAYMENT_API_KEY', 'PRIVATE_MARKER')",
  }
  const buffer = Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([path, body]) => ['store/' + path, strToU8(body)]),
      ),
    ),
  )
  await p
    .locator('input[accept=".zip"]')
    .setInputFiles({ name: 'store.zip', mimeType: 'application/zip', buffer })
  const viewer = p.locator('.source-browser')
  const file = (path) => viewer.locator('.file[data-path="' + path + '"]')
  const btn = (name) => viewer.getByRole('button', { name, exact: true })
  const jump = async (n) => {
    await viewer.getByLabel('Go to line').fill(String(n))
    await btn('Jump to line').click()
    await viewer
      .locator('pre .focus b')
      .filter({ hasText: new RegExp('^' + n + '$') })
      .waitFor()
  }
  await file('src/checkout.ts').click()
  await viewer.locator('pre [data-token="keyword"]').first().waitFor()
  await viewer.getByLabel('Jump to definition').selectOption('5')
  await viewer.locator('pre .focus').filter({ hasText: 'function checkout' }).waitFor()
  assert.equal(
    await viewer
      .locator('pre > span > code')
      .allTextContents()
      .then((lines) => lines.join('')),
    source.slice(0, 19).join('\n') + '\n',
  )
  await btn('Imported by').click()
  assert.equal(await viewer.locator('.edge').count(), 1)
  await btn('Imports').click()
  assert.equal(await viewer.locator('.edge').count(), 2)
  await btn('All').click()
  for (const width of [1440, 1024, 768, 390, 320]) {
    await p.setViewportSize({ width, height: 1040 })
    if (width === 390) await btn('Wrap').click()
    await viewer.evaluate((el) => el.scrollIntoView({ block: 'start' }))
    assert.ok(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      String(width),
    )
    if (process.env.ARCHON_CAPTURE && [1440, 390].includes(width))
      await viewer.screenshot({ path: '../../scratch/archon-source-' + width + '.png' })
  }
  await jump(41)
  assert.ok(await viewer.locator('pre').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await viewer.getByLabel('Filter by language').selectOption({ index: 1 })
  assert.ok((await viewer.locator('.file').count()) < 5)
  await viewer.getByLabel('Filter by language').selectOption('')
  await file('api/settings.py').click()
  await btn('Show original source').waitFor()
  assert.doesNotMatch(await viewer.innerText(), /PRIVATE_MARKER/)
  await btn('Back to parsed files').click()
  assert.ok(await file('api/settings.py').evaluate((el) => el === document.activeElement))
  await btn('Show original source').click()
  assert.match(await viewer.innerText(), /PRIVATE_MARKER/)
  await jump(2)
  await btn('Show original source').waitFor()
  assert.doesNotMatch(await viewer.innerText(), /PRIVATE_MARKER/)
  await p.getByRole('button', { name: 'Clear session', exact: true }).click()
  await p
    .locator('input[accept=".zip"]')
    .setInputFiles({ name: 'store.zip', mimeType: 'application/zip', buffer })
  await viewer.locator('pre.wrapped').waitFor()
  await btn('Wrap').click()
  assert.equal(await btn('Wrap').getAttribute('aria-pressed'), 'false')
  assert.deepEqual(errors, [])
  console.log(
    'PASS source text, definitions, direction filters, line jumps, wrap, mobile, masking and local requests',
  )
} catch (error) {
  console.error(error.message)
  throw error
} finally {
  await browser?.close()
  server.close()
}
