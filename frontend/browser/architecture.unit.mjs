import test from 'node:test'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const source = await build({
  stdin: {
    contents: "export * from './clusters';export * from './model';export * from './moduleLevel'",
    loader: 'ts',
    resolveDir: fileURLToPath(new URL('../src/browser/architecture/', import.meta.url)),
  },
  platform: 'node',
  bundle: true,
  format: 'esm',
  write: false,
})
const {
  createClusterIndex,
  clusterOrder,
  clusterLevel,
  largeGraph,
  moduleLevel,
  nodeFor,
  place,
  up,
  hierarchy,
  outline,
  ancestors,
  inspectModule,
  buildMap,
  structure,
  neighborhood,
  layout,
  parentOf,
  pageSize,
} = await import(
  'data:text/javascript;base64,' + Buffer.from(source.outputFiles[0].contents).toString('base64')
)
const files = (...paths) => paths.map((path) => ({ path, language: 'TypeScript' }))
const edge = (source, target, line = 1) => ({
  source,
  target,
  line,
  kind: 'internal',
  relation: 'imports',
  resolution_status: 'resolved',
})
const a = 'ui/lib/index.ts',
  b = 'ui/x.ts',
  c = 'ui2/index.ts'
test('real path boundaries, stable order and crossing evidence', () => {
  const inputs = files(c, b, a, 'main.ts', 'ui/lib/δ.ts')
  const edges = [edge(a, c, 7), edge(b, a), edge(c, b), edge(a, a), edge(c, 'main.ts')]
  const map = buildMap(inputs, edges)
  for (const prefix of ['', 'ui/', 'ui/lib/']) {
    const tree = structure(map, prefix)
    assert.deepEqual(
      tree,
      structure(buildMap(inputs.slice().reverse(), edges.slice().reverse()), prefix),
    )
    assert.equal(
      tree.total,
      tree.branches.reduce((n, x) => n + x.node.count, 0),
    )
  }
  const root = structure(map, '')
  assert.deepEqual(
    root.branches.map((x) => x.node.path),
    ['ui/', 'ui2/', 'main.ts'],
  )
  assert.deepEqual([root.crossing, root.internal, root.boundary], [3, 2, 0])
  const ui = structure(map, 'ui/')
  assert.deepEqual([ui.total, ui.internal, ui.crossing, ui.boundary], [3, 1, 1, 2])
  assert.deepEqual(ui.crossLinks, [{ source: b, target: a, line: 1 }])
  assert.equal(parentOf(a), 'ui/lib/')
  assert.equal(parentOf(parentOf(a)), 'ui/')
  assert.equal(parentOf('ui/'), '')
})
test('reject duplicate paths and omit unsupported, missing and unresolved evidence', () => {
  assert.throws(() => buildMap(files(a, a), []), /Duplicate/)
  const edges = [
    { line: 0 },
    { line: -1 },
    { line: 1.5 },
    { target: c },
    { source: c },
    { kind: 'external' },
    { relation: 'calls' },
    { resolution_status: 'unresolved' },
  ].map((extra) => ({ ...edge(a, b), ...extra }))
  assert.equal(buildMap(files(a, b), edges).links.length, 0)
  assert.equal(structure(buildMap([], []), '').branches.length, 0)
})
test('cycles, repeated imports, self references and both directions', () => {
  const graph = buildMap(files(a, b, c), [
    edge(b, a),
    edge(a, b, 9),
    edge(a, b, 2),
    edge(c, a),
    edge(a, a),
  ])
  const { branches, citations } = neighborhood(graph, a)
  assert.deepEqual(
    branches.map((x) => x.direction),
    ['both', 'in'],
  )
  assert.equal(citations.length, 5)
  assert.deepEqual(
    branches[0].citations.map((x) => x.line),
    [2, 9, 1],
  )
  assert.equal(neighborhood(graph, c).branches[0].direction, 'out')
  assert.equal(graph.nodes.get(a).internal, 1)
})
test('cards stay within the view, outside the hub and apart from each other', () => {
  for (const width of [255, 320, 375, 619, 620, 768, 1024, 1240])
    for (let count = 1; count <= pageSize; count++) {
      const { narrow, height, cx, cardWidth: w, positions } = layout(width, count)
      for (const [i, { x, y }] of positions.entries()) {
        assert.ok(x >= 0 && x + w <= width && y - 33 >= 0 && y + 33 <= height)
        assert.ok(narrow ? y - 33 > 104 : x + w < cx - 78 || x > cx + 78)
        for (const p of positions.slice(0, i))
          assert.ok(Math.abs(p.x - x) >= w || Math.abs(p.y - y) >= 66)
      }
    }
})
test('large chain keeps all import evidence without recursive traversal', () => {
  const paths = Array.from({ length: 5000 }, (_, i) => i + '.ts')
  const graph = buildMap(
    files(...paths),
    paths.slice(1).map((p, i) => edge(paths[i], p)),
  )
  assert.equal(structure(graph, '').crossing, 4999)
  assert.equal(neighborhood(graph, paths[2500]).branches.length, 2)
})

