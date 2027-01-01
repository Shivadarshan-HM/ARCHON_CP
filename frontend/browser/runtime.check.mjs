import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, readFile, readdir, rm, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { assets, policy } from './static.mjs'
import { preview } from './serve.mjs'

const repo = fileURLToPath(new URL('../../', import.meta.url))
const temp = await realpath(tmpdir())
const stage = await mkdtemp(join(temp, 'archon-static-'))
const entry = join(stage, 'frontend/browser')
const dist = join(entry, 'dist')
const channel = process.env.BROWSER_CHANNEL || 'chrome'
const marker = 'SYNTHETIC_RUNTIME_SENTINEL'
const readJSON = async (path) => JSON.parse(await readFile(path, 'utf8'))
async function cleanBuild() {
  // Copy only public source, browser dependencies and local build tools.
  // Neither the server tree nor any account client, environment file or Vite plugin is present.
  const files = [
    'frontend/src/browser',
    'frontend/src/types/api.ts',
    'frontend/package.json',
    'phase1/analysis.ts',
    'phase1/model.ts',
    'phase1/input.ts',
    ...['build.mjs', 'static.mjs', 'index.html', 'landing.html', 'style.css', 'tsconfig.json'].map(
      (name) => 'frontend/browser/' + name,
    ),
    ...[
      'react',
      'react-dom',
      'scheduler',
      'lucide-react',
      '@types/react',
      '@types/react-dom',
      'csstype',
    ].map((name) => 'frontend/node_modules/' + name),
    ...[
      'typescript',
      'esbuild',
      '@esbuild/' + process.platform + '-' + process.arch,
      'fflate',
      'web-tree-sitter',
      'tree-sitter-wasms',
    ].map((name) => 'phase1/node_modules/' + name),
  ]
  for (const file of files) await cp(join(repo, file), join(stage, file), { recursive: true })
  const env = {}
  for (const key of [
    'PATH',
    'SystemRoot',
    'TEMP',
    'TMP',
    'HOME',
    'USERPROFILE',
    'ComSpec',
    'PATHEXT',
  ])
    if (process.env[key]) env[key] = process.env[key]
  const compile = (extra) =>
    execFileSync(process.execPath, ['browser/build.mjs'], {
      cwd: join(stage, 'frontend'),
      env: { ...env, ...extra },
      stdio: 'pipe',
    })
  compile({})
  assert.deepEqual((await readdir(dist)).sort(), Object.keys(assets).sort())
  const fresh = await Promise.all(Object.keys(assets).map((file) => readFile(join(dist, file))))
  await writeFile(join(stage, 'frontend/.env.local'), 'VITE_SUPABASE_URL=' + marker)
  compile({
    VITE_API_URL: marker,
    VITE_SUPABASE_PUBLISHABLE_KEY: marker,
    GEMINI_API_KEY: marker,
    DATABASE_URL: marker,
    REDIS_URL: marker,
  })
  for (const [i, name] of Object.keys(assets).entries()) {
    const content = await readFile(join(dist, name))
    assert.ok(content.equals(fresh[i]), 'Build varies with environment: ' + name)
    if (!name.endsWith('.wasm'))
      assert.doesNotMatch(
        content.toString(),
        /SYNTHETIC_RUNTIME_SENTINEL|supabase|axios|VITE_|postgres(?:ql)?:\/\/|redis:\/\/|localhost:8000|127\.0\.0\.1:8000|\/api\/repository|\/api\/documentation|persisted snapshot/i,
      )
  }
  // This isolated copy must refuse an accidental dependency outside the browser tree.
  const main = join(stage, 'frontend/src/browser/main.tsx')
  await writeFile(join(stage, 'frontend/src/legacy.ts'), "console.info('SYNTHETIC_LEGACY_IMPORT')")
  await writeFile(main, "import '../legacy'\n" + (await readFile(main, 'utf8')))
  assert.throws(() => compile({}), /Unexpected runtime dependency/)
  assert.ok(
    (await readFile(join(dist, 'main.js'))).equals(fresh[Object.keys(assets).indexOf('main.js')]),
  )
  const config = await readJSON(join(repo, 'frontend/vercel.json'))
  assert.equal(config.outputDirectory, 'browser/dist')
  assert.equal(
    config.headers[0].headers.find((h) => h.key === 'Content-Security-Policy').value,
    policy,
  )
  console.log('Clean build and synthetic service environment produced the same', Object.keys(assets).length, 'assets.')
}
async function exercise() {
  const { server, url } = await preview(0, pathToFileURL(dist + sep))
  let browser
  try {
    for (const path of [
      'api/repository/analyze',
      'api/health',
      'auth.json',
      '.env',
      'src/main.tsx',
      'main.js.map',
      'assets/legacy.js',
    ]) {
      assert.equal((await fetch(url + path)).status, 404, path)
    }
    assert.equal((await fetch(url, { method: 'POST' })).status, 404)
    browser = await chromium.launch({
      channel,
      args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--no-proxy-server'],
    })
    const ctx = await browser.newContext({
      serviceWorkers: 'block',
      viewport: { width: 375, height: 800 },
    })
    const unexpected = [],
      errors = [],
      requests = []
    let github = false
    await ctx.route('**/*', async (route) => {
      const r = route.request(),
        target = new URL(r.url())
      if (github && target.hostname === 'api.github.com') {
        requests.push(target.pathname)
        return route.fulfill({
          status: 403,
          headers: { 'access-control-allow-origin': '*' },
          body: '{}',
        })
      }
      if (
        target.origin !== new URL(url).origin ||
        r.method() !== 'GET' ||
        (!r.isNavigationRequest() && !Object.hasOwn(assets, target.pathname.slice(1)))
      ) {
        unexpected.push(r.url())
        return route.abort()
      }
      if (!r.isNavigationRequest() && (target.search || r.headers().referer))
        unexpected.push('asset metadata')
      return route.continue()
    })
    const p = await ctx.newPage()
    p.setDefaultTimeout(15000)
    p.on('websocket', (ws) => unexpected.push(ws.url()))
    p.on('pageerror', (e) => errors.push(e.message))
    const input = p.getByLabel('GitHub repository URL')
    for (const path of [
      'login',
      'signup',
      'forgot-password',
      'reset-password#access_token=' + marker,
      'github/callback?code=' + marker,
      'auth/callback?code=' + marker,
      'dashboard/history',
      '?snapshot=' + marker,
      'workspace/acme/private/' + marker + '?tab=graph',
    ]) {
      await p.goto(url + path)
      await input.waitFor()
      assert.equal(p.url(), url)
      assert.equal(await input.inputValue(), '')
      assert.doesNotMatch(
        await p.locator('body').innerText(),
        /SYNTHETIC_RUNTIME_SENTINEL|private|sign in/i,
      )
      await p.getByLabel('Dismiss link notice').waitFor()
    }
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await p.getByText(/Reopen the project/).waitFor()
    const open = async () => {
      await p.locator('input[accept=".zip"]').setInputFiles(join(repo, 'phase1/example.zip'))
      await p.locator('pre').waitFor()
      assert.equal(await p.locator('.file').count(), 7)
    }
    await open()
    assert.equal((await p.locator('.edge').count()) > 0, true)
    await p.locator('.edge button').first().click()
    await p.locator('pre .focus').waitFor()
    const other = await ctx.newPage()
    await other.goto(url)
    await other.locator('.launch').waitFor()
    assert.equal(await other.locator('.studio').count(), 0)
    await other.close()
    const storage = async () => {
      assert.deepEqual(await ctx.cookies(), [])
      assert.deepEqual(
        await p.evaluate(async () => [
          localStorage.length,
          sessionStorage.length,
          (await indexedDB.databases()).length,
          (await caches.keys()).length,
          history.state,
        ]),
        [0, 0, 0, 0, null],
      )
    }
    await storage()
    await p.reload()
    await input.waitFor()
    assert.equal(await p.locator('.studio').count(), 0)
    assert.equal(await p.getByLabel('Dismiss link notice').count(), 0)
    await p.locator('.input-label summary').click()
    await p.getByText('octocat/Hello-World', { exact: true }).click()
    assert.equal(await input.inputValue(), 'https://github.com/octocat/Hello-World')
    assert.deepEqual(unexpected, [])
    github = true
    await p.getByRole('button', { name: 'Analyze Repository' }).click()
    await p.getByRole('alert').waitFor()
    assert.deepEqual(requests, ['/repos/octocat/Hello-World'])
    github = false
    await open()
    await p.getByText('Clear session').click()
    await storage()
    assert.deepEqual(unexpected, [])
    assert.deepEqual(errors, [])
    console.log(
      channel,
      browser.version(),
      'PASS stale links, service isolation, tab isolation, direct GitHub opt-in, reload, fallback and clear.',
    )
  } finally {
    await browser?.close()
    server.close()
  }
}
try {
  await cleanBuild()
  await exercise()
} finally {
  if (
    dirname(stage) !== temp ||
    !basename(stage).startsWith('archon-static-') ||
    resolve(await realpath(stage)) !== stage
  )
    throw Error('Unexpected test directory')
  await rm(stage, { recursive: true, force: true, maxRetries: 3 })
}
