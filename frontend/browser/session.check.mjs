import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
import { fileURLToPath } from 'node:url'

const source = await build({
  stdin: {
    contents:
      "export {liveArchitecture,validLiveMap} from './engine/liveArchitecture';export {previewLines} from './engine/previewLines';export {pacedProgress,workerBudget} from './engine/workerBudget';export {readMember} from '../../../phase1/input';export {AnalysisController} from './state/AnalysisController';export {createBrowserEngine} from './engine/browserAnalysis';export {AnalysisSession} from './engine/AnalysisSession'",
    resolveDir: fileURLToPath(new URL('../src/browser/', import.meta.url)),
    loader: 'ts',
  },
  format: 'esm',
  platform: 'node',
  bundle: true,
  write: false,
})
const {
  liveArchitecture,
  validLiveMap,
  previewLines,
  pacedProgress,
  workerBudget,
  readMember,
  AnalysisController,
  AnalysisSession,
  createBrowserEngine,
} = await import(
  'data:text/javascript;base64,' + Buffer.from(source.outputFiles[0].contents).toString('base64')
)
const zip = { kind: 'zip', file: { name: 'test.zip' } }
const github = { kind: 'github', url: 'https://github.com/example/repo' }
function report(name = 'A') {
  return {
    name,
    evidence: {
      findings: [
        {
          kind: 'unresolved',
          label: 'Package or alias',
          basis: 'Static import resolution',
          path: 'src/main.ts',
          line: 1,
        },
      ],
      manifestsRead: 0,
      manifestsSkipped: 0,
      limited: false,
    },
    listed: 4,
    index: {
      hidden: 0,
      files: [
        { path: 'src/main.ts', size: 1, status: 'parsed' },
        { path: 'src/helper.ts', size: 1, status: 'parsed' },
        { path: 'missing.ts', size: 1, status: 'skipped', reason: 'unavailable' },
        { path: 'README.md', size: 1, status: 'unsupported' },
      ],
    },
    eligible: 3,
    fetched: 2,
    files: [
      {
        path: 'src/main.ts',
        lineCount: 32,
        language: 'typescript',
        symbols: [{ name: 'main', line: 2, kind: 'function_declaration' }],
      },
      { path: 'src/helper.ts', lineCount: 32, language: 'typescript', symbols: [] },
    ],
    edges: [{ source: 'src/main.ts', target: 'src/helper.ts', line: 1 }],
    partial: true,
    issues: { unavailable: 1 },
    unknown: 1,
  }
}
function deferred() {
  let resolve, reject
  const promise = new Promise((a, b) => {
    resolve = a
    reject = b
  })
  return { promise, resolve, reject }
}
function harness() {
  const jobs = [],
    reads = []
  const engine = {
    analyzeRepository(input, signal, progress, preview) {
      const task = { ...deferred(), input, signal, progress, preview }
      jobs.push(task)
      return task.promise
    },
    readSource(file, path, signal) {
      const task = { ...deferred(), file, path, signal }
      reads.push(task)
      return task.promise
    },
  }
  return { jobs, reads, engine, c: new AnalysisController(engine) }
}

test('saved sessions validate without a worker and discard the previous GitHub retry', async () => {
  const { c, jobs } = harness()
  const first = c.start(github)
  c.cancel()
  assert.equal(c.snapshot().retry, github.url)
  const read = deferred()
  const restoring = c.start({
    kind: 'portable',
    file: { size: 2, arrayBuffer: () => read.promise },
  })
  assert.equal(c.snapshot().progress.stage, 'Validating saved analysis')
  assert.equal(c.snapshot().retry, undefined)
  assert.equal(jobs.length, 1)
  jobs[0].resolve(report())
  await first
  assert.equal(c.snapshot().kind, 'portable')
  read.resolve(new TextEncoder().encode('{}').buffer)
  await restoring
  assert.equal(c.snapshot().status, 'error')
  assert.equal(c.snapshot().retry, undefined)
})

