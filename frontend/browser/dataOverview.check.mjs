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
const dash = p.locator('.dm-screen')
const nav = () =>
  p.locator('.studio-side').getByRole('button', { name: 'Data models', exact: true }).click()
const press = (name) => dash.getByRole('button', { name, exact: true }).click()
const search = dash.getByRole('searchbox')
const dir = '../../scratch/models/'
try {
  await mkdir(dir, { recursive: true })
  await p.goto(url)

  const schema = [
    'enum Role { ADMIN USER }',
    'model User {',
    ' id Int @id',
    ' email String @unique',
    ' name String?',
    ' role Role',
    ' createdAt DateTime @default(now())',
    '}',
    ...['Profile', 'Order', 'Review'].flatMap((name, i) => [
      'model ' + name + ' {',
      ' id Int @id',
      ' userId Int' + (i === 0 ? ' @unique' : ''),
      ' user User @relation(fields: [userId], references: [id])',
      '}',
    ]),
  ].join('\n')
  const routes = [
    "import express from 'express'",
    'const app=express()',
    ...['create', 'findUnique', 'update', 'delete'].flatMap((method, i) => {
      const verb = ['post', 'get', 'patch', 'delete'][i],
        name = ['createUser', 'getUser', 'updateUser', 'deleteUser'][i]
      return [
        'app.' + verb + "('/users" + (i ? '/:id' : '') + "'," + name + ')',
        'function ' + name + '(req,res){',
        ' return prisma.user.' +
          method +
          '(' +
          (i % 2 === 0 ? '{data:{email:req.body.email}}' : '{where:{id:req.params.id}}') +
          ')',
        '}',
      ]
    }),
  ].join('\n')
  await p
    .locator('input[accept=".zip"]')
    .setInputFiles({
      name: 'example-shop.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(
        zipSync({
          'shop/prisma/schema.prisma': strToU8(schema),
          'shop/src/routes.ts': strToU8(routes),
          'shop/package.json': strToU8('{"dependencies":{"express":"4"}}'),
        }),
      ),
    })
  await nav()
  await dash.locator('.dm-node').first().waitFor()
  await dash.locator('td button').filter({ hasText: 'email' }).click()
  await p.mouse.move(1, 1)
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
      await p.waitForTimeout(300)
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
  assert.equal(await dash.locator('tbody tr').count(), 5)
  assert.match(await dash.locator('tbody').innerText(), /Default now/)
  assert.equal(await dash.locator('.dm-node').count(), 4)
  assert.deepEqual((await dash.locator('.dm-cardinality').allTextContents()).sort(), [
    '1:1',
    '1:N',
    '1:N',
  ])
  assert.equal(await dash.locator('.dm-op').count(), 4)
  assert.match(await dash.locator('.ri-details').innerText(), /POST/)
  assert.match(await dash.locator('.dm-impact').innerText(), /2 detected/)
  const cylinder = dash.locator('.schema-cylinder').first()
  const before = await cylinder.evaluate((e) => getComputedStyle(e).transform)
  const box = await dash.locator('.dm-node').first().boundingBox()
  await p.mouse.move(box.x + 8, box.y + 8)
  await p.mouse.down()
  await p.mouse.move(box.x + 80, box.y, { steps: 5 })
  await p.mouse.up()
  assert.notEqual(await cylinder.evaluate((e) => getComputedStyle(e).transform), before)
  await press('Zoom in')
  await press('Reset view')
  await press('Order')
  await press('User')
  await press('Choose model')
  await search.fill('profile')
  await dash.locator('.api-rows button').first().click()
  await press('Schema explorer')
  await p.locator('.schema-screen').getByRole('button', { name: 'Overview', exact: true }).click()
  await press('User')
  await dash.getByLabel('Impact field').selectOption({ label: 'User.email' })
  await press('Explore change impact')
  await p.locator('.impact-screen .review-trigger').filter({ hasText: 'createUser' }).waitFor()
  assert.deepEqual(issues, [])
  console.log(
    'PASS models, constraints, relationships, usage, rotation, navigation, impact, mobile, privacy',
  )
} catch (e) {
  console.error(e, await dash.innerText().catch(() => ''))
  throw e
} finally {
  await browser.close()
  server.close()
}
