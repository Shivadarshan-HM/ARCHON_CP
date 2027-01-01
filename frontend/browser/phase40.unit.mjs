import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents:
      "export * from '../src/browser/review/model';export * from '../src/browser/review/facts'",
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
})
const { compare, affected, health, plan, drift, mark, reviewFacts, readReferences, readPackages } =
  await import(
    'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
  )
function sample() {
  const source_analysis = ['lib.ts', 'app.ts', 'app.test.ts'].map((path) => ({ path, symbols: [] }))
  return {
    source_analysis,
    index: { files: source_analysis.map((f) => ({ path: f.path, size: 40, status: 'parsed' })) },
    review: reviewFacts(),
    repository: { structure: { directories: [] } },
    dependencies: [],
    evidence: { findings: [] },
  }
}
test('changes detect same-size body edits and unverified saved files', () => {
  const a = sample(),
    b = sample()
  a.review.marks.set('app.ts', mark('a'))
  b.review.marks.set('app.ts', mark('b'))
  assert.deepEqual(
    compare(a, b).changes.map((r) => r.kind),
    ['unverified', 'modified', 'unverified'],
  )
  b.review = undefined
  assert.equal(compare(a, b).changes[1].kind, 'unverified')
})
test('direction, route contract removal and indirect tests', () => {
  const a = sample(),
    b = sample()
  a.evidence.findings.push({ path: 'lib.ts', kind: 'route', label: 'GET /hello', line: 3 })
  a.dependencies = [
    ['app.ts', 'lib.ts'],
    ['app.test.ts', 'app.ts'],
  ].map(([source, target]) => ({
    source,
    target,
    kind: 'internal',
    resolution_status: 'resolved',
    relation: 'imports',
  }))
  b.dependencies = a.dependencies
  const result = compare(a, b)
  assert.equal(result.changes[0].risk, true)
  assert.equal(result.downstream[1].kind, 'test')
  assert.equal(compare(b, a).changes[0].risk, false)
})
test('cycles terminate with one entry per file', () => {
  const graph = new Map([
    ['a', new Set(['b'])],
    ['b', new Set(['a', 'c'])],
  ])
  assert.deepEqual(
    affected(graph, ['a']).map((r) => r.path),
    ['b', 'c'],
  )
})
test('drift returns original line, method evidence, script, variable and file hints', () => {
  const s = sample()
  readReferences(
    s.review,
    'README.md',
    'GET /hello\n[Dead](gone.ts)\n[Good](app.ts)\nREDIS_URL=NEVER_STORE\n[Site](https://example.com)',
  )
  s.evidence.findings.push({ kind: 'route', label: 'POST /hello', path: 'lib.ts', line: 19 })
  s.setupDocs = [{ path: 'README.md', command: 'npm run dev', line: 20 }]
  s.setup = [{ path: 'package.json', scripts: [] }]
  assert.deepEqual(
    drift(s).map((r) => r.line),
    [1, 2, 4, 20],
  )
  assert.equal(drift(s)[0].otherLine, 19)
  assert.ok(!JSON.stringify(s.review.refs).includes('NEVER_STORE'))
})
test('package links do not capture credentials and version ranges do not imply a mismatch', () => {
  const s = sample()
  readReferences(s.review, 'README.md', '\x60express@4.0.0\x60')
  const deps = readPackages({ dependencies: { express: '^5.0.0', foo: 'https://secret:pw@host' } })
  assert.equal(deps.get('foo'), '')
  s.review.packages.set('package.json', deps)
  assert.equal(drift(s).length, 0)
  deps.set('express', '5.0.0')
  assert.equal(drift(s).length, 1)
})
test('duplicate candidates and review hints have paths', () => {
  const s = sample()
  for (const p of ['lib.ts', 'app.ts']) s.review.marks.set(p, mark('a'.repeat(300)))
  assert.ok(
    health(s)
      .flatMap(([, rows]) => rows)
      .some((r) => r.kind === 'duplicate' && r.path === 'app.ts'),
  )
})
test('issue plan uses observed branch prefix, no match remains unknown', () => {
  const s = sample()
  readReferences(s.review, 'CONTRIBUTING.md', 'Branch feature/<name>')
  const p = plan(s, { number: 9, title: 'Fix login' }, [])
  assert.equal(p.branch, 'feature/9-fix-login')
  assert.equal(p.scope, 'Unknown')
})
