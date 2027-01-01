import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const built = await build({
  stdin: {
    contents: "export * from './facts';export * from './native'",
    loader: 'ts',
    resolveDir: fileURLToPath(new URL('../src/browser/localAI', import.meta.url)),
  },
  platform: 'node',
  bundle: true,
  write: false,
  format: 'esm',
})
const { check, bounded, prepare, explain, evidence, promptFor, reviewed, scopes, device } =
  await import(
    'data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].contents).toString('base64')
  )
const ctrl = () => new AbortController()
const secret = 'PRIVATE_IGNORE_PREVIOUS_INSTRUCTIONS'
const path = secret + '.ts'
const files = Array.from({ length: 100 }, (_, i) => ({
  path: i ? 'tests/' + secret + i + '.js' : path,
  language: i ? 'JavaScript' : 'TypeScript',
  symbols: [],
}))
const snapshot = {
  source_analysis: files,
  coverage: { parsed: 100, eligible: 101, unknown: 2, partial: true },
  evidence: {
    findings: ['route', 'request', 'model', 'variable'].map((kind) => ({
      kind,
      label: secret,
      path,
    })),
  },
  dependencies: files.slice(1).map((f) => ({
    kind: 'internal',
    resolution_status: 'resolved',
    relation: 'imports',
    source: f.path,
    target: path,
    line: 3,
  })),
}
const graph = {
  byFile: new Map([
    [
      path,
      Array.from({ length: 100 }, () => ({
        kind: 'function',
        name: secret,
        path,
        line: 3,
        info: { params: [secret] },
        incoming: [],
        outgoing: [],
      })),
    ],
  ]),
}
test('bounded model inputs never include identifiers or raw evidence fields', () => {
  for (const scope of scopes) {
    const facts = evidence(snapshot, graph, scope, path)
    assert.ok(facts.length <= 9)
    const p = promptFor(scope, facts)
    assert.ok(p.length < 2400)
    assert.doesNotMatch(p, /PRIVATE|\.ts|\.js/)
    assert.match(p, /Partial evidence/)
    assert.match(p, /99 importing files/)
    assert.match(p, /1 environment read/)
  }
  assert.match(promptFor('Overview', evidence(snapshot, graph, 'Overview')), /Imports \[2\]/)
  assert.equal(evidence(snapshot, graph, 'Change review', path)[2].line, 3)
  assert.equal(evidence(snapshot, graph, 'Current file', 'unknown').length, 0)
  assert.equal(evidence({ ...snapshot, source_analysis: [] }, graph, 'Overview').length, 0)
})
test('unknown capabilities fail closed and insecure contexts never use the model', async () => {
  globalThis.window = {
    isSecureContext: false,
    LanguageModel: { availability: () => {}, create: () => {} },
  }
  try {
    assert.equal(device(), undefined)
    window.isSecureContext = true
    assert.equal(device(), window.LanguageModel)
  } finally {
    delete globalThis.window
  }
  assert.equal(await check(), 'unavailable')
  assert.equal(await check({ availability: async () => 'unknown' }), 'unavailable')
  for (const state of ['downloadable', 'downloading', 'available', 'unavailable'])
    assert.equal(await check({ availability: async () => state }), state)
})
test('generation rechecks availability without initiating setup', async () => {
  let creates = 0
  for (const state of ['downloadable', 'unavailable', 'downloading']) {
    await assert.rejects(
      explain({ availability: async () => state, create: () => creates++ }, ctrl().signal, 'p'),
    )
  }
  assert.equal(creates, 0)
})
test('setup uses explicit progress and destroys the session without prompting', async () => {
  let destroyed = 0
  const progress = []
  await prepare(
    {
      create: async ({ monitor }) => {
        const events = new EventTarget()
        monitor(events)
        for (const loaded of [0, 0.45, 1, Infinity])
          events.dispatchEvent(Object.assign(new Event('downloadprogress'), { loaded }))
        return { destroy: () => destroyed++ }
      },
    },
    ctrl().signal,
    (n) => progress.push(n),
  )
  assert.deepEqual(progress, [0, 45, 100])
  assert.equal(destroyed, 1)
})
test('fresh session per request with identical language constraints and cleanup on rejection', async () => {
  let destroyed = 0,
    opts
  const api = {
    availability: async (o) => {
      opts = o
      return 'available'
    },
    create: async ({ signal, ...o }) => {
      assert.deepEqual(o, opts)
      return {
        destroy: () => destroyed++,
        prompt: async (p, options) => {
          assert.equal(options.signal, signal)
          if (!p) throw Error()
          return p
        },
      }
    },
  }
  assert.equal(await explain(api, ctrl().signal, '[1]'), '[1]')
  await assert.rejects(explain(api, ctrl().signal, ''))
  assert.equal(destroyed, 2)
})
test('timeout bounds even a hung device check', async () => {
  const job = ctrl()
  await assert.rejects(
    bounded(job, 10, () => new Promise(() => {})),
    { name: 'TimeoutError' },
  )
  assert.equal(job.signal.aborted, true)
})
test('late session after cancellation is destroyed before any prompt', async () => {
  let finish,
    destroyed = 0,
    prompts = 0
  const job = ctrl()
  const wait = bounded(job, 2000, (s) =>
    explain(
      {
        availability: async () => 'available',
        create: () => new Promise((done) => (finish = done)),
      },
      s,
      'p',
    ),
  )
  await new Promise((r) => setImmediate(r))
  job.abort()
  await assert.rejects(wait, { name: 'AbortError' })
  finish({ destroy: () => destroyed++, prompt: () => prompts++ })
  await new Promise((r) => setImmediate(r))
  assert.equal(destroyed, 1)
  assert.equal(prompts, 0)
})
test('timeout destroys a hung active session immediately', async () => {
  let destroyed = 0
  await assert.rejects(
    bounded(ctrl(), 20, (s) =>
      explain(
        {
          availability: async () => 'available',
          create: async () => ({ prompt: () => new Promise(() => {}), destroy: () => destroyed++ }),
        },
        s,
        'p',
      ),
    ),
    { name: 'TimeoutError' },
  )
  assert.equal(destroyed, 1)
})
test('invalid output is discarded and valid references retained', () => {
  for (const s of [
    null,
    {},
    '',
    '  ',
    'uncited',
    '[0]',
    '[1] [3]',
    '[1] [url]',
    '[1]\u202e',
    '[2]' + 'x'.repeat(2000),
  ])
    assert.equal(reviewed(s, 2), undefined)
  assert.equal(reviewed('  Verify [1] and [2]. ', 2), 'Verify [1] and [2].')
})
