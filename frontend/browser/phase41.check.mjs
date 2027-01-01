import assert from 'node:assert/strict'
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync, unzipSync, strToU8 } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import { readFile } from 'node:fs/promises'
const { server, url } = await preview()
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
const p = await browser.newPage({ viewport: { width: 1366, height: 768 } })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('request', (r) => {
  if (r.url().startsWith('http') && !r.url().startsWith(url)) errors.push(r.url())
})
p.setDefaultTimeout(30000)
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

  await button('Runs in your browser').click()
  assert.match(await p.locator('.pd-only').innerText(), /Local ZIP/)
  await button('Close privacy').click()
  await button('Export analysis').click()
  await button('Developer tools').click()
  const panel = p.locator('.pd-panel')
  const press = (name) => panel.getByRole('button', { name, exact: true }).click()
  async function get(name) {
    const [d] = await Promise.all([p.waitForEvent('download'), press(name)])
    return readFile(await d.path())
  }
  await panel.getByLabel('Focus file').selectOption('api/db.ts')
  for (const t of [
    'Fix a bug',
    'Write tests',
    'Review a change',
    'Refactor a module',
    'Add a feature',
    'Understand code',
  ]) {
    await panel.getByLabel('Task', { exact: true }).selectOption(t)
    await press('Copy context')
    const md = await p.evaluate(() => window.copied)
    assert.ok(
      md.includes(t) &&
        md.includes('queryUser') &&
        md.includes('api/db.test.ts') &&
        md.includes('/users'),
      md,
    )
    assert.doesNotMatch(md, /PRIVATE_CANARY|SCRIPT_SENTINEL|findUnique/)
  }
  for (const file of ['AGENTS.md', 'CLAUDE.md', 'PROJECT_CONTEXT.md', 'TASK.md']) {
    await panel.getByLabel('Context filename').selectOption(file)
    assert.equal((await get('Download')).toString(), await p.evaluate(() => window.copied))
  }
  await press('Diagrams')
  for (const [name, signature] of Object.entries({
    SVG: '<svg',
    PNG: 'PNG',
    PDF: '%PDF',
    Mermaid: 'flowchart LR',
    Markdown: '~~~mermaid',
    'Animated SVG': '<animate',
  })) {
    const bytes = await get(name)
    assert.ok(bytes.includes(signature), name)
    if (name === 'PDF') {
      const text = bytes.toString('latin1')
      assert.equal(text.slice(Number(text.match(/startxref\n(\d+)/)[1]), -1).slice(0, 4), 'xref')
    }
  }
  await press('Share')
  assert.equal(await panel.getByLabel('Repository link').count(), 0)
  const [ext] = await Promise.all([
    p.waitForEvent('download'),
    panel.getByText('Download extension').click(),
  ])
  const pkg = unzipSync(await readFile(await ext.path()))
  assert.deepEqual(JSON.parse(new TextDecoder().decode(pkg['manifest.json'])).permissions, [
    'activeTab',
    'scripting',
  ])
  for (const width of [1366, 768, 390, 320]) {
    await p.setViewportSize({ width, height: 720 })
    for (const mode of ['AI context', 'Diagrams', 'Share', 'Privacy']) {
      await press(mode)
      assert.ok(
        await panel.locator('.un-body').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        mode + width,
      )
    }
    assert.ok(
      await p.locator('.xp-screen').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      'export' + width,
    )
  }
  await press('Clear current session')
  const input = p.locator('.dash-url-shell input')
  await input.waitFor()
  await p.goto(url + 'landing.html')
  await p.locator('.public-samples a').first().click()
  await input.waitFor()
  assert.equal(await input.inputValue(), 'https://github.com/expressjs/express')
  const sha = 'a'.repeat(40)
  await p.goto(url + 'index.html#repo=demo/test@' + sha)
  await input.waitFor()
  assert.equal(await input.inputValue(), 'https://github.com/demo/test/commit/' + sha)
  assert.deepEqual(errors, [])
  const calls = []
  await p.route('https://**/*', async (route) => {
    const target = route.request().url()
    calls.push(target)
    const headers = { 'Access-Control-Allow-Origin': '*' }
    if (target === 'https://api.github.com/repos/demo/test/commits/' + sha)
      return route.fulfill({ headers, json: { sha } })
    if (target === 'https://codeload.github.com/demo/test/zip/' + sha)
      return route.fulfill({ headers, body: buffer, contentType: 'application/zip' })
    return route.abort()
  })
  await button('Analyze Repository').click()
  await button('Export analysis').click()
  await button('Developer tools').click()
  await press('Share')
  await press('Copy link')
  assert.equal(await p.evaluate(() => window.copied), url + 'index.html#repo=demo/test@' + sha)
  await press('Pinned to ' + sha.slice(0, 8))
  await press('Copy badge')
  assert.equal(
    await p.evaluate(() => window.copied),
    '[![Explore in ARCHON](' + url + 'badge.svg)](' + url + 'index.html#repo=demo/test)',
  )
  assert.equal(calls.length, 2)
  assert.deepEqual(errors, calls)
  errors.length = 0
  await press('Privacy')
  await press('Clear current session')
  await input.waitFor()
  assert.equal(await input.inputValue(), '')
  await p.goto(url + 'index.html#repo=x/../bad')
  await input.waitFor()
  assert.equal(await input.inputValue(), '')
  assert.deepEqual(errors, [])
  console.log('Phase 41 checks passed')
} catch (e) {
  console.error(errors)
  throw e
} finally {
  server.closeAllConnections()
  await browser.close()
  server.close()
}
