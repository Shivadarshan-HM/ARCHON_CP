import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const src = await build({
  entryPoints: ['../src/browser/http/model.ts'],
  platform: 'node',
  bundle: true,
  format: 'esm',
  write: false,
})
const { collect, summarize, methods } = await import(
  'data:text/javascript;base64,' + Buffer.from(src.outputFiles[0].contents).toString('base64')
)
const site = (label, path = 'api/main.ts', kind = 'route', line = 2) => ({
  label,
  path,
  kind,
  line,
  basis: 'Express registration',
})
test('group by exact path, verb and side while preserving evidence', () => {
  const data = collect(
    [
      site('GET /'),
      site('GET /', 'api/b.ts'),
      site('GET /', 'web/a.ts', 'request'),
      site('GET /Books'),
      site('GET /books'),
      site('GET /books/'),
      site('POST /books'),
    ],
    '',
  )
  assert.equal(data.route.size, 4)
  assert.equal(data.request.size, 1)
  assert.equal(data.route.get('/').get('GET').sites.length, 2)
  assert.equal(summarize(data.route, '').pairs, 5)
  assert.equal(summarize(data.route, 'api/b.ts').pairs, 1)
  assert.equal(summarize(data.route, 'EXPress').pairs, 5)
  assert.equal(summarize(data.route, 'post /books').totals.get('POST'), 1)
})
test('module and file scopes never leak into similar paths', () => {
  const list = ['api/x.ts', 'api/x.tsx', 'api2/x.ts', 'api/sub/y.ts'].map((p) => site('GET /', p))
  assert.equal(collect(list, 'api/').route.get('/').get('GET').sites.length, 3)
  assert.equal(collect(list, 'api/x.ts').route.get('/').get('GET').sites.length, 1)
})
test('ignore unrelated and unsupported findings', () => {
  const list = [
    'GET //other',
    'GET /a?secret',
    'GET https://example.org',
    'GET /a#b',
    'get /x',
    'COPY /x',
    'GET /x y',
    'GET ',
    'GET',
  ].map((x) => site(x))
  list.push(site('POST /', 'x', 'tech'), site('GET /', 'x', 'request', 0))
  assert.equal(collect(list, '').route.size, 0)
  assert.equal(collect(list, '').request.size, 0)
})
test('all methods and 10000 records retain stable counts', () => {
  const list = Array.from({ length: 10000 }, (_, i) => site(methods[i % 7] + ' /v1/items/{id}'))
  const summary = summarize(collect(list, '').route, '')
  assert.equal(summary.pairs, 7)
  assert.deepEqual([...summary.totals.keys()], methods)
  assert.equal(
    summary.rows[0].entries.reduce((n, e) => n + e.sites.length, 0),
    10000,
  )
})
