import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents:
      "export * from '../src/browser/understand/model';export * from '../src/browser/understand/setup'",
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
})
const {
  featurePath,
  catalog,
  searchHits,
  related,
  story,
  setupRows,
  packageSetup,
  documentedCommands,
} = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)
const empty = {
  source_analysis: [],
  repository: { name: 'empty', detected_languages: [] },
  coverage: { parsed: 0 },
  index: { files: [] },
  dependencies: [],
  evidence: { findings: [] },
}
const flow = { starts: [], links: { requests: new Map() } }
const graph = { entries: [], byFile: new Map() }
test('empty report never fabricates a path, command or source', () => {
  const hits = catalog(empty, graph, flow)
  assert.deepEqual(hits, [])
  assert.deepEqual(setupRows(empty), [])
  assert.equal(story(empty, hits, flow).length, 6)
  assert.ok(story(empty, hits, flow).every((f) => !f.rows.length))
})
test('setup allowlist drops script bodies, shell additions and arbitrary runtime strings', () => {
  const pkg = packageSetup('package.json', {
    engines: { node: 'SENSITIVE' },
    scripts: { dev: 'SENSITIVE', SENSITIVE: 'SENSITIVE' },
    packageManager: 'yarn@4.0.1',
  })
  assert.deepEqual(pkg.scripts, ['dev'])
  assert.equal(pkg.manager, 'yarn')
  assert.ok(!JSON.stringify(pkg).includes('SENSITIVE'))
  assert.deepEqual(
    documentedCommands(
      'README.md',
      'npm run dev && echo SENSITIVE\n$ yarn install\nyarn install\npnpm run dev;',
    ),
    [{ path: 'README.md', line: 2, command: 'yarn install' }],
  )
})
test('conflicting package managers suppress inferred commands within the same package', () => {
  const files = [
    'package.json',
    'pnpm-lock.yaml',
    'yarn.lock',
    'sub/requirements.txt',
    'app/package.json',
    'app/bun.lock',
  ].map((path) => ({ path }))
  const rows = setupRows({ ...empty, index: { files } })
  assert.ok(rows.some((r) => r.label === 'Check package manager'))
  assert.deepEqual(
    rows.filter((r) => r.command).map((r) => r.command),
    ['python -m pip install -r requirements.txt', 'bun install'],
  )
})
test('documented missing script and service configuration hints retain evidence', () => {
  const s = {
    ...empty,
    index: { files: [{ path: 'package.json' }] },
    setup: [packageSetup('package.json', {})],
    setupDocs: documentedCommands('README.md', 'npm run dev'),
    evidence: { findings: [{ kind: 'variable', label: 'REDIS_URL', path: 'server.ts', line: 3 }] },
  }
  assert.ok(setupRows(s).some((r) => r.note.includes('README.md:1')))
  assert.ok(setupRows(s).some((r) => r.path === 'server.ts:3' && r.note === 'REDIS_URL'))
})
test('structured queries use label and path, prefer exact results and include cached issues', () => {
  const hits = catalog(empty, graph, flow, { manual: [{ id: 'manual', title: 'Login failed' }] })
  hits.push(
    { kind: 'function', title: 'LoginFlow', path: 'src/web.ts' },
    { kind: 'function', title: 'Login', path: 'src/app.ts' },
  )
  assert.equal(searchHits(hits, 'FUNCTION:login')[0].title, 'Login')
  assert.equal(searchHits(hits, 'login web', true).length, 0)
  assert.equal(searchHits(hits, 'login web')[0].title, 'LoginFlow')
  assert.equal(searchHits(hits, 'issue:failed')[0].status, 'pasted')
  assert.deepEqual(searchHits(hits, 'api:login'), [])
})
test('related tests require resolved imports, unrelated variables are excluded', () => {
  const edge = {
    source: 'auth.spec.ts',
    target: 'auth.ts',
    line: 3,
    kind: 'internal',
    relation: 'imports',
    resolution_status: 'resolved',
  }
  const rows = related(
    {
      ...empty,
      dependencies: [edge, { ...edge, resolution_status: 'unknown' }],
      evidence: { findings: [{ kind: 'variable', path: 'elsewhere.ts', label: 'OTHER' }] },
    },
    { path: 'auth.ts' },
    [],
  )
  assert.deepEqual(
    rows.map((r) => [r.kind, r.line]),
    [['test', 3]],
  )
})

test('feature path stays on the selected request in a multi-request function', () => {
  const entry = { name: 'load', path: 'app.ts', line: 1, outgoing: [] }
  const a = { path: 'app.ts', kind: 'request', label: 'GET /me', line: 2 }
  const b = { ...a, label: 'GET /articles', line: 3 }
  const data = {
    evidence: new Map([[entry, [a, b]]]),
    links: { database: new Map(), requests: new Map() },
  }
  const trace = featurePath({ entry }, data, b)
  assert.deepEqual(
    trace.path.map((n) => n.title),
    ['load()', 'GET /articles'],
  )
  assert.equal(trace.steps.length, 2)
})
