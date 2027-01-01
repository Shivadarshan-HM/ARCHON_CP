import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync, strToU8 } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const channel = process.env.BROWSER_CHANNEL || 'chrome'
const browser = await chromium.launch({ channel })
const { server, url } = await preview()
const p = await browser.newPage({ viewport: { width: 375, height: 810 } })
const errors = [],
  traffic = []
p.on('pageerror', (e) => errors.push(e.message))
p.context().on('request', (r) => traffic.push(r.url()))
await p.addInitScript(() => {
  const Native = window.Worker
  window.Worker = class extends Native {
    constructor(...args) {
      super(...args)
      this.addEventListener('message', ({ data }) => {
        if (data.result?.index) window.report = data.result
      })
    }
  }
})
async function run(files) {
  await p.goto(url)
  const buffer = Buffer.from(
    zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => ['repo/' + k, strToU8(v)]))),
  )
  await p
    .locator('input[accept=".zip"]')
    .setInputFiles({ name: 'test.zip', mimeType: 'application/zip', buffer })
  await p.locator('.studio').waitFor({ timeout: 18000 })
  const r = await p.evaluate(() => window.report)
  return r
}
const fixtures = JSON.parse(await readFile('../../tests/phase6/cases.json', 'utf8'))
let passed = 0
try {
  for (const [id, { files, expected }] of Object.entries(fixtures)) {
    const r = await run(files)
    const actual = r.edges.map((e) => 'link ' + e.source + ':' + e.line + ' ' + e.target)
    for (const f of r.evidence.findings) {
      if (f.kind === 'tech') {
        assert.equal(f.basis, 'Parsed source')
        continue
      }
      actual.push(f.kind + ' ' + f.path + ':' + f.line + ' ' + f.label)
    }
    assert.doesNotMatch(JSON.stringify(r), /SECRET_MARKER/)
    if (JSON.stringify(actual.sort()) !== JSON.stringify([...expected].sort())) {
      console.log(
        'FAIL',
        id,
        'missing',
        expected.filter((x) => !actual.includes(x)),
        'extra',
        actual.filter((x) => !expected.includes(x)),
      )
      continue
    }
    if (id === 'fetch-options' || id === 'python-lines' || id === 'literal-loads') {
      await p.locator('.evidence-toggle').click()
      const [query, cite, pattern] =
        id === 'fetch-options'
          ? ['PATCH /edit', 'src/web.ts:2', /PATCH/]
          : id === 'python-lines'
            ? ['No matching source', 'pkg/a.py:3', /missing/]
            : ['Dynamic target', 'app.ts:3', /moduleName/]
      const search = p.getByLabel('Search evidence')
      await search.fill('no-match-for-evidence')
      assert.equal(await p.locator('.facts li').count(), 0)
      await search.fill(query)
      assert.equal(await p.locator('.facts li').count(), id === 'literal-loads' ? 2 : 1)
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await p.locator('.facts').getByText(cite, { exact: true }).click()
      await p.locator('pre .focus').waitFor()
      assert.match(await p.locator('pre .focus').innerText(), pattern)
    }
    passed++
    console.log('PASS', id)
  }
  console.log(channel, passed, 'of', Object.keys(fixtures).length)
  assert.equal(passed, Object.keys(fixtures).length)
  assert.ok(traffic.every((t) => t.startsWith(url)))
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server.close()
}
