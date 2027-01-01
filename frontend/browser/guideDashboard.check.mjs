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
const dash = p.locator('.gd-screen')
const nav = () =>
  p.locator('.studio-side').getByRole('button', { name: 'Contributor guide', exact: true }).click()
const press = (name) => dash.getByRole('button', { name, exact: true }).click()
const search = dash.getByRole('searchbox')
const dir = '../../scratch/guide/'
try {
  await mkdir(dir, { recursive: true })
  await p.goto(url)

  const files = {
    'app.ts': 'export function hello(){}',
    'CONTRIBUTING.md': [
      '# Contributing',
      '## Project setup',
      'Use Node.',
      '## Branch naming',
      'Use a short description.',
      '## Coding standards',
      'Format before submitting.',
      '## Testing',
      'Run the suite locally.',
      '~~~sh',
      'npm test',
      '~~~',
      '- [ ] Check results',
      '## Pull requests',
      'Describe your change.',
    ].join('\n'),
    'README.md': '# Overview\nOther content\n## Contributing\nSee our guide.\n## Other\nUnrelated',
    '.github/PULL_REQUEST_TEMPLATE.md': '- [ ] Reviewed',
    'node_modules/CONTRIBUTING.md': 'excluded',
  }
  await p.locator('input[accept=".zip"]').setInputFiles({
    name: 'impact.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(
      zipSync(
        Object.fromEntries(Object.entries(files).map(([k, v]) => ['example/' + k, strToU8(v)])),
      ),
    ),
  })
  await nav()

  await dash.locator('.gd-row').filter({ hasText: 'Testing' }).click()
  assert.match(await dash.locator('.gd-body').innerText(), /Lines 8–13/)
  await dash.getByRole('checkbox').check()
  await press('View original file')
  assert.match(await dash.locator('.gd-lines').innerText(), /Project setup/)
  await press('Back to excerpt')
  await press('Zoom in')
  await press('Reset view')
  await dash.locator('.gd-node').first().click()
  await press('Next section')
  assert.equal(await dash.locator('h3').innerText(), 'Branch naming')
  await search.fill('npm test')
  assert.equal(await dash.locator('.gd-row').count(), 1)
  assert(await dash.getByRole('checkbox').isChecked())
  await search.fill('Unrelated')
  await press('Clear search')
  await dash.getByRole('combobox').selectOption('CONTRIBUTING.md')
  await dash.locator('.gd-row').nth(3).click()
  for (const [width, height] of [
    [1716, 916],
    [1366, 768],
    [1024, 640],
    [390, 844],
    [320, 568],
  ]) {
    await p.setViewportSize({ width, height })
    for (const name of width < 800 ? ['Sections', 'Map', 'Details'] : ['desktop']) {
      if (width < 800) await press(name)
      await p.screenshot({ path: dir + width + name + '.png' })
      const bounds = await dash.evaluate((d) => [
        d.getBoundingClientRect().bottom,
        d.scrollWidth - d.clientWidth,
      ])
      assert(bounds[0] <= height + 1 && bounds[1] <= 1, JSON.stringify({ width, height, bounds }))
    }
  }
  await p.setViewportSize({ width: 1366, height: 768 })
  await press('ARCHON Recommendations')
  assert.match(await dash.locator('.gd-body').innerText(), /app.ts/)
  await press('Official Guidelines')
  assert.deepEqual(issues, [])
  await p.getByText('Clear session', { exact: true }).click()
  const folder = dir + 'project'
  await mkdir(folder, { recursive: true })
  await writeFile(folder + '/main.ts', files['app.ts'])
  await writeFile(folder + '/README.md', files['README.md'])
  await p.locator('input[webkitdirectory]').setInputFiles(folder)
  await nav()
  await dash.getByText('See our guide.', { exact: true }).waitFor()
  assert.deepEqual(issues, [])
  await p.getByText('Clear session', { exact: true }).click()
  await p.locator('input[accept=".zip"]').setInputFiles({
    name: 'plain.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'main.ts': strToU8(files['app.ts']) })),
  })
  await nav()
  await dash.getByText('No official guidelines found').waitFor()
  await press('Explore ARCHON Recommendations')
  await dash.locator('.gd-body h3').filter({ hasText: 'main.ts' }).waitFor()
  await p.getByText('Clear session', { exact: true }).click()
  assert.deepEqual(issues, [])
  const sha = 'a'.repeat(40)
  const doc = '## Submissions\nReview the diff.'
  const source = 'x=1'
  await p.context().route('https://api.github.com/**', (route) => {
    const path = new URL(route.request().url()).pathname
    const body = path.endsWith('/repo')
      ? { default_branch: 'main' }
      : path.includes('/commits/')
        ? { sha }
        : path.includes('/trees/')
          ? {
              truncated: false,
              tree: [
                { mode: '100644', type: 'blob', path: 'main.py', size: source.length, sha },
                {
                  mode: '100644',
                  type: 'blob',
                  path: '.github/CONTRIBUTING.md',
                  size: doc.length,
                  sha: 'b'.repeat(40),
                },
              ],
            }
          : null
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      body: body ? JSON.stringify(body) : path.endsWith(sha) ? source : doc,
    })
  })
  await p.context().route('https://raw.githubusercontent.com/**', (r) => r.abort())
  await p.context().route('https://codeload.github.com/**', (r) => r.abort())
  await p.locator('form input').fill('https://github.com/demo/repo')
  await p.locator('form input').press('Enter')
  await nav()
  await dash.getByText('Review the diff.', { exact: true }).waitFor()
  console.log('PASS guide dashboard ZIP, folder and GitHub fixture')
} finally {
  await browser.close()
  server.close()
}
