import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync, strToU8 } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'

const channel = process.env.BROWSER_CHANNEL || 'chrome'
const browser = await chromium.launch({ channel })
const { server, url } = await preview()
const p = await browser.newPage({ viewport: { width: 375, height: 810 } })
const errors = [],
  traffic = []
p.on('pageerror', (e) => errors.push(e.message))
p.context().on('request', (r) => traffic.push(r.url()))
await p.addInitScript(() => {
  const Native = window.Worker
  window.Worker = class extends Native {
    constructor(...args) {
      super(...args)
      this.addEventListener('message', ({ data }) => {
        if (data.result?.index) window.report = data.result
      })
    }
  }
})
async function run(files) {
  await p.goto(url)
  const buffer = Buffer.from(
    zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => ['repo/' + k, strToU8(v)]))),
  )
  await p
    .locator('input[accept=".zip"]')
    .setInputFiles({ name: 'test.zip', mimeType: 'application/zip', buffer })
  await p.locator('.studio').waitFor({ timeout: 18000 })
  const r = await p.evaluate(() => window.report)
  return r
}
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
import { fileURLToPath } from 'node:url'

const bundle = await build({
  stdin: {
    contents:
      "export {restore} from './exports/portable';export {AnalysisSession} from './engine/AnalysisSession';export {symbolGraph} from './symbols/model';",
    resolveDir: fileURLToPath(new URL('../src/browser/', import.meta.url)),
    loader: 'ts',
  },
  format: 'esm',
  platform: 'node',
  bundle: true,
  write: false,
})
const { restore, AnalysisSession, symbolGraph } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)
try {
  const r = await run({
    'package.json': '{"private":true}',
    'pkg/package.json': '{"name":"@repo/core","exports":{"./math":"./math.ts"}}',
    'pkg/math.ts': 'export function sum(){return 1}',
    'src/base.ts':
      'export default function init(){}\nexport function run(){}\nexport class Client {static send(){} save(){}}',
    'src/barrel.ts': "export {run as action} from './base'",
    'src/main.ts':
      "import boot, {Client} from './base'\nimport {action as execute} from './barrel'\nimport * as library from './base.js'\nimport {sum} from '@repo/core/math'\nexport function start(){boot();Client.send();execute();library.run();sum()}\nfunction skip(library){library.run()}\nfunction hidden(execute){function inner(){execute()}}\nfunction wrong(){Client.save();new Client().send()}\nfunction right(){new Client().save()}",
    'src/local.ts':
      'function run(){}\nfunction wrap(run){function nested(){run()}}\nfunction ok(){run()}',
    'src/py.py': 'from utils import compute as add\ndef work():\n    return add()',
    'src/utils.py': 'def compute():\n    return 42',
    'src/web.ts':
      "import {Router as createRouter} from 'express'\nconst router=createRouter()\nfunction save(){}\nrouter.post('/items',save)\nrouter.get(dynamic,save)\nrouter.route('/books')\n .get(save)\n .put(save)",
    'src/server.py':
      "from fastapi import FastAPI\napp=FastAPI()\n@app.api_route('/orders', methods=['POST', 'GET'])\ndef orders():\n    pass",
    'src/amb.ts': "import {run} from './dup'\nfunction ambiguous(){run()}",
    'src/dup.ts': 'export function run(){}',
    'src/dup.js': 'export function run(){}',
    'tsconfig.json': '{ // relative aliases\n"compilerOptions":{"paths":{"@app/*":["src/*"],},},}',
    'child/tsconfig.json': '{"extends":"../tsconfig.json"}',
    'child/feature.ts': "import {run} from '@app/base'\nfunction launch(){run()}",
    'src/lazy.ts': 'import(\x60./base\x60)\nimport(\x60./\x24{name}\x60)',
    'src/reassigned.py':
      'from utils import compute\ncompute = other\ndef nope():\n    return compute()',
    'src/conflict.ts':
      "export {run as pick} from './base'\nexport {sum as pick} from '../pkg/math'",
    'src/unused.ts': "import {pick} from './conflict'\nfunction nope(){pick()}",
    'src/Orders.java':
      'class Orders {\n@RequestMapping(method = RequestMethod.GET, path = "/list")\npublic String list(){return "ok";}\n}',
    'src/a.ts': "export {loop} from './b'",
    'src/b.ts': "export {loop} from './a'",
    'src/cycle.ts': "import {loop} from './a'\nfunction test(){loop()}",
  })

  delete r.locations
  const session = new AnalysisSession({}, { kind: 'zip', file: {} }, r)
  const snap = session.getRepositorySnapshot()
  const graph = symbolGraph(snap)
  const json = session.exportPortable()
  const restored = new AnalysisSession(
    {},
    { kind: 'portable' },
    await restore(new File([json], 'snapshot.json')),
  ).getRepositorySnapshot()
  assert.deepEqual(restored.evidence, snap.evidence)
  assert.equal(symbolGraph(restored).matched, graph.matched)
  const altered = JSON.parse(json)
  altered.data.evidence.code
    .find((f) => f.exports)
    .exports.push({ name: 'bad', local: 'secret!', line: -1, remote: true })
  await assert.rejects(async () =>
    new AnalysisSession(
      {},
      { kind: 'portable' },
      await restore(new File([JSON.stringify(altered)], 'bad.json')),
    ).getRepositorySnapshot(),
  )
  const actual = graph.entries.flatMap((e) =>
    e.outgoing
      .filter((l) => l.target)
      .map((l) => e.name + ':' + l.site.line + '>' + l.target.path + ':' + l.target.name),
  )
  const expected = [
    'start:5>src/base.ts:run',
    'launch:2>src/base.ts:run',
    'right:9>src/base.ts:save',
    'right:9>src/base.ts:Client',
    'wrong:8>src/base.ts:Client',
    'start:5>src/base.ts:init',
    'start:5>src/base.ts:send',
    'start:5>src/base.ts:run',
    'start:5>pkg/math.ts:sum',
    'work:3>src/utils.py:compute',
    'ok:3>src/local.ts:run',
  ]
  const routes = r.evidence.findings
    .filter((f) => f.kind === 'route')
    .map((f) => f.label + ':' + f.line)
  console.log('calls', actual, 'routes', routes, 'imports', r.edges.length)
  assert.deepEqual(errors, [])
  assert.ok(traffic.every((t) => t.startsWith(url)))
  assert.deepEqual(actual.sort(), expected.sort())
  assert.deepEqual(routes.sort(), [
    'GET /books:7',
    'GET /list:2',
    'GET /orders:3',
    'POST /items:4',
    'POST /orders:3',
    'PUT /books:8',
  ])
  assert.deepEqual(
    r.edges.filter((e) => e.source === 'src/lazy.ts').map((e) => e.line),
    [1],
  )
  assert.deepEqual(
    r.edges.map((e) => e.source + ':' + e.line + '>' + e.target).sort(),
    [
      'src/main.ts:1>src/base.ts',
      'src/main.ts:2>src/barrel.ts',
      'src/main.ts:3>src/base.ts',
      'src/main.ts:4>pkg/math.ts',
      'src/barrel.ts:1>src/base.ts',
      'src/py.py:1>src/utils.py',
      'child/feature.ts:1>src/base.ts',
      'src/lazy.ts:1>src/base.ts',
      'src/reassigned.py:1>src/utils.py',
      'src/conflict.ts:1>src/base.ts',
      'src/conflict.ts:2>pkg/math.ts',
      'src/unused.ts:1>src/conflict.ts',
      'src/a.ts:1>src/b.ts',
      'src/b.ts:1>src/a.ts',
      'src/cycle.ts:1>src/a.ts',
    ].sort(),
  )
  console.log('PASS Phase 36 import, call, route and portable evidence benchmark')
} finally {
  await browser.close()
  server.close()
}