test('hierarchy keeps siblings independent, reveals nested files and searches full paths', () => {
  const map = buildMap(files('web/ui/a.ts', 'web2/ui/a.ts', 'web/ui/π.ts', 'main.ts'), [])
  const entries = hierarchy(map)
  assert.deepEqual(ancestors('web/ui/'), ['web/', 'web/ui/'])
  assert.deepEqual(outline(entries, new Set(), ''), [
    ['main.ts', 1],
    ['web/', 2],
    ['web2/', 1],
  ])
  assert.deepEqual(outline(entries, new Set(['web/ui/']), ''), outline(entries, new Set(), ''))
  assert.equal(outline(entries, new Set(['web/', 'web/ui/']), '').length, 6)
  assert.equal(outline(entries, new Set(), 'UI/A.TS').length, 2)
  assert.deepEqual(outline(entries, new Set(), 'π'), [['web/ui/π.ts', 1]])
})
test('module inspector counts distinct importers, nested boundaries, self and repeats', () => {
  const paths = files('app/ui/index.ts', 'app/core.ts', 'app2/index.ts', 'shared.ts')
  paths.push({ path: 'app/z.py', language: 'Python' })
  const links = [
    edge('app2/index.ts', 'app/core.ts', 3),
    edge('app2/index.ts', 'app/core.ts', 2),
    edge('app/ui/index.ts', 'app/core.ts'),
    edge('app/core.ts', 'app/core.ts'),
    edge('app/core.ts', 'shared.ts'),
    edge('app2/index.ts', 'shared.ts'),
    edge('app/core.ts', 'missing.ts'),
  ]
  const data = buildMap(paths, links),
    info = inspectModule(data, 'app/')
  assert.deepEqual(info.languages, [
    ['TypeScript', 2],
    ['Python', 1],
  ])
  assert.deepEqual(info.files[0], { path: 'app/core.ts', usedBy: 2 })
  assert.deepEqual(
    info.incoming.map((e) => e.line),
    [2, 3],
  )
  assert.equal(info.outgoing.length, 1)
  assert.equal(info.outgoing[0].target, 'shared.ts')
  assert.equal(info.incoming.length + info.outgoing.length, structure(data, 'app/').boundary)
  assert.deepEqual(info, inspectModule(buildMap(paths.reverse(), links.reverse()), 'app/'))
  assert.equal(inspectModule(data, 'app/ui/').outgoing.length, 1)
})

