import { chromium } from 'playwright-core'
import { preview } from './serve.mjs'
import { zipSync, strToU8 } from 'fflate'
import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import os from 'node:os'
import { performance } from 'node:perf_hooks'

const channel = process.env.BROWSER_CHANNEL || 'chrome'
const live = process.argv.includes('--live')
const browser = await chromium.launch({
  channel,
  headless: true,
  args: ['--enable-precise-memory-info'],
})
const { server, url } = await preview()
const page = await browser.newPage({
  viewport: { width: 1220, height: 860 },
  serviceWorkers: 'block',
})
page.setDefaultTimeout(15000)
const errors = [],
  traffic = [],
  failures = []
const results = {
  browser: browser.version(),
  channel,
  cpu: os.cpus()[0].model,
  threads: os.cpus().length,
  ramGiB: Math.round(os.totalmem() / 2 ** 30),
  checks: [],
  fixtures: {},
  benchmarks: [],
}
page.on('pageerror', (e) => errors.push(e.message))
page.on('request', (req) => traffic.push([req.method(), req.url()]))
page.on('requestfailed', (req) => failures.push([req.url(), req.failure().errorText]))
// Observe the actual worker messages without injecting results.
await page.addInitScript(() => {
  const Native = window.Worker
  window.Worker = class extends Native {
    constructor(...args) {
      super(...args)
      this.addEventListener('message', ({ data }) => {
        if (data.result) window.observed = data.result
      })
    }
  }
  window.addEventListener('analysis-complete', (event) => {
    window.metrics = event.detail
  })
  window.ticks = []
  let last = performance.now()
  setInterval(() => {
    const t = performance.now()
    window.ticks.push(t - last)
    last = t
  }, 16)
})
const fixtures = JSON.parse(await readFile('../tests/phase0/cases.json', 'utf8'))
function zip(files, level = 6) {
  return Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([path, source]) => [
          'fixture/' + path,
          typeof source === 'string' ? strToU8(source) : source,
        ]),
      ),
      { level },
    ),
  )
}
function check(label) {
  results.checks.push(label)
  console.log('OK', label)
}
const input = page.locator('#picker')
const status = page.locator('#status')
async function upload(buffer) {
  await input.setInputFiles({ name: 'fixture.zip', mimeType: 'application/zip', buffer })
}
async function submit(value) {
  await page.locator('input[type=url]').fill(value)
  await page.locator('button[type=submit]').click()
}
async function finish(expected = 'done') {
  await page.waitForSelector('[data-state=done],[data-state=error]', { timeout: 96000 })
  const state = await status.getAttribute('data-state')
  const label = await status.textContent()
  if (expected) assert.equal(state, expected, label)
  return label
}
async function inspect(files) {
  await upload(zip(files))
  await finish()
  return page.evaluate(() => window.observed)
}
function facts(report) {
  return new Set([
    ...report.edges.map((e) => 'imports ' + e.source + ' ' + e.target),
    ...report.files.flatMap((f) =>
      f.symbols.map((s) => 'symbol ' + f.path + ':' + s.line + ' ' + s.name),
    ),
  ])
}

