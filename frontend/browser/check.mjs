import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync, strToU8 } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const channel = process.env.BROWSER_CHANNEL || 'chrome'
const browser = await chromium.launch({
  channel,
  args: process.argv.includes('--live')
    ? []
    : ['--host-resolver-rules=MAP *.github.com ~NOTFOUND', '--no-proxy-server'],
})
const { server, url } = await preview()
const p = await browser.newPage({ viewport: { width: 1280, height: 850 } })
p.setDefaultTimeout(12000)
const errors = [],
  requests = []
p.on('pageerror', (e) => {
  console.error(e.message)
  errors.push(e.message)
})
p.context().on('request', (r) => requests.push(r.url()))
const loc = (s) => p.locator(s)
const upload = async (file) => {
  await loc('input[accept=".zip"]').setInputFiles(file)
  await loc('.studio').waitFor()
}
const archive = (files) => ({
  name: 'fixture.zip',
  mimeType: 'application/zip',
  buffer: Buffer.from(
    zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))),
  ),
})
const clear = async () => {
  await p.getByText('Clear session').click()
  await loc('.launch').waitFor()
}
const fit = async () =>
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
const privacy = async () =>
  assert.deepEqual(
    await p.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      (await indexedDB.databases()).length,
      document.cookie,
      (await caches.keys()).length,
    ]),
    [0, 0, 0, '', 0],
  )
const example = '../../phase1/example.zip'
const submit = async () => {
  const input = loc('form input').first()
  await input.fill('https://github.com/pypa/sampleproject')
  await input.press('Enter')
}
try {
  console.log(channel, browser.version())
  await p.goto(url)
  await loc('.launch').waitFor()
  await fit()
  await loc('input[accept=".zip"]').setInputFiles({
    name: 'bad.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from('bad'),
  })
  await loc('[role=alert]').waitFor()
  await upload(example)
  assert.equal(await loc('.file').count(), 7)
  assert.equal(await loc('.stats strong').nth(6).innerText(), '4')
  await loc('pre').waitFor()
  await loc('[aria-label="Filter files"]').fill('no-such-file')
  await p.getByText('No matching files').waitFor()
  await loc('[aria-label="Filter files"]').fill('')
  for (const f of await loc('.file').all()) {
    await f.click()
    if (await loc('.edge').count()) break
  }
  await loc('.edge button').first().click()
  await loc('pre .focus').waitFor()
  const dest = await loc('.edge button').nth(1).innerText()
  await loc('.edge button').nth(1).click()
  assert.equal(await loc('.file[aria-pressed=true]').innerText(), dest)
  await loc('pre').waitFor()
  await fit()
  await p.setViewportSize({ width: 375, height: 790 })
  await fit()
  await clear()
  await fit()
  await p.setViewportSize({ width: 1280, height: 850 })
  console.log('ZIP recovery, navigation, filtering, clear and viewport checks passed')
  const fixtures = JSON.parse(await readFile('../../tests/phase0/cases.json', 'utf8'))
  for (const [name, c] of Object.entries(fixtures)) {
    await upload(archive(c.files))
    const count = Number(await loc('.stats strong').nth(4).innerText())
    assert.equal(await loc('.file').count(), count, name)
    assert.ok(!(await loc('body').innerText()).includes('PHASE0_EXCLUDED'))
    console.log(name, count)
    await clear()
  }
  const large = Object.fromEntries(
    Array.from({ length: 65 }, (_, i) => [
      'src/file' + i + '.js',
      '// <img src=x onerror=alert(1)>\n' +
        '// example\n'.repeat(42) +
        'export function check() {}',
    ]),
  )
  await upload(archive(large))
  await loc('pre').waitFor()
  assert.equal(await loc('pre img').count(), 0)
  assert.match(await loc('pre').innerText(), /<img/)
  await loc('article').getByText('Next', { exact: true }).click()
  await loc('pre .focus').waitFor()
  await loc('aside').getByText('Next', { exact: true }).click()
  assert.equal(await loc('.file').count(), 5)
  await clear()
  console.log('65-file pagination, inert source and excerpt paging passed')
  await upload(example)
  await upload(archive({ 'only.py': 'def unique():\n    return 42\n' }))
  await p.getByText('only.py', { exact: true }).first().waitFor()
  assert.equal(await loc('.file').count(), 1)
  assert.match(await loc('pre').innerText(), /return 42/)
  await p.reload()
  await loc('.launch').waitFor()
  await privacy()
  assert.ok(requests.every((r) => r.startsWith(url) && !r.includes('/api/')))
  console.log('replacement, reload, local-only requests and storage checks passed')
  if (process.argv.includes('--live')) {
    await submit()
    await loc('.studio').waitFor({ timeout: 95000 })
    console.log(
      await loc('.studio')
        .innerText()
        .then((t) => t.slice(0, 440)),
    )
    assert.ok(Number(await loc('.stats strong').nth(4).innerText()) > 0)
    await upload(example)
    await loc('pre').waitFor()
    await clear()
  } else {
    let unblock, arrived
    const held = new Promise((r) => (unblock = r))
    const pending = new Promise((r) => (arrived = r))
    // Keep interception installed across the cancelled worker and the retry.
    let attempts = 0
    await p.context().route('https://api.github.com/**', async (route) => {
      if (++attempts === 1) {
        arrived()
        await held
        await route.abort().catch(() => {})
        return
      }
      await route.fulfill({
        status: 403,
        headers: { 'access-control-allow-origin': '*', 'x-ratelimit-remaining': '0' },
        body: '{}',
      })
    })
    await submit()
    await Promise.race([
      pending,
      p.waitForTimeout(4000).then(() => {
        throw Error('Missing pending request')
      }),
    ])
    await p.getByText('Cancel', { exact: true }).click()
    unblock()
    await p.getByText(/Analysis cancelled/).waitFor()
    console.log('Pending GitHub cancellation passed')
    await submit()
    await loc('[role=alert]').waitFor()
    assert.match(await loc('[role=alert]').innerText(), /rate limited/)
    assert.equal(attempts, 2)
    await upload(example)
    await clear()
  }
  await privacy()
  assert.deepEqual(errors, [])
  assert.ok(
    requests.every(
      (r) =>
        r.startsWith(url) ||
        /^https:\/\/((api|codeload)\.github\.com|raw\.githubusercontent\.com)\//.test(r),
    ),
  )
  console.log('PASS')
} catch (e) {
  console.log((await loc('body').innerText()).slice(0, 600))
  throw e
} finally {
  await browser.close()
  server.close()
}
