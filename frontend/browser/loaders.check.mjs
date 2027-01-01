import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
import { zipSync, strToU8 } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { File } from 'node:buffer'
const result = await build({
  entryPoints: ['../src/browser/engine/loadRepository.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
})
const { loadRepository, githubAddress } = await import(
  'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64')
)
const item = (relativePath, size = 1) => ({
  relativePath,
  file: {
    name: relativePath.split('/').at(-1),
    size,
    arrayBuffer: async () => new Uint8Array(size).buffer,
  },
})
const folder = (...items) => loadRepository({ kind: 'folder', items }, () => {})
const zip = (files) =>
  loadRepository(
    {
      kind: 'zip',
      file: new File(
        [zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])))],
        'demo.zip',
      ),
    },
    () => {},
  )
test('canonical public URL, www and clone URL', () => {
  assert.equal(
    githubAddress(' https://www.github.com/org-name/app.git/ '),
    'https://github.com/org-name/app.git',
  )
  assert.equal(githubAddress('https://github.com/a/b.c'), 'https://github.com/a/b.c')
})
test('reject ambiguous or non-repository URLs before any fetch', () => {
  for (const url of [
    'http://github.com/a/b',
    'https://example.com/a/b',
    'https://github.com.evil.test/a/b',
    'https://u@github.com/a/b',
    'https://github.com/a/b/tree/main/../private',
    'https://github.com/a/b/tree/main/%2fsecret',
    'https://github.com/a/b/commit/main',
    'https://github.com/a/b/tree/main?token=secret',
    'https://github.com/a/b?x',
    'https://github.com/a/b#readme',
    'https://github.com/a/..',
    'https://github.com/a/%2e',
    'https://github.com/-a/b',
    'https://github.com/a/.git',
    'https://github.com:443/a/b',
  ])
    assert.throws(() => githubAddress(url))
})
test('folder and wrapped ZIP derive the same paths and byte content', async () => {
  const files = { 'demo/a.py': 'x', 'demo/src/α.ts': 'y' }
  const f = await folder(
    ...Object.entries(files).map(([relativePath, v]) => ({
      relativePath,
      file: new File([v], relativePath.split('/').at(-1)),
    })),
  )
  const z = await zip(files)
  const contents = (t) => Promise.all(t.entries.map(async (e) => [e.path, ...(await e.read())]))
  assert.deepEqual(await contents(f), await contents(z))
})
test('folder rejects mixed roots, empty, unsafe and conflicting paths', async () => {
  await assert.rejects(folder())
  for (const paths of [
    ['demo/a', 'other/b'],
    ['demo/../x'],
    ['demo//x'],
    ['demo/./x'],
    ['.git/a.py'],
    ['demo/a', 'demo/a'],
    ['demo/a', 'demo/a/b'],
    ['demo/\\x'],
    ['demo/a:b'],
    ['x'],
    ['demo/' + 'x'.repeat(4096)],
  ])
    await assert.rejects(folder(...paths.map((p) => item(p))))
  await assert.rejects(folder({ ...item('demo/a'), relativePath: 'demo/b' }))
})
test('lazy source accounting includes large files but excludes ignored trees and binary assets', async () => {
  const items = [
    '.env.ts',
    'node_modules/a.js',
    'dist/b.js',
    'credentials.py',
    'data.bin',
    'tooBig.ts',
    'ok.py',
  ].map((p) => item('root/' + p, p === 'tooBig.ts' ? 262145 : 7))
  for (const { file } of items)
    file.arrayBuffer = () => {
      throw Error('read')
    }
  const tree = await folder(...items)
  assert.equal(tree.bytes, 262145 + 7)
  await assert.rejects(tree.entries.at(-1).read(), /unavailable/)
})
test('folder count and 64 MiB boundary without allocating contents', async () => {
  const items = Array.from({ length: 257 }, (_, i) => item('r/' + i + '.ts', 262144))
  assert.equal((await folder(...items)).bytes, 257 * 262144)
  assert.equal((await folder(...items.slice(1))).bytes, 64 * 1024 * 1024)
  const many = Array.from({ length: 10001 }, (_, i) => item('r/' + i + '.go'))
  assert.equal((await folder(...many)).entries.length, 10001)
  await assert.rejects(folder(items[0], items[0]), /Duplicate/)
})
test('ZIP rejects traversal, collisions, oversized and mislabeled inputs', async () => {
  await assert.rejects(zip({ '../unsafe.js': 'x' }))
  await assert.rejects(zip({ 'r/a': 'x', 'r/a/b': 'x' }))
  for (const file of [new File(['invalid'], 'x.zip'), { name: 'x.tar', size: 1 }])
    await assert.rejects(
      loadRepository({ kind: 'zip', file }, () => {}),
      /ZIP|zip/,
    )
})
test('commit archive and tree fallback request a pinned commit without credentials', async (t) => {
  const sha = 'b'.repeat(40)
  const archive = zipSync({ 'demo-main/src/a.js': strToU8('x') })
  let fallback = false
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    if (url === 'https://api.github.com/repos/a/b')
      return Response.json({ default_branch: 'trunk' })
    if (url.endsWith('/commits/trunk')) return Response.json({ sha })
    if (url.endsWith('/zip/' + sha))
      return fallback ? new Response(null, { status: 403 }) : new Response(archive)
    if (url.endsWith('/git/trees/' + sha + '?recursive=1'))
      return Response.json({
        truncated: true,
        tree: [
          { type: 'blob', mode: '100644', sha, path: 'src/a.js', size: 1 },
          { type: 'blob', mode: '120000', path: 'link' },
        ],
      })
    if (url.endsWith('/git/blobs/' + sha)) return new Response('x')
    throw Error(url)
  })
  for (fallback of [false, true]) {
    const tree = await loadRepository(
      { kind: 'github', url: 'https://www.github.com/a/b.git' },
      () => {},
    )
    assert.equal(tree.commit, sha)
    assert.deepEqual(
      tree.entries.map((e) => e.path),
      ['src/a.js'],
    )
    assert.equal((await tree.entries[0].read())[0], 120)
    if (fallback) {
      assert.match(tree.warning, /truncated/)
      assert.equal(tree.limit, Number.MAX_SAFE_INTEGER)
    }
  }
})

