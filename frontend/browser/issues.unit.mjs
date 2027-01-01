import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const src = await build({
  entryPoints: ['../src/browser/issues/model.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
})
const { githubRepo, issueIndex, codeFindings, loadPage } = await import(
  'data:text/javascript;base64,' + Buffer.from(src.outputFiles[0].contents).toString('base64')
)

test('repository scope never sends local labels to GitHub', () => {
  for (const origin of ['folder', 'portable', 'zip'])
    assert.equal(githubRepo({ origin, name: 'demo/project' }), undefined)
  assert.equal(githubRepo({ origin: 'github', name: 'demo/project/packages/ui' }), 'demo/project')
  assert.equal(githubRepo({ origin: 'github', name: 'demo/..' }), undefined)
})
test('path, name and endpoint matches keep distinct candidates', () => {
  const entry = { name: 'submitOrder', line: 4, info: { end: 5 }, outgoing: [] }
  const map = new Map([
    ['api/routes.ts', [entry]],
    ['web/routes.ts', []],
  ])
  const index = issueIndex(
    {
      evidence: {
        findings: [
          { kind: 'route', label: 'POST /orders', path: 'api/routes.ts', line: 1, owner: 0 },
        ],
      },
      dependencies: [],
    },
    { byFile: map },
  )
  const report = (title) => ({ title, body: '' })
  assert.equal(index.matches(report('web/routes.ts'))[0], 'web/routes.ts')
  assert.equal(index.matches(report('routes.ts')).length, 2)
  assert.equal(index.matches(report('submitOrder()'))[0], 'api/routes.ts')
  assert.deepEqual(index.matches(report('unrelated wildlife')), [])
  assert.equal(index.points(report('POST /orders fails'), 'api/routes.ts')[1].entry, entry)
})
test('external package names alone never become broken imports', () => {
  const snapshot = {
    evidence: { findings: [{ kind: 'unresolved', label: 'Package or alias', path: 'a.ts' }] },
    index: { files: [] },
  }
  assert.deepEqual(codeFindings(snapshot), [])
})
test('GitHub pages omit credentials, exclude PRs and use only local URL construction', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url.origin, 'https://api.github.com')
    assert.equal(url.searchParams.get('page'), '2')
    assert.equal(opts.credentials, 'omit')
    assert.equal(opts.cache, 'no-store')
    return Response.json(
      [
        { title: 'a', number: 1 },
        { title: 'PR', number: 2, pull_request: {} },
      ],
      { headers: { Link: '<https://example.invalid>; rel="next"' } },
    )
  })
  const page = await loadPage('demo/project', 'open', 2, new AbortController().signal)
  assert.equal(page.items.length, 1)
  assert(page.more)
})
