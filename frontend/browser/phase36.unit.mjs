import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const { outputFiles } = await build({
  stdin: {
    contents:
      "export {Manifests} from '../src/browser/engine/manifests'; export {importsFor} from '../src/browser/engine/languageImports';export {endpoints,masker} from '../src/browser/engine/languageRules';export {callConfidence} from '../src/browser/symbols/model'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
})
const { Manifests, importsFor, endpoints, masker, callConfidence } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)
async function project(files) {
  const m = new Manifests()
  const entries = Object.entries(files).map(([path, data]) => ({
    path,
    read: async () =>
      new TextEncoder().encode(typeof data === 'string' ? data : JSON.stringify(data)),
  }))
  await m.prepare({ entries }, () => {})
  return m
}
test('Local package exports respect public paths and ambiguous packages', async () => {
  const root = {
    'package.json': {},
    'lib/package.json': {
      name: '@org/pkg',
      exports: {
        '.': './entry.ts',
        './api': './api.ts',
        './unsafe': '../private.ts',
        './conditional': { import: './a.ts', require: './b.ts' },
      },
    },
  }
  const m = await project(root)
  assert.ok(m.resolve('app.ts', '@org/pkg').includes('lib/entry.ts'))
  assert.ok(m.resolve('app.ts', '@org/pkg/api').includes('lib/api.ts'))
  for (const name of ['unsafe', 'conditional', 'internal'])
    assert.deepEqual(m.resolve('app.ts', '@org/pkg/' + name), [])
  const duplicate = await project({
    ...root,
    'second/package.json': { name: '@org/pkg', main: './index.ts' },
  })
  assert.deepEqual(duplicate.resolve('app.ts', '@org/pkg/api'), [])
})
test('Circular config references terminate and aliases stay local', async () => {
  const m = await project({
    'tsconfig.json': { extends: './web/tsconfig' },
    'web/tsconfig.json': { extends: '../tsconfig' },
    'other/tsconfig.json': { compilerOptions: { paths: { '@/*': ['./src/*'] } } },
  })
  assert.deepEqual(m.resolve('web/index.ts', '@/test'), [])
  assert.ok(m.resolve('other/app.ts', '@/test').includes('other/src/test.ts'))
})
test('Go aliases do not bind blank imports or mask original names', () => {
  const scan = importsFor('cmd/main.go', 'go', new Set(['pkg/a/a.go', 'pkg/b/b.go', 'pkg/c/c.go']))
  for (const [i, line] of ['import alias "pkg/a"', 'import _ "pkg/b"', 'import "pkg/c"'].entries())
    scan.read(line, line, i + 1)
  assert.deepEqual(
    [...scan.bindings],
    [
      ['alias', 1],
      ['c', 3],
    ],
  )
})
test('Spring explicit verbs require a literal route outside comments', () => {
  for (const raw of [
    '// @RequestMapping(value="/p",method=RequestMethod.POST)',
    '@RequestMapping(path=path,method=RequestMethod.POST)',
    '@RequestMapping("/p")',
    '@RequestMapping(path="/p",method={RequestMethod.GET,RequestMethod.POST})',
  ])
    assert.deepEqual(endpoints('java', raw, masker('java')(raw)), [])
})
test('Confidence only describes static evidence', () => {
  const link = { source: { path: 'service.ts' }, site: { name: 'run', line: 7 } }
  assert.match(callConfidence(link), /Unresolved/)
  assert.match(callConfidence({ ...link, target: {} }), /Possible/)
  assert.match(
    callConfidence({ ...link, target: {}, site: { binding: { line: 2 } } }),
    /Strong inference.*service\.ts:2/,
  )
})
