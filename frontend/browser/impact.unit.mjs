import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const src = await build({
  entryPoints: ['../src/browser/impact/model.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
})
const { impactIndex, impact, roots, reasons } = await import(
  'data:text/javascript;base64,' + Buffer.from(src.outputFiles[0].contents).toString('base64')
)
function files(paths, edges) {
  return impactIndex(
    {
      source_analysis: paths.map((path) => ({ path })),
      dependencies: edges.map(([source, target, line = 1, patch]) => ({
        source,
        target,
        line,
        kind: 'internal',
        relation: 'imports',
        resolution_status: 'resolved',
        ...patch,
      })),
      evidence: { findings: [] },
    },
    { entries: [] },
  )
}
test('reverse import direction, shortest chain, repeated imports, cycles and self links', () => {
  const idx = files(
    ['a', 'b', 'c', 'd', 'e'],
    [
      ['a', 'a'],
      ['a', 'e'],
      ['b', 'a', 4],
      ['b', 'a', 8],
      ['c', 'a'],
      ['d', 'b', 6],
      ['d', 'c'],
      ['a', 'd'],
    ],
  )
  const { results, deeper } = impact(roots(idx, 'a'), 2)
  assert.deepEqual(
    results.map((s) => [s.item.path, s.depth]),
    [
      ['b', 1],
      ['c', 1],
      ['d', 2],
    ],
  )
  assert.deepEqual(
    reasons(results[2]).map((s) => [s.from.path, s.to.path, s.line]),
    [
      ['d', 'b', 6],
      ['b', 'a', 4],
    ],
  )
  assert.equal(deeper, false)
  assert.equal(impact(roots(idx, 'a'), 1).deeper, true)
})
test('module excludes internal references and matches a directory boundary', () => {
  const idx = files(
    ['src/a', 'src/b', 'src2/c', 'other'],
    [
      ['src/b', 'src/a'],
      ['src2/c', 'src/b'],
      ['other', 'src/a'],
      ['other', 'src2/c'],
    ],
  )
  assert.deepEqual(
    impact(roots(idx, 'src/'), 3).results.map((s) => [s.item.path, s.depth]),
    [
      ['other', 1],
      ['src2/c', 1],
    ],
  )
  assert.deepEqual(roots(idx, 'missing'), [])
})
test('external, missing, ambiguous or unsupported links are excluded', () => {
  const idx = files(
    ['a', 'b'],
    [
      ['b', 'a', 1, { kind: 'external' }],
      ['absent', 'a'],
      ['b', 'a', 1, { relation: 'calls' }],
      ['b', 'a', 1, { resolution_status: 'ambiguous' }],
      ['b', 'a', 0],
    ],
  )
  assert.equal(impact(roots(idx, 'a'), 1).results.length, 0)
})
test('depth is bounded even for invalid inputs', () => {
  const idx = files(
    Array.from({ length: 12 }, (_, i) => String(i)),
    Array.from({ length: 11 }, (_, i) => [String(i + 1), String(i)]),
  )
  for (const d of [0, -5, NaN, Infinity, 1.2])
    assert.equal(impact(roots(idx, '0'), d).results.length, 1)
  assert.equal(impact(roots(idx, '0'), 999).results.length, 11)
})
test('wide and duplicate-heavy graphs are traversed without truncation', () => {
  const names = Array.from({ length: 501 }, (_, i) => String(i))
  const idx = files(
    ['start', ...names],
    names.map((n) => [n, 'start']),
  )
  const wide = impact(roots(idx, 'start'), 2)
  assert.equal(wide.results.length, 501)
  const dense = files(
    ['a', 'b'],
    Array.from({ length: 12001 }, () => ['b', 'a']),
  )
  assert.equal(impact(roots(dense, 'a'), 3).results.length, 1)
})
test('symbols use identity and only dispatch from known registrations', () => {
  const node = (path) => ({ path, line: 1, name: 'save', kind: 'function', incoming: [] })
  const a = node('a'),
    b = node('b'),
    c = node('c')
  a.incoming.push({ source: b, site: { line: 9 } })
  const f = { path: 'b', kind: 'route', line: 3, label: 'POST /orders' }
  const idx = impactIndex(
    { source_analysis: [], dependencies: [], evidence: { findings: [f, { ...f, owner: 0 }] } },
    { entries: [a, b, c], byFile: new Map([['b', [b]]]) },
  )
  const { results } = impact(roots(idx, a), 3)
  assert.deepEqual(
    results.map((r) => r.item.kind),
    ['symbol', 'route'],
  )
  assert.deepEqual(
    reasons(results[1]).map((r) => r.line),
    [3, 9],
  )
  assert.deepEqual(impact(roots(idx, c), 3).results, [])
})
