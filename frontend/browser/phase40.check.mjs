import assert from 'node:assert/strict'
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync, strToU8 } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import { readFile } from 'node:fs/promises'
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
    'README.md':
      '# Setup\nPOST /users/:id\n$ pnpm install\npnpm run start\nnpm install && echo PRIVATE_CANARY',
    'api/db.test.ts': "import {queryUser} from './db'\nqueryUser()",
    'CONTRIBUTING.md': '# Pull requests\nBranch feature/<name>',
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

  const nav = async (name) => {
    const menu = button('Dashboard navigation')
    if ((await menu.isVisible()) && !(await p.locator('.studio-side').isVisible()))
      await menu.click()
    await p.locator('.studio-side').getByRole('button', { name, exact: true }).click()
  }
  const review = p.locator('.rv-panel')
  const press = (name) => review.getByRole('button', { name, exact: true }).click()
  const inside = async (text) => review.getByText(text).first().waitFor()
  const fit = async () => {
    const list = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          '.rv-panel,.rv-panel .un-body,.rv-panel nav,.studio-top,.rv-trigger',
        ),
      ]
        .filter(
          (el) =>
            el.scrollWidth > el.clientWidth + 1 ||
            el.getBoundingClientRect().right > innerWidth + 1 ||
            el.getBoundingClientRect().bottom > innerHeight + 1,
        )
        .map((el) => el.className),
    )
    assert.deepEqual(list, [])
  }
  await button('Export analysis').click()
  await button('Portable session').click()
  const [download] = await Promise.all([
    p.waitForEvent('download'),
    button('Save portable session').click(),
  ])
  const saved = await readFile(await download.path())
  assert.doesNotMatch(saved.toString(), /PRIVATE_CANARY|SCRIPT_SENTINEL|reviewFacts|setupDocs/)
  await button('Export analysis').click()
  await nav('Issues')
  await button('Paste issue').click()
  await p.locator('.ih-dialog input').fill('Fix queryUser in db.ts')
  await button('Analyze issue').click()
  await button('Contribution plan').click()
  await inside(/The issue names this symbol/)
  await inside(/feature\/fix-queryuser/)
  await inside(/CONTRIBUTING.md/)
  await fit()
  await press('Pull request')
  await review.getByLabel('Change summary').fill('Review lookup')
  await review.getByLabel('Confirm the changed behavior').check()
  await press('Copy PR draft')
  await inside('Copied')
  assert.match(await p.evaluate(() => window.copied), /\[x\] Confirm the changed behavior/)
  await press('Close review')
  await nav('Change impact')
  await button('Review changes').click()
  await press('Docs')
  await inside(/Different method found/)
  await inside(/README.md:2/)
  await press('Copy suggestion · GET /users/:id')
  assert.equal(await p.evaluate(() => window.copied), 'GET /users/:id')
  const [report] = await Promise.all([p.waitForEvent('download'), press('Download report')])
  assert.match(await readFile(await report.path(), 'utf8'), /README.md:2/)
  assert.doesNotMatch(await review.innerText(), /PRIVATE_CANARY/)
  await press('Health')
  await review.locator('.rv-heat button').first().waitFor()
  await press('Compare')
  const input = review.getByLabel('Compare zip')
  const updated = {
    ...files,
    'api/db.ts': files['api/db.ts'].replace('42', '43'),
    'added.ts': 'export function added(){}',
  }
  delete updated['web/client.ts']
  const second = Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(updated).map(([path, text]) => ['other/' + path, strToU8(text)]),
      ),
    ),
  )
  const upload = async (buffer) =>
    input.setInputFiles({ name: 'second.zip', mimeType: 'application/zip', buffer })
  await review
    .getByLabel('Compare portable')
    .setInputFiles({ name: 'test.archon.json', mimeType: 'application/json', buffer: saved })
  await inside(/Files changed · 0/)
  await upload(Buffer.from('bad archive'))
  await inside(/Could not analyze/)
  await upload(second)
  await inside(/Files changed · 3/)
  assert.match(await review.innerText(), /db.ts · modified/)
  assert.match(await review.innerText(), /client.ts · removed/)
  await review.getByLabel('Visualize changed file').selectOption('api/db.ts')
  await review.locator('.rv-edges').getByText('db.test.ts').waitFor()
  await review.locator('summary').filter({ hasText: 'api/db.ts' }).click()
  await inside(/Modified · symbol · function queryUser/)
  await press('Reverse comparison')
  await review.locator('summary').filter({ hasText: 'client.ts · added' }).waitFor()
  await press('Reverse comparison')
  await review.locator('button[data-kind=impact]').click()
  await inside(/db.test.ts/)
  for (const width of [1366, 768, 390, 320]) {
    await p.setViewportSize({ width, height: 730 })
    await fit()
    if (process.env.ARCHON_CAPTURE && [1366, 390].includes(width))
      await p.screenshot({ path: '../../scratch/rv' + width + '.png' })
  }
  await p.setViewportSize({ width: 1366, height: 768 })
  await review.getByLabel('GitHub comparison URL').fill('https://example.invalid/no/project')
  await review.locator('.rv-url button').click()
  await inside(/Could not analyze/)
  await review.getByLabel('Compare folder').setInputFiles('../src/browser/review')
  await review.locator('.rv-version').getByText('review', { exact: true }).waitFor()
  await review.getByLabel('Compare folder').setInputFiles('../src/browser')
  await press('Cancel')
  await review.locator('.rv-version').getByText('review', { exact: true }).waitFor()
  await press('Close review')
  await nav('Architecture')
  assert.ok((await p.locator('.studio-top').innerText()).includes('demo'))
  assert.deepEqual(errors, [])
  console.log(
    'PASS issue roadmap, PR clipboard, docs, heatmap, invalid ZIP recovery, reversible comparison, affected tests and original session',
  )
} catch (e) {
  console.error(e.message, errors, (await p.locator('body').innerText()).slice(-890))
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
