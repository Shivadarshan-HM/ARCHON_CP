import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'

const result = await build({
  stdin: {
    contents:
      "export {requestArchive} from '../src/browser/engine/extensionArchive';export {github,HttpError} from '../../phase1/input';export {githubSources} from '../src/browser/engine/githubSources'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
})
const { requestArchive, githubSources, github, HttpError } = await import(
  'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64')
)
const bytes = Buffer.from('x=1')
const hash = createHash('sha1').update('blob 3\0').update(bytes).digest('hex')
const collect = async (tree, entries) => {
  const rows = []
  for await (const value of githubSources(tree, entries, () => {})) rows.push(value)
  return rows
}
test('wire length may exceed decoded length but oversized decoded bodies still fail', async (t) => {
  const sha = 'a'.repeat(40)
  let data = 'x=1'
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.endsWith('/demo/repo')) return Response.json({ default_branch: 'main' })
    if (url.includes('/commits/')) return Response.json({ sha })
    if (url.includes('/zip/')) throw TypeError()
    if (url.includes('/trees/'))
      return Response.json({
        tree: [{ type: 'blob', mode: '100644', sha: hash, path: 'small.py', size: 3 }],
      })
    return new Response(data, { headers: { 'content-length': '23' } })
  })
  const tree = await github('https://github.com/demo/repo', () => {})
  assert.equal((await collect(tree, tree.entries))[0].data.length, 3)
  data = 'oversized'
  await assert.rejects(tree.entries[0].raw.read(), /byte limit/)
})
test('one bad REST read cannot suppress later files', async () => {
  const entries = ['one', 'two'].map((path) => ({
    path,
    size: 3,
    raw: {
      sha: hash,
      read: async () => {
        throw new HttpError(404)
      },
    },
    read: async () => {
      if (path === 'one') throw new HttpError(404)
      return bytes
    },
  }))
  const tree = { limit: 2 }
  const rows = await collect(tree, entries)
  assert.equal(rows[0].reason, 'GitHub read failed')
  assert.equal(rows[1].data.length, 3)
  assert.match(tree.failures.get('one'), /HTTP 404/)
})
test('throttle stops new requests and retains retry time', async () => {
  let calls = 0
  const retryAt = Date.now() + 40000
  const tree = { limit: 3 }
  const entries = ['one', 'two'].map((path) => ({
    path,
    size: 3,
    raw: {
      sha: hash,
      read: async () => {
        calls++
        throw new HttpError(429, retryAt)
      },
    },
  }))
  await collect(tree, entries)
  assert.equal(calls, 1)
  assert.equal(tree.retryAt, retryAt)
})
test('retry transient raw and preserve verified bytes', async () => {
  let calls = 0
  const rows = await collect({ limit: 0 }, [
    {
      path: 'test.py',
      size: 3,
      raw: {
        sha: hash,
        read: async () => {
          if (++calls === 1) throw new HttpError(503)
          return bytes
        },
      },
    },
  ])
  assert.equal(rows[0].data.length, 3)
  assert.equal(calls, 2)
})

test('extension only requests anonymous pinned public downloads and transfers in order', async () => {
  let handle
  const parent = {},
    requests = [],
    messages = []
  const data = Buffer.alloc(185000, 123)
  const origin = 'http://127.0.0.1:5173'
  runInNewContext(await readFile('extension/archive.js', 'utf8'), {
    window: {
      addEventListener(key, handler) {
        if (key === 'message') handle = handler
      },
    },
    location: { ancestorOrigins: [origin] },
    parent,
    top: parent,
    AbortController,
    fetch: async (url, opt) => {
      requests.push([url, opt])
      return new Response(data)
    },
  })
  const sha = 'b'.repeat(40)
  const event = {
    origin,
    source: parent,
    ports: [
      {
        postMessage(m) {
          messages.push(m)
        },
        close() {},
      },
    ],
    data: { repo: 'demo/repo', sha },
  }
  await handle({ ...event, origin: 'https://example.org' })
  await handle({ ...event, source: {} })
  await handle({ ...event, data: { repo: '../private', sha } })
  await handle({ ...event, data: { repo: 'demo/repo', sha: 'main' } })
  assert.equal(requests.length, 0)
  messages.length = 0
  await handle(event)
  assert.equal(messages.shift(), 'ready')
  assert.equal(messages.pop().complete, data.length)
  assert.deepEqual(Buffer.concat(messages.map((m) => Buffer.from(m))), data)
  assert.equal(requests.length, 1)
  assert.equal(requests[0][0], 'https://codeload.github.com/demo/repo/zip/' + sha)
  assert.equal(requests[0][1].credentials, 'omit')
  assert.equal(requests[0][1].redirect, 'error')
  assert.equal(requests[0][1].cache, 'no-store')
})

test('ZIP helper allows slow startup only after discovery and releases the port on every exit', async (t) => {
  const origin = 'http://127.0.0.1:5173'
  const timers = new Map()
  let client, closed
  class Channel {
    port1 = (client = {
      postMessage: (msg) => {
        closed = msg
      },
      close() {},
    })
    port2 = {}
  }
  const globals = {
    window: {
      postMessage() {
        closed = undefined
      },
    },
    location: { origin },
    MessageChannel: Channel,
    setTimeout: (cb, ms) => {
      timers.set(cb, ms)
      return cb
    },
    clearTimeout: (cb) => timers.delete(cb),
  }
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original)
      else delete globalThis[key]
    })
  }
  const send = (data) => client.onmessage({ data })
  const controller = new AbortController()
  const start = () => requestArchive('demo/repo', 'b'.repeat(40), controller.signal, () => {})
  const expire = (ms) => {
    assert.deepEqual([...timers.values()], [ms])
    ;[...timers.keys()][0]()
  }
  let result = start()
  expire(1800)
  assert.equal(await result, undefined)
  assert.equal(closed, 'close')
  result = start()
  send('connecting')
  expire(90000)
  assert.equal(await result, undefined)
  result = start()
  send('connecting')
  send('ready')
  send(new Uint8Array([1, 2]).buffer)
  expire(45000)
  assert.equal(await result, undefined)
  result = start()
  send('connecting')
  send('ready')
  send(new Uint8Array([1, 2]).buffer)
  send({ complete: 3 })
  assert.equal(await result, undefined)
  result = start()
  send('connecting')
  send('ready')
  send(new Uint8Array([1, 2]).buffer)
  send(new Uint8Array([3]).buffer)
  send({ complete: 3 })
  assert.deepEqual([...new Uint8Array(await (await result).arrayBuffer())], [1, 2, 3])
  result = start()
  send('connecting')
  controller.abort()
  assert.equal(await result, undefined)
  assert.equal(closed, 'close')
  assert.equal(timers.size, 0)
})