test('fallback accounts for known, hidden, malformed and declining GitHub quota', async (t) => {
  const sha = 'a'.repeat(40)
  let quota, blobs
  const headers = () => (quota === undefined ? {} : { 'x-ratelimit-remaining': quota })
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.endsWith('/a/b')) return Response.json({ default_branch: 'main' })
    if (url.endsWith('/commits/main')) return Response.json({ sha })
    if (url.includes('/zip/')) throw Error('unavailable')
    if (url.includes('/git/trees/'))
      return Response.json(
        { tree: [{ type: 'blob', mode: '100644', sha, path: 'a.js', size: 1 }] },
        { headers: headers() },
      )
    assert.ok(url.endsWith('/git/blobs/' + sha))
    blobs++
    return new Response('x', { headers: { 'x-ratelimit-remaining': '0' } })
  })
  for (const [raw, limit] of [
    [undefined, Number.MAX_SAFE_INTEGER],
    ['', Number.MAX_SAFE_INTEGER],
    ['-1', Number.MAX_SAFE_INTEGER],
    ['1e9', Number.MAX_SAFE_INTEGER],
    ['0', 0],
    ['5', 5],
    ['6', 6],
    ['27', 27],
    ['57', 57],
  ]) {
    quota = raw
    blobs = 0
    const tree = await loadRepository({ kind: 'github', url: 'https://github.com/a/b' }, () => {})
    assert.equal(tree.limit, limit)
    if (limit) await tree.entries[0].read()
    await assert.rejects(tree.entries[0].read(), /quota is low/)
    assert.equal(blobs, limit ? 1 : 0)
  }
})

