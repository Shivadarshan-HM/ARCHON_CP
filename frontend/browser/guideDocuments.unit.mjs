import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const src = await build({
  entryPoints: ['../src/browser/guide/documents.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
})
const { parseGuide, readGuides } = await import(
  'data:text/javascript;base64,' + Buffer.from(src.outputFiles[0].contents).toString('base64')
)

test('README scope ends at the next peer, preserving nested sections, fences and lines', () => {
  const docs = parseGuide(
    'README.md',
    '# Project\r\n## Contributing\r\nFollow these steps\r\n### Test\r\n~~~sh\r\n# comment\r\nnpm test\r\n~~~\r\n## Usage\r\nprivate',
  )
  assert.deepEqual(
    docs.map((x) => [x.title, x.start + 1, x.end]),
    [
      ['Contributing', 2, 3],
      ['Test', 4, 8],
    ],
  )
  assert.deepEqual(docs[1].commands, [[6, 'npm test']])
  assert.equal(parseGuide('README.md', '# Project\nInstall instructions').length, 0)
})
test('template front matter, plain guidelines and setext headings', () => {
  assert.equal(
    parseGuide('.github/PULL_REQUEST_TEMPLATE.md', '---\ntitle: Test\n---\n- [ ] Verify')[0].start,
    3,
  )
  assert.equal(parseGuide('CONTRIBUTING', 'Read this')[0].end, 1)
  assert.equal(
    parseGuide('docs/CONTRIBUTING.rst', 'Testing\n=======\nRun tests')[0].title,
    'Testing',
  )
})
test('local and GitHub tree entries exclude secrets, skip unreadable files and prioritize CONTRIBUTING', async () => {
  const entries = [
    'README.md',
    '.env/CONTRIBUTING.md',
    'docs/CONTRIBUTING.md',
    'SECURITY.md',
    'vendor/CONTRIBUTING.md',
    'app.ts',
  ].map((path) => ({
    path,
    async read() {
      if (path === 'SECURITY.md') throw Error('unavailable')
      return new TextEncoder().encode('## Contributing\nRead docs')
    },
  }))
  const guides = await readGuides({ entries, limit: () => 3 })
  assert.deepEqual([...guides.keys()], ['docs/CONTRIBUTING.md', 'README.md', 'SECURITY.md'])
  assert.equal(guides.get('SECURITY.md'), null)
  assert.equal(JSON.stringify(guides), '{}')
})
