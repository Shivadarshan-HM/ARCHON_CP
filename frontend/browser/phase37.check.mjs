import assert from 'node:assert/strict'
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync, strToU8 } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import { mkdir } from 'node:fs/promises'
const { server, url } = await preview()
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
const p = await browser.newPage({ viewport: { width: 1366, height: 768 } })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('request', (r) => {
  if (!r.url().startsWith(url)) errors.push(r.url())
})
p.setDefaultTimeout(12000)
const dir = '../../scratch/phase37/'
const button = (name) => p.getByRole('button', { name, exact: true })
const nav = (name) => p.locator('.studio-side').getByRole('button', { name, exact: true }).click()
const shot = async (name) => {
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + name + '.png' })
}
try {
  await mkdir(dir, { recursive: true })
  await p.goto(url)
  const files = {
    'web/client.ts':
      "export function loadUser(){return fetch('/users/42')}\nexport function wrongMethod(){return fetch('/users/42',{method:'DELETE'})}",
    'api/server.ts':
      "import express from 'express'\nimport {queryUser} from './db'\nconst app=express()\napp.get('/users/:id',handle)\nfunction handle(){return queryUser()}",
    'api/db.ts': 'export function queryUser(){return prisma.user.findUnique({where:{id:42}})}',
    'db/schema.prisma': 'model User {\n id Int @id\n}',
    '.env': 'KEY=PRIVATE_CANARY',
  }
  const buffer = Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([path, content]) => ['demo/' + path, strToU8(content)]),
      ),
    ),
  )
  await p
    .locator('input[accept=".zip"]')
    .setInputFiles({ name: 'demo.zip', mimeType: 'application/zip', buffer })
  await nav('Workflows')
  await p.getByLabel('Search routes, functions or files').fill('loadUser')
  const detail = p.locator('.walk-detail')
  for (const text of [
    'loadUser',
    'GET /users/42',
    'GET /users/:id',
    'handle',
    'queryUser',
    'Read · User',
  ]) {
    await detail.locator('.api-path').getByText(text, { exact: false }).first().waitFor()
    if (text === 'GET /users/42')
      assert.match(await detail.innerText(), /matching route parameters/)
    if (text !== 'Read · User') await button('Next step').click()
  }
  assert.match(await detail.innerText(), /schema.prisma/)
  await shot('model')
  await nav('API endpoints')
  await p
    .locator('.api-details')
    .getByText(/Possible client/)
    .first()
    .click()
  await p
    .locator('.api-details')
    .getByText(/Possible route/)
    .first()
    .click()
  await shot('api')
  await p.locator('.api-details').getByRole('button',{name:'Trace workflow',exact:true}).click()
  await detail.locator('.api-path').getByText('GET /users/:id').waitFor()
  await nav('API endpoints')
  await p
    .locator('.api-details')
    .getByText(/Possible client/)
    .first()
    .click()
  await p.locator('.api-details').getByRole('button',{name:'Trace workflow',exact:true}).click()
  await detail.locator('.api-path').getByText('loadUser()').waitFor()
  await nav('Issues')
  await button('Code Findings').click()
  await p
    .getByText(/DELETE .*needs review/)
    .first()
    .waitFor()
  await shot('issues')
  await nav('Data models')
  await p
    .locator('.dm-op')
    .getByText(/via calls/)
    .first()
    .waitFor()
  await nav('Local AI')
  await button('Choose file').click()
  await p.locator('.review-menu').getByText('web/client.ts').click()
  await button('Review prompt').click()
  const prompt = await p.locator('.la-dialog pre').innerText()
  assert.match(prompt, /possible local route match/)
  assert.doesNotMatch(prompt, /client.ts|users|PRIVATE_CANARY|queryUser/)
  await p.keyboard.press('Escape')
  await button('Export analysis').click()
  await button('API_DOCUMENTATION.md').click()
  assert.match(await p.locator('.xp-screen pre').textContent(), /api\/server.ts:4/)
  assert.deepEqual(errors, [])
  console.log(
    'PASS Phase 37 browser client to model, API navigation, method issue, data usage, private prompt, documentation',
  )
} catch (e) {
  console.error(
    e.message,
    errors,
    (
      await p
        .locator('.api-screen:visible')
        .first()
        .innerText({ timeout: 1200 })
        .catch(() => '')
    ).slice(0, 970),
  )
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