test('preserve coverage and source evidence without fabricated remote metadata', () => {
  const session = new AnalysisSession({}, github, report())
  const s = session.getRepositorySnapshot()
  assert.equal(s.coverage.skipped, 1)
  assert.equal(s.coverage.outsideScope, 1)
  assert.equal(s.coverage.partial, true)
  assert.equal(s.coverage.unknown, 1)
  assert.equal(s.repository.stars, undefined)
  assert.deepEqual(s.repository.structure.directories, ['src'])
  assert.deepEqual(s.repository.detected_languages, ['TypeScript'])
  for (const file of session.getSourceAnalysis()) {
    assert.equal(session.getSourceFile(file.path), file)
  }
  assert.equal(session.getSourceFile('missing.ts'), undefined)
  assert.equal(session.getSourceAnalysis()[0].imports[0].target, 'src/helper.ts')
  assert.equal(session.getSourceAnalysis()[0].symbols[0].kind, 'function')
  assert.equal(session.getDependencies()[0].evidence, 'src/main.ts:1')
  assert.equal(session.getArchitectureGraph(), session.getRepositoryContext().architecture)
  assert.equal(s.capabilities.documents, true)
})
test('dangling edges, invalid counts, invalid lines and duplicate paths fail closed', () => {
  for (const mutate of [
    (r) => (r.edges[0].target = 'missing'),
    (r) => (r.listed = 0),
    (r) => (r.files[0].symbols[0].line = 0),
    (r) => (r.files[1] = r.files[0]),
  ]) {
    const r = report()
    mutate(r)
    assert.throws(() => new AnalysisSession({}, zip, r), { code: 'invalid-report' })
  }
})
test('replaced analysis ignores stale progress, completion and errors', async () => {
  const { c, jobs } = harness()
  const a = c.start(github),
    b = c.start(github),
    d = c.start(github)
  assert(jobs[0].signal.aborted && jobs[1].signal.aborted)
  jobs[2].progress({ stage: 'Latest' })
  jobs[0].progress({ stage: 'Obsolete' })
  assert.equal(c.snapshot().progress.stage, 'Latest')
  jobs[2].resolve(report('current'))
  await d
  jobs[0].resolve(report('stale'))
  jobs[1].reject(Error('stale error'))
  await Promise.all([a, b])
  assert.equal(c.snapshot().session.getRepositorySnapshot().repository.name, 'current')
})
test('cancel and clear are idempotent, listeners unsubscribe', async () => {
  const { c, jobs } = harness()
  const trace = []
  const unsub = c.subscribe(() => trace.push(c.snapshot().status))
  const task = c.start(github)
  c.cancel()
  c.cancel()
  assert(jobs[0].signal.aborted)
  jobs[0].resolve(report())
  await task
  assert.equal(c.snapshot().status, 'cancelled')
  unsub()
  c.clear()
  c.clear()
  assert.deepEqual(trace, ['running', 'cancelled'])
  assert.deepEqual(c.snapshot(), { status: 'idle' })
})
test('latest excerpt wins and a new repository revokes the old session', async () => {
  const { c, jobs, reads } = harness()
  const start = c.start(zip)
  jobs[0].resolve(report())
  await Promise.resolve()
  const session = c.snapshot().session
  const next = c.select('src/helper.ts', 3)
  assert(reads[0].signal.aborted)
  reads[1].resolve('one\ntwo\nthree')
  await next
  reads[0].resolve('stale')
  await start
  assert.equal(c.snapshot().excerpt.content, 'one\ntwo\nthree')
  assert.equal(c.snapshot().selection.line, 3)
  await c.select('src/helper.ts', 1)
  assert.equal(reads.length, 2)
  const replacing = c.start(github)
  assert.throws(() => session.getSourceFile('src/helper.ts'), { code: 'disposed' })
  assert.throws(() => session.getSourceAnalysis(), { code: 'disposed' })
  assert.equal(c.snapshot().selection, undefined)
  jobs[1].resolve(report('new'))
  await replacing
  assert.equal(c.snapshot().excerpt, undefined)
  assert.equal(c.snapshot().session.getRepositorySnapshot().repository.name, 'new')
})
test('clear while reading source cannot resurrect a selection', async () => {
  const { c, jobs, reads } = harness()
  const task = c.start(zip)
  jobs[0].resolve(report())
  await Promise.resolve()
  c.clear()
  assert(reads[0].signal.aborted)
  reads[0].resolve('stale')
  await task
  assert.deepEqual(c.snapshot(), { status: 'idle' })
})
test('source failure leaves graph usable and can be retried', async () => {
  const { c, jobs, reads } = harness()
  const task = c.start(zip)
  jobs[0].resolve(report())
  await Promise.resolve()
  reads[0].reject(Error('private/path'))
  await task
  assert.equal(c.snapshot().readError, 'Cannot read this source.')
  const next = c.select('src/main.ts', 12)
  reads[1].resolve(Array.from({ length: 32 }, (_, i) => String(i + 1)).join('\n'))
  await next
  assert.equal(c.snapshot().excerpt.line_start, 6)
  assert.equal(c.snapshot().excerpt.line_end, 24)
  assert.equal(c.snapshot().excerpt.total_lines, 32)
  assert(!c.snapshot().readError)
})
test('reject absent paths, negative lines, remote excerpts and disposed reads', async () => {
  const session = new AnalysisSession({}, github, report())
  assert.throws(() => session.select('../x'), { code: 'unavailable' })
  assert.throws(() => session.select('src/main.ts', -2), { code: 'unavailable' })
  await assert.rejects(session.getSourceExcerpt({ path: 'src/main.ts' }), { code: 'unavailable' })
  session.dispose()
  session.dispose()
  await assert.rejects(session.getSourceExcerpt({ path: 'src/helper.ts' }), { code: 'disposed' })
})
test('worker cleanup on success, crash, invalid message, timeout and cancellation', async () => {
  for (const scenario of [
    'result',
    'crash',
    'malformed',
    'timeout',
    'cancel',
    'error',
    'decode',
    'post',
  ]) {
    let terminations = 0
    const worker = {
      terminate() {
        terminations++
      },
      postMessage() {
        if (scenario === 'post') throw Error()
      },
    }
    const engine = createBrowserEngine(() => worker, 10)
    const a = new AbortController()
    const p = engine.analyzeRepository(zip, a.signal, () => {})
    if (scenario === 'result') worker.onmessage({ data: { result: report() } })
    if (scenario === 'crash') worker.onerror()
    if (scenario === 'decode') worker.onmessageerror()
    if (scenario === 'malformed') worker.onmessage({ data: {} })
    if (scenario === 'cancel') a.abort()
    if (scenario === 'error') worker.onmessage({ data: { error: 'Input rejected' } })
    if (scenario === 'result') assert.equal((await p).name, 'A')
    else
      await assert.rejects(p, {
        code: { timeout: 'timeout', error: 'input', cancel: 'cancelled' }[scenario] || 'worker',
      })
    a.abort()
    assert.equal(terminations, 1)
    assert.equal(worker.onmessage, null)
  }
})
test('pre-aborted requests do not spawn workers and start failures are recoverable', async () => {
  let n = 0
  const e = createBrowserEngine(() => {
    n++
    throw Error('worker unavailable')
  })
  const a = new AbortController()
  a.abort()
  await assert.rejects(e.readSource({}, 'x', a.signal), { code: 'cancelled' })
  assert.equal(n, 0)
  const c = new AnalysisController(e)
  await c.start(zip)
  assert.equal(c.snapshot().code, 'worker')
  c.clear()
  assert.equal(c.snapshot().status, 'idle')
})
test('reject inconsistent, unsafe or missing index metadata', () => {
  for (const mutate of [
    (r) => delete r.index,
    (r) => (r.index.hidden = 1),
    (r) => (r.index.files[0].size = -1),
    (r) => (r.index.files[1].path = 'src/main.ts'),
    (r) => (r.index.files[2].reason = 'binary'),
    (r) => (r.index.files[3].path = '.env'),
    (r) => (r.index.files[3].path = '../readme'),
    (r) => (r.index.files[0].status = 'skipped'),
    (r) => (r.index.files[3].status = 'parsed'),
  ]) {
    const data = report()
    mutate(data)
    assert.throws(() => new AnalysisSession({}, github, data), { code: 'invalid-report' })
  }
})
test('filtered, unsupported and skipped paths cannot be selected', () => {
  const session = new AnalysisSession({}, github, report())
  for (const path of ['.env', 'README.md', 'missing.ts'])
    assert.throws(() => session.select(path), { code: 'unavailable' })
  session.dispose()
  assert.throws(() => session.getRepositorySnapshot(), { code: 'disposed' })
})
test('worker progress rejects impossible or partial counters and terminates once', async () => {
  for (const data of [
    { stage: '' },
    { stage: 'read', done: -1, total: 2 },
    { stage: 'read', done: 2, total: 1 },
    { stage: 'read', total: 4 },
    { stage: 'read', done: 1.5, total: 2 },
  ]) {
    let n = 0
    const worker = {
      terminate() {
        n++
      },
      postMessage() {},
    }
    const e = createBrowserEngine(() => worker)
    const p = e.analyzeRepository(zip, new AbortController().signal, () => assert.fail())
    worker.onmessage({ data })
    await assert.rejects(p, { code: 'worker' })
    assert.equal(n, 1)
  }
})
test('old worker callbacks cannot publish an index after cancellation', async () => {
  const worker = { terminate() {}, postMessage() {} }
  const a = new AbortController()
  const e = createBrowserEngine(() => worker)
  const p = e.analyzeRepository(zip, a.signal, () => assert.fail())
  const callback = worker.onmessage
  a.abort()
  callback({ data: { stage: 'old' } })
  callback({ data: { result: report() } })
  await assert.rejects(p, { code: 'cancelled' })
})