test('metadata quota reserve and invalid branches stop before further requests', async (t) => {
  let branch, calls
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    return Response.json({ default_branch: branch }, { headers: { 'x-ratelimit-remaining': '0' } })
  })
  for (branch of ['main', '.', '..', '', null]) {
    calls = 0
    await assert.rejects(
      loadRepository({ kind: 'github', url: 'https://github.com/a/b' }, () => {}),
      branch === 'main' ? /quota is low/ : /could not be read/,
    )
    assert.equal(calls, 1)
  }
})

test('GitHub unavailable, missing and quota errors surface actionable messages', async (t) => {
  for (const status of [404, 429, 403, 500]) {
    const mock = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status }))
    await assert.rejects(
      loadRepository({ kind: 'github', url: 'https://github.com/a/b' }, () => {}),
      /ZIP/,
    )
    mock.mock.restore()
  }
})

test('archive diagnostics are bounded, safe and preserve partial coverage', async (t) => {
  const sha = 'b'.repeat(40)
  let scenario
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(url)
    assert.equal(options.credentials, 'omit')
    assert.equal(options.cache, 'no-store')
    assert.equal(options.referrerPolicy, 'no-referrer')
    assert.equal(options.redirect, 'error')
    assert.deepEqual(Object.keys(options.headers), ['Accept'])
    if (url.endsWith('/a/b')) return Response.json({ default_branch: 'main' })
    if (url.endsWith('/commits/main')) return Response.json({ sha })
    if (url.endsWith('/zip/' + sha)) return scenario()
    assert.ok(
      url.endsWith('/git/trees/' + sha + '?recursive=1') || url.endsWith('/git/trees/' + sha),
    )
    return Response.json({ tree: [], truncated: true })
  })
  const load = () => loadRepository({ kind: 'github', url: 'https://github.com/a/b' }, () => {})
  const cases = [
    [
      () => {
        throw new DOMException('PRIVATE_DETAIL', 'TimeoutError')
      },
      /timed out/,
    ],
    [
      () => {
        throw new TypeError('PRIVATE_DETAIL')
      },
      /cross-origin/,
    ],
    [() => new Response('PRIVATE_DETAIL', { status: 503 }), /HTTP 503/],
    [() => new Response(null, { status: 204 }), /no ZIP data/],
  ]
  for (const [run, pattern] of cases) {
    calls.length = 0
    scenario = run
    const tree = await load()
    assert.match(tree.warning, pattern)
    assert.match(tree.warning, /^Partial: truncated/)
    assert.doesNotMatch(tree.warning, /PRIVATE_DETAIL|https:/)
    assert.equal(calls.length, 5)
  }
  for (const body of ['PRIVATE_DETAIL', zipSync({ '../unsafe.py': strToU8('pass') })]) {
    calls.length = 0
    scenario = () => new Response(body)
    await assert.rejects(load(), /ZIP|repository path/)
    assert.equal(calls.length, 3)
  }
})

