import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { readFile } from 'node:fs/promises'
const action = await readFile(new URL('./extension/action.js', import.meta.url), 'utf8')
test('Extension opens only explicitly public repository homepages after a click', async () => {
  let click
  const metadata = new Map()
  const opened = []
  const chrome = {
    runtime: {onConnect:{addListener:()=>{}}},
    action: { onClicked: { addListener: (fn) => (click = fn) }, setTitle: () => {} },
    tabs: { create: ({ url }) => opened.push(url) },
    scripting: { executeScript: async ({ func, args }) => [{ result: func(...args) }] },
  }
  const location = new URL('https://github.com/team/code')
  const document = {
    querySelector: (selector) => metadata.get(selector),
  }
  runInNewContext(action, { chrome, location, document,  })
  const tab = { id: 3, url: location.href }
  await click(tab)
  const name = 'meta[name="octolytics-dimension-repository_nwo"]'
  const visibility = 'meta[name="octolytics-dimension-repository_public"]'
  metadata.set(name, { content: 'team/code' })
  await click(tab)
  const badge = '[data-testid="repo-visibility-label"]'
  metadata.set(badge, { getClientRects: () => [{}], textContent: 'Public' })
  metadata.set(visibility, { content: 'false' })
  await click(tab)
  metadata.set(visibility, { content: 'true' })
  metadata.set(name, { content: 'team/other' })
  await click(tab)
  metadata.set(name, { content: 'Team/Code' })
  for (const url of [
    'https://github.com.evil/team/code',
    tab.url + '/issues',
    'https://github.com/team/other',
  ])
    await click({ ...tab, url })
  assert.deepEqual(opened, [])
  await click(tab)
  metadata.clear()
  const label = { getClientRects: () => [{}], textContent: 'Private' }
  metadata.set(badge, label)
  await click(tab)
  label.textContent = 'Public'
  label.getClientRects = () => []
  await click(tab)
  assert.equal(opened.length, 1)
  label.getClientRects = () => [{}]
  await click(tab)
  assert.equal(opened.length, 2)
  assert.deepEqual([...new Set(opened)], ['http://127.0.0.1:5173/index.html#repo=team/code'])
})
