import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const channel = process.env.BROWSER_CHANNEL || 'chrome'
const { server, url } = await preview()
const dir = '../../scratch/phase16/'
const zip = (files) =>
  Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, text]) => ['checkout/' + name, Buffer.from(text)]),
      ),
    ),
  )
const demo = {
  'app/routes.ts':
    "import express from 'express'\nimport { checkout } from '../service/orders'\nconst app=express()\napp.post('/orders',createOrder)\nfunction createOrder(){\n return checkout()\n}",
  'service/orders.ts':
    "import { total as calculate } from '../lib/prices'\nexport function checkout(){\n return calculate()\n}",
  'lib/prices.ts': 'export function total(){return 42}',
  'web/cart.ts': "import { total } from '../lib/prices'\nfunction display(){ return total() }",
  'tests/orders.ts':
    "import { checkout } from '../service/orders'\nfunction testOrder(){return checkout()}",
  'spare/other.ts': 'function total(){return 0}',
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
  const panel = p.getByRole('region', { name: 'Change impact', exact: true })

  const button = (name) => panel.getByRole('button', { name, exact: true })
  const search = panel.getByLabel('Search impact targets')

  const load = async (files) => {
    await p
      .locator('input[accept=".zip"]')
      .setInputFiles({ name: 'impact.zip', mimeType: 'application/zip', buffer: zip(files) })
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
    await writeFile(dir + 'impact-demo.zip', zip(demo))
  }
  const pick = async (q) => {
    await search.fill(q)
    await panel.locator('.symbol-index > button').first().click()
  }
  const summary = () => panel.locator('.impact-summary').innerText()
  const row = (name) => panel.locator('.impact-row').filter({ hasText: name })
  const chain = () => panel.locator('.impact-step')
  await load(demo)
  const dash = p.locator('.impact-screen')
  const nav = async (name) => {
    const menu = p.getByRole('button', { name: 'Dashboard navigation' })
    if (await menu.isVisible()) await menu.click()
    await p.locator('.studio-side').getByRole('button', { name, exact: true }).click()
  }
  const press = (name) => dash.getByRole('button', { name, exact: true }).click()
  await nav('Change impact')
  await press('Choose change target')
  await press('Symbols')
  await dash.locator('.api-rows button').filter({ hasText: 'lib/prices.ts' }).click()
  assert.match(await dash.innerText(), /2 direct.*3 indirect.*1 test/s)
  assert.equal(await dash.locator('.walk-node').count(), 6)
  assert.equal(await dash.locator('.impact-chain button').count(), 4)
  for (const [width, height] of [
    [1716, 916],
    [1366, 768],
    [1024, 640],
    [390, 844],
    [320, 568],
  ]) {
    await p.setViewportSize({ width, height })
    if (width < 800) await press('Map')
    await p.mouse.move(0, 0)
    await p.waitForTimeout(500)
    if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + 'map' + width + '.png' })
    assert.ok(
      await dash.evaluate(
        (e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1,
      ),
      'overflow ' + width,
    )
    if (width < 800) await press('Details')
    await dash.locator('.api-details').waitFor()
  }
  await p.setViewportSize({ width: 1340, height: 995 })
  const stack = dash.locator('.impact-stack')
  const transform = () => stack.evaluate(e => getComputedStyle(e).transform)
  const before = await transform()
  const rect = await stack.boundingBox()
  await p.mouse.move(rect.x,rect.y)
  await p.mouse.down()
  await p.mouse.move(rect.x+60,rect.y+5,{steps:5})
  await p.mouse.up()
  assert.notEqual(await transform(),before)
  await press('Reset view')
  assert.equal(await transform(),before)
  await dash.locator('.ri-path summary').click()
  await press('Reset trace')
  assert.equal(await dash.locator('.walk-player button:is([aria-label=Play],[aria-label=Pause],[aria-label=Resume])').count(),0)
  const pulse=dash.locator('.walk-lines .spark').first()
  await pulse.waitFor({state:'attached'})
  assert.ok(await pulse.evaluate(el=>el.getAnimations().some(a=>a.playState==='running'&&a.effect.getTiming().iterations===Infinity)))

  await press('Next step')
  await press('Choose change target')
  await press('Developer mode')
  assert.match(await dash.locator('.ri-why').innerText(), /service\/orders.ts:3/)
  await dash.locator('.ri-code').filter({hasText:'calculate'}).waitFor()
  await dash.getByRole('checkbox').first().check()
  await press('Open source')
  await p.locator('pre .focus').filter({ hasText: 'calculate' }).waitFor()
  await p.getByText('Return to change impact', { exact: true }).click()
  await press('Next step')
  await press('Next step')
  await dash.getByText('4 of 4', { exact: true }).waitFor()
  await press('Zoom in')
  await press('Reset view')
  await press('Choose change target')
  await press('Focus')
  assert.equal(await dash.locator('.walk-node').count(), 4)
  await press('Choose change target')
  await press('List')
  await dash.locator('.schema-list button').filter({ hasText: 'display' }).click()
  await press('Choose change target')
  await press('Graph')
  await dash.locator('.impact-test').click()
  assert.match(await dash.locator('.ri-why').innerText(), /testOrder/)
  await dash.locator('.walk-node').filter({ hasText: 'POST /orders' }).click()
  await press('View workflow')
  await p
    .locator('.trace-screen .api-rows button[aria-pressed=true]')
    .filter({ hasText: '/orders' })
    .waitFor()
  await nav('Change impact')
  await press('Choose change target')
  await press('Files')
  await dash.getByRole('searchbox').fill('lib/prices')
  assert.match(await dash.innerText(), /2 direct.*2 indirect/s)
  await dash.getByRole('searchbox').fill('absent')
  assert.match(await dash.innerText(), /No matching targets/)
  await nav('Architecture')
  await pick('app/routes.ts')
  assert.match(await panel.innerText(), /No dependents found/)
  await pick('lib/prices.ts')
  await search.fill('')
  assert.match(await summary(), /2 direct.*2 indirect/s)
  await button('2 direct').click()
  assert.equal(await panel.locator('.impact-row').count(), 2)
  assert.equal(await row('app/routes.ts').count(), 0)
  await button('2 indirect').click()
  assert.equal(await row('app/routes.ts').count(), 1)
  await button('All 4').click()
  assert.equal(await panel.locator('.impact-row').count(), 4)
  await row('app/routes.ts').click()
  assert.equal(await chain().count(), 2)
  await shot('imports')
  assert.match(await panel.innerText(), /1 unresolved import\./)
  await button('Source · app/routes.ts:2').press('Enter')
  assert.match(await p.locator('pre .focus').innerText(), /checkout/)
  await p.getByText('Return to impact', { exact: true }).click()
  assert.equal(await chain().count(), 2)
  await panel.getByLabel('Impact depth').selectOption('1')
  assert.match(await summary(), /2 direct.*0 indirect/s)
  assert.match(await panel.innerText(), /More dependents beyond/)
  await panel.getByLabel('Impact depth').selectOption('3')
  await button('Symbols').click()
  await pick('lib/prices')
  await search.fill('')
  assert.match(await summary(), /2 direct.*3 indirect/s)
  await row('POST /orders').click()
  assert.equal(await p.locator('.workflow').count(), 1)
  assert.equal(await panel.count(), 1)
  assert.equal(await chain().count(), 3)
  await shot('callers')
  await button('Source · service/orders.ts:3').click()
  assert.match(await p.locator('pre .focus').innerText(), /calculate/)
  await p.getByText('Return to impact', { exact: true }).click()
  await pick('spare/other')
  assert.match(await panel.innerText(), /No dependents found/)
  await search.fill('missing')
  assert.match(await panel.innerText(), /No matching targets/)
  const architecture = p.locator('.architecture')
  await architecture.locator('[data-node="lib/"]').click()
  await architecture.getByRole('button', { name: 'Check change impact' }).click()
  assert.match(await panel.innerText(), /MODULE/)
  assert.match(await summary(), /2 direct.*2 indirect/s)
  await p.getByLabel('Search symbols').fill('lib/prices')
  await p.getByRole('button', { name: 'Check symbol impact' }).click()
  assert.match(await summary(), /2 direct.*3 indirect/s)
  await p.getByRole('button', { name: 'Trace workflow', exact: true }).click()
  await p.getByRole('button', { name: 'Check step impact' }).click()
  assert.equal(await panel.locator('h4').innerText(), 'total')
  await p.setViewportSize({ width: 360, height: 840 })
  await row('POST /orders').click()
  assert.equal(await p.locator('.workflow').count(), 1)
  assert.equal(await panel.count(), 1)
  await shot('mobile')
  await button('Source · app/routes.ts:4').click()
  assert.match(await p.locator('pre .focus').innerText(), /post/)
  await clear()
  await load({
    'a.ts': "import { b } from './b'\nexport function a(){return b()}",
    'b.ts': "import { a } from './a'\nexport function b(){return a()}",
    'bad.py': Buffer.from([0, 1]),
  })
  assert.match(await panel.innerText(), /Partial coverage/)
  assert.match(await summary(), /1 direct.*0 indirect/s)
  await button('Symbols').click()
  await pick('a.ts')
  assert.match(await summary(), /1 direct.*0 indirect/s)
  await clear()
  await load({
    'zero.ts': 'export function zero(){}',
    ...Object.fromEntries(
      Array.from({ length: 9 }, (_, i) => [
        'use' + i + '.ts',
        "import {zero} from './zero'\nfunction use(){zero()}",
      ]),
    ),
  })
  await button('Next impact targets').click()
  await pick('zero.ts')
  assert.match(await summary(), /9 direct/)
  await button('Next impact results').click()
  assert.equal(await panel.locator('.impact-row').count(), 4)
  await clear()
  await p.setViewportSize({ width: 1280, height: 820 })
  await load({
    'deep.ts': Array.from(
      { length: 7 },
      (_, i) => 'function step' + i + '(){' + (i ? 'step' + (i - 1) + '()' : '') + '}',
    ).join('\n'),
  })
  await button('Symbols').click()
  await pick('step0')
  await panel.getByLabel('Impact depth').selectOption('5')
  assert.match(await summary(), /1 direct.*4 indirect/s)
  assert.match(await panel.innerText(), /Explore all levels/)
  await row('step5').click()
  assert.equal(await chain().count(), 5)
  await button('Explore all levels').click()
  assert.match(await summary(), /1 direct.*5 indirect/s)
  await clear()
  await load({
    'wide.ts':
      'function base(){}\n' +
      Array.from({ length: 255 }, (_, i) => 'function consumer' + i + '(){base()}').join('\n'),
  })
  await button('Symbols').click()
  await pick('base')
  await nav('Change impact')
  await press('Choose change target')
  await press('Symbols')
  await press('Choose change target')
  assert.match(await dash.innerText(), /255 direct/)
  await press('Next dependents')
  await press('Previous dependents')
  await nav('Architecture')
  assert.match(await panel.innerText(), /255 direct/)
  await clear()
  await load({ 'unrelated.ts': 'const x=1' })
  assert.match(await panel.innerText(), /No dependents found/)
  await button('Symbols').click()
  assert.match(await panel.innerText(), /No matching targets/)
  await clear()
  await p.locator('input[webkitdirectory]').setInputFiles('../src/browser/impact')
  await panel.waitFor()
  await nav('Change impact')
  await press('Choose change target')
  await press('Files')
  await dash.getByRole('searchbox').fill('model.ts')
  assert.match(await dash.innerText(), /3 direct/)
  await press('Choose change target')
  await press('Next dependents')
  await press('Choose change target')
  await press('Impact evidence')
  assert.match(await summary(), /3 direct/)
  await clear()
  assert.deepEqual(errors, [])
  console.log(
    channel,
    'PASS imports, callers, routes, depth, architecture module, symbol and workflow shortcuts, source return, paging, narrow screen, cycles, partial, empty, clear, expandable depth and wide graphs, network isolation',
  )
} catch (err) {
  console.error(err)
  throw err
} finally {
  await b?.close()
  server.close()
}
