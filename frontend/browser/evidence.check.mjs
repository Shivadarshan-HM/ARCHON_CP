import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync, strToU8 } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const cases = JSON.parse(await readFile('../../tests/phase0/cases.json', 'utf8'))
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
  const out = new Set()
  for (const f of r.index.files) out.add('file ' + f.path)
  for (const f of r.files) {
    out.add(
      'language ' +
        { tsx: 'TypeScript', typescript: 'TypeScript', javascript: 'JavaScript', python: 'Python' }[
          f.language
        ],
    )
    for (const s of f.symbols) out.add('symbol ' + f.path + ':' + s.line + ' ' + s.name)
  }
  for (const e of r.edges) out.add('imports ' + e.source + ' ' + e.target)
  for (const f of r.evidence.findings) {
    assert.ok(Object.hasOwn(files, f.path), f.path)
    if (f.line !== undefined) assert.ok(f.line > 0 && f.line <= files[f.path].split('\n').length)
    const suffix = ['request', 'route', 'variable'].includes(f.kind)
      ? ' ' + f.path + ':' + f.line
      : ''
    out.add(f.kind + ' ' + (f.kind === 'cycle' ? f.label.split(' · ').join(' ') : f.label) + suffix)
  }
  return { r, out }
}
try {
  let count = 0,
    negative = 0
  const misses = []
  for (const [id, c] of Object.entries(cases)) {
    const { r, out } = await run(c.files)
    if (id === 'monorepo') {
      await p.locator('.evidence-toggle').click()
      const tech = p.locator('.tech-list button').first()
      await tech.click()
      assert.ok(await p.locator('.facts li').count())
      assert.equal(await p.locator('.facts li:not([data-kind=tech])').count(), 0)
      await p.locator('.facts').getByText('Clear search').click()
      await p.locator('.kinds').getByText(/Route/).click()
      assert.match(await p.locator('.facts li').innerText(), /FastAPI registration/)
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await p.getByText('api/main.py:3', { exact: true }).click()
      await p.locator('pre .focus').waitFor()
      assert.match(await p.locator('pre .focus').innerText(), /@app.get/)
      await p.locator('.evidence-toggle').click()
      await p
        .locator('.kinds')
        .getByText(/Request/)
        .click()
      await p.getByText('web/App.tsx:2', { exact: true }).click()
      await p.locator('pre .focus').waitFor()
      assert.match(await p.locator('pre .focus').innerText(), /fetch/)
    }
    for (const fact of c.expected) {
      if (!out.has(fact)) misses.push(id + ' missing ' + fact)
      else count++
    }
    for (const fact of c.forbidden) {
      const bad = fact.startsWith('leak ')
        ? JSON.stringify(r).includes(fact.slice(5))
        : out.has(fact)
      if (bad) misses.push(id + ' forbidden ' + fact)
      else negative++
    }
    console.log(id, c.expected.filter((f) => out.has(f)).length, c.expected.length)
  }
  console.log(channel, count, negative, misses)
  assert.deepEqual(misses, [])
  const { r } = await run({
    'bad.py':
      "import os\n# @app.get('/lie')\ntext=\"os.getenv('LIE')\"\n@app.get('/lie')\ndef f(): pass",
    'bad.ts':
      "const note=\"fetch('/fake')\"; obj.get('/lie',run); fetch(path); fetch('/x',{method:'POST'});",
    'package.json': '{"description":"react","scripts":{"start":"express"}}',
    'requirements.txt': '# torch\nnotfastapi\n',
    'node_modules/ui/package.json': '{"dependencies":{"react":"1"}}',
    'README.md': 'Express, Flask, react, torch',
    'nested/package.json': '{broken',
    'credentials.py': 'PHASE0_EXCLUDED',
  })
  assert.deepEqual(r.evidence.findings.map((f) => f.label).sort(), [
    'External or missing module',
    'POST /x',
    'Python',
    'TypeScript',
  ])
  assert.equal(r.evidence.manifestsSkipped, 1)
  assert.equal(r.evidence.manifestsRead, 2)
  const links = await run({
    'a.ts':
      "import './b'\nimport './c'\nimport '../absent'\nimport 'lib'\nimport './missing'\nimport './ok'\n",
    'b.ts': 'export const a=1',
    'b.js': 'export const x=1',
    'c.ts': 'const =',
    'ok.ts': 'export const x=1',
  })
  assert.deepEqual(links.r.edges, [{ source: 'a.ts', target: 'ok.ts', line: 6 }])
  assert.deepEqual(
    links.r.evidence.findings.filter((f) => f.kind === 'unresolved').map((f) => [f.line, f.label]),
    [
      [1, 'Ambiguous target'],
      [2, 'Target skipped'],
      [3, 'Outside repository'],
      [4, 'Package or alias'],
      [5, 'No matching source'],
    ],
  )
  assert.equal(links.r.unknown, 5)
  const graph = await run({
    'a.py': 'import b',
    'b.py': 'import c',
    'c.py': 'import a',
    'd.py': 'import a',
    'e.py': 'import e',
  })
  assert.deepEqual(
    graph.r.evidence.findings
      .filter((f) => f.kind === 'cycle')
      .map((f) => f.label)
      .sort(),
    ['a.py · b.py · c.py', 'e.py'],
  )
  const shadow = await run({
    'test.ts': "function stub(fetch: any,process: any){fetch('/fake');return process.env.FAKE}",
    'app.py': "import os\ndef demo(os):\n    return os.getenv('NOT_REAL')",
    'app.js':
      "import express from 'express'; const app=express();app.get('/setting' /* no handler */)",
  })
  assert.ok(
    !shadow.r.evidence.findings.some((f) => ['request', 'route', 'variable'].includes(f.kind)),
  )
  const many = await run(
    Object.fromEntries(
      Array.from({ length: 65 }, (_, i) => [
        'app' + i + '/package.json',
        '{"dependencies":{"next":"1"}}',
      ]),
    ),
  )
  assert.equal(many.r.evidence.manifestsRead, 65)
  assert.equal(many.r.evidence.manifestsSkipped, 0)
  await p.locator('.evidence-toggle').click()
  assert.equal(await p.locator('.facts li').count(), 20)
  await p.locator('.facts').getByRole('button', { name: 'Next', exact: true }).click()
  assert.match(await p.locator('.facts .pages').innerText(), /2 \/ 4/)
  const env = await run({
    'src/config.ts': "const mode=process.env.MODE || 'HIDDEN_DEFAULT';",
    'package.json': '{"dependencies":{"react":"HIDDEN_VERSION"}}',
  })
  assert.ok(env.out.has('variable MODE src/config.ts:1'))
  assert.doesNotMatch(JSON.stringify(env.r), /HIDDEN_/)
  assert.ok(traffic.every((t) => t.startsWith(url)))
  assert.deepEqual(errors, [])
  console.log(
    'PASS negative controls, metadata filtering, unresolved imports, evidence lines, cycles, local traffic',
  )
} finally {
  await browser.close()
  server.close()
}
