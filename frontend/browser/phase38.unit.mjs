import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents:
      "export {httpLinks} from '../src/browser/http/links'; export {usageIndex} from '../src/browser/data/usage'; export {liveArchitecture} from '../src/browser/engine/liveArchitecture'; export {githubSources} from '../src/browser/engine/githubSources'; export {HttpError} from '../../phase1/input'",
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
})
const { httpLinks, usageIndex, liveArchitecture, githubSources, HttpError } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)
function http(kind, label, path = kind === 'route' ? 'server.ts' : 'client.ts', line = 1) {
  return { kind, label, path, line, owner: 0, basis: 'fixture' }
}
const req = (label) => http('request', label)
const route = (label) => http('route', label)

test('large shared route prefixes and unsorted model usage', () => {
  const n = 5000
  const routes = Array.from({ length: n }, (_, i) => route('GET /api/v1/group' + i + '/:id'))
  const calls = routes.map((_, i) => req('GET /api/v1/group' + i + '/7'))
  const findings = routes.concat(calls)
  const t = performance.now()
  const { requests } = httpLinks(findings)
  const ms = performance.now() - t
  calls.forEach((c, i) => assert.equal(requests.get(c).route, routes[i]))
  const entries = routes.map((_, i) => ({
    kind: 'method',
    line: i * 3 + 1,
    info: { end: i * 3 + 2 },
  }))
  const uses = entries
    .map((e) => ({ model: 'User', path: 'service.ts', line: e.info.end }))
    .reverse()
  const node = { name: 'User', schema: { table: 'users' } }
  const byFile = new Map([['service.ts', entries]])
  const start = performance.now()
  const rows = usageIndex([node], [], { byFile }, { uses }).get(node)
  console.log(
    '5000 route matches (ms)',
    ms.toFixed(1),
    '5000 owners (ms)',
    (performance.now() - start).toFixed(1),
  )
  rows.forEach((r, i) => assert.equal(r.owner, entries[n - i - 1]))
})

test('nested inclusive ranges preserve uncertainty and do not reorder symbols', () => {
  const outer = { kind: 'function', line: 1, info: { end: 10 } }
  const inner = { kind: 'method', line: 4, info: { end: 7 } }
  const list = [inner, outer]
  const node = { name: 'Item', schema: { table: 'items' } }
  const uses = [10, 1, 4, 7, 11, 8].map((line) => ({ model: 'Item', line, path: 'file' }))
  const rows = usageIndex([node], [], { byFile: new Map([['file', list]]) }, { uses }).get(node)
  assert.deepEqual(
    rows.map((r) => r.owner),
    [outer, outer, undefined, undefined, undefined, outer],
  )
  assert.equal(list[0], inner)
})
test('literal and variable branches preserve all alternatives in discovery order', () => {
  const input = req('GET /v1/books/1')
  const a = route('GET /:version/books/1'),
    b = route('GET /v1/{type}/1'),
    c = route(input.label),
    d = route('GET /v1/books/:id')
  const { requests } = httpLinks([a, b, c, d, input])
  assert.deepEqual(requests.get(input), { kind: 'ambiguous', alternatives: [c, b, d, a] })
})
test('wide previews coalesce intermediate updates but retain first link and completion', () => {
  let time = 0
  const history = []
  const files = Array.from({ length: 3000 }, (_, i) => ({ path: i + '.js' }))
  const record = liveArchitecture(
    'project',
    (m) => history.push([m.parsed, m.imports]),
    100,
    () => time,
  )(files)
  for (const [i, f] of files.entries()) {
    time += 1
    record(f.path, i === 1 ? ['0.js'] : [])
  }
  assert.deepEqual(history.slice(0, 3), [
    [0, 0],
    [1, 0],
    [2, 1],
  ])
  assert.deepEqual(history.at(-1), [3000, 1])
  assert.ok(history.length <= 11)
})
test('transient raw errors recover once, throttling stops all further attempts', async () => {
  let calls = 0
  const data = Buffer.from('hello')
  const raw = {
    sha: 'b6fc4c620b67d95f953a5c1c1230aaab5db5a1b0',
    async read() {
      calls++
      if (calls === 1) throw new HttpError(503)
      if (calls === 2) return data
      throw new HttpError(429)
    },
  }
  const tree = { limit: 0 }
  const results = []
  for await (const row of githubSources(
    tree,
    ['a', 'b', 'c'].map((path) => ({ path, size: 5, raw })),
    () => {},
    1,
  ))
    results.push(row)
  assert.equal(calls, 3)
  assert.deepEqual(results[0].data, data)
  assert.equal(results[2].reason, 'unavailable')
  assert.match(tree.warning, /throttled/)
})
