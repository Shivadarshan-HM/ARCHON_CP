import assert from 'node:assert/strict'
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import { readdir, readFile } from 'node:fs/promises'
const { server, url } = await preview()
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
const p = await browser.newPage({ viewport: { width: 1366, height: 768 } })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('request', (r) => {
  if (!r.url().startsWith(url)) errors.push(r.url())
})

try {
  const files = {}
  for (const name of await readdir('../src/browser', { recursive: true })) {
    if (/\.(ts|tsx)$/.test(name))
      files['archon/' + name.replaceAll('\\', '/')] = await readFile('../src/browser/' + name)
  }
  const buffer = Buffer.from(zipSync(files))
  await p.addInitScript(() => {
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args)
        this.addEventListener('message', ({ data }) => {
          if (data.map) window.maps = (window.maps || 0) + 1
          if (data.result?.files)
            window.stats = {
              files: data.result.files.length,
              eligible: data.result.eligible,
              symbols: data.result.files.reduce((s, f) => s + f.symbols.length, 0),
              maps: window.maps,
            }
        })
      }
    }
  })
  await p.goto(url)
  const start = performance.now()
  await p
    .locator('input[accept=".zip"]')
    .setInputFiles({ name: 'archon.zip', mimeType: 'application/zip', buffer })
  await p.locator('.studio-side').waitFor({ timeout: 90000 })
  const stats = await p.evaluate(() => window.stats)
  console.log(browser.version(), stats, 'dashboard ms', Math.round(performance.now() - start))
  assert.equal(stats.files, Object.keys(files).length)
  assert.ok(stats.symbols > 0 && stats.maps >= 2)
  for (const name of ['Workflows', 'Data models', 'API endpoints', 'Architecture']) {
    await p.locator('.studio-side').getByRole('button', { name, exact: true }).click()
    await p.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    )
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  const source = await readFile('../../phase1/node_modules/fflate/esm/browser.js', 'utf8')
  const summary = await p.evaluate(async (source) => {
    async function analyze(items) {
      const w = new Worker('./worker.js', { type: 'module' })
      let maps = 0,
        last
      try {
        return await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('Folder analysis timed out')), 180000)
          w.onmessage = ({ data }) => {
            if (data.map) {
              maps++
              last = data.map
              return
            }
            if (data.stage) return
            clearTimeout(timer)
            if (data.error) return reject(Error(data.error))
            const { files, eligible } = data.result
            resolve({
              files: files.length,
              eligible,
              maps,
              parsed: last?.parsed,
              symbols: files[0]?.symbols.length,
            })
          }
          w.onerror = (e) => reject(Error(e.message))
          w.postMessage({ kind: 'folder', items })
        })
      } finally {
        w.terminate()
      }
    }
    const item = (relativePath, text) => ({
      relativePath,
      file: new File([text], relativePath.split('/').at(-1)),
    })
    const library = await analyze([item('fflate/browser.js', source)])
    if (!source || !library.symbols) throw Error('No fflate symbols')
    const wide = await analyze(
      Array.from({ length: 10000 }, (_, i) => item('wide/f' + i + '.js', 'export const x=1')),
    )
    return { library, wide }
  }, source)
  console.log(summary)
  assert.equal(summary.library.files, 1)
  assert.equal(summary.wide.files, 10000)
  assert.equal(summary.wide.parsed, 10000)
  assert.deepEqual(errors, [])
  console.log('PASS ARCHON source ZIP and navigation')
} finally {
  await browser.close()
  server.close()
}
