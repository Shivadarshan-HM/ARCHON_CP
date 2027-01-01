import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const bundle = await build({
  entryPoints: ['../src/browser/architecture/networkModel.ts'],
  write: false,
  bundle: true,
  format: 'esm',
})
const { networkIndex, layout, heat, walk, testFile } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)
const paths = [
  'frontend/app.ts',
  'services/user.ts',
  'lib/storage.ts',
  'other.ts',
  'test/test_route.py',
  'db/client.ts',
  'ml/train.py',
  'unconnected.txt',
]
const repo = (paths, pairs = []) => ({
  sortedPaths: () => paths,
  links: pairs.map(([a, b], i) => ({ source: paths[a], target: paths[b], line: i + 1 })),
})
const g = networkIndex(
  repo(paths, [
    [0, 1],
    [0, 1],
    [1, 2],
    [2, 1],
    [2, 2],
    [2, 5],
    [4, 0],
  ]),
  [{ path: paths[3], kind: 'route' }],
)
test('directions, evidence, shortest path, duplicate links, cycles, and isolated files', () => {
  const from = walk(paths[0], g.outgoing)
  assert.deepEqual(from.direct, [paths[1]])
  assert.deepEqual(from.indirect, [paths[2], paths[5]])
  assert.deepEqual(from.path(paths[5]), [paths[0], paths[1], paths[2], paths[5]])
  assert.deepEqual(walk(paths[1], g.incoming).indirect.filter(testFile), [paths[4]])
  assert.equal(g.outgoing.get(paths[0]).get(paths[1]), 1)
  assert.equal(g.degree.get(paths[1]), 2)
  assert.equal(g.degree.get(paths[7]), 0)
  assert.deepEqual(
    paths.map((p) => g.layer.get(p)),
    ['Frontend', 'Services', 'Data', 'API', 'Tests', 'Data', 'Training', 'Root'],
  )
  assert.deepEqual(
    [0, 1, 2, 3, 5, 6, 999].map((n) => heat(n, [3, 6])),
    [0, 1, 1, 2, 2, 3, 3],
  )
})
test('groups preserve total membership and resolve only cross-group edges', () => {
  const files = Array.from({ length: 50000 }, (_, i) => 'lib/mod' + (i % 300) + '/x' + i + '.js')
  const graph = networkIndex(
    repo(
      files,
      Array.from({ length: files.length - 1 }, (_, i) => [i, i + 1]),
    ),
    [],
  )
  const target = files.at(-1)
  const scene = layout(graph, graph.paths, target, true, true, [], 0)
  assert.equal(scene.owner.size, files.length)
  assert.equal(scene.owner.get(target).files.length, 1)
  assert.ok(scene.shelves.flatMap((s) => s.blocks).length <= 24)
  let group = scene.owner.get(files[222])
  for (let i = 0; i < 12 && group.files.length > 1; i++) {
    const next = layout(graph, group.files, group.files[0], true, true, [], 0).owner.get(files[222])
    assert.ok(next.files.length < group.files.length)
    group = next
  }
  assert.equal(group.files.length, 1)
  assert.equal(walk(files[0], graph.outgoing).path(target).length, 50000)
  assert.equal(layout(graph, graph.paths, target, false, false, [], 1).owner.size, 24)
})
test('empty and disconnected repositories produce no synthetic connections', () => {
  assert.equal(layout(g, [paths[7]], paths[7], true, true, [], 0).edges.size, 0)
  assert.equal(layout(g, [], '', true, true, [], 0).shelves.length, 0)
})

test('overlapping file names, paging and large single-directory groups', () => {
  const files = ['frontend/store.ts', 'api/store.ts']
  const g = networkIndex(repo(files), [])
  const s = layout(g, files, files[0], true, true, [], 0)
  assert.deepEqual(
    [...s.owner.values()].map((b) => b.label),
    files,
  )
  const flat = Array.from({ length: 4096 }, (_, i) => 'lib/' + i + '.ts')
  const index = networkIndex(repo(flat), [])
  const root = layout(index, flat, flat[0], true, true, [], 0)
  assert.ok([...root.owner.values()].every((b) => b.files.length < 200))
  const all = new Set()
  for (let i = 0; i < layout(index, flat, flat[42], false, false, [], 0).pages; i++)
    for (const p of layout(index, flat, flat[42], false, false, [], i).owner.keys()) all.add(p)
  assert.equal(all.size, flat.length)
})

test('indirect routes highlight the actual import chain and exclude unrelated direct edges', () => {
  const ps = ['root.ts', 'branch.ts', 'leaf.ts', 'other.ts']
  const net = networkIndex(
    repo(ps, [
      [0, 1],
      [1, 2],
      [0, 3],
    ]),
    [],
  )
  const scene = layout(net, ps, ps[0], true, true, [], 0, false, undefined, [
    walk(ps[0], net.incoming),
    walk(ps[0], net.outgoing),
  ])
  const [a, b, c, d] = ps.map((p) => scene.owner.get(p))
  assert.ok(scene.lit.get(a).has(b) && scene.lit.get(b).has(c))
  assert.ok(!scene.lit.get(a).has(d))
  const long = Array.from({ length: 150 }, (_, i) => i + '.ts')
  const index = networkIndex(
    repo(
      long,
      long.slice(1).map((_, i) => [i, i + 1]),
    ),
    [],
  )
  const route = layout(index, long, long[0], true, true, long, 0, true, { cols: 2, rows: 2 })
  assert.equal(route.owner.size, long.length)
  assert.equal(route.lit.size, 3)
  assert.deepEqual(
    route.shelves.flatMap((s) => s.blocks.flatMap((b) => b.files)),
    long,
  )
})
test('relative heat, named layers, cross-directory grouping and pinned neighbors', () => {
  const ps = [
    'root.ts',
    'a/one.ts',
    'b/two.ts',
    'a/three.ts',
    'b/four.ts',
    'eval.py',
    'preprocessing/x.py',
    'pipelines/x.py',
    'config.ts',
  ]
  const net = networkIndex(
    repo(ps, [
      [1, 2],
      [3, 4],
      [0, 5],
      [0, 6],
      [0, 7],
      [0, 8],
    ]),
    [],
  )
  assert.deepEqual(
    ps.slice(5).map((p) => net.layer.get(p)),
    ['Evaluation', 'Preprocessing', 'Pipelines', 'Config'],
  )
  assert.equal(heat(4, net.cuts), 3)
  assert.ok(heat(1, net.cuts) < 3)
  const scene = layout(net, ps.slice(0, 5), ps[0], false, true, [], 0, true, { cols: 3, rows: 1 })
  assert.equal(scene.owner.get(ps[1]), scene.owner.get(ps[2]))
  for (let i = 0; i < 6; i++) {
    const page = layout(net, ps, ps[0], false, false, [], i, true, { cols: 2, rows: 2 })
    assert.ok(page.owner.has(ps[0]) && page.lit.size)
  }
})
