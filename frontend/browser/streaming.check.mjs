import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { crc32 } from 'node:zlib'
import { checkLargeGraph } from './largeGraph.check.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'

const channel = process.env.BROWSER_CHANNEL || 'chrome'
const browser = await chromium.launch({ channel })
const { server, url } = await preview()
try {
  const p = await browser.newPage()
  p.setDefaultTimeout(60000)
  const external = [],
    errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.context().route('**/*', (r) => {
    if (r.request().url().startsWith(url)) return r.continue()
    external.push(r.request().url())
    return r.abort()
  })
  await p.goto(url)
  const mb = 1024 * 1024
  const source = Buffer.alloc(2 * mb, 32)
  source.write('export const streamed = 42')
  // Insert a stored asset before the directory. Reuse a single zero Blob in
  // the browser so the driver never sends or writes a 201 MiB fixture.
  const data = Buffer.from(
    zipSync({ 'main.ts': source, 'pad.bin': [Buffer.alloc(0), { level: 0 }] }),
  )
  const cd = data.readUInt32LE(data.length - 6)
  const second = cd + 46 + 7
  const local = data.readUInt32LE(second + 42)
  const size = 201 * mb - data.length
  const zeros = Buffer.alloc(mb)
  let crc = 0
  for (let n = size; n > 0; n -= mb) crc = crc32(zeros.subarray(0, Math.min(n, mb)), crc)
  for (const at of [local + 14, second + 16]) {
    data.writeUInt32LE(crc, at)
    data.writeUInt32LE(size, at + 4)
    data.writeUInt32LE(size, at + 8)
  }
  data.writeUInt32LE(cd + size, data.length - 6)
  const transfer = await p.evaluateHandle(
    ({ bytes, cd, size, mb }) => {
      const block = new Blob([new Uint8Array(mb)])
      const parts = [new Uint8Array(bytes.slice(0, cd))]
      for (let n = size; n > 0; n -= mb) parts.push(block.slice(0, Math.min(n, mb)))
      parts.push(new Uint8Array(bytes.slice(cd)))
      const dt = new DataTransfer()
      dt.items.add(new File(parts, 'boundary.zip'))
      return dt
    },
    { bytes: Array.from(data), cd, size, mb },
  )
  assert.equal(await transfer.evaluate((dt) => dt.files[0].size), 201 * mb)
  await p.locator('.upload').dispatchEvent('drop', { dataTransfer: transfer })
  await transfer.dispose()
  await p.locator('.studio').waitFor()
  assert.deepEqual((await p.locator('.stats strong').allTextContents()).slice(0, 5), [
    '2',
    '1',
    '1',
    '1',
    '1',
  ])
  await p.locator('pre').waitFor()
  assert.match(await p.locator('pre').innerText(), /streamed/)
  await p.getByText('Clear session').click()
  await p.locator('.launch').waitFor()
  assert.deepEqual(
    await p.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      (await indexedDB.databases()).length,
      (await caches.keys()).length,
      document.cookie,
    ]),
    [0, 0, 0, 0, ''],
  )
  await checkLargeGraph(p, channel)
  // Reuse the same padded source in the fixture generator. Each member is
  // individually compressed and must be parsed and CRC checked by the worker.
  const expanded = Object.fromEntries(
    Array.from({ length: 251 }, (_, i) => ['src/file' + i + '.ts', source]),
  )
  const packed = Buffer.from(zipSync(expanded, { level: 1 }))
  const began = Date.now()
  await p.locator('input[accept=".zip"]').setInputFiles({
    name: 'expanded.zip',
    mimeType: 'application/zip',
    buffer: packed,
  })
  await p.locator('.studio, .launch > [role=alert]').first().waitFor({ timeout: 310000 })
  assert.equal(
    await p
      .locator('.launch > [role=alert]')
      .textContent({ timeout: 1000 })
      .catch(() => null),
    null,
  )
  assert.equal((await p.locator('.stats strong').allTextContents())[4], '251')
  console.log(channel, '502 MiB expanded and parsed in', Date.now() - began, 'ms')
  await p.getByText('Clear session').click()
  await p.locator('.launch').waitFor()
  assert.deepEqual(external, [])
  assert.deepEqual(errors, [])
  console.log(
    channel,
    '201 MiB ZIP, 2 MiB parsed source, preview, clear, no external requests or browser storage passed',
  )
} catch (error) {
  console.error(error.stack)
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