test('direct module children skip sibling prefixes and do not expand descendants', () => {
  const names = [
    'a/file.ts',
    'a/b/c/d.ts',
    'a/b/.test.js',
    'a/b0.ts',
    'a/b-.js',
    'a2/x.ts',
    'a0/q.py',
    'root.ts',
  ]
  const data = buildMap(files(...names), [])
  assert.deepEqual(
    [...data.childrenOf('a/')],
    [
      { path: 'a/b-.js', count: 1 },
      { path: 'a/b/', count: 2 },
      { path: 'a/b0.ts', count: 1 },
      { path: 'a/file.ts', count: 1 },
    ],
  )
  assert.deepEqual([...data.pathsIn('a/b/')], ['a/b/.test.js', 'a/b/c/d.ts'])
  assert.deepEqual([...data.childrenOf('unknown/')], [])
  const reads = []
  const symbols = {
    byFile: {
      get(path) {
        reads.push(path)
        return []
      },
    },
  }
  moduleLevel(data, symbols, 'a/', 'contents')
  assert.deepEqual(reads, ['a/b-.js', 'a/b0.ts', 'a/file.ts'])
  reads.length = 0
  moduleLevel(data, symbols, 'a/b/', 'definitions')
  assert.deepEqual(reads, ['a/b/.test.js', 'a/b/c/d.ts'])
})
test('scoped imports and folder counts match a direct edge scan', () => {
  const paths = Array.from(
    { length: 121 },
    (_, i) => 'pkg' + (i % 11) + '/lib' + (i % 5) + '/' + i + '.ts',
  )
  const edges = paths.flatMap((p, i) => [
    edge(p, p),
    edge(p, paths[(i * 7 + 3) % paths.length]),
    edge(p, paths[(i + 11) % paths.length]),
  ])
  const data = buildMap(files(...paths), edges)
  for (const [prefix] of hierarchy(data).filter(([path]) => path.endsWith('/'))) {
    const local = (p) => p.startsWith(prefix)
    const tree = structure(data, prefix)
    assert.equal(tree.total, paths.filter(local).length)
    assert.equal(tree.boundary, edges.filter((e) => local(e.source) !== local(e.target)).length)
    assert.equal(
      tree.internal + tree.crossing,
      edges.filter((e) => local(e.source) && local(e.target)).length,
    )
  }
})
test('definition identities, parent navigation, recursion, mutual calls and unresolved evidence', () => {
  const symbol = (name, line) => ({
    name,
    line,
    path: 'src/x.ts',
    kind: 'function',
    children: [],
    incoming: [],
    outgoing: [],
  })
  const a = symbol('run', 1),
    b = symbol('run', 2),
    inner = symbol('inner', 3)
  inner.parent = a
  a.children.push(inner)
  const connect = (source, target, line) => {
    const link = { source, target, site: { line, name: target?.name ?? 'missing' } }
    source.outgoing.push(link)
    target?.incoming.push(link)
  }
  connect(a, b, 1)
  connect(a, b, 1)
  connect(b, a, 2)
  connect(a, a, 1)
  connect(a, undefined, 1)
  const graph = buildMap(files('src/x.ts'), [])
  const symbols = { byFile: new Map([['src/x.ts', [a, b, inner]]]) }
  const file = moduleLevel(graph, symbols, 'src/x.ts', 'definitions')
  assert.equal(file.items.length, 2)
  assert.notEqual(nodeFor(file.items[0], 0).node.path, nodeFor(file.items[1], 1).node.path)
  assert.equal(up(inner), a)
  assert.equal(up(a), 'src/x.ts')
  assert.equal(place(a).mode, 'definitions')
  assert.equal(moduleLevel(graph, symbols, a, 'definitions').items[0].target, inner)
  const result = moduleLevel(graph, symbols, a, 'calls')
  assert.equal(result.items.length, 1)
  assert.equal(result.items[0].target, b)
  assert.equal(result.items[0].direction, 'both')
  assert.equal(result.unknown, 1)
  assert.equal(result.proof.length, 5)
})
test('large scope can drill into one folder without visiting unrelated symbol lists', () => {
  const source = Array.from({ length: 30000 }, (_, i) => ({
    path: 'dir' + Math.floor(i / 100) + '/mod' + (i % 100) + '.ts',
    language: 'TypeScript',
  }))
  const data = buildMap(source, [])
  const visited = []
  const result = moduleLevel(
    data,
    {
      byFile: {
        get(p) {
          visited.push(p)
          return []
        },
      },
    },
    'dir209/',
    'contents',
  )
  assert.equal(result.items.length, 100)
  assert.ok(visited.every((path) => path.startsWith('dir209/')))
  assert.equal(visited.length, 100)
})

const rootLevel = (data, mode = 'folders') =>
  clusterLevel(data, clusterOrder(data, mode), { start: 0, end: data.nodes.size })

