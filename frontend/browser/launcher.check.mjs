import assert from 'node:assert/strict'
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'

const channel = process.env.BROWSER_CHANNEL || 'chrome'
const browser = await chromium.launch({
  channel,
  args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
})
const { server, url } = await preview()
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 840 } })
  const errors = [],
    requests = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => requests.push(r.url()))
  const input = p.getByLabel('GitHub repository URL')
  const submit = p.getByRole('button', { name: 'Analyze Repository' })
  const payload = {
    name: 'evidence.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(
      zipSync({ 'project/unique.ts': Buffer.from('export const evidenceOnly = 317') }),
    ),
  }
  async function checkSource() {
    await p.locator('.studio').waitFor()
    await p.locator('pre').filter({ hasText: 'evidenceOnly' }).first().waitFor()
    await p.getByText('Clear session', { exact: true }).click()
    assert.equal(await input.inputValue(), '')
  }
  await p.goto(url + 'landing?repo=next#old')
  await input.waitFor()
  assert.equal(p.url(), url)
  await p.getByLabel('Dismiss link notice').click()
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const nodes = p.locator('.repo-node')
  assert.equal(await nodes.count(), 4)
  await p.mouse.move(130, 160)
  await p.waitForFunction(() => [...document.querySelectorAll('.repo-node')].every(n => n.style.transform))
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.waitForFunction(() => [...document.querySelectorAll('.repo-node')].every(n => !n.style.transform))
  for (const width of [1586, 1280, 768, 681, 640, 320, 390]) {
    await p.setViewportSize({ width, height: 840 })
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.ok(await nodes.evaluateAll(items => items.every(node => {
      const rect = node.getBoundingClientRect()
      return rect.left >= 0 && rect.right <= innerWidth && rect.top > 60
    })), 'Circuit icons in view at ' + width)
    assert.ok(await submit.evaluate(el => el.scrollWidth <= el.clientWidth))
    assert.ok(await input.evaluate(el => el.clientWidth > 180))
    const notice = p.locator('.input-label summary')
    await notice.click()
    assert.ok(await p.evaluate(() => document.querySelector('.input-label details p')
      .getBoundingClientRect().bottom <= document.querySelector('.dash-url-shell').getBoundingClientRect().top))
    await notice.click()
    if (process.env.ARCHON_CAPTURE)
      await p.screenshot({
        path: '../../scratch/phase20/launcher' + width + '.png',
        fullPage: true,
      })
  }
  assert.ok(await submit.isDisabled())
  for (const repo of ['pallets/flask', 'fastapi/fastapi']) {
    await p.getByText(repo, { exact: true }).click()
    assert.equal(await input.inputValue(), 'https://github.com/' + repo)
  }
  await input.fill('https://user:password@github.com/owner/next')
  await input.press('Enter')
  await p.locator('#url-error').waitFor()
  await p.getByRole('button', { name: 'Clear URL' }).click()
  assert.equal(await input.inputValue(), '')
  assert.ok(await input.evaluate((el) => el === document.activeElement))
  await p.locator('.input-label summary').click()
  await p.getByText('octocat/Hello-World', { exact: true }).click()
  assert.equal(await input.inputValue(), 'https://github.com/octocat/Hello-World')
  assert.ok(requests.every((r) => r.startsWith(url)))
  let calls = 0,
    release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  await p.context().route('https://api.github.com/**', async (r) => {
    calls++
    if (calls === 1) await gate
    await r
      .fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' }, body: '{}' })
      .catch(() => {})
  })
  await input.fill('https://www.github.com/owner/next/')
  await input.press('Enter')
  await p.getByRole('progressbar', { name: 'Reading public repository' }).waitFor()
  await p.waitForTimeout(1900)
  const scan = p.getByRole('region', { name: 'Analysis progress' })
  await p.locator('.scan-wait .architecture-mark').waitFor()
  assert.notEqual(await scan.getByRole('timer').innerText(), '00:00')
  assert.equal(await scan.locator('.scan-count').count(), 0)
  if (process.env.ARCHON_SCAN_CAPTURE)
    await p.screenshot({ path: '../../scratch/scan-start.png', fullPage: true })
  assert.equal(calls, 1)
  assert.equal(await p.locator('.studio').count(), 0)
  assert.equal(await p.locator('progress').getAttribute('value'), null)
  await p.getByRole('button', { name: 'Cancel' }).click()
  release()
  await p.getByText(/Analysis cancelled/).waitFor()
  assert.equal(await input.inputValue(), 'https://github.com/owner/next')
  await submit.click()
  await p.getByRole('alert').waitFor()
  assert.equal(calls, 2)
  assert.equal(await input.inputValue(), 'https://github.com/owner/next')
  assert.match(await p.getByRole('alert').innerText(), /rate limited/i)
  if (process.env.ARCHON_FEEDBACK_CAPTURE)
    await p.screenshot({ path: '../../scratch/feedback-mobile.png', fullPage: true })
  await p.setViewportSize({ width: 1280, height: 900 })
  if (process.env.ARCHON_FEEDBACK_CAPTURE)
    await p.screenshot({ path: '../../scratch/feedback-desktop.png', fullPage: true })
  await p.context().unroute('https://api.github.com/**')
  const sha = 'a'.repeat(40)
  const remote = []
  const headers = { 'access-control-allow-origin': '*' }
  await p.context().route('https://api.github.com/**', (r) => {
    remote.push(r.request().url())
    return r.fulfill({ headers, json: remote.length === 1 ? { default_branch: 'main' } : { sha } })
  })
  await p.context().route('https://codeload.github.com/**', (r) => {
    remote.push(r.request().url())
    return r.fulfill({ headers, body: payload.buffer })
  })
  await p.getByRole('button', { name: 'Retry GitHub analysis' }).click()
  await p.locator('.file[data-path="unique.ts"]').waitFor()
  assert.equal(await p.locator('.file').count(), 1)
  assert.deepEqual(remote, [
    'https://api.github.com/repos/owner/next',
    'https://api.github.com/repos/owner/next/commits/main',
    'https://codeload.github.com/owner/next/zip/' + sha,
  ])
  await p.getByText('Clear session', { exact: true }).click()
  assert.equal(await input.inputValue(), '')
  await p.getByLabel('Open saved session').setInputFiles({
    name: 'empty.archon.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  })
  await p.getByRole('alert').waitFor()
  assert.equal(await input.inputValue(), '')
  await p.locator('input[accept=".zip"]').setInputFiles(payload)
  await checkSource()
  assert.equal(remote.length, 3)
  assert.deepEqual(errors, [])
  console.log(
    channel,
    'launcher validation, layout, delayed response, cancel, retry, failure and local recovery passed',
  )
  if (process.argv.includes('--legacy')) {
    const { createServer, preview: serveBuilt } = await import('vite')
    const { fileURLToPath } = await import('node:url')
    const root = fileURLToPath(new URL('../', import.meta.url))
    const options = { host: '127.0.0.1', port: 0, open: false }
    for (const dev of [true, false]) {
      const vite = dev
        ? await createServer({ root, server: { ...options, hmr: false } })
        : await serveBuilt({
            root,
            preview: options,
            build: { outDir: '../scratch/phase20/legacy-dist' },
          })
      try {
        if (dev) await vite.listen()
        const base = 'http://127.0.0.1:' + vite.httpServer.address().port + '/landing'
        requests.length = 0
        for (const suffix of ['', '/', '/index.html?repo=next#token']) {
          await p.goto(base + suffix)
          await input.waitFor()
          assert.equal(await input.inputValue(), '')
          assert.ok(!p.url().includes('token'))
        }
        await p.locator('input[accept=".zip"]').setInputFiles(payload)
        await checkSource()
        assert.ok(
          requests.every((r) => r.startsWith(base)),
          requests.join(','),
        )
        assert.deepEqual(errors, [])
        console.log(channel, dev ? 'dev' : 'preview', 'legacy launcher and real worker passed')
      } finally {
        await vite.close()
      }
    }
  }
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  server.close()
  await browser.close()
}
