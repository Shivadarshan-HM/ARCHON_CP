// Test a real unpacked extension with simulated GitHub responses.
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { unzipSync, zipSync, strToU8 } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
const dist = unzipSync(await readFile('dist/archon-extension.zip'))
const sha = 'b'.repeat(40)
const base = 'http://127.0.0.1:5173'
const zip = zipSync({
  'repo/script.sh': strToU8('hello() { echo "$1"; }'),
  'repo/other.py': strToU8('def sample(): pass'),
  'repo/assets/photo.png': randomBytes(200000),
})

// Chrome can bypass Playwright routing for extension-origin requests.
// Stub only the network boundary in a temporary copy of the package.
const ext = await mkdtemp(resolve(tmpdir(), 'archon-bridge-'))
let browser, p
const errors = [],
  remote = []
try {
  for (const name of ['archive.html', 'archive.js', 'bridge.js', 'action.js', 'manifest.json']) {
    assert.deepEqual(Buffer.from(dist[name]), await readFile(resolve('extension', name)))
    await writeFile(resolve(ext, name), dist[name])
  }
  await writeFile(resolve(ext, 'fixture.zip'), zip)
  const fixture = `const fetch=(url,options)=>{
if(url!=='https://codeload.github.com/demo/repo/zip/${sha}' || options.credentials!=='omit' || options.redirect!=='error')throw Error('Unexpected archive request')
return window.fetch(chrome.runtime.getURL('fixture.zip'),options)
};\n`
  await writeFile(resolve(ext, 'archive.js'), fixture + Buffer.from(dist['archive.js']).toString())
  browser = await chromium.launchPersistentContext('', {
    executablePath: process.env.ARCHON_TEST_CHROMIUM,
    headless: true,

    args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
  })
  p = await browser.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  const headers = { 'access-control-allow-origin': '*' }
  await browser.route('https://**/*', (route) => {
    const req = route.request()
    const url = req.url()
    remote.push(url)
    if (url === 'https://api.github.com/repos/demo/repo')
      return route.fulfill({ headers, json: { default_branch: 'main' } })
    if (url.endsWith('/commits/main')) return route.fulfill({ headers, json: { sha } })

    return route.abort()
  })
  await p.goto(base + '/index.html#repo=demo/repo')
  await p.getByRole('button', { name: 'Analyze Repository' }).click()

  await p
    .locator('.studio,.launch > [role="alert"]')
    .first()
    .waitFor({ state: 'attached', timeout: 180000 })
  const counts = (await p.locator('.stats strong').allTextContents()).map(Number)
  assert.equal(counts[4], 2)
  assert.match(await p.locator('.eyebrow').first().innerText(), /extension ZIP/i)
  assert.equal(remote.filter((x) => x.includes('/zip/')).length, 1)
  assert.ok(!remote.some((x) => x.includes('/trees/')))
  assert.deepEqual(errors, [])
  console.log(
    'PASS archive transfer through unpacked extension, ZIP extraction and analysis in Chrome',
  )
} catch (e) {
  console.error(e.message, errors, remote, p && (await p.locator('body').innerText()).slice(0, 180))
  process.exitCode = 1
} finally {
  await browser?.close()
  await rm(ext, { recursive: true, force: true })
}
