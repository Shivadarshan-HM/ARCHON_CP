import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const src = await build({
  stdin: {
    contents:
      "export * from './src/browser/workflow/model';export * from './src/browser/workflow/walk';export * from './src/browser/symbols/model';export * from './src/browser/engine/verifyEvidence'",
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    loader: 'ts',
  },
  platform: 'node',
  bundle: true,
  format: 'esm',
  write: false,
})
const { buildWalk, explanation, symbolGraph, workflows, stopReason, verifyEvidence } = await import(
  'data:text/javascript;base64,' + Buffer.from(src.outputFiles[0].contents).toString('base64')
)
const graph = symbolGraph({
  source_analysis: [
    {
      path: 'b.ts',
      symbols: [
        { name: 'child', line: 4, kind: 'function' },
        { name: 'parent', line: 2, kind: 'function' },
      ],
    },
    { path: 'a.ts', symbols: [{ name: 'child', line: 2, kind: 'function' }] },
  ],
  dependencies: [],
  evidence: {},
})
const route = { path: 'b.ts', line: 1, kind: 'route', label: 'POST /test', owner: 0 }
test('handler uses the original file index even after sorting and duplicate names', () => {
  const { starts } = workflows(graph, [route, { ...route, owner: undefined }])
  assert.equal(starts[0].entry, graph.entries[2])
  assert.equal(starts[1].entry, undefined)
})
test('reads stay in their own bodies in source order', () => {
  const { evidence } = workflows(graph, [
    { ...route, kind: 'request', line: 8 },
    { ...route, kind: 'variable', line: 6 },
    { ...route, kind: 'variable', owner: undefined },
    route,
  ])
  assert.equal(evidence.size, 1)
  assert.deepEqual(
    evidence.get(graph.entries[2]).map((f) => f.line),
    [6, 8],
  )
})
test('only identities on this path are cycles and traversal is bounded', () => {
  const [a, b, c] = graph.entries
  assert.equal(stopReason([a], c), undefined)
  assert.equal(stopReason([a, b], b), 'Cycle to step 2')
  assert.equal(stopReason([a, b], a), 'Cycle to step 1')
  assert.equal(stopReason([a], undefined), 'Unresolved target')
  assert.equal(stopReason(Array(500).fill(a), b), undefined)
})
test('worker rejects invalid references, cross-scope lines and unrelated finding kinds', () => {
  function verify(patch) {
    verifyEvidence(
      {
        files: [{ path: 'b.ts', lineCount: 5, symbols: [{ name: 'run', line: 2 }] }],
        unknown: 0,
        index: { files: [{ path: 'b.ts', status: 'parsed' }] },
        evidence: {
          limited: false,
          manifestsRead: 0,
          manifestsSkipped: 0,
          findings: [{ ...route, basis: 'Express registration', ...patch }],
          code: [
            {
              path: 'b.ts',
              definitions: [{ parent: null, params: [], calls: [], exported: false, end: 4 }],
            },
          ],
        },
      },
      new Map([['b.ts', 5]]),
    )
  }
  assert.doesNotThrow(() => verify({}))
  for (const patch of [
    { owner: 1 },
    { owner: -1 },
    { owner: 0.1 },
    { owner: '0' },
    { path: 'other' },
    { line: undefined },
    { kind: 'tech' },
    { kind: 'request', line: 5 },
    { kind: 'request', line: 1 },
  ])
    assert.throws(() => verify(patch))
})

test('the map distinguishes shared targets from recursion and stops at both', () => {
  const [a, b, c] = graph.entries.map((entry) => ({ ...entry, outgoing: [] }))
  const call = (target) => ({ target, site: { line: 3, name: target.name } })
  a.outgoing.push(call(b), call(c))
  b.outgoing.push(call(a), call(c))
  const steps = buildWalk({ entry: a }, new Map())
  assert.equal(steps.length, 5)
  assert.equal(steps[3].cycle, true)
  assert.equal(steps[3].revisit, steps[0])
  assert.equal(steps[4].revisit, steps[2])
  assert.ok(!steps[4].cycle)
  assert.match(explanation(steps[4]), /Another path/)
})
test('walkthrough includes false, deduplicates fetch and keeps unknown calls', () => {
  const entry = { ...graph.entries[0], info: { booleanReturn: false }, outgoing: [] }
  assert.equal(explanation(buildWalk({ entry }, new Map())[0]), 'Returns false.')
  entry.info = {}
  entry.outgoing = ['fetch', 'other'].map((name) => ({ site: { name, line: 5 } }))
  const evidence = new Map([
    [entry, [{ kind: 'request', label: 'GET /path', line: 5, path: entry.path }]],
  ])
  const steps = buildWalk({ entry }, evidence)
  assert.deepEqual(
    steps.map((s) => s.kind),
    ['function', 'request', 'unknown'],
  )
  assert.match(explanation(steps[2]), /unique definition/)
})
test('long chains can be traversed without recursive stack growth', () => {
  let entry = graph.entries[0]
  for (let i = 0; i < 12000; i++)
    entry = { ...entry, outgoing: [{ site: { line: 5 }, target: entry }] }
  assert.equal(buildWalk({ entry }, new Map()).length, 12001)
})
