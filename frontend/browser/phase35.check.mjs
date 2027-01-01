import assert from 'node:assert/strict'
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { preview } from './serve.mjs'
const { server, url } = await preview()
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  const external = []
  page.context().on('request', (r) => {
    if (new URL(r.url()).origin !== new URL(url).origin) external.push(r.url())
  })
  await page.goto(url)
  const result = await page.evaluate(async (live) => {
    function run(name, message) {
      return new Promise((resolve, reject) => {
        const w = new Worker('./' + name + '.js', { type: 'module' })
        const timeout = setTimeout(() => {
          w.terminate()
          reject(Error('timeout'))
        }, 90000)
        w.onmessage = ({ data }) => {
          if (data.stage || data.map) return
          clearTimeout(timeout)
          w.terminate()
          if (data.error) reject(Error(data.error))
          else resolve(data)
        }
        w.onerror = (e) => reject(Error(e.message))
        w.postMessage(message)
      })
    }
    if (live) {
      const { result: r } = await run('worker', {
        kind: 'github',
        url: 'https://github.com/sindresorhus/is-plain-obj',
      })
      return {
        sha: r.commit,
        files: r.files.map((f) => f.path),
        eligible: r.eligible,
        issues: r.issues,
        warning: r.warning,
      }
    }
    const text = '\ufeffexport function greet() {\r\n  return "hello \u{1f30d}"\r\n}\n'
    const items = [true, false].map((le, i) => {
      const buf = new ArrayBuffer(text.length * 2)
      const view = new DataView(buf)
      for (let j = 0; j < text.length; j++) view.setUint16(j * 2, text.charCodeAt(j), le)
      const file = new File([buf], i + '.ts')
      return { relativePath: 'demo/' + file.name, file }
    })
    const { result } = await run('worker', { kind: 'folder', items })
    const views = []
    for (const { file } of items) {
      const req = { file, path: file.name, direct: true, start: 1, end: 3 }
      views.push([
        (await run('excerpt', req)).result,
        (await run('excerpt', { ...req, mode: 'continuous' })).rows,
        (await run('excerpt', { ...req, mode: 'search', query: 'hello' })).hits,
      ])
    }
    return { names: result.files.map((f) => f.symbols[0]?.name), views }
  }, process.argv.includes('--live'))
  if (result.sha) {
    console.log(result)
    assert.ok(result.files.includes('index.js'))
    assert.equal(result.files.length, result.eligible)
    assert.ok(
      external.every((u) =>
        /^https:\/\/(api\.github\.com|raw\.githubusercontent\.com|codeload\.github\.com)\//.test(u),
      ),
    )
  } else {
    assert.deepEqual(result.names, ['greet', 'greet'])
    for (const [excerpt, rows, hits] of result.views) {
      assert.deepEqual(rows, ['export function greet() {', '  return "hello \u{1f30d}"', '}', ''])
      assert.equal(excerpt, rows.slice(0, 3).join('\n'))
      assert.deepEqual(hits, [2])
    }
    assert.deepEqual(external, [])
    console.log(
      'PASS UTF-16 LE/BE analysis, source preview, search, continuous reader and isolation',
    )
  }
} finally {
  server.close()
  await browser.close()
}
