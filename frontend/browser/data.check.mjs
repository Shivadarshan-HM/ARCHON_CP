import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const channel = process.env.BROWSER_CHANNEL || 'chrome'
const { server, url } = await preview()
const dir = '../../scratch/phase13/'
const zip = (files) =>
  Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, text]) => ['store/' + name, Buffer.from(text)]),
      ),
    ),
  )
const legacy =
  'from sqlalchemy import Column, Integer, ForeignKey, String\nfrom sqlalchemy.orm import declarative_base\nBase = declarative_base()\n'
const demo = {
  'accounts/user.py':
    legacy +
    "class User(Base):\n    __tablename__ = 'users'\n    id = Column(Integer, primary_key=True)\n    display_name = Column(String(80))",
  'shop/models.py':
    "from sqlalchemy import ForeignKey as FK, Integer, String, DateTime\nfrom sqlalchemy.orm import DeclarativeBase, mapped_column as field, Mapped\nclass Base(DeclarativeBase):\n    pass\nclass Order(Base):\n    __tablename__ = 'orders'\n    id: Mapped[int] = field(Integer, primary_key=True)\n    owner: Mapped[int] = field('user_id', Integer,\n        FK('users.id'))\n    status = field(String(40), default='DEMO_DEFAULT')\n    created_at = field(DateTime)\nclass Item(Base):\n    __tablename__ = 'order_items'\n    id = field(Integer, primary_key=True)\n    order_id = field(Integer, FK('orders.id'))\n    product_id = field(Integer, FK('products.id'))",
}
let b
try {
  b = await chromium.launch({ channel })
  const p = await b.newPage({ viewport: { width: 1340, height: 950 } })
  p.setDefaultTimeout(25000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.context().on('request', (r) => {
    if (new URL(r.url()).origin !== new URL(url).origin) errors.push(r.url())
  })
  await p.addInitScript(() => {
    const Native = window.Worker
    window.Worker = class extends Native {
      constructor(...args) {
        super(...args)
        this.addEventListener('message', ({ data }) => {
          if (data.result?.index) window.report = data.result
        })
      }
    }
  })
  await p.goto(url)
  const panel = p.getByRole('region', { name: 'Data models', exact: true })
  const map = p.locator('.architecture')
  const button = (name) => panel.getByRole('button', { name, exact: true })
  const search = panel.getByLabel('Search data models')
  const load = async (files) => {
    await p
      .locator('input[accept=".zip"]')
      .setInputFiles({ name: 'store.zip', mimeType: 'application/zip', buffer: zip(files) })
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
    await writeFile(dir + 'models-demo.zip', zip(demo))
  }
  await load(demo)
  const screen = p.locator('.schema-screen')
  const press = (name) => screen.getByRole('button', { name, exact: true }).click()
  const nav = (name) => p.locator('.studio-side').getByText(name, { exact: true }).click()
  await nav('Data models')
  await p.locator('.dm-screen').getByRole('button',{name:'Schema explorer',exact:true}).click()
  await screen.locator('.schema-cylinder').waitFor({ state: 'attached' })
  assert.equal(await screen.locator('.schema-field').count(), 4)
  assert.match(await screen.locator('.api-details').innerText(), /SQLAlchemy/)
  assert.equal(await screen.locator('.schema-targets button').count(), 2)
  assert.match(await screen.locator('.schema-issues').innerText(), /products.id/)
  for (const [width, height] of [
    [1716, 916],
    [1366, 768],
    [1024, 640],
    [390, 844],
    [320, 568],
  ]) {
    await p.setViewportSize({ width, height })
    if (width < 800) await press('Map')
    await p.mouse.move(2, 2)
    await p.waitForTimeout(800)
    if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + 'schema' + width + '.png' })
    assert.ok(
      await screen.evaluate(
        (e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1,
      ),
      String(width),
    )
    if (width < 800) {
      await press('Details')
      await screen.locator('.schema-field').first().waitFor()
    }
  }
  await p.setViewportSize({ width: 1340, height: 950 })
  const model = screen.locator('.api-object')
  const bounds = await model.boundingBox()
  await p.mouse.move(bounds.x + 20, bounds.y + 20)
  await p.mouse.down()
  await p.mouse.move(bounds.x + 55, bounds.y + 30)
  await p.mouse.up()
  assert.match(await model.locator('div').getAttribute('style'), /80deg/)
  await press('Reset map')
  await press('Zoom in')
  await screen.locator('.api-object').press('ArrowRight')
  assert.match(await screen.locator('.api-object div').getAttribute('style'), /60deg/)
  await press('Reset map')
  await press('Close table details')
  await press('Show table details')
  await press('Keys only')
  assert.equal(await screen.locator('.schema-field').count(), 2)
  await screen.locator('.schema-field').filter({ hasText: 'user_id' }).click()
  await press('Open source')
  await p.locator('pre .focus').filter({ hasText: 'user_id' }).waitFor()
  await p.getByText('Return to data models', { exact: true }).click()
  await screen.locator('.schema-targets button').filter({ hasText: 'users' }).click()
  assert.match(await screen.locator('.api-path').innerText(), /users/)
  await press('List')
  await screen.locator('.schema-list button').first().click()
  assert.match(await screen.locator('.api-path').innerText(), /orders/)
  await press('Graph')
  await press('Unresolved')
  assert.equal(await screen.locator('.api-rows>button').count(), 1)
  await press('Linked')
  assert.equal(await screen.locator('.api-rows>button').count(), 3)
  await screen.getByLabel('Search tables, fields or files').fill('display_name')
  assert.match(await screen.locator('.api-path').innerText(), /users/)
  await nav('Architecture')
  const report = await p.evaluate(() => window.report)
  assert.doesNotMatch(JSON.stringify(report), /DEMO_DEFAULT/)
  assert.match(await panel.innerText(), /3 tables · 2 matched · 1 unresolved/)
  await panel.locator('.data-index>button').filter({ hasText: 'orders' }).first().click()
  await shot('orders')
  assert.equal(await panel.locator('.data-column').count(), 4)
  const keys = panel.getByLabel('Keys only')
  await keys.check()
  assert.equal(await panel.locator('.data-column').count(), 2)
  await keys.uncheck()
  assert.equal(await panel.locator('.data-column').count(), 4)
  assert.match(await panel.locator('.data-column').first().innerText(), /PK/)
  await button('shop/models.py:9').press('Enter')
  assert.match(await p.locator('pre .focus').innerText(), /FK\('users.id'\)/)
  await p.getByText('Return to data models', { exact: true }).click()
  await button('Explore users').click()
  assert.equal(await panel.locator('h4').innerText(), 'users')
  await button('Back to orders').click()
  await button('Explore order_items').click()
  assert.match(await panel.innerText(), /Table not detected/)
  await shot('unresolved')
  await map.locator('[data-node="shop/"]').click()
  await map.getByRole('button', { name: /Explore data models/ }).click()
  assert.equal(await panel.locator('.data-index>button').count(), 2)
  await search.fill('USER_ID')
  assert.equal(await panel.locator('.data-index>button').count(), 1)
  await button('Explore users').click()
  assert.match(await panel.innerText(), /outside current list/)
  await button('Back to orders').click()
  await search.fill('missing')
  assert.equal(await panel.locator('h4').count(), 0)
  await button('All model sources ×').click()
  await p.setViewportSize({ width: 375, height: 1100 })
  const selected = panel.locator('.data-index>button').filter({ hasText: 'orders' }).first()
  await selected.press('Enter')
  await panel.locator('.evidence-back:focus').waitFor()
  await button('Back to results').click()
  assert.ok(await selected.evaluate((el) => el === document.activeElement))
  await shot('mobile')
  await clear()
  const fixtures = JSON.parse(await readFile('../../tests/phase0/cases.json', 'utf8'))
  await load(fixtures.database.files)
  await button('models.py:10').click()
  assert.match(await p.locator('pre .focus').innerText(), /ForeignKey\('users.id'\)/)
  await clear()
  await load({ ...demo, 'other/user.py': demo['accounts/user.py'] })
  await p.setViewportSize({ width: 1366, height: 768 })
  await nav('Data models')
  await p.locator('.dm-screen').getByRole('button',{name:'Schema explorer',exact:true}).click()
  await screen.getByLabel('Search tables, fields or files').fill('orders')
  await press('List')
  assert.match(await screen.locator('.schema-list').innerText(), /Ambiguous table/)
  await nav('Architecture')
  await search.fill('orders')
  assert.match(await panel.innerText(), /Ambiguous table/)
  assert.equal(await button('Explore users').count(), 0)
  await clear()
  await load({
    'fake.py':
      "class Base: pass\nclass Fake(Base):\n    __tablename__='wrong'\n    id=Column(int)\n",
  })
  assert.match(await panel.innerText(), /No supported/)
  await clear()
  await load({
    'columns.py':
      legacy +
      "class Product(Base):\n    __tablename__='products'\n    attr=Column(name='product_code',type_=Integer,primary_key=True)\n    hidden=Column(name=unknown)\nclass Base: pass\nclass Fake(Base):\n    __tablename__='pretend'",
  })
  assert.equal(await panel.locator('.data-index>button').count(), 1)
  assert.equal(await panel.locator('.data-column').count(), 1)
  assert.match(await panel.locator('.data-column').innerText(), /product_code[\s\S]*Integer/)
  await panel.locator('.data-column').click()
  assert.match(await p.locator('pre .focus').innerText(), /attr=Column/)
  await clear()
  const fields = Array.from({ length: 205 }, (_, i) => '    field' + i + ' = Column(Integer)').join(
    '\n',
  )
  const extra = Array.from(
    { length: 8 },
    (_, i) =>
      'class X' +
      i +
      "(Base):\n    __tablename__='x" +
      i +
      "'\n    id=Column(Integer,ForeignKey('accounts.id'))",
  ).join('\n')
  await load({
    'models.py':
      legacy +
      "class Account(Base):\n    __tablename__='accounts'\n    id=Column(Integer,primary_key=True)\n    parent=Column(Integer,ForeignKey('accounts.id'))\n    other=Column(Integer,ForeignKey(dynamic))\n" +
      fields +
      '\n' +
      extra,
  })
  assert.doesNotMatch(await panel.innerText(), /Partial model coverage/)
  assert.match(await panel.innerText(), /208 columns/)
  assert.match(await panel.innerText(), /Self-reference/)
  assert.match(await panel.innerText(), /Dynamic or unsupported target/)
  await nav('Data models')
  await p.locator('.dm-screen').getByRole('button',{name:'Schema explorer',exact:true}).click()
  await press('Next fields')
  await press('Next links')
  assert.match(await screen.locator('.api-details').innerText(), /208/)
  await nav('Architecture')
  await button('Next columns').click()
  await button('Next relationships').click()
  await button('Next tables').click()
  assert.equal(await panel.locator('.data-index>button').count(), 2)
  await clear()
  await load({ 'schema.sql': 'CREATE TABLE records (\n id INTEGER PRIMARY KEY,\n name TEXT\n);' })
  await nav('Data models')
  await p.locator('.dm-screen').getByRole('button',{name:'Schema explorer',exact:true}).click()
  assert.match(await screen.locator('.api-details').innerText(), /SQL/)
  await screen.getByLabel('Search tables, fields or files').fill('absent')
  assert.match(await screen.innerText(), /No matching tables/)
  await clear()
  assert.deepEqual(errors, [])
  console.log(
    channel,
    'PASS SQLAlchemy, Phase 0 source jump, mapped columns, FK links, filters, scopes, ambiguity, mobile, self, unknown, wide tables, session and isolation',
  )
} finally {
  await b?.close()
  server.close()
}
