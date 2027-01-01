import { build } from 'esbuild'
import { copyFile, mkdir } from 'node:fs/promises'

await mkdir('dist', { recursive: true })
await build({
  entryPoints: ['main.ts', 'worker.ts'],
  outdir: 'dist',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  external: ['fs', 'fs/promises', 'module', 'path', 'url', 'node:*'],
  target: 'es2022',
})
for (const file of ['index.html', 'style.css']) await copyFile(file, 'dist/' + file)
await copyFile('node_modules/web-tree-sitter/tree-sitter.wasm', 'dist/tree-sitter.wasm')
for (const lang of ['python', 'typescript', 'tsx', 'javascript'])
  await copyFile(
    'node_modules/tree-sitter-wasms/out/tree-sitter-' + lang + '.wasm',
    'dist/' + lang + '.wasm',
  )
