import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const bundle = await build({
  stdin: {
    contents: "export * from './clusters';export * from './model'",
    loader: 'ts',
    resolveDir: fileURLToPath(new URL('../src/browser/architecture/', import.meta.url)),
  },
  platform: 'node',
  bundle: true,
  format: 'esm',
  write: false,
})
const api = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)
const files = Array.from({ length: 30000 }, (_, i) => ({
  path: 'src/file-' + i + '.ts',
  language: 'typescript',
}))
const edges = Array.from({ length: 50000 }, (_, i) => ({
  source: files[i % files.length].path,
  target: files[(13 * i + 7) % files.length].path,
  line: i + 1,
  kind: 'internal',
  relation: 'imports',
  resolution_status: 'resolved',
}))
const data = api.buildMap(files, edges)
const index = api.createClusterIndex(data)
function visit(mode) {
  const { level } = index(mode)
  assert.equal(level.inside + level.between, 50000)
  assert.equal(level.groups.length, 6)
}
for (const label of ['first pair', 'six more switches']) {
  const before = performance.now()
  for (let i = 0; i < (label === 'first pair' ? 1 : 3); i++) {
    visit('folders')
    visit('imports')
  }
  console.log(label, (performance.now() - before).toFixed(3), 'ms')
}
