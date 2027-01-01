import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const src = await build({
  entryPoints: ['../src/browser/guide/model.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
})
const { contributorIndex, resources, inScope, testing, rationale, traceStart } = await import(
  'data:text/javascript;base64,' + Buffer.from(src.outputFiles[0].contents).toString('base64')
)
function index(paths, dependencies = [], findings = []) {
  return contributorIndex({
    source_analysis: paths.map((path) => ({ path })),
    dependencies,
    index: { files: paths.map((path) => ({ path })) },
    evidence: { findings },
  }).ranked
}
const route = { kind: 'route', path: 'src/routes.ts', line: 9, label: 'GET /orders' }
const link = (source, patch = {}) => ({
  kind: 'internal',
  relation: 'imports',
  resolution_status: 'resolved',
  source,
  target: 'lib/a.ts',
  line: 4,
  ...patch,
})
test('route first, then conventional names, then imported files, with tests last', () => {
  const items = index(
    ['lib/z.ts', 'lib/a.ts', 'tests/main.py', 'src/main.ts', route.path],
    [link('lib/z.ts')],
    [route, { ...route, path: 'tests/main.py' }],
  )
  assert.deepEqual(
    items.map((i) => i.path),
    [route.path, 'src/main.ts', 'lib/a.ts', 'lib/z.ts', 'tests/main.py'],
  )
  assert.match(rationale(items[0]), /GET \/orders/)
  assert.match(rationale(items[1]), /possible entry/)
  assert.match(rationale(items[2]), /Imported by 1/)
  assert.match(rationale(items[3]), /No specific entry/)
})
test('module and exact file scopes respect boundaries', () => {
  const rows = index(['app/x.ts', 'app2/y.ts', 'app/x.tsx', 'app/sub/main.py'])
  assert.equal(inScope(rows, 'app/').length, 3)
  assert.equal(inScope(rows, 'app/x.ts').length, 1)
  assert.equal(inScope(rows, 'missing/').length, 0)
  assert.equal(index([]).length, 0)
})
test('test naming conventions exclude similar filenames', () => {
  const rows = index([
    'test_app.py',
    'a_test.py',
    'lib/x.spec.tsx',
    '__tests__/x.ts',
    'unit/a.test.js',
    'tests/helper.py',
    'testing/x.ts',
    'contest.py',
    'latest.ts',
  ])
  assert.equal(rows.filter((t) => t.test).length, 6)
  assert.match(testing(rows[0]), /No direct/)
  assert.match(testing(rows.at(-1)), /assertions/)
})
test('only resolved test importers, deduplicated with valid line evidence', () => {
  const [item] = index(
    ['lib/a.ts', 'tests/a.ts', 'tests/b.ts', 'tests/c.ts', 'tests/d.ts', 'tests/e.ts'],
    [
      link('tests/a.ts'),
      link('tests/a.ts', { line: 8 }),
      link('tests/b.ts', { kind: 'external' }),
      link('tests/c.ts', { resolution_status: 'ambiguous' }),
      link('tests/d.ts', { line: null }),
      link('tests/e.ts', { relation: 'calls' }),
      link('tests/not-here.ts'),
      link('lib/a.ts'),
    ],
  )
  assert.equal(item.importers.size, 1)
  assert.deepEqual(item.tests, [{ path: 'tests/a.ts', line: 4 }])
  assert.match(testing(item), /does not establish coverage/)
})
test('ancestor manifests and policy files stay separate from unrelated workspaces', () => {
  const files = [
    'app/package.json',
    'app2/package.json',
    'package.json',
    'app/src/README.md',
    '.github/CONTRIBUTING.md',
    'README.md',
    'app/README.md.bak',
    '.github/PULL_REQUEST_TEMPLATE.md',
    'other/CONTRIBUTING.md',
    'docs/contributing.rst',
  ]
  const paths = resources(files, 'app/src/main.ts').map((d) => d.path)
  assert.deepEqual(paths, [files[4], files[9], files[3], files[5], files[0], files[2], files[7]])
  assert.deepEqual(resources([]), [])
})
test('do not guess handlers and prefer explicit route owners', () => {
  const fn = { kind: 'function', outgoing: [] }
  const graph = { byFile: new Map([[route.path, [fn]]]) }
  const pick = (fs) => index([route.path], [], fs)[0]
  assert.equal(traceStart(pick([route]), graph), undefined)
  assert.equal(traceStart(pick([route, { ...route, owner: 0 }]), graph), fn)
  assert.equal(traceStart(pick([]), graph), fn)
})
test('optional links follow only evidence in the selected file', () => {
  const [item] = index(
    [route.path],
    [],
    [
      { path: route.path, kind: 'variable' },
      { path: route.path, kind: 'model' },
      { path: 'other.ts', kind: 'request' },
    ],
  )
  assert.equal(item.environment, true)
  assert.equal(item.model, false)
  assert.equal(item.request, false)
})
