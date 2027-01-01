import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'

const files = {
  'app/services/cart.ts':
    "import { price } from '../../lib/pricing'\nexport class Cart {\n  submit(){ return this.validate() }\n  validate(){ return price(2) }\n}\nexport function order(){ return price(1) }",
  'app/services/empty.ts': 'export const count=1',
  'lib/pricing.ts':
    'export function price(n:number){ return tax(n) }\nfunction tax(n:number){ return roundUp(n) }',
  'app2/leak.ts': 'export function unrelated(){}',
  'app/.env.ts': 'export function privateKey(){}',
  'app/services/broken.ts': 'export function =',
  'app/services/many.ts': Array.from(
    { length: 14 },
    (_, i) => 'export function f' + i + '(){return ' + i + '}',
  ).join('\n'),
  'py/service.py':
    'class Queue:\n    def send(self):\n        return self.flush()\n    def flush(self):\n        return True\n',
}
const buffer = Buffer.from(
  zipSync(
    Object.fromEntries(
      Object.entries(files).map(([path, body]) => ['shop/' + path, Buffer.from(body)]),
    ),
  ),
)
const channel = process.env.BROWSER_CHANNEL || 'chrome'
const browser = await chromium.launch({ channel })
const { server, url } = await preview()
try {
  const page = await browser.newPage({ viewport: { width: 1340, height: 960 } })
  const errors = [],
    remote = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.context().on('request', (r) => {
    if (!r.url().startsWith(url)) remote.push(r.url())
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
  page.setDefaultTimeout(12000)
  await page.goto(url)
  const map = page.locator('.architecture')
  const btn = (name) => map.getByRole('button', { name, exact: true })
  const node = (path) => map.locator('[data-node="' + path + '"]')
  const sym = (name) =>
    map
      .locator('[data-node]')
      .filter({ hasText: new RegExp('\\b' + name.replaceAll('.', '\\.') + '\\b') })
      .first()
  const browse = async (path) => node(path).click()
  const filter = map.getByLabel('Filter module nodes')
  const back = () => btn('Back in module').click()
  const width = async () =>
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const clear = async () => {
    await page.getByText('Clear session').click()
    await page.locator('.launch').waitFor()
  }
  for (const mode of ['3D', '2D']) {
    await page.setViewportSize({ width: 1340, height: 960 })
    await page
      .locator('input[accept=".zip"]')
      .setInputFiles({ name: 'shop.zip', mimeType: 'application/zip', buffer })
    await page.locator('pre').waitFor()
    await btn(mode).click()
    await browse('app/')
    await map.getByLabel('Filter map nodes').fill('serv')
    const before = await page.evaluate(() => window.reads)
    await btn('Explore module').click()
    await page.locator('.module-explorer').waitFor()
    assert.equal(await node('lib/').count(), 0)
    if (mode === '3D') {
      const row = map.locator('.module-list > button').first()
      const folder = node('app/services/')
      await row.hover()
      await map.locator('[data-node="app/services/"][data-preview=true]').waitFor()
      assert.match(await map.locator('.orbit-preview').innerText(), /services/)
      await page.mouse.move(0, 0)
      await folder.focus()
      await map.locator('.module-list > button[data-preview=true]').waitFor()
      const start = await folder.getAttribute('transform')
      // A single branch starts on the tilt axis. Rotate it off the axis first.
      await btn('Rotate right').click()
      const rotated = await folder.getAttribute('transform')
      await btn('Tilt up').click()
      assert.notEqual(await folder.getAttribute('transform'), rotated)
      await btn('Zoom in').click()
      assert.equal(await map.locator('.orbit-controls output').innerText(), '105%')
      await btn('Reset camera').click()
      assert.equal(await folder.getAttribute('transform'), start)
    }
    await node('app/services/').focus()
    await page.keyboard.press('Enter')
    assert.doesNotMatch(await map.innerText(), /broken.ts|leak.ts|privateKey|\.env/)
    await btn('Definitions').click()
    await filter.fill('unrelated')
    await map.getByText('No matches at this level.').waitFor()
    await filter.fill('submit')
    assert.equal(await map.locator('[data-node]').count(), 1)
    await btn('Contents').click()
    await browse('app/services/cart.ts')
    await btn('Imports').click()
    await browse('lib/pricing.ts')
    await back()
    assert.equal(await btn('Imports').getAttribute('aria-pressed'), 'true')
    await btn('Definitions').click()
    await sym('Cart').click()
    await sym('Cart.submit').click()
    await sym('Cart.validate').click()
    await sym('price').waitFor()
    assert.match(await map.locator('.module-evidence').innerText(), /cart.ts:4/)
    await width()
    if (process.env.ARCHON_CAPTURE)
      await map.screenshot({ path: '../../backups/phase28-before/module-' + mode + '.png' })
    await sym('price').click()
    await sym('tax').click()
    assert.match(await map.innerText(), /Unresolved/)
    assert.equal(await page.evaluate(() => window.reads), before)
    await btn('Inspect definition').click()
    await page.locator('pre .focus').filter({ hasText: 'function tax' }).waitFor()
    await page.getByText('Return to architecture', { exact: true }).click()
    await back()
    await map.locator('.module-evidence button').filter({ hasText: 'cart.ts:4' }).click()
    await page.locator('pre .focus').filter({ hasText: 'validate()' }).waitFor()
    await page.getByText('Return to architecture', { exact: true }).click()
    await btn('Close explorer').click()
    assert.equal(await map.getByLabel('Filter map nodes').inputValue(), 'serv')
    await btn('Explore module').click()
    await browse('app/services/')
    await browse('app/services/many.ts')
    await filter.fill('function')
    await btn('Next module nodes').click()
    await sym('f6').click()
    await back()
    assert.equal(await filter.inputValue(), 'function')
    await sym('f6').waitFor()
    await btn('Forward in module').click()
    await btn('Up one level').click()
    await btn('Root').click()
    await page.setViewportSize({ width: 360, height: 780 })
    await browse('py/')
    await browse('py/service.py')
    await sym('Queue').click()
    await sym('send').click()
    await sym('flush').waitFor()
    await width()
    await btn('Root').click()
    await browse('app/')
    await browse('app/services/')
    await browse('app/services/empty.ts')
    await map.getByText('No named definitions detected.').waitFor()
    await width()
    await clear()
    assert.equal(await page.locator('.module-explorer').count(), 0)
    console.log(
      channel,
      mode,
      'PASS folder scope, definitions, TS/Python methods, cross-file calls, imports, source evidence, navigation, mobile, partial coverage and lazy reads',
    )
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(remote, [])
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
} finally {
  await browser.close()
  server.close()
}
