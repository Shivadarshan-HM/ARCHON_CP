import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
import { createHash } from 'node:crypto'
const result = await build({
  stdin: {
    contents:
      "export {sourceText} from '../../phase1/input';export {importsFor} from '../src/browser/engine/languageImports';export {githubSources} from '../src/browser/engine/githubSources'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
})
const { sourceText, importsFor, githubSources } = await import(
  'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].contents).toString('base64')
)
test('stream boundaries, invalid UTF-16, IO failures', async () => {
  async function read(bytes) {
    let result = ''
    for await (const part of sourceText(Array.from(bytes, (b) => Uint8Array.of(b)))) result += part
    return result
  }
  for (const encoding of ['utf8', 'utf16le']) {
    const bytes = Buffer.from('\ufeffok \u{1f30d}', encoding)
    assert.equal(await read(bytes), 'ok \u{1f30d}')
    if (encoding === 'utf16le') assert.equal(await read(bytes.swap16()), 'ok \u{1f30d}')
  }
  await assert.rejects(read([255, 254, 32]), /utf-16le/)
  await assert.rejects(read([255]), /utf-8/)
  async function* failure() {
    throw TypeError('read failed')
  }
  await assert.rejects(sourceText(failure()).next(), /read failed/)
})
test('deep dependency suffixes stay unambiguous regardless of lookup order', () => {
  const suffix = 'a/b/c/d/e/f/g/h/i/j/k/Widget.java'
  const paths = new Set(['lib/' + suffix, 'src/other/Widget.java', 'lib/more/Widget.java'])
  const check = (spec) => {
    const r = importsFor('Main.java', 'java', paths)
    const line = 'import ' + spec + ';'
    r.read(line, line, 1)
    return r.refs[0].target
  }
  assert.equal(check('Widget'), undefined)
  assert.equal(check('a.b.c.d.e.f.g.h.i.j.k.Widget'), 'lib/' + suffix)
  assert.equal(check('other.Widget'), 'src/other/Widget.java')
  assert.equal(check('Widget'), undefined)
})
test('large raw files are isolated even after small files', async () => {
  let active = 0,
    peak = 0
  const entries = [1, 2, 3, 1048577, 4, 5].map((size, i) => {
    const bytes = Buffer.alloc(size)
    const sha = createHash('sha1')
      .update('blob ' + size + '\0')
      .update(bytes)
      .digest('hex')
    return {
      path: i + '.js',
      size,
      raw: {
        sha,
        async read() {
          active++
          if (size > 1048576) peak = active
          await new Promise((resolve) => setTimeout(resolve, 1))
          active--
          return bytes
        },
      },
    }
  })
  const tree = { limit: 0 }
  for await (const value of githubSources(tree, entries, () => {}, 4)) assert.ok(value.data)
  assert.equal(peak, 1)
  assert.equal(tree.remoteFiles.size, 6)
})
