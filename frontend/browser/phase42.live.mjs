// Explicit opt-in integration test. Only fetch public repositories.
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
const ext = resolve('extension')
const helper = process.env.ARCHON_TEST_CHROMIUM
const { server, url } = helper
  ? { server: null, url: 'http://127.0.0.1:5173/index.html' }
  : await preview()
const b = helper
  ? await chromium.launchPersistentContext('', {
      executablePath: helper,
      headless: true,
      args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
    })
  : await chromium.launch({ channel: 'chrome' })
try {
  for (const repo of ['expressjs/express', 'microsoft/PyRIT']) {
    if (process.env.REPO && repo !== process.env.REPO) continue
    const p = await b.newPage()
    const errors = [],
      http = {}
    if (helper) {
      p.on('console', (m) => {
        if (m.type() === 'error') console.log(m.text().slice(0, 160))
      })
      p.on('framenavigated', (f) => {
        if (f.url().startsWith('chrome-extension:')) console.log('ZIP frame loaded')
      })
    }
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('response', (r) => {
      if (r.url().startsWith('https:')) {
        let key = new URL(r.url()).hostname + ' ' + r.status()
        http[key] = (http[key] || 0) + 1
      }
    })
    await p.goto(url)
    await p.getByLabel('GitHub repository URL').fill('https://github.com/' + repo)
    await p.getByRole('button', { name: 'Analyze Repository' }).click()
    if (helper) {
      await p.waitForFunction(
        () =>
          document.querySelector('.studio,.launch > [role="alert"]') ||
          document.body.innerText.includes('Reading GitHub sources'),
        null,
        { timeout: 900000 },
      )
      if (
        http['raw.githubusercontent.com 200'] ||
        (await p.locator('body').innerText()).includes('Reading GitHub sources')
      ) {
        console.error(repo, 'Extension unavailable, detected fallback')
        process.exitCode = 1
        await p.close()
        continue
      }
    }
    const timer = setInterval(async () => console.log(repo, JSON.stringify(http)), 30000)
    try {
      await p
        .locator('.studio,.launch > [role="alert"]')
        .first()
        .waitFor({ state: 'attached', timeout: 900000 })
      const stats = (await p.locator('.stats strong').allTextContents()).map(Number)
      console.log(
        repo,
        http,
        stats,
        await p.locator('.detail-coverage > .warning,.launch > [role="alert"]').allTextContents(),
        errors,
      )
      const method = await p.locator('.eyebrow').first().innerText()
      console.log(repo, method)
      if (helper)
        assert.match(
          method,
          /extension ZIP/i,
          'Expected an extension ZIP, not file-by-file fallback',
        )
      assert.ok(stats[4] > 0)
      assert.deepEqual(errors, [])
      assert.ok(await p.locator('.studio').isVisible())
      const missing = p.getByRole('button', { name: /^\d+ missing$/ })
      if (await missing.count()) {
        await missing.first().click()
        console.log((await p.locator('dialog[open]').innerText()).slice(0, 520))
      }
      assert.equal(stats[3], stats[2], 'Not all eligible files retrieved')
      assert.equal(
        stats[4] + stats[5],
        stats[2],
        'Every file must have an analysis or a skip reason',
      )
      if (stats[5]) {
        const reasons = await p.locator('.detail-coverage > .warning').allTextContents()
        assert.match(reasons.join(' '), /syntax or complexity|invalid UTF|binary/)
        console.log('Review explicitly skipped files:', stats[5])
      }
    } catch (e) {
      console.error(e.message, (await p.locator('body').innerText()).slice(0, 300))
      process.exitCode = 1
    } finally {
      clearInterval(timer)
      await p.close()
    }
  }
} finally {
  server?.closeAllConnections()
  server?.close()
  await b.close()
}
