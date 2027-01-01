import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const src = await build({
  stdin: {
    contents:
      "export * from './src/browser/environment/model';export * from './src/browser/engine/verifyEvidence'",
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    loader: 'ts',
  },
  platform: 'node',
  bundle: true,
  format: 'esm',
  write: false,
})
const { classify, variables, filterVariables, verifyEvidence } = await import(
  'data:text/javascript;base64,' + Buffer.from(src.outputFiles[0].contents).toString('base64')
)
const read = (label, path = 'api/a.ts', line = 1) => ({
  kind: 'variable',
  label,
  path,
  line,
  basis: 'process.env reference',
})
test('name inference uses segment boundaries and distinguishes settings', () => {
  for (const [name, group] of Object.entries({
    API_KEY: 'API keys',
    SVC_APIKEY: 'API keys',
    DB_PASSWORD: 'Credentials',
    GITHUB_TOKEN: 'Credentials',
    TOKENIZER: 'Settings',
    DATABASE_URL: 'Connections',
    PORT: 'Connections',
    SECRET_API_KEY: 'Credentials',
    MONKEY: 'Settings',
    MODE: 'Settings',
  }))
    assert.equal(classify(name), group, name)
})
test('group by name, sort lines and restrict scope to precise folders and files', () => {
  const rows = [
    read('KEY', 'api/a.ts', 5),
    read('KEY', 'api/a.ts', 1),
    read('KEY', 'api/sub/x.js'),
    read('KEY', 'api2/a.ts'),
    read('OTHER', 'api/a.tsx'),
    { ...read('NO'), kind: 'tech' },
  ]
  const group = variables(rows, 'api/')
  assert.equal(group.length, 2)
  assert.equal(group[0].files.size, 2)
  assert.equal(group[0].reads, 3)
  assert.deepEqual(
    group[0].files.get('api/a.ts').map((f) => f.line),
    [1, 5],
  )
  assert.equal(variables(rows, 'api/a.ts').length, 1)
  assert.equal(filterVariables(group, 'sub/X').length, 1)
  assert.equal(filterVariables(group, 'missing').length, 0)
})
test('flags public prefixes and import.meta.env, without inferring configuration', () => {
  const vars = variables(
    [
      read('VITE_API_KEY'),
      read('NEXT_PUBLIC_URL'),
      { ...read('MODE'), basis: 'import.meta.env reference' },
      read('PRIVATE_KEY'),
    ],
    '',
  )
  assert.deepEqual(
    vars.filter((v) => v.clientHint).map((v) => v.name),
    ['MODE', 'NEXT_PUBLIC_URL', 'VITE_API_KEY'],
  )
})
test('reject malformed variable evidence before it reaches any view', () => {
  const report = (f) => ({
    unknown: 0,
    evidence: { findings: [f], limited: false, manifestsRead: 0, manifestsSkipped: 0 },
    index: { files: [{ status: 'parsed', path: f.path }] },
  })
  const f = read('OK')
  const check = (f) => verifyEvidence(report(f), new Map([[f.path, 5]]))
  assert.doesNotThrow(() => check(f))
  for (const invalid of [
    { label: 'KEY=value' },
    { label: 'client key' },
    { basis: 'process.env reference = hidden' },
    { line: 0 },
    { line: 6 },
  ])
    assert.throws(() => check({ ...f, ...invalid }))
})
test('10,000 references remain grouped without mutating inputs', () => {
  const refs = Array.from({ length: 10000 }, (_, i) =>
    Object.freeze(read('REGION', 'worker/' + (i % 100) + '.js', i + 1)),
  )
  const [v] = variables(refs, '')
  assert.equal(v.files.size, 100)
  assert.equal(v.reads, 10000)
})
