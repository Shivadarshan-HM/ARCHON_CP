import { chromium } from '../../phase1/node_modules/playwright-core/index.mjs'
import { zipSync, strToU8 } from '../../phase1/node_modules/fflate/esm/index.mjs'
import { preview } from './serve.mjs'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
const { server, url } = await preview()
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
const p = await browser.newPage({ viewport: { width: 1716, height: 916 } })
const issues = []
p.setDefaultTimeout(12000)
p.on('pageerror', (e) => issues.push(e.message))
p.context().on('request', (r) => {
  if (!r.url().startsWith(url)) issues.push(r.url())
})
const dash = p.locator('.ih-screen')
const nav = () =>
  p.locator('.studio-side').getByRole('button', { name: 'Issues', exact: true }).click()
const press = (name) => dash.getByRole('button', { name, exact: true }).click()
const search = dash.getByRole('searchbox')
const dir = '../../scratch/issues/'
try {
  await mkdir(dir, { recursive: true })
  await p.goto(url)

  const files = {
    'src/cart.ts':
      "import {applyDiscount} from './discount'\nexport function calculateTotal(items){return applyDiscount(items)}",
    'src/discount.ts': 'export function applyDiscount(items){return items}',
    'tests/cart.test.ts':
      "import {calculateTotal} from '../src/cart'\nfunction testPrice(){return calculateTotal([])}",
    'src/empty.ts': "import {value} from './missing'\nexport function helper(){return value()}",
    'src/other.ts': "import {a} from './more'\nexport function run(){return a()}",
    'src/more.ts': "import {run} from './other'\nexport function a(){return run()}",
  }
  const buffer = Buffer.from(
    zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => ['shop/' + k, strToU8(v)]))),
  )
  await p
    .locator('input[accept=".zip"]')
    .setInputFiles({ name: 'shop.zip', mimeType: 'application/zip', buffer })
  await nav()
  await press('Paste issue')
  await p.locator('.ih-dialog input').fill('Cart total ignores discounts')
  await p
    .locator('.ih-dialog textarea')
    .fill('calculateTotal() in src/cart.ts does not apply the discount.')
  await press('Analyze issue')
  await dash.locator('.sy-code').filter({ hasText: 'calculateTotal' }).waitFor()
  assert.equal(await dash.locator('.ih-node').count(), 5)
  await dash.getByRole('checkbox').first().check()
  await dash.locator('.ih-link').first().click()
  await p.locator('pre .focus').filter({ hasText: 'calculateTotal' }).waitFor()
  await p.getByText('Return to issues', { exact: true }).click()
  await press('Code Findings')
  await dash.locator('.ih-row').filter({ hasText: 'Circular imports' }).first().click()
  await dash.locator('.ih-row').filter({ hasText: 'empty.ts' }).first().click()
  await press('GitHub Issues')
  await press('Explore change impact')
  await p.locator('.impact-screen .review-trigger').filter({ hasText: 'calculateTotal' }).waitFor()
  await nav()
  await dash.locator('.ih-row').filter({ hasText: 'Cart total' }).waitFor()
  assert.deepEqual(issues, [])
  await p.getByText('Clear session', { exact: true }).click()
  let calls = 0
  await p.context().route('https://api.github.com/**', (route) => {
    const path = new URL(route.request().url()).pathname
    const sha = 'a'.repeat(40)
    if (path.endsWith('/issues')) {
      calls++
      if (calls === 2)
        return route.fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' } })
      const records = [
        'Cart total ignores discounts',
        'Duplicate order emails',
        'Add product filters',
        'Update setup guide',
      ].map((title, i) => ({
        title,
        number: [142, 138, 131, 126][i],
        state: 'open',
        body: i
          ? 'Unrelated text'
          : 'The cart shows the full price after a discount is applied. See calculateTotal in src/cart.ts.',
        labels: [['bug', 'good first issue'], ['bug'], ['enhancement'], ['documentation']][i].map(
          (name) => ({ name }),
        ),
      }))
      return route.fulfill({
        headers: { 'access-control-allow-origin': '*' },
        json: [...records, { title: 'Not an issue', number: 160, pull_request: {} }],
      })
    }
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: path.endsWith('/shop') ? { default_branch: 'main' } : { sha },
    })
  })
  await p
    .context()
    .route('https://codeload.github.com/**', (route) =>
      route.fulfill({ headers: { 'access-control-allow-origin': '*' }, body: buffer }),
    )
  await p.locator('form input').fill('https://github.com/demo/shop')
  await p.locator('form input').press('Enter')
  await nav()
  await dash.locator('.ih-row').first().waitFor()
  assert.equal(await dash.locator('.ih-row').count(), 4)
  await p.mouse.move(0, 0)
  for (const [width, height] of [
    [1716, 916],
    [1366, 768],
    [1024, 640],
    [390, 844],
    [320, 568],
  ]) {
    await p.setViewportSize({ width, height })
    for (const v of width < 800 ? ['Results', 'Map', 'Details'] : ['desktop']) {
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
  const cube = dash.locator('.walk-icon b').first()
  const before = await cube.evaluate((e) => getComputedStyle(e).transform)
  const box = await cube.boundingBox()
  await p.mouse.move(box.x + 8, box.y + 8)
  await p.mouse.down()
  await p.mouse.move(box.x + 80, box.y, { steps: 5 })
  await p.mouse.up()
  assert.notEqual(await cube.evaluate((e) => getComputedStyle(e).transform), before)
  await press('Zoom in')
  await press('Reset view')
  await dash.getByLabel('Filter by label').selectOption('enhancement')
  assert.equal(await dash.locator('.ih-row').count(), 1)
  await dash.locator('.ih-missing').waitFor()
  await dash.getByLabel('Issue status').selectOption('closed')
  await press('Retry')
  await dash.locator('.ih-row').first().waitFor()
  assert.equal(calls, 3)
  assert.deepEqual(
    issues.filter(
      (x) =>
        !x.startsWith('https://api.github.com/repos/demo/shop') &&
        !x.startsWith('https://codeload.github.com/demo/shop/'),
    ),
    [],
  )
  console.log(
    'PASS ZIP, paste, findings, links, impact, GitHub fixtures, PR exclusion, throttling, mobile, rotation and privacy',
  )
} catch (e) {
  console.error(e, await dash.innerText().catch(() => ''))
  throw e
} finally {
  await browser.close()
  server.close()
}
