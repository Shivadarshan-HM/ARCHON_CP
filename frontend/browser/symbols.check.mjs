import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const channel = process.env.BROWSER_CHANNEL || 'chrome'
const { server, url } = await preview()
const dir = '../../scratch/phase14/'
const zip = (files) =>
  Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, text]) => ['checkout/' + name, Buffer.from(text)]),
      ),
    ),
  )
const demo = {
  'app/checkout.ts':
    "import { total as calculate } from '../lib/prices'\nexport function checkout(items: number[], region = 'DEMO_DEFAULT') {\n  const cost = calculate(items)\n  return receipt(cost)\n}\nfunction receipt(cost: number) { return String(cost) }",
  'lib/prices.ts':
    'export function total(items: number[]) {\n  return subtotal(items)\n}\nconst subtotal = (items: number[]) => items.reduce((a,b)=>a+b,0)',
  'service/cart.py':
    'class Cart:\n    def submit(self, cart):\n        return self.validate(cart)\n    def validate(self, cart):\n        return bool(cart)\n',
  'web/view.tsx':
    'interface Props { id:string }\nexport const View = (props:Props) => <span>{props.id}</span>',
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
  const panel = p.getByRole('region', { name: 'Code symbols', exact: true })
  const map = p.locator('.architecture')
  const button = (name) => panel.getByRole('button', { name, exact: true })
  const search = panel.getByLabel('Search symbols')
  const kind = panel.getByLabel('Symbol kind')
  const load = async (files) => {
    await p
      .locator('input[accept=".zip"]')
      .setInputFiles({ name: 'checkout.zip', mimeType: 'application/zip', buffer: zip(files) })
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
    await writeFile(dir + 'symbols-demo.zip', zip(demo))
  }
  await load(demo)
  const screen = p.locator('.symbols-screen')
  const press = (name) => screen.getByRole('button', { name, exact: true }).click()
  const nav = (name) => p.locator('.studio-side').getByText(name, { exact: true }).click()
  const pick = (name) =>
    screen.locator('.api-rows button').filter({ hasText: name }).first().click()
  await nav('Code symbols')
  await press('Symbol details')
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
    await p.waitForTimeout(850)
    if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + 'symbols' + width + '.png' })
    assert.ok(
      await screen.evaluate(
        (e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1,
      ),
      String(width),
    )
    if (width < 800) {
      await press('Details')
      await screen.locator('.api-path').waitFor()
    }
  }
  await p.setViewportSize({ width: 1340, height: 995 })
  assert.doesNotMatch(await screen.innerText(), /DEMO_DEFAULT/)
  assert.match(await screen.locator('.api-details').innerText(), /calculate.*total/)
  const model = screen.locator('.api-object')
  const bounds = await model.boundingBox()
  await p.mouse.move(bounds.x + 10, bounds.y + 10)
  await p.mouse.down()
  await p.mouse.move(bounds.x + 50, bounds.y + 20)
  await p.mouse.up()
  assert.match(await model.locator('.usage-emblem').getAttribute('style'), /40deg/)
  await press('Zoom in')
  await press('Reset map')
  await model.press('ArrowRight')
  assert.match(await model.locator('.usage-emblem').getAttribute('style'), /15deg/)
  await press('Close symbol details')
  await press('Show symbol details')
  await screen.locator('.usage-site').filter({ hasText: 'calculate' }).click()
  await press('Open source')
  await p.locator('pre .focus').filter({ hasText: 'calculate' }).waitFor()
  await p.getByText('Return to code symbols', { exact: true }).click()
  await screen.locator('.schema-targets button').filter({ hasText: 'total' }).click()
  await press('Callers')
  assert.match(await screen.locator('.schema-targets').innerText(), /checkout/)
  await press('Previous symbol')
  await press('List')
  await screen.locator('.schema-list button').filter({ hasText: 'receipt' }).click()
  assert.match(await screen.locator('.schema-list').innerText(), /Unresolved/)
  await press('Graph')
  await press('Classes')
  assert.match(await screen.locator('.schema-targets').innerText(), /submit/)
  await press('Methods')
  await pick('submit')
  assert.match(await screen.locator('.schema-targets').innerText(), /Cart.validate/)
  await press('Interfaces')
  assert.match(await screen.locator('.api-path').innerText(), /Props/)
  await screen.getByLabel('Search symbols or files').fill('absent')
  assert.match(await screen.innerText(), /No matching symbols/)
  await nav('Architecture')
  const report = await p.evaluate(() => window.report)
  assert.doesNotMatch(JSON.stringify(report), /DEMO_DEFAULT/)
  await shot('calls')
  assert.match(await panel.innerText(), /Named import candidate/)
  assert.match(await panel.locator('.symbol-params').innerText(), /region/)
  await button('app/checkout.ts:3').press('Enter')
  assert.match(await p.locator('pre .focus').innerText(), /calculate/)
  await p.getByText('Return to symbols', { exact: true }).click()
  await button('Explore total').click()
  await button('Callers 1').click()
  await shot('callers')
  await button('Back to checkout').click()
  await button('Explore receipt').click()
  assert.match(await panel.innerText(), /Unresolved/)
  await kind.selectOption('interface')
  assert.match(await panel.locator('h4').innerText(), /Props/)
  await search.fill('cart.submit')
  await button('Explore Cart.validate').click()
  await button('Parent · Cart').click()
  assert.equal(await panel.locator('.symbol-child').count(), 2)
  await shot('members')
  await search.fill('absent')
  assert.equal(await panel.locator('h4').count(), 0)
  await map.locator('[data-node="app/"]').click()
  await map.getByRole('button', { name: /Explore symbols/ }).click()
  assert.equal(await panel.locator('.symbol-index>button').count(), 2)
  await button('Explore total').click()
  assert.match(await panel.innerText(), /Outside list filters/)
  await button('Back to checkout').click()
  await map.locator('[data-node="app/checkout.ts"]').click()
  await map.getByRole('button', { name: /Explore symbols/ }).click()
  await p.setViewportSize({ width: 375, height: 1100 })
  const selected = panel.locator('.symbol-index>button').first()
  await selected.press('Enter')
  await panel.locator('.evidence-back:focus').waitFor()
  await button('Back to results').click()
  assert.ok(await selected.evaluate((el) => el === document.activeElement))
  await shot('mobile')
  await button('All symbol sources ×').click()
  await clear()
  await load({
    'lib.js':
      "class Box { run(){ return this.save() } save(){return 1} }\nfunction work(){return work()}\nfunction shadow(work){return work()}\nfunction outer(){const inner=()=>save(); return 1}\nfunction save(){return 2}\nfunction local(){const work=alias;return work()}\nfunction defaults(x=work()){return x}\nfunction demo(){const s='fake()'; /* nope() */ return 1}",
  })
  await search.fill('box.run')
  await button('Explore Box.save').click()
  await search.fill('work')
  assert.match(await panel.innerText(), /Possible recursion/)
  await search.fill('shadow')
  assert.match(await panel.innerText(), /Unresolved/)
  await search.fill('outer')
  await button('Calls 0').click()
  await search.fill('local')
  assert.match(await panel.innerText(), /Unresolved/)
  await search.fill('defaults')
  await button('Calls 0').click()
  await search.fill('demo')
  await button('Calls 0').click()
  await search.fill('')
  await button('Next symbols').click()
  await clear()
  await load({ 'x.ts': 'const msg = 4' })
  assert.match(await panel.innerText(), /No supported named/)
  await clear()
  await load({
    'bad.py': Buffer.from([0, 1]),
    'a.py': 'def dispatch(x):\n    return one(x)+two(x)+three(x)+four(x)+five(x)',
  })
  assert.match(await panel.innerText(), /Partial coverage/)
  await button('Next symbol links').click()
  assert.equal(await panel.locator('.symbol-edge').count(), 1)
  await p.setViewportSize({ width: 1440, height: 820 })
  await nav('Code symbols')
  await press('Symbol details')
  await press('Next connections')
  assert.equal(await screen.locator('.schema-targets button').count(), 2)
  await press('Next connections')
  assert.equal(await screen.locator('.schema-targets button').count(), 1)
  await clear()
  await p.locator('input[webkitdirectory]').setInputFiles('../src/browser/symbols')
  await panel.waitFor()
  await nav('Code symbols')
  await press('Symbol details')
  await screen.getByLabel('Search symbols or files').fill('findSymbols')
  await pick('findSymbols')
  assert.match(await screen.locator('.api-details').innerText(), /model.ts/)
  await press('Open source')
  await p.locator('pre .focus').filter({ hasText: 'findSymbols' }).waitFor()
  await p.getByText('Return to code symbols', { exact: true }).click()
  await screen.getByLabel('Search symbols or files').fill('')
  await screen.locator('.api-rows').getByText('SymbolsDashboard',{exact:true}).click()
  await p.mouse.move(2, 2)
  await p.waitForTimeout(900)
  if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + 'symbols-real.png' })
  await clear()
  assert.deepEqual(errors, [])
  console.log(
    channel,
    'PASS definitions, members, imports, callers, navigation, shadowing, recursion, empty/partial, pagination, privacy and narrow layout',
  )
} finally {
  await b?.close()
  server.close()
}
