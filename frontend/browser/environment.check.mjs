import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const channel = process.env.BROWSER_CHANNEL || 'chrome'
const { server, url } = await preview()
const dir = '../../scratch/phase12/'
const zip = (files) =>
  Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, text]) => ['catalog/' + name, Buffer.from(text)]),
      ),
    ),
  )
const demo = {
  'api/config.py':
    "import os\nkey=os.getenv('PAYMENTS_API_KEY','DEMO_VALUE_ONLY')\ndb=os.environ['DATABASE_URL']\nregion=os.environ.get('REGION','DEMO_VALUE_ONLY')\nsecret=os.getenv('SESSION_SECRET')",
  'api/orders.ts':
    "const key=process.env.PAYMENTS_API_KEY\nconst db=process.env['DATABASE_URL']\nconst port=process.env.PORT ?? 'DEMO_VALUE_ONLY'",
  'jobs/process.ts': 'const key=process.env.PAYMENTS_API_KEY\nconst token=process.env.JOB_TOKEN',
  'web/client.ts':
    "const endpoint=import.meta.env.VITE_API_URL\nconst key=import.meta.env['VITE_MAP_API_KEY']\nconst region=import.meta.env.REGION",
}
let b
try {
  b = await chromium.launch({ channel })
  const p = await b.newPage({ viewport: { width: 1340, height: 950 } })
  p.setDefaultTimeout(60000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.context().on('request', (r) => {
    if (new URL(r.url()).origin !== new URL(url).origin) errors.push(r.url())
  })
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
  await p.goto(url)
  const env = p.getByRole('region', { name: 'Environment variables', exact: true })
  const map = p.locator('.architecture')
  const button = (name) => env.getByRole('button', { name, exact: true })
  const sites = env.locator('.env-flow button')
  const filter = env.getByLabel('Search environment')
  const load = async (files) => {
    await p
      .locator('input[accept=".zip"]')
      .setInputFiles({ name: 'catalog.zip', mimeType: 'application/zip', buffer: zip(files) })
    await env.waitFor()
  }
  const clear = async () => {
    await p.getByText('Clear session').click()
    await env.waitFor({ state: 'detached' })
  }
  const shot = async (name) => {
    await env.evaluate((e) => e.scrollIntoView())
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name)
    if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + name + '.png' })
  }
  if (process.env.ARCHON_CAPTURE) {
    await mkdir(dir, { recursive: true })
    await writeFile(dir + 'environment-demo.zip', zip(demo))
  }
  await load(demo)
  await p.locator('pre').waitFor()
  const screen = p.locator('.variable-screen')
  const press = (name) => screen.getByRole('button', { name, exact: true }).click()
  const openEnv = () => p.locator('.studio-side').getByText('Environment', { exact: true }).click()
  await openEnv()
  assert.equal(await screen.locator('.api-rows button').count(), 8)
  assert.equal(await screen.locator('.usage-files button').count(), 3)
  for (const [width, height] of [
    [1716, 916],
    [1366, 768],
    [1024, 640],
    [390, 844],
    [320, 568],
  ]) {
    await p.setViewportSize({ width, height })
    if (width < 800) await press('Map')
    await p.mouse.move(2, 2)
    await p.waitForTimeout(800)
    if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + 'env' + width + '.png' })
    assert.ok(
      await screen.evaluate(
        (e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1,
      ),
      String(width),
    )
    assert.ok(
      await screen
        .locator('.usage-emblem svg')
        .first()
        .evaluate((e) => e.getBoundingClientRect().width > 50),
    )
    if (width < 800) {
      await press('Details')
      await screen.locator('.usage-site').first().waitFor()
    }
  }
  await p.setViewportSize({ width: 1340, height: 950 })
  await press('Zoom in')
  await screen.locator('.api-object').press('ArrowRight')
  assert.match(await screen.locator('.usage-emblem').getAttribute('style'), /15deg/)
  await press('Reset map')
  await press('Close variable details')
  await press('Show variable details')
  await press('View jobs/process.ts')
  assert.match(await screen.locator('.usage-site[aria-pressed=true]').innerText(), /jobs/)
  await press('View api/config.py')
  await press('Open source')
  await p
    .locator('pre .focus')
    .getByText(/PAYMENTS_API_KEY/)
    .or(p.locator('pre .focus').filter({ hasText: 'PAYMENTS_API_KEY' }))
    .first()
    .waitFor()
  assert.doesNotMatch(await p.locator('body').innerText(), /DEMO_VALUE_ONLY/)
  await p.getByText('Return to environment variables', { exact: true }).click()
  for (const name of ['Settings', 'Connections', 'Credentials', 'API keys']) {
    await press(name)
    assert.equal(
      await screen.locator('.api-rows button').count(),
      { Settings: 1, Connections: 3, Credentials: 2, 'API keys': 2 }[name],
    )
  }
  await press('Select VITE_MAP_API_KEY')
  assert.match(await screen.innerText(), /Possible client exposure/)
  await screen.getByLabel('Search variables or files').fill('missing')
  await screen.getByText(/No matches/).waitFor()
  await p.locator('.studio-side').getByText('Architecture', { exact: true }).click()
  const report = await p.evaluate(() => window.report)
  const refs = report.evidence.findings.filter((f) => f.kind === 'variable')
  assert.equal(refs.length, 12, JSON.stringify(refs))
  assert.doesNotMatch(JSON.stringify(report), /DEMO_VALUE_ONLY/)
  assert.doesNotMatch(await p.locator('body').innerText(), /DEMO_VALUE_ONLY/)
  assert.equal(await env.locator('.env-list button').count(), 8)
  await button('Inspect PAYMENTS_API_KEY').click()
  assert.match(await env.locator('aside').innerText(), /3 reads in 3 files/)
  assert.match(await sites.first().innerText(), /fallback supplied/)
  await shot('overview')
  await button('API keys 2').click()
  await button('Inspect VITE_MAP_API_KEY').press('Enter')
  assert.match(await env.innerText(), /Potential client exposure/)
  await shot('client')
  await button('Inspect PAYMENTS_API_KEY').click()
  await sites.first().press('Enter')
  await p.locator('pre .focus').waitFor()
  assert.match(await p.locator('pre .focus').innerText(), /PAYMENTS_API_KEY/)
  assert.doesNotMatch(await p.locator('body').innerText(), /DEMO_VALUE_ONLY/)
  await p.getByRole('button', { name: 'Show original source' }).click()
  assert.match(await p.locator('pre').innerText(), /DEMO_VALUE_ONLY/)
  await p.getByRole('button', { name: 'Hide original source' }).click()
  await p.getByRole('button', { name: 'Show original source' }).click()
  await button('Inspect PAYMENTS_API_KEY').click()
  await filter.fill('REGION')
  await button('Inspect REGION').click()
  await sites.first().click()
  await p.locator('pre .focus').filter({ hasText: 'REGION' }).waitFor()
  assert.doesNotMatch(await p.locator('body').innerText(), /DEMO_VALUE_ONLY/)
  await filter.fill('')
  await button('API keys 2').click()
  await p.getByText('Return to environment', { exact: true }).click()
  assert.equal(await button('API keys 2').getAttribute('aria-pressed'), 'true')
  await filter.fill('api/config.PY')
  assert.equal(await env.locator('.env-list button').count(), 4)
  await filter.fill('not-found')
  assert.equal(await env.locator('aside').count(), 0)
  await button('Clear search').click()
  assert.equal(await filter.inputValue(), '')
  await map.locator('[data-node="api/"]').click()
  await map.getByRole('button', { name: /Explore environment/ }).click()
  assert.equal(await env.locator('.env-list button').count(), 5)
  assert.match(await env.innerText(), /2 reads in 2 files/)
  await map.locator('[data-node="api/orders.ts"]').click()
  await map.getByRole('button', { name: /Explore environment/ }).click()
  assert.equal(await env.locator('.env-list button').count(), 3)
  await button('Inspect PORT').click()
  assert.match(await sites.first().innerText(), /fallback supplied/)
  await button('All sources ×').click()
  await p.setViewportSize({ width: 375, height: 1040 })
  const selected = button('Inspect PAYMENTS_API_KEY')
  await selected.press('Enter')
  await env.locator('.evidence-back:focus').waitFor()
  await env.getByText('Setup guidance').click()
  await env.getByText(/A fallback is supplied/).waitFor()
  await button('Back to results').click()
  assert.ok(await selected.evaluate((el) => el === document.activeElement))
  await shot('mobile')
  await clear()
  await load({
    '.env': 'HIDDEN_SETTING=NEVER_RENDER',
    '.env.example': 'EXAMPLE_SETTING=NEVER_RENDER',
    'credentials.py': "import os\nos.getenv('HIDDEN_TOKEN')",
    'src/x.ts':
      "// process.env.WRONG\nconst a='process.env.WRONG'\nprocess.env.OUTPUT='ignored'\ndelete process.env.REMOVE\nfunction f(process:any){return process.env.SHADOW}\nconst k=process.env[name]\nconst x=import.meta.env[key]",
    'src/y.py': "import os\nos.environ['WRITE']='ignored'\ndef f(os):return os.getenv('SHADOW')",
  })
  assert.match(await env.innerText(), /EXAMPLE_SETTING/)
  assert.doesNotMatch(
    JSON.stringify(await p.evaluate(() => window.report)),
    /HIDDEN_SETTING|HIDDEN_TOKEN|NEVER_RENDER|credentials.py|WRONG|SHADOW|OUTPUT|REMOVE/,
  )
  await clear()
  const code =
    Array.from({ length: 12 }, (_, i) => 'const v' + i + '=process.env.SETTING_' + i).join('\n') +
    '\n' +
    Array.from({ length: 7 }, () => 'console.log(process.env.REGION)').join('\n')
  await load({ 'many.ts': code, 'bad.py': Buffer.from([0, 1]) })
  assert.match(await env.innerText(), /Partial evidence/)
  await button('Inspect REGION').click()
  await button('Next variable reads').click()
  assert.equal(await sites.count(), 2)
  await button('Previous variable reads').click()
  await button('Next variables').click()
  assert.equal(await env.locator('.env-list button').count(), 5)
  await button('Previous variables').click()
  await clear()
  await load({ 'mixed.ts': "const cfg=process.env.SERVICE_URL\nfetch('/service')" })
  const api = p.getByRole('region', { name: 'API endpoints', exact: true })
  await map.locator('[data-node="mixed.ts"]').click()
  for (let i = 0; i < 2; i++) {
    await map.getByRole('button', { name: /Explore HTTP/ }).click()
    await map.getByRole('button', { name: /Explore environment/ }).click()
    assert.equal(await env.count(), 1)
    assert.equal(await api.count(), 1)
    await api.getByRole('button', { name: /All files/ }).click()
    await button('All sources ×').click()
    assert.equal(await env.count(), 1)
    assert.equal(await api.count(), 1)
  }
  await clear()
  await p.setViewportSize({ width: 1440, height: 820 })
  await p.locator('input[webkitdirectory]').setInputFiles('../src/services')
  await env.waitFor()
  await openEnv()
  await press('Select VITE_API_BASE_URL')
  assert.match(await screen.locator('.api-details').innerText(), /api.ts/)
  await press('API keys')
  await press('Select VITE_SUPABASE_PUBLISHABLE_KEY')
  assert.match(await screen.innerText(), /Possible client exposure/)
  await press('All')
  await p.mouse.move(1, 1)
  await p.waitForTimeout(800)
  if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + 'env-real.png' })
  await clear()
  await load(
    Object.fromEntries(
      Array.from({ length: 7 }, (_, i) => ['module' + i + '.ts', 'const port=process.env.PORT']),
    ),
  )
  await openEnv()
  await press('Next files')
  await press('View module4.ts')
  await press('Next references')
  assert.match(await screen.locator('.usage-site[aria-pressed=true]').innerText(), /module5/)
  await press('Previous files')
  await clear()
  await load({
    '.env.example': 'SERVICE_API_KEY=NEVER_RENDER',
    'config.ts': 'export const version=1',
  })
  await openEnv()
  assert.match(await screen.innerText(), /Example key only/)
  assert.doesNotMatch(await screen.innerText(), /Open source|NEVER_RENDER/)
  await clear()
  assert.deepEqual(errors, [])
  assert.deepEqual(await p.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0])
  console.log(
    channel,
    'PASS environment, protected preview, scope, filters, keyboard, mobile, ignored files, negative controls, partial coverage, paging and isolation',
  )
} finally {
  await b?.close()
  server.close()
}
