import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
import { fileURLToPath } from 'node:url'

const source = await build({
  stdin: {
    contents:
      "export {AnalysisController} from './state/AnalysisController';export {documents} from './exports/documents';export {symbolGraph} from './symbols/model';export {AnalysisSession} from './engine/AnalysisSession'",
    resolveDir: fileURLToPath(new URL('../src/browser/', import.meta.url)),
    loader: 'ts',
  },
  format: 'esm',
  platform: 'node',
  bundle: true,
  write: false,
})
const { AnalysisController, AnalysisSession, documents, symbolGraph } = await import(
  'data:text/javascript;base64,' + Buffer.from(source.outputFiles[0].contents).toString('base64')
)
const zip = { kind: 'zip', file: { name: 'test.zip' } }
const github = { kind: 'github', url: 'https://github.com/example/repo' }
function report(name = 'A') {
  return {
    name,
    evidence: {
      findings: [
        {
          kind: 'unresolved',
          label: 'Package or alias',
          basis: 'Static import resolution',
          path: 'src/main.ts',
          line: 1,
        },
      ],
      manifestsRead: 0,
      manifestsSkipped: 0,
      limited: false,
    },
    listed: 4,
    index: {
      hidden: 0,
      files: [
        { path: 'src/main.ts', size: 1, status: 'parsed' },
        { path: 'src/helper.ts', size: 1, status: 'parsed' },
        { path: 'missing.ts', size: 1, status: 'skipped', reason: 'unavailable' },
        { path: 'README.md', size: 1, status: 'unsupported' },
      ],
    },
    eligible: 3,
    fetched: 2,
    files: [
      {
        path: 'src/main.ts',
        lineCount: 32,
        language: 'typescript',
        symbols: [{ name: 'main', line: 2, kind: 'function_declaration' }],
      },
      { path: 'src/helper.ts', lineCount: 32, language: 'typescript', symbols: [] },
    ],
    edges: [{ source: 'src/main.ts', target: 'src/helper.ts', line: 1 }],
    partial: true,
    issues: { unavailable: 1 },
    unknown: 1,
  }
}
test('portable round trip keeps evidence without source, runtime and private session fields', async () => {
  const r = report()
  Object.assign(r, { source: 'SECRET', workerHeap: 44, warning: 'PRIVATE', url: 'TOKEN' })
  const session = new AnalysisSession({}, zip, r)
  const bytes = session.exportPortable()
  assert.doesNotMatch(bytes, /SECRET|PRIVATE|TOKEN|workerHeap|warning/)
  const c = new AnalysisController({})
  await c.start({ kind: 'portable', file: new Blob([bytes]) })
  const state = c.snapshot()
  assert.equal(state.status, 'ready')
  assert.equal(state.session.getRepositorySnapshot().capabilities.sourceExcerpts, false)
  assert.equal(state.session.exportPortable(), bytes)
  assert.deepEqual(state.session.getDependencies(), session.getDependencies())
  await c.select('src/main.ts', 2)
  assert.equal(c.snapshot().excerpt, undefined)
  c.clear()
  assert.throws(() => state.session.exportPortable())
})
test('invalid JSON, malformed UTF-8 and future versions fail without fallback requests', async () => {
  const c = new AnalysisController({})
  for (const file of [
    new Blob(['{']),
    new Blob([new Uint8Array([255])]),
    new Blob(['{"format":"archon.analysis.v2"}']),
    new Blob([' '.repeat(9 * 1024 * 1024), '{']),
  ]) {
    await c.start({ kind: 'portable', file })
    assert.equal(c.snapshot().status, 'error')
    assert.ok(['invalid-report', 'input'].includes(c.snapshot().code))
  }
})
test('reject nested extras, unsafe paths, inconsistent references and invalid types', async () => {
  for (const change of [
    (r) => (r.files[0].text = 'SOURCE'),
    (r) => (r.index.files[0].path = '../escape'),
    (r) => (r.index.files[0].path = '.env'),
    (r) => (r.files[0].language = 'python'),
    (r) => (r.edges[0].target = 'unknown'),
    (r) => (r.evidence.findings[0].value = 'PRIVATE'),
    (r) => (r.evidence.findings[0].basis = {}),
    (r) =>
      r.evidence.findings.push({
        kind: 'variable',
        path: 'src/main.ts',
        line: 1,
        label: 'KEY=PRIVATE',
        basis: 'process.env reference',
      }),
    (r) =>
      r.evidence.findings.push({
        kind: 'request',
        path: 'src/main.ts',
        line: 1,
        label: 'GET /?q=SECRET',
        basis: 'fetch',
      }),
    (r) => (r.issues = JSON.parse('{"__proto__":1}')),
    (r) => (r.edges[0].line = 999),
    (r) => (r.files[0].symbols[0].name = 'bad\nname'),
  ]) {
    const data = report()
    change(data)
    const c = new AnalysisController({})
    await c.start({
      kind: 'portable',
      file: new Blob([JSON.stringify({ format: 'archon.analysis.v1', data })]),
    })
    assert.equal(c.snapshot().status, 'error', String(change))
  }
})
test('cancel while reading a portable session discards the late result', async () => {
  const c = new AnalysisController({})
  let finish
  const task = c.start({
    kind: 'portable',
    file: { size: 100, arrayBuffer: () => new Promise((resolve) => (finish = resolve)) },
  })
  c.cancel()
  finish(new TextEncoder().encode(new AnalysisSession({}, zip, report()).exportPortable()))
  await task
  assert.equal(c.snapshot().status, 'cancelled')
})
test('reports are deterministic, conditional, inert and coverage aware', () => {
  const r = report('name\`![remote](https://example.org)<img>')
  const s = new AnalysisSession({}, zip, r).getRepositorySnapshot()
  const graph = symbolGraph(s)
  const files = documents(s, graph)
  assert.equal(files.length, 5)
  assert.deepEqual(documents(s, graph), files)
  for (const f of files) {
    assert.match(f.markdown, /Partial coverage/)
    assert.doesNotMatch(f.markdown, /<img>|name\`!/)
  }
  assert.match(files.find((f) => f.name === 'ARCHITECTURE.md').markdown, /src\/main.ts:1/)
  assert.match(files.find((f) => f.name === 'INSTALLATION.md').markdown, /unverified/)
})
test('long reports retain every entry and include detected routes', () => {
  const r = report()
  r.evidence.findings.push(
    ...Array.from({ length: 151 }, (_, i) => ({
      kind: 'route',
      path: 'src/main.ts',
      line: 1,
      label: 'GET /' + i,
      basis: 'Express registration',
    })),
  )
  const s = new AnalysisSession({}, zip, r).getRepositorySnapshot()
  const api = documents(s, symbolGraph(s)).find((f) => f.name === 'API_DOCUMENTATION.md')
  assert.doesNotMatch(api.markdown, /Showing 150 of 151/)
  assert.match(api.markdown, /GET \/150/)
})

test('50,000 definitions round-trip above 8 MiB and Markdown includes the final entry', async () => {
  const r = report()
  r.files[0].symbols = Array.from({ length: 50000 }, (_, i) => ({
    name: 'x'.repeat(165) + i,
    kind: 'function_declaration',
    line: 2,
  }))
  const session = new AnalysisSession({}, zip, r)
  const json = session.exportPortable()
  const file = new Blob([json])
  assert.ok(file.size > 8 * 1024 * 1024)
  const controller = new AnalysisController({})
  await controller.start({ kind: 'portable', file })
  const state = controller.snapshot()
  assert.equal(state.status, 'ready')
  assert.equal(state.session.exportPortable(), json)
  assert.equal(state.session.getRepositorySnapshot().capabilities.sourceExcerpts, false)
  controller.clear()
  const snap = session.getRepositorySnapshot()
  const doc = documents(snap, symbolGraph(snap)).find((d) => d.name === 'CODE_EXPLANATION.md')
  assert.match(doc.markdown, /xxx49999/)
})
