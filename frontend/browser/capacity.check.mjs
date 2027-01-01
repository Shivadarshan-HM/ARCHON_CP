import assert from 'node:assert/strict'
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { createHash } from 'node:crypto'
import { preview } from './serve.mjs'
const { server, url } = await preview()
let browser
try {
  browser = await chromium.launch({
    channel: 'chrome',
    timeout: 90000,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--no-proxy-server'],
  })
  const p = await browser.newPage()
  p.setDefaultTimeout(60000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const zip = (files) =>
    Buffer.from(
      zipSync(
        Object.fromEntries(Object.entries(files).map(([k, v]) => ['demo/' + k, Buffer.from(v)])),
        { level: 1 },
      ),
    )
  const sha = 'a'.repeat(40),
    body = Buffer.from('export const fromRemote = 42\n// line two')
  const blob = createHash('sha1')
    .update('blob ' + body.length + '\0')
    .update(body)
    .digest('hex')
  const headers = { 'access-control-allow-origin': '*' }
  let mode = 'zip'
  await p.context().route('**/*', (r) => {
    const u = r.request().url()
    if (u.startsWith(url)) return r.continue()
    if (u.startsWith('https://codeload.github.com/'))
      return mode === 'zip' ? r.fulfill({ headers, body: zip({ 'demo.js': body }) }) : r.abort()
    if (u.startsWith('https://raw.githubusercontent.com/')) return r.fulfill({ headers, body })
    if (!u.startsWith('https://api.github.com/repos/demo/project')) return r.abort()
    if (u.endsWith('/project')) return r.fulfill({ headers, json: { default_branch: 'main' } })
    if (u.endsWith('/commits/main')) return r.fulfill({ headers, json: { sha } })
    if (u.includes('/git/trees/'))
      return r.fulfill({
        headers,
        json: u.includes('?')
          ? { tree: [], truncated: true }
          : {
              tree: [
                { path: 'demo.js', size: body.length, sha: blob, type: 'blob', mode: '100644' },
              ],
            },
      })
    return r.abort()
  })
  await p.goto(url)
  const upload = async (files) => {
    await p
      .locator('input[accept=".zip"]')
      .setInputFiles({ name: 'code.zip', mimeType: 'application/zip', buffer: zip(files) })
    await ready()
  }
  const ready = async () => {
    await p.locator('.studio,.launch > [role=alert]').first().waitFor()
    if (!(await p.locator('.studio').count()))
      throw Error(await p.locator('[role=alert]').innerText())
  }
  const clear = () => p.getByRole('button', { name: 'Clear session' }).click()
  await upload({
    'spec.tla': '---- MODULE spec ----\nVARIABLE x\n====\n',
    'a.java': 'class Greeter { void hello(){} }',
    'b.go': 'package main\nfunc Welcome() {}\n',
    'c.rs': 'fn welcome() {}',
    'd.cpp': 'int twice(int x){return x*2;}',
    'e.sql': 'SELECT 1;',
    'z.unknown': 'another source',
    'file.py': 'def say():\n    return 1',
    'page.html': '<p>Test</p>',
    '.env': 'PRIVATE_VALUE',
  })
  console.log(
    'mixed',
    await p.locator('.stats strong').allTextContents(),
    await p.locator('.detail-coverage > .warning').allTextContents(),
  )
  assert.equal(await p.locator('.stats strong').nth(4).innerText(), '9')
  await p.locator('[data-path="a.java"].file').click()
  await p.locator('pre').filter({ hasText: 'Greeter' }).waitFor()
  assert.match(await p.locator('.source-browser').innerText(), /Java/)
  assert.match(await p.locator('.symbol-map').innerText(), /Greeter/)
  await clear()
  await upload({ 'big.js': '// example\r\n' + '// long\n'.repeat(280000) + 'function afterBoundary() {} // end' })
  await p.locator('pre').filter({ hasText: 'example' }).waitFor()
  assert.doesNotMatch(await p.locator('.filehead').innerText(), /Text only/)
  assert.match(await p.locator('.symbol-map').innerText(), /afterBoundary/)
  await p.getByLabel('Go to line').fill('280002')
  await p.getByRole('button', { name: 'Jump to line' }).click()
  await p.locator('pre').filter({ hasText: '// end' }).waitFor()
  console.log('PASS large deflated member and end-of-file preview')
  await clear()
  for (mode of ['zip', 'raw']) {
    const input = p.getByLabel('GitHub repository URL')
    await input.fill('https://github.com/demo/project')
    await input.press('Enter')
    await ready()
    await p.locator('pre').filter({ hasText: 'fromRemote' }).waitFor()
    assert.match(await p.locator('pre').innerText(), /line two/)
    await p.getByRole('button', { name: 'Export analysis' }).click()
    await p.getByRole('button',{name:'Portable session',exact:true}).click()
    const [d] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Save portable session' }).click(),
    ])
    const { readFile } = await import('node:fs/promises')
    assert.doesNotMatch(await readFile(await d.path(), 'utf8'), /line two|archiveFile|remoteFiles/)
    await p.keyboard.press('Escape')
    await clear()
    console.log('PASS GitHub viewer', mode)
  }
  if (process.env.ARCHON_STRESS) {
    const files = Object.fromEntries(
      Array.from({ length: 30001 }, (_, i) => ['src/f' + i + '.sql', 'select 1;']),
    )
    await upload(files)
    assert.equal(await p.locator('.stats strong').nth(4).innerText(), '30001')
    console.log('PASS 30001 eligible files')
  }
  assert.deepEqual(errors, [])
  console.log('PASS capacity and language checks')
} catch (e) {
  console.error(e.stack)
  process.exitCode = 1
} finally {
  await browser?.close()
  server.close()
}