test('reject invalid or uncited evidence and incorrect coverage', () => {
  for (const mutate of [
    (e) => (e.findings[0].path = '.env'),
    (e) => (e.findings[0].line = 0),
    (e) => (e.findings[0].kind = 'other'),
    (e) => (e.findings = []),
    (e) => (e.manifestsRead = 2),
  ]) {
    const r = report()
    mutate(r.evidence)
    assert.throws(() => new AnalysisSession({}, zip, r), { code: 'invalid-report' })
  }
})

test('reject out-of-file symbols, import locations, evidence and missing line counts', () => {
  for (const mutate of [
    (r) => (r.files[0].symbols[0].line = 33),
    (r) => (r.edges[0].line = 33),
    (r) => (r.evidence.findings[0].line = 33),
    (r) => delete r.files[0].lineCount,
  ]) {
    const r = report()
    mutate(r)
    assert.throws(() => new AnalysisSession({}, zip, r), { code: 'invalid-report' })
  }
})
test('selection checks the cited file length before any source read', () => {
  const session = new AnalysisSession({}, github, report())
  assert.equal(session.select('src/main.ts', 32).line, 32)
  assert.throws(() => session.select('src/main.ts', 33), { code: 'unavailable' })
  session.dispose()
})

test('preview keeps UTF-8, BOM, CRLF, empty lines and the final newline across pages', () => {
  const encode = (s) => new TextEncoder().encode(s)
  for (const raw of [
    '',
    '\r\n',
    '\uFEFFhello\r\nworld\n',
    'a\n\uFEFFb\nlast\r',
    Array.from({ length: 50 }, (_, i) => (i % 2 ? '\u03b1' + i + '\r' : '')).join('\n'),
  ]) {
    const lines = raw.replace(/^\uFEFF/, '').split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      const end = Math.min(i + 19, lines.length)
      assert.equal(previewLines(encode(raw), i + 1, end), lines.slice(i, end).join('\n'))
    }
  }
  for (const [start, end] of [
    [0, 1],
    [1, 20],
    [1, 2],
    [3, 2],
    [NaN, 2],
  ])
    assert.throws(() => previewLines(encode('a'), start, end))
  assert.throws(() => previewLines(encode('a\0b'), 1, 1))
  assert.throws(() => previewLines(Uint8Array.of(255), 1, 1))
  assert.equal(previewLines(encode('\n'.repeat(1000000) + 'last'), 1000001, 1000001), 'last')
})
test('device hints and pacing preserve stage transitions and completion', () => {
  assert.deepEqual(workerBudget({}), { rawWidth: 4, interval: 60 })
  for (const device of [{ hardwareConcurrency: 2 }, { deviceMemory: 4 }]) {
    assert.deepEqual(workerBudget(device), { rawWidth: 2, interval: 120 })
  }
  const events = []
  let time = 0
  const send = pacedProgress(
    (...args) => events.push(args),
    60,
    () => time,
  )
  send('index', 0, 100)
  for (time = 1; time <= 100; time++) send('index', time, 100)
  send('done')
  assert.deepEqual(
    events.map(([stage, done]) => [stage, done]),
    [
      ['index', 0],
      ['index', 60],
      ['index', 100],
      ['done', undefined],
    ],
  )
})
test('preview uses the selected offset only, caches one window and excludes offsets from exports', async () => {
  const r = report()
  r.locations = new Uint32Array([10, 5, 5, 0, 1, 50, 8, 12, 8, 2])
  const calls = []
  const session = new AnalysisSession(
    {
      readSource: async (...args) => {
        calls.push(args.at(-1))
        return 'excerpt'
      },
    },
    zip,
    r,
  )
  await session.getSourceExcerpt({ path: 'src/helper.ts', line: 2 })
  await session.getSourceExcerpt({ path: 'src/helper.ts', line: 5 })
  assert.deepEqual(calls, [
    { start: 1, end: 19, member: { start: 50, packed: 8, size: 12, method: 8, crc: 2 } },
  ])
  await session.getSourceExcerpt({ path: 'src/helper.ts', line: 32 })
  assert.equal(calls.length, 2)
  assert.equal(calls[1].start, 26)
  assert.equal(calls[1].end, 32)
  assert.ok(!session.exportPortable().includes('locations'))
  assert.throws(() => new AnalysisSession({}, github, r), { code: 'invalid-report' })
  assert.throws(() => new AnalysisSession({}, zip, { ...r, locations: new Uint32Array(1) }), {
    code: 'invalid-report',
  })
  session.dispose()
})
test('member reader rejects invalid offsets, sizes, methods and CRCs', async () => {
  const blob = new Blob(['abc'])
  const member = { start: 0, packed: 3, size: 3, method: 0, crc: 0x352441c2 }
  assert.equal(new TextDecoder().decode(await readMember(blob, member, 3)), 'abc')
  for (const change of [
    { start: -1 },
    { start: 1 },
    { start: NaN },
    { size: 2 },
    { method: 7 },
    { crc: 0 },
  ]) {
    await assert.rejects(readMember(blob, { ...member, ...change }, 3))
  }
  await assert.rejects(readMember(blob, member, 2), /file limit/)
})

