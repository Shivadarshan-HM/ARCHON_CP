import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { mkdtemp, writeFile, mkdir, unlink, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'

const channel = process.env.BROWSER_CHANNEL || 'chrome'
const browser = await chromium.launch({
  channel,
  args: ['--host-resolver-rules=MAP *.github.com ~NOTFOUND', '--no-proxy-server'],
})
const { server, url } = await preview()
const p = await browser.newPage({ viewport: { width: 375, height: 800 } })
p.setDefaultTimeout(15000)
const requests = [],
  errors = []
p.context().on('request', (r) => requests.push(r.url()))
p.on('pageerror', (e) => errors.push(e.message))
const dir = await mkdtemp(join(tmpdir(), 'archon-loader-'))
const files = {
  'src/main.ts': Buffer.from("import { x } from './lib'\nexport const answer=x()\n"),
  'src/lib.ts': Buffer.from('export function x(){return 42}'),
  'README.md': Buffer.from('hello'),
  'credentials.py': Buffer.from('NEVER_SHOW=1'),
  'node_modules/ignored.js': Buffer.from("throw new Error('NEVER_SHOW')"),
  'binary.py': Buffer.from([0, 1]),
  'bad.ts': Buffer.from([255, 255]),
  'oversized.js': Buffer.alloc(2 * 1024 * 1024 + 1),
}
const loc = (s) => p.locator(s)
const clear = async () => {
  await p.getByText('Clear session').click()
  await loc('.launch').waitFor()
}
const counts = () => loc('.stats strong').allTextContents()
const drop = async (name, data) => {
  const transfer = await p.evaluateHandle(
    ({ name, data }) => {
      const dt = new DataTransfer()
      dt.items.add(new File([Uint8Array.from(data)], name))
      return dt
    },
    { name, data: Array.from(data) },
  )
  await loc('.upload').dispatchEvent('drop', { dataTransfer: transfer })
  await transfer.dispose()
}
const fit = async () =>
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
try {
  for (const sub of ['src', 'node_modules']) await mkdir(join(dir, sub))
  for (const [name, b] of Object.entries(files)) await writeFile(join(dir, name), b, { flag: 'wx' })
  await p.addInitScript(() => {
    const Native = window.Worker
    window.stages = []
    window.activeWorkers = 0
    window.Worker = class extends Native {
      constructor(...args) {
        super(...args)
        window.activeWorkers++
        this.addEventListener('message', ({ data }) => {
          if (data.stage) window.stages.push([data.stage, data.done, data.total])
          if (data.result?.index) window.fileIndex = data.result.index
        })
      }
      terminate() {
        window.activeWorkers--
        super.terminate()
      }
    }
  })
  await p.goto(url)
  await loc('.launch').waitFor()
  await fit()
  await loc('form input').fill('https://example.com/evil/name')
  await loc('form input').press('Enter')
  await loc('form [aria-invalid=true]').waitFor()
  await drop('x.txt', [0])
  await p.getByText(/Drop one ZIP file or/).waitFor()
  const open = async () => {
    await loc('input[webkitdirectory]').setInputFiles(dir)
    await loc('.studio').waitFor()
    await loc('pre').waitFor()
  }
  await open()
  const browse = async () => {
    await loc('.inventory-toggle').click()
    const visible = await loc('.inventory').innerText()
    assert.match(visible, /6 visible.*2 filtered/i)
    assert.doesNotMatch(visible, /credentials|node_modules|ignored.js/)
    for (const reason of ['binary', 'invalid UTF-8', 'Outside parser scope'])
      assert.ok(visible.includes(reason))
    await fit()
    const fileSearch = p.getByLabel('Search repository files')
    await fileSearch.fill('LIB.TS')
    assert.equal(await loc('.directory li').count(), 1)
    assert.match(await loc('.directory li').innerText(), /src\/lib.ts/)
    await p.getByLabel('File status').selectOption('skipped')
    assert.equal(await loc('.directory li').count(), 0)
    await fileSearch.fill('')
    assert.equal(await loc('.directory li').count(), 3)
    await loc('.directory').getByText('Clear filters').click()
    await loc('.directory').getByText('src/', { exact: true }).click()
    await p.getByLabel('Parent folder').click()
    await loc('.directory').getByText('src/', { exact: true }).click()
    await loc('.directory').getByText('lib.ts', { exact: true }).click()
    await loc('pre').waitFor()
    assert.match(await loc('pre').innerText(), /return 42/)
    const index = await p.evaluate(() => window.fileIndex)
    for (const item of index.files)
      assert.ok(
        Object.keys(item).every((key) => ['path', 'size', 'status', 'reason'].includes(key)),
      )
    assert.equal(await p.evaluate(() => window.activeWorkers), 0)
    return index
  }
  const folderIndex = await browse()
  const stages = await p.evaluate(() => window.stages)
  assert.ok(
    stages.some(([stage, done, total]) => stage === 'Parsing sources' && done === 5 && total === 5),
  )
  assert.ok(stages.some(([stage]) => stage === 'Building file index'))
  assert.equal(await loc('.title').innerText(), basename(dir))
  assert.match(await loc('.eyebrow').innerText(), /local folder.*partial/i)
  const expected = ['8', '3', '5', '5', '2', '3', '1', '0']
  assert.deepEqual(await counts(), expected)
  assert.doesNotMatch(await loc('body').innerText(), /NEVER_SHOW|credentials|ignored.js/)
  await fit()
  await loc('[data-path="src/main.ts"]').click()
  await loc('pre').waitFor()
  assert.match(await loc('pre').innerText(), /answer/)
  await loc('[title="Inspect the target"]').click()
  await loc('pre').waitFor()
  assert.match(await loc('pre').innerText(), /return 42/)
  await clear()
  await open()
  await clear()
  console.log(
    channel,
    'nested picker, reselect, privacy, import navigation, malformed and oversized files passed',
  )
  await drop(
    'project.ZIP',
    zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => ['project/' + k, v]))),
  )
  await loc('.studio').waitFor()
  assert.deepEqual(await counts(), expected)
  await loc('pre').waitFor()
  assert.deepEqual(await browse(), folderIndex)
  await clear()
  const docs = Object.fromEntries(
    Array.from({ length: 43 }, (_, i) => ['project/doc' + i + '.md', Buffer.from('read')]),
  )
  await drop('docs.zip', zipSync(docs))
  await loc('.directory').waitFor()
  assert.equal(await loc('.directory li').count(), 40)
  await loc('.directory').getByText('Next').click()
  assert.equal(await loc('.directory li').count(), 3)
  await clear()
  await drop('hidden.zip', zipSync({ 'project/.env.ts': Buffer.from('sensitive') }))
  await p.getByText('No visible files in this project.').waitFor()
  assert.doesNotMatch(await loc('.directory').innerText(), /\.env/)
  await clear()
  const many = Object.fromEntries(
    Array.from({ length: 2000 }, (_, i) => ['large/' + i + '.ts', Buffer.from('export const x=1')]),
  )
  await loc('input[accept=".zip"]').setInputFiles({
    name: 'large.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync(many, { level: 0 })),
  })
  await loc('progress').waitFor()
  await p.getByText('Cancel', { exact: true }).click()
  await p.getByText(/Analysis cancelled/).waitFor()
  assert.equal(await p.evaluate(() => window.activeWorkers), 0)
  await open()
  assert.deepEqual(await counts(), expected)
  await clear()
  console.log(
    'Index parity, skip reasons, pagination, worker progress, cancellation and immediate replacement passed',
  )
  assert.ok(requests.every((r) => r.startsWith(url)))
  console.log('ZIP drop matches folder coverage, local requests only')
  await p.context().route('https://api.github.com/**', (route) => {
    const path = new URL(route.request().url()).pathname
    const sha = 'a'.repeat(40)
    const body = path.endsWith('/repo')
      ? { default_branch: 'main' }
      : path.includes('/commits/')
        ? { sha }
        : path.includes('/trees/')
          ? {
              truncated: false,
              tree: Array.from({ length: 21 }, (_, i) => ({
                mode: '100644',
                type: 'blob',
                path: 'file' + i + '.py',
                size: 3,
                sha,
              })),
            }
          : null
    return route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      body: body ? JSON.stringify(body) : 'x=1',
    })
  })
  await p.context().route('https://raw.githubusercontent.com/**', (r) => r.abort())
  await p.context().route('https://codeload.github.com/**', (r) => r.abort())
  await loc('form input').fill('https://www.github.com/demo/repo.git/')
  await loc('form input').press('Enter')
  await loc('.studio').waitFor()
  assert.deepEqual(await counts(), ['21', '0', '21', '21', '21', '0', '0', '0'])
  assert.equal(requests.filter((r) => r.includes('/git/blobs/')).length, 21)
  assert.doesNotMatch(await loc('.eyebrow').innerText(), /partial/i)
  await loc('.inventory-toggle').click()
  assert.doesNotMatch(await loc('.directory').innerText(), /unavailable/)
  assert.equal(await loc('.directory li button').count(), 21)
  assert.equal(await loc('.directory li').count(), 21)
  await clear()
  assert.deepEqual(errors, [])
  console.log('GitHub REST retrieval beyond 20 files when raw is offline passed')
} catch (e) {
  console.log((await loc('body').innerText()).slice(0, 600))
  console.error(e.stack)
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
  for (const name of Object.keys(files)) await unlink(join(dir, name)).catch(() => {})
  for (const sub of ['src', 'node_modules', '']) await rmdir(join(dir, sub))
}
