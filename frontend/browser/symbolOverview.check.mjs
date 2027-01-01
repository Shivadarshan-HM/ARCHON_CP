import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync, strToU8 } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
const { server, url } = await preview()
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
const p = await browser.newPage({ viewport: { width: 1716, height: 916 } })
const issues = []
p.setDefaultTimeout(12000)
p.on('pageerror', (e) => issues.push(e.message))
p.context().on('request', (r) => {
  if (!r.url().startsWith(url)) issues.push(r.url())
})
const dash = p.locator('.sy-screen')
const nav = () =>
  p.locator('.studio-side').getByRole('button', { name: 'Code symbols', exact: true }).click()
const press = (name) => dash.getByRole('button', { name, exact: true }).click()
const search = dash.getByRole('searchbox')
const dir = '../../scratch/symbols/'
try {
  await mkdir(dir, { recursive: true })
  await p.goto(url)

  const code = [
    '/** Adds up item prices and applies the discount.',
    ' * @param items - Items in the cart',
    ' * @param discount - Discount rate',
    ' * @returns The cart total after the discount.',
    ' * @example calculateTotal(cart, 0.1)',
    ' */',
    'export function calculateTotal(items: CartItem[], discount: number): number {',
    '  return applyDiscount(sumItems(items), discount)',
    '}',
    'function sumItems(items: CartItem[]) { return items.length }',
    'function applyDiscount(total:number, rate:number) { return total*(1-rate) }',
    'function renderCart(){ return calculateTotal([],0) }',
    'function checkout(){ return calculateTotal([],0) }',
    'function external(){ return unknownCall() }',
  ].join('\n')
  await p
    .locator('input[accept=".zip"]')
    .setInputFiles({
      name: 'cart.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(
        zipSync({
          'shop/src/cart.ts': strToU8(code),
          'shop/src/config.ts': strToU8(
            "export function config(){return process.env.TOKEN || 'PRIVATE_DEFAULT'}",
          ),
        }),
      ),
    })
  await nav()
  await dash.locator('.sy-code').waitFor()
  assert.equal(await dash.locator('.sy-node').count(), 5)
  assert.match(await dash.locator('.ri-details').innerText(), /CartItem\[\]/)
  assert.match(await dash.locator('.ri-details').innerText(), /Items in the cart/)
  assert.match(await dash.locator('.ri-details').innerText(), /calculateTotal\(cart, 0.1\)/)
  for (const [width, height] of [
    [1716, 916],
    [1366, 768],
    [1024, 640],
    [390, 844],
    [320, 568],
  ]) {
    await p.setViewportSize({ width, height })
    for (const v of width < 800 ? ['Map', 'Details'] : ['desktop']) {
      if (width < 800) await press(v)
      await p.waitForTimeout(250)
      await p.screenshot({ path: dir + width + v + '.png' })
      assert(
        await dash.evaluate(
          (e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1,
        ),
        'overflow ' + width,
      )
    }
  }
  await p.setViewportSize({ width: 1366, height: 768 })
  const stack = dash.locator('.impact-stack')
  assert(
    await stack
      .locator('i')
      .first()
      .evaluate((e) => e.offsetWidth > 15),
  )
  const before = await stack.evaluate((e) => getComputedStyle(e).transform)
  const box = await stack.boundingBox()
  await p.mouse.move(box.x + 8, box.y + 8)
  await p.mouse.down()
  await p.mouse.move(box.x + 80, box.y, { steps: 5 })
  await p.mouse.up()
  assert.notEqual(await stack.evaluate((e) => getComputedStyle(e).transform), before)
  await press('Zoom in')
  await press('Reset view')
  await dash.locator('.sy-node').filter({ hasText: 'checkout' }).click()
  await press('Previous symbol')
  await dash.locator('.sy-node').filter({ hasText: 'sumItems' }).click()
  await press('Previous symbol')
  await press('Choose symbol')
  await search.fill('config')
  await dash.locator('.api-rows button').first().click()
  await dash.getByText('Preview hidden for protected source.').waitFor()
  assert.doesNotMatch(await dash.innerText(), /PRIVATE_DEFAULT/)
  await press('Choose symbol')
  await search.fill('external')
  await dash.locator('.api-rows button').first().click()
  await dash.getByText(/Unresolved/).waitFor()
  await press('Symbol details')
  await p.locator('.symbols-screen').getByRole('button', { name: 'Overview', exact: true }).click()
  await dash.locator('.sy-center').waitFor()
  assert.deepEqual(issues, [])
  console.log(
    'PASS symbol overview, source, documentation, types, navigation, rotation, mobile, privacy',
  )
} catch (e) {
  console.error(e, await dash.innerText().catch(() => ''))
  throw e
} finally {
  await browser.close()
  server.close()
}
