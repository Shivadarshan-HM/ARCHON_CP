import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const channel = process.env.BROWSER_CHANNEL || 'chrome'
const { server, url } = await preview()
const dir = '../../scratch/phase15/'
const zip = (files) =>
  Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, text]) => ['checkout/' + name, Buffer.from(text)]),
      ),
    ),
  )
const demo = {
  'app/routes.ts':
    "import express from 'express'\nimport { submit as send } from '../lib/orders'\nconst app=express()\napp.post('/orders',checkout)\napp.get('/inline',()=>fetch('/other'))\nfunction checkout(){\n validate()\n return send()\n}\nfunction validate(){return true}",
  'lib/orders.ts':
    "export function submit(){\n const key=process.env.API_KEY ?? 'TEST_SECRET'\n save()\n return fetch('/payments',{method:'POST'})\n}\nfunction save(){return submit()}",
  'service/api.py':
    "from fastapi import FastAPI\nimport os\napp=FastAPI()\n@app.get('/health')\ndef health():\n    return status()\ndef status():\n    return os.getenv('REGION','TEST_SECRET')",
}
let b
try {
  b = await chromium.launch({ channel })
  const p = await b.newPage({ viewport: { width: 1340, height: 995 } })
  p.setDefaultTimeout(25000)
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
  const panel = p.getByRole('region', { name: 'Workflow explorer', exact: true })

  const button = (name) => panel.getByRole('button', { name, exact: true })
  const search = panel.getByLabel('Search workflow starts')

  const load = async (files) => {
    await p
      .locator('input[accept=".zip"]')
      .setInputFiles({ name: 'checkout.zip', mimeType: 'application/zip', buffer: zip(files) })
    await panel.waitFor()
  }
  const clear = async () => {
    await p.getByText('Clear session').click()
    await panel.waitFor({ state: 'detached' })
  }
  const shot = async (name) => {
    await panel.evaluate((e) => e.scrollIntoView())
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name)
    if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + name + '.png' })
  }

  if (process.env.ARCHON_CAPTURE) {
    await mkdir(dir, { recursive: true })
    await writeFile(dir + 'workflow-demo.zip', zip(demo))
  }
  const pick = async (q) => {
    await search.fill(q)
    await panel.locator('.symbol-index > button').first().click()
  }
  const details = () => panel.locator('.flow-body').innerText()
  await load(demo)
  const screen = p.locator('.trace-screen')
  const nav = (name) => p.locator('.studio-side').getByText(name, { exact: true }).click()
  const press = (name) => screen.getByRole('button', { name, exact: true }).click()
  const row = (name) => screen.locator('.api-rows button').filter({ hasText: name }).first().click()
  const detail = screen.locator('.api-details')
  await nav('Workflows')
  await row('/orders')
  await press('Inspect submit')
  assert.match(await detail.innerText(), /Reads API_KEY/)
  assert.match(await screen.locator('.walk-canvas').innerText(), /Returns true/)
  assert.equal(await screen.locator('.walk-cycle').count(), 1)
  assert.match(await detail.innerText(), /send/)
  assert.match(await detail.innerText(), /API_KEY/)
  assert.match(await detail.innerText(), /payments/)
  assert.doesNotMatch(await screen.innerText(), /TEST_SECRET/)
  for (const [width, height] of [
    [1716, 916],
    [1366, 768],
    [1024, 640],
    [390, 844],
    [320, 568],
  ]) {
    await p.setViewportSize({ width, height })
    if (width < 800) await press('Map')
    await p.mouse.move(1, 1)
    await p.waitForTimeout(850)
    if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + 'flow' + width + '.png' })
    assert.ok(
      await screen.evaluate(
        (e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1,
      ),
      String(width),
    )
    if (width < 800) {
      assert.ok(
        await screen.locator('.walk-scroll').evaluate((e) => e.scrollHeight <= e.clientHeight + 1),
        'mobile map overflow ' + width,
      )
      await press('Details')
      await detail.waitFor()
    } else
      assert.ok(
        await detail.evaluate((e) => e.scrollHeight <= e.clientHeight + 1),
        'inspector overflow ' + width,
      )
  }
  await p.setViewportSize({ width: 1340, height: 995 })
  await press('Change impact')
  await p.getByRole('button', { name: 'Back to workspace heading' }).click()
  assert.match(await detail.innerText(), /API_KEY/)
  await press('Developer mode')
  await press('app/routes.ts:8')
  await p.locator('pre .focus').filter({ hasText: 'send' }).waitFor()
  await p.getByText('Return to workflows', { exact: true }).click()
  await press('Beginner')
  await press('Collapse submit()')
  assert.equal(await screen.locator('.walk-cycle').count(), 0)
  await press('Expand all')
  await press('Reset walkthrough')
  assert.equal(await screen.locator('.walk-player button:is([aria-label=Play],[aria-label=Pause],[aria-label=Resume])').count(),0)
  const pulse=screen.locator('.walk-lines .spark').first()
  await pulse.waitFor({state:'attached'})
  assert.ok(await pulse.evaluate(el=>el.getAnimations().some(a=>a.playState==='running'&&a.effect.getTiming().iterations===Infinity)))

  await press('Animation speed')
  await press('Next step')
  await screen.getByText('Choose a branch', { exact: true }).waitFor()
  await press('Inspect submit')
  await press('Inspect save')
  await press('Next step')
  assert.match(await detail.innerText(), /walkthrough stops/)
  await press('Previous step')
  await press('List')
  await screen.locator('.schema-list button').filter({ hasText: 'validate' }).first().click()
  assert.match(await detail.innerText(), /Returns true/)
  await press('Focus')
  await press('Inspect submit')
  const model = screen.locator('.api-object')
  const bounds = await model.boundingBox()
  await p.mouse.move(bounds.x + 10, bounds.y + 10)
  await p.mouse.down()
  await p.mouse.move(bounds.x + 50, bounds.y + 20)
  await p.mouse.up()
  assert.match(await model.locator('div').getAttribute('style'), /85deg/)
  await press('Zoom in')
  await press('Reset map')
  await model.press('ArrowRight')
  assert.match(await model.locator('div').getAttribute('style'), /60deg/)
  await press('Close step details')
  await press('Show step details')
  await press('app/routes.ts:8')
  await p.locator('pre .focus').filter({ hasText: 'send' }).waitFor()
  await p.getByText('Return to workflows', { exact: true }).click()
  await press('Follow step')
  await press('Inspect save')
  assert.match(await detail.innerText(), /Cycle to step 2/)
  await press('Back one step')
  await press('List')
  await screen.locator('.schema-list button').filter({ hasText: 'validate' }).click()
  assert.match(await detail.innerText(), /Returns true/)
  await press('Graph')
  await press('Routes')
  await row('/inline')
  assert.match(await detail.innerText(), /Handler unknown/)
  await row('/health')
  await press('Inspect status')
  assert.match(await detail.innerText(), /REGION/)
  await press('Functions')
  assert.doesNotMatch(await screen.locator('.api-list').innerText(), /POST/)
  await screen.getByLabel('Search routes, functions or files').fill('missing')
  assert.match(await screen.innerText(), /No matching starts/)
  await nav('Architecture')
  assert.doesNotMatch(JSON.stringify(await p.evaluate(() => window.report)), /TEST_SECRET/)
  await pick('POST /orders')
  assert.match(await details(), /HANDLER CANDIDATE/)
  await search.fill('')
  await button('Functions').click()
  assert.doesNotMatch(await panel.locator('.symbol-index').innerText(), /POST \/orders/)
  await button('Routes').click()
  assert.match(await panel.locator('.symbol-index').innerText(), /POST \/orders/)
  await button('All').click()
  assert.match(await details(), /HANDLER CANDIDATE/)
  await shot('start')
  await button('Follow submit').press('Enter')
  assert.match(await details(), /API_KEY/)
  assert.match(await details(), /POST \/payments/)
  await shot('branch')
  await button('Called from · app/routes.ts:8').click()
  assert.match(await p.locator('pre .focus').innerText(), /send/)
  await p.getByText('Return to workflow', { exact: true }).click()
  await button('Follow save').click()
  assert.match(await details(), /Cycle to step 2/)
  await button('Back one step').click()
  await button('1 · checkout').click()
  await button('Follow validate').click()
  assert.match(await details(), /No further supported/)
  await button('Reset path').click()
  await pick('/inline')
  assert.match(await details(), /Handler unknown/)
  await pick('/health')
  await button('Follow status').click()
  assert.match(await details(), /REGION/)
  await search.fill('nothing-here')
  assert.match(await panel.innerText(), /No matching starts/)
  await search.fill('')
  await button('Next workflow starts').click()
  await p.getByLabel('Search symbols').fill('submit')
  await p.getByRole('button', { name: 'Trace workflow', exact: true }).click()
  assert.match(await details(), /Step 1 · submit/)
  await p.setViewportSize({ width: 360, height: 840 })
  await shot('mobile')
  await button('Follow save').click()
  await shot('mobile-cycle')
  assert.ok(await panel.locator('.flow-path').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await pick('POST /orders')
  await panel.locator('.evidence-back:focus').waitFor()
  await button('Back to results').click()
  assert.ok(
    await panel
      .locator('.symbol-index > button')
      .first()
      .evaluate((el) => document.activeElement === el),
  )
  await clear()
  await load({
    'a.ts':
      'function outer(a=process.env.DEFAULT){ [1].map(()=>process.env.INLINE); function inner(){ return process.env.NESTED }; return process.env.OUTER }',
  })
  assert.match(await details(), /OUTER/)
  assert.doesNotMatch(await details(), /DEFAULT|INLINE|NESTED/)
  await pick('inner')
  assert.match(await details(), /NESTED/)
  await clear()
  await load({ 'empty.ts': 'const value = 7' })
  assert.match(await panel.innerText(), /No supported routes/)
  await clear()
  await load({
    'bad.py': Buffer.from([0, 1]),
    'a.ts':
      'function batch(){one();two();three();four();return [process.env.ONE,process.env.TWO,process.env.THREE,process.env.FOUR]}',
  })
  assert.match(await panel.innerText(), /Partial coverage/)
  await button('Next workflow branches').click()
  assert.match(await details(), /four\(\)/)
  await button('Next step details').click()
  assert.match(await details(), /FOUR/)
  await clear()

  await p.setViewportSize({ width: 1280, height: 800 })
  await load({
    'web.js':
      "import express from 'express'\nconst app=express()\nconst submit=()=>submit()\napp.post('/submit',auth,submit)\napp.get('/duplicate',dup)\nfunction dup(){}\nfunction dup(){}",
  })
  await pick('/submit')
  assert.match(await details(), /Cycle to step 1/)
  await pick('/duplicate')
  assert.match(await details(), /Handler unknown/)
  await clear()
  await load({
    'steps.ts': Array.from(
      { length: 25 },
      (_, i) => 'function step' + i + '(){return step' + (i + 1) + '()}',
    ).join('\n'),
  })
  for (let i = 1; i < 24; i++) await button('Follow step' + i).click()
  await button('Follow step24').click()
  assert.equal(await panel.locator('.flow-path button').count(), 25)
  await shot('depth')
  await button('Reset path').click()
  assert.equal(await panel.locator('.flow-path button').count(), 1)
  await clear()
  await p.setViewportSize({ width: 1536, height: 864 })
  await p.locator('input[webkitdirectory]').setInputFiles('../../backend/app/routes')
  await panel.waitFor()
  await nav('Workflows')
  await screen.getByLabel('Search routes, functions or files').fill('/api/repository/analyze')
  await screen.locator('.api-rows').getByText('/api/repository/analyze', { exact: true }).click()
  assert.match(await detail.innerText(), /repository.py/)
  await p.mouse.move(1, 1)
  await p.waitForTimeout(850)
  if (process.env.ARCHON_CAPTURE) await p.screenshot({ path: dir + 'flow-real.png' })
  await clear()
  assert.deepEqual(errors, [])
  console.log(
    channel,
    'PASS workflow routes, imported alias, branches, cycles, citations, source return, keyboard, mobile, ownership, partial, pagination, empty, privacy and reset',
  )
} catch (error) {
  console.error(error)
  throw error
} finally {
  await b?.close()
  server.close()
}