// Use the same real loader with a synthetic clock and no external requests.
test('a slow clock does not cancel GitHub reads', async (t) => {
  const sha = 'a'.repeat(40)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(url)
    if (url.endsWith('/a/b')) return Response.json({ default_branch: 'main' })
    if (url.endsWith('/commits/main')) return Response.json({ sha })
    if (url.includes('/zip/')) throw Error('archive unavailable')
    if (url.includes('/git/trees/'))
      return Response.json({
        tree: [{ path: 'ok.js', sha, mode: '100644', type: 'blob', size: 20 }],
      })
    if (url.includes('/git/blobs/')) return new Response('x'.repeat(20))
    throw Error('unexpected request')
  })
  const tree = await loadRepository({ kind: 'github', url: 'https://github.com/a/b' }, () => {})
  t.mock.method(globalThis.performance, 'now', () => Number.MAX_SAFE_INTEGER)
  const results = []
  for await (const result of tree.sources(tree.entries)) results.push(result.reason)
  assert.deepEqual(results, [undefined])
  assert.doesNotMatch(tree.warning, /time budget/)
  assert.equal(calls.length, 6)
})
test('raw access stops on explicit denial and does not send credentials or a referrer', async (t) => {
  const sha = 'b'.repeat(40)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options })
    if (url.endsWith('/a/b')) return Response.json({ default_branch: 'main' })
    if (url.endsWith('/commits/main')) return Response.json({ sha })
    if (url.includes('/zip/')) throw Error('archive unavailable')
    if (url.includes('/git/trees/'))
      return Response.json({
        tree: ['nested/a %?#.ts', 'second.js'].map((path) => ({
          type: 'blob',
          mode: '100644',
          sha,
          path,
          size: 5,
        })),
      })
    return new Response('PRIVATE', { status: 403 })
  })
  const tree = await loadRepository({ kind: 'github', url: 'https://github.com/a/b' }, () => {})
  const results = []
  for await (const result of tree.sources(tree.entries)) results.push(result.reason)
  assert.deepEqual(results, ['unavailable', 'unavailable'])
  assert.match(tree.warning, /throttled/)
  assert.doesNotMatch(tree.warning, /PRIVATE/)
  assert.equal(calls.length, 5)
  const { url, options } = calls.at(-1)
  assert.equal(url, 'https://raw.githubusercontent.com/a/b/' + sha + '/nested/a%20%25%3F%23.ts')
  assert.equal(options.redirect, 'error')
  assert.equal(options.referrerPolicy, 'no-referrer')
  assert.equal(options.cache, 'no-store')
  assert.equal(options.credentials, 'omit')
  assert.deepEqual(options.headers, { Accept: '*/*' })
})

const MiB = 1024 * 1024
const loadZip = (file) => loadRepository({ kind: 'zip', file }, () => {})
const asZip = (bytes) => loadZip(new File([bytes], 'fixture.zip'))
test('local ZIP uses bounded ranges and lazy member streams at the 2 MiB boundary', async () => {
  const source = Buffer.alloc(2 * MiB, 32)
  const bytes = zipSync({
    'asset.bin': [Buffer.alloc(26 * MiB), { level: 0 }],
    'main.ts': source,
    'large.ts': Buffer.alloc(source.length + 1),
  })
  const ranges = []
  class Guarded extends File {
    arrayBuffer() {
      throw Error('whole archive read')
    }
    stream() {
      throw Error('whole archive streamed')
    }
    slice(start, end) {
      const part = super.slice(start, end)
      ranges.push(part.size)
      return part
    }
  }
  const tree = await loadZip(new Guarded([bytes], 'project.zip'))
  assert.ok(tree.bytes > 24 * MiB)
  assert.ok(ranges.reduce((a, b) => a + b, 0) < 300000)
  assert.deepEqual(Buffer.from(await tree.entries[1].read()), source)
  assert.ok(Math.max(...ranges) <= 65557)
  assert.equal((await tree.entries[2].read()).length, source.length + 1)
  let streamed = 0
  for await (const chunk of tree.entries[2].stream()) streamed += chunk.length
  assert.equal(streamed, source.length + 1)
})
test('ZIP expansion counts ignored content and checks actual deflate output', async () => {
  const data = Buffer.from(zipSync({ 'node_modules/a.ts': Buffer.alloc(100000) }))
  const central = data.readUInt32LE(data.length - 6)
  function setSize(size) {
    data.writeUInt32LE(size, central + 24)
    data.writeUInt32LE(size, 22)
  }
  setSize(500 * MiB)
  assert.equal((await asZip(data)).entries[0].size, 500 * MiB)
  setSize(500 * MiB + 1)
  assert.equal((await asZip(data)).entries[0].size, 500 * MiB + 1)
  setSize(1)
  const tree = await asZip(data)
  await assert.rejects(tree.entries[0].read(), /byte limit/)
})
test('ZIP rejects encrypted headers, inconsistent paths, overlapping members and bad CRC', async () => {
  const data = Buffer.from(
    zipSync({ 'a.ts': strToU8('abc'), 'b.ts': strToU8('def') }, { level: 0 }),
  )
  const central = data.readUInt32LE(data.length - 6)
  for (const at of [6, central + 8, 30, central + 46]) {
    const copy = Buffer.from(data)
    copy[at] ^= 1
    await assert.rejects(asZip(copy), /ZIP/)
  }
  data.writeUInt32LE(4, central + 20)
  data.writeUInt32LE(4, central + 24)
  await assert.rejects(asZip(data), /ZIP/)
  data.writeUInt32LE(3, central + 20)
  data.writeUInt32LE(3, central + 24)
  data[34] ^= 1
  await assert.rejects((await asZip(data)).entries[0].read(), /integrity/)
})
// Empty stored members with a ZIP64 count and ordinary 32-bit offsets.
function countedZip(n) {
  const end = n * 92
  const b = Buffer.alloc(end + 98)
  for (let i = 0; i < n; i++) {
    const local = i * 38,
      central = n * 38 + i * 54
    const name = String(i).padStart(8, '0')
    b.writeUInt32LE(0x04034b50, local)
    b.writeUInt16LE(8, local + 26)
    b.write(name, local + 30)
    b.writeUInt32LE(0x02014b50, central)
    b.writeUInt16LE(8, central + 28)
    b.writeUInt32LE(local, central + 42)
    b.write(name, central + 46)
  }
  b.writeUInt32LE(0x06064b50, end)
  b.writeUInt32LE(44, end + 4)
  b.writeUInt32LE(n, end + 24)
  b.writeUInt32LE(n, end + 32)
  b.writeUInt32LE(n * 54, end + 40)
  b.writeUInt32LE(n * 38, end + 48)
  b.writeUInt32LE(0x07064b50, end + 56)
  b.writeUInt32LE(end, end + 64)
  b.writeUInt32LE(1, end + 72)
  b.writeUInt32LE(0x06054b50, end + 76)
  b.fill(255, end + 84, end + 96)
  return b
}
test('ZIP64 count boundary and malformed locator', async () => {
  assert.equal((await asZip(countedZip(100000))).entries.length, 100000)
  const over = countedZip(100001)
  assert.equal((await asZip(over)).entries.length, 100001)
  over.writeUInt32LE(2, over.length - 26)
  await assert.rejects(asZip(over), /Invalid/)
})

