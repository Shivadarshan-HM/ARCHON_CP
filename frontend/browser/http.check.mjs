import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
const channel = process.env.BROWSER_CHANNEL || 'chrome'
const { server, url } = await preview()
const dir = '../../scratch/phase11/'
const zip = (files) =>
  Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, text]) => ['storefront/' + name, Buffer.from(text)]),
      ),
    ),
  )
const verbs = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options']
const demo = zip({
  'api/server.ts':
    "import express from 'express'\nconst app = express()\napp.get('/orders', list)\napp.post('/orders', create)\napp.get('/orders/:id', read)\napp.patch('/orders/:id', update)\napp.delete('/orders/:id', remove)\napp.options('/orders', optionsHandler)",
  'api/users.js':
    "const express=require('express')\nconst router=express.Router()\nrouter.put('/users/:id',save)\nrouter.head('/users',check)",
  'service/main.py':
    "from fastapi import FastAPI, APIRouter\napp=FastAPI()\nrouter=APIRouter(prefix='/v1')\n@app.get('/health')\ndef health(): return True\n@router.get('/reports/{id}')\ndef report(id:int): return id",
  'web/client.ts':
    "fetch('/orders')\nfetch('/orders',{method:'post'})\nfetch('/cart',{method:'PATCH'})\nfetch('/health')",
  'web/noise.ts':
    "fetch('/ignore?token=TEST_MARKER')\nfetch('//invalid')\nfetch(url)\nfetch('/method',{method:verb})\nobj.get('/noise', callback)\n// fetch('/comment')",
})
let b
try {
  b = await chromium.launch({ channel })
  const p = await b.newPage({ viewport: { width: 1340, height: 980 } })
  p.setDefaultTimeout(25000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (new URL(r.url()).origin !== new URL(url).origin) errors.push(r.url())
  })
  await p.goto(url)
  const map = p.locator('.architecture')
  const node = (name) => map.locator('[data-node="' + name + '"]')
  const button = (name) => map.getByRole('button', { name, exact: true })
  const api = p.getByRole('region', { name: 'API endpoints', exact: true })
  const click = (name) => api.getByRole('button', { name, exact: true }).click()
  const search = api.getByLabel('Search HTTP evidence')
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
    await api.evaluate((e) => e.scrollIntoView())
    await p.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    )
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name)
    if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + name + '.png' })
  }
  if (process.env.ARCHON_CAPTURE) {
    await mkdir(dir, { recursive: true })
    await writeFile(dir + 'api-demo.zip', demo)
  }

  await load(demo)
  const screen = p.locator('.api-screen')
  const press = (name) => screen.getByRole('button', { name, exact: true }).click()
  await p.locator('.studio-side').getByText('API endpoints').click()
  assert.equal(await screen.locator('.api-rows button').count(), 10)
  await screen.locator('.api-rows button').filter({ hasText: 'GET/orders/:id' }).click()
  await screen.locator('.api-code').getByText(/read/).waitFor()
  assert.match(await screen.locator('.api-details').innerText(), /Express/)
  for (const [width, height] of [
    [1837, 856],
    [1366, 768],
    [1024, 640],
    [390, 844],
    [320, 568],
  ]) {
    await p.setViewportSize({ width, height })
    if (width < 800) await press('Map')
    await p.waitForTimeout(300)
    await p.mouse.move(1, 1)
    assert.ok(
      await screen
        .locator('.api-object i:first-child')
        .evaluate((e) => e.offsetWidth >= 40 && e.offsetHeight >= 40),
    )
    assert.ok(
      await screen.locator('.api-stage').evaluate((e) => e.scrollHeight <= e.clientHeight + 1),
      'map overflow ' + width,
    )
    if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + 'api' + width + '.png' })
    assert.ok(
      await screen.evaluate(
        (e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1,
      ),
      String(width),
    )
    if (width < 800) {
      await press('Details')
      await screen.locator('.api-code').waitFor()
    }
  }
  await p.setViewportSize({ width: 1340, height: 980 })
  await press('Zoom in')
  await screen.locator('.api-object').press('ArrowRight')
  assert.match(await screen.locator('.api-object div').getAttribute('style'), /60deg/)
  await press('Reset map')
  await press('Close endpoint details')
  await press('Show endpoint details')
  await press('Open source')
  await p.getByText('Return to API endpoints', { exact: true }).click()
  await press('Client requests')
  await press('PATCH')
  assert.match(await screen.locator('.api-rows').innerText(), /cart/)
  await press('Server routes')
  await screen.getByLabel('Search endpoints').fill('users.js')
  assert.equal(await screen.locator('.api-rows button').count(), 2)
  await p.locator('.studio-side').getByText('Architecture', { exact: true }).click()
  await shot('endpoints')
  const text = await api.innerText()
  assert.doesNotMatch(text, /ignore|TEST_MARKER|noise|comment/)
  assert.equal(await api.locator('.http-list button').count(), 10, text)
  for (const v of verbs)
    assert.ok(await api.locator('.http-list [data-verb="' + v.toUpperCase() + '"]').count(), v)
  await click('PATCH /orders/:id')
  await api.locator('.http-cite').click()
  assert.match(await p.locator('pre .focus').innerText(), /app.patch/)
  await p.getByText('Return to API endpoints').click()
  await click('GET /v1/reports/{id}')
  assert.match(await api.locator('aside').innerText(), /FastAPI router/)
  await api.locator('.http-cite').click()
  assert.match(await p.locator('pre .focus').innerText(), /router.get/)
  await click('Client requests')
  assert.equal(await api.locator('.http-list button').count(), 4)
  await click('POST /orders')
  await api.locator('.http-cite').click()
  assert.match(await p.locator('pre .focus').innerText(), /method:'post'/)
  await shot('requests')
  await click('Server routes')
  await search.fill('fastapi')
  assert.equal(await api.locator('.http-list button').count(), 2)
  await search.fill('missing')
  assert.equal(await api.locator('aside').count(), 0)
  await click('Clear search')
  assert.equal(await search.inputValue(), '')
  await click('GET 4')
  assert.equal(await api.locator('.http-list button').count(), 4)
  await node('api/').click()
  await map.getByRole('button', { name: /Explore HTTP/ }).click()
  assert.equal(await api.locator('.http-list button').count(), 8)
  await node('api/users.js').click()
  await map.getByRole('button', { name: /Explore HTTP/ }).click()
  assert.equal(await api.locator('.http-list button').count(), 2)
  await click('All files ×')
  await p.setViewportSize({ width: 375, height: 1000 })
  const selected = api.getByRole('button', { name: 'PATCH /orders/:id', exact: true })
  await selected.press('Enter')
  await api.locator('.evidence-back:focus').waitFor()
  await click('Back to results')
  assert.ok(await selected.evaluate((el) => el === document.activeElement))
  await shot('mobile')
  await clear()
  const files = Object.fromEntries(
    Array.from({ length: 6 }, (_, i) => [
      'api/' + i + '.js',
      "import express from 'express'\nconst app=express()\napp.get('/', run)",
    ]),
  )
  files['other.py'] =
    'from fastapi import FastAPI\napp=FastAPI()\n' +
    verbs.map((v, i) => '@app.' + v + "('/same')\ndef run" + i + '(): return 1').join('\n')
  files['web.js'] = verbs.map((v) => "fetch('/hello',{method:'" + v + "'})").join('\n')
  files['bulk.js'] =
    "import express from 'express'\nconst app=express()\n" +
    Array.from({ length: 12 }, (_, i) => "app.get('/v" + i + "', run)").join('\n')
  await load(zip(files))
  await click('GET /')
  assert.equal(await api.locator('.http-cite').count(), 4)
  await click('Next HTTP citations')
  assert.equal(await api.locator('.http-cite').count(), 2)
  await click('Previous HTTP citations')
  await click('Next HTTP paths')
  assert.equal(await api.locator('.http-list button').count(), 6)
  await click('Previous HTTP paths')
  await search.fill('/same')
  assert.equal(await api.locator('.http-list button').count(), 7)
  await click('Client requests')
  assert.equal(await api.locator('.http-list button').count(), 7)
  await clear()
  await load(
    zip({
      'x.js':
        "const require=stub; const express=require('express');const server=express();server.get('/false',fn); fetch('/ignore',{method:'GET',...options}); fetch('https://invalid');",
    }),
  )
  assert.match(await api.innerText(), /No supported HTTP/)
  await clear()
  await load(zip({ 'skip.py': Buffer.from([0, 1]), 'client.ts': "fetch('/demo')" }))
  assert.match(await api.innerText(), /Partial evidence/)
  assert.equal(await api.locator('.http-list button').count(), 1)
  await api.getByRole('button', { name: 'GET /demo', exact: true }).press('Enter')
  await api.locator('.http-cite').press('Enter')
  assert.match(await p.locator('pre .focus').innerText(), /demo/)
  await click('Server routes')
  assert.match(await api.innerText(), /No supported server routes/)
  await clear()
  await p.setViewportSize({ width: 1536, height: 820 })
  await p.locator('input[webkitdirectory]').setInputFiles('../../backend/app/routes')
  await map.waitFor()
  await p.locator('.studio-side').getByText('API endpoints').click()
  await screen.getByLabel('Search endpoints').fill('repository.py')
  await screen
    .locator('.api-code')
    .getByText(/router/)
    .waitFor()
  assert.match(await screen.locator('.api-details').innerText(), /FastAPI/)
  if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + 'api-real.png' })
  await clear()
  await load(
    zip({
      'first.js': "import express from 'express'\nconst app=express()\napp.get('/items', list)",
      'second.js':
        "import express from 'express'\nconst app=express()\nconst token=process.env.TOKEN\napp.get('/items', privateList)",
    }),
  )
  await p.locator('.studio-side').getByText('API endpoints').click()
  await screen.getByLabel('Search endpoints').fill('second.js')
  await screen.getByText('Protected source').waitFor()
  assert.doesNotMatch(await screen.innerText(), /privateList/)
  await press('Next location')
  await screen.locator('.api-code').getByText(/list/).waitFor()
  await press('Previous location')
  await screen.getByText('Protected source').waitFor()
  await screen.getByLabel('Search endpoints').fill('missing')
  await screen.getByText(/No matches/).waitFor()
  assert.deepEqual(errors, [])
  console.log(
    channel,
    'PASS routes, requests, seven verbs, frameworks, scope, source lines, search, mobile, negative controls, pagination and isolation',
  )
} finally {
  await b?.close()
  server.close()
}
