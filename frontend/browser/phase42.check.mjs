import assert from 'node:assert/strict'
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync, strToU8 } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { createHash } from 'node:crypto'
import { preview } from './serve.mjs'
import { grammars } from './static.mjs'
const { server, url } = await preview()
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
const p = await browser.newPage()
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.setDefaultTimeout(30000)
const button = (name) => p.getByRole('button', { name, exact: true })
const counts = async () => (await p.locator('.stats strong').allTextContents()).map(Number)
const samples = {
  sh: '#!/usr/bin/env bash\nexport TARGET=world\nhello() { echo "$TARGET"; }\nhello',
  py: 'def sample():\n    return 42\n',
  js: 'function test(){}',
  ts: 'function test():void{}',
  tsx: 'const App=()=> <div/>',
  c: 'int main(void){return 0;}',
  cpp: 'int test(){return 42;}',
  cs: 'class Test {}',
  css: 'body { color:red; }',
  dart: 'void main() {}',
  el: '(defun test () 1)',
  ex: 'defmodule Test do\nend',
  erb: '<%= foo %>',
  go: 'package main\nfunc main(){}\n',
  html: '<p>Hello</p>',
  java: 'class Test {}',
  kt: 'fun main() {}\n',
  lua: 'function hello() end',
  m: 'int main(void){return 0;}',
  ml: 'let x = 1',
  php: '<?php echo 42;',
  res: 'let x = 1',
  rb: 'def hello\nend',
  rs: 'fn main() {}',
  scala: 'object Hello {}',
  sol: 'contract Hello {}',
  swift: 'func test() {}',
  rdl: 'addrmap foo {};',
  tla: '---- MODULE Example ----\n====\n',
  toml: 'test = 42\n',
  vue: '<template><p>hi</p></template>',
  zig: 'pub fn main() void {}',
}
const zip = Buffer.from(
  zipSync(
    Object.fromEntries(
      Object.entries(samples).map(([ext, text]) => ['repo/sample.' + ext, strToU8(text)]),
    ),
  ),
)
const loaded = new Set()
p.on('response', (r) => {
  if (r.url().endsWith('.wasm')) loaded.add(r.url().split('/').at(-1).slice(0, -5))
})
async function upload() {
  await p
    .locator('input[accept=".zip"]')
    .setInputFiles({ name: 'sample.zip', mimeType: 'application/zip', buffer: zip })
  await p.locator('.studio').waitFor({ state: 'attached' })
  assert.equal((await counts())[4], grammars.length)
  return (await p.locator('.detail-coverage > .warning').allTextContents()).join(' ')
}
try {
  await p.goto(url)
  const warning = await upload()
  assert.doesNotMatch(warning, /Parser fallback/)
  assert.deepEqual(
    [...grammars].filter((g) => !loaded.has(g)),
    [],
  )
  console.log('PASS all ' + grammars.length + ' packaged language grammars loaded and processed')
  await button('Clear session').click()
  await p.route('**/bash.wasm', (route) => route.abort())
  assert.match(await upload(), /Parser fallback used for bash/)
  await button('Clear session').click()
  console.log('PASS failed grammar isolated')
  await p.unroute('**/bash.wasm')
  // Simulate a thrown TypeError at the grammar boundary in the test response only.
  await p.route('**/worker.js', async (route) => {
    const res = await route.fetch()
    const code = await res.text()
    const broken = code.replace(
      /(\w+\.get\(\w+\)\.parse\((\w+)\))/g,
      '($2.startsWith("#!/usr/bin/env bash")?(()=>{throw new TypeError("s is not a function")})():$1)',
    )
    assert.notEqual(broken, code)
    await route.fulfill({ response: res, body: broken })
  })
  assert.match(await upload(), /Parser fallback used for bash/)
  await button('Clear session').click()
  await p.unroute('**/worker.js')
  console.log('PASS original Bash runtime trap isolated')
  const headers = { 'Access-Control-Allow-Origin': '*' }
  const sha = 'a'.repeat(40)
  const visits = []
  let retry = false
  const body = 'x=1'
  const id = createHash('sha1')
    .update('blob 3\0' + body)
    .digest('hex')
  await p.route('https://**/*', async (route) => {
    const u = new URL(route.request().url())
    visits.push(u.pathname)
    if (u.pathname.endsWith('/repo'))
      return route.fulfill({ headers, json: { default_branch: 'main' } })
    if (u.pathname.includes('/commits/')) return route.fulfill({ headers, json: { sha } })
    if (u.hostname === 'codeload.github.com') return route.abort()
    if (u.pathname.includes('/trees/'))
      return route.fulfill({
        headers,
        json: {
          tree: ['one.py', 'two.py', 'three.py'].map((path) => ({
            path,
            mode: '100644',
            type: 'blob',
            size: 3,
            sha: id,
          })),
        },
      })
    if (u.pathname.includes('/blobs/')) return route.fulfill({ headers, status: 404 })
    if (u.pathname.endsWith('two.py') && !retry) return route.fulfill({ headers, status: 404 })
    return route.fulfill({ headers, body })
  })
  await p.getByLabel('GitHub repository URL').fill('https://github.com/demo/repo')
  await button('Analyze Repository').click()
  await button('1 missing').click()
  assert.match(await p.locator('dialog[open]').innerText(), /two.py[\s\S]*HTTP 404/)
  assert.equal((await counts())[4], 2)
  retry = true
  visits.length = 0
  await button('Retry missing files').click()
  await p.waitForFunction(() => document.querySelectorAll('.stats strong')[4]?.textContent === '3')
  assert.deepEqual(visits, ['/demo/repo/' + sha + '/two.py'])
  assert.equal(await button('1 missing').count(), 0)
  assert.deepEqual(errors, [])
  console.log('PASS retry fetched only missing file at original commit and rebuilt dashboard')
} catch (e) {
  console.error(e.message, (await p.locator('body').innerText()).slice(0, 340), errors)
  process.exitCode = 1
} finally {
  server.closeAllConnections()
  server.close()
  await browser.close()
}