async function localTests() {
  for (const [id, c] of Object.entries(fixtures)) {
    const r = await inspect(c.files)
    const wanted = c.expected.filter((x) => /^(imports|symbol) /.test(x))
    const actual = facts(r)
    assert.deepEqual(
      wanted.filter((f) => !actual.has(f)),
      [],
      id,
    )
    assert.ok(!JSON.stringify(r).includes('PHASE0_EXCLUDED'))
    if (id === 'configuration')
      assert.deepEqual(
        r.files.map((f) => f.path),
        ['config.py'],
      )
    const links = r.edges.map((e) => e.source + ':' + e.line + ' -> ' + e.target)
    results.fixtures[id] = { parsed: r.files.length, expected: wanted.length, links }
    if (id === 'python' || id === 'typescript') {
      assert.equal(r.edges[0].line, 1)
      assert.equal(await page.locator('#scene line').count(), 1)
      await page.locator('#facts button').first().click()
      assert.equal(await page.locator('#files').inputValue(), r.edges[0].target)
      await page.locator('#rotate').click()
      await page.locator('#scene g[data-path]').first().click()
    }
  }
  check('11 Phase 0 fixtures, symbols, directed imports, source lines and inspector')
  const mix = await inspect({
    'pkg/api.py': 'from .model import A\n',
    'pkg/model.py': 'class A: pass',
    'a.ts': 'import {f} from "./b"\n// import x from "./no"\n',
    'b.ts': 'export const f = () => 1',
    'no.ts': 'export const x = 1',
    'bad.py': 'def bad(:',
    'a.key': 'ignore',
    'raw.py': new Uint8Array([0, 1]),
    'wrong.ts': new Uint8Array([255]),
    'large.ts': ' '.repeat(262145),
    'node_modules/lib.js': 'alert(1)',
    'synthetic.py': 'raise RuntimeError("never execute")',
    'test.js': 'throw Error("never execute")',
    'client.ts': 'import x from "./missing"',
    'mal.ts': 'import x from "./nope"',
    '<img onerror=alert(1)>.py': 'pass',
  })
  assert.equal(mix.edges.length, 2)
  assert.equal(mix.partial, true)
  assert.equal(mix.unknown, 2)
  assert.deepEqual(mix.issues, {
    'syntax or complexity': 1,
    binary: 1,
    'invalid UTF-8': 1,
    'size limit': 1,
  })
  assert.equal(await page.locator('img').count(), 0)
  assert(!mix.files.some((f) => f.path.includes('node_modules')))
  check(
    'mixed archive, relative paths, ignored dependencies, malformed, oversized, binary, UTF-8 and inert inputs',
  )
  const linked = Buffer.from(
    zipSync({
      'r/shortcut.py': [strToU8('other.py'), { os: 3, attrs: 0o120777 * 65536 }],
      'r/other.py': strToU8('pass'),
    }),
  )
  await upload(linked)
  await finish()
  assert.deepEqual(await page.locator('#files option').allTextContents(), ['other.py'])
  const src = await inspect({
    'src/lib/mod.py': 'def fn(): pass',
    'tests/case.py': 'from lib.mod import fn',
  })
  assert.equal(src.edges[0].target, 'src/lib/mod.py')
  check('symlinks skipped without following and src-layout import resolved')
  const ambiguous = await inspect({
    'a.ts': "import {b} from './b'",
    'b.ts': 'export const b=0',
    'b.js': 'export const b=0',
  })
  assert.equal(ambiguous.edges.length, 0)
  assert.equal(ambiguous.unknown, 1)
  await inspect({ 'README.md': 'empty project' })
  assert.equal(await page.locator('#scene line').count(), 0)
  check('ambiguous link suppressed and unsupported-only project clears graph')
  const stored = zip({ 'a.py': 'def example(): pass' }, 0)
  await upload(stored)
  await finish()
  stored[stored.indexOf('example')] ^= 1
  for (const [data, pattern] of [
    [stored, /integrity/],
    [Buffer.from('bad'), /ZIP/],
    [zip({ '../escape.py': 'x' }), /path/],
    [zip({ 'file.py': 'x', '/bad.ts': 'hi' }), /path/],
    [
      zip(Object.fromEntries(Array.from({ length: 5001 }, (_, i) => [i + '.py', 'pass'])), 0),
      /5,000/,
    ],
  ]) {
    await upload(data)
    assert.match(await finish('error'), pattern)
  }
  check('stored ZIP, bad CRC, invalid ZIP, unsafe paths and file-count cap')
  for (const u of [
    'https://github.com.example.org/a/b',
    'https://github.com/user/repo/issues',
    'https://user@github.com/a/b',
    'https://github.com/../repo',
  ]) {
    await submit(u)
    await finish('error')
  }
  check('invalid GitHub hosts, credentials, paths and segments rejected')
  await page.setViewportSize({ width: 375, height: 812 })
  await inspect(fixtures.python.files)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.locator('#clear').click()
  assert.equal(await page.locator('#files option').count(), 0)
  assert.equal(await page.locator('#scene g').count(), 0)
  await page.reload()
  assert(await page.locator('#results').isHidden())
  assert.deepEqual(
    await page.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      (await indexedDB.databases()).length,
    ]),
    [0, 0, 0],
  )
  await page.setViewportSize({ width: 1220, height: 860 })
  check('375px layout, clear, reload and no persistent app storage')
}

