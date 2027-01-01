import { readdir, readFile } from 'node:fs/promises'
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync, strToU8 } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'
const { server, url } = await preview()
const b = await chromium.launch({ channel: 'chrome' })
const p = await b.newPage({ viewport: { width: 1560, height: 880 } })
const errors = [],
  external = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('request', (r) => {
  if (r.url().startsWith('https:')) external.push(r.url())
})
const l = (s) => p.locator(s),
  btn = (name) => p.getByRole('button', { name, exact: true }).first(),
  click = async (name) => btn(name).click({ timeout: 6000 })
const shot = async (name) => {
  if (process.env.ARCHON_CAPTURE)
    await p.screenshot({ path: process.env.ARCHON_CAPTURE + '/' + name + '.png' })
}
async function geometry() {
  await p.waitForTimeout(180)
  const issues = await l('.net-scene').evaluate((svg) => {
    const box = svg.getBoundingClientRect()
    const nodes = [...svg.querySelectorAll('[data-node]')]
    const errors = []
    const rects = []
    for (const n of nodes) {
      const name = n.querySelector('.net-name text')
      if (!name?.textContent || name.getBoundingClientRect().height < 8)
        errors.push('missing label')
      const r = n.getBoundingClientRect()
      if (
        r.left < box.left - 1 ||
        r.top < box.top - 1 ||
        r.right > box.right + 1 ||
        r.bottom > box.bottom + 1
      )
        errors.push('clip ' + n.dataset.node)
      if (
        rects.some(
          (b) => r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top,
        )
      )
        errors.push('overlap ' + n.dataset.node)
      rects.push(r)
    }
    const labels = nodes.map((n) => n.querySelector('.net-name text')?.textContent)
    if (new Set(labels).size !== labels.length) errors.push('duplicate labels ' + labels.join(','))
    if (!nodes.length || !svg.querySelector('[aria-pressed=true]')) errors.push('missing selection')
    return errors
  })
  assert.deepEqual(issues, [])
}
async function rotate() {
  const r = await l('.net-scene').boundingBox()
  for (const [dx, dy] of [
    [0.43, 0.4],
    [-0.46, -0.45],
    [0.4, -0.4],
  ]) {
    await p.mouse.move(r.x + r.width * 0.5, r.y + r.height * 0.5)
    await p.mouse.down()
    await p.mouse.move(r.x + r.width * (0.5 + dx), r.y + r.height * (0.5 + dy), { steps: 5 })
    await p.mouse.up()
    await p.mouse.move(1, 1)
    await geometry()
  }
  await click('Reset view')
}
async function fit() {
  const dims = await l('.net-view').evaluate((el) => [
    el.scrollHeight - el.clientHeight,
    el.querySelector('.net-board').scrollHeight - el.querySelector('.net-board').clientHeight,
    el.scrollWidth - el.clientWidth,
    document.documentElement.scrollHeight - innerHeight,
    document.documentElement.scrollWidth - innerWidth,
    el.querySelector('.net-map').scrollHeight - el.querySelector('.net-map').clientHeight,
  ])
  assert.ok(
    dims.every((n) => n < 3),
    JSON.stringify(dims),
  )
}
const entries = {}
const add = (path, s) => (entries['demo/' + path + '.ts'] = strToU8(s))
const dep = (name, from) => 'import { run as ' + name + " } from '../" + from + "';\n"
add('frontend/Cart', dep('request', 'api/orders') + 'export function run(){request()}')
add('api/orders', dep('checkout', 'services/checkout') + 'export function run(){ checkout() }')
add(
  'services/checkout',
  dep('db', 'data/orders') +
    dep('price', 'services/pricing') +
    'export function run(){db();price()}',
)
add('services/pricing', 'export function run(){}')
add('data/orders', 'export function run(){}')
add('tests/checkout.test', dep('runTest', 'api/orders') + 'runTest()')
for (let i = 0; i < 4; i++)
  add('api/item' + i, dep('pay', 'services/checkout') + 'export function run(){pay()}')
for (const folder of ['frontend', 'data', 'services'])
  for (let i = 0; i < 9; i++)
    add(
      folder + '/group/item' + i,
      dep('m', folder === 'frontend' ? 'api/orders' : 'data/orders') + 'export function run(){m()}',
    )
