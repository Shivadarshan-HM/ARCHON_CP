import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const channel = process.env.BROWSER_CHANNEL || 'chrome'
const { server, url } = await preview()
const dir = '../../scratch/phase18/'
const zip = (files) =>
  Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, text]) => ['checkout/' + name, Buffer.from(text)]),
      ),
    ),
  )
const demo = {
  'api/routes.ts':
    "import express from 'express'\nimport { price } from '../lib/prices'\nconst app=express()\napp.post('/orders',createOrder)\nexport function createOrder(){\n const key=process.env.ORDER_KEY??'PRIVATE_DEFAULT'\n return price()\n}\napp.get('/history',history)\nfunction history(){return 0}",
  'api/package.json': '{"dependencies":{"express":"4.0.0"},"scripts":{"test":"PRIVATE_COMMAND"}}',
  'api/README.md': 'PRIVATE_README',
  'lib/prices.ts': 'export function price(){return 42}',
  'tests/orders.test.ts':
    "import {createOrder} from '../api/routes'\nfunction example(){return createOrder()}",
  'web/view.ts': "export function display(){return fetch('/orders')}",
  'service/health.py':
    "from fastapi import FastAPI\napp=FastAPI()\n@app.get('/health')\ndef health(): return True",
  'db/models.py':
    "from sqlalchemy.orm import DeclarativeBase, mapped_column\nfrom sqlalchemy import Integer\nclass Base(DeclarativeBase): pass\nclass Order(Base):\n    __tablename__='orders'\n    id=mapped_column(Integer,primary_key=True)",
  '.github/CONTRIBUTING.md': 'PRIVATE_POLICY',
  'README.md': 'setup',
  '.env': 'PRIVATE_VALUE',
}
let b
try {
  b = await chromium.launch({ channel })
  const p = await b.newPage({ viewport: { width: 1340, height: 995 } })
  p.setDefaultTimeout(25000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.context().on('request', (r) => {
    if (new URL(r.url()).origin !== new URL(url).origin) errors.push(r.url())
  })
  await p.goto(url)
  const panel = p.getByRole('region', { name: 'Contributor guide', exact: true })

  const button = (name) => panel.getByRole('button', { name, exact: true })
  const search = panel.getByLabel('Search guide files')

  const load = async (files) => {
    await p
      .locator('input[accept=".zip"]')
      .setInputFiles({ name: 'guide.zip', mimeType: 'application/zip', buffer: zip(files) })
    await panel.waitFor()
  }
  const clear = async () => {
    await p.getByText('Clear session').click()
    await panel.waitFor({ state: 'detached' })
  }
  const shot = async (name) => {
    await panel.evaluate((e) => e.scrollIntoView())
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name)
    if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + name + '.png' })
  }

  if (process.env.ARCHON_CAPTURE) {
    await mkdir(dir, { recursive: true })
    await writeFile(dir + 'guide-demo.zip', zip(demo))
  }
  const pick = async (q) => {
    await search.fill(q)
    await panel.locator('.symbol-index > button').first().click()
  }
  const top = async () => {
    await p.getByRole('button', { name: 'Contributor guide', exact: true }).click()
    await p.getByRole('button', { name: 'ARCHON Recommendations', exact: true }).click()
    await p.getByRole('button', { name: /Detailed recommendations/ }).click()
  }
  const heading = () => panel.locator('h4').innerText()
  const testGuide = async () => {
    assert.equal(await heading(), 'api/routes.ts')
    assert.match(await panel.innerText(), /POST \/orders/)
    assert.doesNotMatch(await panel.innerText(), /PRIVATE_/)
    assert.equal(await panel.getByRole('checkbox').count(), 4)
  }
  await load(demo)
  await top()
  await testGuide()
  await shot('overview')
  await panel.getByRole('checkbox').first().press('Space')
  assert.match(await panel.innerText(), /1 of 4 reviewed/)
  await button('Collapse all').click()
  assert.equal(await panel.locator('.guide-content:visible').count(), 0)
  await button('Expand all').click()
  await button('2. Trace the behavior').press('Enter')
  assert.equal(await panel.locator('.guide-content:visible').count(), 3)
  await button('2. Trace the behavior').press('Enter')
  await button('Tests').click()
  assert.equal(await panel.locator('.symbol-index > button').count(), 1)
  await button('Routes').click()
  assert.match(await panel.locator('.symbol-index').innerText(), /GET \/history/)
  await button('All').click()
  assert.equal(await panel.locator('progress').getAttribute('value'), '1')
  await button('Locate .github/CONTRIBUTING.md').press('Enter')
  assert.match(await p.locator('.guide-location').innerText(), /CONTRIBUTING.md/)
  assert.ok(await p.locator('.guide-location').evaluate((n) => n === document.activeElement))
  await p.getByText('Back to contributor guide', { exact: true }).click()
  await button('Next guide resources').click()
  await button('Locate api/package.json').click()
  assert.match(await p.locator('.guide-location').innerText(), /package.json/)
  await top()
  await button('Inspect tests/orders.test.ts · L1').click()
  assert.match(await p.locator('pre .focus').innerText(), /createOrder/)
  await p.getByText('Return to guide', { exact: true }).click()
  await button('Inspect api/routes.ts · L4').click()
  assert.match(await p.locator('.filehead').innerText(), /api\/routes.ts/)
  await p.getByText('Return to guide', { exact: true }).click()
  await button('Trace createOrder').click()
  assert.match(await p.locator('.flow-body').innerText(), /Step 1 · createOrder/)
  await top()
  await button('Inspect file impact').click()
  assert.match(await p.locator('.impact-main').innerText(), /orders.test.ts/)
  await top()
  await button('Review environment reads').click()
  assert.match(await p.locator('.env-map').innerText(), /ORDER_KEY/)
  await top()
  await button('Review HTTP evidence').click()
  assert.match(await p.locator('.http').innerText(), /api\/routes.ts/)
  await top()
  await button('Browse definitions').click()
  assert.match(await p.locator('.symbol-map').innerText(), /api\/routes.ts/)
  assert.match(await panel.innerText(), /1 of 4 reviewed/)
  await button('Next guide files').click()
  await search.fill('absent')
  assert.match(await panel.innerText(), /No matching files/)
  await pick('/history')
  assert.match(await panel.innerText(), /GET \/history/)
  await button('Trace history').click()
  assert.match(await p.locator('.flow-body').innerText(), /Step 1 .*history/)
  await top()
  await pick('db/models')
  assert.match(await panel.innerText(), /0 of 4 reviewed/)
  await button('Review table evidence').click()
  assert.match(await p.locator('.data-map').innerText(), /orders/i)
  await top()
  await pick('/health')
  await button('Trace health').click()
  assert.match(await p.locator('.flow-body').innerText(), /Step 1 · health/)
  await top()
  await pick('web/view')
  assert.equal(await button('Review HTTP evidence').count(), 1)
  const architecture = p.locator('.architecture')
  await architecture.locator('[data-node="lib/"]').click()
  const scoped = architecture.getByRole('button', { name: 'Guide this selection' })
  await scoped.click()
  assert.equal(await heading(), 'lib/prices.ts')
  assert.equal(await panel.locator('.symbol-index > button').count(), 1)
  await shot('module')
  await architecture.locator('[data-node="lib/prices.ts"]').click()
  await scoped.click()
  assert.match(await panel.innerText(), /Guide scope · lib\/prices.ts/)
  await button('All guide files ×').click()
  await testGuide()
  await p.setViewportSize({ width: 360, height: 820 })
  const current = panel.locator('.symbol-index > button').first()
  await current.press('Enter')
  await panel.locator('.evidence-back:focus').waitFor()
  await button('Back to results').click()
  assert.ok(await current.evaluate(el => el === document.activeElement))
  await shot('mobile')
  await panel.getByRole('checkbox').first().click()
  await p.getByRole('button', { name: 'Export analysis', exact: true }).click()
  await p.locator('.xp-list').getByText('README.md').click()
  const readme = await p.locator('.xp-screen pre').innerText()
  assert.match(readme, /Contributor starting point/)
  assert.match(readme, /tests\/orders.test.ts:1/)
  assert.doesNotMatch(readme, /PRIVATE_|1 of 4 reviewed/)
  await p.getByRole('button',{name:'Portable session',exact:true}).click()
  const [saved] = await Promise.all([
    p.waitForEvent('download'),
    p.getByRole('button', { name: 'Save portable session' }).click(),
  ])
  const buffer = await readFile(await saved.path())
  await p.keyboard.press('Escape')
  await clear()
  await p
    .getByLabel('Open saved session')
    .setInputFiles({ name: 'guide.archon.json', mimeType: 'application/json', buffer })
  await panel.waitFor()
  await testGuide()
  assert.match(await panel.innerText(), /Only metadata/)
  assert.match(await panel.innerText(), /0 of 4 reviewed/)
  await button('Inspect tests/orders.test.ts · L1').click()
  assert.equal(await p.locator('pre').count(), 0)
  await clear()
  await load({ 'empty.ts': 'const x=3', 'bad.py': Buffer.from([0, 1]) })
  assert.match(await panel.innerText(), /Partial analysis/)
  assert.match(await panel.innerText(), /No direct imports/)
  assert.match(await panel.innerText(), /No conventional/)
  assert.equal(await button('Browse definitions').count(), 0)
  await clear()
  await load({ 'README.md': 'PRIVATE_README', 'CONTRIBUTING.md': 'PRIVATE_POLICY' })
  assert.match(await panel.innerText(), /No parsed sources/)
  assert.equal(await panel.getByRole('checkbox').count(), 1)
  await clear()
  await load({
    'app.js':
      "import express from 'express'\nconst app=express()\napp.get('/x',()=>42)\nfunction other(){}",
    ...Object.fromEntries(Array.from({ length: 45 }, (_, i) => ['a' + i + '.txt', 'x'])),
    'README.md': 'text',
    ...Object.fromEntries(
      Array.from({ length: 4 }, (_, i) => ['tests/t' + i + '.js', "import '../app'"]),
    ),
  })
  assert.match(await panel.innerText(), /Handler unknown/)
  assert.equal(await button('Trace other').count(), 0)
  await button('Next guide tests').click()
  assert.match(await panel.innerText(), /tests\/t[23]\.js/)
  await button('Locate README.md').click()
  assert.match(await p.locator('.guide-location').innerText(), /README.md/)
  await clear()
  assert.deepEqual(errors, [])
  console.log(
    channel,
    'PASS guide ranking, setup, scope, navigation, evidence, mobile, privacy, progress reset, Markdown, portable, missing and partial evidence, paging',
  )
} finally {
  await b?.close()
  server.close()
}