function chain(n) {
  const files = {}
  for (let i = 0; i < n; i++) {
    const k = i % 2 ? 'ts' : 'py'
    const head =
      i >= 2
        ? k === 'py'
          ? 'from m' + (i - 2) + ' import f\n'
          : "import {f as prev} from './m" + (i - 2) + "'\n"
        : ''
    files['m' + i + '.' + k] =
      head +
      (k === 'py' ? 'def f(x):\n    return x + 1\n' : 'export function f(x:number) {return x+1}\n')
  }
  return zip(files)
}
async function bench() {
  for (const n of [10, 100, 500, 1000, 5000]) {
    const bytes = chain(n)
    if (n === 5000) {
      await upload(bytes)
      await page.waitForFunction(() =>
        document.querySelector('#status').innerText.startsWith('Parsing sources'),
      )
      const start = performance.now()
      await page.locator('#cancel').click()
      assert.equal(await status.textContent(), 'Analysis cancelled.')
      results.cancelMs = Math.round(performance.now() - start)
      await inspect(fixtures.python.files)
      assert.equal(await page.locator('#files option').count(), 2)
      check('cancel active 5,000-file worker and immediately replace input')
    }
    await page.evaluate(() => {
      window.ticks = []
    })
    await upload(bytes)
    await finish()
    await page.waitForTimeout(60)
    const rec = await page.evaluate(() => ({
      ...window.metrics,
      maxHeartbeatGapMs: Math.max(0, ...window.ticks),
      mainHeap: performance.memory?.usedJSHeapSize,
    }))
    assert.equal(rec.files, n)
    assert.equal(rec.edges, n - 2)
    assert.equal(rec.partial, false)
    for (const key of Object.keys(rec))
      if (typeof rec[key] === 'number') rec[key] = Math.round(rec[key] * 10) / 10
    if (n > 80) {
      assert.equal(await page.locator('#files option').count(), 80)
      await page.locator('#next').click()
      assert.equal(await page.locator('#files').inputValue(), 'm80.py')
      await page.locator('#prev').click()
    }
    results.benchmarks.push(rec)
    console.log('tier', n, rec.elapsedMs, rec.maxHeartbeatGapMs)
  }
  check('all five synthetic sizes, exact chain counts')
}

async function remoteTests() {
  // These intercepts are confined to tests. No stub is shipped with the page.
  const api = 'https://api.github.com/repos/fixture/test'
  let mode = 'rate',
    reads = 0
  await page.route('https://codeload.github.com/**', (r) => r.abort())
  await page.route(api + '**', async (r) => {
    const path = r.request().url().slice(api.length)
    const headers = { 'Access-Control-Allow-Origin': '*' }
    if (mode === 'rate') return r.fulfill({ status: 403, headers })
    if (mode === 'missing') return r.fulfill({ status: 404, headers })
    if (!path) return r.fulfill({ json: { default_branch: 'main' }, headers })
    if (path.startsWith('/commits/')) return r.fulfill({ json: { sha: 'a'.repeat(40) }, headers })
    if (path.startsWith('/git/trees/'))
      return r.fulfill({
        json: {
          truncated: mode === 'truncated',
          tree: Array.from({ length: 21 }, (_, i) => ({
            type: 'blob',
            mode: '100644',
            size: 4,
            path: i + '.py',
            sha: i.toString(16).padStart(40, '0'),
          })),
        },
        headers,
      })
    reads++
    return r.fulfill({ status: mode === 'interrupt' ? 429 : 200, body: 'pass', headers })
  })
  for (mode of ['rate', 'missing', 'truncated', 'limit', 'interrupt']) {
    reads = 0
    await submit('https://github.com/fixture/test')
    if (mode === 'rate' || mode === 'missing') {
      await finish('error')
      continue
    }
    await finish()
    const r = await page.evaluate(() => window.observed)
    assert(r.partial)
    assert.equal(reads, mode === 'interrupt' ? 1 : 20)
    assert.equal(r.files.length, mode === 'interrupt' ? 0 : 20)
    if (mode === 'truncated') assert.match(r.warning, /truncated/)
  }
  await page.unrouteAll({ behavior: 'wait' })
  check(
    'controlled 403, 404, ZIP failure, truncated tree, 20-file limit and interrupted blob requests',
  )
}

