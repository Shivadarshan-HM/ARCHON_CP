import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: [
      'http/links',
      'impact/model',
      'workflow/model',
      'workflow/walk',
      'issues/model',
      'data/usage',
      'symbols/model',
      'localAI/facts',
    ]
      .map((file) => "export * from '../src/browser/" + file + "'")
      .join(';'),
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
})
const {
  httpLinks,
  impact,
  impactIndex,
  roots,
  workflows,
  buildWalk,
  symbolGraph,
  codeFindings,
  usageIndex,
} = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)
function http(kind, label, path = kind === 'route' ? 'server.ts' : 'client.ts', line = 1) {
  return { kind, label, path, line, owner: 0, basis: 'fixture' }
}
const req = (label) => http('request', label)
const route = (label) => http('route', label)
test('unique matches preserve direction, route parameters and exact source lines', () => {
  const a = req('GET /users/42'),
    b = http('request', 'GET /users/42', 'other.ts', 23)
  const server = route('GET /users/:id'),
    lit = req('GET /health'),
    health = route('GET /health')
  const links = httpLinks([a, b, server, lit, health])
  assert.equal(links.requests.get(a).kind, 'parameter')
  assert.equal(links.requests.get(b).route, server)
  assert.deepEqual(links.clients.get(server), [a, b])
  assert.equal(links.requests.get(lit).kind, 'literal')
})
test('overlapping routes, duplicates, unsupported addresses and methods do not create edges', () => {
  const a = req('GET /users/me'),
    b = req('GET /orders/42'),
    c = req('PATCH /books/5')
  const d = req('GET /not-local'),
    doc = { ...route('GET /not-local'), basis: 'OpenAPI operation' }
  const candidates = [
    a,
    b,
    c,
    d,
    doc,
    route('GET /users/:id'),
    route('GET /users/me'),
    route('GET /orders/{id}'),
    route('GET /orders/{id}'),
    route('GET /books/:id'),
  ]
  const links = httpLinks(candidates)
  assert.equal(links.clients.size, 0)
  assert.equal(links.requests.get(a).kind, 'ambiguous')
  assert.equal(links.requests.get(b).kind, 'ambiguous')
  assert.equal(links.requests.get(c).kind, 'method')
  assert.equal(links.requests.get(d).kind, 'missing')
  const issues = codeFindings({ evidence: { findings: candidates }, index: { files: [] } })
  assert.deepEqual(
    issues.map((i) => i.labels[0]),
    ['Ambiguous route', 'Ambiguous route', 'HTTP method'],
  )
})
test('no guessed prefixes, missing segments, host matching, query secrets or HTTP methods', () => {
  const cases = [
    'GET /v1/users/1',
    'GET /users/',
    'GET /users/a/b',
    'GET /users/..',
    'GET //wrong',
    'GET /users/1?token=value',
    'GET https://host/users/42',
    'PATCH /users/42',
    'GET /users/1/',
  ]
  const links = httpLinks([route('GET /users/{id}'), ...cases.map(req)])
  assert.equal(links.clients.size, 0)
  assert.equal(links.requests.size, 6)
})
function sample() {
  const request = req('GET /orders/4'),
    server = route('GET /orders/{id}')
  const model = {
    kind: 'model',
    path: 'schema.prisma',
    line: 4,
    label: 'Order',
    schema: { table: 'orders', columns: [] },
  }
  const findings = [request, server, model]
  const files = ['client.ts', 'server.ts', 'schema.prisma']
  const source_analysis = files.map((path, i) => ({
    path,
    symbols: i === 2 ? [] : [{ name: i ? 'handle' : 'load', kind: 'function', line: 1 }],
  }))
  const graph = symbolGraph({ source_analysis, dependencies: [], evidence: {} })
  const facts = {
    uses: [
      { path: 'server.ts', line: 1, model: 'order', operation: 'Read', fields: [], sql: false },
    ],
  }
  const data = workflows(graph, findings, facts)
  return { source_analysis, graph, facts, data, findings, model }
}
test('walk reaches a schema with distinct operation and declaration citations', () => {
  const { data } = sample()
  const steps = buildWalk(
    data.starts.find((s) => s.title === 'load'),
    data.evidence,
    data.links,
  )
  assert.deepEqual(
    steps.map((s) => s.kind),
    ['function', 'request', 'route', 'function', 'model'],
  )
  assert.equal(steps.at(-1).path, 'server.ts')
  assert.deepEqual(steps.at(-1).schema, { path: 'schema.prisma', line: 4 })
  assert.match(steps[1].reason, /host unverified/)
})
test('reverse impact follows schema operations and probable HTTP clients', () => {
  const { data, source_analysis, graph, findings } = sample()
  const index = impactIndex(
    { source_analysis, dependencies: [], evidence: { findings } },
    graph,
    data.links,
  )
  const files = impact(roots(index, 'schema.prisma'), 5)
  assert.deepEqual(
    files.results.map((s) => s.via.relation),
    ['may access model in', 'may request'],
  )
  const functions = impact(roots(index, graph.byFile.get('server.ts')[0]), 5)
  assert.deepEqual(
    functions.results.map((s) => s.via.relation),
    ['may dispatch to', 'may request'],
  )
})
test('cycle across HTTP client and handler terminates with a revisit', () => {
  const { graph, findings } = sample()
  const data = workflows(graph, [...findings, http('request', 'GET /orders/1', 'server.ts')])
  const walk = buildWalk(data.starts[0], data.evidence, data.links)
  assert.ok(walk.at(-1).cycle)
  assert.equal(walk.length, 5)
})
test('shared service does not guess a single route when multiple controllers reach it', () => {
  const { graph, facts, model } = sample()
  const caller = graph.byFile.get('client.ts')[0],
    helper = graph.byFile.get('server.ts')[0]
  const entity = { ...model, name: model.label }
  caller.outgoing = [{ target: helper }]
  const endpoints = [http('route', 'GET /users', 'client.ts')]
  assert.equal(usageIndex([entity], endpoints, graph, facts).get(entity)[0].route, endpoints[0])
  endpoints.push(http('route', 'GET /orders', 'client.ts'))
  assert.equal(usageIndex([entity], endpoints, graph, facts).get(entity)[0].route, undefined)
})
test('no model usage invented on restored sessions or duplicate identifiers', () => {
  const { graph, facts, findings, model } = sample()
  assert.equal(workflows(graph, findings).links.database.size, 0)
  assert.equal(
    workflows(graph, [...findings, { ...model, path: 'other.prisma' }], facts).links.database.size,
    0,
  )
})
