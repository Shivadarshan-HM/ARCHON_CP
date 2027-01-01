import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import {
  zipSync,
  unzipSync,
  strToU8,
  strFromU8,
} from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
const { server, url } = await preview()
const channel = process.env.BROWSER_CHANNEL || 'chrome'
const dir = '../../scratch/exports/'
const demo = {
  'app/server.ts':
    "import express from 'express'\nimport { calculate } from '../lib/price'\nconst app=express()\napp.post('/order',checkout)\nfunction checkout(){return calculate()}\n",
  'lib/price.ts':
    "export function calculate(){const key=process.env.PAYMENT_KEY??'PRIVATE_DEFAULT';return fetch('/price')}\n// PRIVATE_COMMENT",
  'db/models.py':
    "from sqlalchemy.orm import DeclarativeBase, mapped_column\nfrom sqlalchemy import Integer\nclass Base(DeclarativeBase): pass\nclass Order(Base):\n    __tablename__='orders'\n    id=mapped_column(Integer,primary_key=True)",
  'package.json': '{"dependencies":{"express":"4.0.0"},"privateData":"PRIVATE_MANIFEST"}',
  '.env': 'PAYMENT_KEY=PRIVATE_VALUE',
  'README.md': 'PRIVATE_README',
  'bad.py': Buffer.from([0, 1]),
}
let browser
try {
  browser = await chromium.launch({ channel })
  const p = await browser.newPage({
    viewport: { width: 1320, height: 920 },
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  p.setDefaultTimeout(30000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (req) => {
    if (new URL(req.url()).origin !== new URL(url).origin) errors.push(req.url())
  })
  // Optional in-memory clipboard for unattended runs on a contributor's desktop.
  if (process.env.ARCHON_TEST_CLIPBOARD === 'memory') {
    await p.addInitScript(() => {
      let value = ''
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          async writeText(text) {
            value = text
          },
          async readText() {
            return value
          },
        },
      })
    })
  }
  await p.goto(url)
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const panel = p.locator('.xp-screen')
  const show = () => btn('Export analysis').click()
  const shot = async (name) => {
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth))
    if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + name + '.png' })
  }
  const download = async (name, filename) => {
    if (name === 'Save portable session') await btn('Portable session').click()
    const [d] = await Promise.all([p.waitForEvent('download'), btn(name).click()])
    assert.equal(d.suggestedFilename(), filename)
    const data = await readFile(await d.path())
    if (process.env.ARCHON_CAPTURE) await writeFile(dir + filename, data)
    return data
  }
  const load = async (files, name = 'shop.zip') => {
    const buffer = Buffer.from(
      zipSync(
        Object.fromEntries(
          Object.entries(files).map(([k, v]) => [
            'shop/' + k,
            typeof v === 'string' ? strToU8(v) : v,
          ]),
        ),
      ),
    )
    await p
      .locator('input[accept=".zip"]')
      .setInputFiles({ name, mimeType: 'application/zip', buffer })
    await btn('Export analysis').waitFor()
  }
  const reopen = async (buffer) =>
    p
      .getByLabel('Open saved session')
      .setInputFiles({ name: 'shop.archon.json', mimeType: 'application/json', buffer })
  if (process.env.ARCHON_CAPTURE) await mkdir(dir, { recursive: true })
  await load(demo)
  await show()
  const select = panel.getByLabel('Choose document')
  assert.equal(await select.locator('option').count(), 6)
  await shot('architecture')
  await panel.locator('.xp-diagram [data-side]').first().click()
  await btn('Reset import map').click()
  await btn('Next document').click()
  assert.equal(await btn('INSTALLATION.md').getAttribute('aria-pressed'), 'true')
  await btn('API_DOCUMENTATION.md').click()
  const md = await panel.locator('pre').textContent()
  assert.match(md, /POST \/order/)
  assert.match(md, /GET \/price/)
  assert.match(md, /Partial coverage/)
  await shot('preview')
  await panel.getByRole('heading', { level: 1 }).waitFor()
  await btn('Markdown').click()
  assert.equal(await panel.locator('pre').innerText(), md)
  await btn('Preview').click()
  assert.equal(await panel.locator('pre').textContent(), md)
  assert.equal(await panel.locator('pre a, pre img, pre script').count(), 0)
  await btn('Copy Markdown').click()
  await panel.getByText('Markdown copied.').waitFor()
  await btn('Dismiss notification').click()
  assert.equal(await panel.locator('.export-feedback .feedback').count(), 0)
  assert.equal(
    (await p.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n'),
    md,
  )
  const single = await download('Download Markdown', 'API_DOCUMENTATION.md')
  assert.equal(single.toString(), md)
  const archive = unzipSync(await download('Download ZIP (6)', 'archon-docs.zip'))
  assert.deepEqual(
    Object.keys(archive).sort(),
    [
      'README',
      'INSTALLATION',
      'PROJECT_OVERVIEW',
      'ARCHITECTURE',
      'API_DOCUMENTATION',
      'CODE_EXPLANATION',
    ]
      .map((n) => n + '.md')
      .sort(),
  )
  for (const [name, bytes] of Object.entries(archive)) {
    await btn(name).click()
    assert.equal(strFromU8(bytes), await panel.locator('pre').textContent())
    assert.doesNotMatch(strFromU8(bytes), /PRIVATE_|(?<!process)(?<!meta)\.env\b/)
  }
  assert.match(strFromU8(archive['INSTALLATION.md']), /PAYMENT_KEY/)
  assert.match(strFromU8(archive['CODE_EXPLANATION.md']), /calculate/)
  assert.match(strFromU8(archive['PROJECT_OVERVIEW.md']), /orders/)
  const json = await download('Save portable session', 'analysis.archon.json')
  assert.doesNotMatch(
    json.toString(),
    /PRIVATE_|(?<!process)(?<!meta)\.env\b|workerHeap|excerpt|transferStart|function checkout/,
  )
  await p.keyboard.press('Escape')
  await btn('Clear session').click()
  await reopen(json)
  await btn('Export analysis').waitFor()
  assert.match(await p.locator('.studio').innerText(), /Saved analysis only/)
  assert.equal(await p.locator('pre').count(), 0)
  const explorer = p.locator('.architecture')
  await explorer.locator('.module-open').click()
  await explorer.locator('[data-node="app/"]').click()
  await explorer.locator('[data-node="app/server.ts"]').click()
  await explorer.locator('.module-list button').filter({ hasText: 'checkout' }).click()
  await explorer.locator('.module-list button').filter({ hasText: 'calculate' }).click()
  assert.match(await explorer.locator('.map-detail').innerText(), /lib\/price.ts/)
  await explorer.locator('.map-reveal').click()
  assert.equal(await p.locator('pre').count(), 0)
  await explorer.locator('.module-close').click()
  await p.getByLabel('Search workflow starts').fill('/order')
  await p.locator('.workflow .symbol-index > button').first().click()
  await btn('Follow calculate').click()
  assert.match(await p.locator('.workflow').innerText(), /PAYMENT_KEY/)
  await btn('Check step impact').click()
  assert.match(await p.locator('.impact').innerText(), /POST \/order/)
  await p.setViewportSize({ width: 360, height: 800 })
  await show()
  await shot('mobile')
  await select.selectOption({ label: 'README.md' })
  assert.match(await panel.locator('pre').textContent(), /Restored from a portable session/)
  await p.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await btn('Copy Markdown').click()
  assert.match(await panel.innerText(), /Clipboard unavailable/)
  await btn('Close exports').click()
  await btn('Clear session').click()
  // Increase the payload itself, so re-export must preserve more than 8 MiB.
  const large = JSON.parse(json.toString())
  for (let i = 0; i < 32000; i++) {
    large.data.evidence.findings.push({
      kind: 'request',
      path: 'app/server.ts',
      label: 'GET /items',
      line: 1,
      basis: 'Static request ' + i + ' ' + 'x'.repeat(190),
    })
  }
  const bytes = Buffer.from(JSON.stringify(large))
  assert.ok(bytes.length > 8 * 1024 * 1024)
  await reopen(bytes)
  await show()
  const saved = await download('Save portable session', 'analysis.archon.json')
  assert.ok(saved.equals(bytes), 'Large portable session changed during round trip')
  console.log('PASS browser import and exact re-export of', bytes.length, 'bytes')
  await btn('Close exports').click()
  await btn('Clear session').click()
  const bad = JSON.parse(json.toString())
  bad.data.evidence.findings[0].value = 'PRIVATE_VALUE'
  for (const buffer of [
    Buffer.from(JSON.stringify(bad)),
    Buffer.from('{'),
    Buffer.alloc(8388609),
  ]) {
    await reopen(buffer)
    await p.getByRole('alert').waitFor()
    assert.equal(await p.locator('.studio').count(), 0)
    await btn('Dismiss error').click()
  }
  await load({ 'a.ts': 'const x=2' })
  await show()
  assert.equal(await select.locator('option').count(), 5)
  assert.doesNotMatch(await panel.innerText(), /PAYMENT_KEY|POST \/order/)
  await btn('Close exports').click()
  await btn('Clear session').click()
  await load({ 'notes.md': 'no parsed sources' })
  await show()
  assert.match(await panel.innerText(), /No source files were parsed/)
  assert.equal(await select.count(), 0)
  await btn('Close exports').click()
  await btn('Clear session').click()
  const files = {}
  for (const path of [
    'exports/ExportPanel.tsx',
    'exports/ExportVisuals.tsx',
    'exports/documents.ts',
    'exports/portable.ts',
    'guide/model.ts',
    'symbols/model.ts',
    'engine/types.ts',
    'Dashboard.tsx',
    'Feedback.tsx',
    'MapPager.tsx',
    'engine/manifests.ts',
    'Workspace.tsx',
  ]) {
    files[path] = await readFile('../src/browser/' + path, 'utf8')
  }
  await load(files, 'archon.zip')
  await show()
  await p.setViewportSize({ width: 1536, height: 864 })
  await shot('archon')
  assert.ok(await panel.locator('.xp-diagram > svg').evaluate((el) => el.clientWidth > 250))
  const model = panel.locator('.xp-model')
  const obj = model.locator('span.xp-object')
  const before = await obj.getAttribute('style')
  await model.hover({ position: { x: 20, y: 20 } })
  assert.notEqual(await obj.getAttribute('style'), before)
  for (const [width, height] of [
    [1366, 768],
    [1280, 720],
    [1024, 640],
    [390, 844],
  ]) {
    await p.setViewportSize({ width, height })
    await shot('archon-' + width)
    assert.ok(await panel.evaluate((el) => el.scrollHeight <= el.clientHeight + 1))
  }
  await p.setViewportSize({ width: 1366, height: 768 })
  await btn('Portable session').click()
  await shot('session')
  await btn('Documentation').click()
  await btn('View architecture').click()
  await panel.waitFor({ state: 'hidden' })
  await btn('Clear session').click()
  await p.reload()
  assert.equal(await p.locator('.studio').count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    channel,
    'PASS markdown, clipboard, ZIP parity, redaction, portable graphs, large sessions and invalid files, mobile, clear, reload, local-only',
  )
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await browser?.close()
  server.close()
}
