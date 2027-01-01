import assert from 'node:assert/strict'
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import { readdir, readFile } from 'node:fs/promises'
const { server, url } = await preview()
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
const p = await browser.newPage({ viewport: { width: 1586, height: 992 } })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('request', (r) => {
  if (!r.url().startsWith(url)) errors.push(r.url())
})

try {
  const files = {}
  for (const name of await readdir('../src/browser', { recursive: true })) {
    if (/\.(ts|tsx)$/.test(name))
      files['archon/' + name.replaceAll('\\', '/')] = await readFile('../src/browser/' + name)
  }
  const buffer = Buffer.from(zipSync(files))
  await p.addInitScript(() => {
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args)
        this.addEventListener('message', ({ data }) => {
          if (data.map) window.maps = (window.maps || 0) + 1
          if (data.result?.files)
            window.stats = {
              files: data.result.files.length,
              eligible: data.result.eligible,
              symbols: data.result.files.reduce((s, f) => s + f.symbols.length, 0),
              maps: window.maps,
            }
        })
      }
    }
  })
  await p.goto(url)
  const start = performance.now()
  await p
    .locator('input[accept=".zip"]')
    .setInputFiles({ name: 'archon.zip', mimeType: 'application/zip', buffer })
  await p.locator('.studio-side').waitFor({ timeout: 90000 })
  const stats = await p.evaluate(() => window.stats)
  console.log(browser.version(), stats, 'dashboard ms', Math.round(performance.now() - start))
  assert.equal(stats.files, Object.keys(files).length)
  assert.ok(stats.symbols > 0 && stats.maps >= 2)

  const field = p.getByRole('combobox', { name: 'Search or explore' })
  const popup = p.locator('.quick-options')
  const panel = p.locator('.un-panel')
  await popup.waitFor({ timeout: 4000 })
  assert.equal(await p.locator('.quick-card').count(), 3)
  await popup.hover()
  await p.mouse.move(5, 5)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(
    await popup.evaluate(
      (el) =>
        el.getAnimations({ subtree: true }).filter((a) => a.animationName?.startsWith('quick-'))
          .length,
    ),
    0,
  )
  for (const width of [1586, 1366, 1150, 1024, 800, 701, 620, 390, 320]) {
    await p.setViewportSize({ width, height: width === 1586 ? 992 : width <= 390 ? 700 : 768 })
    await p.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    )
    const overflow = await p.evaluate(() =>
      [...document.querySelectorAll('.studio,.studio-top,.quick-options,.quick-card')]
        .filter(
          (el) =>
            el.scrollWidth > el.clientWidth + 2 ||
            el.getBoundingClientRect().right > innerWidth + 1 ||
            el.getBoundingClientRect().left < -1 ||
            el.getBoundingClientRect().bottom > innerHeight + 1,
        )
        .map((el) => el.className),
    )
    assert.deepEqual(overflow, [], 'Overflow at ' + width + ' ' + overflow.join(','))
    if (process.env.ARCHON_CAPTURE && [1586, 1366, 390, 320].includes(width))
      await p.screenshot({ path: '../../scratch/quick' + width + '.png' })
  }
  for (const [card, target] of [
    ['Repository Story', 'Repository story'],
    ['Explore a Feature', 'matches'],
    ['Setup Assistant', 'Repository guidelines'],
  ]) {
    await field.click()
    await p.locator('.quick-card').filter({ hasText: card }).click()
    await panel.getByText(new RegExp(target, 'i')).first().waitFor({ timeout: 5000 })
    await p.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
  }
  await field.fill('function:searchHits')
  await p.locator('.quick-match').first().waitFor()
  await p.keyboard.press('Enter')
  await panel.getByRole('button', { name: 'Trace workflow' }).waitFor({ timeout: 5000 })
  await p.keyboard.press('Escape')
  await field.click()
  await p.keyboard.press('Escape')
  assert.equal(await popup.count(), 0)
  await field.click()
  await p.getByRole('button', { name: 'Dismiss quick actions' }).click()
  assert.equal(await popup.count(), 0)
  await field.click()
  await p.setViewportSize({ width: 1366, height: 768 })
  await p.locator('.studio-link button').first().click()
  await p.locator('.studio-crumb button').nth(1).waitFor({ timeout: 4000 })
  await popup.waitFor({ state: 'hidden' })
  await p.reload()
  await p
    .locator('input[accept=".zip"]')
    .setInputFiles({ name: 'second.zip', mimeType: 'application/zip', buffer })
  await popup.waitFor({ timeout: 90000 })
  assert.equal(
    await field.evaluate((el) => getComputedStyle(el.parentElement, '::after').animationName),
    'none',
  )
  await popup.waitFor({ state: 'hidden', timeout: 12500 })
  await field.click()
  await popup.waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS quick actions, typed search, dismissal, local analysis')
} catch (error) {
  console.error(error.message, errors)
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