test('cluster defaults depend on parsed node and import counts', () => {
  const paths = Array.from({ length: 500 }, (_, i) => i + '.ts')
  assert.equal(largeGraph(buildMap(files(...paths.slice(1)), [])), false)
  assert.equal(largeGraph(buildMap(files(...paths), [])), true)
  assert.equal(largeGraph(buildMap(files('a.ts'), Array(2000).fill(edge('a.ts', 'a.ts')))), true)
  assert.deepEqual(rootLevel(buildMap([], [])).groups, [])
  assert.equal(rootLevel(buildMap(files('nested/lib/index.ts'), [])).groups[0].name, 'index.ts')
})
test('folder aggregation counts repeated, mutual and self imports once, excludes invalid references', () => {
  const paths = ['pkg/app/a.ts', 'pkg/app/ab.ts', 'pkg/app2/b.ts', 'pkg/root.ts']
  const [a, b, c, d] = paths
  const data = buildMap(files(...paths), [
    edge(a, a),
    edge(a, b),
    edge(a, c, 3),
    edge(a, c, 5),
    edge(c, a),
    edge(b, d),
    edge(d, 'missing'),
    edge(d, c, 0),
  ])
  const order = clusterOrder(data, 'folders'),
    level = rootLevel(data)
  assert.deepEqual(
    level.groups.map((g) => g.name),
    ['app/', 'app2/', 'root.ts'],
  )
  assert.deepEqual([level.inside, level.between, level.outside], [2, 4, 0])
  assert.deepEqual(
    level.links[0][1].map((c) => c.line),
    [3, 5],
  )
  assert.equal(level.links[1][0].length, 1)
  assert.deepEqual([level.groups[0].incoming, level.groups[0].outgoing], [1, 3])
  const sub = clusterLevel(data, order, level.groups[0])
  assert.deepEqual([sub.inside, sub.between, sub.outside], [1, 1, 4])
  assert.equal(sub.groups[0].outside, 3)
  assert.equal(sub.boundary[0].length, 3)
  assert.equal(new Set(sub.boundary.flat()).size, 4)
  assert.equal(sub.groups[1].outside, 1)
})
test('import order follows dependencies deterministically and retains isolated files', () => {
  const paths = ['z.ts', 'c.ts', 'a.ts', 'b.ts', 'none.ts', 'other.ts', 'e.ts']
  const edges = [
    edge('z.ts', 'a.ts'),
    edge('b.ts', 'z.ts'),
    edge('z.ts', 'b.ts'),
    edge('a.ts', 'z.ts'),
  ]
  const data = buildMap(files(...paths), edges)
  const order = clusterOrder(data, 'imports')
  assert.deepEqual(order.paths.slice(0, 3), ['a.ts', 'z.ts', 'b.ts'])
  assert.deepEqual(
    order,
    clusterOrder(buildMap(files(...paths.reverse()), edges.reverse()), 'imports'),
  )
  assert.equal(new Set(order.paths).size, paths.length)
})
test('every expansion partitions paths, every edge reconciles at every zoom level', () => {
  const names = Array.from(
    { length: 523 },
    (_, i) => 'a/' + (i % 7) + '/' + (i % 9) + '/unit' + i + '.ts',
  )
  const edges = names.flatMap((name, i) => [
    edge(name, names[(i * 13) % names.length]),
    edge(name, names[(i + 1) % names.length]),
  ])
  const data = buildMap(files(...names), edges)
  for (const mode of ['folders', 'imports']) {
    const order = clusterOrder(data, mode)
    const leaves = []
    function visit(range) {
      const l = clusterLevel(data, order, range)
      assert.ok(l.groups.length <= 6 && l.groups.length >= 1)
      const members = new Set(order.paths.slice(range.start, range.end))
      assert.equal(
        l.inside + l.between,
        edges.filter((e) => members.has(e.source) && members.has(e.target)).length,
      )
      assert.equal(
        l.outside,
        edges.filter((e) => members.has(e.source) !== members.has(e.target)).length,
      )
      for (const g of l.groups) {
        assert.ok(g.end > g.start && g.end - g.start < range.end - range.start)
        if (g.end - g.start === 1) leaves.push(order.paths[g.start])
        else visit(g)
      }
    }
    visit({ start: 0, end: names.length })
    assert.deepEqual(leaves, order.paths)
  }
})
test('30,000 flat files and 50,000 imports use a bounded diagram without losing evidence', () => {
  const paths = Array.from({ length: 30000 }, (_, i) => 'f' + i + '.ts')
  const edges = Array.from({ length: 50000 }, (_, i) =>
    edge(paths[i % paths.length], paths[(i * 13 + 7) % paths.length], i + 1),
  )
  const data = buildMap(files(...paths), edges)
  for (const mode of ['folders', 'imports']) {
    const l = rootLevel(data, mode)
    assert.equal(l.groups.length, 6)
    assert.equal(l.links.length, 6)
    assert.equal(
      l.groups.reduce((n, g) => n + g.end - g.start, 0),
      30000,
    )
    assert.equal(l.inside + l.between, 50000)
    assert.equal(new Set(l.links.flat(2)).size, 50000)
  }
})

test('revisiting either root reuses only its session and preserves evidence order', () => {
  const data = buildMap(files(c, b, a), [edge(a, b, 3), edge(a, b, 1), edge(b, a), edge(c, c)])
  const root = createClusterIndex(data)
  const folders = root('folders')
  const imports = root('imports')
  assert.equal(folders.order.paths, data.sortedPaths())
  assert.deepEqual(imports.order.paths, [a, b, c])
  assert.deepEqual(
    imports.level.links[0][1].map((e) => e.line),
    [3, 1],
  )
  assert.equal(imports.level.inside, 1)
  for (let i = 0; i < 50; i++) {
    assert.equal(root('folders'), folders)
    assert.equal(root('imports'), imports)
  }
  const fresh = createClusterIndex(buildMap(files(a, b, c), []))
  assert.notEqual(fresh('folders'), folders)
  assert.equal(fresh('imports').level.between, 0)
  assert.equal(fresh('imports').order.paths, fresh('folders').order.paths)
})
test('an edgeless graph requires no adjacency traversal in either mode', () => {
  const data = buildMap(files(a, b, c), [])
  data.adjacency.get = () => assert.fail('unneeded adjacency lookup')
  const root = createClusterIndex(data)
  for (const mode of ['folders', 'imports']) {
    const { level } = root(mode)
    assert.equal(level.inside + level.between + level.outside, 0)
    assert.equal(
      level.groups.reduce((sum, g) => sum + g.end - g.start, 0),
      3,
    )
  }
})
