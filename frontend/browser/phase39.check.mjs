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
const button = (name) => p.getByRole('button', { name, exact: true })
try {
  await p.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copied = text
        },
      },
    }),
  )
  await p.goto(url)
  const files = {
    'web/client.ts':
      "export function loadUser(){return fetch('/users/42')}\nexport function wrongMethod(){return fetch('/users/42',{method:'DELETE'})}",
    'api/server.ts':
      "import express from 'express'\nimport {queryUser} from './db'\nconst app=express()\napp.get('/users/:id',handle)\nfunction handle(){return queryUser()}",
    'api/db.ts': 'export function queryUser(){return prisma.user.findUnique({where:{id:42}})}',
    'db/schema.prisma': 'model User {\n id Int @id\n}',
    'package.json': JSON.stringify({
      packageManager: 'pnpm@9.0.1',
      engines: { node: '>=18' },
      scripts: { dev: 'echo SCRIPT_SENTINEL' },
    }),
    'README.md': '# Setup\n$ pnpm install\npnpm run start\nnpm install && echo PRIVATE_CANARY',
    '.env.example': 'DEMO_URL=PRIVATE_CANARY',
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

  const panel = p.getByRole('dialog', { name: 'Explore repository' })
  const click = (name) => panel.getByRole('button', { name, exact: true }).click()
  const show = async () => {
    await button('Search and explore').click()
    await panel.waitFor()
  }
  const fit = async () =>
    assert.ok(
      await p.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll('.un-panel,.un-body,.studio-top'),
        ].every((el) => el.scrollWidth <= el.clientWidth + 1),
      ),
    )
  const find = async (q) => {
    await panel.getByRole('searchbox').fill(q)
    await panel.locator('.un-row').first().waitFor()
  }
  await button('Search and explore').waitFor()
  await fit()
  await p.keyboard.press('Control+k')
  await click('Story')
  for (let i = 1; i <= 6; i++) {
    assert.match(await panel.innerText(), new RegExp(i + ' / 6'))
    await fit()
    assert.equal(
      await panel.locator('header').evaluate((el) => getComputedStyle(el).backgroundColor),
      'rgb(255, 255, 255)',
    )
    if (i === 4 && process.env.ARCHON_CAPTURE) {
      await panel.evaluate((el) =>
        Promise.all(el.getAnimations({ subtree: true }).map((anim) => anim.finished)),
      )
      await panel.screenshot({ path: '../../scratch/phase39final.png' })
    }
    if (i === 2) {
      await click('Previous')
      await click('Next')
    }
    await click(i === 6 ? 'Done' : 'Next')
  }
  await show()
  await click('Setup')
  await panel.getByText('pnpm run dev', { exact: true }).waitFor()
  assert.match(await panel.innerText(), /Node.js >=18/)
  assert.doesNotMatch(await panel.innerText(), /PRIVATE_CANARY|SCRIPT_SENTINEL/)
  assert.match(await panel.innerText(), /README.md:3/)
  await click('Copy pnpm run dev')
  assert.equal(await p.evaluate(() => window.copied), 'pnpm run dev')
  await click('Copy blank template')
  assert.ok((await p.evaluate(() => window.copied)).split('\n').includes('DEMO_URL='))
  await click('Features')
  await find('loadUser')
  await panel.locator('.un-row').first().click()
  for (const t of ['GET /users/42', 'GET /users/:id', 'queryUser', 'Read · User', 'schema.prisma'])
    assert.ok((await panel.innerText()).includes(t), t)
  await click('Developer')
  await panel.getByText(/All steps/).waitFor()
  await click('Trace workflow')
  await p
    .locator('.walk-detail')
    .getByText(/loadUser/)
    .first()
    .waitFor()
  await show()
  for (const [q, title] of [
    ['api:GET', '/users'],
    ['env:DEMO', 'DEMO_URL'],
    ['model:User', 'User'],
    ['function:queryUser', 'queryUser'],
    ['file:client', 'client.ts'],
    ['imports:db', 'db'],
    ['issue:DELETE', 'DELETE'],
  ]) {
    await find(q)
    await panel.locator('.un-row').filter({ hasText: title }).first().waitFor()
  }
  await panel.getByRole('searchbox').fill('ZZZnotpresent')
  await panel.getByText(/No matches/).waitFor()
  await find('function:queryUser')
  await p.keyboard.press('Enter')
  await click('Open symbol')
  await p.locator('.studio-side button.active').filter({ hasText: 'Code symbols' }).waitFor()
  await show()
  await find('api:GET /users/:id')
  await panel.locator('.un-row').first().click()
  await click('Open API')
  await p.locator('.api-details').getByText(/users/).first().waitFor()
  for (const [query, action, destination] of [
    ['env:DEMO', 'Open environment', 'Environment'],
    ['model:User', 'Open model', 'Data models'],
    ['issue:DELETE', 'Open issue', 'Issues'],
  ]) {
    await show()
    await find(query)
    await panel.locator('.un-row').first().click()
    await click(action)
    await p.locator('.studio-side button.active').filter({ hasText: destination }).waitFor()
  }
  for (const width of [390, 320, 768, 1366]) {
    await p.setViewportSize({ width, height: 720 })
    await show()
    for (const t of ['Search', 'Story', 'Setup', 'Features']) {
      await click(t)
      await fit()
    }
    await p.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
  }
  await show()
  await find('function:queryUser')
  await panel.locator('.un-row').first().click()
  await click('View source')
  await p.locator('pre').filter({ hasText: 'queryUser' }).first().waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'PASS Phase 39 story, setup, features, search, navigation, responsive layout, privacy',
  )
} catch (e) {
  console.error(e.message, errors, (await p.locator('body').innerText()).slice(-850))
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
