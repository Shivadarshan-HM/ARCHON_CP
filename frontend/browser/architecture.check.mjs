import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
const channel = process.env.BROWSER_CHANNEL || 'chrome'
const { server, url } = await preview()
const spatial = process.argv.includes('--3d')
const dir = spatial ? '../../scratch/phase9/' : '../../scratch/phase8/'
const zip = (files) =>
  Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, text]) => ['storefront/' + name, Buffer.from(text)]),
      ),
    ),
  )
const demo = zip({
  'web/App.tsx':
    "import { format } from '../shared/format'\nimport { load } from './client'\nexport const label = () => format(load())",
  'web/client.ts': 'export const load = () => 5',
  'shared/format.ts': 'export const format = (x:number) => String(x)',
  'api/orders.ts': "import { format } from '../shared/format'\nexport const order = format(2)",
  'scripts/seed.ts': "import { order } from '../api/orders'\nexport const item = order",
  'README.md': '# Storefront',
})
let b
try {
  b = await chromium.launch({ channel })
  const p = await b.newPage({ viewport: { width: 1340, height: 920 } })
  p.setDefaultTimeout(12000)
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
    if (process.env.ARCHON_CAPTURE) await p.waitForTimeout(300)
    if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + name + '.png' })
  }
  if (process.env.ARCHON_CAPTURE) {
    await mkdir(dir, { recursive: true })
    await writeFile(dir + 'architecture-demo.zip', demo)
  }
  await load(demo)
  if (spatial) {
    const orbit = map.locator('.orbit-scene')
    await orbit.waitFor()
    const transform = () => node('web/').getAttribute('transform')
    const before = await transform()
    await button('Rotate right').click()
    assert.notEqual(await transform(), before)
    await button('Reset camera').click()
    assert.equal(await transform(), before)
    await orbit.press('ArrowUp')
    assert.notEqual(await transform(), before)
    await orbit.press('Home')
    assert.equal(await transform(), before)
    for (let i = 0; i < 3; i++) await button('Zoom in').click()
    assert.ok(await button('Zoom in').isDisabled())
    await button('Zoom out').click()
    await button('Reset camera').click()
    const box = await node('web/').boundingBox()
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await p.mouse.down()
    await p.mouse.move(box.x + box.width / 2 + 103, box.y + box.height / 2 - 25, { steps: 8 })
    await p.mouse.up()
    assert.notEqual(await transform(), before)
    await button('Reset camera').click()
    assert.equal(await transform(), before)
    await node('api/').hover()
    assert.equal(await map.locator('[data-direction][opacity="0.3"]').count(), 3)
    await p.mouse.move(0, 0)
    await filter.fill('web')
    await button('2D').click()
    assert.equal(await filter.inputValue(), 'web')
    assert.equal(await map.locator('[data-node]').count(), 1)
    await button('3D').click()
    assert.equal(await filter.inputValue(), 'web')
    await filter.fill('')
    await orbit.waitFor()
    console.log(
      channel,
      'orbit, keyboard tilt, zoom limits, reset, drag from node, focus and 2D parity passed',
    )
  } else await button('2D').click()
  await shot('overview')
  assert.equal(await map.locator('[data-direction=contains]').count(), 4)
  assert.equal(await map.locator('.map-proof>button').count(), 3)
  assert.ok(
    await map.evaluate(
      (e) =>
        e.getBoundingClientRect().top <
        document.querySelector('.stats').getBoundingClientRect().top,
    ),
  )
  await node('web/').press('Enter')
  await shot('folder')
  await node('web/App.tsx').press('Space')
  await shot('imports')
  assert.equal(await map.locator('[data-direction=out][marker-end]').count(), 2)
  await map.locator('.map-proof>button').nth(1).click()
  assert.match(await p.locator('pre .focus').innerText(), /client/)
  await node('shared/format.ts').click()
  assert.equal(await map.locator('[data-direction=in][marker-start]').count(), 2)
  await p.setViewportSize({ width: 375, height: 900 })
  if (spatial) await map.evaluate((e) => e.scrollIntoView())
  await shot('mobile')
  assert.equal(
    new Set(
      await map
        .locator('[data-direction=in]')
        .evaluateAll((paths) => paths.map((e) => e.getAttribute('d').split(' H')[0])),
    ).size,
    2,
  )
  await button('Back in architecture').click()
  await button('Up one level').click()
  await node('web/client.ts').waitFor()
  await button('Root').click()
  await map.locator('.map-proof>button').first().click()
  assert.match(await p.locator('pre .focus').innerText(), /format/)
  await clear()
  console.log(channel, 'overview, keyboard, directions, mobile, navigation and evidence passed')
  const many = {}
  for (let i = 0; i < 9; i++) many['lib' + i + '.ts'] = 'export const x' + i + '=' + i
  many['main.ts'] = Array.from(
    { length: 9 },
    (_, i) => 'import { x' + i + " } from './lib" + i + "'",
  ).join('\n')
  await load(zip(many))
  assert.equal(await button('2D').getAttribute('aria-pressed'), 'true')
  if (spatial) await button('3D').click()
  // The adaptive explorer uses four nodes on phones and six on tablets.
  assert.equal(await map.locator('[data-node]').count(), 4)
  await p.setViewportSize({ width: 680, height: 900 })
  await map.locator('[data-node]').nth(5).waitFor()
  assert.equal(await map.locator('[data-node]').count(), 6)
  await button('Next nodes').click()
  await node('main.ts').click()
  await button('Next citations').click()
  assert.match(await map.locator('.map-proof>button').first().innerText(), /main.ts:4/)
  await button('Previous citations').click()
  await filter.fill('absent')
  await map.getByText('No nodes match your filter.').waitFor()
  await filter.fill('lib8')
  await node('lib8.ts').click()
  await button('Back in architecture').click()
  assert.equal(await filter.inputValue(), 'lib8')
  await button('Back in architecture').click()
  await node('main.ts').waitFor()
  await button('Previous nodes').click()
  await node('lib0.ts').waitFor()
  await clear()
  await load(
    zip({ 'a.ts': "import './b'", 'b.ts': "import './a'", 'alone.ts': "import './missing'" }),
  )
  if (spatial) await button('3D').click()
  await node('a.ts').click()
  assert.equal(await map.locator('[data-direction=both][marker-end][marker-start]').count(), 1)
  await button('Structure').click()
  await node('alone.ts').click()
  assert.match(await map.innerText(), /No resolved imports/)
  await clear()
  await load(zip({ 'README.md': '# docs' }))
  assert.match(await map.innerText(), /Architecture unavailable/)
  assert.equal(await map.locator('[data-node]').count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    channel,
    'pagination, filter, history, cycles, missing links, empty state and isolation passed',
  )
} finally {
  await b?.close()
  server.close()
}