test('preview waits for parsed targets, covers cycles and ignores skipped targets', () => {
  const frames = []
  const update = liveArchitecture(
    'demo',
    (m) => frames.push(structuredClone(m)),
    100,
    () => 0,
  )(['src/a/x.ts', 'src/b/y.ts', 'src/b/z.ts', 'src/c/f.ts'].map((path) => ({ path })))
  update('src/a/x.ts', ['src/b/y.ts', 'src/c/f.ts'])
  update('src/b/y.ts', ['src/a/x.ts', 'src/b/y.ts'])
  update('src/b/z.ts', ['src/b/y.ts'])
  update('src/c/f.ts')
  assert.deepEqual(
    frames.map((m) => [m.parsed, m.skipped, m.imports]),
    [
      [0, 0, 0],
      [1, 0, 0],
      [2, 0, 3],
      [3, 1, 4],
    ],
  )
  assert.ok(frames.every(validLiveMap))
  const m = frames.at(-1)
  assert.equal(m.prefix, 'src/')
  assert.deepEqual(
    m.groups.map((g) => g.path),
    ['src/b/', 'src/a/', 'src/c/'],
  )
  assert.deepEqual(m.links, [
    [2, 1, 0],
    [1, 0, 0],
    [0, 0, 0],
  ])
  for (const mutate of [
    (v) => (v.groups[0].path = '../private'),
    (v) => (v.groups[0].sample = ['src/b/.env.js']),
    (v) => (v.links[1][2] = 1),
    (v) => (v.parsed = 100),
    (v) => v.groups.pop(),
    (v) => (v.links[0][0] = -1),
  ]) {
    const bad = structuredClone(m)
    mutate(bad)
    assert.equal(validLiveMap(bad), false)
  }
})
test('empty, wide and deep previews stay bounded and preserve global counts', () => {
  const frames = []
  const open = liveArchitecture(
    'demo',
    (m) => frames.push(structuredClone(m)),
    100,
    () => 1,
  )
  open([])
  assert.ok(validLiveMap(frames[0]))
  const entries = Array.from({ length: 30000 }, (_, i) => ({ path: 'src/nested/' + i + '.ts' }))
  const update = open(entries)
  for (const [i, e] of entries.entries()) update(e.path, i ? [entries[i - 1].path] : [])
  const m = frames.at(-1)
  assert.equal(m.totalGroups, 30000)
  assert.equal(m.groups.length, 30000)
  assert.equal(m.imports, 29999)
  assert.ok(validLiveMap(m))
  assert.ok(frames.length <= 5)
  assert.equal(Object.keys(m.links[29999]).length,1)
  assert.equal(m.links[29999][29998],1)
})
test('preview is scoped to a running job and discarded on replacement, cancellation and failure', async () => {
  const { c, jobs } = harness()
  const a = c.start(github)
  jobs[0].preview({ name: 'first' })
  jobs[0].progress({ stage: 'Reading' })
  assert.equal(c.snapshot().preview.name, 'first')
  const b = c.start(zip)
  jobs[0].preview({ name: 'stale' })
  assert.equal(c.snapshot().preview, undefined)
  jobs[1].preview({ name: 'second' })
  c.cancel()
  jobs[1].preview({ name: 'late' })
  assert.equal(c.snapshot().preview, undefined)
  const d = c.start(github)
  jobs[2].preview({ name: 'third' })
  jobs[2].reject(Error('example'))
  jobs[0].resolve(report())
  jobs[1].resolve(report())
  await Promise.all([a, b, d])
  assert.equal(c.snapshot().status, 'error')
  assert.equal(c.snapshot().preview, undefined)
})
test('malformed worker preview terminates safely', async () => {
  let closed = 0
  const worker = {
    terminate() {
      closed++
    },
    postMessage() {},
  }
  const engine = createBrowserEngine(() => worker)
  const job = engine.analyzeRepository(
    zip,
    new AbortController().signal,
    () => {},
    () => assert.fail(),
  )
  worker.onmessage({ data: { map: { groups: [] } } })
  await assert.rejects(job, { code: 'worker' })
  assert.equal(closed, 1)
})
