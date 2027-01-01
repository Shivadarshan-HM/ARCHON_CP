import assert from 'node:assert/strict'
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { unzipSync, zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import { readFile, mkdir } from 'node:fs/promises'

const channel = process.env.BROWSER_CHANNEL || 'chrome'
const { server, url } = await preview()
const dir = '../../scratch/phase22/'
let browser
try {
  const demo = await readFile('../../docs/parcel-demo.zip')
  browser = await chromium.launch({
    channel,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(18000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.context().on('request', (r) => {
    if (!r.url().startsWith(url)) errors.push(r.url())
  })
  const loc = (s) => page.locator(s)
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const nav = page.getByRole('navigation', { name: 'Workspace sections' })
  const menu = nav.getByLabel('Jump to section')
  const guide = loc('.contributor')
  const focus = (selector) =>
    page.waitForFunction((s) => document.activeElement.matches(s), selector)
  const jump = async (label, selector) => {
    await menu.selectOption({ label })
    await nav.getByRole('button', { name: 'Go', exact: true }).press('Enter')
    await focus(selector)
    await page.waitForFunction(
      (name) => document.querySelector('.workspace-nav select').selectedOptions[0].label === name,
      label,
    )
    await page.waitForFunction((s) => {
      const y = document.querySelector(s).getBoundingClientRect().top
      return (
        y >= document.querySelector('.workspace-nav').getBoundingClientRect().bottom - 1 &&
        y < innerHeight
      )
    }, selector)
  }
  const shot = async (name) => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (process.env.ARCHON_CAPTURE) {
      await mkdir(dir, { recursive: true })
      await page.screenshot({ path: dir + name + '.png' })
    }
  }
  const open = async (buffer) => {
    await loc('input[accept=".zip"]').setInputFiles({
      name: 'parcel-demo.zip',
      mimeType: 'application/zip',
      buffer,
    })
    await focus('h1.title')
  }
  await page.goto(url)
  await open(demo)
  await shot('overview')
  for (const width of [320, 390, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await loc('.http').evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await page.waitForFunction(
      () => document.querySelector('.workspace-nav select').value === '.http',
    )
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await menu.selectOption({ label: 'Workflows' })
    await loc('.impact').evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    )
    assert.equal(await menu.inputValue(), '.workflow')
    await nav.getByRole('button', { name: 'Go', exact: true }).click()
    await focus('.workflow')
    await nav.getByRole('button', { name: 'Back to workspace heading' }).click()
    await focus('.title')
    await page.waitForFunction(
      () => document.querySelector('.workspace-nav select').value === '.architecture h3',
    )
  }
  await page.setViewportSize({ width: 1280, height: 900 })
  for (const [label, selector] of [
    ['APIs', '.http'],
    ['Environment', '.env-map'],
    ['Workflows', '.workflow'],
    ['Impact', '.impact'],
    ['Files', '.inventory-toggle'],
    ['Overview', '.architecture h3'],
  ]) {
    const shortcut = nav.getByRole('button', { name: label, exact: true })
    await shortcut.press('Enter')
    await focus(selector)
    await page.waitForFunction(
      (button) => button.getAttribute('aria-current') === 'location',
      await shortcut.elementHandle(),
    )
  }
  await jump('Architecture', '.architecture h3[tabindex]')
  await loc('.architecture [data-node="api/"]').first().click()
  await loc('.architecture [data-node="api/routes.js"]').first().click()
  await focus('.architecture h3[tabindex]')
  assert.ok(
    await loc('.architecture h3[tabindex]').evaluate((el) => el.getBoundingClientRect().top >= 0),
  )
  await jump('Contributor guide', '.contributor')
  await guide.getByLabel('Search guide files').fill('/delivery')
  await guide.locator('.symbol-index > button').filter({ hasText: 'GET /delivery' }).click()
  assert.equal(await guide.locator('h4').innerText(), 'api/routes.js')
  await guide.getByRole('button', { name: 'Locate CONTRIBUTING.md' }).press('Enter')
  await focus('.guide-location')
  await btn('Back to contributor guide').press('Enter')
  const check = async (n) => {
    await focus('.contributor')
    await guide.getByRole('checkbox').nth(n).press('Space')
    await guide.getByText(n + 1 + ' of 4 reviewed', { exact: true }).waitFor()
  }
  await check(0)
  await btn('Inspect api/routes.js · L4').press('Enter')
  await focus('.filehead')
  await loc('pre .focus').waitFor()
  assert.doesNotMatch(await loc('pre .focus').innerText(), /delivery/)
  await page.keyboard.press('Tab')
  assert.equal(
    await page.evaluate(() => document.activeElement.textContent.trim()),
    'Return to guide',
  )
  await btn('Show original source').press('Enter')
  assert.match(await loc('pre .focus').innerText(), /delivery/)
  await btn('Hide original source').press('Enter')
  await btn('Return to guide').press('Enter')
  await focus('.contributor')
  await btn('Trace estimate').press('Enter')
  await focus('.workflow')
  assert.match(await loc('.flow-body').innerText(), /estimate/)
  await jump('Contributor guide', '.contributor')
  await check(1)
  await btn('Inspect file impact').press('Enter')
  await focus('.impact')
  assert.match(await loc('.impact-main').innerText(), /routes.test.js/)
  await jump('Contributor guide', '.contributor')
  await check(2)
  await guide.getByRole('button', { name: /Inspect tests\/routes.test.js/ }).press('Enter')
  await focus('.filehead')
  await loc('pre .focus').filter({ hasText: 'estimate' }).waitFor()
  await btn('Return to guide').press('Enter')
  await check(3)
  assert.match(await guide.innerText(), /4 of 4 reviewed/)
  await jump('Contributor guide', '.contributor')
  await shot('guide')
  await page.setViewportSize({ width: 360, height: 800 })
  for (const [label, selector] of [
    ['API endpoints', '.http'],
    ['Environment variables', '.env-map'],
    ['Data models', '.data-map'],
    ['Code symbols', '.symbol-map'],
    ['Workflows', '.workflow'],
    ['Change impact', '.impact'],
    ['Evidence', '.evidence-toggle'],
    ['Repository files', '.inventory-toggle'],
    ['Selected source', '.filehead'],
    ['Contributor guide', '.contributor'],
  ]) {
    await jump(label, selector)
    await shot(label.split(' ')[0])
  }
  assert.match(await guide.innerText(), /4 of 4 reviewed/)
  await btn('Back to workspace heading').press('Enter')
  await focus('h1.title')
  await btn('Export analysis').press('Enter')
  const download = async (name) => {
    const [file] = await Promise.all([page.waitForEvent('download'), btn(name).press('Enter')])
    return readFile(await file.path())
  }
  const docs = unzipSync(await download('Download ZIP (6)'))
  assert.match(Buffer.from(docs['API_DOCUMENTATION.md']).toString(), /GET \/delivery/)
  await btn('Portable session').click()
  const portable = await download('Save portable session')
  await page.keyboard.press('Escape')
  await btn('Clear session').click()
  assert.equal(await nav.count(), 0)
  await page
    .getByLabel('Open saved session')
    .setInputFiles({ name: 'parcel.archon.json', mimeType: 'application/json', buffer: portable })
  await jump('Contributor guide', '.contributor')
  assert.match(await guide.innerText(), /0 of 4 reviewed/)
  assert.equal(await loc('pre').count(), 0)
  await btn('Clear session').click()
  await open(Buffer.from(zipSync({ 'demo/README.md': Buffer.from('no source') })))
  await jump('Architecture', '.architecture h3[tabindex]')
  assert.equal(
    await menu.locator('option', { hasText: 'Selected source' }).evaluate((o) => o.disabled),
    true,
  )
  await jump('Repository files', '.inventory-toggle')
  await btn('Clear session').click()
  assert.deepEqual(errors, [])
  console.log(
    channel,
    'PASS full contributor journey, 11 destinations, focus, evidence, 4 checks, exports, session isolation and no source',
  )
} finally {
  await browser?.close()
  server.close()
}