async function publicRepo(name) {
  const start = traffic.length
  await submit('https://github.com/' + name)
  const state = await finish(null)
  const r = await page.evaluate(() => window.metrics)
  if ((await status.getAttribute('data-state')) !== 'done') return { name, state }
  assert.match(r.commit, /^[0-9a-f]{40}$/)
  const normalize = (x) =>
    JSON.stringify({
      files: x.files.sort((a, b) => a.path.localeCompare(b.path)),
      edges: x.edges.map((e) => JSON.stringify(e)).sort(),
    })
  const first = normalize(await page.evaluate(() => window.observed))
  const result = {
    ...r,
    requests: traffic.slice(start).filter(([, u]) => !u.startsWith(url)).length,
  }
  // Independent archive comparison simulates a user downloading a ZIP.
  // This is not a proxy or a runtime fallback. The page receives a File input.
  try {
    const response = await page.request.get(
      'https://codeload.github.com/' + name + '/zip/' + r.commit,
      { timeout: 20000, maxRedirects: 0 },
    )
    if (!response.ok()) throw Error('archive status ' + response.status())
    const body = await response.body()
    if (body.length > 24 * 1024 * 1024) throw Error('archive too large')
    await upload(body)
    await finish()
    const zipReport = await page.evaluate(() => window.observed)
    result.zip = {
      bytes: body.length,
      listed: zipReport.listed,
      eligible: zipReport.eligible,
      parsed: zipReport.files.length,
      sameGraph: first === normalize(zipReport),
    }
  } catch (e) {
    result.comparison = e.message.slice(0, 120)
  }
  return result
}
try {
  await page.goto(url)
  if (!live) {
    await localTests()
    await bench()
    const unexpected = traffic.filter(
      ([method, u]) =>
        method !== 'GET' ||
        !u.startsWith(url) ||
        !/^([a-z-]+\.(js|wasm|css))?$/.test(u.slice(url.length)),
    )
    assert.deepEqual(unexpected, [])
    results.localAssets = [...new Set(traffic.map(([, u]) => u.slice(url.length)))]
    check('only local static GET requests during ZIP analysis')
    await remoteTests()
  } else {
    results.live = []
    for (const name of ['pypa/sampleproject', 'sindresorhus/is']) {
      const item = await publicRepo(name)
      console.log(item)
      results.live.push(item)
    }
    results.networkFailures = failures
  }
  assert.deepEqual(errors, [])
  assert(
    traffic.every(
      ([m, u]) =>
        m === 'GET' && (u.startsWith(url) || /^https:\/\/(api|codeload)\.github\.com\//.test(u)),
    ),
  )
  check('no unexpected origins or page errors')
  if (process.argv.includes('--record')) {
    await writeFile(
      (live ? 'live' : channel) + '-results.json',
      JSON.stringify(results, null, 2) + '\n',
    )
  }
  if (live)
    assert(
      results.live.every((r) => r.zip?.sameGraph && !r.partial),
      'Live comparison incomplete',
    )
} finally {
  await browser.close()
  server.close()
}