const load = async (name = 'storefront.zip') => {
  await l('input[accept=".zip"]')
    .first()
    .setInputFiles({
      name,
      mimeType: 'application/zip',
      buffer: Buffer.from(zipSync(entries)),
    })
  await l('.studio').waitFor({ timeout: 120000 })
  await l('[aria-label="Dashboard view"]').selectOption('advanced')
  await l('.net-scene').waitFor()
}
try {
  await p.goto(url)
  await load()
  await fit()
  await geometry()
  console.log('renderer', await l('.net-viewport').getAttribute('data-renderer'))
  await rotate()
  await shot('advanced')
  assert.equal(await l('.net-identity strong').count(), 1)
  await p.keyboard.press('Escape')
  await click('Find file')
  await l('.net-search input').fill('services/checkout.ts')
  await l('.net-files button').first().click()
  assert.equal(await l('.net-identity strong').innerText(), 'checkout.ts')
  assert.equal(await l('.net-count b').last().innerText(), '2')
  await shot('trace')
  const direct = await l('.net-flow').count()
  await l('.net-tile[aria-pressed=false]').first().hover()
  assert.equal(await l('.net-flow').count(), direct)
  await click('Indirect')
  await geometry()
  assert.notEqual(await l('.net-flow').count(), direct)
  await click('Trace frontend/Cart.ts')
  await geometry()
  assert.match(await l('.net-scroll').innerText(), /Import path.*2 hops/)
  assert.ok((await l('.net-flow').count()) >= 2)
  await click('Clear path')
  assert.ok((await l('.net-scroll').innerText()).includes('checkout.test.ts'))
  await click('Direct')
  await click('Heatmap')
  await click('Layers')
  await click('Clusters')
  assert.ok((await l('[data-node]').count()) <= 24)
  await click('Next files')
  await geometry()
  assert.equal(
    await l('[data-node][aria-pressed=true]').getAttribute('data-node'),
    'services/checkout.ts',
  )
  assert.ok((await l('.net-flow').count()) > 0)
  await rotate()
  await click('Previous files')
  await click('Clusters')
  await click('Layers')
  await click('Heatmap')
  await click('2D')
  await click('List')
  assert.equal(await l('.net-files button').count(), Object.keys(entries).length)
  await click('3D')
  await l('.net-scene [aria-label^="Expand "]').first().click({ timeout: 6000 })
  assert.ok((await l('.net-crumb button').count()) > 1)
  await click('Back')
  await click('Hierarchy')
  await l('.architecture').waitFor()
  await click('3D')
  await click('View source')
  await l('.filehead').waitFor()
  await click('Back')
  await p.setViewportSize({ width: 390, height: 844 })
  await fit()
  await geometry()
  await rotate()
  await shot('mobile')
  await p.setViewportSize({ width: 320, height: 720 })
  await geometry()
  await fit()
  await p.setViewportSize({ width: 390, height: 844 })
  await click('Trace')
  await click('Close trace')
  await click('Back')
  await click('Clear session')
  for (let i = 0; i < 5000; i++)
    add('services/mod' + Math.floor(i / 50) + '/file' + i, 'export const value=' + i)
  await p.setViewportSize({ width: 1366, height: 768 })
  await load()
  await fit()
  assert.ok((await l('[data-node]').count()) <= 35)
  await click('Find file')
  await l('.net-search input').fill('file4999.ts')
  await l('.net-files button').first().click()
  assert.equal(await l('.net-identity strong').innerText(), 'file4999.ts')
  await click('Back')
  await click('Clear session')
  for (const key of Object.keys(entries)) delete entries[key]
  const src = '../src/browser/'
  for (const file of await readdir(src, { recursive: true })) {
    if (!/\.tsx?$/.test(file)) continue
    entries['archon/frontend/' + file.replaceAll('\\', '/')] = await readFile(src + file)
  }
  await load('ARCHON.zip')
  await fit()
  await click('Find file')
  await l('.net-search input').fill('DependencyNetwork.tsx')
  await l('.net-files button').first().click()
  assert.equal(await l('.net-identity strong').innerText(), 'DependencyNetwork.tsx')
  assert.match(await l('.net-scroll').innerText(), /NetworkGraph.tsx/)
  await geometry()
  await shot('archon-network')
  const svg = l('.net-scene')
  const xy = await svg.boundingBox()
  const positions = () => l('.net-tile').first().getAttribute('transform')
  const start = await positions()
  await p.mouse.move(xy.x + 90, xy.y + 60)
  await p.mouse.down()
  await p.mouse.move(xy.x + 140, xy.y + 74, { steps: 6 })
  await p.mouse.up()
  assert.notEqual(await positions(), start)
  await click('Zoom in')
  await geometry()
  assert.match(await l('.net-controls').last().innerText(), /115%/)
  await click('Reset view')
  await click('Focus view')
  await p.keyboard.press('Escape')
  await click('View source')
  await l('.filehead').waitFor()
  await click('Back')
  assert.equal(await l('.net-identity strong').innerText(), 'DependencyNetwork.tsx')
  console.log(
    'PASS ARCHON browser sources',
    Object.keys(entries).length,
    'files, orbit, zoom, focus and source return',
  )
  await click('Back')
  await click('Clear session')
  await p.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type === 'webgl' ? null : original.call(this, type, ...args)
    }
  })
  await p.reload()
  await load('fallback.zip')
  await geometry()
  assert.equal(await l('.net-viewport').getAttribute('data-renderer'), 'svg')
  await rotate()
  assert.deepEqual(external, [])
  assert.deepEqual(errors, [])
  console.log(
    'PASS import chain, trace, test, module drilldown, filters, modes, source, mobile, 5037 files, no external requests',
  )
} catch (e) {
  console.error(e.message, errors, (await l('body').innerText()).slice(-600))
  process.exitCode = 1
} finally {
  server.closeAllConnections()
  server.close()
  await b.close()
}
