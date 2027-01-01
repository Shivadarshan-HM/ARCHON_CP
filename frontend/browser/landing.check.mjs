import assert from 'node:assert/strict'
import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { preview } from './serve.mjs'
import { policy } from './static.mjs'

const { server, url } = await preview(0, undefined, 'landing.html')
let browser
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  const errors = []
  page.on('request', (r) => {
    if (!r.url().startsWith(url) && !r.url().startsWith('data:')) errors.push('Remote request')
  })
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 140))
  })
  page.on('pageerror', (e) => errors.push(e.message))
  const res = await page.goto(url, { waitUntil: 'domcontentloaded' })
  assert.equal(res.status(), 200)
  assert.equal(await page.locator('.nav .r button').count(), 0)
  assert.equal(await page.getByRole('link',{name:'Open ARCHON'}).getAttribute('href'),'./index.html')
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await page.locator('video').evaluate((v) => v.paused), true)
  assert.equal(await page.locator('a[href="#"]').count(), 0)
  const imports = Number((await page.locator('#demo-range').innerText()).split(' of ')[1])
  assert.ok(imports >= 4)
  for (const [width, height] of [
    [1536, 1024],
    [1366, 768],
    [1200, 1100],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [320, 568],
    [844, 390],
    [667, 320],
  ]) {
    await page.setViewportSize({ width, height })
    const fits = await page.evaluate(() => {
      const rect = (s) => document.querySelector(s).getBoundingClientRect()
      return (
        document.documentElement.scrollWidth <= innerWidth &&
        rect('.acts').bottom < rect('.dash-wrap').top &&
        rect('.nav').bottom < rect('h1').top &&
        Array.from(document.querySelectorAll('.node')).every((n) => {
          const box = n.getBoundingClientRect()
          return box.left >= 0 && box.right <= innerWidth
        })
      )
    })
    assert.ok(fits, 'layout at ' + width + 'x' + height)
    if (width === 390 || width === 1536) {
      await page.locator('.tour').click()
      await page.locator('.node').nth(1).click()
      assert.equal(await page.locator('#module').textContent(), 'evidence.ts')
      await page.locator('#demo-next').click()
      assert.match(await page.locator('#demo-range').innerText(), new RegExp('^3.*4 of ' + imports + '$'))
      await page.locator('#demo-prev').click()
      await page.locator('#demo-root').selectOption('engine/loadRepository.ts')
      assert.equal(await page.locator('#source').textContent(), 'engine/loadRepository.ts')
      assert.equal(await page.locator('.node span').nth(1).textContent(), 'githubSources.ts')
      await page.locator('#demo-root').selectOption('engine/worker.ts')
      await page.locator('#zi').click()
      assert.equal(await page.locator('#zv').textContent(), '90%')
      await page.locator('#undo').click()
      assert.equal(await page.locator('#zv').textContent(), '80%')
      await page.locator('.brand').click()
    }
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.menu').click()
  await page.locator('#links a[href="#guide"]').click()
  assert.equal(await page.locator('.menu').getAttribute('aria-expanded'), 'false')
  for (const i of [1, 2, 3, 0]) {
    await page.locator('.steps button').nth(i).click()
    assert.ok(await page.locator('#scene' + i).isVisible())
    assert.equal(await page.locator('.scene:visible').count(), 1)
  }
  // With motion disabled every scene is reachable without scrolling a pinned region.
  assert.equal(await page.locator('#guide.pinned').count(),0)
  await page.locator('.source-options button').nth(1).click()
  assert.match(await page.locator('.request-line').innerText(),/ZIP/)
  await page.locator('.source-options button').nth(2).click()
  assert.match(await page.locator('.request-line').innerText(),/folder/)
  await page.locator('.source-options button').first().click()
  assert.match(await page.locator('.request-line').innerText(),/api\.github\.com/)
  await page.locator('.steps button').first().press('ArrowRight')
  assert.ok(await page.locator('#scene1').isVisible())
  const fileCount=await page.locator('#impact-file option').count()
  assert.equal(Number(await page.locator('#tour-files').textContent()),fileCount)
  await page.locator('#tour-after').click()
  assert.equal(await page.locator('.satellites button').count(),imports)
  await page.getByRole('button',{name:'evidence.ts',exact:true}).click()
  await page.locator('#tour-after').click()
  assert.equal(await page.locator('.trace-row strong').first().innerText(),'engine/evidence.ts')
  assert.equal(await page.locator('.trace-row strong').nth(1).innerText(),'engine/worker.ts')
  await page.locator('#trace-change').click()
  assert.equal(await page.locator('#impact-file').inputValue(),'engine/evidence.ts')
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    const dep = page.locator('#dep-source')
    await dep.selectOption('engine/loadRepository.ts')
    assert.match(await page.locator('#dep-open').textContent(), /engine\/githubSources.ts/)
    await page.locator('#dep-next').click()
    assert.match(await page.locator('#dep-open').textContent(), /phase1\/input.ts/)
    await page.locator('#dep-prev').click()
    await page.locator('#dep-open').click()
    assert.equal(await dep.inputValue(), 'engine/githubSources.ts')
    for (const [i, pattern] of [/codeload/, /raw\.githubusercontent/, /git\/blobs/].entries()) {
      await page.locator('.api-switch button').nth(i).click()
      assert.match(await page.locator('#api-evidence code').innerText(), pattern)
      for (const step of await page.locator('#api-steps button').all()) {
        await step.click()
        assert.match(await page.locator('#api-evidence code').innerText(), /^GET /)
        assert.match(
          await page.locator('#api-evidence small').innerText(),
          /input.ts .*line [0-9]+/,
        )
      }
    }
    assert.equal(
      await page.locator('#impact-file option').filter({ hasText: 'node_modules' }).count(),
      0,
    )
    const choice = page.locator('#impact-file')
    await choice.selectOption('Feedback.tsx')
    const rows = page.locator('.impact-results button')
    assert.equal(await rows.count(), 3)
    const first = await rows.first().getAttribute('title')
    await page.locator('#impact-next').click()
    assert.notEqual(await rows.first().getAttribute('title'), first)
    await rows.first().click()
    assert.notEqual(await choice.inputValue(), 'Feedback.tsx')
    await page.locator('#impact-back').click()
    assert.equal(await choice.inputValue(), 'Feedback.tsx')
    assert.match(await page.locator('#impact-page').textContent(), /^2 /)
    await choice.selectOption('impact/model.ts')
    // Workspace builds the impact index directly. Other importers can change the sort order.
    await page.locator('.impact-results button[title="Workspace.tsx"]').click()
    assert.equal(await choice.inputValue(), 'Workspace.tsx')
    assert.equal(await rows.first().getAttribute('title'), 'main.tsx')
    await rows.first().click()
    assert.equal(await rows.count(), 0)
    assert.match(await page.locator('.impact-results').textContent(), /No other local file/)
    await page.locator('#impact-back').click()
    assert.equal(await choice.inputValue(), 'Workspace.tsx')
    assert.equal(await page.locator('.impact-lines path.pulse').count(), 1)
  }
  for (const q of await page.locator('summary').all()) {
    await q.click()
    assert.ok(await q.evaluate((el) => el.parentElement.open))
    await q.click()
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(url)
  await page.waitForFunction(() => document.documentElement.classList.contains('in'))
  if (
    await page.evaluate(
      () =>
        !document.documentElement.classList.contains('no-gl') &&
        !!document.querySelector('canvas').getContext('webgl'),
    )
  )
    await page.waitForFunction(() => window.__hillsReady)
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}))
  assert.equal(await page.locator('h1').innerText().then(t=>t.replace(/\s+/g,' ')), 'See how a codebase fits together')
  for(const side of ['west','east']){
    const circuit=page.locator('.circuit.'+side)
    const rect=await circuit.boundingBox()
    const x=rect.x+rect.width*(side==='west'?0.3:0.7)
    const y=rect.y+rect.height*.25
    const before=await circuit.locator(':scope > path:first-of-type').getAttribute('d')
    await page.mouse.move(x,y)
    await page.waitForFunction(side=>Number(document.querySelector('.'+side+' .halo').getAttribute('opacity'))>.78,side,{timeout:6000})
    const paths=await circuit.locator(':scope > path').evaluateAll(list=>list.map(path=>path.getAttribute('d')))
    assert.equal(new Set(paths).size,1)
    assert.notEqual(paths[0],before)
    assert.match(await circuit.locator('g').first().getAttribute('transform'),/scale\(1\.1/)
  }
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.mouse.move(200,220)
  assert.equal(await page.locator('.circuit .halo').evaluateAll(list=>list.every(c=>c.getAttribute('opacity')==='0')),true)
  await page.emulateMedia({reducedMotion:'no-preference'})
  console.log('PASS hero text, cursor response on both sides, synchronized paths and reduced motion')
    // The anchor and a focused control must not pin the demo over the grass.
    await page.evaluate(()=>document.documentElement.style.scrollBehavior='auto')
    await page.mouse.move(8, 8)
    await page.locator('.tour').click()
    await page.waitForURL('**/#dashWrap')
    await page.locator('#dashWrap').evaluate(el=>el.scrollIntoView({behavior:'instant'}))
    const raised = () => page.evaluate(() => {
      const z = id => Number(getComputedStyle(document.querySelector(id)).zIndex)
      return z('#dashWrap') > z('#hills')
    })
    const panelHeight = () => page.locator('#dashWrap').evaluate(el => el.offsetHeight)
    const heightBefore = await panelHeight()
    await page.mouse.move(8, 120)
    assert.equal(await raised(),false)
    for(let i=0;i<2;i++){
      const rect = await page.locator('#dashWrap').boundingBox()
      await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2)
      await page.waitForTimeout(600)
      console.log('preview',i,rect,await page.evaluate(()=>[document.documentElement.className,document.querySelector('#dashWrap').matches(':hover'),getComputedStyle(document.querySelector('#dash')).scale,window.scrollY]))
      await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('#dash')).scale)>1.015)
      assert.equal(await raised(),true)
      assert.equal(await panelHeight(),heightBefore)
      await page.locator('#zi').click()
      await page.mouse.move(8,120)
      await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('#dash')).scale)===1)
      assert.equal(await raised(),false)
      assert.equal(await panelHeight(),heightBefore)
    }
    await page.evaluate(()=>document.documentElement.style.removeProperty('scroll-behavior'))
    console.log('PASS repeated preview lift and return after clicks')

  for(const [width,height] of [[1440,900],[390,844]]){
    await page.setViewportSize({width,height})
    await page.locator('#guide.pinned').waitFor()
    await page.waitForTimeout(350)
    for(const i of [0,1,2,3,2,1,0]){
      await page.evaluate(i=>{
        const guide=document.querySelector('#guide')
        const pin=document.querySelector('.tour-pin')
        const span=guide.offsetHeight-pin.offsetHeight-parseFloat(getComputedStyle(pin).top)-2
        window.scrollTo({top:scrollY+guide.getBoundingClientRect().top+span*i/3,behavior:'instant'})
      },i)
      await page.waitForFunction(i=>document.querySelector('#scene'+i).classList.contains('current'),i,{timeout:4000})
      const rect=await page.locator('.tour-pin').boundingBox()
      assert.ok(rect.y>=-2&&rect.y+rect.height<=height+2,JSON.stringify({width,i,rect}))
      assert.ok(await page.locator('#scene'+i).evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1),'overflow '+width+' '+i)
    }
    await page.locator('.steps button').nth(2).click()
    await page.locator('#scene2.current').waitFor({timeout:3500})
    assert.equal(await page.locator('#tour-motion').count(),0)
    await page.locator('#guide.pinned').waitFor()
  }
  await page.setViewportSize({width:1440,height:900})
  const traceProgress = async (fraction) =>
    page.evaluate(async (fraction) => {
      const svg = document.querySelector('.feature-trace')
      const rect = svg.getBoundingClientRect()
      window.scrollTo({
        top: window.scrollY + rect.top + rect.height * fraction - innerHeight * 0.76,
        behavior: 'instant',
      })
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return Number(svg.style.getPropertyValue('--draw'))
    }, fraction)
  const early = await traceProgress(0.15)
  const late = await traceProgress(0.85)
  assert.ok(early < 0.3 && late > 0.7)
  assert.ok((await traceProgress(0.25)) < late)
  await page.emulateMedia({reducedMotion:'reduce'})
  assert.equal(await traceProgress(0.5), 1)
  assert.ok(await page.evaluate(() => document.documentElement.classList.contains('paused')))
  await page.emulateMedia({reducedMotion:'no-preference'})
  await page.locator('#guide').scrollIntoViewIfNeeded()
  await page.locator('#guide.shown').waitFor()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const [workspace] = await Promise.all([
    page.waitForResponse(url + 'index.html'),
    page.locator('.cta').click(),
  ])
  assert.equal(workspace.headers()['content-security-policy'], policy)
  await page.getByLabel('GitHub repository URL').waitFor()
  for (const width of [1440, 768, 640, 390, 320]) {
    await page.setViewportSize({ width, height: 820 })
    const privacy = page.locator('.input-label summary')
    await privacy.click()
    await page.getByText(/GitHub receives your IP address/).waitFor()
    assert.ok(
      await page.evaluate(() => {
        const notice = document.querySelector('.input-label details p')
        const field = document.querySelector('.dash-url-shell')
        return (
          document.documentElement.scrollWidth <= innerWidth &&
          notice.getBoundingClientRect().bottom <= field.getBoundingClientRect().top
        )
      }),
      'Privacy notice and field fit at ' + width,
    )
    await privacy.click()
  }
  await page.getByRole('link', { name: 'ARCHON home' }).click()
  await page.locator('.hero .cta').waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS nine viewports, navigation, reduced motion and workspace handoff')
} catch (error) {
  console.error(error.stack)
  throw error
} finally {
  server.closeAllConnections()
  server.close()
  await browser?.close()
}
