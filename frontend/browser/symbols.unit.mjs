import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const src = await build({
  stdin: {
    contents:
      "export * from './src/browser/symbols/model';export * from './src/browser/engine/verifyEvidence'",
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    loader: 'ts',
  },
  platform: 'node',
  bundle: true,
  format: 'esm',
  write: false,
})
const { symbolGraph, findSymbols, verifyEvidence } = await import(
  'data:text/javascript;base64,' + Buffer.from(src.outputFiles[0].contents).toString('base64')
)
const symbol = (name, kind = 'function') => ({ name, line: 2, kind })
const call = (name) => ({ name, line: 3 })
const def = (calls = [], parent = null) => ({ calls, parent, end: 4, params: [], exported: false })
function graph(names, definitions) {
  return symbolGraph({
    source_analysis: [{ path: 'src/a.ts', symbols: names }],
    evidence: { code: [{ path: 'src/a.ts', definitions }] },
    dependencies: [],
  })
}
test('parameter shadowing, duplicate definitions and recursion', () => {
  const result = graph(
    ['render', 'build', 'build', 'log'].map((n) => symbol(n)),
    [
      { ...def([call('build'), call('log'), call('render')]), params: ['log'] },
      def(),
      def(),
      def(),
    ],
  )
  assert.equal(result.matched, 1)
  assert.equal(result.sites, 3)
  assert.equal(result.entries[0].outgoing[2].target, result.entries[0])
})
test('methods resolve within a class, preserving separate same-name definitions', () => {
  const result = graph(
    [symbol('One', 'class'), symbol('read'), symbol('two', 'class'), symbol('read')],
    [def(), def([{ ...call('read'), receiver: 'this' }], 0), def(), def([], 2)],
  )
  assert.equal(result.matched, 1)
  assert.equal(result.entries[1].incoming.length, 1)
  assert.equal(findSymbols(result.entries, 'src/', 'one.read', 'method').length, 1)
  assert.equal(findSymbols(result.entries, 'src/a.tsx', '', '').length, 0)
})
test('named imports need an unambiguous resolved edge and direct export', () => {
  const snapshot = {
    source_analysis: [
      { path: 'a', symbols: [symbol('one')] },
      { path: 'b', symbols: [symbol('two')] },
    ],
    evidence: {
      code: [
        {
          path: 'a',
          definitions: [def([{ ...call('alias'), binding: { line: 1, name: 'two' } }])],
        },
        { path: 'b', definitions: [def()] },
      ],
    },
    dependencies: [],
  }
  assert.equal(symbolGraph(snapshot).matched, 0)
  snapshot.dependencies.push({
    source: 'a',
    target: 'b',
    line: 1,
    kind: 'internal',
    resolution_status: 'resolved',
    relation: 'imports',
  })
  assert.equal(symbolGraph(snapshot).matched, 0)
  snapshot.evidence.code[1].definitions[0].exported = true
  assert.equal(symbolGraph(snapshot).matched, 1)
  snapshot.dependencies.push(snapshot.dependencies[0])
  assert.equal(symbolGraph(snapshot).matched, 0)
})
test('worker boundaries reject impossible ranges and unsafe call metadata', () => {
  function check(info) {
    const file = { path: 'a', lineCount: 5, symbols: [symbol('one')] }
    verifyEvidence(
      {
        files: [file],
        unknown: 0,
        index: { files: [] },
        evidence: {
          findings: [],
          limited: false,
          manifestsRead: 0,
          manifestsSkipped: 0,
          code: [{ path: 'a', definitions: [info] }],
        },
      },
      new Map([['a', 5]]),
    )
  }
  assert.doesNotThrow(() => check(def([call('ok')])))
  for (const patch of [
    { end: 1 },
    { end: 6 },
    { parent: 0 },
    { params: ['secret=123'] },
    { calls: [call('invalid()')] },
    { calls: [{ name: 'fn', line: 5 }] },
    { calls: [{ ...call('fn'), binding: { name: 'ok', line: 0 } }] },
  ])
    assert.throws(() => check({ ...def(), ...patch }))
})
test('20,000 call sites retain line evidence without recursive traversal', () => {
  const g = graph([symbol('root')], [def(Array.from({ length: 20000 }, () => call('root')))])
  assert.equal(g.entries[0].incoming.length, 20000)
})
