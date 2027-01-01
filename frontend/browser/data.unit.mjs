import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const src = await build({
  stdin: {
    contents:
      "export * from './src/browser/data/model';export * from './src/browser/engine/verifyEvidence'",
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    loader: 'ts',
  },
  platform: 'node',
  bundle: true,
  format: 'esm',
  write: false,
})
const { schemaGraph, findTables, verifyEvidence } = await import(
  'data:text/javascript;base64,' + Buffer.from(src.outputFiles[0].contents).toString('base64')
)
const model = (table, target, path = 'api/' + table + '.py') => ({
  kind: 'model',
  path,
  line: 2,
  label: table,
  basis: 'SQLAlchemy declarative base and table name',
  schema: {
    table,
    tableLine: 3,
    limited: false,
    columns: [
      { name: 'id', type: 'Integer', primary: true, line: 4 },
      ...(target !== undefined
        ? [{ name: 'owner_id', line: 5, primary: false, reference: { line: 6, target } }]
        : []),
    ],
  },
})
test('exact incoming, outgoing and self references', () => {
  const graph = schemaGraph([
    model('users', 'users.id'),
    model('orders', 'users.id'),
    model('other', 'unknown.id'),
  ])
  const users = graph.nodes.find((n) => n.name === 'users')
  assert.equal(graph.matched, 2)
  assert.equal(graph.unresolved, 1)
  assert.equal(graph.incoming.get(users).length, 2)
  assert.equal(graph.outgoing.get(users)[0].target, users)
})
test('ambiguity survives filtering and cannot fabricate links', () => {
  const graph = schemaGraph([
    model('users'),
    model('users', undefined, 'api2/u.py'),
    model('orders', 'users.id'),
    model('job', null),
    model('items', 'orders.absent'),
  ])
  assert.equal(graph.matched, 0)
  assert.equal(graph.unresolved, 3)
  assert.equal(findTables(graph.nodes, 'api/', 'USERS').length, 1)
  assert.equal(findTables(graph.nodes, 'api/orders.py', 'owner_id').length, 1)
  assert.equal(findTables(graph.nodes, 'api2/', 'missing').length, 0)
  assert.equal(
    graph.outgoing.get(graph.nodes.find((n) => n.name === 'orders'))[0].reason,
    'Ambiguous table',
  )
})
test('duplicate column names remain unresolved', () => {
  const f = model('accounts')
  f.schema.columns.push({ ...f.schema.columns[0] })
  assert.equal(schemaGraph([f, model('orders', 'accounts.id')]).unresolved, 1)
})
test('report validation rejects malformed identifiers, types, missing locations and excess fields', () => {
  function check(f) {
    verifyEvidence(
      {
        unknown: 0,
        evidence: { findings: [f], limited: false, manifestsRead: 0, manifestsSkipped: 0 },
        index: { files: [{ status: 'parsed', path: f.path }] },
      },
      new Map([[f.path, 8]]),
    )
  }
  assert.doesNotThrow(() => check(model('orders', 'users.id')))
  const wide = model('orders', 'users.id')
  wide.schema.columns = Array.from({ length: 201 }, (_, i) => ({
    ...wide.schema.columns[0],
    name: 'id' + i,
  }))
  assert.doesNotThrow(() => check(wide))
  for (const mutate of [
    (s) => (s.table = 'bad name'),
    (s) => (s.tableLine = 10),
    (s) => (s.columns[0].primary = 1),
    (s) => (s.columns[0].name = 'invalid!'),
    (s) => (s.columns[0].type = 'string assignment'),
    (s) => (s.columns[1].reference.target = 'a.b.c'),
    (s) => (s.columns[1].reference.line = 4),
    (s) => (s.columns = Array(201).fill(s.columns[0]).concat({ name: 'bad name' })),
  ]) {
    const f = model('orders', 'users.id')
    mutate(f.schema)
    assert.throws(() => check(f))
  }
})
test('large cyclic schema projection stays iterative', () => {
  const graph = schemaGraph(
    Array.from({ length: 5000 }, (_, i) => model('t' + i, 't' + ((i + 1) % 5000) + '.id')),
  )
  assert.equal(graph.matched, 5000)
  assert.equal(graph.unresolved, 0)
})
