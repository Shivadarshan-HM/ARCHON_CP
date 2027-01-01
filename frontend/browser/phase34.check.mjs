import assert from 'node:assert/strict'
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
const { server, url } = await preview()
let browser
try {
  browser = await chromium.launch({ channel: 'chrome', timeout: 120000 })
  const p = await browser.newPage({ viewport: { width: 1550, height: 970 } })
  p.setDefaultTimeout(60000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (!r.url().startsWith(url) && !r.url().startsWith('blob:')) errors.push(r.url())
  })
  await p.goto(url)
  const files = {
    'app.js':
      "import express from 'express'\nconst app=express()\napp.get('/status',statusHandler)\nfunction statusHandler(){return helper()}\nfunction helper(){return 42}\nfunction checkStatus(){fetch('/status')}\n" +
      Array.from({ length: 185 }, (_, i) => 'function unit' + i + '(){return helper()}').join(
        '\n',
      ) +
      '\n// lastNeedle',
    'config.ts': "const key=process.env.KEY||'PRIVATENEEDLE'",
    'test/app.test.js': "import '../app.js'",
    ...Object.fromEntries(
      Array.from({ length: 16 }, (_, i) => [
        'folder' + i + '/lib.js',
        'export function target' + i + '(){}',
      ]),
    ),
  }
  const zip = zipSync(
    Object.fromEntries(Object.entries(files).map(([k, v]) => ['demo/' + k, Buffer.from(v)])),
  )
  await p
    .locator('input[accept=".zip"]')
    .setInputFiles({ name: 'phase34.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) })
  const button = (name, root = p) => root.getByRole('button', { name, exact: true })
  await p.locator('.studio').waitFor()
  await button('Fullscreen').click()
  await p.waitForFunction(()=>!!document.fullscreenElement||!!document.querySelector('.map-focus'))
  if(await p.evaluate(()=>!!document.fullscreenElement)) {
    await button('Exit fullscreen').click()
    await p.waitForFunction(()=>!document.fullscreenElement)
  }else await button('Exit focus').click()
  await button('Focus view').click()
  await p.locator('.map-focus').waitFor()
  await p.keyboard.press('Escape')
  await p.locator('.map-focus').waitFor({ state: 'detached' })
  const map = p.locator('.architecture')
  const before = await map.locator('.orbit-scene [role=button]').count()
  await button('More nodes').click()
  assert.ok((await map.locator('.orbit-scene [role=button]').count()) > before)
  await button('Zoom in', map).click()
  await map.locator('.orbit-detail').first().waitFor()
  const [save] = await Promise.all([p.waitForEvent('download'), button('Save SVG').click()])
  const { readFile } = await import('node:fs/promises')
  const svg = await readFile(await save.path(), 'utf8')
  assert.ok(
    await p.evaluate(
      (s) =>
        !new DOMParser()
          .parseFromString(s, 'image/svg+xml')
          .querySelector('parsererror,script,foreignObject'),
      svg,
    ),
  )
  assert.match(svg, /folder/)
  console.log('PASS focus, adaptive layout, semantic zoom and SVG download')
  await button('Clusters', map).click()
  const search = map.getByLabel('Find file in current level')
  await search.fill('lib.js')
  await button('Next cluster files', map).click()
  assert.match(await map.locator('.cluster-files').innerText(), /2 \/ 4/)
  await button('Standard map', map).click()
  await p.locator('.file[data-path="app.js"]').click()
  await button('Next definitions').click()
  assert.match(await p.getByLabel('Jump to definition').innerText(), /unit70/)
  const tools = p.locator('.repo-search')
  await tools.locator('summary').click()
  const q = tools.getByLabel('Search across repository')
  await q.fill('unit179')
  await tools.getByText('function unit179', { exact: true }).click()
  await p.locator('pre .focus').filter({ hasText: 'unit179' }).waitFor()
  await tools.locator('select').selectOption('References')
  await q.fill('helper')
  await button('Next source matches').click()
  await tools.locator('select').selectOption('Source')
  await q.fill('PRIVATENEEDLE')
  await button('Search files').click()
  await tools.getByText(/0 matching lines/).waitFor()
  await q.fill('lastneedle')
  await button('Search files').click()
  await tools.getByText(/1 matching lines/).waitFor()
  await tools.locator(':scope > button').first().click()
  await p.locator('pre .focus').filter({ hasText: 'lastNeedle' }).waitFor()
  await button('Continuous view').click()
  const reader = p.getByLabel('Continuous source')
  await reader
    .getByText(/lastNeedle/)
    .first()
    .waitFor()
  await reader.evaluate((el) => {
    el.scrollTop = 0
  })
  await reader.locator('span').first().getByText('1', { exact: true }).waitFor()
  assert.ok((await reader.locator(':scope > span').count()) <= 65)
  await button('Back to excerpt').click()
  console.log(
    'PASS cluster paging, source search, protected files, definition navigation, resolved references and virtualized reading',
  )
  await p.getByLabel('Search workflow starts').fill('checkStatus')
  await p.locator('.workflow .symbol-index > button').first().click()
  await button('Inspect possible route').click()
  await button('Follow helper').click()
  await button('Return to request').click()
  assert.match(await p.locator('.flow-body').innerText(), /checkStatus/)
  await p.setViewportSize({ width: 360, height: 780 })
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await p.locator('.change-brief summary').click()
  assert.match(await p.locator('.change-brief').innerText(),/test/i)
  await button('Clear session').click()
  await p.locator('.launch').waitFor()
  assert.deepEqual(
    await p.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      (await indexedDB.databases()).length,
    ]),
    [0, 0, 0],
  )
  assert.deepEqual(errors, [])
  console.log('PASS request-to-route navigation, return, mobile, reset and isolation')
} finally {
  await browser?.close()
  server.close()
}
