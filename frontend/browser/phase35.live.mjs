// Explicit opt-in benchmark. Public source is processed as data in memory only.
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'
const samples = [
  [
    'facebook/react',
    'main',
    'packages/react/src/ReactHooks.js',
    'useState',
    'packages/react/src/ReactContext.js',
  ],
  [
    'vercel/next.js',
    'canary',
    'packages/next/src/server/base-server.ts',
    'Server',
    'packages/next/src/server/next-server.ts',
  ],
  ['fastapi/fastapi', 'master', 'fastapi/applications.py', 'FastAPI', 'fastapi/routing.py'],
  ['django/django', 'main', 'django/http/request.py', 'HttpRequest', 'django/http/response.py'],
  [
    'spring-projects/spring-boot',
    'main',
    'core/spring-boot/src/main/java/org/springframework/boot/SpringApplication.java',
    'SpringApplication',
    'core/spring-boot/src/main/java/org/springframework/boot/Banner.java',
  ],
  [
    'flutter/flutter',
    'master',
    'packages/flutter/lib/src/widgets/framework.dart',
    'Widget',
    'packages/flutter/lib/src/widgets/container.dart',
  ],
  ['expressjs/express', 'master', 'lib/application.js', 'createApplication', 'lib/express.js'],
  [
    'laravel/framework',
    '12.x',
    'src/Illuminate/Routing/Router.php',
    'Router',
    'src/Illuminate/Routing/Route.php',
  ],
  ['gin-gonic/gin', 'master', 'gin.go', 'Engine', 'routergroup.go'],
  ['actix/actix-web', 'master', 'actix-web/src/app.rs', 'App', 'actix-web/src/server.rs'],
]
async function download(repo, ref, path) {
  const r = await fetch('https://raw.githubusercontent.com/' + repo + '/' + ref + '/' + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  })
  if (!r.ok) throw Error(path + ' HTTP ' + r.status)
  return new Uint8Array(await r.arrayBuffer())
}
const browser = await chromium.launch({ channel: 'chrome' })
const { server, url } = await preview()
try {
  const page = await browser.newPage()
  const external = []
  page.context().on('request', (r) => {
    if (new URL(r.url()).origin !== new URL(url).origin) external.push(r.url())
  })
  await page.goto(url)
  let failed = 0
  for (const [repo, ref, a, symbol, b] of samples) {
    try {
      const [first, second] = await Promise.all([download(repo, ref, a), download(repo, ref, b)])
      const zip = zipSync({ ['sample/' + a]: first, ['sample/' + b]: second })
      const result = await page.evaluate(
        async ({ zip, symbol, expectedPath }) => {
          const start = performance.now()
          const worker = new Worker('./worker.js', { type: 'module' })
          try {
            return await new Promise((resolve, reject) => {
              const timeout = setTimeout(() => reject(Error('benchmark timeout')), 90000)
              worker.onerror = (e) => reject(Error(e.message))
              worker.onmessage = ({ data }) => {
                if (data.error) reject(Error(data.error))
                if (!data.result) return
                clearTimeout(timeout)
                const { files, edges, evidence, issues } = data.result
                const names = files.flatMap((f) => f.symbols.map((s) => s.name))
                resolve({
                  ms: Math.round(performance.now() - start),
                  files: files.length,
                  symbols: names.length,
                  found: files.some(
                    (f) => f.path === expectedPath && f.symbols.some((s) => s.name === symbol),
                  ),
                  textScans: files.filter((f) => f.scan).length,
                  edges: edges.length,
                  findings: evidence.findings.length,
                  issues,
                })
              }
              worker.postMessage({
                kind: 'zip',
                file: new File([Uint8Array.from(atob(zip), (x) => x.charCodeAt(0))], 'sample.zip'),
              })
            })
          } finally {
            worker.terminate()
          }
        },
        {
          zip: Buffer.from(zip).toString('base64'),
          symbol,
          expectedPath: repo === 'expressjs/express' ? b : a,
        },
      )
      console.log(repo, first.length + second.length, JSON.stringify(result))
      if (result.files !== 2 || !result.found) failed++
    } catch (e) {
      failed++
      console.error(repo, e.message)
    }
  }
  assert.deepEqual(external, [])
  assert.equal(failed, 0)
} finally {
  server.close()
  await browser.close()
}