test('long safe directories work in both local inputs', async () => {
  const path = 'folder/' + ('x'.repeat(120) + '/').repeat(6) + 'main.ts'
  assert.equal(
    (await folder(item(path))).entries[0].path,
    (await zip({ [path]: 'x' })).entries[0].path,
  )
})
test('tree paths resolve longest ref, pin ZIP and preserve only requested files', async (t) => {
  const sha = 'a'.repeat(40),
    calls = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(opts.credentials, 'omit')
    calls.push(url)
    if (url.endsWith('feature%2Fx%2Fsrc')) return new Response(null, { status: 422 })
    if (
      url.endsWith('/commits/feature%2Fx') ||
      url.endsWith('/commits/v1.0') ||
      url.endsWith('/commits/' + sha)
    )
      return Response.json({ sha })
    assert.equal(url, 'https://codeload.github.com/a/b/zip/' + sha)
    return new Response(
      zipSync({ 'app/src/main.ts': strToU8('ok'), 'app/other.ts': strToU8('outside') }),
    )
  })
  const run = (path) =>
    loadRepository({ kind: 'github', url: 'https://github.com/a/b/' + path }, () => {})
  const tree = await run('tree/feature/x/src')
  assert.equal(tree.name, 'a/b/src')
  assert.deepEqual(
    tree.entries.map((e) => e.path),
    ['main.ts'],
  )
  assert.equal(calls.length, 3)
  for (const path of ['tree/v1.0', 'commit/' + sha])
    assert.equal((await run(path)).entries.length, 2)
})
test('rate limiting never falls through to another revision', async (t) => {
  const f = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 429 }))
  await assert.rejects(
    loadRepository({ kind: 'github', url: 'https://github.com/a/b/tree/main/src' }, () => {}),
    /rate limited/,
  )
  assert.equal(f.mock.callCount(), 1)
})
